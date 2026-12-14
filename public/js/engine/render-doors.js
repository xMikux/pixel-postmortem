// @ts-check
// 門的像素箭頭與地墊。
/** @import { SceneObject } from '../../../types/ctx' */
import { COLORS } from './palette.js';

export const DOOR_MAT_W = 28;
export const DOOR_MAT_H = 12;
const DOOR_TINTS = /** @type {Record<string, string>} */ ({ gold: '#ffcd75', cyan: '#73eff7', lime: '#a7f070', rose: '#ef7d57' });
/** 7×4 的箭頭（朝上），其他方向由它轉出來。 */
const ARROW_UP = ['...#...', '..###..', '.##.##.', '##...##'];

/**
 * 箭頭的像素（世界像素，相對於箭頭左上角）：dir 是 up／down／left／right。
 * @param {string} [dir] @returns {[number, number][]}
 */
function buildArrow(dir = 'up') {
  /** @type {[number, number][]} */
  const out = [];
  ARROW_UP.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch !== '#') return;
    if (dir === 'down') out.push([x, 3 - y]);
    else if (dir === 'left') out.push([y, x]);
    else if (dir === 'right') out.push([3 - y, x]);
    else out.push([x, y]);
  }));
  return out;
}

const arrows = { up: buildArrow('up'), down: buildArrow('down'), left: buildArrow('left'), right: buildArrow('right') };
/** @param {string} [dir] @returns {ReadonlyArray<readonly [number, number]>} */
export function arrowPixels(dir = 'up') {
  return dir === 'down' || dir === 'left' || dir === 'right' ? arrows[dir] : arrows.up;
}

/** @param {CanvasRenderingContext2D} ctx @param {SceneObject} obj
 * @param {{ wx: (x: number) => number, wy: (y: number) => number, s: number, now: number, reduced: boolean,
 *   locked: boolean | undefined, u: number, tint: string }} view */
function drawGlowingMat(ctx, obj, { wx, wy, s, now, reduced, locked, u, tint }) {
  // 發光的地墊：深色底、亮框、裡面一層慢慢呼吸的光，中間一個箭頭
  const x0 = Math.round(wx(obj.x - DOOR_MAT_W / 2));
  const y0 = Math.round(wy(obj.y - DOOR_MAT_H));
  const w = Math.round(DOOR_MAT_W * s);
  const h = Math.round(DOOR_MAT_H * s);
  const pulse = reduced || locked ? 0.5 : 0.5 + 0.5 * Math.sin(now / 420);
  ctx.save();
  if (!locked) {
    // 地上一圈淡淡的光（地墊比背景亮一點，遠遠就看得到）
    const glow = ctx.createRadialGradient(x0 + w / 2, y0 + h / 2, 0, x0 + w / 2, y0 + h / 2, w * 0.8);
    glow.addColorStop(0, tint);
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.globalAlpha = 0.18 + 0.14 * pulse;
    ctx.fillStyle = glow;
    ctx.fillRect(x0 - w * 0.3, y0 - h * 0.6, w * 1.6, h * 2.2);
  }
  ctx.globalAlpha = locked ? 0.55 : 0.85;
  ctx.fillStyle = COLORS.ink;
  ctx.fillRect(x0, y0, w, h);
  ctx.globalAlpha = (locked ? 0.15 : 0.18 + 0.22 * pulse);
  ctx.fillStyle = tint;
  ctx.fillRect(x0 + u, y0 + u, w - 2 * u, h - 2 * u);
  ctx.globalAlpha = locked ? 0.6 : 1;
  ctx.strokeStyle = tint;
  ctx.lineWidth = u;
  ctx.strokeRect(x0 + u / 2, y0 + u / 2, w - u, h - u);
  // 四個角各一點亮的
  ctx.fillStyle = COLORS.paper;
  ctx.globalAlpha = locked ? 0.3 : 0.5 + 0.5 * pulse;
  for (const [cx, cy] of [[x0, y0], [x0 + w - u, y0], [x0, y0 + h - u], [x0 + w - u, y0 + h - u]]) ctx.fillRect(cx, cy, u, u);
  ctx.globalAlpha = locked ? 0.6 : 1;
  paintArrow(ctx, obj.dir, wx(obj.x), wy(obj.y - DOOR_MAT_H / 2), u, tint);
  ctx.restore();
}

/**
 * 以 (cx, cy) 為中心畫箭頭（畫布像素），u 是一個世界像素的大小。
 * @param {CanvasRenderingContext2D} ctx @param {string | undefined} dir @param {number} cx @param {number} cy @param {number} u
 * @param {string} color @param {string | null} [outline] 外框的顏色（沒有就不畫）
 */
function paintArrow(ctx, dir, cx, cy, u, color, outline) {
  const vertical = dir === 'up' || dir === 'down' || !dir;
  const aw = vertical ? 7 : 4;
  const ah = vertical ? 4 : 7;
  const x0 = Math.round(cx - aw * u / 2);
  const y0 = Math.round(cy - ah * u / 2);
  const pixels = arrowPixels(dir);
  if (outline) {
    ctx.fillStyle = outline;
    for (const [x, y] of pixels) ctx.fillRect(x0 + (x - 1) * u, y0 + (y - 1) * u, u * 3, u * 3);
  }
  ctx.fillStyle = color;
  for (const [x, y] of pixels) ctx.fillRect(x0 + x * u, y0 + y * u, u, u);
}

/**
 * 畫門的標記。回傳 true＝畫了。
 * @param {CanvasRenderingContext2D} ctx @param {SceneObject} obj
 * @param {{ wx: (x: number) => number, wy: (y: number) => number, s: number, now: number, reduced: boolean,
 *   locked: boolean | undefined, near: boolean, sprites?: any, spriteScale?: number }} o
 */
export function drawDoorMark(ctx, obj, { wx, wy, s, now, reduced, locked, near, sprites, spriteScale = 1 }) {
  const u = Math.max(1, Math.round(s));
  const tint = locked ? COLORS.steel : DOOR_TINTS[obj.tint ?? ''] ?? COLORS.gold;
  if (obj.mark === 'exit') {
    // 背景的出口：門出現後一直有一個小箭頭指出口的方向（免得找不到；名牌仍然靠近才顯示），
    // 慢慢上下晃（減少動態效果時不晃），遠一點時淡一點
    const bob = reduced ? 0 : Math.round(Math.sin(now / 260) * 1.5);
    const [dx, dy] = obj.dir === 'down' ? [0, bob] : obj.dir === 'left' ? [-bob, 0] : obj.dir === 'right' ? [bob, 0] : [0, -bob];
    ctx.save();
    ctx.globalAlpha = near ? 0.9 : 0.6;
    paintArrow(ctx, obj.dir, wx(obj.x + dx), wy(obj.y - 20 + dy), u, tint, COLORS.ink);
    ctx.restore();
    return true;
  }
  const pad = obj.mark === 'mat' && obj.markSprite ? sprites?.frame?.(obj.markSprite, 0) : null;
  if (pad) {
    // 手繪的門標記圖（48×32）：底邊中心對門的座標，當地板畫；上面一個指出口方向的小箭頭
    const w = pad.sw * spriteScale;
    const h = pad.sh * spriteScale;
    ctx.save();
    ctx.globalAlpha = locked ? 0.6 : 1;
    ctx.drawImage(pad.img, pad.sx, pad.sy, pad.sw, pad.sh, Math.round(wx(obj.x - w / 2)), Math.round(wy(obj.y - h)), Math.round(w * s), Math.round(h * s));
    ctx.globalAlpha = locked ? 0.6 : 1;
    // 圖本身已經有顏色（青色的傳送台、黃黑的格柵…），箭頭用白色＋深色外框才看得清楚
    paintArrow(ctx, obj.dir, wx(obj.x), wy(obj.y - h / 2), u, locked ? COLORS.steel : COLORS.paper, COLORS.ink);
    ctx.restore();
    return true;
  }
  if (obj.mark === 'mat') {
    drawGlowingMat(ctx, obj, { wx, wy, s, now, reduced, locked, u, tint });
    return true;
  }
  return false;
}

