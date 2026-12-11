// @ts-check
// 同一個語言的文字檔合併成一本字典。
// 缺字時退回繁中，繁中也沒有就顯示鍵名（方便找出漏掉的字）。
// 鍵名取自 JSON 裡的欄位路徑，例如 rooms/cache/zh-TW.json 裡的 scene.cache.name。
import { decodeText } from './text-codec.js';

export const DEFAULT_LANG = 'zh-TW';
export const LANGS = /** @type {const} */ (['zh-TW', 'en']);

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
 * 英文的單複數寫成 {name:單數|複數}：值是 1 用單數，其他用複數（只換字，數字另外寫 {name}；FX28）。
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

/**
 * @param {Record<string, any>} dicts 語言代碼 → 字典
 * @param {string} lang
 */
export function createI18n(dicts, lang) {
  let current = isLang(lang) && dicts[lang] ? lang : DEFAULT_LANG;
  return {
    get lang() { return current; },
    /** @param {string} next */
    setLang(next) {
      if (isLang(next) && dicts[next]) current = next;
      return current;
    },
    /**
     * @param {string} key
     * @param {Record<string, string | number>} [vars]
     */
    t(key, vars) {
      const text = lookup(dicts[current], key) ?? lookup(dicts[DEFAULT_LANG], key) ?? key;
      return format(text, vars);
    },
    /** @param {string} key */
    has(key) {
      return lookup(dicts[current], key) !== undefined;
    },
  };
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
  /** @param {any} into @param {any} from @param {string} path @param {string} ns */
  function merge(into, from, path, ns) {
    for (const [key, raw] of Object.entries(from ?? {})) {
      const value = typeof raw === 'string' ? decodeText(raw) : raw;
      const here = path ? `${path}.${key}` : key;
      const isObj = Boolean(value) && typeof value === 'object' && !Array.isArray(value);
      if (!Object.hasOwn(into, key)) {
        into[key] = isObj ? merge({}, value, here, ns) : value;
      } else if (isObj && into[key] && typeof into[key] === 'object') {
        merge(into[key], value, here, ns);
      } else {
        conflicts.push(`${ns}: ${here}`);
        into[key] = isObj ? merge({}, value, here, ns) : value;
      }
    }
    return into;
  }
  // `$schema` 與發行版彩蛋 `_note` 都不併進字典。
  for (const { ns, dict: part } of parts) {
    const { $schema, _note, ...keys } = part ?? {};
    merge(dict, keys, '', ns);
  }
  return { dict, conflicts };
}

/**
 * 載入所有語言的字典。
 * - 有提供 pathsFor：依序讀取該語言的相對路徑，再用 mergeDicts 合併（遊戲用這個）。
 *   某個檔載不到就略過（那些字退回繁中）；一個語言一個檔都沒載到，就當作沒有這個語言。
 * - pathsFor 是命名空間清單時，讀取 `${base}${lang}/${ns}.json`。
 * - 沒給 pathsFor：每個語言讀單一檔 `${base}${lang}.json`（舊格式，測試與工具用）。
 * 載不到的檔（語言、路徑、原因：HTTP 狀態、網路錯誤或 JSON 壞掉）全部載完後合成一則訊息交給 warn，不一個檔一則（CQ1-09）。
 * 缺了哪些字、要不要停下來，由呼叫端看合併好的字典決定。
 * @param {string} base 例如 '/content/'
 * @param {typeof fetch} [fetcher]
 * @param {((lang: typeof LANGS[number]) => string[]) | string[]} [pathsFor] 語言對應的字典路徑或命名空間清單
 * @param {(message: string) => void} [warn] 命名空間衝突、有檔載不到時呼叫
 */
export async function loadDicts(base, fetcher = fetch, pathsFor, warn = (message) => console.warn(message)) {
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
      return await res.json();
    } catch (error) {
      missing.push(`${lang} ${path}（${describeError('JSON', error)}）`);
      return undefined;
    }
  }
  await Promise.all(LANGS.map(async (lang) => {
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
  if (missing.length) warn(`i18n 有 ${missing.length} 個字典檔載不到（缺的字退回繁中或顯示鍵名）：${missing.sort().join('、')}`);
  return dicts;
}

/** @param {string} kind @param {unknown} error */
function describeError(kind, error) {
  const message = error instanceof Error ? error.message : String(error);
  return message ? `${kind}: ${message}` : kind;
}
