// @ts-check
// 測試用：剛開機時（進場景前才載的那幾包還沒到）遊戲手上的內容與字典。
// 跟 main.js 走同一條路：讀檔時經過 game/content-bundle.js 的 coreFetcher，晚載的檔只留核心要的欄位。
// 每次呼叫都是新的一份（測試會把晚載的那一包併進去）。
import { loadDicts } from '../../public/js/engine/i18n.js';
import { assembleContent, dictionaryPaths } from '../../public/js/game/content.js';
import { coreFetcher, loadLazyContent, mergeLazyContent } from '../../public/js/game/content-bundle.js';
import { diskFetch, index } from './content.js';

const BASE = '/content/';
const disk = /** @type {typeof fetch} */ (/** @type {unknown} */ (diskFetch));
const fetcher = coreFetcher(BASE, disk);

/** 開機時的內容。 @returns {Promise<import('../../types/ctx').Content>} */
export const bootContent = () => assembleContent(index, BASE, fetcher);

/** 開機時的字典：{ 'zh-TW': {...}, en: {...} } @returns {Promise<Record<string, Record<string, any>>>} */
export const bootDicts = () => loadDicts(BASE, fetcher, (lang) => dictionaryPaths(index, lang), () => {});

/**
 * 把一包晚載的內容從 public/content/ 讀進來、併進 content 與字典（跟 main.js 交給 createGame 的 loadContent 一樣）。
 * @param {string} name 包名 @param {Record<string, any>} content @param {Record<string, any>} dicts
 * @param {(message: string) => void} [warn]
 */
export async function mergeChunk(name, content, dicts, warn) {
  mergeLazyContent(await loadLazyContent(name, BASE, { fetcher: disk, url: null }), content, dicts, warn);
}
