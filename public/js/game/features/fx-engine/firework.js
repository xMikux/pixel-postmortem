// @ts-check
// 煙火（氣氛粒子的一種，Task RF6c 從 fx-engine.js 拆出來）：一顆光點升上去，炸開成一圈會落下淡掉的光點。
// 升上去的那顆畫在 draw.js，炸開的光點是一般的特效粒子。

/** @import { Fx } from './state.js' */
import { count } from './levels.js';
import { TAU, emit } from './pool.js';

/** 煙火走一步。 @param {Fx} fx @param {any} L @param {number} dt */
export function firework(fx, L, dt) {
  const { st, rng, colors } = fx;
  const fw = L.fw;
  if (!fw) return;
  const { w: W, h: H } = st.world;
  if (fw.rocket) {
    const r = fw.rocket;
    r.age += dt;
    if (r.age < r.life) return;
    const n = count(fx, L.rays);
    for (let i = 0; i < n; i++) {
      const angle = TAU * i / n + rng() * 0.2;
      const speed = 44 * (0.6 + rng() * 0.5);
      emit(fx, { x: r.x, y: r.y1, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, g: 34, drag: 1.5,
        life: 0.8 + rng() * 0.4, size: 2, size1: 1, color: r.color, alpha: 1, add: true });
    }
    emit(fx, { shape: 'glint', x: r.x, y: r.y1, life: 0.3, size: 3, size1: 9, color: colors.paper, alpha: 0.9, add: true });
    fw.rocket = null;
    fw.wait = L.every[0] + rng() * (L.every[1] - L.every[0]);
    return;
  }
  fw.wait -= dt;
  if (fw.wait > 0) return;
  const top = L.band?.[0] ?? 0.08; // 炸開的高度範圍（場景高度的比例），沒設就是上面三分之一
  const y1 = H * (top + rng() * ((L.band?.[1] ?? 0.32) - top));
  fw.rocket = { x: W * (0.12 + rng() * 0.76), y1, y0: y1 + H * 0.26, age: 0, life: 0.46,
    color: L.colors[Math.floor(rng() * L.colors.length) % L.colors.length] };
}
