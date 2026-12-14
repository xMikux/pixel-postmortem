// 走地圖：地圖版面、每一站的狀態與文字、減少動態時的靜止地圖卡、features/travelmap.js 的掛鉤。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  COLUMN_BELOW, continueKey, createRun, DEFAULT_CONFIG, mapCamera, mapScale, routeLayout, routeOf, routeTrack, seenKey,
  stationNote, stationStates, STILL_MARGIN, stillFocus, stillTimeline, travelConfig, travelFrame, travelPlan,
  travelTimeline, walkerAt,
} from '../../public/js/game/travelmap.js';
import features from '../../public/js/game/features/index.js';
import travelmap from '../../public/js/game/features/travelmap.js';
import { createI18n } from '../../public/js/engine/i18n.js';
import { content, dicts } from '../helpers/content.js';
import { mini } from '../helpers/travel-mini.js';

describe('地圖版面', () => {
  const world = { w: 640, h: 360 };

  it('倍率：1920×1080 是 3，手機與中間尺寸是 2', () => {
    expect(mapScale(1920, 1080, world)).toBe(3);
    expect(mapScale(390, 844, world)).toBe(2);
    expect(mapScale(768, 1024, world)).toBe(2);
    expect(mapScale(1366, 768, world)).toBe(2);
    expect(mapScale(2560, 1440, world)).toBe(4);
  });

  it('桌機（640 寬）：蛇行兩排，第二排反方向，整張地圖放得進名牌上面的空間', () => {
    const layout = routeLayout(10, 640);
    expect(layout).toMatchObject({ mode: 'rows', cols: 6, rows: 2 });
    const xs = layout.points.map(([x]) => x);
    expect(xs.slice(0, 6)).toEqual([...xs.slice(0, 6)].sort((a, b) => a - b));
    expect(xs[6]).toBe(xs[5]); // 折下來，在同一欄
    expect(xs[7]).toBeLessThan(xs[6]);
    // 折返處的兩站，站名往內側挪；其他站在正下方
    expect(layout.shifts.map(Math.sign)).toEqual([0, 0, 0, 0, 0, -1, -1, 0, 0, 0]);
    expect(layout.h).toBeLessThanOrEqual(360 - 100);
    expect(mapCamera([0, 0], layout, { w: 640, h: 360, top: 20, bottom: 80 }).camX).toBe(0);
  });

  it('直式手機（195 寬）：路線是直的，由上往下，站名在右邊有地方寫', () => {
    const layout = routeLayout(10, 390 / 2);
    expect(layout.mode).toBe('column');
    const ys = layout.points.map(([, y]) => y);
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
    for (const [x] of layout.points) expect(x).toBeLessThan(60);
    // 站左右錯開，站名的左緣對齊同一條線，右緣不超出畫面
    const lefts = layout.points.map(([x], i) => x + layout.label.dx + layout.shifts[i]);
    expect(new Set(lefts).size).toBe(1);
    expect(lefts[0] + layout.label.w).toBeLessThanOrEqual(195);
    expect(layout.label.w).toBeGreaterThan(100);
    expect(layout.h).toBeGreaterThan(422); // 一個畫面看不完，所以要鏡頭
  });

  it('各種寬度：每一站都在地圖裡、左右留得下角色，站跟站不重疊', () => {
    for (const viewW of [160, 195, 240, COLUMN_BELOW, 384, 422, 512, 640, 683, 860]) {
      for (const count of [1, 2, 5, 10, 14]) {
        const layout = routeLayout(count, viewW);
        expect(layout.points).toHaveLength(count);
        expect(layout.links).toHaveLength(count - 1);
        for (const [x, y] of layout.points) {
          expect(x, `${viewW}/${count}`).toBeGreaterThanOrEqual(16);
          expect(x, `${viewW}/${count}`).toBeLessThanOrEqual(viewW - (layout.mode === 'rows' ? 16 : 0));
          expect(y).toBeGreaterThanOrEqual(40);
          expect(y).toBeLessThanOrEqual(layout.h - 40);
        }
        layout.points.forEach((a, i) => layout.points.slice(i + 1).forEach((b) => {
          expect(Math.hypot(a[0] - b[0], a[1] - b[1]), `${viewW}/${count}`).toBeGreaterThan(40);
        }));
      }
    }
  });

  it('路線：每一站都在線上，往回走也可以', () => {
    for (const viewW of [195, 640]) {
      const layout = routeLayout(10, viewW);
      const track = routeTrack(layout);
      expect(track.nodeAt).toEqual([...track.nodeAt].sort((a, b) => a - b));
      layout.points.forEach((point, i) => {
        const at = track.at(track.nodeAt[i]);
        expect(at[0]).toBeCloseTo(point[0], 3);
        expect(at[1]).toBeCloseTo(point[1], 3);
      });
      expect(walkerAt(track, 2, 3, 0).point).toEqual(track.at(track.nodeAt[2]));
      expect(walkerAt(track, 2, 3, 1).point).toEqual(track.at(track.nodeAt[3]));
      const back = walkerAt(track, 6, 1, 0.5);
      expect(back.s).toBeLessThan(track.nodeAt[6]);
      expect(back.s).toBeGreaterThan(track.nodeAt[1]);
      // 線是連續的：相鄰的點不會跳很遠
      for (let i = 1; i < track.points.length; i++) expect(track.lengths[i] - track.lengths[i - 1]).toBeLessThan(12);
    }
  });

  it('手機的鏡頭：跟著角色，夾在地圖範圍內，角色落在沒被標題與名牌蓋住的那一塊', () => {
    const layout = routeLayout(10, 195);
    const view = { w: 195, h: 422, top: 30, bottom: 80 };
    for (const [x, y] of layout.points) {
      const cam = mapCamera([x, y], layout, view);
      expect(cam.camX).toBe(0);
      const screenY = y - cam.camY;
      expect(screenY).toBeGreaterThanOrEqual(view.top + 40);
      expect(screenY).toBeLessThanOrEqual(view.h - view.bottom - 40);
      expect(cam.camY).toBeGreaterThanOrEqual(-view.top);
      expect(cam.camY + view.h - view.bottom).toBeLessThanOrEqual(layout.h);
    }
    // 第一站在最上面、最後一站在最下面時鏡頭貼著地圖邊緣；中間的站置中
    const middle = layout.points[5];
    const cam = mapCamera(middle, layout, view);
    expect(middle[1] - cam.camY).toBeCloseTo(view.top + (view.h - view.top - view.bottom) / 2);
  });

  it('地圖比畫面小就置中', () => {
    const layout = routeLayout(3, 640);
    const cam = mapCamera([0, 0], layout, { w: 640, h: 360, top: 20, bottom: 80 });
    const freeMid = 20 + (360 - 100) / 2;
    expect(layout.h / 2 - cam.camY).toBeCloseTo(freeMid);
  });
});

describe('每一站的狀態與文字', () => {
  it('還沒解開的房間不亮；目的地一定算開著；每一章的第一站標章名', () => {
    const states = stationStates(content, { visited: ['lobby', 'services'], cards: ['ev-nextchat'], to: 'cache' });
    const by = Object.fromEntries(states.map((state) => [state.room, state]));
    expect(by.lobby).toMatchObject({ visited: true, open: true, chapterStart: true, chapter: 'prologue' });
    expect(by.services).toMatchObject({ visited: true, open: true, chapterStart: true, chapter: 'ch1' });
    expect(by.cache).toMatchObject({ visited: false, open: true, target: true, chapterStart: false });
    expect(by.mgmt).toMatchObject({ visited: false, open: false, target: false });
    expect(by.interlude.chapterStart).toBe(true);
    expect(by.octgate.chapterStart).toBe(true);
    expect(by.octcluster.chapterStart).toBe(false);
  });

  it('第一、二章與間奏的每一站都有一句「要做什麼」，繁中與英文都有', () => {
    const config = travelConfig(content);
    for (const lang of ['zh-TW', 'en']) {
      const i18n = createI18n(dicts, lang);
      // 路線上的每一站都要有（含事後的「影響與根因」「換你防守」），名牌才不會空一行
      for (const room of routeOf(content)) {
        expect(config.lines[room], room).toBeTruthy();
        expect(i18n.has(config.lines[room]), `${lang} ${room}`).toBe(true);
      }
      const noteKeys = Object.values(config.notes).map((note) => (typeof note === 'string' ? note : note.text));
      for (const key of [...Object.values(config.lines), ...noteKeys]) expect(i18n.has(key), `${lang} ${key}`).toBe(true);
      for (const key of ['go', 'arrived', 'station', 'start', 'skip', 'skipHint', 'continue', 'continueHint', 'continueHintTouch', 'from', 'markFrom', 'markTo']) {
        expect(i18n.has(`travelmap.${key}`), `${lang} ${key}`).toBe(true);
      }
      for (const chapter of ['prologue', 'ch1', 'interlude', 'ch2']) expect(i18n.has(`ui.chapter.${chapter}`)).toBe(true);
    }
    expect(createI18n(dicts, 'zh-TW').t('travelmap.station', { n: 3 })).toBe('第 3 站');
    expect(createI18n(dicts, 'en').t('travelmap.station', { n: 3 })).toBe('Stop 3');
  });

  it('lines、notes 指到的房間都在路線上；後巷照樣標「公開資料尚未確認」', () => {
    const config = travelConfig(content);
    const route = routeOf(content);
    for (const room of [...Object.keys(config.lines), ...Object.keys(config.notes)]) expect(route, room).toContain(room);
    // 後巷的備註講的是包裹裡的權杖與金鑰：要寫出主詞，而且拿到包裹那張卡之後才出現
    expect(stationNote(config, 'interlude', [])).toBe('');
    expect(stationNote(config, 'interlude', ['ev-report', 'ev-norotate'])).toBe('');
    const noteKey = stationNote(config, 'interlude', ['ev-parcel']);
    expect(content.flow.find((entry) => entry.room === 'interlude').cards).toContain('ev-parcel');
    const zh = createI18n(dicts, 'zh-TW').t(noteKey);
    expect(zh).toContain('公開資料尚未確認');
    expect(zh).toMatch(/權杖.*金鑰.*取得方式/);
    expect(zh.startsWith('取得方式')).toBe(false);
    const en = createI18n(dicts, 'en').t(noteKey);
    expect(en).toMatch(/not confirmed/i);
    expect(en).toMatch(/token and key/i);
    for (const room of routeOf(content)) if (room !== 'interlude') expect(stationNote(config, room, ['ev-parcel']), room).toBe('');
  });

  it('stationNote：字串一律顯示；綁了證據卡的要有那張卡', () => {
    const config = { notes: { a: 'k.a', b: { text: 'k.b', card: 'c1' }, c: { text: 'k.c' } } };
    expect(stationNote(config, 'a')).toBe('k.a');
    expect(stationNote(config, 'b')).toBe('');
    expect(stationNote(config, 'b', new Set(['c1']))).toBe('k.b');
    expect(stationNote(config, 'c')).toBe('k.c');
    expect(stationNote(config, 'nope', ['c1'])).toBe('');
    expect(stationNote({}, 'a')).toBe('');
  });
});

describe('減少動態效果：靜止的地圖卡', () => {
  const plan = (from, to, visited = []) => travelPlan(mini, from, to, { visited, reduced: true });

  it('什麼時候出現照同一張表：該播完整或很短的版本時改成靜止卡，該淡出淡入的照舊', () => {
    expect(plan('a3', 'mid')).toMatchObject({ mode: 'full', still: true });
    expect(plan('a1', 'lobby', ['lobby'])).toMatchObject({ mode: 'quick', still: true });
    expect(plan('a1', 'a2')).toMatchObject({ mode: 'quick', still: true });
    expect(plan('a1', 'a2', ['a2'])).toMatchObject({ mode: 'fade', still: false });
    expect(plan('a1', 'a1')).toMatchObject({ mode: 'fade', still: false });
    expect(plan('lobby', 'attic')).toMatchObject({ mode: 'fade', still: false });
    // 沒開減少動態效果：still 一律是 false
    for (const [from, to] of [['a3', 'mid'], ['a1', 'a2'], ['a1', 'a1']]) expect(travelPlan(mini, from, to).still).toBe(false);
  });

  it('時間點：蓋滿就換場景，原本播完整版的停比較久；沒有「走」這一段', () => {
    const full = stillTimeline('full');
    const quick = stillTimeline('quick');
    expect(full).toMatchObject({ still: true, walkMs: 0, arriveAt: full.fadeMs, pulseMs: 0 });
    expect(full.total).toBe(DEFAULT_CONFIG.still.fullMs + 2 * DEFAULT_CONFIG.still.fadeMs);
    expect(quick.total).toBe(DEFAULT_CONFIG.still.quickMs + 2 * DEFAULT_CONFIG.still.fadeMs);
    expect(full.holdUntil).toBeGreaterThan(quick.holdUntil);
    expect(quick.holdUntil - quick.arriveAt).toBeGreaterThanOrEqual(2000);
    expect(full.skipGuardMs).toBeGreaterThanOrEqual(full.fadeMs);
    const custom = stillTimeline('full', travelConfig({ travelmap: { still: { fullMs: 900 } } }));
    expect(custom.holdUntil).toBe(DEFAULT_CONFIG.still.fadeMs + 900);
    expect(travelTimeline('full', 1).still).toBe(false);
  });

  it('角色從頭到尾都在目的地（p 一直是 1），只有透明度在變', () => {
    const timeline = stillTimeline('full');
    for (const elapsed of [0, 1, 60, timeline.fadeMs, 1000, timeline.holdUntil, timeline.total - 1]) {
      const frame = travelFrame(timeline, elapsed);
      expect(frame.p, String(elapsed)).toBe(1);
      expect(Number.isFinite(frame.alpha) && frame.alpha >= 0 && frame.alpha <= 1).toBe(true);
    }
    expect(travelFrame(timeline, 0).alpha).toBe(0);
    expect(travelFrame(timeline, 0).arrived).toBe(false);
    expect(travelFrame(timeline, timeline.fadeMs)).toMatchObject({ alpha: 1, arrived: true, done: false });
    expect(travelFrame(timeline, timeline.total).done).toBe(true);
  });

  it('自己播完：只換一次場景；按鍵或點一下：馬上換場景、只剩淡出', () => {
    const timeline = stillTimeline('quick');
    const swap = vi.fn();
    const run = createRun(timeline, swap);
    run.frame(0);
    expect(swap).not.toHaveBeenCalled();
    run.frame(timeline.fadeMs);
    run.frame(timeline.holdUntil);
    expect(swap).toHaveBeenCalledTimes(1);
    expect(run.frame(timeline.total).done).toBe(true);

    const swap2 = vi.fn();
    const run2 = createRun(timeline, swap2);
    expect(run2.skip(timeline.skipGuardMs - 1)).toBe(false);
    expect(swap2).not.toHaveBeenCalled();
    expect(run2.skip(800)).toBe(true);
    expect(swap2).toHaveBeenCalledTimes(1);
    expect(run2.frame(800 + timeline.fadeMs).done).toBe(true);
    expect(run2.skip(900)).toBe(false);
    expect(swap2).toHaveBeenCalledTimes(1);
  });

  it('鏡頭只算一次：兩站放得進畫面就看中間，放不下就靠近終點（終點一定看得到）', () => {
    const view = { w: 195, h: 422, top: 30, bottom: 100 };
    const freeH = view.h - view.top - view.bottom;
    // 隔壁兩站（直式手機一站 72）
    expect(stillFocus([30, 200], [42, 272], view)).toEqual([36, 236]);
    // 一次跳九站：放不下
    for (const [from, to] of [[[30, 56], [42, 704]], [[42, 704], [30, 56]]]) {
      const focus = stillFocus(/** @type {[number, number]} */ (from), /** @type {[number, number]} */ (to), view);
      expect(Math.abs(focus[1] - to[1])).toBeCloseTo(freeH / 2 - STILL_MARGIN);
      expect(Math.sign(focus[1] - to[1])).toBe(Math.sign(from[1] - to[1]));
    }
  });

  it('真正的版面：照主線走的每一段，起點與終點都在沒被蓋住的範圍裡（390×844 與 1280×720）', () => {
    const count = routeOf(content).length;
    for (const [cssW, cssH, top, bottom] of [[390, 844, 60, 300], [1280, 720, 60, 220]]) {
      const scale = mapScale(cssW, cssH, content.world);
      const view = { w: cssW / scale, h: cssH / scale, top: top / scale, bottom: bottom / scale };
      const layout = routeLayout(count, view.w);
      for (let i = 0; i + 1 < count; i++) {
        const cam = mapCamera(stillFocus(layout.points[i], layout.points[i + 1], view), layout, view);
        for (const [x, y] of [layout.points[i], layout.points[i + 1]]) {
          expect(x - cam.camX, `${cssW} x ${i}`).toBeGreaterThanOrEqual(0);
          expect(x - cam.camX, `${cssW} x ${i}`).toBeLessThanOrEqual(view.w);
          expect(y - cam.camY, `${cssW} top ${i}`).toBeGreaterThanOrEqual(view.top + 20);
          expect(y - cam.camY, `${cssW} bottom ${i}`).toBeLessThanOrEqual(view.h - view.bottom);
        }
      }
    }
  });

  it('按任意鍵繼續：一般的鍵都算；修飾鍵、Tab、F 鍵、瀏覽器快速鍵、按住不放的重複不算', () => {
    for (const key of [' ', 'Enter', 'Escape', 'a', 'F', 'ArrowUp', 'Backspace', '1']) expect(continueKey({ key }), key).toBe(true);
    for (const key of ['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'Tab', 'F5', 'F12', 'AudioVolumeUp', 'Unidentified', '']) {
      expect(continueKey({ key }), key).toBe(false);
    }
    expect(continueKey({ key: 'r', metaKey: true })).toBe(false);
    expect(continueKey({ key: 'r', ctrlKey: true })).toBe(false);
    expect(continueKey({ key: 'ArrowLeft', altKey: true })).toBe(false);
    expect(continueKey({ key: 'a', repeat: true })).toBe(false);
  });
});

describe('掛鉤（features/travelmap.js）', () => {
  const realDocument = globalThis.document;
  afterEach(() => {
    globalThis.document = realDocument;
    vi.useRealTimers();
  });

  /** 淡出淡入那條路只碰 #fade 的 class，給它一個假的。 */
  function fakeCtx({ reduced = false, inspected = [], cards = [] } = {}) {
    const fade = { classList: { add: vi.fn(), remove: vi.fn() } };
    globalThis.document = /** @type {any} */ ({ getElementById: () => fade });
    return {
      fade,
      content,
      game: { inspected: new Set(inspected), cards },
      reduced: () => reduced,
    };
  }

  it('已啟用，而且換場景的過場由它接手', () => {
    expect(features).toContain(travelmap);
    expect(features.find((feature) => typeof feature.transition === 'function')).toBe(travelmap);
  });

  it('減少動態效果、去過的隔壁房間：走核心的淡出淡入，換一次場景，記下去過這一站', async () => {
    const ctx = fakeCtx({ reduced: true, inspected: [seenKey('services'), seenKey('cache')] });
    const swap = vi.fn(() => expect(ctx.game.inspected.has(seenKey('services'))).toBe(true));
    await travelmap.transition(ctx, { from: 'cache', to: 'services', pos: [0, 0], swap });
    expect(swap).toHaveBeenCalledTimes(1);
    expect(ctx.fade.classList.add).toHaveBeenCalledWith('is-on');
    expect(ctx.fade.classList.remove).toHaveBeenCalledWith('is-on');
  });

  it('地圖畫不出來（這裡沒有真正的 DOM）也不會丟例外卡住遊戲：留給核心補做換場景', async () => {
    const ctx = fakeCtx({ reduced: true });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const swap = vi.fn();
    await expect(travelmap.transition(ctx, { from: 'lobby', to: 'services', pos: [0, 0], swap })).resolves.toBeUndefined();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('去過的隔壁房間：淡出淡入', async () => {
    vi.useFakeTimers();
    const ctx = fakeCtx({ inspected: [seenKey('services'), seenKey('cache')] });
    const swap = vi.fn();
    const transition = travelmap.transition(ctx, { from: 'cache', to: 'services', pos: [0, 0], swap });
    await vi.runAllTimersAsync();
    await transition;
    expect(swap).toHaveBeenCalledTimes(1);
    expect(ctx.fade.classList.add).toHaveBeenCalled();
  });

  it('不在路線上的場景：淡出淡入，不亂記旗標', async () => {
    vi.useFakeTimers();
    const ctx = fakeCtx();
    const swap = vi.fn();
    const transition = travelmap.transition(ctx, { from: 'lobby', to: 'not-a-room', pos: [0, 0], swap });
    await vi.runAllTimersAsync();
    await transition;
    expect(swap).toHaveBeenCalledTimes(1);
    expect([...ctx.game.inspected]).toEqual([]);
  });

  it('snapshot：沒在播的時候 travelmap 是 null', () => {
    expect(travelmap.snapshot({}, { scene: 'lobby' })).toEqual({ scene: 'lobby', travelmap: null });
  });
});
