// @ts-check
// 粒子與字牌的畫布呼叫：核心的氣氛粒子（engine/motion.js 的 drawAmbient，含煙火）、互動的灰塵星星（drawBurst）、
// 特效引擎的特效粒子（fx-engine 的 draw、drawTop）與功能模組的小字牌（drawChip）。
import { describe, expect, it } from 'vitest';
import { ambientLayers, burst, createMotionState, drawAmbient, drawBurst } from '../../public/js/engine/motion.js';
import { drawChip } from '../../public/js/engine/render.js';
import { canvasLog } from '../helpers/fake-canvas.js';
import { content } from '../helpers/content.js';
import { engine, run } from '../helpers/fx-run.js';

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
 * 記錄單幀、單層的畫布輸出。
 * @param {string} type @param {any} m @param {number} now
 * @param {typeof CAMERAS[number]} cam @param {{ over: boolean, budget: number }} pass 上層或下層、還能畫幾次
 */
function ambient(type, m, now, cam, { over, budget }) {
  const { g, log } = canvasLog(1920);
  const { scale, phone, camX, camY, viewW, viewH } = cam;
  const wx = (/** @type {number} */ v) => (v - camX) * scale;
  const wy = (/** @type {number} */ v) => (v - camY) * scale;
  const draws = drawAmbient(g, ambientLayers(m, type), 'scene:' + type, now, over, { wx, wy, scale, phone, camX, camY, viewW, viewH, world: WORLD }, budget);
  const painted = log.filter(([method]) => ['fillRect', 'fill', 'stroke'].includes(method));
  expect(draws, type).toBe(painted.length);
  expect(g.globalAlpha).toBe(1);
  return { log, draws };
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
  it.each(Object.keys(raw.ambient.types))('%s 的上下層、桌機與手機裁切、時間變化', (type) => {
    const layers = raw.ambient.types[type];
    for (const cam of CAMERAS) for (const over of [false, true]) {
      const frames = TIMES.map((now) => ambient(type, raw, now, cam, { over, budget: Infinity }));
      if (!layers.some((/** @type {{ over?: boolean }} */ layer) => Boolean(layer.over) === over)) {
        expect(frames.every(({ draws }) => draws === 0)).toBe(true);
        continue;
      }
      if (!cam.phone) {
        expect(frames.some(({ draws }) => draws > 0)).toBe(true);
        expect(frames[0].log).not.toEqual(frames[1].log);
      }
      const shapes = frames.flatMap(({ log }) => log).filter(([method]) => ['fillRect', 'ellipse', 'moveTo', 'lineTo'].includes(method));
      // 畫在鏡頭邊緣的粒子仍可部分超出去，保留形狀所需的邊界。
      const margin = 180 * cam.scale;
      for (const [, x, y] of shapes) {
        expect(x).toBeGreaterThanOrEqual(-margin);
        expect(x).toBeLessThanOrEqual(cam.viewW * cam.scale + margin);
        expect(y).toBeGreaterThanOrEqual(-margin);
        expect(y).toBeLessThanOrEqual(cam.viewH * cam.scale + margin);
      }
    }
  });

  it('預算用完就停、沒有氣氛或預算是 0 時不畫', () => {
    for (const type of ['motes', 'petalRain', 'sparks']) {
      for (const budget of [1, 5, 13]) {
        const { draws } = ambient(type, raw, 4321, CAMERAS[1], { over: true, budget });
        expect(draws).toBeLessThanOrEqual(budget);
      }
    }
    expect(ambient('motes', raw, 4321, CAMERAS[0], { over: true, budget: 0 }).log).toEqual([]);
    expect(ambient('nothing', raw, 4321, CAMERAS[0], { over: true, budget: 99 }).log).toEqual([]);
  });

  it('煙火先升空，爆開受預算與裝置的射線數限制，最後歸零', () => {
    const draw = (/** @type {number} */ now, cam = CAMERAS[0], budget = Infinity) =>
      ambient('fireworks', EXTRA, now, cam, { over: true, budget });
    expect(draw(0).draws).toBe(1);
    expect(draw(600).draws).toBe(14);
    expect(draw(600, { ...CAMERAS[0], phone: true }).draws).toBe(6);
    expect(draw(600, CAMERAS[0], 5).draws).toBe(5);
    expect(draw(850).log).toContainEqual(['=', 'globalAlpha', 1 - (850 - 460) / 940]);
    expect(draw(1400).draws).toBe(0);
  });

  it('碎片、彩帶、補丁和星火各自繪製，手機略過光暈與拖尾，未知形狀不畫', () => {
    for (const over of [false, true]) {
      const desktop = ambient('mixed', EXTRA, 1234.5, CAMERAS[0], { over, budget: Infinity });
      const phone = ambient('mixed', EXTRA, 1234.5, { ...CAMERAS[0], phone: true }, { over, budget: Infinity });
      expect(desktop.draws).toBeGreaterThan(phone.draws);
      expect(phone.draws).toBeGreaterThan(0);
      const colors = desktop.log.filter(([method, key]) => method === '=' && key === 'fillStyle').map((call) => call[2]);
      expect(colors).toEqual(expect.arrayContaining(over ? ['#a7f070'] : ['#73eff7', '#ff77a8']));
      expect(colors).not.toContain('#fff');
    }
  });

  it('互動的灰塵、星星與水花各有形狀，隨時間淡出並清掉', () => {
    const { g, log } = canvasLog(1920);
    const visual = createMotionState();
    for (const [i, kind] of ['dust', 'egg', 'impact', 'splash'].entries()) burst(visual, raw, false, kind, 100 + i * 40, 200, i * 50);
    const wx = (/** @type {number} */ v) => v * 2.5, wy = (/** @type {number} */ v) => v * 2.5 - 7;
    for (let now = 0; now < 900; now += 37) drawBurst(g, visual, raw, now, wx, wy, 2.5);
    expect(log.some(([method]) => method === 'arc')).toBe(true);
    const sizes = log.filter(([method]) => method === 'fillRect').map(([, , , w, h]) => [w, h]);
    expect(sizes).toEqual(expect.arrayContaining([[9, 3], [3, 9], [3, 6]]));
    expect(log.some(([method, key, value]) => method === '=' && key === 'globalAlpha' && value > 0 && value < 0.5)).toBe(true);
    expect(visual.particles).toHaveLength(0);
    expect(g.globalAlpha).toBe(1);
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

  it('每一級、影子、上下兩層、最上層和兩種鏡頭都能畫，且還原 alpha', () => {
    /** @type {Record<string, any[][]>} */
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
      for (const layer of ['under', 'over', 'top']) {
        const counts = log.filter(([method]) => method === layer).map(([, n]) => n);
        expect(counts.some((n) => n > 0), `${level} ${layer}`).toBe(true);
      }
      expect(g.globalAlpha).toBe(1);
      out[`${level} ${shadow}`] = log;
    }
    const all = Object.values(out).flat();
    expect(all).toContainEqual(['=', 'globalCompositeOperation', 'lighter']);
    expect(out['std #1a1c2c']).toContainEqual(['=', 'fillStyle', '#1a1c2c']);
    const withoutShadow = out['std null'];
    expect(withoutShadow).not.toContainEqual(['=', 'fillStyle', '#1a1c2c']);
    expect(all.some(([method, x, y, w, h]) => method === 'fillRect' && x !== y && w > 0 && h > 0)).toBe(true);
    expect(all.some(([method, key, value]) => method === '=' && key === 'globalAlpha' && value > 0 && value < 1)).toBe(true);
  });
});

describe('小字牌', () => {
  it('drawChip：各種倍率與小數中心，背景包住字並置中', () => {
    for (const scale of [0.5, 1, 1.5, 2.37, 3]) for (const text of ['1', '可以避免', 'Built']) {
      for (const [cx, cy] of [[10.3, 20.5], [400, 300.75], [799.5, 0]]) {
        const { g, log } = canvasLog(800);
        drawChip(g, text, cx, cy, Math.max(8, Math.round(7 * scale)), scale, { bg: '#ffcd75', fg: '#1a1c2c' });
        const [, x, y, w, h] = log.find(([method]) => method === 'fillRect') ?? [];
        expect(log).toContainEqual(['fillText', text, Math.round(cx), Math.round(cy)]);
        expect(Math.abs(x + w / 2 - cx)).toBeLessThanOrEqual(1);
        expect(Math.abs(y + h / 2 - cy)).toBeLessThanOrEqual(1);
        expect(w).toBeGreaterThan(g.measureText(text).width);
        expect(g.fillStyle).toBe('#1a1c2c');
      }
    }
  });
});
