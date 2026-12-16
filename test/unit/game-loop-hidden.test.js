// @ts-check
// game.js 的遊戲迴圈：
// - 分頁在背景時不排 requestAnimationFrame，回到前景再排；回來的第一幀 dt 不含在背景的時間。
// - 切前景／背景、開始、回標題、連錯停下怎麼交錯，都不會同時有兩條 rAF 鏈。
// - 頭上名牌的名字與角色只在暱稱、角色、語言變了才重算，但改了之後下一幀就是新的。
// 周邊（HUD、對話框、面板、輸入、畫面）都換成假的，只留下 createGame 自己的迴圈。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptySave } from '../../public/js/game/save.js';
import { DRAGON_KIND } from '../../public/js/game/progress.js';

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

const { createGame, createPlayerLabel } = await import('../../public/js/game.js');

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

/** 分頁切到背景（true）或前景，跟瀏覽器一樣先改狀態再發事件。 @param {boolean} hidden */
function setHidden(hidden) {
  doc.visibilityState = hidden ? 'hidden' : 'visible';
  doc.dispatchEvent(new Event('visibilitychange'));
}

/**
 * @param {{ lang?: string, start?: boolean, save?: Partial<import('../../public/js/game/save.js').SaveData> }} [opts]
 */
function setup({ lang = 'zh-TW', start = true, save: patch = {} } = {}) {
  const content = /** @type {any} */ ({
    world: { w: 640, h: 360 },
    start: { scene: 'lobby', at: [10, 10] },
    scenes: { lobby: { name: 'scene.lobby.name', objects: [] } },
    flow: [],
  });
  let save = { ...emptySave('zh-TW'), ...patch };
  const store = { get: () => save, set: (/** @type {any} */ next) => { save = next; return true; } };
  const i18n = /** @type {any} */ ({ lang, t: vi.fn((/** @type {string} */ key) => `${i18n.lang}:${key}`) });
  const sheet = /** @type {any} */ ({ isOpen: false, close: () => {} });
  /** 每一幀 drawOptions 收到的 view。 @type {any[]} */
  const views = [];
  const probe = { id: 'probe', drawOptions: (/** @type {any} */ _ctx, /** @type {any} */ view) => { views.push(view); } };
  const game = createGame({ content, i18n, sheet, store, features: [probe] });
  const onMenu = vi.fn();
  const onFatal = vi.fn();
  Object.assign(game, { onMenu, onFatal });
  if (start) game.start(null, save);
  /** 跑排好的那一幀（只能有一個）；回傳之後排著幾個。 @param {number} now */
  const step = (now) => {
    expect(pending.size, '排著的 rAF 只能有一個').toBe(1);
    const [[id, fn]] = pending;
    pending.delete(id);
    clock = now;
    fn(now);
    return pending.size;
  };
  return { game, i18n, onMenu, onFatal, step, views };
}

describe('分頁在背景時停掉迴圈', () => {
  it('切到背景：取消排好的那一幀，之後不再排；回到前景排一幀，第一幀的 dt 不含背景的時間', () => {
    const { step } = setup();
    expect(step(1016)).toBe(1);
    setHidden(true);
    expect(pending.size).toBe(0);
    clock = 61_000; // 在背景一分鐘
    setHidden(false);
    expect(pending.size).toBe(1);
    expect(step(61_010)).toBe(1);
    expect(fake.dts).toHaveLength(2);
    expect(fake.dts[1]).toBeCloseTo(0.01, 10);
    expect(mostPending).toBe(1);
  });

  it('在背景的時間交給下一幀的 tick（paused），只交一次', () => {
    const { step } = setup();
    step(1016);
    clock = 1020;
    setHidden(true);
    clock = 61_000;
    setHidden(false);
    step(61_010);
    step(61_026);
    expect(fake.paused).toEqual([0, 59_980, 0]);
  });

  it('第一幀的 dt 只扣掉背景的時間：切背景前的那一小段照樣算；同一刻切背景又切回來跟沒切一樣', () => {
    const { step } = setup();
    step(1016);
    clock = 1020; // 上一幀之後 4 ms 才切到背景
    setHidden(true);
    clock = 61_000;
    setHidden(false);
    step(61_010);
    expect(fake.dts[1]).toBeCloseTo(0.014, 10);
    clock = 61_015;
    setHidden(true);
    setHidden(false);
    step(61_026);
    expect(fake.dts[2]).toBeCloseTo(0.016, 10);
  });

  it('dt 照舊夾在 0 到 0.05 秒；背景回來時 rAF 的時間戳比 visibilitychange 早也不會是負的', () => {
    const { step } = setup();
    step(1016);
    step(5000);
    setHidden(true);
    clock = 9000;
    setHidden(false);
    step(8990);
    expect(fake.dts).toEqual([0.016, 0.05, 0]);
  });

  it('背景、前景快速交錯（含連續兩次前景、連續兩次背景）：任何時候都只排著一幀，最後在背景就一幀都不排', () => {
    const { step } = setup();
    setHidden(true);
    setHidden(false);
    setHidden(false);
    setHidden(true);
    setHidden(true);
    setHidden(false);
    expect(pending.size).toBe(1);
    setHidden(true);
    expect(pending.size).toBe(0);
    setHidden(false);
    expect(step(2000)).toBe(1);
    expect(mostPending).toBe(1);
  });

  it('在背景時開始遊戲：先不排，回到前景才排一幀', () => {
    const { game } = setup({ start: false });
    setHidden(true);
    game.start(null, game.ctx.getSave());
    expect(game.ctx.running).toBe(true);
    expect(pending.size).toBe(0);
    setHidden(false);
    expect(pending.size).toBe(1);
    expect(mostPending).toBe(1);
  });

  it('在背景時回標題：回到前景也不排；再開始只有一條鏈', () => {
    const { game, onMenu, step } = setup();
    setHidden(true);
    game.ctx.quitToMenu();
    expect(onMenu).toHaveBeenCalledTimes(1);
    expect(game.ctx.running).toBe(false);
    setHidden(false);
    expect(pending.size).toBe(0);
    game.start(null, game.ctx.getSave());
    expect(step(3000)).toBe(1);
    expect(mostPending).toBe(1);
  });

  it('在背景時回標題又開始（還在背景）：不排；回到前景只排一幀', () => {
    const { game, step } = setup();
    setHidden(true);
    game.ctx.quitToMenu();
    game.start(null, game.ctx.getSave());
    expect(pending.size).toBe(0);
    setHidden(false);
    expect(step(3000)).toBe(1);
    expect(mostPending).toBe(1);
  });

  it('前景時回標題：切背景再切前景也不會自己動起來', () => {
    const { game } = setup();
    game.ctx.quitToMenu();
    expect(pending.size).toBe(0);
    setHidden(true);
    setHidden(false);
    expect(pending.size).toBe(0);
  });

  it('瀏覽器在切背景前已經送出的那一幀照樣跑完，但不再排下一幀；回前景再排', () => {
    const { step } = setup();
    doc.visibilityState = 'hidden'; // 事件還沒發
    expect(step(1016)).toBe(0);
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(pending.size).toBe(0);
    setHidden(false);
    expect(pending.size).toBe(1);
  });

  it('連錯停下（P0-2）照舊：中間切過背景也一樣算，停下之後切前景不會再排', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { game, onFatal, step } = setup();
    fake.drawFails = [true, true, true];
    expect(step(1016)).toBe(1);
    setHidden(true);
    setHidden(false);
    expect(step(1032)).toBe(1);
    expect(step(1048)).toBe(0);
    expect(game.ctx.running).toBe(false);
    expect(onFatal).toHaveBeenCalledTimes(1);
    setHidden(true);
    setHidden(false);
    expect(pending.size).toBe(0);
    game.start(null, game.ctx.getSave());
    expect(step(2000)).toBe(1);
    expect(mostPending).toBe(1);
  });
});

describe('頭上名牌的名字與角色', () => {
  it('drawOptions 拿到的 t 就是 i18n.t（不再每幀包一層）', () => {
    const { i18n, step, views } = setup();
    step(1016);
    expect(views[0].t).toBe(i18n.t);
  });

  it('改暱稱、換角色、改語言：下一幀就是新的名字與角色', () => {
    const { game, i18n, step, views } = setup({ save: { kind: 'cookie', name: '' } });
    const at = () => ({ name: views.at(-1).name, kind: views.at(-1).kind });
    step(1016);
    expect(at()).toEqual({ name: 'zh-TW:title.defaultName.cookie', kind: 'cookie' });
    game.ctx.setSave({ ...game.ctx.getSave(), name: 'Alex' });
    step(1032);
    expect(at()).toEqual({ name: 'Alex', kind: 'cookie' });
    game.ctx.setSave({ ...game.ctx.getSave(), kind: 'octopus' });
    step(1048);
    expect(at()).toEqual({ name: 'Alex', kind: 'octopus' });
    game.ctx.setSave({ ...game.ctx.getSave(), name: 'Efina' });
    step(1064);
    expect(at()).toEqual({ name: 'Efina', kind: DRAGON_KIND });
    game.ctx.setSave({ ...game.ctx.getSave(), name: '' });
    step(1080);
    expect(at()).toEqual({ name: 'zh-TW:title.defaultName.octopus', kind: 'octopus' });
    i18n.lang = 'en';
    step(1096);
    expect(at()).toEqual({ name: 'en:title.defaultName.octopus', kind: 'octopus' });
  });

  it('沒變就不重算：連跑幾幀都不再呼叫 t', () => {
    const { i18n, step } = setup({ save: { kind: 'cookie', name: '' } });
    step(1016);
    const calls = i18n.t.mock.calls.length;
    for (let i = 2; i <= 6; i += 1) step(1000 + i * 16);
    expect(i18n.t.mock.calls.length).toBe(calls);
  });

  it('createPlayerLabel：存檔物件原地改了欄位也會重算', () => {
    let lang = 'zh-TW';
    const t = vi.fn((/** @type {string} */ key) => `${lang}:${key}`);
    const label = createPlayerLabel(t, () => lang);
    const save = { kind: 'bug', name: '' };
    expect({ ...label(save) }).toEqual({ name: 'zh-TW:title.defaultName.bug', kind: 'bug' });
    save.name = '小明';
    expect({ ...label(save) }).toEqual({ name: '小明', kind: 'bug' });
    save.kind = 'nope';
    expect({ ...label(save) }).toEqual({ name: '小明', kind: 'robot' });
    save.name = '';
    lang = 'en';
    expect({ ...label(save) }).toEqual({ name: 'en:title.defaultName.robot', kind: 'robot' });
    const calls = t.mock.calls.length;
    label(save);
    label({ ...save });
    expect(t.mock.calls.length).toBe(calls);
  });
});
