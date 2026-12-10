// 測試用：從 public/content/ 讀內容檔與字典（跟遊戲走同一套載入與合併）。
import { readFileSync } from 'node:fs';
import { assembleContent, dictionaryPaths, withoutSchema } from '../../public/js/game/content.js';
import { loadDicts } from '../../public/js/engine/i18n.js';

const PUBLIC = new URL('../../public/', import.meta.url);

/** 把網址路徑（/content/...）換成 public/ 底下的檔案。 @param {string} url */
export async function diskFetch(url) {
  try {
    const text = readFileSync(new URL(`.${url}`, PUBLIC), 'utf8');
    return { ok: true, status: 200, json: async () => JSON.parse(text) };
  } catch {
    return { ok: false, status: 404, json: async () => null };
  }
}

/** 讀一個 JSON 檔；跟遊戲的載入器一樣拿掉第一行的 `$schema`（Task RF5）。 @param {string} path public/ 底下的路徑 */
export function readJson(path) {
  return withoutSchema(JSON.parse(readFileSync(new URL(path, PUBLIC), 'utf8')));
}

export const index = readJson('content/index.json');
const fetcher = /** @type {any} */ (diskFetch);

/** 整份內容（index ＋ 場景檔 ＋ data 檔）。 */
export const content = await assembleContent(index, '/content/', fetcher);

/** 合併好的字典：{ 'zh-TW': {...}, en: {...} } */
export const dicts = await loadDicts('/content/', fetcher, (lang) => dictionaryPaths(index, lang), () => {});
