// @ts-check
// 畫氣氛粒子（含煙火升空的那顆），再接著畫同一層的特效粒子（從 fx-engine.js 拆出來）。

/** @import { Fx } from './state.js' */
import { drawBursts, paint } from './draw-bursts.js';
import { TAU, lerp, mod } from './pool.js';

/** @typedef {{ camX: number, camY: number, viewW: number, viewH: number, s: number, u: number }} ParticleView */

/** draw() 每次呼叫重填的鏡頭與倍率（也傳給 drawBursts）；沒有人留著它，所以整個模組共用一個，不每幀配。 @type {ParticleView} */
const viewPx = { camX: 0, camY: 0, viewW: 0, viewH: 0, s: 1, u: 1 };

/**
 * 正在畫的那一顆氣氛粒子：drawLayer 每顆重填，particleShape 寫入大小與形狀，drawStroke、drawParticleRects 讀。
 * 整個模組共用一個，不每顆配物件。
 */
const part = { x: 0, y: 0, X: 0, Y: 0, size: 0, alpha: 0, w: 0, h: 0, shape: 'px', glint: false };
/** @typedef {typeof part} Part */

/** @param {CanvasRenderingContext2D} g @param {any} L @param {ParticleView} view */
function drawRocket(g, L, { camX, camY, s, u }) {
  const r = L.fw?.rocket;
  if (!r) return 0;
  const y = lerp(r.y0, r.y1, r.age / r.life);
  g.fillStyle = r.color;
  g.globalAlpha = 1;
  g.fillRect(Math.round((r.x - camX) * s), Math.round((y - camY) * s), 2 * u, 3 * u);
  g.globalAlpha = 0.4;
  g.fillRect(Math.round((r.x - camX) * s), Math.round((y + 4 - camY) * s), 2 * u, 4 * u);
  return 2;
}

/** @param {CanvasRenderingContext2D} g @param {any} L @param {number} glow @param {ParticleView} view */
function drawGlow(g, L, glow, { camX, camY, viewW, viewH, s }) {
  const parts = L.parts;
  let draws = 0;
  let last = '';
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
  return draws;
}

/** 算出這一顆的大小與形狀，寫進 out 的 w、h、shape、glint。 @param {any} L @param {any} p @param {Part} out @param {number} s @param {number} u */
function particleShape(L, p, out, s, u) {
  const size = out.size;
  let w = Math.max(1, Math.round(size * s));
  let h = w;
  let shape = L.shape;
  let glint = false;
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
      glint = Math.sin(TAU * (p.t * 5 + p.r)) > 0.86;
      w = Math.max(1, Math.round(size * 0.5 * s));
      h = Math.max(1, Math.round(size * 1.5 * s));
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
  out.w = w;
  out.h = h;
  out.shape = shape;
  out.glint = glint;
}

/** @param {CanvasRenderingContext2D} g @param {any} L @param {any} p @param {Part} part @param {ParticleView} view @param {number} worldH */
function drawStroke(g, L, p, part, { camX, camY, s, u }, worldH) {
  const { x, y, X, Y, size, alpha } = part;
  let draws = 1;
  g.globalAlpha = alpha;

  if (L.shape === 'bolt' && !p.zig) {
    g.fillRect(X - u, Y - u, 2 * u, 2 * u);
    return 1;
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
    draws += 1;
  }
  g.beginPath();
  g.moveTo(X, Y);
  if (L.shape === 'line') {
    g.lineTo(Math.round((x - L.drift / (worldH * 1.08) * size - camX) * s), Math.round((y - size - camY) * s));
  } else {
    g.lineTo(Math.round((x + p.w * 0.6 - camX) * s), Math.round((y + size * 0.35 - camY) * s));
    g.lineTo(Math.round((x - p.w * 0.1 - camX) * s), Math.round((y + size * 0.65 - camY) * s));
    g.lineTo(Math.round((x + p.w * 0.5 - camX) * s), Math.round((y + size - camY) * s));
  }
  g.stroke();
  return draws;
}

/** @param {CanvasRenderingContext2D} g @param {any} L @param {string} color @param {Part} part
 * @param {number} s @param {number} u @param {number} trail */
function drawParticleRects(g, L, color, part, s, u, trail) {
  const { X, Y, size, alpha, w, h, shape } = part;
  let draws = 0;
  if (L.shadow) {
    g.fillStyle = L.shadow;
    g.globalAlpha = alpha * 0.6;
    draws += paint(g, shape, X + u, Y + u, w, h, u);
    g.fillStyle = color;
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
  return draws;
}

/**
 * 換這一顆的顏色：填色一定換；描邊色只有畫線的層才會用到，其他層不設（g.save／restore 包住整個 draw，不會漏到外面）。
 * @param {CanvasRenderingContext2D} g @param {string} color @param {boolean} stroked
 */
function setColor(g, color, stroked) {
  g.fillStyle = color;
  if (stroked) g.strokeStyle = color;
}

/** @param {Fx} fx @param {CanvasRenderingContext2D} g @param {any} L */
function drawLayer(fx, g, L) {
  const { st, colors } = fx;
  const lv = st.lv;
  const { camX, camY, viewW, viewH, s, u } = viewPx;
  let draws = 0;
  const trail = lv.trail ? L.trail : 0;
  const glow = lv.glow ? L.glow : 0;
  const stroked = L.shape === 'line' || L.shape === 'bolt';
  if (stroked) g.lineWidth = L.shape === 'bolt' ? u : Math.max(1, Math.round(s / 2));
  let last = '';
  const parts = L.parts;
  if (glow) {
    draws += drawGlow(g, L, glow, viewPx);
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
      setColor(g, last, stroked);
    }
    part.x = x;
    part.y = y;
    part.X = Math.round((x - camX) * s);
    part.Y = Math.round((y - camY) * s);
    part.size = size;
    part.alpha = alpha;
    if (stroked) {
      draws += drawStroke(g, L, p, part, viewPx, st.world.h);
      continue;
    }
    particleShape(L, p, part, s, u);
    if (part.glint) {
      g.fillStyle = colors.paper;
      last = '';
    }
    draws += drawParticleRects(g, L, p.color, part, s, u, trail);
  }
  return draws;
}

/**
 * 畫氣氛粒子與特效粒子的其中一層：'under' 在物件與角色之下，'over' 在上面（名牌與標籤之下）。
 * @param {Fx} fx
 * @param {CanvasRenderingContext2D} g
 * @param {'under' | 'over'} pass
 * @param {{ camX: number, camY: number, viewW: number, viewH: number }} view
 * @returns {number} 畫了幾次（fillRect、stroke）
 */
export function draw(fx, g, pass, view) {
  const { st } = fx;
  const lv = st.lv;
  const { camX, camY, viewW, viewH } = view;
  // 鏡頭範圍每次都寫進同一個物件（只有 pool.js 的 inCam 讀，沒有人留著舊的）
  const cam = st.cam ?? (st.cam = { x: 0, y: 0, w: 0, h: 0 });
  cam.x = camX;
  cam.y = camY;
  cam.w = viewW;
  cam.h = viewH;
  if (!(lv.ambient > 0) && !st.bursts.length) return 0;
  const s = g.canvas.width / viewW;
  const u = Math.max(1, Math.round(s));
  const over = pass === 'over';
  viewPx.camX = camX;
  viewPx.camY = camY;
  viewPx.viewW = viewW;
  viewPx.viewH = viewH;
  viewPx.s = s;
  viewPx.u = u;
  let draws = 0;
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);

  for (const L of st.layers) {
    if (L.over !== over) continue;
    g.globalCompositeOperation = 'source-over';
    if (L.kind === 'firework') {
      draws += drawRocket(g, L, viewPx);
      continue;
    }
    draws += drawLayer(fx, g, L);
  }

  draws += drawBursts(fx, g, st.bursts, over, viewPx);
  g.restore();
  return draws;
}
