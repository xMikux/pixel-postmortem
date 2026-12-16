// @ts-check
// 功能模組測試共用的假 ctx 基底：存檔放在記憶體，featureData／setFeatureData 讀寫存檔的 ext。
// busy 是真的計數鎖（唯讀；要讓它變 true 就 `ctx.acquireBusy('test')`）。
// 只放大家都一樣的欄位；對話、提示、面板、refreshObjects 這類各測試要記下來的，用 Object.assign 覆寫或補上。
import { installBusyLock } from '../../public/js/game/busy.js';
import { content as realContent } from './content.js';

/** 把字典鍵原樣吐回來，有變數就接在後面（`key{"n":1}`）。 @param {string} key @param {object} [vars] */
export const keyText = (key, vars) => `${key}${vars ? JSON.stringify(vars) : ''}`;

/** 同上，鍵與變數之間隔一個空白（`key {"n":1}`）。 @param {string} key @param {object} [vars] */
export const spacedKeyText = (key, vars) => (vars ? `${key} ${JSON.stringify(vars)}` : key);

/**
 * @param {{ save?: Record<string, any>, sceneId?: string, content?: any }} [o]
 *   save 一開始的存檔；game 的 inspected、cards 從它複製一份
 */
export function baseCtx({ save = {}, sceneId = 'lobby', content = realContent } = {}) {
  let current = save;
  const ctx = {
    content,
    t: keyText,
    game: {
      sceneId,
      scene: content.scenes[sceneId],
      inspected: new Set(/** @type {string[]} */ (save.inspected ?? [])),
      cards: [.../** @type {string[]} */ (save.cards ?? [])],
    },
    /** @type {any[]} */
    visible: [],
    replaying: () => false,
    reduced: () => false,
    getSave: () => current,
    /** 遊戲時間：測試要時間往前走就自己換掉 */
    playTime: () => 0,
    /** @param {Record<string, any>} next */
    setSave: (next) => { current = next; },
    /** @param {string} id */
    featureData: (id) => current.ext?.[id],
    /** @param {string} id @param {unknown} value */
    setFeatureData: (id, value) => { current = { ...current, ext: { ...current.ext, [id]: value } }; },
  };
  return /** @type {any} */ (installBusyLock(ctx));
}
