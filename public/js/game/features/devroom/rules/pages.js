// @ts-check
// 開發者小房間的房內規則：翻頁、日期（純函式，時間與亂數從外面傳進來，不碰 DOM、不讀時鐘）。
import { clamp } from '../../../../engine/util.js';

/** 夾在 0..n-1。 @param {number} index @param {number} n */
export function clampIndex(index, n) {
  if (n <= 0) return 0;
  return clamp(Math.round(index), 0, n - 1);
}

/** 左右切換：到頭就停住（不繞回）。 @param {number} index @param {number} delta @param {number} n */
export function stepIndex(index, delta, n) {
  return clampIndex(index + delta, n);
}

/** 按住空白鍵時要看的那一版：前一張；已經是第一張就沒有（null）。 @param {number} index */
export function holdTarget(index) {
  return index > 0 ? index - 1 : null;
}

/** 滑動手勢：橫向超過門檻、而且比縱向大才算。回傳 -1（往前）、1（往後）、0。 @param {number} dx @param {number} dy @param {number} [min] */
export function swipeDir(dx, dy, min = 40) {
  if (Math.abs(dx) < min || Math.abs(dx) < Math.abs(dy)) return 0;
  return dx < 0 ? 1 : -1;
}

/** YYYY-MM-DD → { m, d }（數字，不補 0）。 @param {string} date */
export function splitDate(date) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(date ?? ''));
  return match ? { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) } : null;
}
