// @ts-check
// 每一關成就的存檔 ext.feats：整理資料與查詢，不碰畫面。接線在 features/feats.js。
import { isObject } from '../engine/util.js';

/** 存檔 ext 裡的欄位名稱，也是功能模組的 id。 */
export const FEATS_ID = 'feats';

/** @param {any} v @returns {string[]} */
const strings = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string'))] : []);
/** @param {any} v @param {(n: number) => boolean} ok @returns {Record<string, number>} */
function numbers(v, ok) {
  /** @type {Record<string, number>} */
  const out = {};
  if (!isObject(v)) return out;
  for (const [k, n] of Object.entries(v)) if (typeof n === 'number' && Number.isFinite(n) && ok(n)) out[k] = n;
  return out;
}

/**
 * 存檔裡 ext.feats 整理乾淨（型別不對的欄位用預設值，不丟掉整份）。
 * @param {unknown} raw
 * @returns {{ best: Record<string, number>, lost: Record<string, number>, svc: string[], tips: string[], flags: string[] }}
 */
export function loadFeats(raw) {
  const r = isObject(raw) ? raw : {};
  return {
    best: numbers(r.best, (n) => n > 0),
    lost: numbers(r.lost, (n) => n >= 0),
    svc: strings(r.svc),
    tips: strings(r.tips),
    flags: strings(r.flags),
  };
}

/** 這間房間的重播失敗過幾次；沒記過是 0。 @param {unknown} raw ext.feats @param {string} room */
export function lostCount(raw, room) {
  return loadFeats(raw).lost[room] ?? 0;
}
