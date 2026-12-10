// @ts-check
// 拿到證據卡的特效（Task RF6c 從 fx-engine.js 拆出來）：場景裡的金光、卡片面板四周的星星、星星飛進背包。

/** @import { Fx } from './state.js' */
import { gather } from './ambient.js';
import { spray } from './effects.js';
import { count, flash } from './levels.js';
import { emit } from './pool.js';

/** 拿到證據卡（場景裡）：角色身上一圈金光與一把星星，氣氛粒子繞著轉。 @param {Fx} fx @param {number} x @param {number} y */
export function cardGet(fx, x, y) {
  const { colors } = fx;
  emit(fx, { shape: 'ring', x, y, life: 0.6, size: 6, size1: 34, color: colors.gold, alpha: 0.95, add: true });
  emit(fx, { shape: 'ring', x, y, life: 0.75, delay: 0.12, size: 6, size1: 46, color: colors.paper, alpha: 0.5, add: true });
  emit(fx, { shape: 'glint', x, y, life: 0.5, size: 12, color: colors.paper, alpha: 1, add: true });
  spray(fx, x, y, 18, { speed: 80, life: 0.7, drag: 2.4, shape: 'plus', size: 2, size1: 1, colors: [colors.gold, colors.paper, colors.gold] });
  gather(fx, x, y, 1500, 130, 22);
  flash(fx, colors.gold, 420, 0.14);
}

/**
 * 拿到證據卡（疊在卡片面板上）：卡片四周冒出星星。rect 是面板的位置（CSS px）。
 * @param {Fx} fx @param {{ left: number, top: number, width: number, height: number }} rect @param {number} unit
 */
export function cardShine(fx, rect, unit) {
  const { rng, colors } = fx;
  const n = count(fx, 36);
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  for (let i = 0; i < n; i++) {
    const edge = i % 4;
    const along = rng();
    const x = edge < 2 ? rect.left + rect.width * along : edge === 2 ? rect.left : rect.left + rect.width;
    const y = edge === 0 ? rect.top : edge === 1 ? rect.top + rect.height : rect.top + rect.height * along;
    const dx = x - cx;
    const dy = y - cy;
    const d = Math.hypot(dx, dy) || 1;
    const v = (30 + rng() * 50) * unit;
    emit(fx, { space: 'top', shape: i % 3 ? 'px' : 'plus', x, y, vx: dx / d * v, vy: dy / d * v - 14 * unit, drag: 2,
      delay: rng() * 0.4, life: 0.7 + rng() * 0.6, size: i % 3 ? 2.5 : 3.5, size1: 1,
      color: i % 3 === 1 ? colors.paper : colors.gold, alpha: 1 });
  }
  // 一道光沿著卡片的外框跑一圈
  const per = 2 * (rect.width + rect.height);
  const steps = count(fx, 28);
  for (let i = 0; i < steps; i++) {
    let d = per * i / steps;
    let x = rect.left;
    let y = rect.top;
    if (d < rect.width) x += d;
    else if ((d -= rect.width) < rect.height) { x += rect.width; y += d; }
    else if ((d -= rect.height) < rect.width) { x += rect.width - d; y += rect.height; }
    else y += rect.height - (d - rect.width);
    emit(fx, { space: 'top', shape: 'glint', x, y, delay: 0.02 * i, life: 0.34, size: 5, color: i % 2 ? colors.paper : colors.gold, alpha: 1 });
  }
}

/**
 * 收下卡片：一串星星沿著弧線飛進背包按鈕。from、to 是 CSS px。
 * @param {Fx} fx @param {[number, number]} from @param {[number, number]} to @param {number} unit
 */
export function cardFly(fx, from, to, unit) {
  const { rng, colors } = fx;
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const d = Math.hypot(dx, dy) || 1;
  const n = count(fx, 14);
  const life = 0.6;
  for (let i = 0; i < n; i++) {
    emit(fx, { space: 'top', shape: i ? 'px' : 'plus', x: from[0], y: from[1], delay: i * 0.03, life,
      size: i ? 3 - i / n : 4, size1: 1.5, color: i % 2 ? colors.paper : colors.gold, alpha: 1,
      path: { x0: from[0] + (rng() - 0.5) * 12 * unit, y0: from[1] + (rng() - 0.5) * 8 * unit, x1: to[0], y1: to[1],
        nx: -dy / d, ny: dx / d, arc: (dx >= 0 ? -1 : 1) * d * 0.18 } });
  }
  const end = life + n * 0.03;
  emit(fx, { space: 'top', shape: 'ring', x: to[0], y: to[1], delay: end - 0.05, life: 0.45, size: 3, size1: 15, w: 1.5, color: colors.gold, alpha: 1 });
  emit(fx, { space: 'top', shape: 'glint', x: to[0], y: to[1], delay: end - 0.05, life: 0.45, size: 8, color: colors.paper, alpha: 1 });
}
