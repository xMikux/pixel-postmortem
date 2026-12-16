// @ts-check
// 進場景前才載的程式與內容（game/scene-chunks.js）：兩半同時載、都到了才換上去；載不到回 false，下一次只重載沒到的那一半。
import { describe, expect, it, vi } from 'vitest';
import { createSceneChunks } from '../../public/js/game/scene-chunks.js';

/** 可以從外面決定什麼時候成功或失敗的 Promise。 @template T */
function deferred() {
  /** @type {(value: T) => void} */
  let resolve = () => {};
  /** @type {(error: unknown) => void} */
  let reject = () => {};
  const promise = new Promise((/** @type {(value: T) => void} */ res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const feature = /** @type {import('../../types/feature').Feature} */ ({ id: 'room' });

/** @param {{ content?: () => Promise<unknown>, code?: () => Promise<{ default: typeof feature }> }} [o] */
function setup({ content = async () => {}, code = async () => ({ default: feature }) } = {}) {
  /** @type {string[]} */
  const log = [];
  const loadContent = vi.fn(async (/** @type {string} */ id) => { await content(); log.push(`content ${id}`); });
  const load = vi.fn(async () => { const mod = await code(); log.push('code'); return mod; });
  const register = vi.fn((/** @type {typeof feature} */ f) => { log.push(`register ${f.id}`); });
  const onError = vi.fn();
  const chunks = createSceneChunks([{ id: 'room', scenes: ['room', 'attic'], load }], { loadContent, register, onError });
  return { chunks, log, loadContent, load, register, onError };
}

describe('createSceneChunks', () => {
  it('不是晚載的場景：不用等，什麼都不載', () => {
    const { chunks, load, loadContent } = setup();
    expect(chunks.load('lobby')).toBeNull();
    expect(chunks.waiting('lobby')).toBe(false);
    expect(load).not.toHaveBeenCalled();
    expect(loadContent).not.toHaveBeenCalled();
    expect(chunks.anyWaiting()).toBe(true);
    expect(chunks.loading()).toBe(false);
  });

  it('兩半同時開始載，都到了才把模組換上去；之後不用再等', async () => {
    const content = deferred();
    const code = deferred();
    const { chunks, log, load, loadContent, register } = setup({ content: () => content.promise, code: () => /** @type {any} */ (code.promise) });
    const loading = chunks.load('room');
    expect(loading).toBeInstanceOf(Promise);
    await Promise.resolve();
    // 同時開始：內容還沒到，程式的 import 已經發出去
    expect(loadContent).toHaveBeenCalledWith('room', expect.any(AbortSignal));
    expect(load).toHaveBeenCalledTimes(1);
    expect(chunks.loading()).toBe(true);
    expect(chunks.waiting('room')).toBe(true);
    code.resolve({ default: feature });
    await Promise.resolve();
    await Promise.resolve();
    expect(register).not.toHaveBeenCalled(); // 內容還沒併好，模組先不上場
    content.resolve(undefined);
    expect(await loading).toBe(true);
    expect(log).toEqual(['code', 'content room', 'register room']);
    expect(register).toHaveBeenCalledWith(feature);
    expect(chunks.load('room')).toBeNull();
    expect(chunks.load('attic')).toBeNull(); // 同一包管的另一個場景也好了
    expect(chunks.waiting('room')).toBe(false);
    expect(chunks.anyWaiting()).toBe(false);
    expect(chunks.loading()).toBe(false);
  });

  it('同時要幾次（閒置預載、走進門、另一個場景）都是同一次載入', async () => {
    const { chunks, load, loadContent, register } = setup();
    const [a, b, c] = [chunks.load('room'), chunks.load('room'), chunks.load('attic')];
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(await a).toBe(true);
    expect(load).toHaveBeenCalledTimes(1);
    expect(loadContent).toHaveBeenCalledTimes(1);
    expect(register).toHaveBeenCalledTimes(1);
  });

  it('程式載不到：結果是 false、原因交給 onError 一次、模組不換；下一次重載程式，已經到的內容不重載', async () => {
    const failure = new Error('Failed to fetch dynamically imported module');
    let broken = true;
    const { chunks, load, loadContent, register, onError } = setup({ code: async () => { if (broken) throw failure; return { default: feature }; } });
    expect(await chunks.load('room')).toBe(false);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith('room', failure);
    expect(register).not.toHaveBeenCalled();
    expect(chunks.waiting('room')).toBe(true);
    expect(chunks.loading()).toBe(false);
    // 還是壞的：再試一次，再失敗一次
    expect(await chunks.load('room')).toBe(false);
    expect(load).toHaveBeenCalledTimes(2);
    expect(loadContent).toHaveBeenCalledTimes(1);
    broken = false;
    expect(await chunks.load('room')).toBe(true);
    expect(load).toHaveBeenCalledTimes(3);
    expect(loadContent).toHaveBeenCalledTimes(1);
    expect(register).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(2);
  });

  it('內容載不到：結果是 false；下一次重載內容，已經到的程式不重載', async () => {
    let broken = true;
    const { chunks, load, loadContent, register } = setup({ content: async () => { if (broken) throw new Error('content rooms/devroom/devroom.json: HTTP 503'); } });
    expect(await chunks.load('room')).toBe(false);
    expect(register).not.toHaveBeenCalled();
    broken = false;
    expect(await chunks.load('room')).toBe(true);
    expect(load).toHaveBeenCalledTimes(1);
    expect(loadContent).toHaveBeenCalledTimes(2);
    expect(register).toHaveBeenCalledTimes(1);
  });

  it('load() 同步丟錯、換上去時丟錯：一樣是 false，不會變成沒人接的 rejection', async () => {
    const onError = vi.fn();
    const thrown = createSceneChunks([{ id: 'room', scenes: ['room'], load: () => { throw new Error('boom'); } }], { loadContent: async () => {}, register: () => {}, onError });
    expect(await thrown.load('room')).toBe(false);
    expect(onError).toHaveBeenCalledTimes(1);
    const refused = createSceneChunks([{ id: 'room', scenes: ['room'], load: async () => ({ default: feature }) }],
      { loadContent: async () => {}, register: () => { throw new Error('features: 清單裡沒有 room，換不上去'); }, onError });
    expect(await refused.load('room')).toBe(false);
    expect(refused.waiting('room')).toBe(true);
    expect(onError).toHaveBeenCalledTimes(2);
  });

  it('沒給 onError：原因印到主控台', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const failure = new Error('offline');
      const chunks = createSceneChunks([{ id: 'room', scenes: ['room'], load: async () => { throw failure; } }], { loadContent: async () => {}, register: () => {} });
      expect(await chunks.load('room')).toBe(false);
      expect(error).toHaveBeenCalledTimes(1);
      expect(error).toHaveBeenCalledWith('chunk room: 載不到', failure);
    } finally {
      error.mockRestore();
    }
  });

  it('幾包各管各的', async () => {
    const register = vi.fn();
    const chunks = createSceneChunks([
      { id: 'room', scenes: ['room'], load: async () => ({ default: feature }) },
      { id: 'attic', scenes: ['attic'], load: async () => ({ default: /** @type {any} */ ({ id: 'attic' }) }) },
    ], { loadContent: async () => {}, register });
    expect(await chunks.load('room')).toBe(true);
    expect(chunks.anyWaiting()).toBe(true);
    expect(chunks.waiting('attic')).toBe(true);
    expect(await chunks.load('attic')).toBe(true);
    expect(chunks.anyWaiting()).toBe(false);
    expect(register.mock.calls.map(([f]) => f.id)).toEqual(['room', 'attic']);
  });
});
