// @ts-check
// 畫區域用的小工具：斜線區、置中的倒數字牌、世界座標的矩形換成畫布像素。
// 誰來用由功能模組決定（重播的掃描區在 game/features/replay-draw.js，大廳的抽查在 game/features/lobbyscan.js）。
/** @import { Frame } from './render.js' */
import { PIXEL_FONT_STACK } from './render-tags.js';
import { COLORS } from './palette.js';

/**
 * 掃描預告的斜線，可加上底色。
 * @param {CanvasRenderingContext2D} ctx @param {number} x @param {number} y @param {number} w @param {number} h @param {number} stripePx
 * @param {{ stroke: string, fill?: string }} colors
 */
export function drawScanHatch(ctx, x, y, w, h, stripePx, { stroke, fill }) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
  }
  ctx.strokeStyle = stroke;
  ctx.lineWidth = stripePx;
  const step = stripePx * 2;
  ctx.beginPath();
  for (let offset = -h; offset < w + h; offset += step) {
    ctx.moveTo(x + offset, y);
    ctx.lineTo(x + offset + h, y + h);
  }
  ctx.stroke();
  ctx.restore();
}

/** 世界座標的矩形換成畫布像素（四邊各自取整）。 @param {Pick<Frame, 'wx' | 'wy'>} f @param {number[]} rect */
export function canvasRect(f, [zx, zy, zw, zh]) {
  const rx = Math.round(f.wx(zx));
  const ry = Math.round(f.wy(zy));
  return { rx, ry, rw: Math.round(f.wx(zx + zw)) - rx, rh: Math.round(f.wy(zy + zh)) - ry };
}

/** 畫置中的掃描倒數字牌。呼叫端先設定文字對齊。
 * @param {CanvasRenderingContext2D} ctx @param {string} text @param {number} font
 * @param {number} x @param {number} y @param {number} s */
export function drawScanCount(ctx, text, font, x, y, s) {
  ctx.font = `${font}px ${PIXEL_FONT_STACK}`;
  const width = Math.ceil(ctx.measureText(text).width + 12 * s);
  const height = font + Math.round(4 * s);
  ctx.fillStyle = 'rgba(26, 28, 44, 0.85)';
  ctx.fillRect(x - Math.floor(width / 2), y - Math.floor(height / 2), width, height);
  ctx.fillStyle = COLORS.paper;
  ctx.fillText(text, x, y);
}
