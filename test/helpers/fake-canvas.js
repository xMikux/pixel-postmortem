// @ts-check
// 測試用的假 2D context：沒列出的方法都當成空函式，屬性照設照讀。
// 記下每個 fillText 的字、位置、當下的 globalAlpha 與順序；save／restore 只保存 globalAlpha。
// 要數畫了幾次就用 count 列出方法名稱，次數放在 g.calls。
// 要查單一繪圖呼叫的參數時，可以另外傳入 log。

/**
 * @typedef {{ text: string, x: number, y: number, alpha: number, order: number }} DrawnText
 */

/**
 * @param {{
 *   width?: number, height?: number, font?: string,
 *   measure?: (text: string, font: string) => number,
 *   count?: string[],
 *   log?: any[][],
 *   canvas?: { width: number, height: number },
 * }} [o] measure 量字寬（預設每個字 10 px）；font 是一開始的字型
 */
export function fakeCanvas({ width = 1280, height = 720, font = '10px sans-serif', measure = (text) => text.length * 10, count = [], log, canvas = { width, height } } = {}) {
  /** @type {DrawnText[]} */
  const texts = [];
  const state = { globalAlpha: 1, calls: 0 };
  /** @type {number[]} */
  const stack = [];
  const gradient = { addColorStop() {} };
  const counted = new Set(count);
  /** @type {Record<string | symbol, any>} */
  const target = {
    canvas,
    font,
    save() { stack.push(state.globalAlpha); },
    restore() { state.globalAlpha = stack.pop() ?? 1; },
    measureText: (/** @type {unknown} */ text) => ({ width: measure(String(text), target.font) }),
    fillText(/** @type {string} */ text, /** @type {number} */ x, /** @type {number} */ y) {
      texts.push({ text, x, y, alpha: state.globalAlpha, order: texts.length });
    },
    createRadialGradient: () => gradient,
    createLinearGradient: () => gradient,
  };
  const g = new Proxy(target, {
    get(obj, key) {
      if (key === 'globalAlpha') return state.globalAlpha;
      if (key === 'calls') return state.calls;
      const counts = typeof key === 'string' && counted.has(key);
      const value = obj[key] ?? (() => {});
      const records = log && key !== 'measureText';
      if ((!counts && !records) || typeof value !== 'function') return value;
      return (/** @type {any[]} */ ...args) => {
        if (counts) state.calls += 1;
        if (records) log.push([key, ...args]);
        return value(...args);
      };
    },
    set(obj, key, value) {
      if (key === 'globalAlpha') state.globalAlpha = value;
      else obj[key] = value;
      log?.push(['=', key, value]);
      return true;
    },
  });
  return { g: /** @type {any} */ (g), texts };
}

/** 假畫布與繪圖記錄。固定字寬使用字級 × 0.6。 @param {number} width */
export function canvasLog(width) {
  const log = /** @type {any[][]} */ ([]);
  const { g } = fakeCanvas({
    width, height: 360, log,
    measure: (text, font) => [...text].length * (Number.parseFloat(font) || 10) * 0.6 + 0.3,
  });
  return { g, log };
}

/** 嚴格版支援的方法：特效引擎與牆牌用到的那幾個。沒列的（strokeRect、拼錯的 fillRekt）一呼叫就拋錯。 */
const STRICT_METHODS = [
  'save', 'restore', 'setTransform', 'beginPath', 'moveTo', 'lineTo', 'clearRect', 'fillRect', 'stroke',
  'fillText', 'measureText', 'createRadialGradient', 'createLinearGradient',
];

/**
 * 跟 fakeCanvas 一樣，但只認 STRICT_METHODS（或 methods）：呼叫沒列出的方法或讀到沒定義的屬性會拋錯。
 * 要偵測「多畫了不該畫的東西」的測試用這個，不要用寬鬆版。
 * @param {Parameters<typeof fakeCanvas>[0] & { methods?: string[] }} [o] methods 換掉預設的支援清單
 */
export function strictFakeCanvas({ methods = STRICT_METHODS, ...o } = {}) {
  const { g, texts } = fakeCanvas(o);
  const allowed = new Set(methods);
  const plain = new Set(['canvas', 'font', 'fillStyle', 'strokeStyle', 'globalAlpha', 'globalCompositeOperation', 'lineWidth', 'calls',
    'textAlign', 'textBaseline', 'lineCap', 'lineJoin', 'imageSmoothingEnabled']);
  const strict = new Proxy({}, {
    get(_, key) {
      if (typeof key === 'string' && !allowed.has(key) && !plain.has(key)) throw new Error(`假畫布不支援 ${key}`);
      return g[key];
    },
    set(_, key, value) { g[key] = value; return true; },
  });
  return { g: /** @type {any} */ (strict), texts };
}
