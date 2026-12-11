// 測試用：記下每一個畫布呼叫與屬性設定的假 2D context（字寬用固定公式：每個字 0.6 倍字級再加 0.3）。
// 同一組輸入給新舊寫法畫，比對記錄就知道下筆位置、字型、顏色有沒有變。

/** @param {number} width 畫布寬（像素） */
export function canvasLog(width) {
  /** @type {any[]} */
  const log = [];
  const state = { font: '10px sans-serif' };
  const target = {
    canvas: { width, height: 360 },
    measureText(/** @type {string} */ text) {
      const px = Number.parseFloat(state.font) || 10;
      return { width: [...text].length * px * 0.6 + 0.3 };
    },
  };
  const g = new Proxy(target, {
    get(obj, key) {
      if (key in obj) return /** @type {any} */ (obj)[key];
      if (key === 'font') return state.font;
      return (/** @type {any[]} */ ...args) => { log.push([key, ...args]); };
    },
    set(_obj, key, value) {
      if (key === 'font') state.font = value;
      log.push(['=', key, value]);
      return true;
    },
  });
  return { g: /** @type {any} */ (g), log };
}
