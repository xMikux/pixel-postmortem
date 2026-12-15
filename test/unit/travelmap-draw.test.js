// @ts-check
// 走地圖過場：逐幀檢查角色、路線、名牌、跳過與收尾。
/** @import { Ctx } from '../../types/ctx' */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import { COLUMN_BELOW, routeLayout, routeOf, routeTrack, seenKey, travelConfig, travelPlan, travelTimeline } from '../../public/js/game/travelmap.js';
import { fakeCanvas } from '../helpers/fake-canvas.js';
import { fakeDocument } from '../helpers/dom-tree.js';
import { content, dicts } from '../helpers/content.js';

/** @typedef {(event?: unknown) => void} Listener */
/** @typedef {{ key: string, prevented: boolean, stopped: boolean }} KeyResult */
/** @typedef {{ from: string, to: string, w: number, h: number, dpr: number, reduced?: boolean, inspected?: string[], cards?: string[],
 *   step?: number, events?: { at: number, do: string }[] }} Scene */

/** @type {typeof import('../../public/js/game/features/travelmap.js').default} */
let travelmap;
/** @type {typeof import('../../public/js/game/features/music.js').musicCues} */
let musicCues;
/** @type {any} */
let app;

beforeEach(async () => {
  // 過場在模組內重用畫布與標題。每個測試用新頁面，單一測試仍可連播。
  vi.resetModules();
  ({ default: travelmap } = await import('../../public/js/game/features/travelmap.js'));
  ({ musicCues } = await import('../../public/js/game/features/music.js'));
  const doc = fakeDocument();
  const create = doc.createElement;
  doc.createElement = (tag) => {
    const node = create(tag);
    node.getBoundingClientRect = () => {
      if (node.classList.contains('tm-head')) return { top: 0, bottom: 40 };
      if (node.classList.contains('tm-plate')) return { top: innerHeight - 120, bottom: innerHeight };
      return { top: 0, bottom: 0 };
    };
    if (tag === 'canvas') {
      node.width = 300;
      node.height = 150;
      node.calls = [];
      node.context = fakeCanvas({ canvas: node, log: node.calls }).g;
    }
    return node;
  };
  app = doc.createElement('div');
  app.id = 'app';
  doc.body.append(app);
  win.listeners = {};
  win.frame = null;
  vi.stubGlobal('document', doc);
  vi.stubGlobal('requestAnimationFrame', (/** @type {(now: number) => void} */ fn) => { win.frame = fn; return 1; });
  vi.stubGlobal('cancelAnimationFrame', () => { win.frame = null; });
  vi.stubGlobal('addEventListener', (/** @type {string} */ type, /** @type {Listener} */ fn) => { (win.listeners[type] ??= []).push(fn); });
  vi.stubGlobal('removeEventListener', (/** @type {string} */ type, /** @type {Listener} */ fn) => { win.listeners[type] = (win.listeners[type] ?? []).filter((f) => f !== fn); });
  vi.spyOn(performance, 'now').mockImplementation(() => win.clock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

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
 * @param {string} what @param {{ w: number, h: number }} scene @param {any} view @param {KeyResult[]} keys
 */
function fire(what, scene, view, keys) {
  if (what === 'resize') {
    vi.stubGlobal('innerWidth', scene.h);
    vi.stubGlobal('innerHeight', scene.w);
    for (const fn of win.listeners.resize ?? []) fn();
  } else if (what === 'pointer') {
    view.fire('pointerdown');
  } else if (what === 'button') {
    view.querySelector('.tm-skip').click();
  } else {
    const key = { code: what, key: what === 'Space' ? ' ' : what, repeat: false, ctrlKey: false, metaKey: false, altKey: false };
    let stopped = false;
    let prevented = false;
    for (const fn of win.listeners.keydown ?? []) {
      fn({ ...key, preventDefault() { prevented = true; }, stopImmediatePropagation() { stopped = true; } });
    }
    keys.push({ key: what, prevented, stopped });
  }
}

/**
 * 播一場過場，每 step 毫秒一幀，回傳整段的記錄。events 的 at 是從過場開始算的毫秒。

 * @param {Scene} scene
 */
async function playScene(scene) {
  vi.stubGlobal('innerWidth', scene.w);
  vi.stubGlobal('innerHeight', scene.h);
  vi.stubGlobal('devicePixelRatio', scene.dpr);
  win.clock = 1000;
  const { ctx, tracked } = makeCtx(scene);
  /** @type {KeyResult[]} */
  const keys = [];
  const frames = [];
  /** @type {number[]} */
  const swaps = [];
  const info = { from: scene.from, to: scene.to, pos: /** @type {[number, number]} */ ([0, 0]), swap: () => swaps.push(win.clock - 1000) };
  const done = travelmap.transition(ctx, info);
  const view = app.children[0];
  const canvas = view.querySelector('.tm-canvas');
  const thumb = view.querySelector('canvas.tm-thumb');
  const initial = {
    size: [canvas.width, canvas.height], title: view.querySelector('.tm-title').textContent,
    labelCount: view.querySelectorAll('.tm-label').length,
    sourceHidden: view.querySelector('.tm-from').hidden, progressHidden: view.querySelector('.tm-bar').hidden,
    actionLabel: view.querySelector('.tm-skip').getAttribute('aria-label'),
    thumbnail: thumb?.calls.find((/** @type {any[]} */ call) => call[0] === 'drawImage')?.[1],
    state: travelmap.snapshot(ctx, {}).travelmap,
  };
  const events = [...(scene.events ?? [])];
  for (let n = 0; win.frame && n < 2000; n++) {
    win.clock += scene.step ?? 40;
    for (const event of events.filter((e) => e.at <= win.clock - 1000)) {
      events.splice(events.indexOf(event), 1);
      fire(event.do, scene, view, keys);
    }
    const tick = win.frame;
    win.frame = null;
    tick(win.clock);
    const calls = /** @type {any[][]} */ (canvas.calls.splice(0));
    frames.push({
      size: [canvas.width, canvas.height],
      alpha: Number(view.style.opacity),
      paintedBackground: calls.some(([method, x, y, w, h]) => method === 'fillRect' && x === 0 && y === 0 && w > 0 && h > 0 && (w === canvas.width || view.hidden)),
      walker: calls.find(([method, image]) => method === 'drawImage' && image?.char)?.slice(1),
      progress: view.querySelector('.tm-bar i').style.transform,
      mapTransform: view.querySelector('.tm-labels').style.transform,
    });
  }
  await done;
  return { initial, frames, keys, tracked, swaps, view, canvas, ctx };
}

const DESKTOP = { w: 1280, h: 800, dpr: 1 };
const PHONE = { w: 390, h: 844, dpr: 3 };
const route = routeOf(content);
/** @param {string[]} rooms */
const seen = (...rooms) => rooms.map((room) => seenKey(room));

/** @type {Record<string, { scene: Partial<Scene> & Pick<Scene, 'from' | 'to' | 'w' | 'h' | 'dpr'> }>} */
const SCENES = {
  '完整版：大廳 → 第一站（桌機）': { scene: { from: 'lobby', to: route[1], ...DESKTOP } },
  '很短的：往回走六站，目的地去過（桌機，中途按空白鍵跳過）': {
    scene: { from: route[8], to: route[2], ...DESKTOP, inspected: seen(route[2], route[3], route[5]), events: [{ at: 900, do: 'Space' }] },
  },
  '很短的：往前走四站，目的地去過（桌機，點一下跳過）': {
    scene: { from: 'lobby', to: route[4], ...DESKTOP, inspected: seen(route[4]), step: 25, events: [{ at: 400, do: 'pointer' }] },
  },
  '完整版：直式手機（中途轉橫、按跳過鈕）': {
    scene: { from: 'lobby', to: route[5], ...PHONE, step: 60, events: [{ at: 600, do: 'resize' }, { at: 1500, do: 'button' }] },
  },
  '靜止的地圖卡：桌機': { scene: { from: 'lobby', to: route[3], ...DESKTOP, reduced: true } },
  '靜止的地圖卡：直式手機往回走，按任意鍵繼續': {
    scene: { from: route[7], to: route[4], ...PHONE, reduced: true, inspected: seen(route[4]), events: [{ at: 800, do: 'Tab' }, { at: 900, do: 'KeyA' }] },
  },
};

describe('走地圖過場的畫面與操作', () => {
  for (const [name, { scene }] of Object.entries(SCENES)) {
    it(name, async () => {
      const { initial, frames, keys, tracked, swaps, view, canvas, ctx } = await playScene(scene);
      expect(initial.size).toEqual([scene.w * scene.dpr, scene.h * scene.dpr]);
      expect(initial.title).toBe(ctx.t(content.scenes[scene.to].name));
      expect(initial.labelCount).toBe(route.length);
      expect(initial.thumbnail).toEqual({ bg: content.scenes[scene.to].bg });
      expect(initial.state).toMatchObject({ from: scene.from, to: scene.to, still: Boolean(scene.reduced), skipped: false });
      expect(initial.state?.mode).toBe(scene.inspected?.includes(seenKey(scene.to)) ? 'quick' : 'full');
      expect(initial.sourceHidden).toBe(!scene.reduced);
      expect(initial.progressHidden).toBe(Boolean(scene.reduced));
      expect(initial.actionLabel).toBe(ctx.t(scene.reduced ? 'travelmap.continueHint' : 'travelmap.skipHint'));
      expect(frames.length).toBeGreaterThan(5);
      expect(frames.every((f) => f.paintedBackground && f.walker && Number.isFinite(f.alpha))).toBe(true);
      const moving = new Set(frames.map((f) => JSON.stringify(f.walker)));
      if (scene.reduced) {
        expect(moving.size).toBe(1);
        expect(new Set(frames.map((f) => f.mapTransform)).size).toBe(1);
        expect(view.querySelectorAll('.tm-mark')).toHaveLength(2);
      } else {
        expect(moving.size).toBeGreaterThan(1);
        expect(new Set(frames.map((f) => f.progress)).size).toBeGreaterThan(1);
      }
      if (scene.events?.some(({ do: action }) => action === 'resize')) {
        expect(frames.some(({ size }) => size[0] === scene.h * scene.dpr && size[1] === scene.w * scene.dpr)).toBe(true);
      }
      for (const event of keys) {
        expect(event.stopped).toBe(event.key !== 'Tab');
        expect(event.prevented).toBe(event.key !== 'Tab');
      }
      expect(tracked).toEqual(scene.events?.length ? ['travel_skipped'] : []);
      expect(swaps).toHaveLength(1);
      expect(view.hidden).toBe(true);
      expect([canvas.width, canvas.height]).toEqual([0, 0]);
      expect(view.listeners.pointerdown).toHaveLength(0);
      expect(view.querySelector('.tm-skip').listeners.click).toHaveLength(0);
      expect(travelmap.snapshot(ctx, {}).travelmap).toBeNull();
      expect(win.listeners.keydown).toHaveLength(0);
      expect(win.listeners.resize).toHaveLength(0);
    });
  }

  it('播完就把全螢幕的畫布縮成 0×0（釋放記憶體），下一次播時照視窗重新設大小', async () => {
    const first = await playScene({ from: 'lobby', to: route[1], ...DESKTOP });
    expect([first.canvas.width, first.canvas.height]).toEqual([0, 0]);
    const second = await playScene({ from: 'lobby', to: route[5], ...PHONE, step: 60 });
    expect(second.canvas).toBe(first.canvas);
    expect(second.initial.size).toEqual([PHONE.w * PHONE.dpr, PHONE.h * PHONE.dpr]);
    expect(second.frames.at(-2)?.size).toEqual([PHONE.w * PHONE.dpr, PHONE.h * PHONE.dpr]);
    expect([second.canvas.width, second.canvas.height]).toEqual([0, 0]);
  });
});

describe('地圖的版面記錄', () => {
  it('各種站數與寬度：站點有界、曲線通過每站，窄版的站名對齊', () => {
    for (const viewW of [120, 195, 260, 299, 300, 320, 400, 512, 640, 800, 960, 1280]) {
      for (let count = 0; count <= 15; count++) {
        const layout = routeLayout(count, viewW);
        const track = routeTrack(layout);
        expect(layout.mode).toBe(viewW < COLUMN_BELOW ? 'column' : 'rows');
        expect(layout.points).toHaveLength(Math.max(1, count));
        expect(layout.links).toHaveLength(layout.points.length - 1);
        expect(layout.label.w).toBeGreaterThan(0);
        expect(track.at(0)).toEqual(layout.points[0]);
        expect(track.at(track.total)).toEqual(layout.points.at(-1));
        for (const [i, [x, y]] of layout.points.entries()) {
          expect(x).toBeGreaterThan(0);
          expect(x).toBeLessThan(layout.w);
          expect(y).toBeGreaterThan(0);
          expect(y).toBeLessThan(layout.h);
          expect(track.at(track.nodeAt[i])).toEqual([x, y]);
          if (i > 0) expect(track.nodeAt[i]).toBeGreaterThan(track.nodeAt[i - 1]);
          if (layout.mode === 'column') expect(x + layout.shifts[i]).toBe(layout.points[0][0]);
        }
      }
    }
  });
});

describe('過場的 watchdog', () => {
  it('分頁藏起來、不再送幀時，時間表長度加 1.5 秒後照樣收掉並放開音樂', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      vi.stubGlobal('innerWidth', DESKTOP.w);
      vi.stubGlobal('innerHeight', DESKTOP.h);
      vi.stubGlobal('devicePixelRatio', DESKTOP.dpr);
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
    }
  });
});
