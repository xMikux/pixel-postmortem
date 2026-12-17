// @ts-check
// 開發者小房間的共用查詢：房間外也會讀的旗標與存檔整理（features/collection.js 的圖鑑、薄殼、門都用）。
// 只有房間裡才用的規則在 features/devroom/rules/。這裡不碰 DOM、不讀時鐘。
import { isObject } from '../../engine/util.js';

export const SCENE = 'devroom';
/** 小房間第一版「第一次看到門打開」的旗標（重做之後不再用來開門，留著不刪）。 */
export const DOOR_SEEN = 'devroom/door-open';
/** 找到後台門的旗標（記在 game.inspected）：謝幕之後調查左邊那座石燈籠的底座才會記下。 */
export const DOOR_FOUND = 'devroom/door-found';
/** 謝幕之後第一次在祭典廣場看到燈籠提示的旗標（只提示一次）。 */
export const DOOR_HINT = 'devroom/door-hint';
export const SPOT_FLAG = 'devroom/spot';
/** 走進過小房間的旗標（記在 game.inspected；還沒進過的玩家，成就面板不提小房間）。 */
export const ENTERED = 'devroom/entered';
/** 一般玩家第一次走近謊言小生物時，小龍說明過了（只說一次）。 */
export const LIES_HINT = 'devroom/lies-hint';
/**
 * 玩家進過小房間了沒：有 ENTERED。這個旗標出現之前的存檔（房間裡調查過東西、或 ext.devroom 有資料），
 * 讀檔時由 save.js 的轉換步驟（v1 → v2）補上 ENTERED。
 * @param {Iterable<string> | null | undefined} inspected
 */
export function roomVisited(inspected) {
  return new Set(inspected ?? []).has(ENTERED);
}

/** 存檔裡的 ext.devroom 整理過：只留認得的欄位與型別。 @param {unknown} raw */
export function cleanRoomData(raw) {
  const obj = isObject(raw) ? raw : {};
  const strings = (/** @type {unknown} */ v) => (Array.isArray(v) ? [...new Set(v.filter((s) => typeof s === 'string'))] : []);
  const crate = isObject(obj.crate) ? obj.crate : {};
  return {
    eaten: strings(obj.eaten), drawn: strings(obj.drawn), spot: strings(obj.spot),
    crate: { order: strings(crate.order), seen: strings(crate.seen) },
    dressed: obj.dressed === true,
  };
}

/**
 * 存檔裡的木箱狀態整理過：順序只留卡池裡有的（不重複）、出來過的只留卡池裡有的。
 * @param {{ order?: unknown, seen?: unknown } | null | undefined} raw @param {string[]} ids 卡池
 */
export function crateState(raw, ids) {
  const pool = new Set(ids);
  const keep = (/** @type {unknown} */ v) => (Array.isArray(v) ? [...new Set(v.filter((id) => typeof id === 'string' && pool.has(id)))] : []);
  return { order: keep(raw?.order), seen: keep(raw?.seen) };
}
