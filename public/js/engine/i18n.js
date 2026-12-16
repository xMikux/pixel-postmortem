// @ts-check
// 同一個語言的文字檔合併成一本字典。
// 缺字時退回繁中，繁中也沒有就顯示鍵名（方便找出漏掉的字）。
// 鍵名取自 JSON 裡的欄位路徑，例如 rooms/cache/zh-TW.json 裡的 scene.cache.name。
import { decodeText } from './text-codec.js';
import { isObject } from './util.js';

export const DEFAULT_LANG = 'zh-TW';
export const LANGS = /** @type {const} */ (['zh-TW', 'en']);
export const LANG_NAMES = { 'zh-TW': '繁體中文', en: 'English' };

/** @param {unknown} lang @returns {lang is 'zh-TW' | 'en'} */
export function isLang(lang) {
  return typeof lang === 'string' && /** @type {readonly string[]} */ (LANGS).includes(lang);
}

/**
 * 第一次開遊戲、還沒選過語言時用：看瀏覽器的偏好語言清單，第一個是中文（zh、zh-TW、zh-CN…都算）就用繁中，
 * 其他語言用英文；沒有資訊就用繁中。
 * @param {readonly string[] | string | null | undefined} languages `navigator.languages`（或單一語言字串）
 * @returns {'zh-TW' | 'en'}
 */
export function guessLang(languages) {
  const first = (Array.isArray(languages) ? languages[0] : languages) ?? '';
  const lang = String(first).trim().toLowerCase();
  return lang === '' || lang.startsWith('zh') ? DEFAULT_LANG : 'en';
}

/**
 * 用「a.b.c」的路徑在巢狀物件裡找字串；找不到或不是字串時回傳 undefined。
 * @param {any} dict
 * @param {string} key
 * @returns {string | undefined}
 */
export function lookup(dict, key) {
  let node = dict;
  for (const part of key.split('.')) {
    if (node == null || typeof node !== 'object') return undefined;
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}

/**
 * 把 {name} 這種佔位字換成 vars 裡的值；沒給的保留原樣。
 * 英文的單複數寫成 {name:單數|複數}：值是 1 用單數，其他用複數（只換字，數字另外寫 {name}）。
 * 例：「{lies} {lies:lie|lies}」→「1 lie」「2 lies」。
 * @param {string} text
 * @param {Record<string, string | number>} [vars]
 */
export function format(text, vars) {
  if (!vars) return text;
  return text
    .replace(/\{(\w+):([^{}|]*)\|([^{}]*)\}/g, (whole, name, one, other) => (name in vars ? (Number(vars[name]) === 1 ? one : other) : whole))
    .replace(/\{(\w+)\}/g, (whole, name) => (name in vars ? String(vars[name]) : whole));
}

// 字型或語言改變時，字典與量字快取在下次讀取前一起失效，不用留住各畫布或字典的參照。
export let textRevision = 0;
export function invalidateTextCaches() {
  textRevision++;
}

/** 只收 lookup 能走到的字串。含句點的欄名不是一段合法的路徑。
 * @param {any} node @param {Map<string, string>} out @param {string} [prefix] */
function flatten(node, out, prefix = '') {
  if (!node || typeof node !== 'object') return;
  for (const [part, value] of Object.entries(node)) {
    if (part.includes('.')) continue;
    const key = prefix + part;
    if (typeof value === 'string') out.set(key, value);
    else flatten(value, out, key + '.');
  }
}

/**
 * @param {Record<string, any>} dicts 語言代碼 → 字典
 * @param {string} lang
 */
export function createI18n(dicts, lang) {
  let current = isLang(lang) && dicts[lang] ? lang : DEFAULT_LANG;
  /** @type {Map<string, string>} */
  const texts = new Map();
  let revision = -1;
  function refresh() {
    texts.clear();
    if (current !== DEFAULT_LANG) flatten(dicts[DEFAULT_LANG], texts);
    flatten(dicts[current], texts);
    revision = textRevision;
  }
  refresh();
  return {
    get lang() { return current; },
    /** @param {string} next */
    setLang(next) {
      if (next !== current && isLang(next) && dicts[next]) {
        current = next;
        invalidateTextCaches();
      }
      return current;
    },
    /**
     * @param {string} key
     * @param {Record<string, string | number>} [vars]
     */
    t(key, vars) {
      if (revision !== textRevision) refresh();
      return format(texts.get(key) ?? key, vars);
    },
    /** @param {string} key */
    has(key) {
      // has 只檢查目前語言，不能把補上的繁中也算進去。
      return lookup(dicts[current], key) !== undefined;
    },
  };
}

/**
 * 把一個檔的字併進 into（就地改）。同一個鍵出現兩次算衝突：後面的蓋過前面的，並記進 conflicts。
 * sameOk：兩邊一樣的字不算衝突（晚載的字典檔含有開機時已經載過的那幾個字）。
 * @param {any} into @param {any} from @param {string} path @param {string} ns @param {string[]} conflicts @param {boolean} sameOk
 */
function mergeInto(into, from, path, ns, conflicts, sameOk) {
  for (const [key, raw] of Object.entries(from ?? {})) {
    const value = typeof raw === 'string' ? decodeText(raw) : raw;
    const here = path ? `${path}.${key}` : key;
    const isObj = isObject(value);
    if (!Object.hasOwn(into, key)) {
      into[key] = isObj ? mergeInto({}, value, here, ns, conflicts, sameOk) : value;
    } else if (isObj && into[key] && typeof into[key] === 'object') {
      mergeInto(into[key], value, here, ns, conflicts, sameOk);
    } else if (!(sameOk && into[key] === value)) {
      conflicts.push(`${ns}: ${here}`);
      into[key] = isObj ? mergeInto({}, value, here, ns, conflicts, sameOk) : value;
    }
  }
  return into;
}

/**
 * 把同一個語言的幾個命名空間檔深度合併成一本字典（純函式）。
 * 同一個鍵（或同一條路徑一邊是字、一邊是物件）出現兩次算衝突：後面的檔蓋過前面的，並列在 conflicts 裡。
 * @param {{ ns: string, dict: any }[]} parts 照呼叫端指定的檔案順序
 * @returns {{ dict: Record<string, any>, conflicts: string[] }}
 */
export function mergeDicts(parts) {
  /** @type {string[]} */
  const conflicts = [];
  /** @type {Record<string, any>} */
  const dict = {};
  // `$schema` 與發行版彩蛋 `_note` 都不併進字典。
  for (const { ns, dict: part } of parts) {
    const { $schema, _note, ...keys } = part ?? {};
    mergeInto(dict, keys, '', ns, conflicts, false);
  }
  return { dict, conflicts };
}

/**
 * 晚一點才載的字典檔（進某個場景前才載的那一包）併進已經在用的字典：就地改 dict（createI18n 拿的是同一個物件），
 * 併完讓字典與量字快取一起失效（跟換語言、字型載入同一套 invalidateTextCaches），下一次 t() 就查得到新的字。
 * 開機時已經載過、內容一樣的字不動；同一個鍵兩邊不一樣算衝突，晚載的蓋過去，列在回傳值裡。
 * @param {Record<string, any>} dict 某個語言的字典（loadDicts 的結果）
 * @param {{ ns: string, dict: any }[]} parts
 * @returns {string[]} 衝突
 */
export function extendDict(dict, parts) {
  /** @type {string[]} */
  const conflicts = [];
  for (const { ns, dict: part } of parts) {
    const { $schema, _note, ...keys } = part ?? {};
    mergeInto(dict, keys, '', ns, conflicts, true);
  }
  invalidateTextCaches();
  return conflicts;
}

/**
 * 載入指定語言的字典（預設全部）。
 * - 有提供 pathsFor：依序讀取該語言的相對路徑，再用 mergeDicts 合併（遊戲用這個）。
 *   某個檔載不到就略過（那些字退回繁中）；一個語言一個檔都沒載到，就當作沒有這個語言。
 * - pathsFor 是命名空間清單時，讀取 `${base}${lang}/${ns}.json`。
 * - 沒給 pathsFor：每個語言讀單一檔 `${base}${lang}.json`（舊格式，測試與工具用）。
 * 載不到的檔（語言、路徑、原因：HTTP 狀態、網路錯誤或 JSON 壞掉）全部載完後合成一則訊息交給 warn，不一個檔一則。
 * 缺了哪些字、要不要停下來，由呼叫端看合併好的字典決定。
 * @param {string} base 例如 '/content/'
 * @param {typeof fetch} [fetcher]
 * @param {((lang: typeof LANGS[number]) => string[]) | string[]} [pathsFor] 語言對應的字典路徑或命名空間清單
 * @param {(message: string) => void} [warn] 命名空間衝突、有檔載不到時呼叫
 * @param {{ languages?: readonly (typeof LANGS[number])[], requireAll?: boolean }} [options]
 */
export async function loadDicts(base, fetcher = fetch, pathsFor, warn = (message) => console.warn(message), { languages = LANGS, requireAll = false } = {}) {
  /** @type {Record<string, any>} */
  const dicts = {};
  /** @type {string[]} */
  const missing = [];
  /** @param {string} lang @param {string} path 相對於 base @returns {Promise<any>} */
  async function get(lang, path) {
    /** @type {Response} */
    let res;
    try {
      res = await fetcher(`${base}${path}`);
    } catch (error) {
      missing.push(`${lang} ${path}（${describeError('network', error)}）`); // 網路錯誤：這些字就退回繁中
      return undefined;
    }
    if (!res.ok) {
      missing.push(`${lang} ${path}（HTTP ${res.status ?? '?'}）`);
      return undefined;
    }
    try {
      const data = await res.json();
      if (requireAll && !isObject(data)) throw new Error('expected a dictionary object');
      return data;
    } catch (error) {
      missing.push(`${lang} ${path}（${describeError('JSON', error)}）`);
      return undefined;
    }
  }
  await Promise.all(languages.map(async (lang) => {
    if (!pathsFor) {
      const dict = await get(lang, `${lang}.json`);
      if (dict) dicts[lang] = dict;
      return;
    }
    const files = typeof pathsFor === 'function'
      ? pathsFor(lang).map((path) => ({ ns: path, path }))
      : pathsFor.map((ns) => ({ ns, path: `${lang}/${ns}.json` }));
    const loaded = await Promise.all(files.map(async ({ ns, path }) => ({ ns, dict: await get(lang, path) })));
    const parts = loaded.filter((part) => part.dict);
    if (!parts.length) return;
    const { dict, conflicts } = mergeDicts(parts);
    if (conflicts.length) warn(`i18n ${lang} 鍵名重複（後面的檔蓋過前面的）：${conflicts.join('、')}`);
    dicts[lang] = dict;
  }));
  if (missing.length) {
    const details = missing.sort().join('、');
    if (requireAll) throw new Error(`i18n 有 ${missing.length} 個字典檔載不到：${details}`);
    warn(`i18n 有 ${missing.length} 個字典檔載不到（缺的字退回繁中或顯示鍵名）：${details}`);
  }
  return dicts;
}

/** @param {string} kind @param {unknown} error */
function describeError(kind, error) {
  const message = error instanceof Error ? error.message : String(error);
  return message ? `${kind}: ${message}` : kind;
}
