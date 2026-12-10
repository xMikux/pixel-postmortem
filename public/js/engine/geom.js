// @ts-check
// 共用的幾何小工具（原本從 zeabur-rpg 的 public/js/geom.js 複製）。需要新的就加在這裡，不要在模組裡再寫一份。
/** @typedef {[number, number]} Vec */
/** @typedef {[number, number, number, number]} Rect 左、上、寬、高 */

export const MOVE_INTERVAL_MS = 110;

/** 長方形：含左邊與上邊、不含右邊與下邊。 @param {Vec} point @param {Rect} rect @returns {boolean} */
export function inRect([x, y], [left, top, width, height]) {
  return x >= left && x < left + width && y >= top && y < top + height;
}

/** 長方形：四邊都含（跟 clampToRect 一致，夾回去的點一定算在裡面；可走範圍、掃描區貼邊用）。 @param {Vec} point @param {Rect} rect @returns {boolean} */
export function inRectInclusive([x, y], [left, top, width, height]) {
  return x >= left && x <= left + width && y >= top && y <= top + height;
}

/** @param {Vec} point @param {Rect} rect @returns {Vec} */
export function clampToRect([x, y], [left, top, width, height]) {
  return [
    Math.min(Math.max(x, left), left + width),
    Math.min(Math.max(y, top), top + height),
  ];
}

/** @param {Vec} a @param {Vec} b @returns {number} */
export function dist([ax, ay], [bx, by]) {
  return Math.hypot(bx - ax, by - ay);
}

/** 種子亂數（mulberry32），測試與截圖時可以重現。 @param {number} seed @returns {() => number} 每次回傳 [0, 1) */
export function seededRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
