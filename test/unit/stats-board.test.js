// 開發者房間的即時統計看板：回應驗證、排序、自動量測那一組、定時讀取（60 秒、關閉、隱藏、舊回應、逾時、重試、限流）、
// 關掉匿名統計時只讀一次、字典裡每個事件都有中英名稱（跟 analytics.json 的事件清單一致）。只用假的讀取函式，不連線。
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AUTO_EVENTS, createStatsFeed, FETCH_INIT, isCount, LIMITS, liveAllowed, loadStats, parseStats, readLimited, retryAfterMs,
  sampleStats, SITE_ORIGIN, STATS_URL, TIMING,
} from '../../public/js/game/stats-board.js';
import { analyticsOptedOut } from '../../public/js/game/features/analytics.js';
import { STATS_FETCH_HOOK, statsLoader } from '../../public/js/game/features/devroom/stats.js';
import { paintStatsArt, STATS_ART, STATS_ART_SIZE } from '../../public/js/game/features/devroom/stats-art.js';
import { createI18n } from '../../public/js/engine/i18n.js';
import { content, dicts, readJson } from '../helpers/content.js';

const known = Object.keys(readJson('content/shared/data/analytics.json').analytics.events);
const ok = (events, extra = {}) => ({ ok: true, pageviews: 68, visitors: 42, events, ...extra });

describe('回應驗證', () => {
  it('實測的形狀：瀏覽、訪客、事件；多出來的欄位（url、path、hostname、info）都不帶出來', () => {
    const raw = ok([{ name: 'game_started', total: 30 }, { name: 'room_solved', total: 12 }], {
      hostname: 'pixel-postmortem.pages.dev', url: 'http://pixel-postmortem.pages.dev', path: '*', info: true, version: 6,
    });
    const data = parseStats(raw, known);
    expect(data).toEqual({ pageviews: 68, visitors: 42, events: [{ name: 'game_started', total: 30 }, { name: 'room_solved', total: 12 }], auto: [] });
    expect(Object.keys(data)).toEqual(['pageviews', 'visitors', 'events', 'auto']);
  });

  it('頂層缺欄位、型別不對、ok 不是 true：整包當讀取失敗', () => {
    for (const raw of [
      null, [], 'x', 3,
      { pageviews: 1, visitors: 1, events: [] }, // 沒有 ok
      ok([], { ok: 'true' }), ok([], { ok: false }),
      { ok: true, visitors: 1, events: [] }, { ok: true, pageviews: 1, events: [] }, { ok: true, pageviews: 1, visitors: 1 },
      ok({}), ok('[]'), ok(null),
      ok([], { pageviews: -1 }), ok([], { visitors: -5 }), ok([], { pageviews: 1.5 }), ok([], { pageviews: '68' }),
      ok([], { visitors: Number.MAX_SAFE_INTEGER + 1 }), ok([], { pageviews: Infinity }), ok([], { pageviews: NaN }),
    ]) {
      expect(parseStats(raw, known), JSON.stringify(raw)).toBeNull();
    }
  });

  it('0 與空陣列是有效的回應；數字上限是 Number.MAX_SAFE_INTEGER', () => {
    expect(parseStats(ok([], { pageviews: 0, visitors: 0 }), known)).toEqual({ pageviews: 0, visitors: 0, events: [], auto: [] });
    expect(parseStats(ok([], { pageviews: Number.MAX_SAFE_INTEGER }), known)?.pageviews).toBe(Number.MAX_SAFE_INTEGER);
    expect(isCount(0)).toBe(true);
    expect(isCount(-0.5)).toBe(false);
  });

  it('事件超過 1000 筆：整包當讀取失敗；剛好 1000 筆可以', () => {
    const rows = (n) => Array.from({ length: n }, () => ({ name: 'game_started', total: 1 }));
    expect(parseStats(ok(rows(LIMITS.events)), known)).not.toBeNull();
    expect(parseStats(ok(rows(LIMITS.events + 1)), known)).toBeNull();
  });

  it('不在清單裡的事件、格式不對或超長的名稱、HTML、__proto__：都略過，不顯示也不合併成「其他」', () => {
    const raw = JSON.parse(JSON.stringify(ok([
      { name: 'someone_else_event', total: 999 },
      { name: '<img src=x onerror=alert(1)>', total: 5 },
      { name: 'Game_Started', total: 5 },
      { name: 'game started', total: 5 },
      { name: 'a'.repeat(LIMITS.name + 1), total: 5 },
      { name: '', total: 5 },
      { name: 'game_started', total: 7 },
    ])).replace('"events":[', '"events":[{"name":"__proto__","total":3},{"__proto__":{"name":"egg_found","total":9}},'));
    const data = parseStats(raw, known);
    expect(data?.events).toEqual([{ name: 'game_started', total: 7 }]);
    expect(JSON.stringify(data)).not.toMatch(/someone|img|__proto__|egg_found|aaaa/);
  });

  it('e2e 用的 fixture（實測的欄位）：22 個遊戲事件＋3 個自動量測，夾帶的陌生事件不出現', () => {
    const data = parseStats(JSON.parse(readFileSync('test/fixtures/simple-analytics.json', 'utf8')), known);
    expect(data).toMatchObject({ pageviews: 68, visitors: 42 });
    expect(data?.events).toHaveLength(22);
    expect(data?.auto).toHaveLength(3);
    expect(JSON.stringify(data)).not.toMatch(/spam|img/);
  });

  it('名稱剛好 200 字可以通過格式檢查（仍要在清單裡才顯示）', () => {
    const long = 'a'.repeat(LIMITS.name);
    expect(parseStats(ok([{ name: long, total: 1 }]), [...known, long])?.events).toEqual([{ name: long, total: 1 }]);
  });

  it('次數是負數、小數、字串、超過安全整數、缺少：那一列略過', () => {
    const data = parseStats(ok([
      { name: 'game_started', total: -1 }, { name: 'room_solved', total: 1.5 }, { name: 'egg_found', total: '3' },
      { name: 'replay_won', total: Number.MAX_SAFE_INTEGER + 2 }, { name: 'intro_skipped' }, 'x', null, [1],
      { name: 'achievement_unlocked', total: 0 },
    ]), known);
    expect(data?.events).toEqual([{ name: 'achievement_unlocked', total: 0 }]);
  });

  it('同一個事件出現兩列：只取第一列，不相加', () => {
    const data = parseStats(ok([{ name: 'egg_found', total: 4 }, { name: 'egg_found', total: 100 }]), known);
    expect(data?.events).toEqual([{ name: 'egg_found', total: 4 }]);
  });

  it('同一個事件第一列無效、第二列有效：用第二列', () => {
    const data = parseStats(ok([{ name: 'egg_found', total: -4 }, { name: 'egg_found', total: 6 }]), known);
    expect(data?.events).toEqual([{ name: 'egg_found', total: 6 }]);
  });
});

describe('排序與自動量測', () => {
  it('次數由多到少；同次數照 analytics.json 的順序', () => {
    const data = parseStats(ok([
      { name: 'room_solved', total: 3 }, { name: 'egg_found', total: 20 }, { name: 'game_started', total: 3 }, { name: 'lie_eaten', total: 50 },
    ]), known);
    expect(data?.events.map((r) => r.name)).toEqual(['lie_eaten', 'egg_found', 'game_started', 'room_solved']);
  });

  it('三個每次載入自動送的量測另成一組放在最後，也照次數排；不會出現在遊戲事件那組', () => {
    expect([...AUTO_EVENTS].sort()).toEqual(['load_perf_measured', 'play_language_detected', 'viewport_measured']);
    for (const name of AUTO_EVENTS) expect(known).toContain(name);
    const data = parseStats(ok([
      { name: 'play_language_detected', total: 169 }, { name: 'viewport_measured', total: 170 }, { name: 'load_perf_measured', total: 90 },
      { name: 'game_started', total: 40 },
    ]), known);
    expect(data?.events).toEqual([{ name: 'game_started', total: 40 }]);
    expect(data?.auto.map((r) => r.name)).toEqual(['viewport_measured', 'play_language_detected', 'load_perf_measured']);
  });

  it('示範資料：每個已知事件都有，數字都是正整數', () => {
    const data = sampleStats(known);
    expect([...data.events, ...data.auto].map((r) => r.name).sort()).toEqual([...known].sort());
    expect([...data.events, ...data.auto].every((r) => isCount(r.total) && r.total > 0)).toBe(true);
  });
});

describe('讀取一次（loadStats）', () => {
  /** @param {any} body @param {{ status?: number, headers?: Record<string, string> }} [o] */
  const response = (body, { status = 200, headers = {} } = {}) => new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json', ...headers },
  });
  const signal = () => new AbortController().signal;

  it('只用固定網址與固定選項：GET、cors、不帶憑證、不送 Referer、不跟轉址、不用快取，沒有自訂標頭', async () => {
    const fetcher = vi.fn(async () => response(ok([{ name: 'game_started', total: 1 }])));
    const sig = signal();
    const result = await loadStats(fetcher, known, sig);
    expect(result).toEqual({ ok: true, data: { pageviews: 68, visitors: 42, events: [{ name: 'game_started', total: 1 }], auto: [] } });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe(STATS_URL);
    expect(init).toEqual({ ...FETCH_INIT, signal: sig });
    expect(init).toMatchObject({ method: 'GET', mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store' });
    expect(init).not.toHaveProperty('headers');
    expect(STATS_URL).toBe('https://simpleanalytics.com/pixel-postmortem.pages.dev.json?version=6&fields=pageviews,visitors&events=*&start=today-30d&end=today');
    expect(STATS_URL).not.toMatch(/key|token|timezone/i);
  });

  it('斷線（被廣告阻擋）、HTTP 錯誤、壞掉的 JSON、ok 不是 true：都回傳失敗，不丟錯', async () => {
    expect(await loadStats(async () => { throw new TypeError('Failed to fetch'); }, known, signal())).toEqual({ ok: false, reason: 'network' });
    expect(await loadStats(async () => response('oops', { status: 500 }), known, signal())).toEqual({ ok: false, reason: 'http' });
    expect(await loadStats(async () => response('{"ok": tru'), known, signal())).toEqual({ ok: false, reason: 'shape' });
    expect(await loadStats(async () => response({ ok: false, error: '<b>x</b>' }), known, signal())).toEqual({ ok: false, reason: 'shape' });
  });

  it('429：讀得到 Retry-After 就照它（秒數或日期）；423 是另一種失敗', async () => {
    expect(await loadStats(async () => response('', { status: 429, headers: { 'Retry-After': '300' } }), known, signal()))
      .toEqual({ ok: false, reason: 'rate', retryAfterMs: 300_000 });
    expect(await loadStats(async () => response('', { status: 429 }), known, signal())).toEqual({ ok: false, reason: 'rate', retryAfterMs: null });
    expect(await loadStats(async () => response('', { status: 423 }), known, signal())).toEqual({ ok: false, reason: 'locked' });
    expect(retryAfterMs('Thu, 01 Jan 1970 00:01:00 GMT', 0)).toBe(60_000);
    expect(retryAfterMs('soon', 0)).toBeNull();
    expect(retryAfterMs(null, 0)).toBeNull();
  });

  it('中止（逾時）：回傳 timeout', async () => {
    const ctl = new AbortController();
    const fetcher = (_url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
    const pending = loadStats(fetcher, known, ctl.signal);
    ctl.abort();
    expect(await pending).toEqual({ ok: false, reason: 'timeout' });
  });

  it('JSON 本體超過 512 KiB：照實際讀到的位元組中止，當讀取失敗', async () => {
    const big = JSON.stringify(ok([{ name: 'game_started', total: 1 }], { pad: 'x'.repeat(LIMITS.bytes) }));
    expect(await loadStats(async () => response(big), known, signal())).toEqual({ ok: false, reason: 'shape' });
    const small = JSON.stringify(ok([]));
    await expect(readLimited(response(small), LIMITS.bytes)).resolves.toBe(small);
    await expect(readLimited(response('x'.repeat(11)), 10)).rejects.toThrow();
    // 沒有 body 串流的回應：改用 text() 再量
    await expect(readLimited(/** @type {any} */ ({ text: async () => 'é'.repeat(6) }), 10)).rejects.toThrow();
    await expect(readLimited(/** @type {any} */ ({ text: async () => 'é'.repeat(5) }), 10)).resolves.toBe('é'.repeat(5));
  });
});

/** 假的時鐘與計時器：tick(ms) 往前走、到時間的計時器照順序跑。 */
function fakeClock() {
  let t = 1_000_000;
  let id = 0;
  /** @type {Map<number, { at: number, fn: () => void }>} */
  const timers = new Map();
  return {
    now: () => t,
    setTimer: (fn, ms) => { timers.set(++id, { at: t + ms, fn }); return id; },
    clearTimer: (n) => { timers.delete(n); },
    get pending() { return [...timers.values()].map((x) => x.at - t).sort((a, b) => a - b); },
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
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const good = (pageviews = 68) => ({ ok: true, data: { pageviews, visitors: 42, events: [], auto: [] } });

/** 可以手動決定什麼時候回應的讀取函式。 */
function deferredLoader() {
  /** @type {{ signal: AbortSignal, resolve: (r: any) => void }[]} */
  const calls = [];
  const load = vi.fn((signal) => new Promise((resolve) => { calls.push({ signal, resolve }); }));
  return { load, calls };
}

describe('定時讀取（createStatsFeed）', () => {
  it('打開就讀一次，成功後每 60 秒再讀；畫面上的最後讀取時間跟著更新', async () => {
    const clock = fakeClock();
    const load = vi.fn(async () => good());
    const states = [];
    const feed = createStatsFeed({ load, auto: true, onChange: (s) => states.push(s), ...clock });
    feed.start();
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    expect(feed.state).toMatchObject({ status: 'ready', readAt: clock.now(), busy: false });
    await clock.tick(TIMING.intervalMs - 1);
    expect(load).toHaveBeenCalledTimes(1);
    await clock.tick(1);
    expect(load).toHaveBeenCalledTimes(2);
    await clock.tick(TIMING.intervalMs * 3);
    expect(load).toHaveBeenCalledTimes(5);
    expect(states.at(-1).readAt).toBe(clock.now());
    feed.stop();
  });

  it('同一時間只有一個請求：還在讀的時候再按讀取不會多送', async () => {
    const clock = fakeClock();
    const { load, calls } = deferredLoader();
    const feed = createStatsFeed({ load, auto: true, onChange: () => {}, ...clock });
    feed.start();
    await feed.read();
    await feed.read();
    expect(load).toHaveBeenCalledTimes(1);
    expect(feed.state.busy).toBe(true);
    calls[0].resolve(good());
    await flush();
    expect(feed.state.busy).toBe(false);
    feed.stop();
  });

  it('關掉（stop）：計時器清掉、在途請求中止、晚到的回應不理、之後不再讀', async () => {
    const clock = fakeClock();
    const { load, calls } = deferredLoader();
    const onChange = vi.fn();
    const feed = createStatsFeed({ load, auto: true, onChange, ...clock });
    feed.start();
    feed.stop();
    expect(calls[0].signal.aborted).toBe(true);
    expect(clock.pending).toEqual([]);
    const before = onChange.mock.calls.length;
    calls[0].resolve(good());
    await clock.tick(TIMING.intervalMs * 5);
    expect(load).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls.length).toBe(before);
    await feed.read();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('分頁隱藏（pause）：停計時、中止在途請求；回來（resume）照原本排定的時間繼續，不會每次切回來都讀', async () => {
    const clock = fakeClock();
    const load = vi.fn(async () => good());
    const feed = createStatsFeed({ load, auto: true, onChange: () => {}, ...clock });
    feed.start();
    await flush();
    await clock.tick(20_000);
    feed.pause();
    expect(clock.pending).toEqual([]);
    await clock.tick(TIMING.intervalMs * 5);
    expect(load).toHaveBeenCalledTimes(1);
    // 回來時已經超過排定的時間：馬上讀一次
    feed.resume();
    await clock.tick(0);
    expect(load).toHaveBeenCalledTimes(2);
    // 剛讀完 10 秒就切走又切回來：不會多讀，等到原本的 60 秒
    await clock.tick(10_000);
    feed.pause();
    feed.resume();
    await clock.tick(0);
    expect(load).toHaveBeenCalledTimes(2);
    expect(clock.pending).toEqual([TIMING.intervalMs - 10_000]);
    feed.stop();
  });

  it('隱藏時中止的請求，回應晚到也丟掉；回來後重讀，用新的回應', async () => {
    const clock = fakeClock();
    const { load, calls } = deferredLoader();
    const feed = createStatsFeed({ load, auto: true, onChange: () => {}, ...clock });
    feed.start();
    feed.pause();
    expect(calls[0].signal.aborted).toBe(true);
    calls[0].resolve(good(1));
    await flush();
    expect(feed.state.data).toBeNull();
    feed.resume();
    await clock.tick(0);
    expect(load).toHaveBeenCalledTimes(2);
    calls[1].resolve(good(2));
    await flush();
    expect(feed.state.data?.pageviews).toBe(2);
    feed.stop();
  });

  it('逾時 8 秒（含讀完 body）：中止、顯示讀不到；舊回應晚到被丟掉；按重試再讀', async () => {
    const clock = fakeClock();
    const { load, calls } = deferredLoader();
    const feed = createStatsFeed({ load, auto: true, onChange: () => {}, ...clock });
    feed.start();
    await clock.tick(TIMING.timeoutMs - 1);
    expect(calls[0].signal.aborted).toBe(false);
    await clock.tick(1);
    expect(calls[0].signal.aborted).toBe(true);
    calls[0].resolve({ ok: false, reason: 'timeout' });
    await flush();
    expect(feed.state).toMatchObject({ status: 'error', reason: 'timeout', stale: false, busy: false });
    // 重試：成功
    void feed.read();
    calls[1].resolve(good(9));
    await flush();
    expect(feed.state).toMatchObject({ status: 'ready', data: { pageviews: 9 } });
    feed.stop();
  });

  it('讀取函式自己丟錯也不會變成未處理的錯誤，當成讀不到', async () => {
    const clock = fakeClock();
    const feed = createStatsFeed({ load: async () => { throw new Error('boom'); }, auto: true, onChange: () => {}, ...clock });
    feed.start();
    await flush();
    expect(feed.state).toMatchObject({ status: 'error', reason: 'network' });
    feed.stop();
  });

  it('失敗時保留上一次的數字並標成過期；連續失敗 3 次停自動重試，等手動按重試', async () => {
    const clock = fakeClock();
    const results = [good(5), { ok: false, reason: 'network' }, { ok: false, reason: 'shape' }, { ok: false, reason: 'http' }, good(6)];
    const load = vi.fn(async () => results.shift());
    const feed = createStatsFeed({ load, auto: true, onChange: () => {}, ...clock });
    feed.start();
    await flush();
    const readAt = feed.state.readAt;
    await clock.tick(TIMING.intervalMs);
    expect(feed.state).toMatchObject({ status: 'error', stale: true, readAt, data: { pageviews: 5 }, halted: false });
    await clock.tick(TIMING.intervalMs * 2);
    expect(load).toHaveBeenCalledTimes(4);
    expect(feed.state.halted).toBe(true);
    await clock.tick(TIMING.intervalMs * 10);
    expect(load).toHaveBeenCalledTimes(4);
    await feed.read();
    expect(feed.state).toMatchObject({ status: 'ready', stale: false, halted: false, data: { pageviews: 6 } });
    expect(clock.pending).toEqual([TIMING.intervalMs]);
    feed.stop();
  });

  it('423：停自動重試', async () => {
    const clock = fakeClock();
    const load = vi.fn(async () => ({ ok: false, reason: 'locked' }));
    const feed = createStatsFeed({ load, auto: true, onChange: () => {}, ...clock });
    feed.start();
    await flush();
    expect(feed.state).toMatchObject({ status: 'error', halted: true });
    await clock.tick(TIMING.intervalMs * 10);
    expect(load).toHaveBeenCalledTimes(1);
    feed.stop();
  });

  it('429：照 Retry-After 等；讀不到時至少 2 分鐘、之後加倍；等待中按重試也不送', async () => {
    const clock = fakeClock();
    const results = [{ ok: false, reason: 'rate', retryAfterMs: 300_000 }, { ok: false, reason: 'rate', retryAfterMs: null }, good()];
    const load = vi.fn(async () => results.shift());
    const feed = createStatsFeed({ load, auto: true, onChange: () => {}, ...clock });
    feed.start();
    await flush();
    expect(feed.state.waitUntil - clock.now()).toBe(300_000);
    await feed.read();
    expect(load).toHaveBeenCalledTimes(1);
    expect(feed.state.reason).toBe('wait');
    await clock.tick(300_000 - 1);
    expect(load).toHaveBeenCalledTimes(1);
    await clock.tick(1);
    expect(load).toHaveBeenCalledTimes(2);
    expect(feed.state.waitUntil - clock.now()).toBe(TIMING.rateMinMs * 2); // 第二次限流：2 分鐘加倍
    await clock.tick(TIMING.rateMinMs * 2);
    expect(load).toHaveBeenCalledTimes(3);
    expect(feed.state.status).toBe('ready');
    feed.stop();
  });

  it('第一次限流、沒有 Retry-After：等 2 分鐘', async () => {
    const clock = fakeClock();
    const feed = createStatsFeed({ load: async () => ({ ok: false, reason: 'rate', retryAfterMs: null }), auto: true, onChange: () => {}, ...clock });
    feed.start();
    await flush();
    expect(feed.state.waitUntil - clock.now()).toBe(TIMING.rateMinMs);
    expect(clock.pending).toEqual([TIMING.rateMinMs]);
    feed.stop();
  });
});

describe('關掉匿名統計時：按了才讀一次', () => {
  it('打開時不讀；按「讀取一次」恰好讀一次，不排下一次；隱藏再回來也不讀', async () => {
    const clock = fakeClock();
    const load = vi.fn(async () => good());
    const states = [];
    const feed = createStatsFeed({ load, auto: false, onChange: (s) => states.push(s), ...clock });
    feed.start();
    await clock.tick(TIMING.intervalMs * 5);
    expect(load).not.toHaveBeenCalled();
    expect(states.at(-1)).toMatchObject({ status: 'consent', auto: false });
    await feed.read();
    expect(load).toHaveBeenCalledTimes(1);
    expect(feed.state).toMatchObject({ status: 'ready', auto: false });
    expect(clock.pending).toEqual([]);
    feed.pause();
    feed.resume();
    await clock.tick(TIMING.intervalMs * 5);
    expect(load).toHaveBeenCalledTimes(1);
    feed.stop();
  });

  it('讀取中按鈕停用（busy）；失敗也不自動重試，要再按一次', async () => {
    const clock = fakeClock();
    const { load, calls } = deferredLoader();
    const feed = createStatsFeed({ load, auto: false, onChange: () => {}, ...clock });
    feed.start();
    void feed.read();
    expect(feed.state.busy).toBe(true);
    calls[0].resolve({ ok: false, reason: 'network' });
    await flush();
    expect(feed.state).toMatchObject({ status: 'error', busy: false });
    await clock.tick(TIMING.intervalMs * 5);
    expect(load).toHaveBeenCalledTimes(1);
    void feed.read();
    expect(load).toHaveBeenCalledTimes(2);
    feed.stop();
  });

  it('讀取中切走分頁：中止，回到「還沒讀取」', async () => {
    const clock = fakeClock();
    const { load, calls } = deferredLoader();
    const feed = createStatsFeed({ load, auto: false, onChange: () => {}, ...clock });
    feed.start();
    void feed.read();
    feed.pause();
    expect(calls[0].signal.aborted).toBe(true);
    expect(feed.state).toMatchObject({ status: 'consent', busy: false });
    feed.stop();
  });

  it('設定的開關：存檔裡 analytics.enabled 是 false 就算關掉', () => {
    const ctx = (data) => /** @type {any} */ ({ featureData: (id) => (id === 'analytics' ? data : undefined) });
    expect(analyticsOptedOut(ctx({ enabled: false }))).toBe(true);
    expect(analyticsOptedOut(ctx(undefined))).toBe(false);
  });
});

describe('什麼時候連真的統計服務', () => {
  const at = (href) => new URL(href);

  it('只在正式網站的 origin，而且沒有測試參數、不是自動化的瀏覽器', () => {
    expect(SITE_ORIGIN).toBe('https://pixel-postmortem.pages.dev');
    expect(liveAllowed(at('https://pixel-postmortem.pages.dev/'), false)).toBe(true);
    expect(liveAllowed(at('https://pixel-postmortem.pages.dev/en/?seed=3'), false)).toBe(true);
    for (const href of [
      'https://pixel-postmortem.pages.dev/?mute=1', 'https://pixel-postmortem.pages.dev/?test=1', 'https://pixel-postmortem.pages.dev/?edit=1',
      'https://pixel-postmortem.pages.dev/?track=0', 'http://pixel-postmortem.pages.dev/', 'https://abc.pixel-postmortem.pages.dev/',
      'http://localhost:8787/', 'http://127.0.0.1:8787/', 'https://pixel-postmortem.pages.dev.evil.example/',
    ]) expect(liveAllowed(at(href), false), href).toBe(false);
    expect(liveAllowed(at('https://pixel-postmortem.pages.dev/'), true)).toBe(false);
  });

  describe('statsLoader', () => {
    afterEach(() => { delete globalThis[STATS_FETCH_HOOK]; });

    it('不是正式網站、也沒有注入：示範資料，不會呼叫 fetch', async () => {
      const spy = vi.spyOn(globalThis, 'fetch');
      const { source, load } = statsLoader(known);
      expect(source).toBe('sample');
      expect(await load(new AbortController().signal)).toMatchObject({ ok: true });
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    });

    it('有注入的讀取函式（e2e）：走同一個網址與解析', async () => {
      const hook = vi.fn(async () => new Response(JSON.stringify(ok([{ name: 'egg_found', total: 2 }]))));
      globalThis[STATS_FETCH_HOOK] = hook;
      const { source, load } = statsLoader(known);
      expect(source).toBe('injected');
      expect(await load(new AbortController().signal)).toMatchObject({ ok: true, data: { events: [{ name: 'egg_found', total: 2 }] } });
      expect(hook.mock.calls[0][0]).toBe(STATS_URL);
    });
  });
});

describe('事件的顯示名稱', () => {
  const zh = createI18n(dicts, 'zh-TW');
  const en = createI18n(dicts, 'en');
  const names = (lang) => dicts[lang].devroom.stats.event;

  it('開發者房間字典的事件名稱，跟 analytics.json 的事件清單完全一樣（新增事件沒補名稱會失敗）', () => {
    expect(known).toHaveLength(25);
    expect(Object.keys(names('zh-TW')).sort()).toEqual([...known].sort());
    expect(Object.keys(names('en')).sort()).toEqual([...known].sort());
    for (const name of known) {
      expect(zh.t(`devroom.stats.event.${name}`), name).not.toBe(`devroom.stats.event.${name}`);
      expect(en.t(`devroom.stats.event.${name}`), name).not.toMatch(/[一-鿿]/);
    }
  });

  it('清單裡每個事件都真的有程式送出（analytics.js 或 ctx.track 的呼叫）', () => {
    /** @param {string} dir @returns {string[]} */
    const files = (dir) => readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? files(p) : p.endsWith('.js') ? [p] : [];
    });
    // 看板自己的檔不算（裡面有自動量測的名字），只看真的送事件的呼叫
    const code = files('public/js').filter((f) => !/stats-board\.js$|devroom[\\/]stats/.test(f)).map((f) => readFileSync(f, 'utf8')).join('\n');
    for (const name of known) {
      expect(code, name).toMatch(new RegExp(`(\\btrack\\??\\.?\\(|\\bemit\\(|event === )'${name}'`));
    }
  });

  it('次數寫成「N 次」（不是「N 人」）；英文單複數', () => {
    expect(zh.t('devroom.stats.times', { n: 3 })).toBe('3 次');
    expect(zh.t('devroom.stats.times', { n: 3 })).not.toMatch(/人/);
    expect(en.t('devroom.stats.times', { n: 1 })).toBe('1 time');
    expect(en.t('devroom.stats.times', { n: 2 })).toBe('2 times');
  });

  it('標題寫「近 30 天」，不寫累計；說明不寫延遲幾分鐘、不暗示數字一定準', () => {
    expect(zh.t('devroom.stats.title')).toContain('近 30 天');
    expect(en.t('devroom.stats.title')).toContain('last 30 days');
    const all = JSON.stringify(dicts['zh-TW'].devroom.stats);
    expect(all).not.toMatch(/累計|延遲|分鐘延遲/);
    expect(zh.t('devroom.stats.auto')).toBe('開著時每分鐘重新讀取，統計以來源更新為準。');
    expect(zh.t('devroom.stats.consent')).toBe('匿名統計已關閉，這個面板不會自動讀取。按『讀取一次』會連到 Simple Analytics 讀公開統計。');
    expect(zh.t('devroom.stats.readAt', { time: '14:05' })).toBe('最後讀取 14:05。');
    expect(zh.t('devroom.stats.caveat')).toMatch(/參考/);
    expect(zh.t('devroom.stats.autoGroup')).toBe('每次載入自動送的量測');
  });
});

describe('統計螢幕這件物件', () => {
  const scene = content.scenes.devroom;
  const obj = scene.objects.find((o) => o.id === 'stats');

  it('在開發者房間，打開看板；不是展示物件、不算幕後花絮', () => {
    expect(obj).toMatchObject({ stats: true, prop: { sprite: 'dr-stats-screen' }, solid: false });
    expect(obj.exhibit ?? obj.extra ?? obj.corner ?? obj.cut).toBeUndefined();
    expect(content.devroom.achievements[0].rule.flags).not.toContain('devroom/stats');
  });

  it('圖是程式畫的：28×42，每一列一樣寬，每個字元都有顏色（或透明）', () => {
    expect(STATS_ART_SIZE).toEqual({ w: 28, h: 42 });
    expect(new Set(STATS_ART.map((row) => row.length))).toEqual(new Set([28]));
    const cells = [];
    paintStatsArt({ fillStyle: '', fillRect: (x, y) => cells.push([x, y]) });
    const solid = STATS_ART.join('').replace(/\./g, '').length;
    expect(cells).toHaveLength(solid);
  });
});
