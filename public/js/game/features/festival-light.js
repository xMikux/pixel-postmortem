// @ts-check
/** @import { Rect } from '../../engine/geom.js' */
/** @import { Sprites } from '../../../../types/ui' */
/** @typedef {NonNullable<ReturnType<Sprites['frame']>>} Background */

export const LIGHTUP_MS = 2500;

// 由神社往兩側的攤位，先點石燈，再從內往外點紙燈。
const LANTERNS = [
  [241, 140, 14], [400, 140, 14], [193, 128, 12], [447, 128, 12],
  [229, 21, 11], [411, 21, 11],
  [205, 36, 11], [434, 36, 11], [182, 47, 12], [457, 47, 12],
  [157, 56, 11], [482, 56, 11], [132, 63, 11], [508, 63, 11],
  [107, 68, 12], [534, 68, 12], [78, 71, 11], [561, 71, 11],
  [50, 72, 12], [589, 72, 12], [18, 69, 11], [622, 69, 11],
];

/** @type {{ bg: Background, night: HTMLCanvasElement, lamps: { canvas: HTMLCanvasElement, x: number, y: number }[] } | null} */
let cached = null;

/** @param {number} ms @param {number} from @param {number} to */
function fade(ms, from, to) {
  const p = Math.max(0, Math.min(1, (ms - from) / (to - from)));
  return p * p * (3 - 2 * p);
}

/** @param {number} elapsed */
export const stallBrightness = (elapsed) => fade(elapsed, 1550, LIGHTUP_MS);

/** @param {number} w @param {number} h */
function layer(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  return { canvas, g };
}

/** @param {Background} bg @param {number} x @param {number} y @param {number} radius */
function lampLayer(bg, x, y, radius) {
  const size = radius * 2;
  const { canvas, g } = layer(size, size);
  const left = x - radius;
  const top = y - radius;
  g.drawImage(bg.img, bg.sx + left, bg.sy + top, size, size, 0, 0, size, size);
  const edge = g.createRadialGradient(radius, radius, radius * 0.53, radius, radius, radius);
  edge.addColorStop(0, '#fff');
  edge.addColorStop(1, '#fff0');
  g.globalCompositeOperation = 'destination-in';
  g.fillStyle = edge;
  g.fillRect(0, 0, size, size);
  return { canvas, x: left, y: top };
}

/** @param {Background} bg */
function makeNight(bg) {
  const { img, sx, sy, sw, sh } = bg;
  const { canvas, g } = layer(sw, sh);
  g.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  // 壓掉原圖的暖色溢光，保留神社、階梯至前景通道的一帶冷色月光。
  g.globalCompositeOperation = 'multiply';
  g.save();
  g.translate(320, 162);
  g.scale(128, 260);
  const moon = g.createRadialGradient(0, 0, 0, 0, 0, 1);
  moon.addColorStop(0, '#8296d4');
  moon.addColorStop(0.48, '#657bb9');
  moon.addColorStop(1, '#405281');
  g.fillStyle = moon;
  g.fillRect(-320 / 128, -162 / 260, sw / 128, sh / 260);
  g.restore();
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#46639d21';
  g.fillRect(0, 0, sw, sh);
  for (const [x, y, radius] of LANTERNS) {
    const shade = g.createRadialGradient(x, y, radius * 0.52, x, y, radius);
    shade.addColorStop(0, '#19203dd9');
    shade.addColorStop(1, '#19203d00');
    g.fillStyle = shade;
    g.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
  }
  return { bg, night: canvas, lamps: LANTERNS.map(([x, y, radius]) => lampLayer(bg, x, y, radius)) };
}

/** @param {Background} bg */
export function festivalNight(bg) {
  if (!cached || cached.bg.img !== bg.img || cached.bg.sx !== bg.sx || cached.bg.sy !== bg.sy) cached = makeNight(bg);
  return cached;
}

/** @param {CanvasRenderingContext2D} g @param {Background} bg @param {Rect} area @param {number} elapsed */
export function drawFestivalNight(g, bg, [x, y, w, h], elapsed) {
  const { night, lamps } = festivalNight(bg);
  const remaining = 1 - fade(elapsed, 920, LIGHTUP_MS);
  const scaleX = w / bg.sw;
  const scaleY = h / bg.sh;
  g.save();
  g.globalAlpha = remaining;
  g.drawImage(night, x, y, w, h);
  lamps.forEach(({ canvas, x: left, y: top }, i) => {
    const at = 100 + i * 70;
    const alpha = fade(elapsed, at, at + 320) * remaining;
    if (alpha <= 0) return;
    g.globalAlpha = alpha;
    g.drawImage(canvas, x + left * scaleX, y + top * scaleY, canvas.width * scaleX, canvas.height * scaleY);
  });
  g.restore();
}
