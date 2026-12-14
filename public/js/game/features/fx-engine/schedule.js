// @ts-check
// 粒子引擎的排程（從 fx-engine.js 拆出來）：換場景、換等級時補齊或砍掉粒子，每一幀走一步。

/** @import { Fx } from './state.js' */
import { path, react, seed, ambientLayers } from './ambient.js';
import { firework } from './firework.js';
import { layerCount } from './levels.js';
import { lerp, stepBursts } from './pool.js';

/** 照目前的等級補齊或砍掉每一層的粒子。 @param {Fx} fx */
export function rebuild(fx) {
  const { st, rng } = fx;
  for (const L of st.layers) {
    const want = layerCount(L, st.lv);
    if (L.kind === 'firework') {
      L.fw = want ? (L.fw ?? { wait: 0.4 + rng(), rocket: null }) : null;
      continue;
    }
    if (L.parts.length > want) L.parts.length = want;
    while (L.parts.length < want) L.parts.push(seed(fx, L, {}, true));
  }
}

/** @param {Fx} fx @param {string | null | undefined} type 場景的 ambient @param {{ w: number, h: number }} world */
export function setScene(fx, type, world) {
  const { st, cfg, motion } = fx;
  st.type = type ?? null;
  st.shadow = cfg.shadows?.[type ?? ''] ?? null;
  st.world = { w: world.w, h: world.h };
  st.layers = ambientLayers(cfg, motion, type).map((/** @type {object} */ L) => ({ ...L, parts: [], fw: null }));
  st.gathers.length = 0;
  st.impulses.length = 0;
  st.bursts.length = 0;
  st.rewind = null;
  rebuild(fx);
}

/** @param {Fx} fx @param {string} level */
export function setLevel(fx, level) {
  const { st, cfg } = fx;
  if (!cfg.levels[level] || level === st.level) return;
  st.level = level;
  st.lv = cfg.levels[level];
  if (!(st.lv.burst > 0)) {
    st.bursts.length = 0;
    st.tops.length = 0;
    st.flashes.length = 0;
    st.shake = null;
  }
  rebuild(fx);
}

/** 倒帶時氣氛粒子倒著走（重播開始的那一下）。 @param {Fx} fx @param {number} now */
function timeScale(fx, now) {
  const { st } = fx;
  const rw = st.rewind;
  if (!rw) return 1;
  const u = (now - rw.at) / rw.ms;
  if (u >= 1) {
    st.rewind = null;
    return 1;
  }
  return lerp(-3.2, 1, u * u);
}

/**
 * @param {Fx} fx @param {number} dt 秒 @param {number} now ms
 * @param {{ x: number, y: number, vx: number, vy: number, moving: boolean, stillMs: number } | null} actor 玩家腳底的位置與速度
 */
export function update(fx, dt, now, actor) {
  const { st } = fx;
  st.now = now;
  if (actor) st.actor = actor;
  const ts = timeScale(fx, now);
  const reactive = Boolean(st.lv.react);
  // 每顆粒子的阻尼都一樣（同一個 dt），整幀算一次
  const damp = reactive ? Math.exp(-fx.R.damp * dt) : 1;
  for (let i = st.gathers.length - 1; i >= 0; i--) {
    const G = st.gathers[i];
    if (now - G.at < G.ms) continue;
    st.impulses.push({ x: G.x, y: G.y, R: G.ring * 3, K: 46 });
    st.gathers.splice(i, 1);
  }
  for (const L of st.layers) {
    if (L.kind === 'firework') {
      firework(fx, L, dt);
      continue;
    }
    const parts = L.parts;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      path(fx, L, p, dt * ts);
      if (reactive && !L.inert) react(fx, L, p, dt, now, damp);
    }
  }
  st.impulses.length = 0;
  stepBursts(st.bursts, dt);
  stepBursts(st.tops, dt);
  for (let i = st.flashes.length - 1; i >= 0; i--) {
    if (now - st.flashes[i].at >= st.flashes[i].ms) st.flashes.splice(i, 1);
  }
  if (st.shake && now - st.shake.at >= st.shake.ms) st.shake = null;
}
