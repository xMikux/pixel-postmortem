// @ts-check
// 氣氛粒子熱路徑的回歸：模擬狀態與畫出來的結果要跟改動前逐位元相同。
// 雜湊是在改動前（commit 376d564）的程式上記下來的。改了 ambient.js、schedule.js、draw.js 之後，
// 每一顆粒子的每個欄位（含 -0 與 NaN）、亂數用了幾次、每一筆畫上去的方塊與線段（連同當時的顏色、透明度、混合方式）都要一模一樣。
// 畫布用「畫的那一下的有效狀態」記錄：不記沒有被用到的屬性設定（例如沒有描邊的層設的 strokeStyle），
// 所以只改呼叫順序、不改畫面的寫法不會讓這裡變，畫面真的變了才會。
import { describe, expect, it } from 'vitest';
import { createFxEngine } from '../../public/js/game/features/fx-engine.js';
import { seededRng } from '../../public/js/game/features/replay/rules.js';
import { content } from '../helpers/content.js';

/** @param {unknown} value */
async function sha(value) {
  const text = JSON.stringify(value, (_k, v) => {
    if (typeof v !== 'number') return v;
    if (Object.is(v, -0)) return '-0';
    return Number.isFinite(v) ? v : String(v);
  });
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const WORLD = { w: content.world.w, h: content.world.h };

/** fx.json 沒用到的種類、形狀與選項也各來一層（雨、漂、滑、遊走、各種形狀、影子、拖尾、光暈、好奇、自己的 home）。 */
const EXTRA = {
  rainy: [
    { kind: 'rain', n: 40, size: [4, 6], alpha: 0.6, colors: ['#73eff7', '#41a6f6'], ms: [500, 800], drift: -40, splash: 0.5, over: true },
    { kind: 'drift', n: 20, size: [1, 2], colors: ['#f4f4f4'], speed: 9, band: [0.2, 0.8], glow: 3, curious: true, home: 1.6 },
  ],
  shapes: [
    { kind: 'slide', shape: 'dash', n: 16, size: [1, 3], colors: ['#ffcd75'], ms: [4000, 6000], sway: 3, trail: 3, flee: 2 },
    { kind: 'wander', shape: 'plus', n: 16, size: [2, 3], colors: ['#a7f070', '#38b764'], ms: [3000, 5000], sway: 12, blink: true, curious: true, glow: 2, add: true },
    { kind: 'fall', shape: 'bar', n: 24, size: [2, 3], colors: ['#ff77a8', '#ffcd75'], ms: [6000, 9000], drift: 30, trail: 2, twinkle: 0.4 },
    { kind: 'fall', shape: 'petal', n: 24, size: [2, 4], colors: ['#ff77a8'], ms: [6000, 9000], sway: 6, shadow: '#1a1c2c' },
    { kind: 'puff', n: 12, size: [6, 10], colors: ['#94b0c2'], ms: [3000, 5000], rise: 30, sway: 4, wake: 2, gather: 2 },
    { kind: 'fog', n: 10, size: [16, 24], colors: ['#566c86'], ms: [20000, 30000], flat: 0.3, over: true },
    { kind: 'sparks', n: 12, size: [5, 8], colors: ['#ffcd75'], ms: [600, 900], on: 0.4, drops: 3, band: [0.1, 0.9], shadow: '#333c57', over: true },
    { kind: 'rise', shape: 'sheet', n: 18, size: [2, 3], colors: ['#f4f4f4'], ms: [5000, 7000], sway: 5, shadow: '#1a1c2c' },
    { kind: 'fall', shape: 'shard', n: 18, size: [2, 4], colors: ['#73eff7'], ms: [5000, 7000], glow: 2, trail: 1 },
  ],
};
const CFG = { ...content.fx, ambient: { ...content.fx.ambient, ...EXTRA } };
const TYPES = [...new Set([...Object.keys(CFG.ambient), ...Object.keys(content.motion.ambient.types), 'rain'])];

/**
 * 玩家：走過整個場景（中間轉彎、停一下）、站著不動好幾秒（螢火蟲好奇）、瞬移、再走回來。
 * @param {number} t 秒
 */
function actorAt(t) {
  const { w, h } = WORLD;
  if (t < 3) return { x: 40 + t * 200, y: h * 0.55 + Math.sin(t * 3) * 40, vx: 200, vy: Math.cos(t * 3) * 120, moving: true, stillMs: 0 };
  if (t < 7) return { x: 640, y: h * 0.55, vx: 0, vy: 0, moving: false, stillMs: (t - 3) * 1000 };
  if (t < 8) return { x: w * 0.3, y: h * 0.4, vx: 0, vy: 0, moving: false, stillMs: 0 };
  return { x: w * 0.3 + (t - 8) * 90, y: h * 0.4 + (t - 8) * 30, vx: 90, vy: 30, moving: true, stillMs: 0 };
}

/** 每幀的 dt：大多是 1/60，夾幾個 0、長的、不整齊的。 @param {number} i */
const dtAt = (i) => (i % 97 === 13 ? 0 : i % 61 === 7 ? 0.1 : i % 43 === 5 ? 1 / 30 + 0.003 : 1 / 60);

/** 這一份引擎所有會被模擬改到的狀態。 @param {ReturnType<typeof createFxEngine>} e */
function snapshotState(e) {
  const st = e.state;
  return {
    layers: st.layers.map((L) => ({ parts: L.parts.map((/** @type {object} */ p) => Object.entries(p)), fw: L.fw })),
    bursts: st.bursts.map((b) => Object.entries(b)),
    gathers: st.gathers, impulses: st.impulses, rewind: st.rewind, now: st.now,
  };
}

/**
 * 記「畫上去的東西」的假畫布：fillRect 與 stroke 連同畫的那一下的有效狀態一起記，
 * 屬性設定與 save／restore 只改狀態不記。不認得的方法直接拋錯。
 * @param {number} width
 */
function effectCanvas(width) {
  /** @type {any[]} */
  const log = [];
  let state = { fillStyle: '#000', strokeStyle: '#000', globalAlpha: 1, globalCompositeOperation: 'source-over', lineWidth: 1, transform: [1, 0, 0, 1, 0, 0] };
  /** @type {typeof state[]} */
  const stack = [];
  /** @type {number[][]} */
  /** @type {(string | number)[][]} */
  let pathPts = [];
  const methods = {
    save() { stack.push({ ...state }); },
    restore() { state = stack.pop() ?? state; },
    setTransform(/** @type {number[]} */ ...m) { state.transform = m; },
    beginPath() { pathPts = []; },
    moveTo(/** @type {number} */ x, /** @type {number} */ y) { pathPts.push(['M', x, y]); },
    lineTo(/** @type {number} */ x, /** @type {number} */ y) { pathPts.push(['L', x, y]); },
    fillRect(/** @type {number[]} */ ...r) {
      log.push(['fill', r, state.fillStyle, state.globalAlpha, state.globalCompositeOperation, state.transform]);
    },
    stroke() {
      log.push(['stroke', pathPts, state.strokeStyle, state.lineWidth, state.globalAlpha, state.globalCompositeOperation, state.transform]);
    },
  };
  const g = new Proxy({ canvas: { width, height: Math.round(width * 9 / 16) } }, {
    get(obj, key) {
      if (key === 'canvas') return obj.canvas;
      if (key in methods) return /** @type {any} */ (methods)[key];
      if (key in state) return /** @type {any} */ (state)[key];
      throw new Error(`effectCanvas: ${String(key)}`);
    },
    set(_obj, key, value) {
      if (!(key in state)) throw new Error(`effectCanvas: set ${String(key)}`);
      /** @type {any} */ (state)[key] = value;
      return true;
    },
  });
  return { g: /** @type {any} */ (g), log };
}

const VIEWS = [
  { camX: 0, camY: 0, viewW: WORLD.w, viewH: WORLD.h },
  { camX: 301.5, camY: 120.25, viewW: 195, viewH: 300 },
];

/**
 * 跑一種氣氛 11 秒（中間調查聚集、推開、倒帶），每 30 幀記一次狀態與兩種鏡頭畫出來的東西。
 * @param {string} type @param {string} level
 */
function scenario(type, level) {
  const e = createFxEngine(CFG, { rng: seededRng(type.length * 31 + level.length), motion: content.motion });
  e.setLevel(level);
  e.setScene(type, WORLD);
  const states = [];
  const draws = [];
  let now = 1000;
  let t = 0;
  for (let i = 0; i < 660; i++) {
    const dt = dtAt(i);
    now += dt * 1000;
    t += dt;
    const actor = actorAt(t);
    if (i === 200) e.gather(actor.x, actor.y - 10);
    if (i === 260) e.inspect(actor.x + 20, actor.y - 8, false);
    if (i === 330) e.push(actor.x, actor.y - 10, 90, 150);
    if (i === 420) e.doorOpen(actor.x - 30, actor.y - 20);
    if (i === 480) e.replayStart(actor.x, actor.y);
    e.update(dt, now, actor);
    if (i % 30 === 29) {
      states.push(snapshotState(e));
      for (const [k, view] of VIEWS.entries()) {
        const { g, log } = effectCanvas(k ? 640 : 1280);
        log.push(['under', e.draw(g, 'under', view)]);
        log.push(['over', e.draw(g, 'over', view)]);
        draws.push(log);
      }
    }
  }
  return { states, draws };
}

/** 每一種氣氛（少、標準兩級）的狀態與畫面合起來一個雜湊，在改動前的程式上記的。 */
/** @type {Record<string, string>} */
const EXPECTED = {
  'bits': '002babe05fa04edc943202253e68154f750e15ecaf191bca2d493ae90d126d13',
  'confetti': '8d957da63a69d4c9af38d9f3cd84075cacfbaf6b2de5fde72518c5f19b5ef8fe',
  'embers': '02863d54ec02e37e265075cca89ab4f502f79003b328a6dd64b1877b07f0a9e1',
  'fireflies': 'f7a1c0c8425c70f5ee03ffd7a8b6ce713b4ed633b774252a4363ff12f71928a7',
  'fireworks': 'd07ca4a6a9ddc02f951e5f5b8745c5540073153856d02bdf485927aaf369fe6d',
  'fog': '2a2f37f26994f4d7f9b83fe04c151a52b92d26c33a8def9a7b51b894690b6128',
  'motes': '757aafb9d13b75a4f599d4c169b7ea48757463b27a0b24cc52c7c6a6ff19d62b',
  'paper': 'e66793f14f53dd795e417dbe8ab4bcf456ec240fb1869dca2ae0175c03815e71',
  'patch': '7248aa925dbad501ab41881fdccafe4c0bb7e32bf1b1585e3a4d3ad50f176a9d',
  'petalRain': '02acb2eadd0e094fac8c7255a0027a2d1782e3ea1be25e8697b05f29e0df3a29',
  'rain': '65c874afebc2360538b8748411efcbed36e13bc42107b08981702014e3ca0a72',
  'rainy': '6bc5974d7f11ea598107bf17d29c1608ce417b90f8fa7146292a1117f5038fc0',
  'shapes': 'b89d74efd57a8c43dd0cbc97fcf5672af806b4bd6efbd9434910fc66f12809a7',
  'shards': '0b46b73bb605b81d439935475d7517c433e55b845f78ecbe777a2ca97989d334',
  'sparks': '4cfc6d26a52a0f468b24a90958cfcb34e164efc1ae148a6bdf1bed3cd98575d6',
  'steam': 'b87dd8665ac86fa0fb2a98c3889040bbce6484aaacfd0f882f86752631f45df1',
};

describe('氣氛粒子熱路徑：跟改動前逐位元相同', () => {
  it('每一種氣氛都有記下的雜湊', () => {
    expect(Object.keys(EXPECTED).sort()).toEqual([...TYPES].sort());
  });

  it.each(TYPES)('%s：少與標準（有沒有光暈與拖尾），模擬狀態與畫出來的東西', async (type) => {
    const low = scenario(type, 'low');
    const std = scenario(type, 'std');
    expect(await sha([low, std])).toBe(EXPECTED[type]);
  });
});
