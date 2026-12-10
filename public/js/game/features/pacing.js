// @ts-check
// 功能模組：重播的節奏回饋（Task FX20，RV1 的 R5、R6）。規則在 ../replay.js，這裡只畫「讓玩家感覺到」的東西：
//   - 東京共享叢集（cluster，def.filter）：查過的服務頭上一塊小字牌：連得到／連不到私有網路、沒有資料庫憑證（def.tags）
//   - 管理介面（octgate，def.sensorLook）：影子靠近偵測器，偵測器的鏡頭轉過來看，浮一句「權杖有效，沒有反應」
//   - 平台資料庫（platformdb，def.edgeNote）：下載數字在跳的時候，畫面下緣出現一行「（現實中，這次讀取沒有觸發任何警示）」
// 減少動態效果：鏡頭直接看過去（不轉）、那一行字直接出現與消失（不淡入淡出）；字牌本來就是靜態的。
// 只看不接手：不改物件、不接手調查，掛鉤只做接線；判斷寫成下面 export 的純函式。
/** @import { Ctx, DrawView, SceneObject, Snapshot } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { COLORS } from '../../engine/palette.js';
import { overlayInsets } from '../../engine/render.js';

/** 偵測器圖（detector-off，33 × 41）裡鏡頭亮點的位置：相對於圖的左上角（亮點 2 × 2 的左上格）。 */
export const LENS = { x: 10, y: 16, w: 2, h: 2, iris: [8, 16, 5, 5], irisColor: '#5f5d4b', glintColor: '#958e7d' };
/** 鏡頭亮點最多往左右、上下挪幾格（不超出鏡頭）。 */
export const GLANCE_RANGE = { left: 2, right: 1, up: 0, down: 2 };
/** 鏡頭轉過來要多久（毫秒）。 */
export const GLANCE_MS = 260;
/** 那一行字淡入要多久（毫秒）。 */
export const EDGE_FADE_MS = 500;
/** 下載停下來之後，那一行字還留多久（毫秒；數字一頓一頓跳，不要每一頓都閃）。 */
export const EDGE_HOLD_MS = 700;
/** 字牌底邊在物件圖上緣之上幾個世界像素（讓開 render.js 的進度條：條高 4、離圖 2；和選到時的金色箭頭：到圖上緣之上約 12）。 */
export const CHIP_GAP = 12;

const PIXEL_FONT = '"Cubic 11", ui-monospace, monospace';
/** 提示條的半透明底（ink 加透明度）。 */
const SHADE = 'rgba(26, 28, 44, 0.85)';

/** @typedef {[number, number]} Vec */

/**
 * 這一幀新進到偵測器範圍裡的偵測器（索引）。looked 是已經看過的。
 * @param {Vec[]} sensors @param {Vec} pos @param {number} radius @param {Set<number> | Map<number, any>} looked
 * @returns {number[]}
 */
export function sensorsToLook(sensors, pos, radius, looked) {
  /** @type {number[]} */
  const out = [];
  sensors.forEach(([sx, sy], i) => {
    if (!looked.has(i) && Math.hypot(pos[0] - sx, pos[1] - sy) <= radius) out.push(i);
  });
  return out;
}

/**
 * 鏡頭亮點要往哪邊挪（整數格）：朝著影子，最多挪到 GLANCE_RANGE。progress 0..1 是轉到一半（動畫用）。
 * @param {Vec} sensor 偵測器腳底 @param {Vec} pos 影子 @param {number} [progress]
 * @returns {Vec}
 */
export function glanceOffset([sx, sy], [px, py], progress = 1) {
  const p = Math.max(0, Math.min(1, progress));
  const dx = px - sx;
  const dy = py - (sy - 20); // 鏡頭大約在腳底上方 20
  const len = Math.hypot(dx, dy) || 1;
  const fx = dx / len;
  const fy = dy / len;
  const x = fx < 0 ? Math.round(fx * GLANCE_RANGE.left * p) : Math.round(fx * GLANCE_RANGE.right * p);
  const y = fy < 0 ? Math.round(fy * GLANCE_RANGE.up * p) : Math.round(fy * GLANCE_RANGE.down * p);
  return [x + 0, y + 0]; // + 0：把 -0 變 0
}

/**
 * 那一行字現在多不透明。onAt：開始下載（數字開始跳）的時刻；offAt：停下來的時刻（還在下載是 null）。
 * @param {{ onAt: number | null, offAt: number | null }} st @param {number} now @param {boolean} reduced
 */
export function edgeAlpha({ onAt, offAt }, now, reduced) {
  if (onAt === null) return 0;
  if (offAt !== null && now - offAt >= EDGE_HOLD_MS) return 0;
  if (reduced) return 1;
  const fadeIn = Math.min(1, Math.max(0, (now - onAt) / EDGE_FADE_MS));
  if (offAt === null) return fadeIn;
  const fadeOut = 1 - Math.max(0, (now - offAt - (EDGE_HOLD_MS - EDGE_FADE_MS)) / EDGE_FADE_MS);
  return Math.max(0, Math.min(fadeIn, fadeOut));
}

/**
 * 共享叢集的服務頭上要掛哪幾塊字牌（由上到下）。還沒查過的不掛；目標過關之後由標籤換名字，不另外掛。
 * @param {SceneObject} obj 重播物件 @param {{ netYes: string, netNo: string, noCred: string }} tags
 * @returns {{ key: string, tone: 'yes' | 'no' }[]}
 */
export function chipsFor(obj, tags) {
  if (!obj?.scanned || !tags || (obj.target && obj.cleared)) return [];
  if (!obj.net) return [{ key: tags.netNo, tone: 'no' }];
  /** @type {{ key: string, tone: 'yes' | 'no' }[]} */
  const out = [{ key: tags.netYes, tone: 'yes' }];
  if (obj.noCred) out.push({ key: tags.noCred, tone: 'no' });
  return out;
}

/** 這一場（同一個 replay 物件）的狀態：換一場就重來。 */
const st = {
  /** @type {any} */ rp: null,
  /** 已經看過的偵測器：索引 → 開始轉過來的時刻 */
  looked: /** @type {Map<number, number>} */ (new Map()),
  edge: { onAt: /** @type {number | null} */ (null), offAt: /** @type {number | null} */ (null), last: 0 },
};

function resetRun(/** @type {any} */ rp) {
  st.rp = rp;
  st.looked = new Map();
  st.edge = { onAt: null, offAt: null, last: rp?.state?.progress ?? 0 };
}

/** 畫布像素：每個世界像素幾個畫布像素。 @param {CanvasRenderingContext2D} g @param {DrawView} view */
function canvasScale(g, view) {
  return g.canvas.width / view.viewW;
}

/** @param {CanvasRenderingContext2D} g @param {string} text @param {number} cx @param {number} bottom @param {number} font @param {number} s @param {{ bg: string, fg: string }} style @returns {number} 字牌上緣 */
function chip(g, text, cx, bottom, font, s, style) {
  g.font = `${font}px ${PIXEL_FONT}`;
  const padX = Math.max(2, Math.round(2 * s));
  const padY = Math.max(1, Math.round(1.5 * s));
  const w = Math.ceil(g.measureText(text).width + padX * 2);
  const h = Math.ceil(font + padY * 2);
  const x = Math.round(cx - w / 2);
  const y = Math.round(bottom - h);
  g.fillStyle = style.bg;
  g.fillRect(x, y, w, h);
  g.fillStyle = style.fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, Math.round(x + w / 2), Math.round(y + h / 2));
  return y;
}

/** @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view */
function drawChips(ctx, g, view) {
  // 只在重播中、而且這場有 tags 時呼叫（見 drawOverlay）
  const rp = /** @type {NonNullable<Ctx['game']['replay']>} */ (ctx.game.replay);
  const tags = /** @type {NonNullable<typeof rp.state.def.tags>} */ (rp.state.def.tags);
  const s = canvasScale(g, view);
  const font = Math.max(8, Math.round(7 * s));
  for (const obj of rp.state.objects) {
    const list = chipsFor(obj, tags);
    if (!list.length) continue;
    const fr = ctx.sprites?.frame?.(/** @type {string} */ (obj.sprite), 0);
    const top = obj.y - (fr ? fr.sh : 20) * (ctx.content.world.spriteScale ?? 1);
    let bottom = Math.round((top - CHIP_GAP - view.camY) * s);
    const cx = Math.round((obj.x - view.camX) * s);
    for (const item of [...list].reverse()) {
      const style = item.tone === 'yes' ? { bg: COLORS.lime, fg: COLORS.ink } : { bg: SHADE, fg: COLORS.mist };
      bottom = chip(g, ctx.t(item.key), cx, bottom, font, s, style) - Math.max(1, Math.round(s));
    }
  }
}

/** @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view */
function drawGlances(ctx, g, view) {
  const rp = /** @type {NonNullable<Ctx['game']['replay']>} */ (ctx.game.replay); // 只在重播中呼叫
  const sensors = rp.state.def.sensors ?? [];
  const s = canvasScale(g, view);
  const pos = ctx.game.player.pos;
  const fr = ctx.sprites?.frame?.('detector-off', 0);
  const sw = fr ? fr.sw : 33;
  const sh = fr ? fr.sh : 41;
  for (const [i, at] of st.looked) {
    const [sx, sy] = sensors[i] ?? [];
    if (!Number.isFinite(sx)) continue;
    const progress = view.reduced ? 1 : Math.min(1, (view.now - at) / GLANCE_MS);
    const [dx, dy] = glanceOffset([sx, sy], pos, progress);
    // 跟 render.js 畫偵測器同一個左上角（四捨五入到畫布像素）
    const left = Math.round((sx - sw / 2 - view.camX) * s);
    const top = Math.round((sy - sh - view.camY) * s);
    const px = (/** @type {number} */ n) => Math.round(n * s);
    const [ix, iy, iw, ih] = LENS.iris;
    g.fillStyle = LENS.irisColor;
    g.fillRect(left + px(ix), top + px(iy), px(iw), px(ih));
    g.fillStyle = LENS.glintColor;
    g.fillRect(left + px(LENS.x + dx), top + px(LENS.y + dy), px(LENS.w), px(LENS.h));
  }
}

/** @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view */
function drawEdge(ctx, g, view) {
  const rp = /** @type {NonNullable<Ctx['game']['replay']>} */ (ctx.game.replay); // 只在重播中、有 edgeNote 的那場呼叫
  const alpha = edgeAlpha(st.edge, view.now, Boolean(view.reduced));
  if (alpha <= 0) return;
  const s = canvasScale(g, view);
  const insetBottom = overlayInsets(view).bottom; // 寬螢幕時下方動作列疊在場景上
  const font = Math.max(8, Math.round(7 * s));
  const text = ctx.t(/** @type {string} */ (rp.state.def.edgeNote));
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = alpha;
  const bottom = Math.round(g.canvas.height - insetBottom * s - 6 * s);
  chip(g, text, Math.round(g.canvas.width / 2), bottom, font, s, { bg: SHADE, fg: COLORS.mist });
  g.restore();
}

export default defineFeature({
  id: 'pacing',

  /** @param {Ctx} ctx */
  onStart(ctx) {
    void ctx;
    resetRun(null);
  },

  /** 偵測器轉過來看；下載數字有沒有在跳。 @param {Ctx} ctx @param {{ now: number, frozen: boolean }} info */
  tick(ctx, { now, frozen }) {
    const rp = ctx.game.replay;
    if (rp !== st.rp) resetRun(rp);
    if (!rp || frozen) return;
    const def = rp.state.def;
    if (def.sensorLook && rp.state.status === 'playing') {
      for (const i of sensorsToLook(def.sensors ?? [], ctx.game.player.pos, def.sensorLook.radius ?? 60, st.looked)) {
        st.looked.set(i, now);
        const [sx, sy] = /** @type {NonNullable<typeof def.sensors>} */ (def.sensors)[i];
        ctx.addFloat(sx, sy, ctx.t(def.sensorLook.float));
      }
    }
    if (def.edgeNote) {
      const p = rp.state.progress;
      const moving = p > st.edge.last && rp.state.status === 'playing';
      st.edge.last = p;
      if (moving) {
        if (st.edge.onAt === null || (st.edge.offAt !== null && now - st.edge.offAt >= EDGE_HOLD_MS)) st.edge.onAt = now;
        st.edge.offAt = null;
      } else if (st.edge.onAt !== null && st.edge.offAt === null) {
        st.edge.offAt = now;
      }
    }
  },

  /** 畫在場景上面（對話框之下）。 @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view */
  draw(ctx, g, view) {
    const rp = ctx.game.replay;
    if (!rp || rp !== st.rp) return;
    const def = rp.state.def;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingEnabled = false;
    if (def.filter && def.tags) drawChips(ctx, g, view);
    if (def.sensorLook && st.looked.size) drawGlances(ctx, g, view);
    g.restore();
    if (def.edgeNote) drawEdge(ctx, g, view);
  },

  /** 測試用：pixelRpg.state.pacing。 @param {Ctx} ctx @param {Snapshot} snap @param {number} now */
  snapshot(ctx, snap, now) {
    void ctx;
    return {
      ...snap,
      pacing: { looked: [...st.looked.keys()], edge: { ...st.edge, alpha: edgeAlpha(st.edge, now, false) } },
    };
  },
});
