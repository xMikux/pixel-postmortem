// @ts-check
// 統計看板面板的時間由呼叫的人傳入（預設 Date.now）：測試直接給假的時鐘，不用改全域的時間。
// 也檢查開關很多次之後，監聽與計時器不會越積越多。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, openStats, STATS_FETCH_HOOK, stopStats } from '../../public/js/game/features/devroom/stats.js';
import { fakeDocument } from '../helpers/dom-tree.js';

/** @type {any} */
let doc;
/** 掛著的監聽（同一個函式重複拆掉在瀏覽器裡沒事，所以記函式本身）。 @type {Set<Function>} */
let windowListeners;
/** @type {Set<Function>} */
let docListeners;
beforeEach(() => {
  windowListeners = new Set();
  docListeners = new Set();
  doc = Object.assign(fakeDocument(), {
    visibilityState: 'visible',
    addEventListener: (/** @type {any} */ _type, /** @type {any} */ fn) => docListeners.add(fn),
    removeEventListener: (/** @type {any} */ _type, /** @type {any} */ fn) => docListeners.delete(fn),
  });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('location', undefined); // 不連真的統計服務：用示範資料
  vi.stubGlobal('addEventListener', (/** @type {any} */ _type, /** @type {any} */ fn) => windowListeners.add(fn));
  vi.stubGlobal('removeEventListener', (/** @type {any} */ _type, /** @type {any} */ fn) => windowListeners.delete(fn));
});
afterEach(() => {
  stopStats();
  vi.unstubAllGlobals();
});

/** 只做 openPanel 用得到的假 sheet：打開就把節點放進 body，close() 收掉並叫 onRemoved。 */
function fakeCtx() {
  /** @type {any} */
  let open = null;
  const sheet = {
    isOpen: false,
    kind: null,
    showPanel(/** @type {any} */ opts) {
      open?.onRemoved?.();
      for (const node of open?.nodes ?? []) node.remove();
      open = opts;
      doc.body.append(...opts.nodes);
      Object.assign(sheet, { isOpen: true, kind: opts.kind });
    },
    close() {
      const was = open;
      open = null;
      for (const node of was?.nodes ?? []) node.remove();
      Object.assign(sheet, { isOpen: false, kind: null });
      was?.onRemoved?.();
    },
  };
  return /** @type {any} */ ({
    t: (/** @type {any} */ key, /** @type {any} */ p) => (p ? `${key}(${Object.values(p).join(',')})` : key),
    i18n: { lang: 'zh-TW' },
    content: { analytics: { events: { game_started: {} } } },
    sheet,
    markInspected: vi.fn(),
  });
}

/** 看板物件（只用到 id）。 @type {any} */
const STATS_OBJ = { id: 'devroom/stats' };

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

describe('統計看板：注入的時鐘', () => {
  it('讀到資料後，狀態那一行寫的是注入時鐘的時間', async () => {
    const ctx = fakeCtx();
    const at = new Date(2026, 11, 8, 9, 41).getTime();
    openStats(ctx, STATS_OBJ, () => at);
    await flush();
    const status = doc.body.querySelector('.dr-stats-status');
    expect(status.textContent).toContain(`devroom.stats.readAt(${clock(at)})`);
    expect(clock(at)).toBe('09:41');
    ctx.sheet.close();
  });

  it('開開關關 20 次：window、document 的監聽數量都回到 0', async () => {
    const ctx = fakeCtx();
    for (let i = 0; i < 20; i++) {
      openStats(ctx, STATS_OBJ, () => 0);
      await flush();
      expect([windowListeners.size, docListeners.size]).toEqual([2, 1]);
      ctx.sheet.close();
    }
    expect(windowListeners.size).toBe(0);
    expect(docListeners.size).toBe(0);
  });
});

it('讀取出錯時顯示重試，點按後更新資料，關閉後取消排程', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, pageviews: 42, visitors: 20, events: [] })));
  vi.stubGlobal(STATS_FETCH_HOOK, fetch);
  const ctx = fakeCtx();
  try {
    openStats(ctx, STATS_OBJ, () => Date.now());
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx.markInspected).toHaveBeenCalledExactlyOnceWith('devroom/stats');
    const status = doc.body.querySelector('[role="status"]');
    const retry = doc.body.querySelector('.dr-stats-action');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.classList.contains('is-error')).toBe(true);
    expect(retry.hidden).toBe(false);
    expect(retry.textContent).toBe('devroom.stats.retry');
    retry.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(status.classList.contains('is-error')).toBe(false);
    expect(retry.hidden).toBe(true);
    expect(doc.body.querySelector('.dr-stats-totals').textContent).toContain('42');
    expect(fetch).toHaveBeenCalledTimes(2);
    ctx.sheet.close();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(doc.body.querySelector('[role="status"]')).toBeNull();
  } finally {
    ctx.sheet.close();
    vi.useRealTimers();
  }
});
