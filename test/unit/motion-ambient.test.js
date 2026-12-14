// 備用氣氛粒子與核心小粒子（C9：engine/motion.js）的回歸測試：
// 在改動 motion.js 之前先以不等長 dt 連續驅動數秒，記下每一幀的粒子狀態、有效繪製結果、Math.random 呼叫與完整畫布呼叫雜湊。
// 改為純量傳遞與「只有線條形狀才設 strokeStyle」之後：
// 1. 狀態雜湊（含粒子欄位、角色動作、每筆畫上去的有效幾何與顏色／透明度、draws 回傳值）必須完全相同；
// 2. Math.random 的呼叫次數與順序完全相同（0 次）；
// 3. 畫布呼叫雜湊只能差在拿掉的無效 strokeStyle 設定（舊記錄濾掉沒呼叫 stroke 的 strokeStyle 後，雜湊與新記錄一致）。
import { describe, expect, it } from 'vitest';
import { actorPose, ambientLayers, burst, createMotionState, drawAmbient, drawBurst } from '../../public/js/engine/motion.js';
import { canvasLog } from '../helpers/canvas-log.js';
import { content } from '../helpers/content.js';
import { strictFakeCanvas } from '../helpers/fake-canvas.js';

/** 保留 -0、NaN、Infinity 的穩定 SHA-256。 @param {unknown} value */
async function sha(value) {
  const text = JSON.stringify(value, (_k, v) => {
    if (typeof v !== 'number') return v;
    if (Object.is(v, -0)) return '-0';
    return Number.isFinite(v) ? v : String(v);
  });
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * 濾掉舊記錄裡「設了 strokeStyle，但在下一顆粒子設 fillStyle／strokeStyle 或 restore 之前都沒有 stroke」的無效設定。
 * 線條形狀（rain 的 LINE、sparks 的 ZIGZAG）後面一定有 stroke，不會被濾掉。
 * @param {any[][]} log
 */
export function stripUnusedStrokeStyle(log) {
  return log.filter((entry, idx) => {
    if (entry[0] !== '=' || entry[1] !== 'strokeStyle') return true;
    for (let j = idx + 1; j < log.length; j++) {
      const next = log[j];
      if (next[0] === 'stroke') return true;
      if (next[0] === 'restore') return false;
      if (next[0] === '=' && (next[1] === 'strokeStyle' || next[1] === 'fillStyle')) return false;
    }
    return false;
  });
}

/**
 * 從完整畫布呼叫記錄還原「每一筆實際畫上去的圖元與當下有效的畫布狀態」，
 * 用來驗證每顆氣氛粒子算出來的座標、尺寸、旋轉、形狀、顏色、線寬與透明度沒有任何偏差。
 * @param {any[][]} log
 */
function effectivePaints(log) {
  /** @type {any[]} */
  const paints = [];
  let st = { fillStyle: '#000', strokeStyle: '#000', globalAlpha: 1, lineWidth: 1 };
  /** @type {typeof st[]} */
  const stack = [];
  /** @type {any[]} */
  let path = [];
  for (const entry of log) {
    const [op, a, b] = entry;
    if (op === '=') {
      if (a in st) /** @type {any} */ (st)[a] = b;
    } else if (op === 'save') {
      stack.push({ ...st });
    } else if (op === 'restore') {
      st = stack.pop() ?? st;
    } else if (op === 'beginPath') {
      path = [];
    } else if (op === 'moveTo' || op === 'lineTo' || op === 'ellipse' || op === 'arc') {
      path.push(entry);
    } else if (op === 'fillRect') {
      paints.push(['fillRect', entry.slice(1), st.fillStyle, st.globalAlpha]);
    } else if (op === 'fill') {
      paints.push(['fill', path, st.fillStyle, st.globalAlpha]);
    } else if (op === 'stroke') {
      paints.push(['stroke', path, st.strokeStyle, st.lineWidth, st.globalAlpha]);
    }
  }
  return paints;
}

const WORLD = { w: content.world.w, h: content.world.h };

/** 補齊 motion.json 沒同時打開的組合：煙火、彩帶、補丁、帶光暈與拖尾的花瓣／雨／火花／碎片，以及未知種類。 */
const MOTION_CFG = {
  ...content.motion,
  emoteDuration: content.emotes.showMs,
  ambient: {
    ...content.motion.ambient,
    types: {
      ...content.motion.ambient.types,
      extraFallback: [
        { kind: 'fireworks', n: 1, phone: 1, size: [2, 2], alpha: 1, colors: ['#ffcd75', '#ff77a8', '#f4f4f4'], ms: [1000, 1000], over: true, rays: 12, phoneRays: 6 },
        { kind: 'confetti', n: 16, phone: 5, size: [2, 3], alpha: 0.9, colors: ['#ff77a8', '#ffcd75'], ms: [7000, 9000], over: false, drift: 30, sway: 4, trail: 2 },
        { kind: 'patch', n: 14, phone: 4, size: [3, 5], alpha: 0.5, colors: ['#a7f070'], ms: [8000, 12000], over: true, sway: 8, glow: 3, trail: 2 },
        { kind: 'petals', n: 14, phone: 4, size: [2, 4], alpha: 0.7, colors: ['#ff77a8'], ms: [8000, 11000], over: true, sway: 6, drift: 45, glow: 2, trail: 2 },
        { kind: 'rain', n: 14, phone: 4, size: [5, 7], alpha: 0.3, colors: ['#94b0c2'], ms: [900, 1200], over: true, drift: -95, glow: 1.5, trail: 1 },
        { kind: 'sparks', n: 22, phone: 8, size: [5, 8], alpha: 0.75, colors: ['#ffcd75', '#ef7d57'], ms: [600, 900], over: true, on: 0.45, dot: 3, band: [0.1, 0.85], glow: 2, trail: 1 },
        { kind: 'unknown', n: 4, phone: 2, size: [2, 2], alpha: 1, colors: ['#f4f4f4'], ms: [1000, 1000], over: true },
      ],
    },
  },
};

const TYPES = Object.keys(MOTION_CFG.ambient.types);

const CAMERAS = [
  { width: 1920, scale: 2, phone: false, camX: 0, camY: 0, viewW: WORLD.w, viewH: WORLD.h, budget: 220 },
  { width: 960, scale: 3.1, phone: true, camX: 280.5, camY: 110.25, viewW: 195, viewH: 300, budget: 12 },
  { width: 960, scale: 2.5, phone: true, camX: 740, camY: 220, viewW: 195, viewH: 300, budget: 25 },
];

/** 不等長 dt（秒）：一般 60fps、0、掉幀長間隔、30fps 微偏、高更新率短幀。 @param {number} i */
function dtAt(i) {
  if (i % 79 === 11) return 0;
  if (i % 53 === 7) return 0.095;
  if (i % 37 === 5) return 1 / 30 + 0.0027;
  if (i % 23 === 3) return 0.0083;
  return 1 / 60;
}

const SIGN = { id: 'sign', x: 260, y: 200 };
const TOY = { id: 'toy', x: 340, y: 230, toy: { fx: 'splash', emote: 'heart' } };

/** 角色在數秒內走路、停下揚塵、做互動動作並觸發小粒子。 @param {number} t 秒 */
function actorStep(t) {
  if (t < 2.2) {
    const x = 140 + t * 80, y = 210 + Math.sin(t * 2) * 20;
    return { pos: /** @type {[number, number]} */ ([x, y]), moving: true, heading: /** @type {[number, number]} */ ([x + 25, y]) };
  }
  if (t < 4.0) return { pos: /** @type {[number, number]} */ ([316, 210]), moving: false, heading: null };
  const x = 316 - (t - 4.0) * 55, y = 210 + (t - 4.0) * 15;
  return { pos: /** @type {[number, number]} */ ([x, y]), moving: true, heading: /** @type {[number, number]} */ ([x - 20, y + 5]) };
}

/** 連續跑約 5.5 秒（300 幀，涵蓋所有氣氛種類、三種鏡頭與預算），回傳狀態、畫布呼叫與 Math.random 紀錄。 */
function runFallbackSimulation() {
  /** @type {Array<[number, number]>} */
  const randomCalls = [];
  const origRandom = Math.random;
  let seq = 0;
  Math.random = () => {
    // 若有任何地方呼叫 Math.random，固定回傳可重現的值並記下順序與次數
    seq += 1;
    const v = ((seq * 2654435761) >>> 0) / 4294967296;
    randomCalls.push([seq, v]);
    return v;
  };

  try {
    const visual = createMotionState();
    /** @type {any[]} */
    const frameStates = [];
    /** @type {any[][]} */
    const allCanvasCalls = [];
    let now = 500;
    let elapsed = 0;

    // 同時確認嚴格假畫布只會收到預期內的 2D 方法
    const strict = strictFakeCanvas({
      methods: ['save', 'restore', 'beginPath', 'ellipse', 'fill', 'fillRect', 'moveTo', 'lineTo', 'stroke', 'arc'],
    });

    for (let i = 0; i < 300; i++) {
      const dt = dtAt(i);
      now += dt * 1000;
      elapsed += dt;
      const step = actorStep(elapsed);
      if (i === 40) visual.actions.set('player', { id: 'player', action: 'look', at: now, object: SIGN.id });
      if (i === 90) visual.actions.set('player', { id: 'player', action: 'open', at: now, object: SIGN.id });
      if (i === 145) visual.actions.set('player', { id: 'player', action: 'toy', at: now, object: TOY.id });
      if (i === 210) visual.actions.set('player', { id: 'player', action: 'egg', at: now });
      if (i === 250) burst(visual, MOTION_CFG, false, 'impact', step.pos[0], step.pos[1], now);

      const obj = i >= 40 && i < 130 ? SIGN : i >= 145 && i < 200 ? TOY : null;
      const pose = actorPose(visual, MOTION_CFG, { id: 'player', ...step }, obj, now, false, 80);
      const spawned = visual.particles.map((p) => [p.kind, p.x, p.y, p.at, p.lifetime, p.dx, p.dy]);

      const type = TYPES[i % TYPES.length];
      const cam = CAMERAS[i % CAMERAS.length];
      const wx = (/** @type {number} */ v) => (v - cam.camX) * cam.scale;
      const wy = (/** @type {number} */ v) => (v - cam.camY) * cam.scale;
      const view = { wx, wy, scale: cam.scale, phone: cam.phone, camX: cam.camX, camY: cam.camY, viewW: cam.viewW, viewH: cam.viewH, world: WORLD };
      const layers = ambientLayers(MOTION_CFG, type);

      const { g, log } = canvasLog(cam.width);
      const underDraws = drawAmbient(g, layers, 'sim:' + type, now, false, view, cam.budget);
      const overDraws = drawAmbient(g, layers, 'sim:' + type, now, true, view, cam.budget - underDraws);
      drawBurst(g, visual, MOTION_CFG, now, wx, wy, cam.scale);

      // 在嚴格假畫布上也跑一次下／上層氣氛粒子，確認沒有呼叫任何預期外的方法
      if (i < TYPES.length * CAMERAS.length) {
        drawAmbient(strict.g, layers, 'sim:' + type, now, false, view, cam.budget);
        drawAmbient(strict.g, layers, 'sim:' + type, now, true, view, cam.budget);
      }

      const mem = visual.actors.get('player');
      const remaining = visual.particles.map((p) => [p.kind, p.x, p.y, p.at, p.lifetime, p.dx, p.dy]);
      frameStates.push({
        now,
        type,
        underDraws,
        overDraws,
        pose,
        actorMem: mem ? [mem.face, mem.moving, mem.landing, mem.travel, mem.dust] : null,
        spawned,
        remaining,
        paints: effectivePaints(log),
      });
      for (const entry of log) allCanvasCalls.push(entry);
    }

    return { elapsed, randomCalls, frameStates, allCanvasCalls };
  } finally {
    Math.random = origRandom;
  }
}

// 在未改動的 motion.js（commit 6ded616）上記下的基準雜湊：
// 舊版完整畫布呼叫（50,063 筆）雜湊為 0eb473b9dab19c2d49d8ccb155d5a4038c6f05e933a27edd946832833f0f85ab；
// 濾掉 4,620 筆非線條形狀的無效 strokeStyle 設定後（剩 45,443 筆）雜湊即為 EXPECTED_FILTERED_CALL_HASH。
const EXPECTED_STATE_HASH = '8e77c39071ea884a5deacc1e86e3eda6152382d4e4aa12efa3eb0c1d5a87c334';
const EXPECTED_FILTERED_CALL_HASH = 'd8e6d9114b78d11cbfce0e2c1bf2f3337341a1043ddbd0fbcfb869fbe2839db0';

describe('備用氣氛粒子回歸（C9）', () => {
  it('不等長 dt 連續驅動數秒：粒子狀態、Math.random 次數與有效畫布呼叫完全一致', async () => {
    const { elapsed, randomCalls, frameStates, allCanvasCalls } = runFallbackSimulation();
    expect(elapsed).toBeGreaterThan(5);
    expect(randomCalls).toEqual([]);
    expect(await sha({ randomCalls, frameStates })).toBe(EXPECTED_STATE_HASH);

    const filteredCalls = stripUnusedStrokeStyle(allCanvasCalls);
    expect(filteredCalls).toHaveLength(45443);
    expect(await sha(filteredCalls)).toBe(EXPECTED_FILTERED_CALL_HASH);
    // 改完 C9 後，非線條形狀不再設 strokeStyle，新記錄本身就不含無效 strokeStyle，長度與雜湊直接等於濾過後的舊記錄
    expect(allCanvasCalls).toHaveLength(45443);
    expect(await sha(allCanvasCalls)).toBe(EXPECTED_FILTERED_CALL_HASH);
  });
});
