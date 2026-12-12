// @ts-check
// 共用的 DOM 小工具：用 id 拿元素、建元素、拆面板的鍵盤監聽、使用者要不要少一點動畫、是不是觸控螢幕。
// 只在函式被呼叫時才碰 document，所以純函式的模組與測試 import 它也不會壞。

/** @param {string} id */
export const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

/**
 * 建一個元素（標籤名寫字面值，回傳的型別就是那個元素：`el('button')` 是 HTMLButtonElement）。
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {string} [className]
 * @param {string} [text] 沒給就不動 textContent（給空字串也算給了）
 * @returns {HTMLElementTagNameMap[K]}
 */
export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * 拆掉面板的鍵盤監聽（keydown 與 keyup 都拆），並把 holder.keys 清成 null。沒有掛過也沒關係。
 * 面板開著時：`holder.keys = handler; addEventListener('keydown', handler, capture)`，關掉時 `stopKeys(holder, capture)`。
 * @param {{ keys: ((event: KeyboardEvent) => void) | null }} holder
 * @param {boolean} [capture] 掛的時候有沒有用捕獲階段
 */
export function stopKeys(holder, capture = false) {
  if (holder.keys) {
    removeEventListener('keydown', holder.keys, capture);
    removeEventListener('keyup', holder.keys, capture);
  }
  holder.keys = null;
}

const reducedQuery = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
const coarseQuery = globalThis.matchMedia?.('(pointer: coarse)');

/** 使用者設定了「減少動態效果」。 */
export const reduced = () => Boolean(reducedQuery?.matches);
/** 主要的指標是手指（手機、平板）。 */
export const coarse = () => Boolean(coarseQuery?.matches);

/**
 * 功能模組自己的樣式表：同一個網址只加一次 <link>。
 * 只負責查同一個 href、沒有就建立連結；不容錯：doc 缺 querySelector 或 head 時照樣拋錯，
 * 由呼叫端決定「沒有 document」「DOM 不完整」要略過還是讓初始化失敗（registry 會回報）。
 * href 要在呼叫端寫成 '/css/….css' 的字串常數：發行版建置會把這種字串換成帶雜湊的檔名。
 * @param {string} href @param {Document} doc
 */
export function ensureStylesheet(href, doc) {
  if (doc.querySelector(`link[href="${href}"]`)) return;
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  doc.head.append(link);
}
