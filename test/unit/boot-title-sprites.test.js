// @ts-check
// 標題要的圖一直沒有 load／error：開始按鈕不能一直等。最多等 TITLE_SPRITE_WAIT_MS，逾時先用文字與色塊進遊戲，
// 圖晚到時再補上（標題的角色小圖、證據卡圖示），等完就清掉計時器。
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
  /** @type {any} */ sprites: null,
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
  openSprites: async () => fake.sprites,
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
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** 載入 main.js（一載入就開機），等開機的 Promise 都跑完（假時鐘）。 */
async function boot() {
  await import('../../public/js/main.js');
  await vi.advanceTimersByTimeAsync(1);
}

/** 標題的圖最多等多久（engine/sprites.js 的 TITLE_SPRITE_WAIT_MS）。 */
const TITLE_SPRITE_WAIT_MS = 8000;

/** 一直等不到的圖：load 回傳的 Promise 由測試決定什麼時候結束。 */
function hangingSprites() {
  /** @type {(ok: boolean) => void} */
  let finish = () => {};
  const urls = new Map();
  return {
    sprites: {
      load: vi.fn(() => new Promise((resolve) => { finish = resolve; })),
      imageUrl: (/** @type {string} */ name) => urls.get(name) ?? '',
      pending: () => 0,
    },
    arrive() {
      urls.set('icon-evidence', 'data:icon');
      finish(true);
    },
  };
}

/** @param {ReturnType<typeof hangingSprites>} art */
async function bootWithTitle(art) {
  vi.useFakeTimers();
  fake.sprites = art.sprites;
  /** @type {any} */
  let title;
  const titleApi = { render: () => {}, show: () => {}, renderNotice: () => {}, refreshSprites: vi.fn() };
  fake.createTitle = (/** @type {any} */ opts) => {
    title = opts;
    return titleApi;
  };
  const ready = vi.fn(async () => {});
  const start = vi.fn();
  fake.createGame = () => ({ ctx: { features: { list: [] } }, onMenu: () => {}, onFatal: () => {}, snapshot: () => ({}), ready, intro: async () => {}, start });
  vi.stubGlobal('document', {
    getElementById: (/** @type {string} */ id) => page[id] ?? null,
    createElement: (/** @type {string} */ tag) => new Node(tag),
    documentElement: { style: { setProperty: vi.fn() } },
  });
  await boot();
  return { title, titleApi, ready, start };
}

describe('標題的圖一直沒到', () => {
  it('按「繼續」最多等 TITLE_SPRITE_WAIT_MS 就進遊戲，不會一直停用', async () => {
    const art = hangingSprites();
    const { title, ready, start } = await bootWithTitle(art);
    const entering = title.onEnter(false);
    await vi.advanceTimersByTimeAsync(TITLE_SPRITE_WAIT_MS - 100);
    expect(ready).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    await entering;
    // 進遊戲（與標題閒置時的預載）拿到的是還沒載完的圖庫：先畫字與色塊，圖到了自己會畫上去
    expect(ready).toHaveBeenCalledWith(art.sprites, expect.anything());
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('圖晚到：補上證據卡圖示與標題的角色小圖', async () => {
    const art = hangingSprites();
    const { titleApi } = await bootWithTitle(art);
    await vi.advanceTimersByTimeAsync(TITLE_SPRITE_WAIT_MS + 10);
    const style = /** @type {any} */ (document.documentElement.style);
    expect(style.setProperty).not.toHaveBeenCalled();
    art.arrive();
    await vi.advanceTimersByTimeAsync(1);
    expect(style.setProperty).toHaveBeenCalledWith('--evidence-icon', 'url("data:icon")');
    expect(titleApi.refreshSprites).toHaveBeenCalledWith(art.sprites);
  });

  it('圖準時到：不留計時器', async () => {
    const art = hangingSprites();
    await bootWithTitle(art);
    art.arrive();
    await vi.advanceTimersByTimeAsync(1000); // 沒有 requestIdleCallback 時，標題的預載排在 750 毫秒後
    expect(vi.getTimerCount()).toBe(0);
  });
});
