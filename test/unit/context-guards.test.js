// @ts-check
// 拿不到 2D context（getContext 回傳 null，例如記憶體不夠）時不丟錯：那一層不畫，遊戲照常。
// 背景特效的合成畫布在每一幀的熱路徑上，context 只問一次。
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetModules();
});

/** 假 document：每張畫布的 getContext 都回傳 context（可以是 null），記下建了幾張、問了幾次。 */
function stubCanvases(/** @type {any} */ context) {
  /** @type {any[]} */
  const made = [];
  const getContext = vi.fn(() => context);
  vi.stubGlobal('document', {
    hidden: false,
    createElement: vi.fn(() => {
      const canvas = { width: 0, height: 0, getContext };
      made.push(canvas);
      return canvas;
    }),
  });
  return { made, getContext };
}

/** 記下呼叫的假 2D context（什麼都接受）。 */
function recordingContext() {
  /** @type {any[]} */
  const calls = [];
  return new Proxy(/** @type {Record<string | symbol, any>} */ ({ calls }), {
    get(target, key) {
      if (key in target) return target[key];
      if (key === 'getImageData') return (/** @type {any} */ x, /** @type {any} */ y, /** @type {any} */ w, /** @type {any} */ h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(255) });
      if (key === 'createImageData') return (/** @type {any} */ w, /** @type {any} */ h) => ({ data: new Uint8ClampedArray(w * h * 4) });
      if (key === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (key === 'measureText') return (/** @type {any} */ text) => ({ width: text.length * 6 });
      return (/** @type {any[]} */ ...args) => { calls.push([key, ...args]); };
    },
    set() { return true; },
  });
}

const output = () => /** @type {any} */ (recordingContext());

describe('背景特效的合成畫布', () => {
  /** @type {any} */
  const pulse = { kind: 'pulse', rect: [0, 0, 16, 1], select: { hue: [0, 360], minSaturation: 0, minValue: 0 }, alpha: 0.12, periodMs: 3200 };
  /** @type {any} */
  const bg = { img: {}, sx: 0, sy: 0, sw: 16, sh: 1 };
  const frame = { now: 1600, reduced: false, replay: null, view: { whole: true } };

  it('小數倍率（要合成）時，合成畫布的 context 只在第一次用到時問一次，之後每幀沿用', async () => {
    const { getContext } = stubCanvases(recordingContext());
    const { drawBackgroundEffects, prepareBackgroundEffects } = await import('../../public/js/engine/background-effects.js');
    prepareBackgroundEffects([pulse], bg, 'whole');
    const before = getContext.mock.calls.length;
    for (let i = 0; i < 5; i += 1) drawBackgroundEffects(output(), [pulse], bg, [0, 0, 28, 2], { ...frame, now: 1600 + i * 16 });
    expect(getContext.mock.calls.length - before).toBe(1);
  });

  it('合成畫布拿不到 context：不畫、不丟錯，之後每幀也不再問', async () => {
    const { getContext } = stubCanvases(null);
    const { drawBackgroundEffects } = await import('../../public/js/engine/background-effects.js');
    const out = output();
    for (let i = 0; i < 5; i += 1) expect(() => drawBackgroundEffects(out, [pulse], bg, [0, 0, 28, 2], frame)).not.toThrow();
    expect(out.calls).toEqual([]);
    // 遮罩用的暫存畫布拿不到 context 會在準備時跳過；合成畫布只問過一次
    expect(getContext.mock.calls.length).toBeLessThanOrEqual(2);
  });
});

describe('祭典點燈的夜色', () => {
  /** @type {any} */
  const bg = { img: {}, sx: 0, sy: 0, sw: 640, sh: 360 };
  const lit = { night: 1, waveR: 200, lamps: [1, 1, 1], lift: 0, flash: 0, glow: 1 };

  it('拿不到 context：不畫夜色、不丟錯；同一張背景不在每一幀重做', async () => {
    const { made } = stubCanvases(null);
    const { drawFestivalNight, festivalNight } = await import('../../public/js/game/features/festival-light.js');
    const g = output();
    for (let i = 0; i < 3; i += 1) expect(() => drawFestivalNight(g, bg, [0, 0, 640, 360], /** @type {any} */ (lit))).not.toThrow();
    expect(festivalNight(bg)).toBeNull();
    expect(g.calls).toEqual([]);
    expect(made).toHaveLength(1);
  });

  it('拿得到 context：照常做一次、沿用', async () => {
    const { made } = stubCanvases(recordingContext());
    const { festivalNight } = await import('../../public/js/game/features/festival-light.js');
    const first = festivalNight(bg);
    expect(first?.night).toBe(made[0]);
    expect(festivalNight(bg)).toBe(first);
  });
});

describe('開場 logo 的字塊', () => {
  it('拿不到 context：字塊是空白的，不丟錯', async () => {
    stubCanvases(null);
    const { letterPieces, linePiece, lineSize, logoPalette } = await import('../../public/js/game/features/intro/logo.js');
    const style = { zoom: 2, outline: 1, depth: 2 };
    expect(() => lineSize('PIXEL')).not.toThrow();
    expect(() => linePiece('PIXEL', style, ['#fff', '#000'], logoPalette())).not.toThrow();
    expect(() => letterPieces('PIXEL', style, logoPalette())).not.toThrow();
  });
});
