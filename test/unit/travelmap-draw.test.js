// @ts-check
// 走地圖過場的畫面記錄：用假的 DOM 與記錄畫布呼叫的假 2D context，把整段過場一幀一幀播完，
// 記下每一幀的畫布呼叫、名牌與站名的 DOM、snapshot 與跳過的記錄，算成雜湊。
// 改寫 features/travelmap.js 的內部結構時，這些雜湊要完全不變（畫面沒有任何差異）。
// 真的要改畫法時，先用 e2e 截圖確認新畫面，再把下面的雜湊換成新的。
/** @import { Ctx } from '../../types/ctx' */
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import { musicCues } from '../../public/js/game/features/music.js';
import travelmap from '../../public/js/game/features/travelmap.js';
import { routeLayout, routeOf, routeTrack, seenKey, travelConfig, travelPlan, travelTimeline } from '../../public/js/game/travelmap.js';
import { canvasLog } from '../helpers/canvas-log.js';
import { content, dicts } from '../helpers/content.js';

/** @typedef {(event?: unknown) => void} Listener */
/**
 * 一筆記錄：每幀的畫面狀態，或一次按鍵的結果。
 * @typedef {{ label: string, clock?: number, calls?: unknown[], thumb?: unknown[], dom?: unknown, snap?: unknown, swaps?: number[],
 *   tracked?: string[], win?: Record<string, number>, prevented?: boolean, stopped?: boolean }} Rec
 */
/** @typedef {{ from: string, to: string, w: number, h: number, dpr: number, reduced?: boolean, inspected?: string[], cards?: string[],
 *   step?: number, events?: { at: number, do: string }[] }} Scene */

/** @param {unknown} value */
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);

/** 只做過場用得到的部分：class、style、文字、屬性、子節點、監聽、量位置。 */
class FakeEl {
  /** @param {string} tag */
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.id = '';
    this.className = '';
    this.hidden = false;
    this.type = '';
    this.title = '';
    this.width = 300;
    this.height = 150;
    /** @type {FakeEl[]} */
    this.children = [];
    /** @type {Record<string, string>} */
    this.attrs = {};
    /** @type {Record<string, Listener[]>} */
    this.listeners = {};
    this._text = '';
    /** @type {Record<string | symbol, unknown>} */
    const styles = {};
    this.style = new Proxy(styles, {
      get: (obj, key) => (key === 'setProperty' ? (/** @type {string} */ name, /** @type {unknown} */ value) => { obj[name] = value; } : obj[key]),
      set: (obj, key, value) => { obj[key] = value; return true; },
    });
    /** @type {() => string[]} */
    const classes = () => this.className.split(' ').filter(Boolean);
    this.classList = {
      add: (/** @type {string[]} */ ...names) => { this.className = [...new Set([...classes(), ...names])].join(' '); },
      remove: (/** @type {string[]} */ ...names) => { this.className = classes().filter((c) => !names.includes(c)).join(' '); },
      toggle: (/** @type {string} */ name, /** @type {boolean | undefined} */ on) => {
        const has = classes().includes(name);
        const want = on ?? !has;
        if (want && !has) this.classList.add(name);
        if (!want && has) this.classList.remove(name);
        return want;
      },
      contains: (/** @type {string} */ name) => classes().includes(name),
    };
    /** @type {ReturnType<typeof canvasLog> | null} */
    this.ctx = null;
  }
  /** @returns {string} */
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  /** @param {unknown} value */
  set textContent(value) { this.children = []; this._text = String(value); }
  get childElementCount() { return this.children.length; }
  /** @param {FakeEl[]} nodes */
  append(...nodes) { this.children.push(...nodes); }
  /** @param {FakeEl[]} nodes */
  replaceChildren(...nodes) { this.children = [...nodes]; }
  /** @param {string} name @param {unknown} value */
  setAttribute(name, value) { this.attrs[name] = String(value); }
  /** @param {string} type @param {Listener} fn */
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  /** @param {string} type @param {Listener} fn */
  removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] ?? []).filter((f) => f !== fn); }
  getContext() { return (this.ctx ??= canvasLog(this.width)).g; }
  /** 上次拿走之後新增的畫布呼叫。 */
  takeLog() { return this.ctx ? this.ctx.log.splice(0) : []; }
  getBoundingClientRect() {
    // 上面的標題列高 40，下面的名牌高 120（以視窗高算）
    if (this.className.includes('tm-head')) return { top: 0, bottom: 40 };
    if (this.className.includes('tm-plate')) return { top: globalThis.innerHeight - 120, bottom: globalThis.innerHeight };
    return { top: 0, bottom: 0 };
  }
  /** 只記會影響畫面的狀態。 */
  /** @returns {unknown} */
  dump() {
    return {
      tag: this.tagName, id: this.id, cls: this.className, hidden: this.hidden, text: this._text, title: this.title,
      size: this.tagName === 'CANVAS' ? [this.width, this.height] : undefined,
      style: { ...this.style }, attrs: { ...this.attrs },
      listeners: Object.fromEntries(Object.entries(this.listeners).map(([k, v]) => [k, v.length])),
      children: this.children.map((c) => c.dump()),
    };
  }
}

const app = new FakeEl('div');
/** 視窗層的監聽與下一幀。 */
const win = { listeners: /** @type {Record<string, Listener[]>} */ ({}), frame: /** @type {((now: number) => void) | null} */ (null), clock: 0 };

/** 假的 sprites：角色與房間背景都回傳看得出是誰的假圖。 */
const sprites = {
  charFrame: (/** @type {string} */ kind, /** @type {unknown} */ hue, /** @type {{ moving: boolean, now: number }} */ { moving, now }) => ({ img: { char: kind, hue, moving, at: Math.floor(now / 100) }, sx: 0, sy: 0, sw: 16, sh: 24 }),
  image: (/** @type {string} */ bg) => ({ bg }),
  frame: () => null,
};

/**
 * 過場要用的 ctx：真的內容與字典、假的 sprites，記下 track 的事件。
 * @param {{ inspected?: string[], cards?: string[], reduced?: boolean }} [opts]
 */
function makeCtx({ inspected = [], cards = [], reduced = false } = {}) {
  const i18n = createI18n(dicts, 'zh-TW');
  /** @type {string[]} */
  const tracked = [];
  const ctx = {
    content, i18n, t: i18n.t, world: content.world, sprites, reduced: () => reduced,
    game: { cards: [...cards], inspected: new Set(inspected) },
    getSave: () => ({ kind: 'detective' }),
    track: (/** @type {string} */ name) => tracked.push(name),
  };
  return { ctx: /** @type {Ctx} */ (/** @type {unknown} */ (ctx)), tracked };
}

/**
 * 過場中途的一個動作：轉向（視窗寬高對調）、點一下地圖、按跳過鈕，或按一個鍵（記下有沒有被攔下來）。
 * @param {string} what @param {{ w: number, h: number }} scene @param {FakeEl} view @param {Rec[]} records
 */
function fire(what, scene, view, records) {
  if (what === 'resize') {
    globalThis.innerWidth = scene.h;
    globalThis.innerHeight = scene.w;
    for (const fn of win.listeners.resize ?? []) fn();
  } else if (what === 'pointer') {
    for (const fn of view.listeners.pointerdown ?? []) fn({ preventDefault() {} });
  } else if (what === 'button') {
    for (const fn of view.children[2].children[1].listeners.click ?? []) fn();
  } else {
    const key = { code: what, key: what === 'Space' ? ' ' : what, repeat: false, ctrlKey: false, metaKey: false, altKey: false };
    let stopped = false;
    let prevented = false;
    for (const fn of win.listeners.keydown ?? []) {
      fn({ ...key, preventDefault() { prevented = true; }, stopImmediatePropagation() { stopped = true; } });
    }
    records.push({ label: `key ${what}`, prevented, stopped });
  }
}

/**
 * 播一場過場，每 step 毫秒一幀，回傳整段的記錄。events 的 at 是從過場開始算的毫秒。

 * @param {Scene} scene
 * @returns {Promise<Rec[]>}
 */
async function playScene(scene) {
  globalThis.innerWidth = scene.w;
  globalThis.innerHeight = scene.h;
  globalThis.devicePixelRatio = scene.dpr;
  win.clock = 1000;
  const { ctx, tracked } = makeCtx(scene);
  /** @type {Rec[]} */
  const records = [];
  /** @type {number[]} */
  const swaps = [];
  const info = { from: scene.from, to: scene.to, pos: /** @type {[number, number]} */ ([0, 0]), swap: () => swaps.push(win.clock - 1000) };
  const done = travelmap.transition(ctx, info);
  const view = app.children[0];
  const canvas = view.children[0];
  const thumb = view.children[3].children[0];
  /** @param {string} label */
  const take = (label) => {
    records.push({
      label, clock: win.clock, calls: canvas.takeLog(), thumb: thumb.takeLog(), dom: view.dump(),
      snap: travelmap.snapshot(ctx, {}).travelmap, swaps: [...swaps], tracked: [...tracked],
      win: Object.fromEntries(Object.entries(win.listeners).map(([k, v]) => [k, v.length])),
    });
  };
  take('start');
  const events = [...(scene.events ?? [])];
  for (let n = 0; win.frame && n < 2000; n++) {
    win.clock += scene.step ?? 40;
    for (const event of events.filter((e) => e.at <= win.clock - 1000)) {
      events.splice(events.indexOf(event), 1);
      fire(event.do, scene, view, records);
    }
    const tick = win.frame;
    win.frame = null;
    tick(win.clock);
    take('frame');
  }
  await done;
  take('end');
  return records;
}

const DESKTOP = { w: 1280, h: 800, dpr: 1 };
const PHONE = { w: 390, h: 844, dpr: 3 };
const route = routeOf(content);
/** @param {string[]} rooms */
const seen = (...rooms) => rooms.map((room) => seenKey(room));

/** 場面與拆開前記下的雜湊。 */
/** @type {Record<string, { scene: Partial<Scene> & Pick<Scene, 'from' | 'to' | 'w' | 'h' | 'dpr'>, hash: string }>} */
const SCENES = {
  '完整版：大廳 → 第一站（桌機）': { scene: { from: 'lobby', to: route[1], ...DESKTOP }, hash: 'eab923007f2478c7' },
  '很短的：往回走六站，目的地去過（桌機，中途按空白鍵跳過）': {
    scene: { from: route[8], to: route[2], ...DESKTOP, inspected: seen(route[2], route[3], route[5]), events: [{ at: 900, do: 'Space' }] },
    hash: 'fa26b10aa79c2d4c',
  },
  '很短的：往前走四站，目的地去過（桌機，點一下跳過）': {
    scene: { from: 'lobby', to: route[4], ...DESKTOP, inspected: seen(route[4]), step: 25, events: [{ at: 400, do: 'pointer' }] },
    hash: 'b0ace8b3e692b1fc',
  },
  '完整版：直式手機（中途轉橫、按跳過鈕）': {
    scene: { from: 'lobby', to: route[5], ...PHONE, step: 60, events: [{ at: 600, do: 'resize' }, { at: 1500, do: 'button' }] },
    hash: '775b4fcba2c09be4',
  },
  '靜止的地圖卡：桌機': { scene: { from: 'lobby', to: route[3], ...DESKTOP, reduced: true }, hash: '4355db8ba6a3f01b' },
  '靜止的地圖卡：直式手機往回走，按任意鍵繼續': {
    scene: { from: route[7], to: route[4], ...PHONE, reduced: true, inspected: seen(route[4]), events: [{ at: 800, do: 'Tab' }, { at: 900, do: 'KeyA' }] },
    hash: 'c64d2211795d162e',
  },
};

describe('走地圖過場的畫面記錄', () => {
  beforeAll(() => {
    vi.stubGlobal('document', { createElement: (/** @type {string} */ tag) => new FakeEl(tag), getElementById: (/** @type {string} */ id) => (id === 'app' ? app : null) });
    vi.stubGlobal('requestAnimationFrame', (/** @type {(now: number) => void} */ fn) => { win.frame = fn; return 1; });
    vi.stubGlobal('cancelAnimationFrame', () => { win.frame = null; });
    vi.stubGlobal('addEventListener', (/** @type {string} */ type, /** @type {Listener} */ fn) => { (win.listeners[type] ??= []).push(fn); });
    vi.stubGlobal('removeEventListener', (/** @type {string} */ type, /** @type {Listener} */ fn) => { win.listeners[type] = (win.listeners[type] ?? []).filter((/** @type {Listener} */ f) => f !== fn); });
    vi.spyOn(performance, 'now').mockImplementation(() => win.clock);
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  for (const [name, { scene, hash: expected }] of Object.entries(SCENES)) {
    it(name, async () => {
      const records = await playScene(scene);
      const frames = records.filter((r) => r.label === 'frame');
      expect(frames.length).toBeGreaterThan(5);
      // 每一幀都有畫東西；播完收掉，監聽都拆了
      expect(frames.every((r) => (r.calls?.length ?? 0) > 0)).toBe(true);
      expect(records.at(-1)?.snap).toBeNull();
      expect(records.at(-1)?.win).toEqual({ keydown: 0, resize: 0 });
      expect(hash(records)).toBe(expected);
    });
  }

  it('播完就把全螢幕的畫布縮成 0×0（釋放記憶體），下一次播時照視窗重新設大小', async () => {
    /** @param {Rec | undefined} rec */
    const size = (rec) => /** @type {any} */ (rec?.dom)?.children[0].size;
    const first = await playScene({ from: 'lobby', to: route[1], ...DESKTOP });
    expect(size(first.at(-1))).toEqual([0, 0]);
    const second = await playScene({ from: 'lobby', to: route[5], ...PHONE, step: 60 });
    expect(size(second[0])).toEqual([PHONE.w * PHONE.dpr, PHONE.h * PHONE.dpr]);
    expect(size(second.at(-3))).toEqual([PHONE.w * PHONE.dpr, PHONE.h * PHONE.dpr]); // 最後一幀（收掉）之前一直是全螢幕
    expect(size(second.at(-1))).toEqual([0, 0]);
  });
});

describe('地圖的版面記錄', () => {
  it('各種站數與寬度排出來的點、曲線、站名位置不變', () => {
    const all = [];
    for (const viewW of [120, 195, 260, 299, 300, 320, 400, 512, 640, 800, 960, 1280]) {
      for (let count = 0; count <= 15; count++) {
        const layout = routeLayout(count, viewW);
        const track = routeTrack(layout);
        all.push({ viewW, count, layout, nodeAt: track.nodeAt, length: track.total, mid: track.at(track.total / 2) });
      }
    }
    expect(hash(all)).toBe('6d9d605b39fc5a57');
  });
});

describe('過場的 watchdog', () => {
  beforeAll(() => {
    vi.stubGlobal('document', { createElement: (/** @type {string} */ tag) => new FakeEl(tag), getElementById: (/** @type {string} */ id) => (id === 'app' ? app : null) });
    vi.stubGlobal('requestAnimationFrame', (/** @type {(now: number) => void} */ fn) => { win.frame = fn; return 1; });
    vi.stubGlobal('cancelAnimationFrame', () => { win.frame = null; });
    vi.stubGlobal('addEventListener', (/** @type {string} */ type, /** @type {Listener} */ fn) => { (win.listeners[type] ??= []).push(fn); });
    vi.stubGlobal('removeEventListener', (/** @type {string} */ type, /** @type {Listener} */ fn) => { win.listeners[type] = (win.listeners[type] ?? []).filter((/** @type {Listener} */ f) => f !== fn); });
    vi.spyOn(performance, 'now').mockImplementation(() => win.clock);
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('分頁藏起來、不再送幀時，時間表長度加 1.5 秒後照樣收掉並放開音樂', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      globalThis.innerWidth = DESKTOP.w;
      globalThis.innerHeight = DESKTOP.h;
      globalThis.devicePixelRatio = DESKTOP.dpr;
      win.clock = 1000;
      win.frame = null;
      /** @type {string[]} */
      const calls = [];
      vi.spyOn(musicCues, 'hold').mockImplementation((/** @type {string} */ name) => { calls.push(`hold ${name}`); });
      vi.spyOn(musicCues, 'release').mockImplementation((/** @type {string} */ name) => { calls.push(`release ${name}`); });
      vi.spyOn(musicCues, 'play').mockImplementation((/** @type {string} */ name) => { calls.push(`play ${name}`); return { stop() {}, playing: true, ready: Promise.resolve(true) }; });
      const { ctx } = makeCtx();
      const to = route[5];
      const plan = travelPlan(content, 'lobby', to, {});
      const total = travelTimeline('full', plan.hops, travelConfig(content)).total;
      let settled = false;
      const done = travelmap.transition(ctx, { from: 'lobby', to, pos: [0, 0], swap: () => {} }).then(() => { settled = true; });

      // 一幀都沒送：地圖還在，監聽還在，音樂被背景音樂讓出
      expect(travelmap.snapshot(ctx, {}).travelmap).not.toBeNull();
      expect(win.listeners.keydown).toHaveLength(1);
      expect(win.listeners.resize).toHaveLength(1);
      expect(calls).toEqual(['hold travelmap']);

      // 還差 1 毫秒：不能提早收
      await vi.advanceTimersByTimeAsync(total + 1500 - 1);
      expect(settled).toBe(false);
      expect(calls).toEqual(['hold travelmap']);
      expect(win.listeners.keydown).toHaveLength(1);

      // 時間到：收掉、監聽拆掉、Promise 結束、音樂放開
      await vi.advanceTimersByTimeAsync(1);
      await done;
      expect(settled).toBe(true);
      expect(travelmap.snapshot(ctx, {}).travelmap).toBeNull();
      expect(win.listeners.keydown).toHaveLength(0);
      expect(win.listeners.resize).toHaveLength(0);
      expect(win.frame).toBeNull();
      expect(app.children[0].hidden).toBe(true);
      expect(calls).toEqual(['hold travelmap', 'release travelmap']);
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
      vi.spyOn(performance, 'now').mockImplementation(() => win.clock);
    }
  });
});
