// @ts-check
// 水晶球（製作紀錄面板）：面板載不到時退回「整理中」的卡，之後一定做觸控防護；
// 退回的卡或觸控防護本身出錯時記到主控台，不留下沒人接的 rejection。
import { afterEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({
  /** @type {() => unknown} */ openMakingPanel: () => true,
  /** @type {() => void} */ openPanel: () => {},
}));

vi.mock('../../public/js/game/features/devroom/devroom-making.js', () => ({ openMakingPanel: () => fake.openMakingPanel() }));
vi.mock('../../public/js/game/features/devroom/ui.js', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  openPanel: () => fake.openPanel(),
}));
vi.mock('../../public/js/engine/dom.js', () => ({ el: () => ({}) }));

const { openOrb } = await import('../../public/js/game/features/devroom/exhibits.js');

/** 讓 openOrb 的 Promise 鏈跑完。 */
const settle = () => new Promise((resolve) => { setTimeout(resolve, 0); });

/** @param {() => void} [guard] */
function orbCtx(guard = () => {}) {
  return { t: (/** @type {string} */ k) => k, sheet: { guardOpeningTouch: vi.fn(guard) } };
}
const exhibit = { id: 'orb', name: 'orb.name', intro: 'orb.intro' };

afterEach(() => {
  vi.restoreAllMocks();
  fake.openMakingPanel = () => true;
  fake.openPanel = () => {};
});

describe('水晶球的製作紀錄面板', () => {
  it('面板打開：做觸控防護，不警告', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const ctx = orbCtx();
    openOrb(/** @type {any} */ (ctx), exhibit, true);
    await settle();
    expect(ctx.sheet.guardOpeningTouch).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  });

  it('面板打不開：退回整理中的卡，照樣做觸控防護', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fake.openMakingPanel = () => { throw new Error('making boom'); };
    const openPanel = vi.fn();
    fake.openPanel = openPanel;
    const ctx = orbCtx();
    openOrb(/** @type {any} */ (ctx), exhibit, true);
    await settle();
    expect(warn).toHaveBeenCalledWith('devroom: 製作紀錄面板載不到', expect.objectContaining({ message: 'making boom' }));
    expect(openPanel).toHaveBeenCalledTimes(1);
    expect(ctx.sheet.guardOpeningTouch).toHaveBeenCalledTimes(1);
  });

  it('退回的卡也出錯、觸控防護出錯：記到主控台，仍做觸控防護，沒有沒人接的 rejection', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      fake.openMakingPanel = () => { throw new Error('making boom'); };
      fake.openPanel = () => { throw new Error('fallback boom'); };
      const ctx = orbCtx();
      openOrb(/** @type {any} */ (ctx), exhibit, true);
      await settle();
      expect(ctx.sheet.guardOpeningTouch).toHaveBeenCalledTimes(1);
      expect(error).toHaveBeenCalledWith('devroom: 製作紀錄面板打不開', expect.objectContaining({ message: 'fallback boom' }));

      const guarded = orbCtx(() => { throw new Error('guard boom'); });
      fake.openPanel = () => {};
      fake.openMakingPanel = () => true;
      openOrb(/** @type {any} */ (guarded), exhibit, true);
      await settle();
      expect(error).toHaveBeenCalledWith('devroom: 製作紀錄面板打不開', expect.objectContaining({ message: 'guard boom' }));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});
