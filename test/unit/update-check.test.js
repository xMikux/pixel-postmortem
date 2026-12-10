// @ts-check
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createUpdateCheck, watchForUpdates } from '../../public/js/ui/update-check.js';

/** @param {string} digit @param {boolean} [notice] */
function version(digit, notice = true) {
  return { commit: digit.repeat(40), short: digit.repeat(7), date: '2026-12-10', notice, zh: '修正地圖', en: 'Fix map layout' };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('版本比較', () => {
  it('只提示不同且未處理過的版本，也記得靜默版本', async () => {
    const current = version('a');
    const quiet = version('b', false);
    const first = version('c');
    const second = version('d');
    const fetcher = vi.fn();
    const show = vi.fn();
    const check = createUpdateCheck(current.commit, show, fetcher);
    for (const next of [current, quiet, { ...quiet, notice: true }, first, first, second, first]) {
      fetcher.mockResolvedValueOnce(Response.json(next));
      await check();
    }
    expect(show.mock.calls).toEqual([[first], [second]]);
    expect(fetcher).toHaveBeenCalledWith('/version.json', { cache: 'no-store' });
  });

  it('網路失敗、HTTP 錯誤、無效 JSON 或錯誤資料皆略過，之後可以繼續檢查', async () => {
    const next = version('b');
    const show = vi.fn();
    const fetcher = vi.fn().mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response('invalid JSON'))
      .mockResolvedValueOnce(Response.json({ ...next, notice: 'true' }))
      .mockResolvedValueOnce(Response.json(next));
    const check = createUpdateCheck(version('a').commit, show, fetcher);
    for (let i = 0; i < 4; i++) await expect(check()).resolves.toBeUndefined();
    expect(show).not.toHaveBeenCalled();
    await check();
    expect(show).toHaveBeenCalledExactlyOnceWith(next);
  });

  it('同時觸發兩次時，只送出一個請求', async () => {
    const fetcher = vi.fn(async () => Response.json(version('b')));
    const show = vi.fn();
    const check = createUpdateCheck(version('a').commit, show, fetcher);
    await Promise.all([check(), check()]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenCalledTimes(1);
  });
});

/** @param {{ hostname?: string, search?: string, webdriver?: boolean, dev?: boolean }} [params] */
function browser({ hostname = 'game.example', search = '', webdriver = false, dev = false } = {}) {
  vi.useFakeTimers();
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const fetcher = vi.fn(async () => Response.json(version('b')));
  vi.stubGlobal('document', doc);
  vi.stubGlobal('location', { hostname, search });
  vi.stubGlobal('navigator', { webdriver });
  vi.stubGlobal('fetch', fetcher);
  const show = vi.fn();
  const build = version('a');
  watchForUpdates({ ...build, short: dev ? 'dev' : build.short }, show);
  return { doc, fetcher, show };
}

describe('背景檢查', () => {
  it.each([
    { search: '?mute=1' }, { search: '?test=1' }, { search: '?edit=1' }, { webdriver: true },
    { hostname: 'localhost' }, { hostname: '127.0.0.1' }, { dev: true },
  ])('%j 不安排檢查', async (params) => {
    const { doc, fetcher, show } = browser(params);
    doc.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(fetcher).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
  });

  it('開頁與隱藏時略過，回到可見或計時間隔十分鐘才檢查', async () => {
    const { doc, fetcher, show } = browser();
    expect(fetcher).not.toHaveBeenCalled();
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(fetcher).not.toHaveBeenCalled();
    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000 - 1);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(show).toHaveBeenCalledExactlyOnceWith(version('b'));
  });
});
