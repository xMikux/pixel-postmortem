import { describe, expect, it, vi } from 'vitest';
import {
  createRun, DEFAULT_CONFIG, routeOf, seenKey, stationStates, travelConfig, travelFrame, travelPlan, travelTimeline,
  visitedStations,
} from '../../public/js/game/travelmap.js';
import { createI18n } from '../../public/js/engine/i18n.js';
import { content, dicts } from '../helpers/content.js';
import { mini } from '../helpers/travel-mini.js';

const mode = (from, to, visited = [], reduced = false) => travelPlan(mini, from, to, { visited, reduced }).mode;

describe('路線', () => {
  it('起點＋flow 的房間，照順序；不存在的場景不算', () => {
    expect(routeOf(mini)).toEqual(['lobby', 'a1', 'a2', 'a3', 'mid', 'b1', 'b2']);
    expect(routeOf({ ...mini, flow: [...mini.flow, { room: 'ghost-town', chapter: 'x', cards: [] }] })).toHaveLength(7);
  });

  it('真正的內容：大廳開頭，第一章、間奏、第二章的房間都在路線上', () => {
    const route = routeOf(content);
    expect(route[0]).toBe('lobby');
    expect(route.slice(1, 10)).toEqual(['services', 'cache', 'mgmt', 'cluster', 'proddb', 'interlude', 'octgate', 'octcluster', 'platformdb']);
  });

  it('廣場與神域同屬尾聲且延續蛇行路線，不列後台或新增證據卡', () => {
    const route = routeOf(content);
    expect(route.slice(-4)).toEqual(['causes', 'defend', 'plaza', 'sanctum']);
    expect(route).not.toContain('devroom');
    expect(content.flow.some(({ room }) => room === 'plaza' || room === 'sanctum')).toBe(false);
    const unopened = stationStates(content, { visited: [] }).slice(-2);
    expect(unopened).toMatchObject([
      { room: 'plaza', chapter: 'epilogue', chapterStart: true, open: false },
      { room: 'sanctum', chapter: 'epilogue', chapterStart: false, open: false },
    ]);
    const cards = content.flow.flatMap((entry) => entry.cards);
    expect(stationStates(content, { visited: [], cards }).slice(-2).every(({ open }) => open)).toBe(true);
    for (const lang of ['zh-TW', 'en']) {
      const t = createI18n(dicts, lang).t;
      for (const room of route.slice(-2)) {
        const key = content.travelmap.lines[room];
        expect(t(key)).not.toBe(key);
      }
    }
  });
});

describe('什麼時候播（travelPlan）', () => {
  it('同一章的隔壁房間：第一次播很短的版本，去過了就只淡出淡入', () => {
    expect(mode('a1', 'a2')).toBe('quick');
    expect(mode('a1', 'a2', ['a2'])).toBe('fade');
    expect(mode('a2', 'a1', ['a1'])).toBe('fade');
  });

  it('跨章節：第一次播完整的，去過了播很短的', () => {
    expect(mode('lobby', 'a1')).toBe('full');
    expect(mode('a3', 'mid')).toBe('full');
    expect(mode('mid', 'b1')).toBe('full');
    expect(mode('a1', 'lobby', ['lobby'])).toBe('quick');
    expect(mode('lobby', 'a1', ['a1'])).toBe('quick');
  });

  it('在地圖上一次跳兩站以上（同一章也算）：第一次完整，去過了很短', () => {
    expect(mode('a1', 'a3')).toBe('full');
    expect(mode('a1', 'a3', ['a3'])).toBe('quick');
    expect(mode('b2', 'lobby', ['lobby'])).toBe('quick');
    expect(travelPlan(mini, 'b2', 'lobby', { visited: ['lobby'] })).toMatchObject({ fromIndex: 6, toIndex: 0, hops: 6, crossChapter: true, first: false });
  });

  it('減少動態效果：播不播照同一套規則（改成靜止的地圖卡，見下面那一組）', () => {
    expect(mode('lobby', 'a1', [], true)).toBe('full');
    expect(mode('a1', 'b2', [], true)).toBe('full');
    expect(mode('a1', 'a2', ['a2'], true)).toBe('fade');
  });

  it('不在路線上的場景、原地不動：淡出淡入', () => {
    expect(mode('a1', 'attic')).toBe('fade');
    expect(mode('attic', 'a1')).toBe('fade');
    expect(mode('a1', 'a1')).toBe('fade');
    expect(mode('a1', 'nowhere')).toBe('fade');
  });

  it('minorFirst 設成 fade：章內的門第一次也只淡出淡入，跨章節不受影響', () => {
    const plain = { ...mini, travelmap: { minorFirst: 'fade' } };
    expect(travelPlan(plain, 'a1', 'a2').mode).toBe('fade');
    expect(travelPlan(plain, 'lobby', 'a1').mode).toBe('full');
  });

  it('farHops 可以在內容檔調', () => {
    const far = { ...mini, travelmap: { farHops: 3 } };
    expect(travelPlan(far, 'a1', 'a3', { visited: ['a3'] }).mode).toBe('fade');
    expect(travelPlan(far, 'lobby', 'a3', { visited: ['a3'] }).mode).toBe('quick');
  });

  it('真正的內容：照主線走一遍，三次跨章節是完整的，章內的門是很短的，回頭走是淡出淡入', () => {
    const route = routeOf(content).slice(0, 10);
    const visited = new Set(['lobby']);
    const modes = [];
    for (let i = 1; i < route.length; i++) {
      modes.push(travelPlan(content, route[i - 1], route[i], { visited }).mode);
      visited.add(route[i]);
    }
    expect(modes).toEqual(['full', 'quick', 'quick', 'quick', 'quick', 'full', 'full', 'quick', 'quick']);
    expect(travelPlan(content, 'cache', 'services', { visited }).mode).toBe('fade');
    expect(travelPlan(content, 'platformdb', 'services', { visited }).mode).toBe('quick');
  });

  it('尾聲遵守原規則：跨章初訪完整、同章初訪快速、已到過的鄰站只淡入淡出', () => {
    const checked = (from, to, visited = []) => travelPlan(content, from, to, { visited }).mode;
    expect(checked('causes', 'defend')).toBe('quick');
    expect(checked('causes', 'defend', ['defend'])).toBe('fade');
    expect(checked('defend', 'plaza')).toBe('full');
    expect(checked('defend', 'plaza', ['plaza'])).toBe('quick');
    expect(checked('plaza', 'sanctum')).toBe('quick');
    expect(checked('sanctum', 'plaza', ['plaza'])).toBe('fade');
    expect(checked('plaza', 'devroom')).toBe('fade');
  });
});

describe('去過的站（visitedStations）', () => {
  it('起點、現在這一間、有旗標的、證據卡收齊的（舊存檔）都算去過', () => {
    expect([...visitedStations(mini)]).toEqual(['lobby']);
    expect([...visitedStations(mini, { here: 'a2' })]).toEqual(['lobby', 'a2']);
    expect([...visitedStations(mini, { inspected: [seenKey('a1'), 'a1/sign'] })]).toEqual(['lobby', 'a1']);
    expect([...visitedStations(content, { inspected: ['visited/plaza', 'visited/sanctum', 'visited/devroom'] })]).toEqual(['lobby', 'plaza', 'sanctum']);
    expect([...visitedStations(mini, { cards: ['c1', 'c2'] })]).toEqual(['lobby', 'a1', 'a2']);
  });
});

describe('時間軸', () => {
  const full = travelTimeline('full', 1);
  const quick = travelTimeline('quick', 1);

  it('完整版約 4.5 秒，很短的版本約 2.5 秒；順序是 蓋上 → 走 → 抵達 → 停 → 淡出', () => {
    expect(full.total).toBe(4450);
    expect(quick.total).toBe(2450);
    for (const t of [full, quick]) {
      expect(t.fadeMs).toBeLessThanOrEqual(t.walkFrom);
      expect(t.walkFrom).toBeLessThan(t.arriveAt);
      expect(t.arriveAt).toBeLessThan(t.holdUntil);
      expect(t.holdUntil + t.fadeMs).toBe(t.total);
      expect(t.skipGuardMs).toBeGreaterThanOrEqual(t.fadeMs);
    }
  });

  it('跳得越遠走越久，但有上限', () => {
    expect(travelTimeline('full', 3).walkMs).toBe(2500);
    expect(travelTimeline('full', 9).walkMs).toBe(DEFAULT_CONFIG.full.maxWalkMs);
    expect(travelTimeline('quick', 9).total).toBeLessThan(3000);
  });

  it('內容檔的設定蓋過預設，沒寫的用預設', () => {
    const config = travelConfig({ travelmap: { full: { holdMs: 500 } } });
    expect(config.full.holdMs).toBe(500);
    expect(config.full.walkMs).toBe(DEFAULT_CONFIG.full.walkMs);
    expect(config.quick).toEqual(DEFAULT_CONFIG.quick);
    expect(travelConfig(content).full.walkMs).toBeGreaterThan(0);
  });

  it('每一刻的狀態：淡入、走（只會往前）、抵達、淡出、結束', () => {
    expect(travelFrame(full, 0)).toMatchObject({ p: 0, arrived: false, alpha: 0, done: false });
    expect(travelFrame(full, full.fadeMs).alpha).toBe(1);
    let last = 0;
    for (let ms = 0; ms <= full.total; ms += 50) {
      const frame = travelFrame(full, ms);
      expect(frame.p).toBeGreaterThanOrEqual(last);
      last = frame.p;
    }
    expect(travelFrame(full, full.arriveAt - 1).arrived).toBe(false);
    expect(travelFrame(full, full.arriveAt)).toMatchObject({ p: 1, arrived: true, since: 0, alpha: 1 });
    expect(travelFrame(full, full.holdUntil + full.fadeMs / 2).alpha).toBeCloseTo(0.5);
    expect(travelFrame(full, full.total)).toMatchObject({ alpha: 0, done: true });
  });
});

describe('播放與跳過（createRun）', () => {
  const timeline = travelTimeline('full', 1);

  it('不跳過：抵達那一刻換場景，只換一次', () => {
    const swap = vi.fn();
    const run = createRun(timeline, swap);
    for (let ms = 0; ms < timeline.arriveAt; ms += 100) run.frame(ms);
    expect(swap).not.toHaveBeenCalled();
    run.frame(timeline.arriveAt);
    run.frame(timeline.arriveAt + 500);
    expect(run.frame(timeline.total).done).toBe(true);
    expect(swap).toHaveBeenCalledTimes(1);
    expect(run.skipped).toBe(false);
  });

  it('走到一半跳過：馬上換場景，角色直接站到目的地，剩下只有淡出', () => {
    const swap = vi.fn();
    const run = createRun(timeline, swap);
    run.frame(1000);
    expect(run.skip(1000)).toBe(true);
    expect(swap).toHaveBeenCalledTimes(1);
    expect(run.frame(1000)).toMatchObject({ p: 1, arrived: true, alpha: 1, done: false });
    expect(run.frame(1000 + timeline.fadeMs / 2).alpha).toBeCloseTo(0.5);
    expect(run.frame(1000 + timeline.fadeMs).done).toBe(true);
    expect(swap).toHaveBeenCalledTimes(1);
  });

  it('地圖還沒蓋滿（剛進門那一下）不能跳過；之後才可以', () => {
    const swap = vi.fn();
    const run = createRun(timeline, swap);
    expect(run.skip(0)).toBe(false);
    expect(run.skip(timeline.skipGuardMs - 1)).toBe(false);
    expect(swap).not.toHaveBeenCalled();
    expect(run.skipped).toBe(false);
    expect(run.skip(timeline.skipGuardMs)).toBe(true);
    expect(travelFrame(timeline, timeline.skipGuardMs).alpha).toBe(1); // 這時畫面已經被地圖蓋滿
  });

  it('連按兩次只算一次；抵達之後再跳過不會再換一次場景', () => {
    const swap = vi.fn();
    const run = createRun(timeline, swap);
    expect(run.skip(800)).toBe(true);
    expect(run.skip(850)).toBe(false);
    expect(swap).toHaveBeenCalledTimes(1);

    const swap2 = vi.fn();
    const late = createRun(timeline, swap2);
    late.frame(timeline.arriveAt + 100);
    expect(late.skip(timeline.arriveAt + 100)).toBe(true);
    expect(late.frame(timeline.arriveAt + 100 + timeline.fadeMs).done).toBe(true);
    expect(swap2).toHaveBeenCalledTimes(1);
  });

  it('已經在淡出了才跳過：不會把時間往回拉', () => {
    const run = createRun(timeline, () => {});
    const at = timeline.holdUntil + 100;
    const before = run.frame(at).alpha;
    run.skip(at);
    expect(run.frame(at).alpha).toBeCloseTo(before);
  });
});
