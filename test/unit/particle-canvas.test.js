// @ts-check
// 粒子與字牌的畫布呼叫：核心的氣氛粒子（engine/motion.js 的 drawAmbient，含煙火）、互動的灰塵星星（drawBurst）、
// 特效引擎的特效粒子（fx-engine 的 draw、drawTop）與功能模組的小字牌（drawChip）。
// 固定的輸入（每一種氣氛、幾個固定的時間、桌機與手機、鏡頭移動、預算用完）給記錄呼叫的假畫布畫，
// 全部呼叫與回傳值的雜湊要跟整理參數之前記下的一模一樣。
import { describe, expect, it } from 'vitest';
import { ambientLayers, burst, createMotionState, drawAmbient, drawBurst } from '../../public/js/engine/motion.js';
import { drawChip } from '../../public/js/engine/render.js';
import { canvasLog } from '../helpers/canvas-log.js';
import { content } from '../helpers/content.js';
import { engine, run } from '../helpers/fx-run.js';

/** 記錄的 sha256（十六進位）。 @param {unknown} value */
async function sha(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** @type {any} */
const raw = content.motion;

const WORLD = { w: 960, h: 540 };
const TIMES = [0, 1234.5, 7777, 31000, 98765.25];

/** 桌機（整個世界在畫面裡）、手機（放大、鏡頭在中間）、手機鏡頭貼右下。 */
const CAMERAS = [
  { scale: 2, phone: false, camX: 0, camY: 0, viewW: 960, viewH: 540 },
  { scale: 3.1, phone: true, camX: 301.5, camY: 120.25, viewW: 195, viewH: 300 },
  { scale: 2.5, phone: true, camX: 765, camY: 240, viewW: 195, viewH: 300 },
];

/**
 * 呼叫 drawAmbient，把畫了幾次也記進同一份記錄。
 * @param {any} g @param {any[]} log @param {string} type @param {any} m @param {number} now
 * @param {typeof CAMERAS[number]} cam @param {{ over: boolean, budget: number }} pass 上層或下層、還能畫幾次
 */
function ambient(g, log, type, m, now, cam, { over, budget }) {
  const { scale, phone, camX, camY, viewW, viewH } = cam;
  const wx = (/** @type {number} */ v) => (v - camX) * scale;
  const wy = (/** @type {number} */ v) => (v - camY) * scale;
  const draws = drawAmbient(g, ambientLayers(m, type), 'scene:' + type, now, over, { wx, wy, scale, phone, camX, camY, viewW, viewH, world: WORLD }, budget);
  log.push(['draws', draws]);
}

/** 設定檔沒有用到的種類與選項（煙火、碎片、彩帶、補丁、光暈、拖尾）也各畫一層。 */
const EXTRA = {
  ...raw,
  ambient: {
    ...raw.ambient,
    types: {
      fireworks: [{ kind: 'fireworks', n: 1, phone: 1, size: [2, 2], alpha: 1, colors: ['#ffcd75', '#ff77a8', '#f4f4f4'], ms: [1000, 1000], over: true, rays: 14, phoneRays: 6 }],
      mixed: [
        { kind: 'shards', n: 20, phone: 5, size: [2, 4], alpha: 0.8, colors: ['#73eff7'], ms: [6000, 9000], over: false, sway: 4, glow: 2, trail: 2 },
        { kind: 'confetti', n: 24, phone: 6, size: [2, 3], alpha: 0.9, colors: ['#ff77a8', '#ffcd75'], ms: [7000, 9000], over: false, drift: 30, trail: 1 },
        { kind: 'patch', n: 18, phone: 4, size: [3, 5], alpha: 0.5, colors: ['#a7f070'], ms: [8000, 12000], over: true, sway: 8, glow: 3, trail: 3 },
        { kind: 'sparks', n: 30, phone: 10, size: [5, 8], alpha: 0.75, colors: ['#ffcd75'], ms: [600, 900], over: true, on: 0.4, dot: 3, band: [0.1, 0.4] },
        { kind: 'unknown', n: 5, phone: 2, size: [2, 2], alpha: 1, colors: ['#fff'], ms: [1000, 1000], over: true },
      ],
    },
  },
};

describe('核心的氣氛粒子', () => {
  it('每一種氣氛、每個時間、桌機與手機、上下兩層：畫布呼叫跟原本一樣', async () => {
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const type of Object.keys(raw.ambient.types)) {
      const { g, log } = canvasLog(1920);
      for (const now of TIMES) for (const cam of CAMERAS) for (const over of [false, true]) ambient(g, log, type, raw, now, cam, { over, budget: 1e9 });
      out[type] = log;
    }
    expect(Object.keys(out)).toHaveLength(10);
    const calls = new Set(Object.values(out).flatMap((log) => /** @type {any[]} */ (log).map((call) => call[0])));
    expect([...calls].sort()).toEqual(['=', 'beginPath', 'draws', 'ellipse', 'fill', 'fillRect', 'lineTo', 'moveTo', 'restore', 'save', 'stroke']);
    // 非線條形狀不再設 strokeStyle 之後更新（舊記錄濾掉 2,489 筆未呼叫 stroke 的 strokeStyle 設定後完全一致；見 motion-ambient.test.js）
    expect(await sha(out)).toBe('a487932a0bc4ee31577b5249cae487017f32f70ed4ad115f422e93770f4440b9');
  });

  it('預算用完就停、沒有氣氛或預算是 0 時不畫', async () => {
    const { g, log } = canvasLog(1920);
    for (const type of ['motes', 'petalRain', 'sparks']) for (const budget of [1, 5, 13]) ambient(g, log, type, raw, 4321, CAMERAS[1], { over: true, budget });
    ambient(g, log, 'motes', raw, 4321, CAMERAS[0], { over: true, budget: 0 });
    ambient(g, log, 'nothing', raw, 4321, CAMERAS[0], { over: true, budget: 99 });
    // 舊記錄濾掉 29 筆未呼叫 stroke 的 strokeStyle 設定後完全一致
    expect(await sha(log)).toBe('891c7b6b8c3a6f8c5062c90725487e2a5f362f8910795416d41da39374de79f7');
  });

  it('煙火（升空、炸開、預算）與設定檔沒用到的種類：畫布呼叫跟原本一樣', async () => {
    const { g, log } = canvasLog(1920);
    for (let now = 0; now < 30000; now += 173) for (const cam of CAMERAS) ambient(g, log, 'fireworks', EXTRA, now, cam, { over: true, budget: now % 2 ? 1e9 : 5 });
    for (const now of TIMES) for (const cam of CAMERAS) for (const over of [false, true]) ambient(g, log, 'mixed', EXTRA, now, cam, { over, budget: 1e9 });
    expect(log.some((call) => call[0] === 'ellipse')).toBe(true);
    // 舊記錄濾掉 370 筆未呼叫 stroke 的 strokeStyle 設定後完全一致
    expect(await sha(log)).toBe('5b397d0f187d0165908b8039779d3b1cabf0f5e676dd7ef5efff16bf2a9c3bc5');
  });

  it('互動的灰塵與星星：畫布呼叫跟原本一樣', async () => {
    const { g, log } = canvasLog(1920);
    const visual = createMotionState();
    for (const [i, kind] of ['dust', 'egg', 'impact', 'splash'].entries()) burst(visual, raw, false, kind, 100 + i * 40, 200, i * 50);
    const wx = (/** @type {number} */ v) => v * 2.5, wy = (/** @type {number} */ v) => v * 2.5 - 7;
    for (let now = 0; now < 900; now += 37) drawBurst(g, visual, raw, now, wx, wy, 2.5);
    log.push(['left', visual.particles.length]);
    expect(await sha(log)).toBe('35b02b3d2c31f4d2315b0196bfa17b4b1d2acb3f355e694902c3f864d330a81b');
  });
});

describe('特效引擎的特效粒子', () => {
  /** 所有形狀（含延遲、轉動、點的粗細）各發一顆，再加幾種真的特效。 @param {ReturnType<typeof engine>} e */
  function fire(e) {
    const shapes = [
      { shape: 'ring', size: 3, size1: 20, flat: 0.4, spin: 2, w: 2 },
      { shape: 'ring', size: 6, size1: 34, flat: 1 },
      { shape: 'glint', size: 12 },
      { shape: 'beam', size: 6, size1: 3, h: 60 },
      { shape: 'beam', size: 4 },
      { shape: 'bar', size: 3, spin: 5 },
      { shape: 'plus', size: 4 },
      { shape: 'blob', size: 7, size1: 2 },
      { shape: 'leafL', size: 4 },
      { shape: 'leafR', size: 5 },
      { shape: 'px', size: 2, size1: 1 },
    ];
    for (const [i, o] of shapes.entries()) {
      e.emit({ x: 80 + i * 70, y: 200 + (i % 3) * 30, life: 0.8, color: i % 2 ? '#ffcd75' : '#73eff7', alpha: 0.9, over: i % 2 === 0, delay: i === 4 ? 0.3 : 0, ...o });
      e.emit({ space: 'top', x: 40 + i * 30, y: 60, life: 0.6, color: '#f4f4f4', alpha: 1, ...o });
    }
    e.cardGet(300, 220);
    e.doorOpen(500, 260);
    e.step(700, 300, 1, 0, { big: true });
    e.won(400, 250, { camX: 0, camY: 0, viewW: 960 });
    e.cardFly([100, 100], [600, 40], 3);
  }

  it('每一級、有沒有影子、上下兩層與最上層：畫布呼叫跟原本一樣', async () => {
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const level of ['low', 'std', 'high']) for (const shadow of [null, '#1a1c2c']) {
      const e = engine(level, 'motes', 11);
      e.state.shadow = shadow;
      let now = run(e, 0.2);
      fire(e);
      const { g, log } = canvasLog(1280);
      for (let k = 0; k < 6; k++) {
        now = run(e, 0.09, undefined, now);
        for (const view of [{ camX: 0, camY: 0, viewW: 640, viewH: 360 }, { camX: 210.5, camY: 33.25, viewW: 195, viewH: 300 }]) {
          log.push(['under', e.draw(g, 'under', view)]);
          log.push(['over', e.draw(g, 'over', view)]);
        }
        log.push(['top', e.drawTop(g, 2, 3)]);
        log.push(['top', e.drawTop(g, 1.5, 2.5)]);
      }
      out[`${level} ${shadow}`] = log;
    }
    const all = Object.values(out).flat();
    expect(all).toContainEqual(['=', 'globalCompositeOperation', 'lighter']);
    expect(/** @type {any[]} */ (out['std #1a1c2c'])).toContainEqual(['=', 'fillStyle', '#1a1c2c']);
    // 沒有描邊的層不再設 strokeStyle 之後更新（其餘呼叫逐筆相同；13 個場景截圖逐像素相同，fx-hotpath.test.js 比的是畫上去的有效狀態）
    expect(await sha(out)).toBe('089d7246a13b4950cc9c0eacec6ef67e363cb5780a3600b9526c3060f68a2729');
  });
});

describe('小字牌', () => {
  it('drawChip：各種倍率與小數中心，畫布呼叫跟原本一樣', async () => {
    const { g, log } = canvasLog(800);
    for (const s of [0.5, 1, 1.5, 2.37, 3]) for (const text of ['1', '可以避免', 'Built']) for (const [cx, cy] of [[10.3, 20.5], [400, 300.75], [799.5, 0]]) {
      drawChip(g, text, cx, cy, Math.max(8, Math.round(7 * s)), s, { bg: '#ffcd75', fg: '#1a1c2c' });
    }
    expect(await sha(log)).toBe('638ea131b2e83a8686891060a48fc00ecb51b89bec694b90439899a301f77feb');
  });
});
