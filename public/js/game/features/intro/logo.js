// @ts-check
// 像素字 logo 的畫法：從 zeabur-rpg 的 public/js/intro.js（textMask、styledPiece、drawPieces）搬來。
// 字先用俐方體 12 px 畫成 0/1 的遮罩，再放大成硬邊像素，加外框、往下的厚度、上下兩段顏色。
// 這個檔會碰 canvas，只在瀏覽器裡用；排版與時間在 intro.js。

import { PIXEL_FONT_STACK } from '../../../engine/render-tags.js';
import { COLORS } from '../../../engine/palette.js';

const FONT_PX = 12;
const FONT = `${FONT_PX}px ${PIXEL_FONT_STACK}`;

/** Sweetie 16（跟 tokens.css 同一組，讀得到 CSS 變數就用變數）。 */
export function logoPalette() {
  const css = typeof getComputedStyle === 'function' ? getComputedStyle(document.documentElement) : null;
  const pick = (/** @type {string} */ name, /** @type {string} */ fallback) => css?.getPropertyValue(name).trim() || fallback;
  return {
    ink: pick('--ink', COLORS.ink), navy: pick('--navy', COLORS.navy), gold: pick('--gold', COLORS.gold),
    goldDark: pick('--gold-dark', COLORS.goldDark), paper: pick('--paper', COLORS.paper), mist: pick('--mist', COLORS.mist),
    steel: pick('--steel', COLORS.steel), cyan: pick('--cyan', COLORS.cyan),
  };
}

/** @type {CanvasRenderingContext2D | null} */
let measureCtx = null;

/** 一段字在 12 px 俐方體下的寬（圖上的像素）。 @param {string} text */
export function textWidth(text) {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * 6;
  measureCtx.font = FONT;
  return Math.round(measureCtx.measureText(text).width);
}

/**
 * 把字畫成遮罩，並記下每個字的 x 範圍。
 * @param {string} text
 * @param {boolean} [box] true＝高度固定用整個字框（多行小字每行一樣高）；false＝只取有筆畫的那幾列（大字用）
 */
function textMask(text, box = false) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const chars = Array.from(text);
  // 拿不到畫布：空的遮罩（字塊是空白，不會丟錯）
  if (!ctx) return { mask: new Uint8Array(1), width: 1, top: 0, height: 1, chars, edges: chars.map(() => 2).concat(2) };
  ctx.font = FONT;
  const edges = [0];
  for (let i = 1; i <= chars.length; i++) edges.push(Math.round(ctx.measureText(chars.slice(0, i).join('')).width));
  canvas.width = Math.max(1, edges.at(-1) ?? 0) + 4;
  canvas.height = FONT_PX + 6;
  ctx.font = FONT;
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#fff';
  ctx.fillText(text, 2, 2);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const mask = new Uint8Array(canvas.width * canvas.height);
  let top = canvas.height;
  let bottom = -1;
  for (let i = 0; i < mask.length; i++) {
    if (data[i * 4 + 3] < 128) continue;
    mask[i] = 1;
    const y = Math.floor(i / canvas.width);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  if (bottom < 0) { top = 0; bottom = 0; }
  if (box) { top = Math.min(top, 2); bottom = Math.max(bottom, FONT_PX + 2); }
  return { mask, width: canvas.width, top, height: bottom - top + 1, chars, edges: edges.map((x) => x + 2) };
}

/**
 * 一塊字（一整行或一個字母）：back 是外框與厚度，face 是字面（上下兩段顏色）。
 * @param {ReturnType<typeof textMask>} source @param {number} from @param {number} to 遮罩上的 x 範圍
 * @param {{ zoom: number, outline: number, depth: number, bands: [string, string], palette: ReturnType<typeof logoPalette> }} style
 */
function styledPiece(source, from, to, { zoom, outline, depth, bands, palette }) {
  const w = (to - from) * zoom;
  const h = source.height * zoom;
  const pad = outline;
  const W = w + pad * 2;
  const H = h + pad * 2 + depth;
  const face = new Uint8Array(W * H);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = from + Math.floor(x / zoom);
      const sy = source.top + Math.floor(y / zoom);
      if (source.mask[sy * source.width + sx]) face[(y + pad) * W + x + pad] = 1;
    }
  }
  const ring = outlineRing(face, W, H, outline);
  /** 一層一層塗：每層是「這一格要不要塗」＋顏色。 @param {[(x: number, y: number) => boolean, string][]} layers */
  const paint = (layers) => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;
    for (const [test, color] of layers) {
      ctx.fillStyle = color;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) if (test(x, y)) ctx.fillRect(x, y, 1, 1);
      }
    }
    return canvas;
  };
  const split = pad + Math.round(h * 0.5);
  const back = paint([
    [(x, y) => { for (let d = 1; d <= depth; d++) if (y - d >= 0 && ring[(y - d) * W + x]) return true; return false; }, palette.navy],
    [(x, y) => ring[y * W + x] === 1, palette.ink],
  ]);
  const front = paint([
    [(x, y) => face[y * W + x] === 1 && y < split, bands[0]],
    [(x, y) => face[y * W + x] === 1 && y >= split, bands[1]],
  ]);
  return { back, face: front, w: W, h: H };
}

/**
 * 字面往外描 outline 格的外框遮罩（含字面本身）。
 * @param {Uint8Array} face @param {number} W @param {number} H @param {number} outline
 */
function outlineRing(face, W, H, outline) {
  const ring = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (face[y * W + x]) stampOutline(ring, x, y, W, H, outline);
    }
  }
  return ring;
}

/**
 * 在 (x, y) 周圍蓋外框：|dx|、|dy| 都不超過 outline，而且 |dx| + |dy| 不超過 outline + 1（四個角切掉）；超出圖的部分不畫。
 * @param {Uint8Array} ring @param {number} x @param {number} y @param {number} W @param {number} H @param {number} outline
 */
function stampOutline(ring, x, y, W, H, outline) {
  for (let dy = -outline; dy <= outline; dy++) {
    for (let dx = -outline; dx <= outline; dx++) {
      if (Math.abs(dx) + Math.abs(dy) > outline + 1) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < W && ny < H) ring[ny * W + nx] = 1;
    }
  }
}

/**
 * 一整行小字（標籤、副標、「調查開始」）。
 * @param {string} text @param {{ zoom: number, outline: number, depth: number }} style @param {[string, string]} bands
 * @param {ReturnType<typeof logoPalette>} palette
 */
export function linePiece(text, style, bands, palette) {
  const mask = textMask(text, true);
  return styledPiece(mask, 2, mask.edges.at(-1) ?? 2, { ...style, bands, palette });
}

/**
 * 大字的一行：一個字母一塊（各自掉下來），x 是在這一行裡的位置。空白不產生字塊。
 * @param {string} text @param {{ zoom: number, outline: number, depth: number }} style
 * @param {ReturnType<typeof logoPalette>} palette
 */
export function letterPieces(text, style, palette) {
  const mask = textMask(text);
  const bands = /** @type {[string, string]} */ ([palette.gold, palette.goldDark]);
  /** @type {(ReturnType<typeof styledPiece> & { x: number })[]} */
  const pieces = [];
  mask.chars.forEach((char, i) => {
    if (!char.trim()) return;
    pieces.push({ ...styledPiece(mask, mask.edges[i], mask.edges[i + 1], { ...style, bands, palette }), x: (mask.edges[i] - 2) * style.zoom });
  });
  return pieces;
}

/** 一行字 1 倍時的寬高（給 intro.js 的 introLayout 用）。 @param {string} text @param {boolean} [box] 小字傳 true */
export function lineSize(text, box = false) {
  const mask = textMask(text, box);
  return { w: (mask.edges.at(-1) ?? 2) - 2, h: mask.height };
}

/**
 * 一道斜的光掃過字面：只照在 faces 這張圖已經有顏色的地方。
 * @param {CanvasRenderingContext2D} ctx faces 圖層 @param {number} x 光帶左緣 @param {number} y0 @param {number} h
 * @param {number} band 光帶寬 @param {string} color
 */
export function drawSweep(ctx, x, y0, h, band, color) {
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = color;
  for (let y = 0; y < h; y++) ctx.fillRect(Math.round(x - y / 2), y0 + y, band, 1);
  ctx.restore();
}
