// @ts-check
// 粒子引擎裡跟強度等級有關的規則（Task RF6c 從 fx-engine.js 拆出來）：
// 顆數怎麼依等級換算、畫面閃光與震動只在等級允許時才有（減少動態效果時 fx-level.js 會把 screen 關掉）。
// 選哪一個等級的規則在 ../fx-level.js，這裡只照目前的等級 st.lv 算。

/** @import { Fx } from './state.js' */

/** 這個等級下一層要幾顆（煙火不算顆數，開著就是一組）。 @param {any} layer @param {any} lv */
export function layerCount(layer, lv) {
  if (!lv || !(lv.ambient > 0)) return 0;
  if (layer.kind === 'firework') return 1;
  return Math.max(1, Math.round(layer.n * lv.ambient));
}

/** 依等級換算顆數（「少」砍半、「多」加五成），至少一顆。 @param {Fx} fx @param {number} n */
export function count(fx, n) {
  const { st } = fx;
  return st.lv.burst > 0 ? Math.max(1, Math.round(n * st.lv.burst)) : 0;
}

/** 整個畫面閃一下。 @param {Fx} fx @param {string} color @param {number} ms @param {number} alpha */
export function flash(fx, color, ms, alpha) {
  const { st } = fx;
  if (!st.lv.screen) return;
  st.flashes.push({ color, at: st.now, ms, alpha });
  if (st.flashes.length > 4) st.flashes.shift();
}

/** 畫面震一下。 @param {Fx} fx @param {number} px @param {number} ms */
export function shake(fx, px, ms) {
  const { st } = fx;
  if (st.lv.screen) st.shake = { at: st.now, ms, px };
}

/** 畫面震動的位移（CSS px）；沒有在震就是 [0, 0]。 @param {Fx} fx @param {number} now @returns {[number, number]} */
export function shakeOffset(fx, now) {
  const { st } = fx;
  const sh = st.shake;
  if (!sh || !st.lv.screen) return [0, 0];
  const u = (now - sh.at) / sh.ms;
  if (u < 0 || u >= 1) return [0, 0];
  const amp = sh.px * (1 - u);
  return [Math.round(Math.sin(now * 0.09) * amp), Math.round(Math.cos(now * 0.13) * amp * 0.6)];
}
