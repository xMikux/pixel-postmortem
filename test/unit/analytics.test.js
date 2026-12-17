// @ts-check
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { content, dicts } from '../helpers/content.js';
import { createI18n } from '../../public/js/engine/i18n.js';
import { createMotionState } from '../../public/js/engine/motion.js';
import { createActions } from '../../public/js/game/actions.js';
import { createReplay, HIT_COOLDOWN_MS } from '../../public/js/game/features/replay/rules.js';
import { emptySave } from '../../public/js/game/save.js';
import analytics, { trackingAllowed } from '../../public/js/game/features/analytics.js';
import { unlock } from '../../public/js/game/features/achievements.js';
import { toggle } from '../../public/js/game/features/defense.js';
import dragon from '../../public/js/game/features/dragon.js';
import devroom from '../../public/js/game/features/devroom/room.js';
import { createJukebox } from '../../public/js/game/features/devroom/jukebox.js';
import { openWardrobe } from '../../public/js/game/features/devroom/wardrobe.js';
import { setPixelPerfect } from '../../public/js/game/features/display.js';
import eggs from '../../public/js/game/features/eggs.js';
import { sceneEggObjects } from '../../public/js/game/eggs.js';
import intro from '../../public/js/game/features/intro.js';
import lies from '../../public/js/game/features/lies.js';
import replay from '../../public/js/game/features/replay.js';
import stalls, { setPrizeRandom } from '../../public/js/game/features/stalls.js';
import travelmap from '../../public/js/game/features/travelmap.js';

/** @import { Ctx, SaveData, SceneObject } from '../../types/ctx' */

const NICK = '測試名SA2only';
const HOST = 'https://game.example/';
/** @type {ReturnType<typeof vi.fn<(name: string, payload: Record<string, unknown>) => void>>[]} */
const captures = [];

/**
 * 提供測試所需的 DOM 選擇器、事件與時鐘，Simple Analytics 傳輸用 spy 接住。
 * @param {string} [url] @param {{ webdriver?: boolean, pixelPerfect?: boolean, save?: SaveData, data?: Ctx['content'] }} [options]
 */
function setup(url = HOST, { webdriver = false, pixelPerfect = false, save = emptySave('zh-TW', { name: NICK }), data = content } = {}) {
  /** @type {Map<string, Set<(event: any) => void>>} */
  const listeners = new Map();
  let now = 0;
  /** @type {FrameRequestCallback | undefined} */
  let frame;
  /** @type {SaveData} */
  let stored = structuredClone(save);
  const i18n = createI18n(dicts, stored.lang);
  const saEvent = vi.fn(/** @type {(name: string, payload: Record<string, unknown>) => void} */ (() => {}));
  captures.push(saEvent);

  class Element {
    /** @param {string[]} [selectors] @param {Record<string, string>} [attributes] */
    constructor(selectors = [], attributes = {}) {
      this.selectors = selectors;
      this.attributes = attributes;
      /** @type {Element | undefined} */
      this.parent = undefined;
    }
    /** @param {string} selectors @returns {Element | null} */
    closest(selectors) {
      return selectors.split(',').some((selector) => this.selectors.includes(selector.trim())) ? this : this.parent?.closest(selectors) ?? null;
    }
    /** @param {string} name */
    getAttribute(name) { return this.attributes[name] ?? null; }
  }
  const doc = {
    visibilityState: 'visible',
    /** @param {string} type @param {(event: any) => void} callback */
    addEventListener(type, callback) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)?.add(callback);
    },
    /** @param {string} type @param {(event: any) => void} callback */
    removeEventListener(type, callback) { listeners.get(type)?.delete(callback); },
  };
  const browser = {
    Element, document: doc, location: new URL(url), navigator: { webdriver, maxTouchPoints: 1 },
    innerWidth: 390, innerHeight: 844,
    performance: { now: () => now, getEntriesByType: () => [{ loadEventEnd: 650 }] },
    sa_event: /** @type {typeof saEvent | undefined} */ (saEvent),
    requestAnimationFrame(/** @type {FrameRequestCallback} */ cb) { frame = cb; return 1; },
    cancelAnimationFrame() { frame = undefined; },
  };
  vi.stubGlobal('window', browser);
  const ctx = /** @type {Ctx} */ (/** @type {unknown} */ ({
    content: data, i18n, t: i18n.t, world: data.world, pixelPerfect,
    reduced: () => true, visible: [], keepStorage: null,
    game: {
      sceneId: 'lobby', scene: content.scenes.lobby, player: { pos: [300, 280] }, replay: null,
      inspected: new Set(stored.inspected), cards: [...stored.cards], visual: createMotionState(),
    },
    sheet: { showCards: vi.fn(), showLost: vi.fn(), showEgg: vi.fn() },
    getSave: () => stored,
    /** @param {string} id */
    featureData: (id) => stored.ext?.[id],
    /** @param {string} id @param {unknown} value */
    setFeatureData: (id, value) => { stored = { ...stored, ext: { ...stored.ext, [id]: value } }; },
    persist(ext = {}) { stored = { ...stored, ext: { ...stored.ext, ...ext }, inspected: [...ctx.game.inspected], cards: [...ctx.game.cards] }; },
    features: { emit: (/** @type {string} */ hook, /** @type {{ fresh: string[] }} */ data) => {
      if (hook === 'onCards') analytics.onCards?.(ctx, data);
    } },
    replaying: () => Boolean(ctx.game.replay),
    say: vi.fn(), clearFloats: vi.fn(), addFloat: vi.fn(), refreshObjects: vi.fn(), acquireBusy: () => () => {},
  }));
  ctx.markInspected = createActions(ctx).markInspected;
  analytics.init?.(ctx);
  return {
    ctx, browser, Element, saEvent,
    /** @param {string} name */
    events: (name) => saEvent.mock.calls.filter(([event]) => event === name).map(([, fields]) => fields),
    /** @param {string} type @param {Record<string, unknown>} [event] */
    fire(type, event = {}) { for (const callback of listeners.get(type) ?? []) callback({ isTrusted: true, ...event }); },
    /** @param {number} at */
    frame(at) { now = at; frame?.(at); },
    hide(at = now) {
      now = at;
      doc.visibilityState = 'hidden';
      this.fire('visibilitychange');
    },
  };
}

/** 讓開場、過場及衣櫃真正建立控制項，用假時鐘與 Canvas 跑 UI。 */
function setupUi() {
  let now = 0;
  let raf = /** @type {FrameRequestCallback | undefined} */ (undefined);
  const nodes = /** @type {Widget[]} */ ([]);
  const surface = new Proxy({
    measureText: (/** @type {string} */ text) => ({ width: text.length * 8 }),
    getImageData: () => ({ data: new Uint8ClampedArray(0) }),
  }, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) });
  class Widget extends EventTarget {
    className = '';
    id = '';
    dataset = {};
    style = { setProperty() {} };
    classList = { add() {}, remove() {}, toggle() {} };
    childElementCount = 0;
    attributes = new Map();
    /** @param {unknown[]} children */
    append(...children) { this.childElementCount += children.length; }
    replaceChildren() { this.childElementCount = 0; }
    setAttribute(/** @type {string} */ name, /** @type {string} */ value) { this.attributes.set(name, value); }
    focus() {}
    blur() {}
    remove() {}
    getContext() { return surface; }
    getBoundingClientRect() { return { top: 700, bottom: 80 }; }
  }
  const root = new Widget();
  const events = new EventTarget();
  vi.stubGlobal('innerWidth', 1280);
  vi.stubGlobal('innerHeight', 800);
  vi.stubGlobal('document', {
    body: root, getElementById: () => root,
    createElement() { const node = new Widget(); nodes.push(node); return node; },
  });
  vi.stubGlobal('addEventListener', events.addEventListener.bind(events));
  vi.stubGlobal('removeEventListener', events.removeEventListener.bind(events));
  vi.stubGlobal('performance', { now: () => now });
  vi.stubGlobal('requestAnimationFrame', (/** @type {FrameRequestCallback} */ fn) => { raf = fn; return 1; });
  vi.stubGlobal('cancelAnimationFrame', () => { raf = undefined; });
  return {
    nodes,
    setTime(/** @type {number} */ at) { now = at; },
    frame(/** @type {number} */ at) { now = at; raf?.(at); },
  };
}

afterEach(() => {
  for (const mock of captures.splice(0)) {
    for (const [event, fields] of mock.mock.calls) {
      expect(event).toMatch(/^[a-z][a-z0-9_]*$/);
      const rules = content.analytics?.events[event] ?? {};
      expect(Object.hasOwn(content.analytics?.events ?? {}, event)).toBe(true);
      expect(Object.keys(fields).every((name) => Object.hasOwn(rules, name))).toBe(true);
      for (const [name, rule] of Object.entries(rules)) {
        if (typeof rule !== 'string' || !rule.endsWith('?')) expect(Object.hasOwn(fields, name)).toBe(true);
      }
      for (const value of Object.values(fields)) {
        expect(['string', 'boolean']).toContain(typeof value);
        expect(String(value)).not.toContain(NICK);
        expect(String(value)).not.toMatch(/https?:|Efina|private_query|983647/);
      }
    }
  }
  vi.unstubAllGlobals();
  vi.useRealTimers();
  setPrizeRandom();
});

describe('匿名事件的頁面生命週期', () => {
  it('官方 placeholder 可在 latest.js 載入前排隊', () => {
    const index = readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');
    const latest = index.indexOf('https://scripts.simpleanalyticscdn.com/latest.js');
    expect(latest).toBeGreaterThan(index.indexOf('window.sa_event='));
    const code = [...index.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]).join('\n');
    const testWorld = { window: /** @type {any} */ ({}) };
    runInNewContext(code, testWorld);
    testWorld.window.sa_event('probe', { enabled: true });
    testWorld.window.sa_event('next', { enabled: false });
    expect(testWorld.window.sa_event.q).toEqual([['probe', { enabled: true }], ['next', { enabled: false }]]);
  });

  it.each([
    [HOST + '?mute=1', false], [HOST + '?track=0', false], [HOST + '?test=1', false], [HOST + '?edit=1', false],
    [HOST + '?mute=0&mute=1', false], [HOST + '?mute=1&mute=0', false],
    [HOST + '?track=1&track=0', false], [HOST + '?track=0&track=1', false],
    ['http://localhost:8787/', false], ['http://sub.localhost./', false],
    ['http://127.0.0.1:8787/', false], ['http://127.7.0.1/', false], ['http://[::1]:8787/', false],
    ['file:///index.html', false], [HOST, true],
  ])('%s，webdriver=%s 時完全停用', (url, webdriver) => {
    expect(trackingAllowed(new URL(url), webdriver)).toBe(false);
    const page = setup(url, { webdriver });
    expect(page.ctx.track).toBeUndefined();
    page.hide();
    expect(page.saEvent).not.toHaveBeenCalled();
  });

  it('設定開關立即停送，重新開頁及重置遊戲仍保留關閉', () => {
    expect(trackingAllowed(new URL(HOST), false)).toBe(true);
    expect(trackingAllowed(new URL(HOST), false, false)).toBe(false);
    const page = setup();
    const ui = setupUi();
    const { ctx, saEvent } = page;
    analytics.settings?.(ctx, { sections: [], footer: [], focus: null });
    const button = ui.nodes.find((node) => node.attributes.get('role') === 'switch');
    expect(button?.attributes.get('aria-checked')).toBe('true');
    expect(saEvent.mock.calls.length).toBeGreaterThan(0);
    saEvent.mockClear();
    button?.dispatchEvent(new Event('click'));
    expect(button?.attributes.get('aria-checked')).toBe('false');
    ctx.track?.('game_reset');
    ctx.track?.('game_started', { mode: 'new' });
    ctx.track?.('intro_skipped');
    ctx.i18n.setLang('en');
    analytics.onRenderText?.(ctx);
    ctx.markTitleReady?.();
    page.hide();
    expect(saEvent).not.toHaveBeenCalled();
    expect(ctx.getSave().ext?.analytics).toEqual({ enabled: false });
    const reopened = setup(HOST, { save: ctx.getSave() });
    reopened.ctx.setFeatureData('analytics', undefined);
    analytics.onStart?.(reopened.ctx);
    expect(reopened.ctx.getSave().ext?.analytics).toEqual({ enabled: false });
    reopened.ctx.track?.('travel_skipped');
    expect(reopened.saEvent).not.toHaveBeenCalled();
    button?.dispatchEvent(new Event('click'));
    expect(ctx.getSave().ext?.analytics).toBeUndefined();
    ctx.track?.('travel_skipped');
    expect(saEvent).toHaveBeenCalledExactlyOnceWith('travel_skipped', {});
  });

  it('sa_event 缺失、遭擋而拋錯，或非同步失敗時，遊戲操作安全', async () => {
    const { ctx, browser } = setup();
    browser.sa_event = undefined;
    expect(() => ctx.track?.('intro_skipped')).not.toThrow();
    browser.sa_event = vi.fn().mockImplementationOnce(() => { throw new Error('blocked'); }).mockRejectedValueOnce(new Error('blocked'));
    expect(() => ctx.track?.('intro_skipped')).not.toThrow();
    expect(() => ctx.track?.('travel_skipped')).not.toThrow();
    await Promise.resolve();
  });

  it('每次開啟各記一次語言、視窗與載入效能，開始／繼續與切語言只記實際改變', () => {
    const page = setup(HOST, { pixelPerfect: true });
    const { ctx, events } = page;
    analytics.init?.(ctx);
    page.frame(1300); // 瀏覽器 load 已在 650 ms 結束，但標題仍在準備。
    ctx.markTitleReady?.();
    page.hide(1600);
    expect(events('play_summarized')).toEqual([]);
    expect(events('load_perf_measured')).toEqual([{ load: '1s-<2s', fps: 'unknown' }]);
    ctx.track?.('game_started', { mode: 'new', name: NICK, kind: NICK });
    ctx.track?.('game_started', { mode: 'new' });
    ctx.i18n.setLang('en');
    analytics.onRenderText?.(ctx);
    analytics.onRenderText?.(ctx);
    analytics.onStop?.(ctx);
    ctx.track?.('game_started', { mode: 'continue' });
    page.hide(2000);
    expect(events('play_language_detected')).toEqual([{ lang: 'zh-TW' }]);
    expect(events('viewport_measured')).toEqual([{ orientation: 'portrait', pixel_perfect: true, touch: true }]);
    expect(events('language_switched')).toEqual([{ lang: 'en' }]);
    expect(events('game_started')).toEqual([{ mode: 'new', lang: 'zh-TW', kind: 'robot' }, { mode: 'continue', lang: 'en', kind: 'robot' }]);
    expect(events('load_perf_measured')).toHaveLength(1);
  });

  it('FPS 只取遊戲開始後 30 秒，變成小龍只以首次彩蛋表示', () => {
    const page = setup(HOST, { save: emptySave('en', { name: 'Efina', kind: 'ghost' }) });
    page.frame(750);
    page.ctx.markTitleReady?.();
    page.frame(45_000);
    expect(page.events('load_perf_measured')).toEqual([]);
    page.ctx.track?.('game_started', { mode: 'new' });
    expect(dragon.onReady?.(page.ctx)).toBe(true);
    expect(dragon.onReady?.(page.ctx)).toBe(false);
    for (let now = 45_025; now < 75_000; now += 25) page.frame(now);
    expect(page.events('load_perf_measured')).toEqual([]);
    page.frame(75_000);
    page.hide(75_500);
    expect(page.events('load_perf_measured')).toEqual([{ load: '0.5s-<1s', fps: '30-<45' }]);
    expect(page.events('game_started')).toEqual([{ mode: 'new', lang: 'en' }]);
    expect(page.events('egg_found')).toEqual([{ id: 'dragon' }]);
  });

  it.each(['finale', 'hidden'])('謝幕或隱藏先發生時只送一次摘要（%s）', (first) => {
    const page = setup();
    const { ctx, Element, events } = page;
    ctx.track?.('game_started', { mode: 'new' });
    const input = new Element(['input']);
    const canvas = new Element(['#game']);
    page.fire('keydown', { target: input, code: 'KeyW' });
    page.fire('keydown', { code: 'KeyW', repeat: true });
    page.fire('keydown', { code: 'KeyW', isTrusted: false });
    page.fire('keydown', { code: 'KeyW' });
    page.fire('pointerdown', { target: canvas, button: 0, isPrimary: true });
    page.fire('click', { target: canvas, detail: 1 });
    for (const sceneId of ['lobby', 'lobby', 'services']) {
      analytics.onEnterScene?.(ctx, { sceneId, replaying: false, from: 'lobby', reason: 'travel' });
    }
    analytics.tick?.(ctx, { now: 10, dt: 0.032, frozen: false, distance: 1240.72 });
    ctx.setFeatureData('plaza', { run: { done: true, ms: 983647 } });
    ctx.setFeatureData('eggs', { found: ['cat', NICK] });
    if (first === 'hidden') page.hide();
    expect(unlock(ctx, 'finale')).toBe(true);
    page.hide();
    expect(unlock(ctx, 'finale')).toBe(false);
    expect(events('achievement_unlocked')).toEqual([{ id: 'finale', ach: '<25%' }]);
    expect(events('platinum_unlocked')).toEqual([]);
    ctx.track?.('achievement_unlocked', { id: 'platinum', ach: 1 });
    expect(events('platinum_unlocked')).toEqual([{}]);
    expect(events('finale_reached')).toEqual([{ time: '10m-<17m', ach: '<25%', eggs: '<25%' }]);
    expect(events('play_summarized')).toEqual([{ inputs: '1-9', distance: '1k-<3k', rooms: '2-3', end: first }]);
  });

  it.each([4, 17])('全收集與百分比級距跟著內容項數改變（%i 項）', (size) => {
    const data = /** @type {Ctx['content']} */ (structuredClone(content));
    if (!data.eggs || !data.achievements) throw new Error('缺少收集資料');
    data.eggs.list = data.eggs.list.slice(0, size);
    const finale = data.achievements.find(({ id }) => id === 'finale');
    if (!finale) throw new Error('缺少謝幕成就');
    data.achievements = [finale, ...data.achievements.filter(({ id }) => id !== 'finale').slice(0, size - 1)];
    const { ctx, events } = setup(HOST, { data });
    for (const count of [0, Math.ceil(size / 4), Math.ceil(size / 2), size - 1]) {
      ctx.track?.('achievement_unlocked', { id: data.achievements[1].id, ach: count });
      ctx.track?.('finale_reached', { eggs: count, ach: count });
    }
    ctx.setFeatureData('eggs', { found: data.eggs.list.map(({ id }) => id) });
    ctx.track?.('achievement_unlocked', { id: 'finale', ach: size });
    const labels = ['0', '25-<50%', '50-<75%', '75-<100%', 'all'];
    expect(events('achievement_unlocked').map(({ ach }) => ach)).toEqual(labels);
    expect(events('finale_reached').map(({ eggs }) => eggs)).toEqual(labels);
  });

  it('進過山頂神域會計入場景級距，只送級距與結束原因', () => {
    const page = setup();
    page.ctx.track?.('game_started', { mode: 'new' });
    for (const sceneId of Object.keys(content.scenes)) {
      analytics.onEnterScene?.(page.ctx, { sceneId, replaying: false, from: 'lobby', reason: 'travel' });
    }
    page.hide();
    expect(page.events('play_summarized')).toEqual([{ inputs: '0', distance: '<1', rooms: '15+', end: 'hidden' }]);
  });
});

describe('遊玩動作與存檔', () => {
  it('收齊房間最後一張卡才送，舊存檔的房間、彩蛋、成就和小房間無重送', () => {
    const save = {
      ...emptySave('zh-TW', { name: NICK }), scene: 'devroom', cards: ['ev-nextchat'],
      inspected: ['devroom/entered'], ext: { eggs: { found: ['cat'] }, achievements: { finale: 1000 } },
    };
    const { ctx, events } = setup(HOST, { save });
    vi.stubGlobal('document', { getElementById: () => ({ classList: { add: vi.fn() } }) });
    const actions = createActions(ctx);
    eggs.onStart?.(ctx);
    expect(unlock(ctx, 'finale')).toBe(false);
    expect(eggs.onInteract?.(ctx, { id: 'egg-cat', eggId: 'cat', x: 0, y: 0 })).toBe(true);
    devroom.onEnterScene?.(ctx);
    actions.grantCards(['ev-nextchat', 'ev-proddb']);
    expect(events('room_solved')).toEqual([]);
    actions.grantCards(['ev-aug-alarm']);
    actions.grantCards(['ev-aug-alarm']);
    expect(events('room_solved')).toEqual([{ room: 'proddb' }]);
    expect(events('egg_found')).toEqual([]);
    expect(events('devroom_entered')).toEqual([]);
    expect(events('finale_reached')).toEqual([]);
    expect(events('achievement_unlocked')).toEqual([]);
    ctx.track?.('game_reset', { ach: 983647, name: NICK });
    expect(events('game_reset')).toEqual([{ ach: '<25%' }]);
  });

  it('彩蛋與小房間首次到達送一次，販賣機罐子仍能舉起但不算可戴道具', () => {
    const { ctx, events } = setup();
    devroom.onEnterScene?.(ctx);
    devroom.onEnterScene?.(ctx);
    eggs.onStart?.(ctx);
    const vending = sceneEggObjects(content, 'lobby').find((obj) => obj.eggId === 'vending');
    if (!vending) throw new Error('缺少販賣機彩蛋');
    eggs.onInteract?.(ctx, vending);
    eggs.onInteract?.(ctx, vending);
    expect(events('devroom_entered')).toEqual([{}]);
    expect(events('egg_found')).toEqual([{ id: 'vending' }]);
    expect(eggs.snapshot?.(ctx, {})?.eggs.toy).toBe('can');
    ctx.track?.('hat_raised', { id: 'can' });
    ctx.track?.('hat_raised', { id: 'straw' });
    ctx.track?.('hat_raised', { id: 'straw' });
    expect(events('hat_raised')).toEqual([{ id: 'straw' }]);
  });

  it('重播失敗、成功與存檔累計的失敗級距', () => {
    vi.useFakeTimers();
    setupUi();
    const { ctx, events } = setup();
    ctx.showToast = vi.fn();
    const scene = content.scenes.services;
    if (!scene.replay) throw new Error('找不到服務重播');
    ctx.game.sceneId = 'services';
    ctx.game.scene = scene;
    ctx.game.replay = { room: 'services', state: createReplay(scene.replay, { now: 0 }), returnPos: [0, 0], props: [] };
    replay.tick?.(ctx, { now: 100_000, frozen: false });
    replay.tick?.(ctx, { now: 110_000, frozen: false });
    expect(events('replay_failed')).toEqual([{ room: 'services', reason: 'timeout' }]);
    const state = createReplay(scene.replay, { now: 0 });
    const target = state.objects.find((obj) => obj.target);
    if (!target) throw new Error('找不到服務重播目標');
    ctx.setFeatureData('feats', { lost: { services: 3 } });
    ctx.game.replay = { room: 'services', state, returnPos: [0, 0], props: [] };
    for (let hit = 0; hit < (target.maxHp ?? 0); hit++) {
      replay.onInteract?.(ctx, target, { now: hit * HIT_COOLDOWN_MS });
    }
    expect(events('replay_won')).toEqual([{ room: 'services', fails: '2-3' }]);
    ctx.game.cards.push('ev-nextchat');
    const replayAgain = createReplay(scene.replay, { now: 0 });
    const repeatTarget = replayAgain.objects.find((obj) => obj.target);
    if (!repeatTarget) throw new Error('找不到服務重播目標');
    ctx.game.replay = { room: 'services', state: replayAgain, returnPos: [0, 0], props: [] };
    for (let hit = 0; hit < (repeatTarget.maxHp ?? 0); hit++) {
      replay.onInteract?.(ctx, repeatTarget, { now: hit * HIT_COOLDOWN_MS });
    }
    expect(events('replay_won')).toEqual([{ room: 'services', fails: '2-3' }, { room: 'services' }]);
  });

  it('防線蓋完時送排序組合，設定只送改變的選項', () => {
    vi.useFakeTimers();
    const { ctx, events } = setup();
    ctx.showToast = vi.fn();
    toggle(ctx, 'm3');
    toggle(ctx, 'm1');
    expect(events('defense_built')).toEqual([]);
    toggle(ctx, 'm2');
    toggle(ctx, 'm2');
    expect(events('defense_built')).toEqual([{ combo: 'm1-m2-m3' }]);
    setPixelPerfect(ctx, true);
    setPixelPerfect(ctx, true);
    setPixelPerfect(ctx, false);
    setPixelPerfect(ctx, true);
    expect(events('settings_changed')).toEqual([
      { setting: 'pixel_perfect', value: true }, { setting: 'pixel_perfect', value: false },
    ]);
  });

  it('扭蛋卡住最多送一次，扭蛋和抽籤只送該存檔的新獎品', () => {
    const { ctx, events } = setup();
    setPrizeRandom(() => 0);
    stalls.onStart?.(ctx);
    const gacha = /** @type {SceneObject} */ (content.scenes.lobby.objects.find((/** @type {SceneObject} */ { id }) => id === 'gacha'));
    const omikuji = /** @type {SceneObject} */ (content.scenes.plaza.objects.find((/** @type {SceneObject} */ { id }) => id === 'stall-omikuji'));
    ctx.playToy = vi.fn().mockReturnValueOnce(null)
      .mockReturnValueOnce({ index: 3, text: NICK }).mockReturnValueOnce({ index: 3, text: NICK })
      .mockReturnValue({ index: 0, text: NICK });
    stalls.onInteract?.(ctx, gacha, { now: 1000 });
    expect(events('gacha_resolved')).toEqual([]);
    stalls.onInteract?.(ctx, gacha, { now: 3000 });
    stalls.onInteract?.(ctx, gacha, { now: 5000 });
    stalls.onInteract?.(ctx, gacha, { now: 7000 });
    stalls.onInteract?.(ctx, omikuji, { now: 9000 });
    stalls.onInteract?.(ctx, gacha, { now: 11000 });
    stalls.onInteract?.(ctx, omikuji, { now: 13000 });
    expect(events('gacha_resolved')).toEqual([{ result: 'jammed' }, { result: content.prizes?.gacha?.items[0].id }]);
    expect(events('omikuji_drawn')).toEqual([{ result: content.prizes?.omikuji?.items[0].id }]);
    const reopened = setup(HOST, { save: ctx.getSave() });
    stalls.onStart?.(reopened.ctx);
    reopened.ctx.playToy = vi.fn().mockReturnValue({ index: 0, text: NICK });
    stalls.onInteract?.(reopened.ctx, gacha, { now: 1000 });
    stalls.onInteract?.(reopened.ctx, omikuji, { now: 3000 });
    expect(reopened.events('gacha_resolved')).toEqual([]);
    expect(reopened.events('omikuji_drawn')).toEqual([]);
  });

  it('真的吃到謊言才送，重點同一隻及吃到真相都無事件', () => {
    const { ctx, events } = setup();
    /** @type {{ id: string, kind: string }[]} */
    const items = content.lies?.items ?? [];
    const lie = items.find(({ kind }) => kind === 'lie');
    const truth = items.find(({ kind }) => kind === 'truth');
    if (!lie || !truth) throw new Error('缺少謊言或真相');
    for (const [at, snack] of [lie.id, lie.id, truth.id].entries()) {
      lies.onInteract?.(ctx, { snack, id: snack, x: 50, y: 150 }, { now: at });
    }
    expect(events('lie_eaten')).toEqual([{ id: lie.id }]);
  });

  it('在衣櫃真正換上與換回才記 outfit_changed', () => {
    const { ctx, events } = setup(HOST, { save: emptySave('en', { name: 'Efina' }) });
    const ui = setupUi();
    ctx.sheet.showPanel = vi.fn();
    /** @type {{ id: string, kind: string }[]} */
    const extras = content.devroom?.extras ?? [];
    const wardrobe = extras.find((item) => item.kind === 'wardrobe');
    if (!wardrobe) throw new Error('缺少衣櫃');
    openWardrobe(ctx, wardrobe);
    const wear = ui.nodes.find((node) => node.className.includes('dr-ward-wear'));
    if (!wear) throw new Error('缺少換裝按鈕');
    expect(events('outfit_changed')).toEqual([]);
    wear.dispatchEvent(new Event('click'));
    wear.dispatchEvent(new Event('click'));
    expect(events('outfit_changed')).toEqual([{ id: wardrobe.id }, { id: 'default' }]);
  });

  it('只有開場與走地圖過場確實跳過才各送一次', async () => {
    vi.useFakeTimers();
    const { ctx, events } = setup();
    const ui = setupUi();
    const introDone = intro.intro?.(ctx, { fresh: true, save: ctx.getSave() });
    const introLayer = ui.nodes.find((node) => node.id === 'intro');
    if (!introLayer) throw new Error('缺少開場畫面');
    introLayer.dispatchEvent(new Event('click'));
    expect(events('intro_skipped')).toEqual([]);
    ui.setTime(400);
    introLayer.dispatchEvent(new Event('click'));
    introLayer.dispatchEvent(new Event('click'));
    await introDone;
    ui.frame(600);
    expect(events('intro_skipped')).toEqual([{}]);

    const swap = vi.fn();
    const travelDone = travelmap.transition?.(ctx, { from: 'lobby', to: 'services', pos: [0, 0], swap });
    const skip = ui.nodes.find((node) => node.className.includes('tm-skip'));
    if (!skip) throw new Error('缺少過場的跳過按鈕');
    expect(events('travel_skipped')).toEqual([]);
    ui.setTime(1000);
    skip.dispatchEvent(new Event('click'));
    skip.dispatchEvent(new Event('click'));
    expect(events('travel_skipped')).toEqual([{}]);
    expect(swap).toHaveBeenCalledTimes(1);
    vi.runAllTimers();
    await travelDone;
  });
});

/** @param {Ctx['content']} data */
function repeatedEvents(data) {
  return {
    gacha_resolved: [{ result: 'jammed' }, { result: data.prizes?.gacha?.items[0].id }],
    omikuji_drawn: data.prizes?.omikuji?.items.slice(0, 2).map(({ id }) => ({ result: id })),
    hat_raised: data.eggs?.items.slice(0, 2).map(({ id }) => ({ id })),
    jukebox_played: data.devroom?.jukebox?.groups.flatMap(({ tracks }) => tracks).slice(0, 2).map(({ id }) => ({ track: id })),
    outfit_changed: [{ id: 'wardrobe' }, { id: 'default' }],
    source_opened: [{ card: 'ev-nextchat', type: 'original' }, { card: 'ev-nextchat', type: 'wayback' }],
    settings_changed: [{ setting: 'music_muted', value: true }, { setting: 'sfx_muted', value: true }],
    language_switched: [{ lang: 'en' }, { lang: 'zh-TW' }],
  };
}

describe('證據來源與資料白名單', () => {
  it('八種容易重送的事件依送出的欄位去重，並各自套用每頁上限', () => {
    const data = /** @type {Ctx['content']} */ (structuredClone(content));
    const specs = repeatedEvents(data);
    if (!data.analytics) throw new Error('缺少統計設定');
    const entries = Object.entries(specs);
    expect(Object.keys(data.analytics.pageLimits).sort()).toEqual(Object.keys(specs).sort());
    const page = setup();
    for (const [event, pair] of entries) {
      if (!pair || pair.length !== 2) throw new Error('缺少測試選項');
      for (const options of pair) {
        page.ctx.track?.(event, { ...options, extra: 983647 });
        page.ctx.track?.(event, { extra: NICK, ...options });
      }
      expect(page.events(event)).toEqual(pair);
      data.analytics.pageLimits[event] = 1;
    }
    const limited = setup(HOST, { data });
    for (const [event, pair] of entries) {
      if (!pair) throw new Error('缺少測試選項');
      limited.ctx.track?.(event, { invalid: NICK });
      limited.ctx.track?.(event, pair[0]);
      limited.ctx.track?.(event, pair[0]);
      limited.ctx.track?.(event, pair[1]);
      expect(limited.events(event)).toEqual([pair[0]]);
    }
  });

  it('原文及 Wayback 由證據卡連結辨識，網址、旁邊連結與偽造來源都不送', () => {
    const { Element, fire, events } = setup();
    const card = 'ev-nextchat';
    const source = content.sources[content.cards[card].sources[0]];
    const article = new Element(['.ev-card'], { 'data-card': card });
    for (const [href, button, type] of [[source.url, 0, 'click'], [source.archive, 1, 'auxclick'], [source.url + '?private_query=' + NICK, 0, 'click']]) {
      const anchor = new Element(['.ev-card[data-card] .ev-sources a[href]'], { href: String(href) });
      anchor.parent = article;
      fire(String(type), { target: anchor, button, detail: 1 });
    }
    fire('click', { target: new Element(['a[href]'], { href: source.url }), detail: 1 });
    expect(events('source_opened')).toEqual([{ card, type: 'original' }, { card, type: 'wayback' }]);
  });

  it('點唱機只在成功播第一段時記錄，靜音和按停都不算', async () => {
    const { ctx, events } = setup();
    const track = content.devroom?.jukebox?.groups[0].tracks[0];
    if (!track) throw new Error('點唱機缺曲目');
    const playFile = vi.fn()
      .mockReturnValueOnce({ stop: vi.fn(), ready: Promise.resolve(false) })
      .mockReturnValue({ stop: vi.fn(), ready: Promise.resolve(true) });
    const box = createJukebox({ playFile, hold: vi.fn(), release: vi.fn() }, {
      onPlay: (id) => ctx.track?.('jukebox_played', { track: id }),
    });
    box.toggle(track);
    await Promise.resolve();
    expect(events('jukebox_played')).toEqual([]);
    box.toggle(track);
    await Promise.resolve();
    box.toggle(track);
    expect(events('jukebox_played')).toEqual([{ track: track.id }]);
  });

  it('只接受允許的事件、固定 id 和選項；多餘欄位全部丟棄', () => {
    const { ctx, events, saEvent } = setup();
    const track = ctx.track;
    if (!track) throw new Error('匿名統計尚未啟用');
    saEvent.mockClear();
    const lie = content.lies?.items.find((/** @type {{kind: string}} */ { kind }) => kind === 'lie');
    const truth = content.lies?.items.find((/** @type {{kind: string}} */ { kind }) => kind === 'truth');
    track('lie_eaten', { id: lie?.id, pos: [123, 256], name: NICK });
    track('lie_eaten', { id: truth?.id });
    track('outfit_changed', { id: 'wardrobe', nickname: NICK });
    track('outfit_changed', { id: 'default' });
    track('intro_skipped', { text: NICK });
    track('travel_skipped', { timestamp: 983647 });
    track('settings_changed', { setting: 'effects', value: NICK });
    track('settings_changed', { setting: 'pixel_perfect', value: 'true' });
    track('settings_changed', { setting: 'volume', value: 0.42 });
    track('egg_found', { id: NICK });
    track('replay_failed', { room: 'lobby', reason: 'caught' });
    track('replay_failed', { room: 'proddb', reason: 'caught' });
    track('defense_built', { combo: ['m1', 'm2', NICK] });
    track('audio_state');
    track('js_error', { message: NICK });
    track('constructor');
    expect(saEvent).toHaveBeenCalledTimes(6);
    expect(events('lie_eaten')).toEqual([{ id: lie?.id }]);
    expect(events('outfit_changed')).toEqual([{ id: 'wardrobe' }, { id: 'default' }]);
    expect(events('intro_skipped')).toEqual([{}]);
    expect(events('travel_skipped')).toEqual([{}]);
    expect(events('replay_failed')).toEqual([{ room: 'proddb', reason: 'caught' }]);
  });
});
