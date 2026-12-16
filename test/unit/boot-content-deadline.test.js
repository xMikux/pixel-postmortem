// @ts-check
// 開機讀內容（核心合成檔、index、內容檔、字典）有總預算：合成檔逾時會改成一個一個讀，
// 但一個一個讀也一直卡住時，預算用完就顯示開機失敗與重新整理鈕，不會一直停在「…」。
// main.js 一載入就開機，所以每個測試重新載入一次，周邊模組都換成假的，只留下 boot 的流程。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** 小字典（內容載入的模組在這裡都換成假的；真的字典兩種語言都有這些鍵，由 i18n 的測試檢查）。 @type {Record<string, any>} */
const dicts = {
  'zh-TW': { ui: { loading: '載入中', gameStopped: '遊戲停下來了。', reload: '重新整理' } },
  en: { ui: { loading: 'Loading', gameStopped: 'The game stopped.', reload: 'Reload' } },
};

const fake = vi.hoisted(() => ({
  /** @type {Record<string, any>} */ dicts: {},
  /** @type {Promise<void>} ensurePixelFont 回傳的（預設已經載好） */ font: Promise.resolve(),
  /** @type {Promise<void>} waitPixelFont 回傳的（預設已經載好） */ fontWait: Promise.resolve(),
  /** @type {any} */ createGame: null,
  /** @type {any} */ createTitle: null,
  /** @type {() => Promise<any>} */ fetchJson: async () => ({}),
}));

vi.mock('../../public/js/engine/render-tags.js', () => ({
  ensurePixelFont: vi.fn(() => fake.font),
  waitPixelFont: vi.fn(() => fake.fontWait),
}));
vi.mock('../../public/js/game/content-bundle.js', () => ({
  coreUrls: null,
  contentFetcher: async () => async () => ({}),
  coreFetcher: (/** @type {string} */ _base, /** @type {unknown} */ fetcher) => fetcher,
  loadLazyContent: async () => ({}),
  mergeLazyContent: () => {},
}));
vi.mock('../../public/js/game/content.js', () => ({
  fetchJson: () => fake.fetchJson(),
  assembleContent: async () => ({ start: { scene: 'lobby', at: [0, 0] }, scenes: {} }),
  coreLangs: () => ['zh-TW', 'en'],
  dictionaryPaths: () => [],
}));
vi.mock('../../public/js/engine/i18n.js', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  loadDicts: async () => fake.dicts,
}));
vi.mock('../../public/js/engine/sprites.js', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  openSprites: async () => ({ load: async () => true, imageUrl: () => '' }),
}));
vi.mock('../../public/js/game/save.js', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  browserStorage: () => null,
  createSaveStore: (/** @type {unknown} */ _storage, /** @type {any} */ save) => ({ get: () => save, set: () => true }),
}));
vi.mock('../../public/js/ui/sheet.js', () => ({ createSheet: () => ({}) }));
vi.mock('../../public/js/game.js', () => ({ createGame: (/** @type {any} */ opts) => fake.createGame(opts) }));
vi.mock('../../public/js/ui/title.js', () => ({ TITLE_SPRITES: [], createTitle: (/** @type {any} */ opts) => fake.createTitle(opts) }));
vi.mock('../../public/js/ui/console-note.js', () => ({ printGreeting: () => {}, createDebugHandle: () => ({}) }));
vi.mock('../../public/js/game/features/index.js', () => ({ default: [], lazyFeatures: [] }));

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
  fake.font = Promise.resolve();
  fake.fontWait = Promise.resolve();
  fake.createGame = () => ({ ctx: {}, onMenu: () => {}, onFatal: () => {}, snapshot: () => ({}), ready: async () => {} });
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
  vi.useRealTimers();
  fake.fetchJson = async () => ({});
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});


/** 開機內容最多等多久（main.js 的 BOOT_CONTENT_MS）。 */
const BOOT_CONTENT_MS = 20_000;

describe('開機讀內容的總預算', () => {
  it('內容一直卡住：預算用完顯示開機失敗與重新整理鈕', async () => {
    vi.useFakeTimers();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    fake.fetchJson = () => new Promise(() => {});
    await import('../../public/js/main.js');
    await vi.advanceTimersByTimeAsync(BOOT_CONTENT_MS - 10);
    expect(page.loading.textContent).toBe('…');
    await vi.advanceTimersByTimeAsync(20);
    expect(page.loading.textContent).toContain('遊戲載入失敗');
    expect(page.loading.children.some((c) => typeof c !== 'string' && c.tagName === 'BUTTON')).toBe(true);
    expect(error).toHaveBeenCalled();
  });

  it('準時讀到：不顯示錯誤，也不留計時器', async () => {
    vi.useFakeTimers();
    await import('../../public/js/main.js');
    await vi.advanceTimersByTimeAsync(1000);
    expect(page.loading.textContent).toBe('');
    expect(vi.getTimerCount()).toBe(0);
  });
});
