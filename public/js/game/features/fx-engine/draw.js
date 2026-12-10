// @ts-check
// 畫氣氛粒子（含煙火升空的那顆），再接著畫同一層的特效粒子（Task RF6c 從 fx-engine.js 拆出來）。

/** @import { Fx } from './state.js' */
import { drawBursts, paint } from './draw-bursts.js';
import { TAU, lerp, mod } from './pool.js';

/**
 * 畫氣氛粒子與特效粒子的其中一層：'under' 在物件與角色之下，'over' 在上面（名牌與標籤之下）。
 * @param {Fx} fx
 * @param {CanvasRenderingContext2D} g
 * @param {'under' | 'over'} pass
 * @param {{ camX: number, camY: number, viewW: number, viewH: number }} view
 * @returns {number} 畫了幾次（fillRect、stroke）
 */
export function draw(fx, g, pass, view) {
  const { st, colors } = fx;
  const lv = st.lv;
  const { camX, camY, viewW, viewH } = view;
  st.cam = { x: camX, y: camY, w: viewW, h: viewH };
  if (!(lv.ambient > 0) && !st.bursts.length) return 0;
  const s = g.canvas.width / viewW;
  const u = Math.max(1, Math.round(s));
  const over = pass === 'over';
  let draws = 0;
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);

  for (const L of st.layers) {
    if (L.over !== over) continue;
    g.globalCompositeOperation = 'source-over';
    if (L.kind === 'firework') {
      const r = L.fw?.rocket;
      if (r) {
        const y = lerp(r.y0, r.y1, r.age / r.life);
        g.fillStyle = r.color;
        g.globalAlpha = 1;
        g.fillRect(Math.round((r.x - camX) * s), Math.round((y - camY) * s), 2 * u, 3 * u);
        g.globalAlpha = 0.4;
        g.fillRect(Math.round((r.x - camX) * s), Math.round((y + 4 - camY) * s), 2 * u, 4 * u);
        draws += 2;
      }
      continue;
    }
    const trail = lv.trail ? L.trail : 0;
    const glow = lv.glow ? L.glow : 0;
    const stroked = L.shape === 'line' || L.shape === 'bolt';
    if (stroked) g.lineWidth = L.shape === 'bolt' ? u : Math.max(1, Math.round(s / 2));
    let last = '';
    const parts = L.parts;
    if (glow) {
      // 光暈先畫一輪（add 的層用疊亮的，暗的背景上才會發光）；粒子本身用原色蓋在上面，顏色才不會被洗白
      if (L.add) g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        const alpha = Math.min(1, p.a * (1 + p.ex * 0.8)) * (0.2 + p.ex * 0.25);
        if (alpha < 0.02) continue;
        const x = p.bx + p.ox;
        const y = p.by + p.oy;
        const reach = p.size * glow;
        if (x + reach < camX || x - reach > camX + viewW || y + reach < camY || y - reach > camY + viewH) continue;
        if (p.color !== last) {
          last = p.color;
          g.fillStyle = last;
        }
        g.globalAlpha = alpha;
        const X = Math.round((x - camX) * s);
        const Y = Math.round((y - camY) * s);
        const core = Math.max(1, Math.round(p.size * s));
        const gw = Math.round(p.size * glow * s);
        g.fillRect(X - (gw >> 1), Y - (core >> 1), gw, core);
        g.fillRect(X - (core >> 1), Y - (gw >> 1), core, gw);
        draws += 2;
      }
      g.globalCompositeOperation = 'source-over';
      last = '';
    }
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (!p.on) continue;
      const alpha = Math.min(1, p.a * (1 + p.ex * 0.8));
      if (alpha < 0.03) continue;
      const x = p.bx + p.ox;
      const y = p.by + p.oy;
      const size = p.size + (p.ex > 0.3 && p.size < 2 ? 0.5 : 0);
      const reach = L.shape === 'blob' ? size : size * 2 + 6;
      if (x + reach < camX || x - reach > camX + viewW || y + reach < camY || y - reach > camY + viewH) continue;
      if (p.color !== last) {
        last = p.color;
        g.fillStyle = last;
        g.strokeStyle = last;
      }
      const X = Math.round((x - camX) * s);
      const Y = Math.round((y - camY) * s);
      if (stroked) {
        g.globalAlpha = alpha;
        draws++;
        if (L.shape === 'bolt' && !p.zig) {
          g.fillRect(X - u, Y - u, 2 * u, 2 * u);
          continue;
        }
        if (L.shadow) {
          // 亮的背景上看不清楚的粒子：先在右下一格畫一道深色的影子
          g.strokeStyle = L.shadow;
          g.globalAlpha = alpha * 0.6;
          g.beginPath();
          g.moveTo(X + u, Y + u);
          g.lineTo(Math.round((x + p.w * 0.6 - camX) * s) + u, Math.round((y + size * 0.35 - camY) * s) + u);
          g.lineTo(Math.round((x - p.w * 0.1 - camX) * s) + u, Math.round((y + size * 0.65 - camY) * s) + u);
          g.lineTo(Math.round((x + p.w * 0.5 - camX) * s) + u, Math.round((y + size - camY) * s) + u);
          g.stroke();
          g.strokeStyle = p.color;
          g.globalAlpha = alpha;
          draws++;
        }
        g.beginPath();
        g.moveTo(X, Y);
        if (L.shape === 'line') {
          g.lineTo(Math.round((x - L.drift / (st.world.h * 1.08) * size - camX) * s), Math.round((y - size - camY) * s));
        } else {
          g.lineTo(Math.round((x + p.w * 0.6 - camX) * s), Math.round((y + size * 0.35 - camY) * s));
          g.lineTo(Math.round((x - p.w * 0.1 - camX) * s), Math.round((y + size * 0.65 - camY) * s));
          g.lineTo(Math.round((x + p.w * 0.5 - camX) * s), Math.round((y + size - camY) * s));
        }
        g.stroke();
        continue;
      }
      let w = Math.max(1, Math.round(size * s));
      let h = w;
      let shape = L.shape;
      switch (shape) {
        case 'blob':
          if (L.kind === 'puff') {
            const grow = 0.45 + 0.55 * p.t;
            w = Math.max(u, Math.round(size * grow * 1.3 * s));
            h = Math.max(u, Math.round(size * grow * s));
          } else {
            h = Math.max(u, Math.round(size * L.flat * s));
          }
          break;
        case 'sheet':
          w = Math.max(1, Math.round(size * (0.3 + 0.7 * Math.abs(Math.cos(p.t * TAU * 3 + p.r * TAU))) * s));
          h = Math.max(1, Math.round(size * 0.6 * s));
          shape = 'px';
          break;
        case 'petal': {
          const turn = Math.floor(mod(p.t * 8 + p.r * 4, 4));
          w = Math.max(1, Math.round(size * (turn === 1 ? 0.5 : turn === 3 ? 0.75 : 1) * s));
          h = Math.max(1, Math.round(size * (turn === 1 ? 1 : turn === 3 ? 0.75 : 0.5) * s));
          // 上下兩排錯開一點，看起來是斜的一片花瓣，不是一個方塊；翻面時換邊斜
          shape = turn % 2 ? 'leafL' : 'leafR';
          break;
        }
        case 'shard': {
          const glint = Math.sin(TAU * (p.t * 5 + p.r)) > 0.86;
          w = Math.max(1, Math.round(size * 0.5 * s));
          h = Math.max(1, Math.round(size * 1.5 * s));
          if (glint) {
            g.fillStyle = colors.paper;
            last = '';
          }
          shape = 'px';
          break;
        }
        case 'bar':
          w = Math.max(1, Math.round(size * (0.3 + 0.7 * Math.abs(Math.cos(p.t * TAU * 4 + p.r * TAU))) * s));
          h = Math.max(1, Math.round(size * 2 * s));
          shape = 'px';
          break;
        case 'dash':
          w = Math.max(1, Math.round(size * 3 * s));
          shape = 'px';
          break;
        case 'plus':
          w = Math.max(u, Math.round((size - 1) * s));
          break;
        default:
          break;
      }
      if (L.shadow) {
        g.fillStyle = L.shadow;
        g.globalAlpha = alpha * 0.6;
        draws += paint(g, shape, X + u, Y + u, w, h, u);
        g.fillStyle = p.color;
      }
      if (trail) {
        const horizontal = L.kind === 'slide';
        const sign = L.kind === 'rise' ? 1 : -1;
        for (let k = trail; k >= 1; k--) {
          g.globalAlpha = alpha * 0.42 / (k + 1);
          if (horizontal) draws += paint(g, shape, X - k * w, Y, w, h, u);
          else draws += paint(g, shape, X, Y + Math.round(sign * size * 1.6 * k * s), w, h, u);
        }
      }
      g.globalAlpha = alpha;
      draws += paint(g, shape, X, Y, w, h, u);
    }
  }

  draws += drawBursts(fx, g, st.bursts, over, s, u, camX, camY);
  g.restore();
  return draws;
}
