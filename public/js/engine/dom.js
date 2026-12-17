// @ts-check
// 共用的 DOM 小工具：用 id 拿元素、建元素、拆面板的鍵盤監聽、使用者要不要少一點動畫、是不是觸控螢幕。
// 只在函式被呼叫時才碰 document，所以純函式的模組與測試 import 它也不會壞。

/**
 * 用 id 拿元素。型別寫成 HTMLElement，但找不到時其實是 null（呼叫端有些地方靠 `?.` 靜默略過）。
 * 頁面上一定有的元素用 must。
 * @param {string} id
 */
export const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

/**
 * 用 id 拿一定存在的元素（index.html 寫死的）；找不到就丟錯，不讓 null 一路帶到之後才壞。
 * @param {string} id
 * @returns {HTMLElement}
 */
export function must(id) {
  const node = document.getElementById(id);
  if (!node) throw new Error(`#${id}: element missing`);
  return node;
}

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

/** 一張樣式表最多等多久：過了就當作沒載到，畫面照樣出來（樣式晚到會自己套上）。 */
export const STYLE_WAIT_MS = 8000;

/**
 * 每份文件各自記：哪些樣式表在載、哪些載好了。載不到的不留紀錄，下次要用時再試。
 * @typedef {{ done: boolean, promise: Promise<boolean> }} SheetState
 * @type {WeakMap<Document, Map<string, SheetState>>}
 */
const sheetStates = new WeakMap();
/** @type {Set<string>} 已經說過載不到的網址（同一張只說一次） */
const sheetWarned = new Set();
/** @type {WeakSet<object>} 這裡加的 <link>（HTML 裡本來就有的不算）：載不到時拿掉，下次重新加一個再載 */
const sheetLinks = new WeakSet();

/** @param {Document} doc */
function sheetsOf(doc) {
  let known = sheetStates.get(doc);
  if (!known) sheetStates.set(doc, known = new Map());
  return known;
}

/**
 * 載一張樣式表，回傳「載好了沒」：載好是 true；載不到或等超過 STYLE_WAIT_MS 是 false（不會 reject）。
 * 等超過時間的那張還在載：之後再問馬上回 false、不用重等，真的到了之後再問就是 true。
 * 面板、場景要用到某張樣式表時，先 await 這個再顯示，畫面才不會先出現沒有樣式的樣子。同一個網址只加一次 <link>。
 *
 * 入口頁（index.html）用 `<meta name="stylesheet" content="/css/….css">` 標出晚一點才載的樣式表該放的位置：
 * <link> 接在自己的標記後面，樣式表之間的先後（層疊順序）就跟全部寫在 HTML 裡一樣。沒有標記的接在 head 最後。
 * 載不到時把 <link> 拿掉、在主控台說一次，下次呼叫會重新載，不會一直壞著。
 *
 * 不容錯：doc 缺 querySelector 或 head 時照樣拋錯（同步拋，不是回傳 rejected 的 Promise），
 * 由呼叫端決定「沒有 document」「DOM 不完整」要略過還是讓初始化失敗。
 * href 要在呼叫端寫成 '/css/….css' 的字串常數：發行版建置會把這種字串換成帶雜湊的檔名。
 * @param {string} href @param {Document} doc
 * @returns {Promise<boolean>}
 */
export function ensureStylesheet(href, doc) {
  const known = sheetsOf(doc);
  const state = known.get(href);
  if (state) return state.promise;
  /** @type {HTMLLinkElement | null} */
  let link = doc.querySelector(`link[href="${href}"]`);
  if (link?.sheet) {
    const loaded = { done: true, promise: Promise.resolve(true) };
    known.set(href, loaded);
    return loaded.promise;
  }
  if (!link) {
    link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    const mark = doc.querySelector(`meta[name="stylesheet"][content="${href}"]`);
    if (mark) mark.after(link);
    else doc.head.append(link);
    sheetLinks.add(link);
  }
  const node = link;
  /** @type {(ok: boolean) => void} */
  let resolve = () => {};
  /** @type {SheetState} */
  const entry = { done: false, promise: new Promise((done) => { resolve = done; }) };
  let answered = false;
  /** @param {boolean} ok */
  const answer = (ok) => {
    if (answered) return;
    answered = true;
    clearTimeout(timer);
    resolve(ok);
  };
  const stop = () => {
    node.removeEventListener('load', onLoad);
    node.removeEventListener('error', onError);
  };
  const onLoad = () => {
    stop();
    entry.done = true;
    if (answered) entry.promise = Promise.resolve(true); // 等太久已經先回了 false：之後再問就是 true
    answer(true);
  };
  const onError = () => {
    stop();
    if (known.get(href) === entry) known.delete(href);
    if (sheetLinks.has(node)) node.remove(); // 留著壞掉的 <link> 的話，下次會以為還在載
    if (!sheetWarned.has(href)) {
      sheetWarned.add(href);
      console.warn(`[styles] 樣式表載不到：${href}`);
    }
    answer(false);
  };
  // 監聽掛不上去（DOM 不完整）就在這裡同步拋錯，不會變成沒人接的 rejected Promise
  node.addEventListener('load', onLoad);
  node.addEventListener('error', onError);
  // 等太久：先回 false 讓等的人往下走，<link> 與監聽都留著（之後再問不用重等；晚到了照樣算載好，晚到的失敗照樣拿掉重來）
  const timer = setTimeout(() => answer(false), STYLE_WAIT_MS);
  known.set(href, entry);
  return entry.promise;
}

/**
 * 入口頁標了這些時機（標記的 data-when，空白分開，例如 "game"、"scene:plaza"）的樣式表。
 * @param {readonly string[]} when @param {Document} doc
 * @returns {string[]}
 */
function stylesheetsFor(when, doc) {
  /** @type {string[]} */
  const hrefs = [];
  for (const mark of doc.querySelectorAll('meta[name="stylesheet"][data-when]')) {
    const href = mark.getAttribute('content');
    const tags = (mark.getAttribute('data-when') ?? '').split(/\s+/);
    if (href && tags.some((tag) => when.includes(tag))) hrefs.push(href);
  }
  return hrefs;
}

/**
 * 載入口頁標了這些時機的樣式表（見 ensureStylesheet）。都已經載好就回傳 null，呼叫端不用等，時序跟樣式表全寫在 HTML 裡一樣。
 * 回傳的 Promise 不會 reject；載不到的那張等下次呼叫再試。
 * @param {readonly string[]} when @param {Document} doc
 * @returns {Promise<void> | null}
 */
export function ensureStylesheets(when, doc) {
  const known = sheetsOf(doc);
  const waiting = stylesheetsFor(when, doc).filter((href) => !known.get(href)?.done).map((href) => ensureStylesheet(href, doc));
  return waiting.length ? Promise.all(waiting).then(() => undefined) : null;
}

/** 面板請求的序號：每一次請求（whenStyled）、打開面板、離開標題都加一，等樣式表的舊請求回來時對不上就不顯示。 */
let panelRequest = 0;

/** 有更新的面板意圖（打開了別的面板、離開標題）：還在等樣式表的面板請求都作廢。 */
export function supersedePanels() {
  panelRequest += 1;
}

/**
 * 樣式表到了才顯示：入口頁標了這些時機的樣式表都載好了就馬上（同步）呼叫 show，還沒就等載完再呼叫。
 * 給「在別的畫面也開得了」的面板用（例如標題畫面上的成就）；跟著場景走的面板由換場景那邊先等好（game/travel.js）。
 * 等的時候有更新的面板請求（另一個 whenStyled、打開了別的面板、離開標題，見 supersedePanels），這一次就不顯示：只認最新的那一個。
 * 沒有 document（測試）就直接呼叫。
 * @param {readonly string[]} when @param {() => void} show
 */
export function whenStyled(when, show) {
  const request = ++panelRequest;
  const doc = globalThis.document;
  const waiting = typeof doc?.querySelectorAll === 'function' ? ensureStylesheets(when, doc) : null;
  if (waiting) void waiting.then(() => { if (request === panelRequest) show(); });
  else show();
}

/** 有沒有樣式表還在載（除錯與自動化用：等它們載完才截圖、才量）。 @param {Document} doc */
export function stylesheetsPending(doc) {
  const known = sheetStates.get(doc);
  if (!known) return false;
  for (const state of known.values()) if (!state.done) return true;
  return false;
}
