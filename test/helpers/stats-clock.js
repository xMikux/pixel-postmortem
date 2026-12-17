// @ts-check
// 統計看板測試用：假的時鐘與計時器、手動回應的讀取函式。
import { vi } from 'vitest';
import { MAX_TIMER_MS } from '../../public/js/game/features/devroom/stats-board.js';

/** 假的時鐘與計時器：tick(ms) 往前走、到時間的計時器照順序跑。超過 setTimeout 上限的延遲直接丟錯（瀏覽器會提早觸發）。 */
export function fakeClock() {
  let t = 1_000_000;
  let id = 0;
  /** @type {Map<number, { at: number, fn: () => void }>} */
  const timers = new Map();
  return {
    now: () => t,
    setTimer: (/** @type {() => void} */ fn, /** @type {number} */ ms) => {
      if (!(ms >= 0 && ms <= MAX_TIMER_MS)) throw new Error(`計時器延遲超出範圍：${ms}`);
      timers.set(++id, { at: t + ms, fn });
      return id;
    },
    clearTimer: (/** @type {number} */ n) => { timers.delete(n); },
    get pending() { return [...timers.values()].map((x) => x.at - t).sort((a, b) => a - b); },
    /** @param {number} ms */
    async tick(ms) {
      const end = t + ms;
      for (;;) {
        const next = [...timers.entries()].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        timers.delete(next[0]);
        t = next[1].at;
        next[1].fn();
        await flush();
      }
      t = end;
      await flush();
    },
  };
}
export const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
export const good = (pageviews = 68) => ({ ok: true, data: { pageviews, visitors: 42, events: [], auto: [] } });

/** 可以手動決定什麼時候回應的讀取函式。 */
export function deferredLoader() {
  /** @type {{ signal: AbortSignal, resolve: (r: any) => void }[]} */
  const calls = [];
  const load = vi.fn((signal) => new Promise((resolve) => { calls.push({ signal, resolve }); }));
  return { load, calls };
}
