// @ts-check
/** @import { BackgroundEffect, BackgroundFlow, BackgroundPixelSelection } from '../../../types/content' */
/** @import { DrawView } from '../../../types/ui' */
/** @import { Rect } from './geom.js' */

/** @typedef {{ img: CanvasImageSource, sx: number, sy: number, sw: number, sh: number }} BackgroundFrame */
/** @typedef {{ canvas: HTMLCanvasElement, x: number, y: number }} Mask */
/** @typedef {{ mask: Mask, x: number, y: number, scaleX: number, scaleY: number }} Projection */

const disabled = new URLSearchParams(globalThis.location?.search).get('bgfx') === '0';
const BLINK_LEVELS = [0, 0, 1, 0, 0.35, 0.85, 0, 0, 0, 0.55, 0];
const FLOW_LEVELS = [0.3, 1, 0.3];
const REPLAY_ALPHA = 0.2;

/** @type {WeakMap<BackgroundEffect, { bg: BackgroundFrame, mask: Mask | null }>} */
const masks = new WeakMap();
/** @type {HTMLCanvasElement | undefined} */
let overlay;

/** @param {number} r @param {number} g @param {number} b @param {number} hi @param {number} chroma */
function hueOf(r, g, b, hi, chroma) {
  if (chroma === 0) return 0;
  if (hi === r) return ((g - b) / chroma + 6) % 6 * 60;
  if (hi === g) return ((b - r) / chroma + 2) * 60;
  return ((r - g) / chroma + 4) * 60;
}

/** @param {number} r @param {number} g @param {number} b @param {BackgroundPixelSelection} select */
export function matchesBackgroundPixel(r, g, b, { hue: [from, to], minSaturation, minValue }) {
  const hi = Math.max(r, g, b);
  if (hi < minValue) return false;
  const chroma = hi - Math.min(r, g, b);
  if (chroma < hi * minSaturation) return false;
  const hue = hueOf(r, g, b, hi, chroma);
  return from <= to ? hue >= from && hue <= to : hue >= from || hue <= to;
}

/** @param {Pick<BackgroundEffect, 'periodMs' | 'phase'>} effect @param {number} now */
export function backgroundPhase({ periodMs, phase = 0 }, now) {
  const elapsedCycles = now / periodMs + phase;
  return elapsedCycles - Math.floor(elapsedCycles);
}

/** @param {'blink' | 'pulse'} kind @param {number} phase */
export function backgroundLevel(kind, phase) {
  if (kind === 'blink') return BLINK_LEVELS[Math.floor(phase * BLINK_LEVELS.length)];
  return (1 - Math.cos(phase * 2 * Math.PI)) / 2;
}

/** @param {BackgroundEffect} effect @param {BackgroundFrame} bg @returns {Mask | null} */
function makeMask(effect, bg) {
  const [x, y, w, h] = effect.rect;
  const width = Math.min(w, bg.sw - x);
  const height = Math.min(h, bg.sh - y);
  if (width <= 0 || height <= 0 || typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  if (!g) return null;
  const { img, sx, sy } = bg;
  g.drawImage(img, sx + x, sy + y, width, height, 0, 0, width, height);

  let selected = false;
  const data = g.getImageData(0, 0, width, height);
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] && matchesBackgroundPixel(px[i], px[i + 1], px[i + 2], effect.select)) selected = true;
    else px[i + 3] = 0;
  }
  if (!selected) return null;
  g.putImageData(data, 0, 0);
  return { canvas, x, y };
}

/** @param {BackgroundEffect} effect @param {BackgroundFrame} bg */
function maskFor(effect, bg) {
  const cached = masks.get(effect);
  const prev = cached?.bg;
  if (prev && prev.img === bg.img && prev.sx === bg.sx && prev.sy === bg.sy && prev.sw === bg.sw && prev.sh === bg.sh) {
    return cached.mask;
  }
  let mask = null;
  try {
    mask = makeMask(effect, bg);
  } catch {
    // 讀不到像素（例如跨來源的背景）時，仍可繼續畫原圖。
  }
  masks.set(effect, { bg, mask });
  return mask;
}

/** @param {CanvasRenderingContext2D} ctx @param {Projection} p @param {Rect} part @param {number} alpha */
function drawMask(ctx, { mask, x, y, scaleX, scaleY }, [sx, sy, sw, sh], alpha) {
  ctx.globalAlpha = alpha;
  ctx.drawImage(mask.canvas, sx, sy, sw, sh, x + sx * scaleX, y + sy * scaleY, sw * scaleX, sh * scaleY);
}

/** @param {CanvasRenderingContext2D} ctx @param {Projection} p @param {BackgroundFlow} flow @param {number} phase @param {number} alpha */
function drawFlow(ctx, p, { direction, span }, phase, alpha) {
  const { width, height } = p.mask.canvas;
  const vertical = direction === 'up' || direction === 'down';
  const reverse = direction === 'up' || direction === 'left';
  const length = vertical ? height : width;
  const band = span * FLOW_LEVELS.length;
  // 整段光帶先從區域外進來，再離場；循環點的畫面都是原圖。
  const travel = Math.floor(phase * (length + band));
  const start = reverse ? length - travel : travel - band;
  for (let i = 0; i < FLOW_LEVELS.length; i++) {
    const edge = start + i * span;
    const at = Math.max(0, edge);
    const size = Math.min(length, edge + span) - at;
    if (size <= 0) continue;
    drawMask(ctx, p, vertical ? [0, at, width, size] : [at, 0, size, height], alpha * FLOW_LEVELS[i]);
  }
}

/** @param {HTMLCanvasElement} canvas @param {number} x @param {number} y @param {number} w @param {number} h */
function onCanvas(canvas, x, y, w, h) {
  return x < canvas.width && y < canvas.height && x + w > 0 && y + h > 0;
}

/** @param {CanvasRenderingContext2D} ctx @param {BackgroundEffect[]} effects @param {BackgroundFrame} bg
 * @param {Rect} destination @param {number} now @param {boolean} pulseOnly @param {number} brightness */
function drawLayers(ctx, effects, bg, [bx, by, bw, bh], now, pulseOnly, brightness) {
  const scaleX = bw / bg.sw;
  const scaleY = bh / bg.sh;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const effect of effects) {
    if (pulseOnly && effect.kind !== 'pulse') continue;
    const mask = maskFor(effect, bg);
    if (!mask) continue;
    const { width, height } = mask.canvas;
    const x = bx + mask.x * scaleX;
    const y = by + mask.y * scaleY;
    if (!onCanvas(ctx.canvas, x, y, width * scaleX, height * scaleY)) continue;
    const p = { mask, x, y, scaleX, scaleY };
    const phase = backgroundPhase(effect, now);
    const alpha = effect.alpha * brightness;
    if (effect.kind === 'flow') {
      if (effect.flow) drawFlow(ctx, p, effect.flow, phase, alpha);
    } else {
      const level = backgroundLevel(effect.kind, phase);
      if (level > 0) drawMask(ctx, p, [0, 0, width, height], alpha * level);
    }
  }
  ctx.restore();
}

/**
 * 畫在原圖上、氣氛粒子和角色下面。手機鏡頭與重播只畫呼吸光。
 * @param {CanvasRenderingContext2D} ctx @param {BackgroundEffect[] | undefined} effects
 * @param {BackgroundFrame} bg @param {Rect} destination
 * @param {{ now: number, reduced: boolean, replay: unknown, view: Pick<DrawView, 'whole' | 'bgFxOff'> }} frame
 */
export function drawBackgroundEffects(ctx, effects, bg, destination, { now, reduced, replay, view }) {
  if (!effects?.length || reduced || disabled || view.bgFxOff || globalThis.document?.hidden) return;
  const pulseOnly = !view.whole || Boolean(replay);
  const brightness = replay ? REPLAY_ALPHA : 1;
  const [bx, by, bw, bh] = destination;
  if (bw % bg.sw === 0 && bh % bg.sh === 0) {
    drawLayers(ctx, effects, bg, destination, now, pulseOnly, brightness);
    return;
  }
  if (typeof document === 'undefined') return;
  // 小數倍率時先在原圖尺寸合成，再用與背景相同的原點和尺寸縮放，避免裁切邊界取整造成錯位。
  overlay ??= document.createElement('canvas');
  if (overlay.width !== bg.sw) overlay.width = bg.sw;
  if (overlay.height !== bg.sh) overlay.height = bg.sh;
  const g = overlay.getContext('2d');
  if (!g) return;
  g.clearRect(0, 0, bg.sw, bg.sh);
  drawLayers(g, effects, bg, [0, 0, bg.sw, bg.sh], now, pulseOnly, brightness);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(overlay, 0, 0, bg.sw, bg.sh, bx, by, bw, bh);
  ctx.restore();
}
