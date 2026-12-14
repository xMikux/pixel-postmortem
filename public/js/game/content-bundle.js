// @ts-check
/* global __CONTENT__:readonly */
// 發行版把 content/ 底下所有 JSON（index、場景、資料、字典、出處）合成一個帶內容雜湊的檔，開機只下載這一個；
// 建置時把它的網址放進 __CONTENT__。開發版沒有合成檔，照舊一個一個讀。

/** @type {string | null} */
const bundleUrl = typeof __CONTENT__ === 'undefined' ? null : __CONTENT__;

/**
 * 讀內容檔用的 fetcher：base 底下、合成檔裡有的檔（值是物件或陣列）直接從合成檔拿；其他網址、值無效、或合成檔載不到時照常 fetch。
 * 拿到的是同一個物件（每個檔開機只讀一次），不再複製。
 * 合成檔載不到、JSON 壞掉或最外層不是物件（例如陣列）：交給 warn 一則原因，退回一個一個讀。
 * @param {string} base content 資料夾的網址，例如 '/content/'
 * @param {typeof fetch} [fetcher]
 * @param {string | null} [url] 合成檔的網址；沒有就直接回傳 fetcher
 * @param {(message: string) => void} [warn]
 * @returns {Promise<typeof fetch>}
 */
export async function contentFetcher(base, fetcher = fetch, url = bundleUrl, warn = (message) => console.warn(message)) {
  if (!url) return fetcher;
  /** @type {unknown} */
  let files;
  let reason = '';
  try {
    const res = await fetcher(url);
    if (res.ok) files = await res.json();
    else reason = `HTTP ${res.status ?? '?'}`;
  } catch (error) {
    reason = error instanceof Error ? error.message : String(error);
  }
  if (!reason && (!files || typeof files !== 'object' || Array.isArray(files))) reason = `不是物件：${Array.isArray(files) ? 'array' : String(files)}`;
  if (reason) {
    warn(`content: 內容合成檔載不到，改成一個一個讀（${url}：${reason}）`);
    return fetcher;
  }
  const bundled = /** @type {Record<string, unknown>} */ (files);
  /** @type {typeof fetch} */
  const get = async (input, init) => {
    const href = String(input);
    const path = href.startsWith(base) ? href.slice(base.length) : '';
    const data = path && Object.hasOwn(bundled, path) ? bundled[path] : undefined;
    // 值不是物件或陣列（例如 null）就當作合成檔沒有這個檔，改讀個別檔。
    if (!data || typeof data !== 'object') return fetcher(input, init);
    return /** @type {Response} */ (/** @type {unknown} */ ({ ok: true, status: 200, json: async () => data }));
  };
  return get;
}
