// @ts-check
// 過場哪一步出錯都不能讓玩家卡住：busy 一定放開、場景照樣換過去，travel 本身不丟出錯誤（呼叫端沒有 await 也沒有 .catch）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTravel } from '../../public/js/game/travel.js';
import { createRegistry } from '../../public/js/game/registry.js';
import { installBusyLock } from '../../public/js/game/busy.js';

/** @param {any[]} list 功能模組 @param {string[]} log @param {{ setScene?: (id: string) => void, persist?: () => void }} [over] */
function fakeCtx(list, log, over = {}) {
  /** @type {any} */
  const ctx = {
    game: { sceneId: 'lobby', scene: { name: 'scene.lobby.name' }, inspected: new Set(), player: { pos: [0, 0] } },
    dialog: { open: false, show: () => log.push('dialog') },
    t: (/** @type {string} */ key) => key,
    features: createRegistry(list, { onError: (id, hook) => log.push(`error ${id}.${hook}`) }),
    setScene: (/** @type {string} */ id) => {
      log.push(`setScene ${id}`);
      over.setScene?.(id);
      ctx.game.sceneId = id;
    },
    persist: () => {
      log.push('persist');
      over.persist?.();
    },
    reduced: () => true,
  };
  installBusyLock(ctx);
  ctx.features.setContext(ctx);
  Object.assign(ctx, createTravel(ctx));
  return ctx;
}

/** 假的 #fade：記下 class 的增減。 */
function stubFade() {
  const classes = new Set();
  const fade = { classList: { add: (/** @type {string} */ c) => classes.add(c), remove: (/** @type {string} */ c) => classes.delete(c) } };
  vi.stubGlobal('document', { getElementById: (/** @type {string} */ id) => (id === 'fade' ? fade : null) });
  return classes;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('travel：過場出錯不會卡住', () => {
  it('預設淡出淡入時換場景出錯：busy 放開、travel 不丟錯、畫面不留在全黑', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const classes = stubFade();
    const log = /** @type {string[]} */ ([]);
    let fail = true;
    const ctx = fakeCtx([], log, { setScene: () => { if (fail) { fail = false; throw new Error('setScene boom'); } } });
    await expect(ctx.travel('cache', [1, 2], () => log.push('then'))).resolves.toBeUndefined();
    expect(ctx.busy).toBe(false);
    expect(classes.has('is-on')).toBe(false);
    expect(error).toHaveBeenCalled();
    // swap 只試一次（不會在 finally 再換一次），之後的 then 照樣執行
    expect(log).toEqual(['setScene cache', 'then']);
    // 下一次換場景照常可以走
    log.length = 0;
    await ctx.travel('mgmt', [1, 2]);
    expect(log).toEqual(['setScene mgmt', 'persist']);
  });

  it('過場前的準備（prepareArrival）丟錯：照樣換過去，busy 放開', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    stubFade();
    const log = /** @type {string[]} */ ([]);
    const ctx = fakeCtx([], log);
    // prepareArrival 讀 ctx.content.scenes；讓它在讀的時候丟錯
    Object.defineProperty(ctx, 'content', { get() { throw new Error('content boom'); } });
    await expect(ctx.travel('cache', [1, 2])).resolves.toBeUndefined();
    expect(ctx.busy).toBe(false);
    expect(ctx.game.sceneId).toBe('cache');
    expect(log).toEqual(['setScene cache', 'persist']);
    expect(error).toHaveBeenCalled();
  });

  it('淡出淡入本身丟錯（找不到 #fade）：照樣換過去，busy 放開', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('document', { getElementById: () => null });
    const log = /** @type {string[]} */ ([]);
    const ctx = fakeCtx([], log);
    await expect(ctx.travel('cache', [1, 2])).resolves.toBeUndefined();
    expect(ctx.busy).toBe(false);
    expect(ctx.game.sceneId).toBe('cache');
    expect(log).toEqual(['setScene cache', 'persist']);
  });

  it('過場模組沒呼叫 swap、核心補換時存檔丟錯：busy 放開，travel 不丟錯', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const log = /** @type {string[]} */ ([]);
    const ctx = fakeCtx([{ id: 'walk', transition: async () => { log.push('transition'); } }], log,
      { persist: () => { throw new Error('persist boom'); } });
    await expect(ctx.travel('cache', [1, 2])).resolves.toBeUndefined();
    expect(ctx.busy).toBe(false);
    expect(log).toEqual(['transition', 'setScene cache', 'persist']);
    expect(error).toHaveBeenCalled();
  });

  it('過場模組自己丟錯（registry 接走）：核心照樣換過去，busy 放開', async () => {
    const log = /** @type {string[]} */ ([]);
    const ctx = fakeCtx([{ id: 'walk', transition: async () => { throw new Error('walk boom'); } }], log);
    await ctx.travel('cache', [1, 2]);
    expect(ctx.busy).toBe(false);
    expect(log).toEqual(['error walk.transition', 'setScene cache', 'persist']);
  });

  it('過場完的 then 丟錯：travel 不丟錯，busy 已經放開', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const log = /** @type {string[]} */ ([]);
    const ctx = fakeCtx([{ id: 'walk', transition: async (/** @type {any} */ _c, /** @type {any} */ info) => { info.swap(); } }], log);
    await expect(ctx.travel('cache', [1, 2], () => { throw new Error('then boom'); })).resolves.toBeUndefined();
    expect(ctx.busy).toBe(false);
    expect(error).toHaveBeenCalled();
  });
});
