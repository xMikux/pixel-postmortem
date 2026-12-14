// @ts-check
// 大廳的練習掃描區（原版 show.json 的 zones.lobby-demo ＋ cue 0-3 的 autoScan）。
// 單人版沒有老師按步驟：玩家第一次走進地板上那塊區域，地板閃紅、倒數兩秒，然後掃描。
//   倒數結束還站在區域裡 → 被掃到，送回大廳入口（scene.entry），給「被掃到了：回到入口，再走一次」
//   倒數結束人在區域外   → 躲過了
// 只觸發一次：結果（被掃到或躲過）記成旗標 `lobbyscan/done`（存在 game.inspected，「從頭開始」會清掉）。
// 對話、面板、過場期間倒數暫停（不會一邊讀對話一邊被掃到）；換場景就取消，下次走進來再來（還沒有旗標）。
// 地板的畫法：平常只有一層幾乎看不到的淡斜線與框（旗標還沒記就畫）；倒數中是紅色斜線、閃爍、中央文字倒數；
// 系統開了「減少動態效果」：不閃、不畫斜線與閃光，改成靜態紅框＋文字倒數。
// 規則是純函式（下面 export 的），掛鉤只做接線。不新增可點的物件，也不動別的物件。
/** @import { Ctx, DrawView, Snapshot } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { inRect } from '../../engine/geom.js';

export const FLAG = 'lobbyscan/done';

// 長方形判斷搬到 geom.js 了；這裡轉出去，測試照舊從這裡拿。
export { inRect };

/**
 * 掃描的狀態機（純函式）。
 * @typedef {{ phase: 'idle' | 'counting' | 'fired', left: number, wasInside: boolean, result: 'caught' | 'dodged' | null }} ScanState
 * @returns {ScanState}
 */
export function initialScan() {
  return { phase: 'idle', left: 0, wasInside: false, result: null };
}

/**
 * 站進場景時的狀態：人已經在區域裡（讀檔、從別處回來）不算「走進來」，要先走出去再走進來才會觸發。
 * @param {boolean} inside @returns {ScanState}
 */
export function sceneScan(inside) {
  return { ...initialScan(), wasInside: inside };
}

/**
 * 往前走一幀。
 * @param {ScanState} st
 * @param {{ inside: boolean, dt: number, frozen: boolean, done: boolean, countMs: number }} input dt 秒；done＝旗標已記
 * @returns {{ state: ScanState, event: 'start' | 'caught' | 'dodged' | null }}
 */
export function stepScan(st, { inside, dt, frozen, done, countMs }) {
  if (st.phase === 'fired') return { state: { ...st, wasInside: inside }, event: null };
  if (st.phase === 'idle') {
    if (!done && !frozen && inside && !st.wasInside) {
      return { state: { phase: 'counting', left: countMs, wasInside: true, result: null }, event: 'start' };
    }
    return { state: { ...st, wasInside: inside }, event: null };
  }
  // counting：凍結（對話、面板、過場）時不減
  const left = frozen ? st.left : st.left - dt * 1000;
  if (left > 0) return { state: { ...st, left, wasInside: inside }, event: null };
  const result = inside ? 'caught' : 'dodged';
  return { state: { phase: 'fired', left: 0, wasInside: inside, result }, event: result };
}

/** 倒數顯示的整數秒（2.0 → 2、0.4 → 1，到 0 為止不顯示 0）。 @param {number} leftMs */
export function countdownSeconds(leftMs) {
  return Math.max(1, Math.ceil(leftMs / 1000));
}

const st = {
  /** @type {ScanState} */ scan: initialScan(),
  /** 掃描發生的時間（畫閃光用），沒有就 null */
  firedAt: /** @type {number | null} */ (null),
  /** 這一幀地板是不是已經由 fxLayer 的 under 畫過了（沒有 fx 模組時改在 draw 畫） */
  floorDrawn: false,
  /** 上一次畫的時間，給 fxLayer 的 under 用 */
  now: 0,
};

/** @param {Ctx} ctx */
function cfg(ctx) {
  const data = ctx.content?.lobbyscan;
  return data && typeof data === 'object' ? data : null;
}

/** 現在要不要管這個場景。 @param {Ctx} ctx */
function active(ctx) {
  const c = cfg(ctx);
  return !!c && ctx.game?.sceneId === c.scene && !ctx.replaying?.();
}

/** @param {Ctx} ctx */
function isDone(ctx) {
  return ctx.game.inspected.has(FLAG);
}

/** @param {Ctx} ctx @param {number} now */
function shouldDraw(ctx, now) {
  if (!active(ctx)) return false;
  if (st.scan.phase === 'counting') return true;
  if (st.scan.phase === 'idle') return !isDone(ctx);
  if (st.firedAt === null || ctx.reduced()) return false;
  const age = now - st.firedAt;
  return age >= 0 && age < (cfg(ctx)?.flashMs ?? 0);
}

/** 畫地板的區域：世界座標換成畫布像素。 @param {CanvasRenderingContext2D} g @param {DrawView} view @param {number[]} rect */
function pxRect(g, view, rect) {
  const s = g.canvas.width / view.viewW;
  const [zx, zy, zw, zh] = rect;
  const x = Math.round((zx - view.camX) * s);
  const y = Math.round((zy - view.camY) * s);
  return { s, x, y, w: Math.round((zx + zw - view.camX) * s) - x, h: Math.round((zy + zh - view.camY) * s) - y };
}

/**
 * 斜線填滿（跟 render.js 預告掃描的畫法一樣，原版是紅色斜線）。
 * @param {CanvasRenderingContext2D} g @param {number} x @param {number} y @param {number} w @param {number} h
 * @param {number} stripe 斜線的粗細（px） @param {string} stroke 顏色
 */
function hatch(g, x, y, w, h, stripe, stroke) {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.strokeStyle = stroke;
  g.lineWidth = stripe;
  g.beginPath();
  for (let offset = -h; offset < w + h; offset += stripe * 2) {
    g.moveTo(x + offset, y);
    g.lineTo(x + offset + h, y + h);
  }
  g.stroke();
  g.restore();
}

/**
 * 地板（物件與角色的下面）：平常幾乎看不到的淡線、倒數中的紅色斜線、剛掃完的閃光。
 * @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view
 */
function drawFloor(ctx, g, view) {
  const c = cfg(ctx);
  if (!c) return;
  const reduced = ctx.reduced();
  const { s, x, y, w, h } = pxRect(g, view, c.rect);
  const line = Math.max(1, Math.round(s));
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (st.scan.phase === 'counting') {
    if (reduced) {
      g.fillStyle = 'rgba(177, 62, 83, 0.28)';
      g.fillRect(x, y, w, h);
    } else {
      g.globalAlpha = Math.floor(view.now / 250) % 2 === 0 ? 1 : 0.72;
      g.fillStyle = 'rgba(177, 62, 83, 0.45)';
      g.fillRect(x, y, w, h);
      hatch(g, x, y, w, h, Math.max(2, Math.round(4 * s)), 'rgba(177, 62, 83, 0.35)');
      g.globalAlpha = 1;
    }
    const border = Math.max(1, Math.round(1.5 * s));
    g.strokeStyle = '#b13e53';
    g.lineWidth = border;
    g.strokeRect(x + border / 2, y + border / 2, w - border, h - border);
  } else if (st.scan.phase === 'idle' && !isDone(ctx)) {
    // 還沒掃過：淡淡的警示線，平常幾乎看不出來
    hatch(g, x, y, w, h, Math.max(1, Math.round(2 * s)), 'rgba(177, 62, 83, 0.07)');
    g.strokeStyle = 'rgba(148, 176, 194, 0.2)';
    g.lineWidth = line;
    g.strokeRect(x + line / 2, y + line / 2, w - line, h - line);
  } else if (st.scan.phase === 'fired' && st.firedAt != null && !reduced) {
    const age = view.now - st.firedAt;
    if (age >= 0 && age < c.flashMs) {
      const k = 1 - age / c.flashMs;
      g.globalAlpha = 0.6 * k;
      g.fillStyle = st.scan.result === 'caught' ? '#f4f4f4' : '#a7f070';
      g.fillRect(x, y, w, h);
    }
  }
  g.restore();
}

export default defineFeature({
  id: 'lobbyscan',
  scenes: ['lobby'],
  order: { after: ['fx'] }, // drawOptions 要在 fx 之後

  onStart() {
    st.scan = initialScan();
    st.firedAt = null;
  },

  /** 換進場景：人已經在區域裡就不算走進來。 @param {Ctx} ctx */
  onEnterScene(ctx) {
    const c = cfg(ctx);
    st.firedAt = null;
    st.scan = sceneScan(!!c && ctx.game.sceneId === c.scene && inRect(ctx.game.player.pos, c.rect));
  },

  /** 離開場景：倒數到一半就取消（沒有旗標，下次走進來再來）。 */
  onLeaveScene() {
    st.scan = initialScan();
    st.firedAt = null;
  },

  /** @param {Ctx} ctx @param {{ now: number, dt: number, frozen: boolean }} info */
  tick(ctx, { now, dt, frozen }) {
    if (st.scan.phase === 'fired' || isDone(ctx) || !active(ctx)) return;
    const c = /** @type {NonNullable<ReturnType<typeof cfg>>} */ (cfg(ctx)); // active() 確認過有設定
    const { state, event } = stepScan(st.scan, {
      inside: inRect(ctx.game.player.pos, c.rect), dt, frozen, done: false, countMs: c.countMs,
    });
    st.scan = state;
    if (event === 'start') {
      ctx.showToast(ctx.t('lobbyscan.start'));
    } else if (event === 'caught' || event === 'dodged') {
      st.firedAt = now;
      ctx.game.inspected.add(FLAG);
      const entry = ctx.game.scene.entry ?? ctx.content.start?.at;
      if (event === 'caught' && entry) ctx.placePlayer(entry);
      ctx.showBanner(ctx.t(event === 'caught' ? 'lobbyscan.caughtTitle' : 'lobbyscan.dodgedTitle'), event === 'caught', 1800);
      ctx.showToast(ctx.t(event === 'caught' ? 'lobbyscan.caughtBody' : 'lobbyscan.dodgedBody'));
      ctx.persist();
    }
  },

  /** 地板畫在物件與角色下面：接在 fx 給的 fxLayer 上；沒有 fx 時改在 draw 畫。 @param {Ctx} ctx @param {DrawView} opts */
  drawOptions(ctx, opts) {
    st.floorDrawn = false;
    if (typeof opts?.fxLayer !== 'function' || !shouldDraw(ctx, opts.now)) return undefined;
    const prev = opts.fxLayer;
    return {
      ...opts,
      fxLayer(/** @type {'under' | 'over'} */ pass, /** @type {CanvasRenderingContext2D} */ g, /** @type {any} */ view) {
        if (pass === 'under') {
          drawFloor(ctx, g, view);
          st.floorDrawn = true;
        }
        return prev(pass, g, view);
      },
    };
  },

  /** 沒走 fxLayer 時的地板，加上倒數的字（壓在物件上面才看得清楚）。 @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view */
  draw(ctx, g, view) {
    if (!shouldDraw(ctx, view.now)) return;
    if (!st.floorDrawn) drawFloor(ctx, g, view);
    if (st.scan.phase !== 'counting') return;
    const c = /** @type {NonNullable<ReturnType<typeof cfg>>} */ (cfg(ctx)); // active() 確認過有設定
    const { s, x, y, w, h } = pxRect(g, view, c.rect);
    const text = ctx.t('lobbyscan.count', { n: countdownSeconds(st.scan.left) });
    const font = Math.round(Math.min(18, Math.max(10, h * 0.3)) * s);
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.font = `${font}px "Cubic 11", ui-monospace, monospace`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const tw = Math.ceil(g.measureText(text).width + 12 * s);
    const th = font + Math.round(4 * s);
    const cx = Math.round(x + w / 2);
    const cy = Math.round(y + h / 2);
    g.fillStyle = 'rgba(26, 28, 44, 0.85)';
    g.fillRect(cx - Math.floor(tw / 2), cy - Math.floor(th / 2), tw, th);
    g.fillStyle = '#f4f4f4';
    g.fillText(text, cx, cy);
    g.restore();
  },

  /** @param {Ctx} ctx @param {Snapshot} snap */
  snapshot(ctx, snap) {
    return {
      ...snap,
      lobbyscan: {
        phase: st.scan.phase,
        result: st.scan.result,
        leftMs: Math.round(st.scan.left),
        done: Boolean(ctx.game?.inspected?.has?.(FLAG)),
      },
    };
  },
});
