// @ts-check
// 重播的畫法：掃描區、下載區、偵測器與管理員、掃描倒數、提示目標的星星，以及快取寶箱打開的動畫。
// engine/render.js 的 drawScene 只在固定的步驟呼叫 view.layers（見 types/ui.d.ts 的 SceneLayers），不知道畫的是什麼；
// features/replay.js 的 drawOptions 在重播中把 replayLayers 放進 view。前後順序跟放在 engine 的時候一樣，畫面逐像素相同。
/** @import { SceneLayers, SceneObject } from '../../../../../types/ctx' */
/** @import { Frame } from '../../../engine/render.js' */
import { COLORS } from '../../../engine/palette.js';
import { blitSprite } from '../../../engine/render-layout.js';
import { canvasRect, drawScanCount, drawScanHatch } from '../../../engine/render-zones.js';

/** 掃描正在進行嗎（偵測器亮、管理員出現、畫掃描區）。 @param {any} replay */
export function scanning(replay) {
  if (!replay || replay.status !== 'playing') return false;
  return replay.kind === 'scan' || (replay.kind === 'octo' && replay.phase === 'connect');
}

/** 快取的寶箱：跟 chest 同一套的動畫。試過的停在 chest-peek 蓋子掀開那格；中獎的播 chest-opening 再停在 chest-glow。 */
export const CHEST_LOOK = { peek: 'chest-peek', peekHold: 3, peekFps: 10, opening: 'chest-opening', openingFrames: 5, openingFps: 8, glow: 'chest-glow' };

/**
 * 試過的寶箱現在長什麼樣子（沒試過的回傳 null，照物件自己的）。
 * 點下去的那一刻（hitAt，features/replay.js 記的）開始播動畫；clock 是要拿去取格子的時間（沒有就用 now）。
 * @param {SceneObject} obj @param {number} now @param {((name: string) => any) | null} meta sprites.meta
 * @returns {{ sprite: string, clock: number | undefined, alpha: number } | null}
 */
export function chestLook(obj, now, meta) {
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

/** @typedef {{ seconds: number, font: number, x: number, y: number }} ScanNumber */

/**
 * 掃描區（原版的畫法）：預告中的紅色斜線、閃爍；其他區域畫淡淡的框。把中央倒數要畫的數字放進 scanNumbers（標籤畫完再畫）。
 * @param {Frame} f @param {ScanNumber[]} scanNumbers
 */
function drawScanZones(f, scanNumbers) {
  const { ctx, replay, now, reduced, s } = f;
  const rdef = replay?.def;
  if (!scanning(replay) || !rdef?.zones) return;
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
}

/** 下載區：金色虛框，裡面依進度填滿。 @param {Frame} f */
function drawDownloadZone(f) {
  const { ctx, replay, now, reduced, s } = f;
  const rdef = replay?.def;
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
 * 偵測器（掃描時亮）與管理員：跟物件、角色一起依 y 排前後（tie 0，同 y 時畫在最底下）。
 * @param {Frame} f @param {{ y: number, tie: number, draw: () => void }[]} entities 加進這裡
 */
function pushReplayActors(f, entities) {
  const { ctx, replay, now, projection, sprites } = f;
  const rdef = replay?.def;
  if (!rdef) return;
  const scanOn = scanning(replay);
  /** 以 (x, y) 為腳底畫一張圖。 @param {{ img: CanvasImageSource, sx: number, sy: number, sw: number, sh: number }} fr @param {number} x @param {number} y */
  const standing = (fr, x, y) => () => {
    blitSprite(ctx, fr, projection, x, y);
  };
  for (const [sx, sy] of rdef.sensors ?? []) {
    const fr = sprites?.frame?.(scanOn ? 'detector' : 'detector-off', now) ?? null;
    if (fr) entities.push({ y: sy, tie: 0, draw: standing(fr, sx, sy) });
  }
  if (scanOn && rdef.adminAt) {
    const [ax, ay] = rdef.adminAt;
    const fr = sprites?.frame?.('admin', now) ?? null;
    if (fr) entities.push({ y: ay, tie: 0, draw: standing(fr, ax, ay) });
  }
}

/** 掃描倒數（壓在標籤上面才看得清楚）。 @param {Frame} f @param {ScanNumber[]} scanNumbers */
function drawScanNumbers(f, scanNumbers) {
  const { ctx, s } = f;
  if (!scanNumbers.length) return;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const { seconds, font, x, y } of scanNumbers) drawScanCount(ctx, String(seconds), font, x, y, s);
  ctx.restore();
}

/** 重播的提示目標頭上閃星星。 @param {Frame} f @param {Map<string, number>} tops 物件的圖頂（世界 y） */
function drawHintTwinkle(f, tops) {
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

/** @type {ScanNumber[]} 這一幀掃描區算出來的倒數：ground 填、overLabels 畫（同一幀裡先後呼叫） */
const scanNumbers = [];

/** 重播插進 drawScene 的畫法（整個遊戲共用一份，狀態都從 frame.replay 讀）。 @type {SceneLayers} */
export const replayLayers = {
  ground(f) {
    scanNumbers.length = 0;
    drawScanZones(f, scanNumbers);
    drawDownloadZone(f);
  },
  look: chestLook,
  actors: pushReplayActors,
  overLabels(f, tops) {
    drawScanNumbers(f, scanNumbers);
    drawHintTwinkle(f, tops);
  },
};
