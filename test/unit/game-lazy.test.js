// @ts-check
// game.js 接上進場景前才載的程式與內容（createGame 的 lazy）：
// - 存檔停在那種場景：ready() 等它；沒載到就 reject（標題畫面顯示載入失敗），再呼叫一次會重載，載到就把薄殼換成完整的模組。
// - 存檔在別的場景：ready() 不載它。
// - 載到的內容併好之後，每個場景要哪些圖重算；pixelRpg.state 的 loading 在載的時候是 true。
// 周邊（HUD、對話框、面板、輸入、畫面）都換成假的。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptySave } from '../../public/js/game/save.js';

const { getContext } = vi.hoisted(() => ({ getContext: vi.fn(() => /** @type {object | null} */ ({})) }));

vi.mock('../../public/js/engine/dom.js', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  $: (/** @type {string} */ id) => (id === 'game' ? { getContext, focus: () => {} } : {}),
  ensureStylesheets: () => null,
  reduced: () => false,
}));
vi.mock('../../public/js/engine/render.js', () => ({
  cameraFor: () => ({ camX: 0, camY: 0 }),
  layoutFor: () => ({ scale: 1, viewW: 640, viewH: 360, whole: true }),
  drawScene: () => {},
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
const { panels } = vi.hoisted(() => ({
  panels: { openMap: () => {}, openBag: () => {}, openMenu: () => {}, openSettings: () => {}, renderSaveNotice: () => {} },
}));
vi.mock('../../public/js/ui/panels.js', () => ({ createPanels: () => ({ ...panels }) }));
vi.mock('../../public/js/engine/input.js', () => ({ bindInput: () => () => null }));
vi.mock('../../public/js/game/frame.js', () => ({ createUpdate: () => () => {} }));

const { createGame } = await import('../../public/js/game.js');

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('requestIdleCallback', () => 1);
  vi.stubGlobal('innerWidth', 1280);
  vi.stubGlobal('innerHeight', 800);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** @param {{ scene?: string, code?: () => Promise<unknown>, content?: () => Promise<unknown> }} [o] */
function setup({ scene = 'attic', code = async () => {}, content: lateContent = async () => {} } = {}) {
  const content = /** @type {any} */ ({
    world: { w: 640, h: 360 },
    start: { scene: 'lobby', at: [10, 10] },
    scenes: { lobby: { name: 'scene.lobby.name', objects: [] }, attic: { name: 'scene.attic.name', entry: [20, 20], objects: [] } },
    flow: [],
    attic: { version: 1 },
  });
  let save = { ...emptySave('zh-TW'), scene, pos: /** @type {[number, number]} */ ([20, 20]) };
  const store = { get: () => save, set: (/** @type {any} */ next) => { save = next; return true; } };
  const i18n = /** @type {any} */ ({ lang: 'zh-TW', t: (/** @type {string} */ key) => key });
  const sheet = /** @type {any} */ ({ isOpen: false, close: () => {} });
  /** @type {string[]} */
  const log = [];
  const shell = /** @type {any} */ ({ id: 'attic', onStart: () => log.push('shell onStart') });
  const whole = /** @type {any} */ ({
    id: 'attic',
    scenes: { objects: ['attic'] },
    onStart: () => log.push('whole onStart'),
    objects: (/** @type {any} */ ctx, /** @type {any[]} */ list) => [...list, { id: 'attic-box', x: 30, y: 30, w: 8, h: 8, full: Boolean(ctx.content.attic.boxes) }],
  });
  const load = vi.fn(async () => { await code(); return { default: whole }; });
  const loadContent = vi.fn(async (/** @type {string} */ id) => {
    await lateContent();
    content[id] = { version: 1, boxes: 3 };
  });
  const game = createGame({
    content, i18n, sheet, store, features: [shell],
    lazy: { features: [{ id: 'attic', scenes: ['attic'], load }], loadContent },
  });
  return { game, content, save: () => save, shell, whole, load, loadContent, log };
}

it('主畫布沒有 2D context 時，顯示錯誤且不啟動遊戲', () => {
  getContext.mockReturnValueOnce(null);
  const { game, save, log } = setup();
  game.onFatal = vi.fn();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  game.start(null, save());
  expect(game.onFatal).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('Canvas 2D') }));
  expect(game.ctx.running).toBe(false);
  expect(log).toEqual([]);
});

it('面板只把公開的 API 併進 ctx；存檔提示只掛在 game 上', () => {
  const { game } = setup();
  const { renderSaveNotice, ...shared } = panels;
  expect(game.ctx).toMatchObject(shared);
  expect(game.ctx).not.toHaveProperty('renderSaveNotice');
  expect(game.renderSaveNotice).toBe(renderSaveNotice);
});

describe('createGame 的 lazy：進場景前才載的程式與內容', () => {
  it('存檔停在那個場景：ready() 等那一包；到了之後清單裡是完整的模組，開始遊戲時跑的是它的掛鉤、讀得到完整的內容', async () => {
    const { game, save, whole, load, loadContent, log } = setup();
    expect(game.ctx.features.get('attic')).not.toBe(whole);
    await game.ready(null, save());
    expect(load).toHaveBeenCalledTimes(1);
    expect(loadContent).toHaveBeenCalledWith('attic', expect.any(AbortSignal));
    expect(game.ctx.features.get('attic')).toBe(whole);
    game.start(null, save());
    expect(log).toEqual(['whole onStart']);
    const state = game.snapshot();
    expect(state.scene).toBe('attic');
    expect(state.loading).toBe(false);
    expect(game.ctx.visible.find((obj) => obj.id === 'attic-box')).toMatchObject({ full: true });
  });

  it('那一包載不到：ready() reject、原因印一次，清單裡還是薄殼；再呼叫一次重載，載到就進得去', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    let broken = true;
    const { game, save, shell, whole, load, loadContent } = setup({ code: async () => { if (broken) throw new TypeError('Failed to fetch dynamically imported module'); } });
    await expect(game.ready(null, save())).rejects.toThrow('scene attic: 程式或內容還沒載到');
    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0][0])).toContain('chunk attic');
    expect(game.ctx.features.get('attic')).toBe(shell);
    broken = false;
    await game.ready(null, save());
    expect(load).toHaveBeenCalledTimes(2);
    expect(loadContent).toHaveBeenCalledTimes(1); // 內容上一次已經到了，不重載
    expect(game.ctx.features.get('attic')).toBe(whole);
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('內容載不到也一樣是 reject；兩半都好了才換模組', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let broken = true;
    const { game, save, shell, whole, load } = setup({ content: async () => { if (broken) throw new Error('content rooms/attic/attic.json: HTTP 503'); } });
    await expect(game.ready(null, save())).rejects.toThrow('scene attic');
    expect(game.ctx.features.get('attic')).toBe(shell);
    broken = false;
    await game.ready(null, save());
    expect(load).toHaveBeenCalledTimes(1);
    expect(game.ctx.features.get('attic')).toBe(whole);
  });

  it('載的時候 pixelRpg.state 的 loading 是 true；標題閒置時先載、按開始時再等，是同一次載入', async () => {
    /** @type {() => void} */
    let finish = () => {};
    const gate = new Promise((/** @type {(value?: unknown) => void} */ resolve) => { finish = resolve; });
    const { game, save, load } = setup({ code: () => gate });
    const idle = game.ready(null, save());
    const clicked = game.ready(null, save());
    await Promise.resolve();
    await Promise.resolve();
    expect(game.snapshot().loading).toBe(true);
    finish();
    await Promise.all([idle, clicked]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(game.snapshot().loading).toBe(false);
  });

  it('存檔在別的場景：ready() 不載那一包，薄殼照常跑', async () => {
    const { game, save, shell, load, loadContent, log } = setup({ scene: 'lobby' });
    await game.ready(null, save());
    expect(load).not.toHaveBeenCalled();
    expect(loadContent).not.toHaveBeenCalled();
    game.start(null, save());
    expect(game.ctx.features.get('attic')).toBe(shell);
    expect(log).toEqual(['shell onStart']);
    expect(game.ctx.chunks?.waiting('attic')).toBe(true);
  });

  it('沒給 lazy（測試、工具）：跟以前一樣', async () => {
    const content = /** @type {any} */ ({ world: { w: 640, h: 360 }, start: { scene: 'lobby', at: [10, 10] }, scenes: { lobby: { name: 'n', objects: [] } }, flow: [] });
    const save = emptySave('zh-TW');
    const game = createGame({
      content, i18n: /** @type {any} */ ({ lang: 'zh-TW', t: (/** @type {string} */ key) => key }), sheet: /** @type {any} */ ({ isOpen: false, close: () => {} }),
      store: /** @type {any} */ ({ get: () => save, set: () => true }), features: [],
    });
    await game.ready(null, save);
    expect(game.ctx.chunks?.anyWaiting()).toBe(false);
    expect(game.snapshot().loading).toBe(false);
  });
});
