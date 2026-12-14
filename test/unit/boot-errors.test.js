// @ts-check
// 開機（main.js 的 boot）讀完內容之後的步驟出錯，不能卡在「…」：顯示開機失敗的訊息與重新整理鈕。
// 遊戲迴圈連續出錯停下來時（game.onFatal），回到標題畫面，用同一個位置顯示錯誤與重新整理鈕。
// main.js 一載入就開機，所以每個測試重新載入一次，周邊模組都換成假的，只留下 boot 的流程。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** 小字典（內容載入的模組在這裡都換成假的；真的字典兩種語言都有這些鍵，由 i18n 的測試檢查）。 @type {Record<string, any>} */
const dicts = {
  'zh-TW': { ui: { loading: '載入中', gameStopped: '遊戲停下來了。', reload: '重新整理' } },
  en: { ui: { loading: 'Loading', gameStopped: 'The game stopped.', reload: 'Reload' } },
};

const fake = vi.hoisted(() => ({
  /** @type {Record<string, any>} */ dicts: {},
  /** @type {(() => void) | null} 設定時，那一步丟錯 */ fontFails: null,
  /** @type {any} */ createGame: null,
  /** @type {any} */ createTitle: null,
}));

vi.mock('../../public/js/engine/render.js', () => ({
  ensurePixelFont: vi.fn(async () => { fake.fontFails?.(); }),
}));
vi.mock('../../public/js/game/content-bundle.js', () => ({ contentFetcher: async () => async () => ({}) }));
vi.mock('../../public/js/game/content.js', () => ({
  fetchJson: async () => ({}),
  assembleContent: async () => ({ start: { scene: 'lobby', at: [0, 0] }, scenes: {} }),
  coreLangs: () => ['zh-TW', 'en'],
  dictionaryPaths: () => [],
}));
vi.mock('../../public/js/engine/i18n.js', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  loadDicts: async () => fake.dicts,
}));
vi.mock('../../public/js/engine/sprites.js', () => ({ loadSprites: async () => null }));
vi.mock('../../public/js/game/save.js', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  browserStorage: () => null,
  readSave: () => ({ save: null, newer: false }),
  createSaveStore: (/** @type {unknown} */ _storage, /** @type {any} */ save) => ({ get: () => save, set: () => true }),
}));
vi.mock('../../public/js/ui/sheet.js', () => ({ createSheet: () => ({}) }));
vi.mock('../../public/js/game.js', () => ({ createGame: (/** @type {any} */ opts) => fake.createGame(opts) }));
vi.mock('../../public/js/ui/title.js', () => ({ createTitle: (/** @type {any} */ opts) => fake.createTitle(opts) }));
vi.mock('../../public/js/ui/console-note.js', () => ({ printGreeting: () => {}, createDebugHandle: () => ({}) }));
vi.mock('../../public/js/game/features/index.js', () => ({ default: [] }));

/** 很小的假元素：只做 boot 用得到的部分。 */
class Node {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase();
    this.hidden = false;
    this.type = '';
    this.className = '';
    /** @type {(Node | string)[]} */
    this.children = [];
    /** @type {Record<string, () => void>} */
    this.listeners = {};
    this.style = { setProperty() {} };
  }
  /** @returns {string} */
  get textContent() { return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
  set textContent(value) { this.children = value ? [String(value)] : []; }
  /** @param {...(Node | string)} nodes */
  replaceChildren(...nodes) { this.children = nodes; }
  /** @param {string} type @param {() => void} fn */
  addEventListener(type, fn) { this.listeners[type] = fn; }
}

/** @type {Record<string, Node>} */
let page = {};
const reload = vi.fn();

beforeEach(() => {
  vi.resetModules();
  fake.dicts = dicts;
  page = { loading: new Node('p'), title: new Node('section'), app: new Node() };
  page.app.hidden = true;
  page.loading.textContent = '…';
  fake.fontFails = null;
  fake.createGame = () => ({ ctx: {}, onMenu: () => {}, onFatal: () => {}, snapshot: () => ({}) });
  fake.createTitle = () => ({ render: () => {}, show: () => {}, renderNotice: () => {} });
  vi.stubGlobal('document', {
    getElementById: (/** @type {string} */ id) => page[id] ?? null,
    createElement: (/** @type {string} */ tag) => new Node(tag),
    documentElement: { style: { setProperty() {} } },
  });
  vi.stubGlobal('location', { pathname: '/', search: '', reload });
  vi.stubGlobal('navigator', { language: 'zh-TW', languages: ['zh-TW'] });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** 載入 main.js（一載入就開機），等開機的 Promise 都跑完。 */
async function boot() {
  await import('../../public/js/main.js');
  for (let i = 0; i < 20; i += 1) await new Promise((resolve) => { setTimeout(resolve, 0); });
}

/** 畫面上的重新整理鈕。 */
const reloadButton = () => /** @type {Node | undefined} */ (page.loading.children.find((c) => typeof c !== 'string' && c.tagName === 'BUTTON'));

describe('boot：讀完內容之後的步驟出錯', () => {
  it('正常開機：不顯示錯誤', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await boot();
    expect(error).not.toHaveBeenCalled();
    expect(reloadButton()).toBeUndefined();
    expect(page.loading.textContent).toBe('');
  });

  for (const [step, arrange] of /** @type {[string, () => void][]} */ ([
    ['等字型', () => { fake.fontFails = () => { throw new Error('font boom'); }; }],
    ['建遊戲', () => { fake.createGame = () => { throw new Error('game boom'); }; }],
    ['建標題', () => { fake.createTitle = () => { throw new Error('title boom'); }; }],
  ])) {
    it(`${step}丟錯：不卡在「…」，顯示開機失敗與重新整理鈕，錯誤印到主控台`, async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      arrange();
      await boot();
      expect(error).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/boom/) }));
      expect(page.loading.textContent).toContain('遊戲載入失敗');
      const button = /** @type {Node} */ (reloadButton());
      expect(button.className).toBe('plain-btn');
      button.listeners.click();
      expect(reload).toHaveBeenCalled();
    });
  }
});

describe('遊戲迴圈停下來（game.onFatal）', () => {
  it('回到標題畫面，用目前語言顯示「遊戲停下來了」與重新整理鈕', async () => {
    /** @type {any} */
    let game;
    fake.createGame = () => {
      game = { ctx: {}, onMenu: () => {}, onFatal: () => {}, snapshot: () => ({}) };
      return game;
    };
    await boot();
    page.title.hidden = true;
    page.app.hidden = false;
    game.onFatal(new Error('loop boom'));
    expect(page.title.hidden).toBe(false);
    expect(page.app.hidden).toBe(true);
    expect(page.loading.textContent).toContain(dicts['zh-TW'].ui.gameStopped);
    const button = /** @type {Node} */ (reloadButton());
    expect(button.textContent).toBe(dicts['zh-TW'].ui.reload);
    button.listeners.click();
    expect(reload).toHaveBeenCalled();
  });
});
