// @ts-check
// 重播專用的畫法（從 render.js 的 drawScene 拆出來）：掃描區、下載區、偵測器與管理員、掃描倒數、提示目標的星星，
// 以及重播物件的樣子（lookOf）。由 render.js 的 drawScene 在固定的步驟呼叫（前後順序跟拆之前一樣，畫面逐像素相同）。
/** @import { SceneObject } from '../../../types/ctx' */
/** @import { Frame } from './render.js' */
import { PIXEL_FONT_STACK } from './render-tags.js';
import { blitSprite } from './render-layout.js';
import { COLORS } from './palette.js';

/** 掃描正在進行嗎（偵測器亮、管理員出現、畫掃描區）。 @param {any} replay */
export function scanning(replay) {
  if (!replay || replay.status !== 'playing') return false;
  return replay.kind === 'scan' || (replay.kind === 'octo' && replay.phase === 'connect');
}

/** 快取的寶箱：跟 chest 同一套的動畫。試過的停在 chest-peek 蓋子掀開那格；中獎的播 chest-opening 再停在 chest-glow。 */
export const CHEST_LOOK = { peek: 'chest-peek', peekHold: 3, peekFps: 10, opening: 'chest-opening', openingFrames: 5, openingFps: 8, glow: 'chest-glow' };

/** @param {SceneObject} obj @param {number} now @param {((name: string) => any) | null} meta */
function chestLook(obj, now, meta) {
  if (obj.result !== 'dead' && obj.result !== 'alive' && obj.result !== 'win') return null;
  const elapsed = typeof obj.hitAt === 'number' && Number.isFinite(obj.hitAt) ? Math.max(0, now - obj.hitAt) : Infinity;
  if (obj.result !== 'win') {
    const fps = meta?.(CHEST_LOOK.peek)?.fps || CHEST_LOOK.peekFps;
    const holdMs = ((CHEST_LOOK.peekHold + 0.5) * 1000) / fps;
    return { sprite: CHEST_LOOK.peek, clock: Math.min(elapsed, holdMs), alpha: obj.result === 'dead' && elapsed >= holdMs ? 0.5 : 1 };
  }
  const m = meta?.(CHEST_LOOK.opening);
  const playMs = ((m?.frames || CHEST_LOOK.openingFrames) * 1000) / (m?.fps || CHEST_LOOK.openingFps);
  return elapsed < playMs
    ? { sprite: CHEST_LOOK.opening, clock: elapsed, alpha: 1 }
    : { sprite: CHEST_LOOK.glow, clock: undefined, alpha: 1 };
}

/**
 * 重播物件現在長什麼樣子：打開、試過、翻過之後換圖、換字、變暗。
 * 寶箱（result）點下去的那一刻（hitAt，features/replay.js 記的）開始播動畫；clock 是要拿去取格子的時間（沒有就用 now）。
 * @param {SceneObject} obj @param {number} [now] @param {((name: string) => any) | null} [meta] sprites.meta
 * @returns {{ sprite: string | undefined, label: string | undefined, alpha: number, clock?: number }}
 */
export function lookOf(obj, now = 0, meta = null) {
  let sprite = obj.sprite;
  let label = obj.label;
  let alpha = 1;
  /** @type {number | undefined} */
  let clock;
  if (obj.cleared && obj.clearedSprite) sprite = obj.clearedSprite;
  if (obj.cleared && obj.clearedLabel) label = obj.clearedLabel;
  const chest = chestLook(obj, now, meta);
  if (chest) ({ sprite, alpha, clock } = chest);
  if (obj.done || (obj.cleared && !obj.target && !obj.node)) alpha = 0.55;
  return { sprite, label, alpha, ...(clock !== undefined && { clock }) };
}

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

/** 世界座標的矩形換成畫布像素（四邊各自取整）。 @param {Frame} f @param {number[]} rect */
function canvasRect(f, [zx, zy, zw, zh]) {
  const rx = Math.round(f.wx(zx));
  const ry = Math.round(f.wy(zy));
  return { rx, ry, rw: Math.round(f.wx(zx + zw)) - rx, rh: Math.round(f.wy(zy + zh)) - ry };
}

/**
 * 1b. 掃描區（原版的畫法）：預告中的紅色斜線、閃爍；其他區域畫淡淡的框。回傳中央倒數要畫的數字（4c 再畫）。
 * @param {Frame} f @returns {{ seconds: number, font: number, x: number, y: number }[]}
 */
export function drawScanZones(f) {
  const { ctx, replay, rdef, now, reduced, s } = f;
  /** @type {{ seconds: number, font: number, x: number, y: number }[]} */
  const scanNumbers = [];
  if (!f.scanOn || !rdef?.zones) return scanNumbers;
  const active = new Map();
  for (const scan of replay.scans) if (scan.fireAt > now) active.set(scan.zone, scan);
  for (const zone of rdef.zones) {
    const zh = zone.rect[3];
    const { rx, ry, rw, rh } = canvasRect(f, zone.rect);
    const scan = active.get(zone.id);
    if (scan) {
      ctx.save();
      ctx.globalAlpha = reduced || Math.floor(now / 250) % 2 === 0 ? 1 : 0.72;
      drawScanHatch(ctx, rx, ry, rw, rh, Math.max(2, Math.round(4 * s)), { stroke: 'rgba(177, 62, 83, 0.35)', fill: 'rgba(177, 62, 83, 0.45)' });
      const borderW = Math.max(1, Math.round(1.5 * s));
      ctx.strokeStyle = COLORS.red;
      ctx.lineWidth = borderW;
      ctx.strokeRect(rx + borderW / 2, ry + borderW / 2, rw - borderW, rh - borderW);
      ctx.restore();
      scanNumbers.push({
        seconds: Math.ceil((scan.fireAt - now) / 1000),
        font: Math.round(Math.min(24, Math.max(10, zh * 0.55)) * s),
        x: Math.round(rx + rw / 2),
        y: Math.round(ry + rh / 2),
      });
    } else {
      const lw = Math.max(1, Math.round(s));
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 176, 194, 0.45)';
      ctx.lineWidth = lw;
      ctx.strokeRect(rx + lw / 2, ry + lw / 2, rw - lw, rh - lw);
      ctx.restore();
    }
  }
  return scanNumbers;
}

/** 1c. 下載區：金色虛框，裡面依進度填滿。 @param {Frame} f */
export function drawDownloadZone(f) {
  const { ctx, replay, rdef, now, reduced, s } = f;
  if (replay?.kind !== 'download' || !rdef?.zone) return;
  const { rx, ry, rw, rh } = canvasRect(f, rdef.zone);
  ctx.save();
  ctx.fillStyle = 'rgba(167, 240, 112, 0.28)';
  ctx.fillRect(rx, ry + rh - Math.round(rh * replay.progress), rw, Math.round(rh * replay.progress));
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = Math.max(1, Math.round(s));
  ctx.setLineDash([Math.round(4 * s), Math.round(3 * s)]);
  ctx.lineDashOffset = reduced ? 0 : -Math.floor(now / 60) % 100;
  ctx.strokeRect(rx, ry, rw, rh);
  ctx.restore();
}

/**
 * 3. 偵測器（掃描時亮）與管理員：跟物件、角色一起依 y 排前後（tie 0，同 y 時畫在最底下）。
 * @param {Frame} f @param {{ y: number, tie: number, draw: () => void }[]} entities 加進這裡
 */
export function pushReplayActors(f, entities) {
  const { ctx, rdef, scanOn, now, projection, sprites } = f;
  /** 以 (x, y) 為腳底畫一張圖。 @param {{ img: CanvasImageSource, sx: number, sy: number, sw: number, sh: number }} fr @param {number} x @param {number} y */
  const standing = (fr, x, y) => () => {
    blitSprite(ctx, fr, projection, x, y);
  };
  for (const [sx, sy] of rdef?.sensors ?? []) {
    const fr = sprites?.frame?.(scanOn ? 'detector' : 'detector-off', now) ?? null;
    if (fr) entities.push({ y: sy, tie: 0, draw: standing(fr, sx, sy) });
  }
  if (scanOn && rdef?.adminAt) {
    const [ax, ay] = rdef.adminAt;
    const fr = sprites?.frame?.('admin', now) ?? null;
    if (fr) entities.push({ y: ay, tie: 0, draw: standing(fr, ax, ay) });
  }
}

/** 4c. 掃描倒數（壓在標籤上面才看得清楚）。 @param {Frame} f @param {{ seconds: number, font: number, x: number, y: number }[]} scanNumbers */
export function drawScanNumbers(f, scanNumbers) {
  const { ctx, s } = f;
  if (!scanNumbers.length) return;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const { seconds, font, x, y } of scanNumbers) drawScanCount(ctx, String(seconds), font, x, y, s);
  ctx.restore();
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

/** 5. 重播的提示目標頭上閃星星。 @param {Frame} f @param {Map<string, number>} tops 物件的圖頂（世界 y） */
export function drawHintTwinkle(f, tops) {
  const { ctx, replay, objects, sprites, now, projection } = f;
  const hinted = replay?.hint ? objects.find((obj) => obj.id === replay.hint) : null;
  if (!hinted || hinted.cleared) return;
  const tw = sprites?.frame?.('twinkle', now);
  const top = tops.get(hinted.id) ?? hinted.y - 20;
  if (!tw) return;
  for (const [dx, dy] of [[-12, 2], [12, -2]]) {
    blitSprite(ctx, tw, projection, hinted.x + dx, { top: top + dy - 12 });
  }
}
