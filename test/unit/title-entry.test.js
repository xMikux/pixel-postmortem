// @ts-check
// CQ1-03：標題畫面的開始／繼續只啟動一次（圖檔還沒載完時連按、或先按開始再按繼續）。
import { describe, expect, it, vi } from 'vitest';
import { entryGuard } from '../../public/js/ui/title.js';

/** 一個要等外面放行才結束的進場（像在等 manifest）。 */
function slowEnter() {
  /** @type {(value?: unknown) => void} */
  let release = () => {};
  /** @type {(error: Error) => void} */
  let fail = () => {};
  const calls = /** @type {boolean[]} */ ([]);
  const enter = vi.fn((/** @type {boolean} */ fresh) => {
    calls.push(fresh);
    return new Promise((resolve, reject) => { release = resolve; fail = reject; });
  });
  return { enter, calls, release: () => release(), fail: (/** @type {Error} */ e) => fail(e) };
}

describe('entryGuard', () => {
  it('進場還沒結束時再按（繼續×2、開始→繼續）都不理，按鈕在第一個 await 之前就停用', async () => {
    const slow = slowEnter();
    const busy = /** @type {boolean[]} */ ([]);
    const enter = entryGuard(slow.enter, (b) => busy.push(b));
    const first = enter(true);
    // 同步：還沒 await 任何東西就鎖住並停用
    expect(busy).toEqual([true]);
    expect(slow.calls).toEqual([true]);
    expect(await enter(false)).toBeUndefined();
    expect(await enter(true)).toBeUndefined();
    expect(slow.enter).toHaveBeenCalledTimes(1);
    slow.release();
    await first;
    // 成功後按鈕維持停用（標題已經藏起來），回標題時才由畫面還原
    expect(busy).toEqual([true]);
  });

  it('上一次進場結束後（回標題再按）可以再進一次', async () => {
    const slow = slowEnter();
    const enter = entryGuard(slow.enter, () => {});
    const first = enter(false);
    slow.release();
    await first;
    const second = enter(false);
    expect(slow.enter).toHaveBeenCalledTimes(2);
    slow.release();
    await second;
  });

  it('進場出錯：放開鎖、按鈕還原，錯誤照樣丟出去', async () => {
    const slow = slowEnter();
    const busy = /** @type {boolean[]} */ ([]);
    const enter = entryGuard(slow.enter, (b) => busy.push(b));
    const first = enter(true);
    slow.fail(new Error('boom'));
    await expect(first).rejects.toThrow('boom');
    expect(busy).toEqual([true, false]);
    const again = enter(true);
    expect(slow.enter).toHaveBeenCalledTimes(2);
    slow.release();
    await again;
  });

  it('同步丟錯的進場也一樣放開', async () => {
    const busy = /** @type {boolean[]} */ ([]);
    const enter = entryGuard(() => { throw new Error('sync'); }, (b) => busy.push(b));
    await expect(enter(true)).rejects.toThrow('sync');
    expect(busy).toEqual([true, false]);
  });
});
