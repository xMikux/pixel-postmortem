// @ts-check
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sceneJson, changesBetween } from '../../public/js/tools/editor/model.js';
import { content } from '../helpers/content.js';

/** @import { BackgroundEffect, BackgroundPixelSelection, Scene } from '../../types/content' */
/** @import { DrawView, Game, Sprites } from '../../types/ctx' */
/** @import { Rect } from '../../public/js/engine/geom.js' */

/** @type {BackgroundPixelSelection} */
const select = { hue: [180, 205], minSaturation: 0.25, minValue: 200 };
/** @type {BackgroundEffect} */
const pulse = { kind: 'pulse', rect: [1, 0, 2, 1], select, alpha: 0.12, periodMs: 3200 };
/** @type {BackgroundEffect} */
const blink = { ...pulse, kind: 'blink', periodMs: 1800, phase: 0.21 };
/** @type {BackgroundEffect} */
const flow = { ...pulse, kind: 'flow', rect: [0, 0, 16, 1], flow: { direction: 'right', span: 2 } };
const bg = { img: /** @type {HTMLImageElement} */ ({}), sx: 10, sy: 20, sw: 16, sh: 1 };
/** @type {Rect} */
const destination = [4, 8, 32, 2];

function fakeCanvases(pixels = [91, 225, 251, 255, 10, 0, 22, 255]) {
  /** @type {import('vitest').Mock<(data: { data: Uint8ClampedArray }, x: number, y: number) => void>} */
  const putImageData = vi.fn();
  const source = {
    drawImage: vi.fn(),
    clearRect: vi.fn(),
    save() {},
    restore() {},
    // 回傳要求的大小，內容重複 pixels 的樣式
    getImageData: vi.fn((/** @type {number} */ _x, /** @type {number} */ _y, /** @type {number} */ w, /** @type {number} */ h) => ({
      data: Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => pixels[i % pixels.length]),
    })),
    /** @param {number} w @param {number} h */
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData,
  };
  /** @type {() => object} */
  const createCanvas = () => {
    const canvas = { getContext: () => ({ ...source, canvas }), width: 0, height: 0 };
    return canvas;
  };
  const createElement = vi.fn(createCanvas);
  const documentMock = { createElement, hidden: false };
  vi.stubGlobal('document', documentMock);
  /** @type {{ img: CanvasImageSource, rect: number[], alpha: number, blend: string }[]} */
  const draws = [];
  const output = {
    canvas: { width: 640, height: 360 },
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    setTransform: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    fillRect: vi.fn(),
    save: vi.fn(),
    restore() { this.globalAlpha = 1; this.globalCompositeOperation = 'source-over'; },
    /** @param {CanvasImageSource} img @param {...number} rect */
    drawImage(img, ...rect) { draws.push({ img, rect, alpha: this.globalAlpha, blend: this.globalCompositeOperation }); },
  };
  const drawingContext = /** @type {CanvasRenderingContext2D} */ (/** @type {unknown} */ (output));
  return { source, output: drawingContext, draws, createElement, documentMock };
}

// 合成畫布由模組保留，必須和每個測試新建的 document 一起重建。
/** @type {typeof import('../../public/js/engine/background-effects.js')} */
let effectsModule;
/** @type {typeof import('../../public/js/engine/render.js').drawScene} */
let drawScene;
/** @type {typeof import('../../public/js/game/travel.js').prepareArrival} */
let prepareArrival;
beforeEach(async () => {
  vi.resetModules();
  [effectsModule, { drawScene }, { prepareArrival }] = await Promise.all([
    import('../../public/js/engine/background-effects.js'),
    import('../../public/js/engine/render.js'),
    import('../../public/js/game/travel.js'),
  ]);
});

const desktop = { now: 1600, reduced: false, replay: null, view: { whole: true } };
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** 用 drawScene 畫整個場景（背景是 640×360 的同一張圖）。 @param {CanvasRenderingContext2D} output */
function sceneDrawer(output) {
  const { w, h } = content.world;
  const player = { pos: [320, 310], moving: false };
  const sprites = /** @type {Sprites} */ (/** @type {unknown} */ ({
    frame: () => ({ ...bg, sx: 0, sy: 0, sw: w, sh: h }),
  }));
  /** @type {DrawView} */
  const view = { now: 1600, scale: 1, camX: 0, camY: 0, viewW: w, viewH: h, whole: true, focus: null, objects: [], t: (key) => key };
  const minimal = { world: content.world, player: content.player };
  /** @param {Scene} scene */
  const draw = (scene) => drawScene(output, /** @type {Game} */ (/** @type {unknown} */ ({ content: minimal, scene, player })), sprites, view);
  return { draw };
}

describe('背景像素遮罩', () => {
  it('篩選色相、飽和度和明度，支援跨 0 度的色相範圍', () => {
    expect(effectsModule.matchesBackgroundPixel(91, 225, 251, select)).toBe(true);
    expect(effectsModule.matchesBackgroundPixel(171, 89, 230, select)).toBe(false);
    expect(effectsModule.matchesBackgroundPixel(245, 252, 252, select)).toBe(false);
    expect(effectsModule.matchesBackgroundPixel(49, 95, 155, select)).toBe(false);
    /** @type {BackgroundPixelSelection} */
    const red = { ...select, hue: [345, 15] };
    expect(effectsModule.matchesBackgroundPixel(255, 21, 44, red)).toBe(true);
    expect(effectsModule.matchesBackgroundPixel(255, 44, 21, red)).toBe(true);
  });

  it('從來源影格讀像素一次，之後重用遮罩，保留選中的原色並還原繪圖狀態', () => {
    const { source, output, draws } = fakeCanvases();
    const effect = { ...pulse };
    effectsModule.drawBackgroundEffects(output, [effect], bg, destination, desktop);
    effectsModule.drawBackgroundEffects(output, [effect], { ...bg }, destination, { ...desktop, now: 2000 });
    expect(source.drawImage).toHaveBeenCalledExactlyOnceWith(bg.img, 11, 20, 2, 1, 0, 0, 2, 1);
    expect(source.getImageData).toHaveBeenCalledExactlyOnceWith(0, 0, 2, 1);
    expect([...source.putImageData.mock.calls[0][0].data]).toEqual([91, 225, 251, 255, 10, 0, 22, 0]);
    expect(draws).toHaveLength(2);
    expect(draws[1].img).toBe(draws[0].img);
    expect(draws[0]).toMatchObject({ rect: [0, 0, 2, 1, 6, 8, 4, 2], alpha: 0.12, blend: 'lighter' });
    expect(output.globalCompositeOperation).toBe('source-over');
    expect(output.globalAlpha).toBe(1);
  });
});

describe('背景動畫', () => {
  it('呼吸光依相位升降及回到起點，燈號有各自相位和長短不同的明暗段', () => {
    expect(effectsModule.backgroundPhase(pulse, 3200)).toBe(0);
    expect([0, 800, 1600, 2400, 3200].map((now) => effectsModule.backgroundLevel('pulse', effectsModule.backgroundPhase(pulse, now))))
      .toEqual([0, expect.closeTo(0.5), 1, expect.closeTo(0.5), 0]);
    const levels = [0, 190, 490, 790, 1790, 1800].map((now) => effectsModule.backgroundLevel('blink', effectsModule.backgroundPhase(blink, now)));
    expect(levels).toEqual([1, 0, 0.85, 0, 1, 1]);
    expect(effectsModule.backgroundLevel('blink', effectsModule.backgroundPhase({ ...blink, phase: 0.65 }, 0))).toBe(0);
  });

  it('流動光帶只重畫來源相同位置的整數條帶，方向會改變亮點位置', () => {
    const { output, draws } = fakeCanvases();
    const phase = { ...desktop, now: 800 };
    effectsModule.drawBackgroundEffects(output, [{ ...flow }], bg, destination, phase);
    effectsModule.drawBackgroundEffects(output, [{ ...flow, flow: { span: 2, direction: 'left' } }], bg, destination, phase);
    expect(draws.map(({ rect }) => rect[0])).toEqual([0, 1, 3, 11, 13, 15]);
    expect(draws.map(({ rect }) => rect[4])).toEqual([4, 6, 10, 26, 30, 34]);
  });

  it('小數倍率先在原圖尺寸合成，使用與背景相同的整數座標縮放', () => {
    const { output, draws, createElement, source } = fakeCanvases();
    const overlay = { width: 16, height: 1, getContext: () => overlayContext };
    const overlayContext = { ...output, canvas: overlay, drawImage: vi.fn(), clearRect: vi.fn() };
    const effect = { ...pulse };
    effectsModule.prepareBackgroundEffects([effect], bg, 'whole');
    createElement.mockReturnValueOnce(overlay);
    const box = /** @type {Rect} */ ([4, 8, 28, 2]);
    effectsModule.drawBackgroundEffects(output, [effect], bg, box, desktop);
    effectsModule.drawBackgroundEffects(output, [effect], bg, box, desktop);
    effectsModule.drawBackgroundEffects(output, [effect], bg, box, { ...desktop, now: 0 }); // 呼吸光全暗，只清上一幀
    effectsModule.drawBackgroundEffects(output, [effect], bg, box, { ...desktop, now: 0 });
    expect(draws).toEqual(Array.from({ length: 2 }, () => ({
      img: overlay, rect: [0, 0, 16, 1, ...box], alpha: 1, blend: 'lighter',
    })));
    expect(output.rect).toHaveBeenCalledWith(5, 8, 5, 2);
    expect(output.clip).toHaveBeenCalledTimes(2);
    expect(overlayContext.clearRect.mock.calls).toEqual([[1, 0, 2, 1], [1, 0, 2, 1]]);
    expect(overlayContext.drawImage.mock.calls[0].slice(1)).toEqual([0, 0, 2, 1, 1, 0, 2, 1]);
    effectsModule.drawBackgroundEffects(output, [effect], bg, box, { ...desktop, replay: {} });
    expect(output.clip).toHaveBeenCalledTimes(2); // 重播保留整張合成，避免影響粒子反鋸齒
    expect(draws).toHaveLength(3);
    expect(source.getImageData).toHaveBeenCalledTimes(1);
  });

  it('遮罩完成後不再過濾，從呼吸光切換到全部或更換背景畫格才重查', () => {
    fakeCanvases();
    const effects = [{ ...pulse }, { ...blink }];
    const filter = vi.spyOn(effects, 'filter');
    expect(effectsModule.prepareBackgroundEffects(effects, bg, 'pulse')).toBe(true);
    expect(effectsModule.prepareBackgroundEffects(effects, { ...bg }, 'pulse')).toBe(true);
    expect(filter).toHaveBeenCalledTimes(1);
    expect(effectsModule.prepareBackgroundEffects(effects, bg, 'whole')).toBe(true);
    expect(effectsModule.prepareBackgroundEffects(effects, bg, 'pulse')).toBe(true);
    expect(effectsModule.prepareBackgroundEffects(effects, bg, 'whole')).toBe(true);
    expect(filter).toHaveBeenCalledTimes(2);
    expect(effectsModule.prepareBackgroundEffects(effects, { ...bg, sx: 20 }, 'whole')).toBe(true);
    expect(filter).toHaveBeenCalledTimes(3);
  });

  it('減少動態、特效關閉、分頁隱藏或無配置時不讀像素也不加亮', () => {
    const { output, draws, createElement, documentMock } = fakeCanvases();
    effectsModule.drawBackgroundEffects(output, [pulse], bg, destination, { ...desktop, reduced: true });
    effectsModule.drawBackgroundEffects(output, [pulse], bg, destination, { ...desktop, view: { whole: true, bgFxOff: true } });
    effectsModule.drawBackgroundEffects(output, undefined, bg, destination, desktop);
    documentMock.hidden = true;
    effectsModule.drawBackgroundEffects(output, [pulse], bg, destination, desktop);
    expect(createElement).not.toHaveBeenCalled();
    expect(output.save).not.toHaveBeenCalled();
    expect(draws).toEqual([]);
  });

  it('手機與重播只預備呼吸遮罩，重播的亮度降到兩成', () => {
    const { output, draws, createElement, source } = fakeCanvases();
    const effects = [{ ...pulse }, blink, flow];
    effectsModule.drawBackgroundEffects(output, effects, bg, destination, { ...desktop, view: { whole: false } });
    effectsModule.drawBackgroundEffects(output, effects, bg, destination, { ...desktop, replay: {} });
    expect(source.getImageData).toHaveBeenCalledExactlyOnceWith(0, 0, 2, 1);
    expect(createElement).toHaveBeenCalledTimes(2); // 共用讀回的暫存畫布＋呼吸光遮罩
    expect(draws.map(({ alpha }) => alpha)).toEqual([0.12, 0.024]);
  });

  it('正常渲染入口依場景設定準備背景遮罩，同一張背景只讀回一次像素', () => {
    const { output, draws, createElement, source } = fakeCanvases([91, 225, 251, 255, 118, 175, 245, 255, 243, 186, 252, 255]);
    vi.spyOn(performance, 'now').mockReturnValue(0); // 時間不動：一幀內就做完
    const { draw } = sceneDrawer(output);
    draw({ ...content.scenes.lobby, bgFx: undefined });
    expect(createElement).not.toHaveBeenCalled();
    expect(draws).toHaveLength(1);
    draw(content.scenes.platformdb);
    expect(source.getImageData).toHaveBeenCalledTimes(1);
    // 一張共用讀回的暫存畫布＋十個遮罩
    expect(createElement).toHaveBeenCalledTimes(content.scenes.platformdb.bgFx.length + 1);
    expect(draws[1].img).toBe(bg.img);
    expect(draws[2].blend).toBe('lighter');
  });

  it('預算不夠時先畫原圖，之後幾幀逐步補上；重訪不再讀像素', () => {
    const { output, draws, source } = fakeCanvases([91, 225, 251, 255, 118, 175, 245, 255, 243, 186, 252, 255]);
    let clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (clock += 3)); // 每做一步就超過一半的預算
    const { draw } = sceneDrawer(output);
    const scene = structuredClone(content.scenes.platformdb); // 上一個測試的遮罩快取在原本的效果物件上
    const effects = scene.bgFx.length;
    /** @type {number[]} */
    const lit = [];
    for (let i = 0; i < effects + 2; i++) {
      const before = draws.length;
      draw(scene);
      lit.push(draws.length - before - 1);
    }
    expect(lit[0]).toBe(0); // 首幀只花在讀像素，只畫原圖
    expect(lit.at(-1)).toBeGreaterThan(0);
    expect(lit).toEqual([...lit].sort((a, b) => a - b)); // 只增不減
    expect(source.getImageData).toHaveBeenCalledTimes(1);
    draw({ ...content.scenes.lobby, bgFx: undefined });
    const again = draws.length;
    draw(scene);
    expect(draws.length - again - 1).toBe(lit.at(-1));
    expect(source.getImageData).toHaveBeenCalledTimes(1);
  });

  it('來源畫格換了就重讀；讀不到像素時只畫原圖，也不再重試', () => {
    const { output, draws, source } = fakeCanvases();
    const effect = { ...pulse };
    effectsModule.drawBackgroundEffects(output, [effect], bg, destination, desktop);
    effectsModule.drawBackgroundEffects(output, [effect], { ...bg, sx: 12 }, destination, desktop);
    expect(source.getImageData).toHaveBeenCalledTimes(2);
    expect(source.drawImage.mock.calls[1]).toEqual([bg.img, 13, 20, 2, 1, 0, 0, 2, 1]);
    const tainted = { ...pulse };
    source.getImageData.mockImplementation(() => { throw new Error('tainted'); });
    draws.length = 0;
    effectsModule.drawBackgroundEffects(output, [tainted], { ...bg, img: /** @type {HTMLImageElement} */ ({}) }, destination, desktop);
    effectsModule.drawBackgroundEffects(output, [tainted], { ...bg, img: /** @type {HTMLImageElement} */ ({}) }, destination, desktop);
    expect(draws).toEqual([]);
  });

  it('過場時分批準備：讓出主執行緒、做完就停；減少動態或特效關閉之後不預先準備', async () => {
    vi.useFakeTimers();
    try {
      const { output, source, createElement } = fakeCanvases([91, 225, 251, 255, 118, 175, 245, 255, 243, 186, 252, 255]);
      let clock = 0;
      vi.spyOn(performance, 'now').mockImplementation(() => (clock += 3));
      const effects = structuredClone(content.scenes.platformdb.bgFx);
      const frame = { ...bg, sx: 0, sy: 0, sw: 640, sh: 360 };
      effectsModule.prepareBackgroundEffectsSoon(effects, frame, 'whole');
      expect(source.getImageData).not.toHaveBeenCalled(); // 不在呼叫當下做
      await vi.advanceTimersByTimeAsync(0);
      expect(source.getImageData).toHaveBeenCalledTimes(1);
      const firstSlice = createElement.mock.calls.length;
      await vi.runAllTimersAsync();
      expect(createElement.mock.calls.length).toBeGreaterThan(firstSlice);
      expect(vi.getTimerCount()).toBe(0);
      expect(effectsModule.prepareBackgroundEffects(effects, frame, 'whole', 0)).toBe(true);

      effectsModule.drawBackgroundEffects(output, effects, frame, destination, { ...desktop, reduced: true });
      const later = structuredClone(effects);
      effectsModule.prepareBackgroundEffectsSoon(later, frame, 'whole');
      await vi.runAllTimersAsync();
      expect(source.getImageData).toHaveBeenCalledTimes(1);
      effectsModule.drawBackgroundEffects(output, effects, frame, destination, desktop);
    } finally {
      vi.useRealTimers();
    }
  });

  it('換場景時依目的地的背景與鏡頭準備遮罩；減少動態、沒有光效或圖還沒載好就不做', async () => {
    vi.useFakeTimers();
    try {
      const { source } = fakeCanvases([91, 225, 251, 255, 118, 175, 245, 255, 243, 186, 252, 255]);
      const scenes = { platformdb: structuredClone(content.scenes.platformdb), plaza: { ...content.scenes.plaza, bgFx: undefined } };
      const frame = vi.fn(() => ({ ...bg, sx: 0, sy: 0, sw: 640, sh: 360 }));
      let reduced = true;
      const ctx = /** @type {import('../../types/ctx').Ctx} */ (/** @type {unknown} */ ({
        content: { scenes }, sprites: { frame }, layout: { whole: false }, reduced: () => reduced,
      }));
      prepareArrival(ctx, 'platformdb');
      reduced = false;
      prepareArrival(ctx, 'plaza');
      prepareArrival(/** @type {typeof ctx} */ ({ ...ctx, sprites: null }), 'platformdb');
      await vi.runAllTimersAsync();
      expect(source.getImageData).not.toHaveBeenCalled();
      prepareArrival(ctx, 'platformdb');
      expect(frame).toHaveBeenCalledWith('room-platformdb', expect.any(Number));
      await vi.runAllTimersAsync();
      // 手機鏡頭只準備兩個呼吸光，讀回的範圍是它們的外框
      expect(source.getImageData).toHaveBeenCalledExactlyOnceWith(0, 0, 247, 286);
    } finally {
      vi.useRealTimers();
    }
  });

  it('擺位工具匯出整份 scene.json 時保留背景效果', () => {
    const original = content.scenes.platformdb;
    const current = structuredClone(original);
    current.objects[0].x += 1;
    const exported = JSON.parse(sceneJson(original, changesBetween(original, current)));
    expect(exported).toEqual(current);
  });
});
