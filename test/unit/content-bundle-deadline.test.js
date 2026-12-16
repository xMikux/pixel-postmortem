// @ts-check
// 核心合成檔的連線或本文卡住（沒有錯誤也沒有結果）：取得回應加上解析本文有一個總期限，
// 時間到就中止合成檔、改成一個一個讀；切換語言（required）時直接丟錯。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUNDLE_WAIT_MS, contentFetcher } from '../../public/js/game/content-bundle.js';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const BUNDLE = '/content/core.zh-TW.abc.json';

/** @param {'connect' | 'body'} where 卡在哪 */
function stuck(where) {
  /** @type {(AbortSignal | null | undefined)[]} */
  const signals = [];
  const fetcher = /** @type {typeof fetch} */ (/** @type {unknown} */ (vi.fn((/** @type {string} */ url, /** @type {RequestInit} */ init) => {
    if (url !== BUNDLE) return Promise.resolve({ ok: true, status: 200, json: async () => ({ file: url }) });
    signals.push(init?.signal);
    const never = new Promise(() => {});
    if (where === 'connect') return never;
    return Promise.resolve({ ok: true, status: 200, json: () => never });
  })));
  return { fetcher, signals };
}

describe('核心合成檔卡住', () => {
  for (const where of /** @type {const} */ (['connect', 'body'])) {
    it(`${where === 'connect' ? '連線' : '本文'}卡住：期限一到就中止合成檔，改成一個一個讀`, async () => {
      const { fetcher, signals } = stuck(where);
      const warn = vi.fn();
      let get;
      void contentFetcher('/content/', fetcher, BUNDLE, warn).then((g) => { get = g; });
      await vi.advanceTimersByTimeAsync(BUNDLE_WAIT_MS - 1);
      expect(get).toBeUndefined();
      await vi.advanceTimersByTimeAsync(2);
      expect(get).toBe(fetcher);
      expect(signals[0]?.aborted).toBe(true);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('一個一個讀'));
      expect(vi.getTimerCount()).toBe(0);
    });
  }

  it('切換語言（required）：期限一到就丟錯', async () => {
    const { fetcher } = stuck('body');
    const loading = contentFetcher('/content/', fetcher, BUNDLE, () => {}, { required: true });
    const result = expect(loading).rejects.toThrow(BUNDLE);
    await vi.advanceTimersByTimeAsync(BUNDLE_WAIT_MS + 1);
    await result;
  });

  it('準時到：不留計時器', async () => {
    const fetcher = /** @type {typeof fetch} */ (/** @type {unknown} */ (async () => ({ ok: true, status: 200, json: async () => ({ 'a.json': { x: 1 } }) })));
    const get = await contentFetcher('/content/', fetcher, BUNDLE);
    expect(await (await get('/content/a.json')).json()).toEqual({ x: 1 });
    expect(vi.getTimerCount()).toBe(0);
  });
});
