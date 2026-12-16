// @ts-check
// 場景包的截止時間由載入器自己管：內容一直沒到時，等滿 limit 就回 false、中止那一次的 fetch、放掉那一次的工作，
// 重試會發新的請求，不會再等同一個舊請求；舊請求晚到的結果不算數。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSceneChunks } from '../../public/js/game/scene-chunks.js';

const feature = /** @type {import('../../types/feature').Feature} */ ({ id: 'room' });

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** 第一次載內容一直不回應（記下 signal），之後的照常。 */
function setup() {
  /** @type {(AbortSignal | undefined)[]} */
  const signals = [];
  /** @type {(() => void)[]} */
  const finishers = [];
  const loadContent = vi.fn((/** @type {string} */ _id, /** @type {AbortSignal | undefined} */ signal) => {
    signals.push(signal);
    if (signals.length === 1) return new Promise((resolve) => { finishers.push(() => resolve(undefined)); });
    return Promise.resolve();
  });
  const register = vi.fn();
  const onError = vi.fn();
  const chunks = createSceneChunks([{ id: 'room', scenes: ['room'], load: async () => ({ default: feature }) }], {
    loadContent, register, onError, limit: 1000,
  });
  return { chunks, loadContent, register, onError, signals, finishers };
}

describe('場景包的截止時間', () => {
  it('內容懸置：等滿 limit 回 false、中止 fetch；重試發新的請求並成功', async () => {
    const { chunks, loadContent, register, onError, signals } = setup();
    const first = chunks.load('room');
    let result;
    void first?.then((ok) => { result = ok; });
    await vi.advanceTimersByTimeAsync(999);
    expect(result).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2);
    expect(result).toBe(false);
    expect(signals[0]?.aborted).toBe(true);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(chunks.loading()).toBe(false);
    expect(chunks.waiting('room')).toBe(true);

    const second = chunks.load('room');
    expect(second).not.toBe(first);
    expect(loadContent).toHaveBeenCalledTimes(2);
    expect(await second).toBe(true);
    expect(register).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('舊請求晚到：不算數，不會換上模組，也不影響正在載的那一次', async () => {
    const { chunks, register, finishers } = setup();
    void chunks.load('room');
    await vi.advanceTimersByTimeAsync(1001);
    finishers[0]();
    await vi.advanceTimersByTimeAsync(1);
    expect(register).not.toHaveBeenCalled();
    expect(chunks.waiting('room')).toBe(true);
  });
});

describe('loadLazyContent 的 signal', () => {
  it('每個請求都帶著 signal；中止之後 reject，不再改讀個別檔', async () => {
    vi.useRealTimers();
    const { loadLazyContent } = await import('../../public/js/game/content-bundle.js');
    const controller = new AbortController();
    /** @type {(AbortSignal | null | undefined)[]} */
    const seen = [];
    const fetcher = /** @type {typeof fetch} */ (/** @type {unknown} */ ((/** @type {string} */ _url, /** @type {RequestInit} */ init) => {
      seen.push(init?.signal);
      return new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    }));
    const loading = loadLazyContent('devroom', '/content/', { fetcher, url: '/content/chunk.json', warn: () => {}, signal: controller.signal });
    await Promise.resolve();
    controller.abort();
    await expect(loading).rejects.toThrow();
    // 合成檔自己有期限的訊號，跟場景包的訊號合在一起：場景包中止時它也中止
    expect(seen).toHaveLength(1);
    expect(seen[0]?.aborted).toBe(true);
  });
});
