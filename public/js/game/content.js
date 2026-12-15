// @ts-check
// 讀內容檔（content/index.json ＋ rooms/ 的場景與資料 ＋ shared/ 的共用資料），合併成一份 content。
import { isObject } from '../engine/util.js';
import { LANGS, lookup } from '../engine/i18n.js';

/** index.json 裡只給載入器看、不併進 content 的欄位。`$schema` 是給編輯器與測試看的。 */
const INDEX_ONLY = new Set(['data', 'rooms', 'i18n', 'credits', '$schema']);

/**
 * 拿掉內容檔第一行的 `"$schema"`（指向 content/schema/ 的 JSON Schema，只給編輯器與 `test/content/schema.test.js` 看）。
 * @template T @param {T} file @returns {T}
 */
export function withoutSchema(file) {
  if (!isObject(file) || !Object.hasOwn(/** @type {object} */ (file), '$schema')) return file;
  const { $schema, ...rest } = /** @type {any} */ (file);
  return /** @type {T} */ (rest);
}

/**
 * 把 index、場景檔、data 檔合併成一份 content（純函式，測試直接用）。
 * - 場景照 index.rooms 的順序放進 content.scenes；同一個 id 出現兩次算衝突。
 * - data 檔的每個頂層欄位併進 content：沒有的直接放；兩邊都是物件（例如 cards、sources）就把裡面的鍵併起來，
 *   同一個鍵出現兩次算衝突；其他情況（陣列、數字、和 index 撞名）都算衝突。
 * @param {any} index content/index.json
 * @param {{ id: string, scene: any }[]} scenes
 * @param {{ path: string, data: any }[]} parts 資料檔，照 index.data 的順序
 * @returns {{ content: any, conflicts: string[] }}
 */
export function mergeContent(index, scenes, parts) {
  /** @type {string[]} */
  const conflicts = [];
  /** @type {any} */
  const content = {};
  for (const [key, value] of Object.entries(index ?? {})) if (!INDEX_ONLY.has(key)) content[key] = value;
  for (const part of parts) mergePart(content, index, part, conflicts);
  content.scenes = {};
  for (const { id, scene } of scenes) {
    if (Object.hasOwn(content.scenes, id)) conflicts.push(`rooms/${id}/scene.json: 場景重複`);
    else content.scenes[id] = withoutSchema(scene);
  }
  return { content, conflicts };
}

/**
 * 把一個 data 檔的頂層欄位併進 content（規則見 mergeContent），衝突記進 conflicts。
 * @param {any} content 合併到一半的 content（會被改） @param {any} index content/index.json
 * @param {{ path: string, data: any }} part @param {string[]} conflicts
 */
function mergePart(content, index, { path, data }, conflicts) {
  for (const [key, value] of Object.entries(withoutSchema(data) ?? {})) {
    if (!(key in content)) {
      content[key] = isObject(value) ? { ...value } : value;
    } else if (isObject(content[key]) && isObject(value) && !(key in index)) {
      for (const [id, item] of Object.entries(value)) {
        if (Object.hasOwn(content[key], id)) conflicts.push(`${path}: ${key}.${id} 重複`);
        else content[key][id] = item;
      }
    } else {
      conflicts.push(`${path}: ${key} 重複`);
    }
  }
}

/** 讀一個 JSON 檔；狀態碼不是 2xx 就丟錯。 @param {string} url @param {typeof fetch} [fetcher] */
export async function fetchJson(url, fetcher = fetch) {
  const res = await fetcher(url);
  if (!res.ok) throw new Error(`content ${url}: ${res.status}`);
  return res.json();
}

/**
 * 同一個語言的字典路徑，供瀏覽器及建置共用。先讀共用字串，再照場景順序讀各房間。
 * @param {Pick<import('../../../types/content').ContentIndex, 'rooms' | 'i18n'>} index
 * @param {string} lang
 */
export function dictionaryPaths(index, lang) {
  return [
    ...index.i18n.map((ns) => `shared/i18n/${lang}/${ns}.json`),
    ...index.rooms.map((room) => `rooms/${room}/${lang}.json`),
  ];
}

/**
 * 標題畫面一定要有的字（都在 shared/i18n/<語言>/core.json）。少了這些，畫面只會剩鍵名。
 * 只挑開機到標題畫面會用到的幾個當代表：core.json 載不到時這些一起不見。
 */
export const CORE_KEYS = /** @type {const} */ (['meta.htmlLang', 'game.title', 'ui.loading', 'title.start', 'title.continue', 'title.newGame']);

/**
 * 核心的字齊全、能拿來開機的語言（照 LANGS 的順序，繁中在前）。core.json 兩個語言都載不到就是空陣列，開機要停下來。
 * @param {Record<string, any>} dicts loadDicts 的結果
 * @returns {(typeof LANGS[number])[]}
 */
export function coreLangs(dicts) {
  return LANGS.filter((lang) => CORE_KEYS.every((key) => lookup(dicts[lang], key) !== undefined));
}

/**
 * 依 index 載入場景檔與 data 檔，合併成 content。任何一個檔載不到、或有衝突，就丟錯（標題畫面顯示 ⚠）。
 * @param {any} index
 * @param {string} [base] content 資料夾的網址，結尾要有 /
 * @param {typeof fetch} [fetcher]
 */
export async function assembleContent(index, base = '/content/', fetcher = fetch) {
  const [scenes, parts] = await Promise.all([
    Promise.all((index.rooms ?? []).map(async (/** @type {string} */ id) =>
      ({ id, scene: await fetchJson(`${base}rooms/${id}/scene.json`, fetcher) }))),
    Promise.all((index.data ?? []).map(async (/** @type {string} */ path) =>
      ({ path, data: await fetchJson(`${base}${path}`, fetcher) }))),
  ]);
  const { content, conflicts } = mergeContent(index, scenes, parts);
  if (conflicts.length) throw new Error(`content 衝突：${conflicts.join('；')}`);
  // 素材的作者與授權（「關於」頁用）：index.credits 是相對於 content/ 的路徑（不含 .json）。
  if (index.credits) content.credits = withoutSchema(await fetchJson(`${base}${index.credits}.json`, fetcher));
  return content;
}

/**
 * 讀 index.json 再組出整份 content。
 * @param {string} [url] index.json 的網址；場景檔與 data 檔從同一個資料夾找
 * @param {typeof fetch} [fetcher]
 */
export async function loadContent(url = '/content/index.json', fetcher = fetch) {
  const index = await fetchJson(url, fetcher);
  return assembleContent(index, url.slice(0, url.lastIndexOf('/') + 1), fetcher);
}
