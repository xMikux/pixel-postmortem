// 統計看板的限流冷卻邊界：超過計時器上限的 Retry-After 分段排、429 先記冷卻再看面板與分頁、
// 在背景打開又碰到冷卻、等待時間跨日的寫法。只用假的讀取函式與本機 Response，不連線。
import { describe, expect, it, vi } from 'vitest';
import { createCooldown, createStatsFeed, loadStats, MAX_TIMER_MS, TIMING } from '../../public/js/game/features/devroom/stats-board.js';
import { untilText } from '../../public/js/game/features/devroom/stats.js';
import { readJson } from '../helpers/content.js';
import { deferredLoader, fakeClock, flush, good } from '../helpers/stats-clock.js';

const known = Object.keys(readJson('content/shared/data/analytics.json').analytics.events);
const ok = (events) => ({ ok: true, pageviews: 68, visitors: 42, events });
const DAY = 86_400_000;
/** 回 429 的 Response（帶 Retry-After 秒數）。 @param {number} seconds */
const limited = (seconds) => new Response('slow down', { status: 429, headers: { 'Retry-After': String(seconds) } });
const goodBody = () => new Response(JSON.stringify(ok([{ name: 'game_started', total: 3 }])));

describe('很長的 Retry-After（超過計時器上限）', () => {
  it('30 天：保留真正的截止時間，分段排；中途醒來 0 次請求，到期才讀', async () => {
    const clock = fakeClock();
    const replies = [limited(30 * 86_400), goodBody()];
    const fetcher = vi.fn(async () => replies.shift());
    const feed = createStatsFeed({ load: (sig) => loadStats(fetcher, known, sig, clock.now), onChange: () => {}, ...clock });
    const start = clock.now();
    feed.start();
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(feed.state.waitUntil).toBe(start + 30 * DAY);
    expect(clock.pending).toEqual([MAX_TIMER_MS]);
    // 第一段到了：還沒到期，再排下一段，不送
    await clock.tick(MAX_TIMER_MS);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(clock.pending).toEqual([30 * DAY - MAX_TIMER_MS]);
    expect(feed.state.waitUntil).toBe(start + 30 * DAY);
    await clock.tick(30 * DAY - MAX_TIMER_MS - 1);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await clock.tick(1);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(feed.state).toMatchObject({ status: 'ready', reason: null });
    feed.stop();
  });

  it('關掉時取消這一段的計時器，之後整段等待也不送', async () => {
    const clock = fakeClock();
    const fetcher = vi.fn(async () => limited(30 * 86_400));
    const feed = createStatsFeed({ load: (sig) => loadStats(fetcher, known, sig, clock.now), onChange: () => {}, ...clock });
    feed.start();
    await flush();
    await clock.tick(MAX_TIMER_MS); // 第二段已經排好
    expect(clock.pending).toHaveLength(1);
    feed.stop();
    expect(clock.pending).toEqual([]);
    await clock.tick(40 * DAY);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('冷卻還有 30 天時重開看板、切到背景再回來：寫明要等到什麼時候，一樣分段排，到期才讀', async () => {
    const clock = fakeClock();
    const cooldown = createCooldown();
    cooldown.until = clock.now() + 30 * DAY;
    const load = vi.fn(async () => good());
    const feed = createStatsFeed({ load, cooldown, onChange: () => {}, ...clock });
    feed.start();
    await flush();
    expect(feed.state).toMatchObject({ status: 'error', reason: 'wait', waitUntil: cooldown.until });
    expect(clock.pending).toEqual([MAX_TIMER_MS]);
    await clock.tick(MAX_TIMER_MS + 1000);
    feed.pause();
    expect(clock.pending).toEqual([]);
    feed.resume();
    expect(clock.pending).toEqual([30 * DAY - MAX_TIMER_MS - 1000]);
    await clock.tick(30 * DAY - MAX_TIMER_MS - 1001);
    expect(load).not.toHaveBeenCalled();
    await clock.tick(1);
    expect(load).toHaveBeenCalledTimes(1);
    feed.stop();
  });
});

describe('收到 429 先記冷卻，再看面板與分頁', () => {
  it('結果套用前分頁已經切到背景：冷卻照記；重開的看板不立刻送第二次；回到前景先寫等待，到期才讀', async () => {
    const clock = fakeClock();
    const cooldown = createCooldown();
    let hidden = false;
    /** @type {(r: Response) => void} */
    let reply = () => {};
    const replies = [];
    const fetcher = vi.fn(() => (replies.length ? Promise.resolve(replies.shift()) : new Promise((go) => { reply = go; })));
    const load = (sig) => loadStats(fetcher, known, sig, clock.now);
    const states = [];
    const first = createStatsFeed({ load, cooldown, onChange: (st) => states.push(st), isHidden: () => hidden, ...clock });
    first.start();
    await flush();
    hidden = true; // visibilitychange 還沒處理，結果就回來了
    reply(limited(600));
    await flush();
    expect(cooldown.until).toBe(clock.now() + 600_000);
    expect(cooldown.strikes).toBe(1);
    expect(first.state).toMatchObject({ busy: false, data: null });
    expect(states.some((st) => st.reason === 'rate')).toBe(false); // 背景時不套用這次的結果
    expect(clock.pending).toEqual([]);

    // 同一頁重開一個看板（前景）：不送，寫要等到什麼時候
    const second = createStatsFeed({ load, cooldown, onChange: () => {}, ...clock });
    second.start();
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(second.state).toMatchObject({ status: 'error', reason: 'wait', waitUntil: cooldown.until });
    second.stop();

    // 第一個回到前景：先顯示等待，不是讀取中；到期才讀
    hidden = false;
    replies.push(goodBody());
    first.resume();
    expect(first.state).toMatchObject({ status: 'error', reason: 'wait', waitUntil: cooldown.until });
    expect(states.at(-1)).toMatchObject({ reason: 'wait' });
    await clock.tick(600_000 - 1);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await clock.tick(1);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(first.state).toMatchObject({ status: 'ready', reason: null });
    first.stop();
  });

  it('已經暫停（請求作廢）、讀取函式還是回了 429：冷卻照記', async () => {
    const clock = fakeClock();
    const cooldown = createCooldown();
    const { load, calls } = deferredLoader();
    const feed = createStatsFeed({ load, cooldown, onChange: () => {}, ...clock });
    feed.start();
    feed.pause();
    calls[0].resolve({ ok: false, reason: 'rate', retryAfterMs: 300_000 });
    await flush();
    expect(cooldown.until).toBe(clock.now() + 300_000);
    feed.resume();
    expect(feed.state).toMatchObject({ reason: 'wait', waitUntil: cooldown.until });
    expect(load).toHaveBeenCalledTimes(1);
    feed.stop();
  });

  it('舊面板（已經被換掉或關掉）收到 429：冷卻照記，舊面板不更新、不排下一次', async () => {
    for (const how of ['replaced', 'stopped']) {
      const clock = fakeClock();
      const cooldown = createCooldown();
      const { load, calls } = deferredLoader();
      let active = true;
      const onChange = vi.fn();
      const feed = createStatsFeed({ load, cooldown, onChange, isActive: () => active, ...clock });
      feed.start();
      const before = onChange.mock.calls.length;
      if (how === 'replaced') active = false;
      else feed.stop();
      calls[0].resolve({ ok: false, reason: 'rate', retryAfterMs: null });
      await flush();
      expect(cooldown.until, how).toBe(clock.now() + TIMING.rateMinMs);
      expect(onChange.mock.calls.length, how).toBe(before);
      expect(feed.state.reason, how).toBeNull();
      expect(clock.pending, how).toEqual([]);
    }
  });

  it('逾時作廢之後讀取函式才回 429：冷卻照記，畫面維持逾時', async () => {
    const clock = fakeClock();
    const cooldown = createCooldown();
    const { load, calls } = deferredLoader();
    const feed = createStatsFeed({ load, cooldown, onChange: () => {}, ...clock });
    feed.start();
    await clock.tick(TIMING.timeoutMs);
    expect(feed.state.reason).toBe('timeout');
    calls[0].resolve({ ok: false, reason: 'rate', retryAfterMs: 900_000 });
    await flush();
    expect(cooldown.until).toBe(clock.now() + 900_000);
    expect(feed.state.reason).toBe('timeout');
    await clock.tick(TIMING.intervalMs);
    expect(load).toHaveBeenCalledTimes(1); // 排好的下一次碰到冷卻：不送
    expect(feed.state.reason).toBe('wait');
    feed.stop();
  });
});

describe('在背景打開、已經有共用冷卻', () => {
  it('回到前景先寫要等到什麼時候（不停在讀取中），到期才讀', async () => {
    const clock = fakeClock();
    const cooldown = createCooldown();
    cooldown.until = clock.now() + 600_000;
    let hidden = true;
    const load = vi.fn(async () => good());
    const states = [];
    const feed = createStatsFeed({ load, cooldown, onChange: (st) => states.push(st), isHidden: () => hidden, ...clock });
    feed.start();
    await clock.tick(60_000);
    expect(load).not.toHaveBeenCalled();
    hidden = false;
    feed.resume();
    expect(states.at(-1)).toMatchObject({ status: 'error', reason: 'wait', waitUntil: cooldown.until, busy: false });
    expect(clock.pending).toEqual([540_000]);
    await clock.tick(540_000);
    expect(load).toHaveBeenCalledTimes(1);
    expect(feed.state.status).toBe('ready');
    feed.stop();
  });
});

describe('等待時間的寫法（untilText）', () => {
  const now = new Date(2026, 11, 12, 9, 30).getTime();
  it('同一天只寫 HH:MM', () => {
    const at = new Date(2026, 11, 12, 14, 5).getTime();
    expect(untilText(at, now, 'zh-TW')).toBe('14:05');
    expect(untilText(at, now, 'en')).toBe('14:05');
  });
  it('跨日：加上本機日期', () => {
    const at = new Date(2026, 11, 13, 14, 5).getTime();
    expect(untilText(at, now, 'zh-TW')).toBe('12/13 14:05');
    expect(untilText(at, now, 'en')).toBe('Dec 13, 14:05');
  });
  it('跨年：再加年份', () => {
    const at = new Date(2027, 0, 11, 8, 0).getTime();
    expect(untilText(at, now, 'zh-TW')).toBe('2027/1/11 08:00');
    expect(untilText(at, now, 'en')).toBe('Jan 11, 2027, 08:00');
  });
});
