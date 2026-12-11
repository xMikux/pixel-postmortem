// @ts-check
// 測試用的假 localStorage（CQ1-12：原本好幾個測試各寫一份）。資料放在 Map，測試可以直接看 `data`。

/**
 * @param {Record<string, string>} [initial] 一開始就有的鍵值
 * @returns {{ getItem: (key: string) => string | null, setItem: (key: string, value: string) => void,
 *   removeItem: (key: string) => void, data: Map<string, string> }}
 */
export function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: (key) => { data.delete(key); },
    data,
  };
}
