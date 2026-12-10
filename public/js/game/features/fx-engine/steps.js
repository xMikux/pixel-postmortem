// @ts-check
// 腳底的特效（Task RF6c 從 fx-engine.js 拆出來）：走路揚塵、走進場景時落地的一圈塵、攤位的水花。

/** @import { Fx } from './state.js' */
import { push } from './ambient.js';
import { spray } from './effects.js';
import { count } from './levels.js';
import { emit, lerp, splash } from './pool.js';

/**
 * 走路揚塵：每個場景的地板不一樣（灰塵、蒸氣、資料碎屑、水花、火星……）。
 * @param {Fx} fx
 * @param {number} x @param {number} y 腳底 @param {number} dirX @param {number} dirY 走的方向（單位向量，停下來是 0）
 * @param {{ big?: boolean, style?: string }} [o]
 */
export function step(fx, x, y, dirX, dirY, o = {}) {
  const { st, cfg, rng } = fx;
  const style = cfg.steps[o.style ?? ''] ?? cfg.steps[st.type ?? ''] ?? cfg.steps.default;
  const n = count(fx, style.n * (o.big ? 2 : 1));
  for (let i = 0; i < n; i++) {
    // 往走的反方向踢起來，再往兩邊散一點；原地落地（big）就往左右噴
    const side = (i % 2 ? 1 : -1) * (0.4 + rng() * 0.8);
    const still = o.big || (!dirX && !dirY);
    const back = still ? 0 : 0.5 + rng() * 0.6;
    const vx = (still ? side : -dirX * back - dirY * side * 0.4) * style.speed;
    const vy = (still ? 0 : -dirY * back * 0.5 + dirX * side * 0.2) * style.speed - style.up * (0.4 + rng() * 0.8);
    emit(fx, { shape: style.shape ?? 'px', x: x + (rng() - 0.5) * 6, y: y - rng() * 2, vx, vy, g: style.g, drag: 2.4,
      life: lerp(style.life[0], style.life[1], rng()) / 1000, size: style.size[0], size1: style.size[1],
      color: style.colors[Math.floor(rng() * style.colors.length) % style.colors.length], alpha: style.alpha,
      add: Boolean(style.add) });
  }
  if (o.big) emit(fx, { shape: 'ring', x, y, life: 0.32, size: 3, size1: 12, flat: 0.4, color: style.colors[0], alpha: 0.55 });
  else if (style.ripple) splash(fx, x, y, style.ripple);
}

/** 走進一個場景：腳邊一圈塵，附近的氣氛粒子被推開。 @param {Fx} fx @param {number} x @param {number} y */
export function arrive(fx, x, y) {
  step(fx, x, y, 0, 0, { big: true });
  push(fx, x, y - fx.R.bodyUp, 90, 150);
}

/** 水花（攤位的小玩具）。 @param {Fx} fx @param {number} x @param {number} y */
export function water(fx, x, y) {
  const { colors } = fx;
  spray(fx, x, y, 9, { speed: 34, g: 170, drag: 0.4, up: 36, life: 0.5, add: false, colors: [colors.cyan, '#d8fbff'] });
  splash(fx, x, y + 4, colors.cyan);
}
