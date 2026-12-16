// @ts-check
// 有進度時按「從頭開始」：新局先暫存在記憶體，開場與第一個場景都準備好、真的開始遊戲時才寫進 storage。
// 準備到一半失敗、或還沒準備好就關頁，storage 裡的舊進度還在（再按「繼續」也還是舊進度）。
// main.js 一載入就開機，所以每個測試重新載入一次，周邊模組都換成假的，只留下 boot 的流程；存檔用真的 store。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SAVE_KEY } from '../../public/js/game/save.js';
import { memoryStorage } from '../helpers/storage.js';

const OLD = JSON.stringify({ v: 4, lang: 'zh-TW', scene: 'lobby', pos: [10, 10], inspected: ['lobby/guide'], kind: 'bug', name: '舊', cards: [] });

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
  /** @type {any} */ storage: null,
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
  fetchJson: async () => ({}),
  assembleContent: async () => ({ start: { scene: 'lobby', at: [0, 0] }, scenes: { lobby: { walk: [0, 0, 100, 100], objects: [] } } }),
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
  browserStorage: () => fake.storage,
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
  fake.storage = memoryStorage({ [SAVE_KEY]: OLD });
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

/** 開機，拿到標題的 onEnter 與遊戲的假 ready、intro、start（start 照真的遊戲一樣把傳進來的存檔寫進 store）。 @param {{ ready?: () => Promise<void> }} [o] */
async function bootWithGame(o = {}) {
  /** @type {any} */
  let title;
  /** @type {any} */
  let store;
  fake.createTitle = (/** @type {any} */ opts) => {
    title = opts;
    return { render: () => {}, show: () => {}, renderNotice: () => {} };
  };
  const ready = vi.fn(/** @type {(sprites: unknown, save: any) => Promise<void>} */ (o.ready ?? (async () => {})));
  const intro = vi.fn(async (/** @type {any} */ _info) => {});
  const start = vi.fn((/** @type {unknown} */ _sprites, /** @type {any} */ save) => store.set(save));
  fake.createGame = (/** @type {any} */ opts) => {
    store = opts.store;
    return { ctx: { features: { list: [] } }, onMenu: () => {}, onFatal: () => {}, snapshot: () => ({}), ready, intro, start };
  };
  await boot();
  return { title, store, ready, intro, start };
}

const stored = () => JSON.parse(fake.storage.getItem(SAVE_KEY));

describe('從頭開始', () => {
  it('第一個場景準備失敗：storage 與記憶體都還是舊進度', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { title, store, start } = await bootWithGame({ ready: async () => { throw new Error('chunk'); } });
    await expect(title.onEnter(true)).rejects.toThrow('chunk');
    expect(start).not.toHaveBeenCalled();
    expect(stored().scene).toBe('lobby');
    expect(stored().inspected).toEqual(['lobby/guide']);
    expect(store.get().inspected).toEqual(['lobby/guide']);
  });

  it('還在準備（關頁）：storage 還是舊進度', async () => {
    const { title } = await bootWithGame({ ready: () => new Promise(() => {}) });
    void title.onEnter(true);
    for (let i = 0; i < 5; i += 1) await new Promise((resolve) => { setTimeout(resolve, 0); });
    expect(stored().inspected).toEqual(['lobby/guide']);
  });

  it('準備好、開場播完才寫新局：保留角色、暱稱，進度清空', async () => {
    const { title, ready, intro, start } = await bootWithGame();
    await title.onEnter(true);
    const fresh = ready.mock.calls[0][1];
    expect(fresh).toMatchObject({ scene: 'lobby', inspected: [], kind: 'bug', name: '舊' });
    expect(intro.mock.calls[0][0]).toMatchObject({ fresh: true, save: fresh });
    expect(start.mock.calls[0][1]).toMatchObject({ scene: 'lobby', inspected: [], kind: 'bug' });
    expect(stored()).toMatchObject({ scene: 'lobby', inspected: [], kind: 'bug', name: '舊' });
  });
});
