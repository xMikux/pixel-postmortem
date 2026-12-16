// @ts-check
/* global __CONTENT__:readonly, __CONTENT_CHUNKS__:readonly */
// 發行版每種語言有一份帶雜湊的核心內容檔（__CONTENT__），進特定場景前才載的內容也依語言分包（__CONTENT_CHUNKS__）。
// 開發版沒有合成檔，照舊一個一個讀；晚載的那幾個檔開機時一樣只留核心要的欄位（coreFetcher），兩邊開機後的內容相同。
import { extendDict, LANGS } from '../engine/i18n.js';
import { isObject } from '../engine/util.js';
import { fetchJson, withoutSchema } from './content.js';

export const coreUrls = typeof __CONTENT__ === 'undefined' ? null : __CONTENT__;
/** 合成檔從發出請求到解析完本文最多等多久（毫秒）。連線或本文卡住時，時間到就中止、改成一個一個讀。 */
export const BUNDLE_WAIT_MS = 8000;
const chunkUrls = typeof __CONTENT_CHUNKS__ === 'undefined' ? null : __CONTENT_CHUNKS__;

/** @typedef {typeof LANGS[number]} Lang */

/**
 * 留在核心的欄位怎麼寫：true＝整個留；物件＝只留列出的欄位，各自再照它的規則；[規則]＝陣列的每一項都照規則。沒列的不留。
 * @typedef {true | readonly [Keep] | { readonly [field: string]: Keep }} Keep
 */

/** 小房間的字典留在核心的字：地圖與成就面板上的房間名字、祭典廣場的後台門與石板、標題「關於」的捷徑。 @type {Keep} */
const DEVROOM_DICT = { scene: true, devroom: { door: true, about: true } };

/**
 * 進場景前才載的內容。每一包列出它的檔（相對於 content/），以及那個檔在核心（開機就載）裡留下哪些欄位：
 * 房間以外也會讀的才留，其他的等那一包到了才有（mergeLazyContent 換成完整的）。場景檔（scene.json）不列在這裡，整個留在核心：
 * 存檔在不在這一間、地圖、成就面板、圖的分批載入都要看它。
 *
 * devroom.json 在房間以外被讀的地方（動到這些讀法就要回來對這張表，test/unit/lazy-content.test.js 會比對）：
 * - 收集進度與成就進度（features/collection.js）：rejects 與 crate.pool 的 id、papers 與 lies.items 的 id、achievements 的規則。
 * - 匿名統計能送哪些 id（features/analytics.js）：extras 的 id 與 kind、lies.items 的 id、jukebox 每一首的 id。
 * - 祭典廣場的後台門、標題「關於」的捷徑、開始遊戲時補發的成就、pixelRpg.state 的 devroom 欄位（features/devroom/shell.js、door.js）：
 *   unlock、achievements、lies.items、rejects、crate，以及規則沒寫 flags 時退回去看的 exhibits／extras 的 flag。
 * @type {Readonly<Record<string, Readonly<Record<string, Keep>>>>}
 */
export const LAZY_CONTENT = Object.freeze({
  devroom: {
    'rooms/devroom/devroom.json': {
      devroom: {
        version: true,
        unlock: true,
        achievements: true,
        exhibits: [{ id: true, flag: true }],
        extras: [{ id: true, kind: true, flag: true }],
        rejects: [{ id: true }],
        papers: [{ id: true }],
        lies: { achievement: true, items: [{ id: true }] },
        crate: { pool: true, cut: true, achievement: true },
        jukebox: { groups: [{ tracks: [{ id: true }] }] },
      },
    },
    'rooms/devroom/making.json': {},
    ...Object.fromEntries(LANGS.map((lang) => [`rooms/devroom/${lang}.json`, DEVROOM_DICT])),
  },
});

/** @type {Map<string, Keep>} 晚載的檔 → 留在核心的欄位 */
const CORE_FIELDS = new Map(Object.values(LAZY_CONTENT).flatMap((files) => Object.entries(files)));

/**
 * 照規則留欄位（純函式，不改原本的值）。規則是物件或陣列、值卻不是，就當作沒有這個欄位。
 * @param {unknown} value @param {Keep} keep @returns {unknown}
 */
export function keepFields(value, keep) {
  if (keep === true) return value;
  if (Array.isArray(keep)) return Array.isArray(value) ? value.map((item) => keepFields(item, keep[0])) : undefined;
  if (!isObject(value)) return undefined;
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const [field, rule] of Object.entries(keep)) {
    if (!Object.hasOwn(value, field)) continue;
    const kept = keepFields(value[field], rule);
    if (kept !== undefined) out[field] = kept;
  }
  return out;
}

/**
 * 一個內容檔在核心裡的樣子：晚載的檔只留 LAZY_CONTENT 列的欄位，其他的檔原樣回傳。建置（核心合成檔）與開機（coreFetcher）共用。
 * @template T
 * @param {string} path 相對於 content/ 的路徑 @param {T} data
 * @returns {T}
 */
export function coreContent(path, data) {
  const keep = CORE_FIELDS.get(path);
  return keep ? /** @type {T} */ (keepFields(data, keep)) : data;
}

/**
 * 讀內容檔用的 fetcher：base 底下、合成檔裡有的檔（值是物件或陣列）直接從合成檔拿；其他網址、值無效、或合成檔載不到時照常 fetch。
 * 拿到的是同一個物件（每個檔開機只讀一次），不再複製。
 * 合成檔載不到、JSON 壞掉或最外層不是物件（例如陣列）：交給 warn 一則原因，退回一個一個讀。
 * 連線或本文卡住（不丟錯也沒有結果）也一樣：取得回應加上解析本文最多等 limit 毫秒，時間到就中止這個請求、退回一個一個讀。
 * @param {string} base content 資料夾的網址，例如 '/content/'
 * @param {typeof fetch} [fetcher]
 * @param {string | null} [url] 合成檔的網址；沒有就直接回傳 fetcher
 * @param {(message: string) => void} [warn]
 * @param {{ required?: boolean, limit?: number }} [options] required：切換語言時要整份到齊，合成檔壞掉、少檔或逾時就丟錯。
 * @returns {Promise<typeof fetch>}
 */
export async function contentFetcher(base, fetcher = fetch, url = null, warn = (message) => console.warn(message), { required = false, limit = BUNDLE_WAIT_MS } = {}) {
  if (!url) return fetcher;
  /** @type {unknown} */
  let files;
  let reason = '';
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const expired = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller?.abort();
      reject(new Error(`${limit} ms 內沒有載完`));
    }, limit);
  });
  const fetched = (async () => {
    const res = await (controller ? fetcher(url, { signal: controller.signal }) : fetcher(url));
    if (res.ok) files = await res.json();
    else reason = `HTTP ${res.status ?? '?'}`;
  })();
  try {
    await Promise.race([fetched, expired]);
  } catch (error) {
    reason = error instanceof Error ? error.message : String(error);
  } finally {
    clearTimeout(timer);
  }
  if (!reason && !isObject(files)) reason = `不是物件：${Array.isArray(files) ? 'array' : String(files)}`;
  if (reason) {
    if (required) throw new Error(`content ${url}: ${reason}`);
    warn(`content: 內容合成檔載不到，改成一個一個讀（${url}：${reason}）`);
    return fetcher;
  }
  const bundled = /** @type {Record<string, unknown>} */ (files);
  /** @type {typeof fetch} */
  const get = async (input, init) => {
    const href = String(input);
    const path = href.startsWith(base) ? href.slice(base.length) : '';
    const data = path && Object.hasOwn(bundled, path) ? bundled[path] : undefined;
    // 值不是物件或陣列（例如 null）就當作合成檔沒有這個檔，改讀個別檔。
    if (!data || typeof data !== 'object') {
      if (required && path) throw new Error(`content ${url}: ${path} missing`);
      return fetcher(input, init);
    }
    return /** @type {Response} */ (/** @type {unknown} */ ({ ok: true, status: 200, json: async () => data }));
  };
  return get;
}

/**
 * 開機用的 fetcher：晚載的檔只交出留在核心的欄位。發行版的核心合成檔在建置時已經裁過（再裁一次結果一樣）；
 * 開發版、以及合成檔載不到退回個別檔時，讀到的是完整的檔，在這裡裁。所以不管哪一種，開機後的 content 與字典都一樣，
 * 完整的內容一律等 loadLazyContent。
 * @param {string} base content 資料夾的網址 @param {typeof fetch} fetcher contentFetcher 的結果
 * @returns {typeof fetch}
 */
export function coreFetcher(base, fetcher) {
  return async (input, init) => {
    const res = await fetcher(input, init);
    const href = String(input);
    const path = href.startsWith(base) ? href.slice(base.length) : '';
    if (!res.ok || !CORE_FIELDS.has(path)) return res;
    return /** @type {Response} */ (/** @type {unknown} */ ({ ok: true, status: res.status, json: async () => coreContent(path, await res.json()) }));
  };
}

/**
 * 兩個中止訊號任一個中止就中止（合成檔自己的期限，加上場景包的期限）。瀏覽器沒有 AbortSignal.any 時只看外層那一個。
 * @param {AbortSignal | null | undefined} inner @param {AbortSignal} outer
 */
function bothSignals(inner, outer) {
  if (!inner) return outer;
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([inner, outer]) : outer;
}

/**
 * 載一包晚載的內容（完整的檔）。發行版讀那一包的合成檔，載不到就退回一個一個讀（跟核心合成檔同一套）；開發版一個一個讀。
 * 任何一個檔載不到就 reject，什麼都不併（呼叫端下次再試）。
 * @param {string} name LAZY_CONTENT 的包名 @param {string} base content 資料夾的網址
 * signal：中止時所有還沒回來的請求（合成檔與個別檔）一起放棄，結果是 reject。
 * @param {{ lang?: Lang, fetcher?: typeof fetch, url?: string | null, warn?: (message: string) => void, signal?: AbortSignal }} [o]
 * @returns {Promise<Record<string, unknown>>} 相對於 content/ 的路徑 → 檔案內容
 */
export async function loadLazyContent(name, base, { lang, fetcher = fetch, url = lang ? chunkUrls?.[name]?.[lang] ?? null : null, warn, signal } = {}) {
  const paths = Object.keys(LAZY_CONTENT[name] ?? {}).filter((path) => !lang || belongsToLanguage(path, lang));
  /** @type {typeof fetch} */
  const abortable = signal ? (input, init) => fetcher(input, { ...init, signal: bothSignals(init?.signal, signal) }) : fetcher;
  const get = await contentFetcher(base, abortable, url, warn);
  signal?.throwIfAborted();
  const files = await Promise.all(paths.map((path) => fetchJson(`${base}${path}`, get)));
  return Object.fromEntries(paths.map((path, i) => [path, files[i]]));
}

/** 字典檔的路徑（rooms/<房間>/<語言>.json、shared/i18n/<語言>/<命名空間>.json）：第 1 或第 2 組是語言。 */
const DICT_PATH = new RegExp(`^(?:rooms/[^/]+/(${LANGS.join('|')})|shared/i18n/(${LANGS.join('|')})/[^/]+)\\.json$`);
const SCENE_PATH = /^rooms\/([^/]+)\/scene\.json$/;

/** @param {string} path @param {Lang} lang */
export function belongsToLanguage(path, lang) {
  const dict = DICT_PATH.exec(path);
  return !dict || (dict[1] ?? dict[2]) === lang;
}

/**
 * 把一包晚載的內容併進執行中的 content 與字典（就地改，遊戲各處拿的都是同一份）：
 * - 資料檔：每個頂層欄位換成完整的（核心裡只有 LAZY_CONTENT 留下的那幾個欄位，完整的包含它們）。
 * - 場景檔：放進 content.scenes。
 * - 字典檔：併進那個語言的字典（engine/i18n.js 的 extendDict，字典與量字快取跟著失效）；開機時沒載到的語言不補。
 * @param {Record<string, unknown>} files loadLazyContent 的結果
 * @param {Record<string, any> | null} content 切換語言時傳 null，只補字典。
 * @param {Record<string, any>} dicts
 * @param {(message: string) => void} [warn]
 */
export function mergeLazyContent(files, content, dicts, warn = (message) => console.warn(message)) {
  /** @type {Record<string, { ns: string, dict: unknown }[]>} */
  const late = {};
  for (const [path, file] of Object.entries(files)) {
    const dict = DICT_PATH.exec(path);
    const scene = SCENE_PATH.exec(path);
    if (dict) (late[dict[1] ?? dict[2]] ??= []).push({ ns: path, dict: file });
    else if (content && scene) content.scenes[scene[1]] = withoutSchema(file);
    else if (content) Object.assign(content, withoutSchema(file));
  }
  for (const [lang, parts] of Object.entries(late)) {
    if (!dicts[lang]) continue;
    const conflicts = extendDict(dicts[lang], parts);
    if (conflicts.length) warn(`i18n ${lang} 晚載的字跟開機載的不一樣（晚載的蓋過去）：${conflicts.join('、')}`);
  }
}
