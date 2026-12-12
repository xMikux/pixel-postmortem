// @ts-check
// 開發者小房間：面板共用的 DOM 小工具、打開面板、按鍵、「幕後花絮」檢查、小龍說話。
/** @import { Ctx } from '../../../../../types/ctx' */
import { assetUrl } from '../../../engine/assets.js';
import { el, stopKeys } from '../../../engine/dom.js';
import { unlock } from '../achievements.js';
import * as R from '../../devroom.js';
import { ACH, ID, room, S } from './state.js';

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
  return image ? assetUrl(`/${room(ctx).assetBase}${image.file}`) : '';
}

/** @param {string} src @param {string} [alt] @param {string} [className] */
export function img(src, alt = '', className = 'dr-img') {
  const node = el('img', className);
  node.src = src;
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

/** 房間裡用的小圖（木箱探頭的走路圖），載過就快取。 @param {string} src */
export function roomImage(src) {
  let image = S.imgs.get(src);
  if (!image) {
    image = new Image();
    image.src = src;
    S.imgs.set(src, image);
  }
  return image.complete && image.naturalWidth ? image : null;
}

/** 日期（＋時間）照語言排：12/7 13:11、Dec 7 13:11。 @param {Ctx} ctx @param {string} date @param {string | null} [time] */
export function fmtDate(ctx, date, time = null) {
  const parts = R.splitDate(date);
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
 * 打開展示面板（sheet.js 的一般面板），關掉時檢查「幕後花絮」。
 * @param {Ctx} ctx @param {string} title @param {Node[]} nodes @param {{ className?: string, panel: any, onClose?: () => void }} opts
 */
export function openPanel(ctx, title, nodes, { className = '', panel, onClose }) {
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
  });
  return wrap;
}

/** 展示物件與其他東西（草稿本、書、藍圖、衣櫃）的旗標。 @param {Ctx} ctx @returns {string[]} */
export function allFlags(ctx) {
  return [...room(ctx).exhibits, ...(room(ctx).extras ?? [])].map((/** @type {any} */ e) => e.flag);
}

/** 10 件展示物件＋4 件其他東西都看過：解開「幕後花絮」。 @param {Ctx} ctx */
export function checkAll(ctx) {
  const flags = allFlags(ctx);
  if (R.seenAll(ctx.game.inspected, flags)) unlock(ctx, ACH.all);
}

/**
 * 小龍說話。換上衣櫃的衣服之後也跟平常一樣（不換成 128 px 造型的半身頭像：試玩時覺得突兀，造型只留在衣櫃面板裡看）。
 * @param {Ctx} ctx @param {string[]} lines @param {(() => void) | null} [then]
 */
export function dragonSay(ctx, lines, then = null) {
  ctx.say(lines, ctx.t('kinds.dragon'), then);
}
