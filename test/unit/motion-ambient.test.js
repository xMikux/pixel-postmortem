// @ts-check
// 不等長 dt 下，檢查氣氛與角色粒子的畫布狀態、形狀、生命週期與可重現性。
import { describe, expect, it } from 'vitest';
import { actorPose, ambientLayers, burst, createMotionState, drawAmbient, drawBurst } from '../../public/js/engine/motion.js';
import { canvasLog, strictFakeCanvas } from '../helpers/fake-canvas.js';
import { content } from '../helpers/content.js';
/**
 * 濾掉舊記錄裡「設了 strokeStyle，但在下一顆粒子設 fillStyle／strokeStyle 或 restore 之前都沒有 stroke」的無效設定。
 * 線條形狀（rain 的 LINE、sparks 的 ZIGZAG）後面一定有 stroke，不會被濾掉。
 * @param {any[][]} log
 */
function stripUnusedStrokeStyle(log) {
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
 * 用來檢查當下的座標、尺寸、旋轉、形狀、顏色、線寬與透明度。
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

describe('備用氣氛粒子', () => {
  it('不等長 dt：形狀、顏色、透明度、粒子生命週期與可重現性', () => {
    const { elapsed, randomCalls, frameStates, allCanvasCalls } = runFallbackSimulation();
    expect(elapsed).toBeGreaterThan(5);
    expect(randomCalls).toEqual([]);
    expect(stripUnusedStrokeStyle(allCanvasCalls)).toEqual(allCanvasCalls);
    expect(frameStates).toHaveLength(300);
    expect(new Set(frameStates.map(({ type }) => type))).toEqual(new Set(TYPES));
    expect([frameStates[40].pose.bubble, frameStates[90].pose.bubble, frameStates[145].pose.bubble, frameStates[210].pose.bubble])
      .toEqual(['ask', 'note', 'heart', 'star']);
    for (const [i, frame] of frameStates.entries()) {
      const camera = CAMERAS[i % CAMERAS.length];
      // 已開始畫的粒子會把拖尾與光暈畫完，再檢查預算。
      const extra = camera.phone ? 0 : Math.max(...(ambientLayers(MOTION_CFG, frame.type) ?? []).map((layer) => (layer.trail ?? 0) + Number(Boolean(layer.glow))));
      expect(frame.underDraws + frame.overDraws, `frame ${i}`).toBeLessThanOrEqual(camera.budget + extra);
      expect(frame.actorMem.slice(0, 2)).toEqual([frame.pose.face, frame.pose.moving]);
      expect(frame.remaining.every((/** @type {number[]} */ [, , , at, life]) => frame.now - at < life)).toBe(true);
      expect(frame.paints.length).toBeGreaterThanOrEqual(frame.underDraws + frame.overDraws);
    }
    expect(frameStates[250].spawned.some((/** @type {string[]} */ [kind]) => kind === 'impact')).toBe(true);
    expect(frameStates[frameStates.length - 1].remaining.some((/** @type {string[]} */ [kind]) => kind === 'impact')).toBe(false);
    const paints = frameStates.flatMap(({ paints }) => paints);
    expect(new Set(paints.map(([method]) => method))).toEqual(new Set(['fillRect', 'fill', 'stroke']));
    for (const [method, geometry, color, ...style] of paints) {
      const nums = method === 'fillRect' ? geometry : geometry.flatMap((/** @type {number[]} */ part) => part.slice(1));
      expect(nums.every(Number.isFinite)).toBe(true);
      expect(color).toMatch(/^#[0-9a-f]{3,6}$/i);
      expect(style.at(-1)).toBeGreaterThanOrEqual(0);
      expect(style.at(-1)).toBeLessThanOrEqual(1);
      if (method === 'stroke') expect(style[0]).toBeGreaterThan(0);
    }
    // 不需要比較 save/restore 的排法，逐幀實際畫上去的結果仍必須可重現。
    const again = runFallbackSimulation().frameStates;
    for (const [i, frame] of frameStates.entries()) expect(again[i], `frame ${i}`).toEqual(frame);
  });
});
