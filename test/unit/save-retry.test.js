// @ts-check
// 寫入失敗的重試放在共用的寫入層：不只 persist，功能模組用 setFeatureData 寫設定（例如靜止時改音量）失敗，
// 也會照位置存檔的間隔重寫，使用者不再移動也一樣；沒有 storage 時不重試。
// 周邊（HUD、對話框、面板、輸入、畫面）都換成假的，只留下 createGame 自己的迴圈與寫入。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptySave } from '../../public/js/game/save.js';

const fake = vi.hoisted(() => ({
  /** 每一幀依序拿一個：true＝這一幀 drawScene 丟錯 @type {boolean[]} */ drawFails: [],
  /** update 收到的 dt @type {number[]} */ dts: [],
  /** update 收到的 paused（背景的毫秒） @type {number[]} */ paused: [],
}));

vi.mock('../../public/js/engine/dom.js', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  $: (/** @type {string} */ id) => (id === 'game' ? { getContext: () => ({}), focus: () => {} } : {}),
  reduced: () => false,
}));
vi.mock('../../public/js/engine/render.js', () => ({
  cameraFor: () => ({ camX: 0, camY: 0 }),
  layoutFor: () => ({ scale: 1, viewW: 640, viewH: 360, whole: true }),
  drawScene: () => {
    if (fake.drawFails.shift()) throw new Error('drawScene boom');
  },
}));
vi.mock('../../public/js/ui/dialog.js', () => ({
  createDialogBox: () => ({ open: false, render: () => {}, close: () => {} }),
}));
vi.mock('../../public/js/ui/hud.js', () => ({
  createHud: () => ({
    floats: [], renderText: () => {}, updateDock: () => {}, resize: () => {}, clearFloats: () => {},
    view: () => ({ scale: 1, viewW: 640, viewH: 360, whole: true, camX: 0, camY: 0 }),
  }),
}));
vi.mock('../../public/js/game/actions.js', () => ({ createActions: () => ({}) }));
vi.mock('../../public/js/ui/panels.js', () => ({ createPanels: () => ({ renderSaveNotice: () => {} }) }));
vi.mock('../../public/js/game/travel.js', () => ({
  createTravel: () => ({ travel: async () => {}, maybeEnterLines: () => {}, arrivalGuarded: () => false }),
  loadSceneAssets: () => null,
  preloadNextRoom: () => {},
  preloadDoorScenes: () => {},
  forgetSpritePlans: () => {},
}));
vi.mock('../../public/js/engine/input.js', () => ({ bindInput: () => () => null }));
vi.mock('../../public/js/game/frame.js', () => ({
  createUpdate: () => (/** @type {number} */ _now, /** @type {number} */ dt, /** @type {number} */ paused = 0) => {
    fake.dts.push(dt);
    fake.paused.push(paused);
  },
}));

const { createGame } = await import('../../public/js/game.js');

/** 排著還沒跑的 rAF（id → callback）；cancelAnimationFrame 會拿掉。 @type {Map<number, (now: number) => void>} */
let pending = new Map();
/** 同一時間最多排著幾個（兩條鏈就會變成 2）。 */
let mostPending = 0;
let nextId = 1;
let clock = 0;
/** 假的 document：只有 visibilityState 與 visibilitychange 事件。 */
let doc = /** @type {EventTarget & { visibilityState: string }} */ (/** @type {unknown} */ (null));

beforeEach(() => {
  pending = new Map();
  mostPending = 0;
  nextId = 1;
  clock = 1000;
  fake.drawFails = [];
  fake.dts = [];
  fake.paused = [];
  doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('requestAnimationFrame', (/** @type {(now: number) => void} */ fn) => {
    const id = nextId++;
    pending.set(id, fn);
    mostPending = Math.max(mostPending, pending.size);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (/** @type {number} */ id) => { pending.delete(id); });
  vi.stubGlobal('innerWidth', 1280);
  vi.stubGlobal('innerHeight', 800);
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/**
 * @param {{ failures?: number, hasStorage?: boolean }} [o] 前 failures 次 set 寫不進去
 */
function setup({ failures = 1, hasStorage = true } = {}) {
  const content = /** @type {any} */ ({
    world: { w: 640, h: 360 },
    start: { scene: 'lobby', at: [10, 10] },
    scenes: { lobby: { name: 'scene.lobby.name', objects: [] } },
    flow: [],
  });
  let save = emptySave('zh-TW');
  let left = 0;
  /** 真的寫進 storage 的存檔 @type {any[]} */
  const written = [];
  const store = {
    hasStorage,
    get: () => save,
    set: vi.fn((/** @type {any} */ next) => {
      save = next;
      if (!hasStorage) return false;
      if (left > 0) { left -= 1; return false; }
      written.push(next);
      return true;
    }),
  };
  const i18n = /** @type {any} */ ({ lang: 'zh-TW', t: (/** @type {string} */ key) => key });
  const sheet = /** @type {any} */ ({ isOpen: false, close: () => {} });
  const game = createGame({ content, i18n, sheet, store, features: [] });
  game.start(null, save);
  left = failures;
  store.set.mockClear();
  written.length = 0;
  /** 跑排好的那一幀。 @param {number} now */
  const step = (now) => {
    const [[id, fn]] = pending;
    pending.delete(id);
    clock = now;
    fn(now);
  };
  return { game, store, written, step };
}

describe('setFeatureData 寫不進去時重試', () => {
  it('靜止時改音量，第一次寫不進去：1.5 秒後重寫一次，寫進去之後不再寫', () => {
    const { game, store, written, step } = setup();
    expect(game.ctx.setFeatureData('music', { music: 0.2 })).toBe(false);
    expect(store.set).toHaveBeenCalledTimes(1);
    step(1100);
    step(2400);
    expect(store.set).toHaveBeenCalledTimes(1);
    step(2600);
    expect(store.set).toHaveBeenCalledTimes(2);
    expect(written.at(-1)?.ext?.music).toEqual({ music: 0.2 });
    step(5000);
    step(9000);
    expect(store.set).toHaveBeenCalledTimes(2);
  });

  it('沒有 storage（無痕、被擋掉）：不重試', () => {
    const { game, store, step } = setup({ hasStorage: false });
    game.ctx.setFeatureData('music', { music: 0.2 });
    step(3000);
    step(6000);
    expect(store.set).toHaveBeenCalledTimes(1);
  });
});
