// @ts-check
// 特效粒子的粒子池（Task RF6c 從 fx-engine.js 拆出來）：放一顆、每幀走一步、上限。
// 特效粒子是走路揚塵、調查閃光、拿到卡這些一次性的，有速度、重力、壽命。

/** @import { Fx } from './state.js' */

export const TAU = Math.PI * 2;
export const lerp = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ t) => a + (b - a) * t;
export const mod = (/** @type {number} */ x, /** @type {number} */ m) => ((x % m) + m) % m;

/** 這一點在不在最後一次畫的鏡頭範圍裡（多留 margin）。 @param {Fx} fx @param {number} x @param {number} y @param {number} margin */
export function inCam(fx, x, y, margin) {
  const c = fx.st.cam;
  if (!c) return true;
  return x >= c.x - margin && x <= c.x + c.w + margin && y >= c.y - margin && y <= c.y + c.h + margin;
}

/**
 * 放一顆特效粒子。shape：px 方點、plus 十字閃光、glint 會長大再縮的四芒星、ring 一圈小點、blob 一團、bar 彩紙、beam 光柱。
 * @param {Fx} fx @param {any} o
 */
export function emit(fx, o) {
  const { st, cfg, colors } = fx;
  if (!(st.lv.burst > 0)) return null;
  const list = o.space === 'top' ? st.tops : st.bursts;
  const max = Math.round(cfg.maxBursts * Math.max(1, st.lv.burst));
  if (list.length >= max) list.shift();
  const b = {
    shape: 'px', x: 0, y: 0, vx: 0, vy: 0, g: 0, drag: 0, life: 0.4, age: 0, delay: 0, size: 1, size1: null,
    color: colors.paper, alpha: 1, add: false, over: true, flat: 1, spin: 0, path: null, ...o,
  };
  if (b.size1 === null) b.size1 = b.size;
  list.push(b);
  return b;
}

/** @param {any[]} list @param {number} dt */
export function stepBursts(list, dt) {
  for (let i = list.length - 1; i >= 0; i--) {
    const b = list[i];
    if (b.delay > 0) {
      b.delay -= dt;
      continue;
    }
    b.age += dt;
    if (b.age >= b.life) {
      list[i] = list[list.length - 1];
      list.pop();
      continue;
    }
    if (b.path) {
      // 沿著一條弧線飛到目的地（拿到卡飛進背包）
      const u = b.age / b.life;
      const e = u * u * (3 - 2 * u);
      const P = b.path;
      b.x = lerp(P.x0, P.x1, e) + P.nx * Math.sin(Math.PI * e) * P.arc;
      b.y = lerp(P.y0, P.y1, e) + P.ny * Math.sin(Math.PI * e) * P.arc;
      continue;
    }
    b.vy += b.g * dt;
    if (b.drag) {
      const d = Math.exp(-b.drag * dt);
      b.vx *= d;
      b.vy *= d;
    }
    b.x += b.vx * dt;
    b.y += b.vy * dt;
  }
}

/** 雨滴落地的小水花（雨的氣氛粒子、腳步、攤位的水花都會用）。 @param {Fx} fx @param {number} x @param {number} y @param {string} color */
export function splash(fx, x, y, color) {
  emit(fx, { shape: 'ring', x, y, life: 0.3, size: 1, size1: 4, flat: 0.4, color, alpha: 0.5, over: false });
}
