// @ts-check
/* global __ASSETS_DEVROOM__:readonly */
// 開發者小房間：面板共用的 DOM 小工具、打開面板、按鍵、「幕後花絮」檢查、小龍說話。
/** @import { Ctx } from '../../../../../types/ctx' */
import { hashedAsset } from '../../../engine/assets.js';
import { el, stopKeys } from '../../../engine/dom.js';
import { splitDate } from './rules/pages.js';
import { checkAll, ID, room, S } from './state.js';

// 「幕後花絮」的檢查搬到 state.js（開始遊戲時補發成就、pixelRpg.state 在房間以外也要用），這裡照舊匯出給面板用。
export { allFlags, checkAll } from './state.js';

/**
 * 發行版展示圖的雜湊檔名對照表（格式與查法跟 engine/assets.js 的一樣）。這些圖只有小房間的面板會用，
 * 建置時從主程式的對照表分出來放在這裡（JSON 字串，見 scripts/build.mjs 的 assetDefines），跟這一包程式一起晚載；
 * 開發版沒有對照表，網址照原樣。
 * @type {Record<string, string> | null}
 */
const ROOM_ASSETS = typeof __ASSETS_DEVROOM__ === 'undefined' ? null : JSON.parse(__ASSETS_DEVROOM__);

/** @param {string} label @param {() => void} onClick @param {string} [className] */
export function button(label, onClick, className = 'plain-btn') {
  const btn = el('button', className, label);
  btn.type = 'button';
  btn.addEventListener('click', onClick);
  return btn;
}

/** 展示用的大圖網址（devroom.json 的 images，不在 manifest）。 @param {Ctx} ctx @param {string} key */
export function imageUrl(ctx, key) {
  const image = room(ctx).images?.[key];
  return image ? hashedAsset(ROOM_ASSETS, `/${room(ctx).assetBase}${image.file}`) : '';
}

/** @param {string} src @param {string} [alt] @param {string} [className] */
export function img(src, alt = '', className = 'dr-img') {
  const node = el('img', className);
  if (src) node.src = src; // 沒有網址就不設：空字串會讓瀏覽器再抓一次目前的頁面
  node.alt = alt;
  node.decoding = 'async';
  node.draggable = false;
  return node;
}

/** @type {Map<string, Promise<boolean>>} */
const decoding = new Map();

/**
 * 先下載並解碼一張圖（翻頁前預先載入、換頁前等它）。成功回傳 true；失敗回傳 false（不會 reject），下次會重試。
 * @param {string} src
 */
export function decodedImage(src) {
  let done = decoding.get(src);
  if (!done) {
    const image = new Image();
    image.decoding = 'async';
    image.src = src;
    done = image.decode().then(() => true, () => false);
    decoding.set(src, done);
    void done.then((ok) => { if (!ok && decoding.get(src) === done) decoding.delete(src); });
  }
  return done;
}

/** 忘掉這張圖的解碼紀錄（等太久放棄時用，下次重新載入）。 @param {string} src */
export function forgetImage(src) {
  decoding.delete(src);
}

/** 房間的小圖載不到之後，隔多久才再試一次（這個函式每一幀都會被呼叫，不能每一幀重抓）。 */
export const ROOM_IMAGE_RETRY_MS = 5000;
/** @type {Map<string, number>} 載不到的圖 → 什麼時候（performance.now）可以再試 */
const roomImageRetry = new Map();

/**
 * 房間裡用的小圖（木箱探頭的走路圖），載過就快取。還沒載好、沒有網址或載不到時回傳 null（這一幀不畫）。
 * 載不到的圖跟 decodedImage 一樣從快取淘汰，隔 ROOM_IMAGE_RETRY_MS 再試，不會整場都是空白；第一次載不到時警告一次。
 * @param {string} src
 */
export function roomImage(src) {
  if (!src) return null;
  let image = S.imgs.get(src);
  if (!image) {
    const retryAt = roomImageRetry.get(src);
    if (retryAt !== undefined && performance.now() < retryAt) return null;
    const created = new Image();
    created.onerror = () => {
      if (S.imgs.get(src) === created) S.imgs.delete(src);
      if (!roomImageRetry.has(src)) console.warn('devroom: 房間的小圖載不到，稍後再試', src);
      roomImageRetry.set(src, performance.now() + ROOM_IMAGE_RETRY_MS);
    };
    created.onload = () => { roomImageRetry.delete(src); };
    created.src = src;
    S.imgs.set(src, created);
    image = created;
  }
  return image.complete && image.naturalWidth ? image : null;
}

/** 日期（＋時間）照語言排：12/7 13:11、Dec 7 13:11。 @param {Ctx} ctx @param {string} date @param {string | null} [time] */
export function fmtDate(ctx, date, time = null) {
  const parts = splitDate(date);
  if (!parts) return '';
  const text = ctx.t('devroom.ui.date', { m: parts.m, d: parts.d, mon: ctx.t(`devroom.ui.month.${parts.m}`) });
  return time ? `${text} ${time}` : text;
}

/** 出處一行。 @param {Ctx} ctx @param {string | null | undefined} key */
export function sourceLine(ctx, key) {
  return key ? el('p', 'dr-source', ctx.t('devroom.ui.source', { text: ctx.t(key) })) : null;
}

/** 原話。 @param {Ctx} ctx @param {string | null | undefined} id */
export function quoteBlock(ctx, id) {
  const quote = id ? room(ctx).quotes?.[id] : null;
  if (!quote) return null;
  const box = el('blockquote', 'dr-quote');
  box.append(el('p', '', ctx.t('devroom.ui.quote', { text: ctx.t(quote.text) })), el('cite', '', ctx.t(quote.by)));
  return box;
}

/** @param {...(Node | null | undefined | false)} nodes */
export const kids = (...nodes) => /** @type {Node[]} */ (nodes.filter(Boolean));

/** 面板裡的按鍵（←→ 翻頁、按住空白鍵看前一版）：面板關掉或被別的面板蓋掉就用 stopKeys(S, true) 拆掉。 @param {Ctx} ctx @param {(e: KeyboardEvent) => void} handler */
export function listenKeys(ctx, handler) {
  stopKeys(S, true);
  const token = S.panel;
  const wrapped = (/** @type {KeyboardEvent} */ event) => {
    if (ctx.sheet.kind !== ID || S.panel !== token) {
      stopKeys(S, true);
      return;
    }
    handler(event);
  };
  S.keys = wrapped;
  addEventListener('keydown', wrapped, true);
  addEventListener('keyup', wrapped, true);
}

/** 目前面板的收尾函式（被取代時由 openPanel 呼叫）。 @type {(() => void) | null} */
let release = null;

/**
 * 打開展示面板（sheet.js 的一般面板），關掉時檢查「幕後花絮」。onRemoved：面板不管怎麼離開（含 close() 直接收掉、被取代）都會叫。
 * @param {Ctx} ctx @param {string} title @param {Node[]} nodes
 * @param {{ className?: string, panel: any, onClose?: () => void, onRemoved?: () => void }} opts
 */
export function openPanel(ctx, title, nodes, { className = '', panel, onClose, onRemoved }) {
  stopKeys(S, true);
  // 面板被另一個面板直接取代時，舊面板的收尾（計時器、待提交的請求）也要做。
  const replaced = release;
  release = onClose ?? null;
  replaced?.();
  S.panel = panel;
  const wrap = el('div', `dr ${className}`.trim());
  wrap.append(...nodes);
  ctx.sheet.showPanel({
    kind: ID,
    title,
    nodes: [wrap],
    className: 'dr-body',
    onClose: () => {
      stopKeys(S, true);
      S.panel = null;
      if (release === (onClose ?? null)) release = null;
      onClose?.();
      checkAll(ctx);
    },
    onRemoved,
  });
  return wrap;
}

/**
 * 小龍說話。換上衣櫃的衣服之後也跟平常一樣（不換成 128 px 造型的半身頭像：試玩時覺得突兀，造型只留在衣櫃面板裡看）。
 * @param {Ctx} ctx @param {string[]} lines @param {(() => void) | null} [then]
 */
export function dragonSay(ctx, lines, then = null) {
  ctx.say(lines, ctx.t('kinds.dragon'), then);
}
