// @ts-check
// game.js 的遊戲迴圈：核心的一步（update、drawScene……）丟錯時照樣排下一幀，連續錯 3 次才停下、回標題並交給 onFatal。
// 周邊（HUD、對話框、面板、輸入、畫面）都換成假的，只留下 createGame 自己的迴圈。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptySave } from '../../public/js/game/save.js';

const fake = vi.hoisted(() => ({
  /** 每一幀依序拿一個：true＝這一幀 drawScene 丟錯 @type {boolean[]} */ drawFails: [],
  /** update 收到的 dt @type {number[]} */ dts: [],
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
  createUpdate: () => (/** @type {number} */ _now, /** @type {number} */ dt) => { fake.dts.push(dt); },
}));

const { createGame } = await import('../../public/js/game.js');

/** @type {((now: number) => void)[]} */
let frames = [];

beforeEach(() => {
  frames = [];
  fake.drawFails = [];
  fake.dts = [];
  vi.stubGlobal('requestAnimationFrame', (/** @type {(now: number) => void} */ fn) => frames.push(fn));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('innerWidth', 1280);
  vi.stubGlobal('innerHeight', 800);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setup() {
  const content = /** @type {any} */ ({
    world: { w: 640, h: 360 },
    start: { scene: 'lobby', at: [10, 10] },
    scenes: { lobby: { name: 'scene.lobby.name', objects: [] } },
    flow: [],
  });
  let save = emptySave('zh-TW');
  const store = { get: () => save, set: (/** @type {any} */ next) => { save = next; return true; } };
  const i18n = /** @type {any} */ ({ lang: 'zh-TW', t: (/** @type {string} */ key) => key });
  const sheet = /** @type {any} */ ({ isOpen: false, close: () => {} });
  const game = createGame({ content, i18n, sheet, store, features: [] });
  const onMenu = vi.fn();
  const onFatal = vi.fn();
  Object.assign(game, { onMenu, onFatal });
  game.start(null, save);
  /** 跑排好的下一幀；回傳之後有沒有再排一幀。 @param {number} now */
  const step = (now) => {
    const next = frames.shift();
    if (!next) throw new Error('沒有排下一幀');
    next(now);
    return frames.length > 0;
  };
  return { game, onMenu, onFatal, step };
}

describe('遊戲迴圈出錯', () => {
  it('偶發丟錯：印到主控台，照樣排下一幀；中間成功一幀就重新數', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { game, onFatal, step } = setup();
    fake.drawFails = [true, true, false, true, true, false];
    for (let i = 1; i <= 8; i += 1) expect(step(1000 + i * 16), `第 ${i} 幀`).toBe(true);
    expect(error).toHaveBeenCalledTimes(4);
    expect(onFatal).not.toHaveBeenCalled();
    expect(game.ctx.running).toBe(true);
  });

  it('連續丟錯 3 次：停下迴圈、回標題、交給 onFatal（只一次）', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { game, onMenu, onFatal, step } = setup();
    fake.drawFails = [true, true, true];
    expect(step(1016)).toBe(true);
    expect(step(1032)).toBe(true);
    expect(step(1048)).toBe(false);
    expect(game.ctx.running).toBe(false);
    expect(onMenu).toHaveBeenCalledTimes(1);
    expect(onFatal).toHaveBeenCalledTimes(1);
    expect(/** @type {Error} */ (onFatal.mock.calls[0][0]).message).toBe('drawScene boom');
  });

  it('停下後再開始（標題按繼續）：迴圈重新跑，從 0 重新數', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { game, onFatal, step } = setup();
    fake.drawFails = [true, true, true];
    step(1016);
    step(1032);
    step(1048);
    game.start(null, game.ctx.getSave());
    expect(game.ctx.running).toBe(true);
    fake.drawFails = [true, true, false];
    expect([step(2016), step(2032), step(2048)]).toEqual([true, true, true]);
    expect(onFatal).toHaveBeenCalledTimes(1);
  });

  it('回標題本身也丟錯：照樣停下迴圈並交給 onFatal', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { game, onFatal, step } = setup();
    game.ctx.setSave = () => { throw new Error('persist boom'); };
    fake.drawFails = [true, true, true];
    step(1016);
    step(1032);
    expect(step(1048)).toBe(false);
    expect(game.ctx.running).toBe(false);
    expect(onFatal).toHaveBeenCalledTimes(1);
  });

  it('dt 照舊夾在 0 到 0.05 秒（出錯的那一幀也算進時間）', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { step } = setup();
    fake.drawFails = [false, true, false];
    step(performance.now() + 10);
    step(performance.now() + 30);
    step(performance.now() + 5000);
    expect(fake.dts).toHaveLength(3);
    expect(fake.dts[2]).toBe(0.05);
    for (const dt of fake.dts) expect(dt).toBeGreaterThanOrEqual(0);
  });
});
