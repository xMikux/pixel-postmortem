// @ts-check
// 冒煙路線：圖分批載。
// - 冷啟動直接讀中段的存檔：只下載標題的背景、存檔那一間、主線下一間的背景，其他房間的都不抓；進去就有背景。
// - 目的地的背景很慢：角色留在原地等（過場還沒開始），提示條顯示「載入中」，圖到了才換過去。
// - 目的地的背景載不到：照樣換過去、合成一則警告（那張圖先不畫）；網路好了之後自己補上，不用重新整理。
import { allCards, check, enter, gameState, makeSave, noErrors, openGame, waitPlayable, waitScene, waitState } from '../harness.js';

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * 每個場景的背景圖網址（路徑）：從網站自己的圖檔清單查，開發版是 /assets/rooms/room-x.png，
 * 發行版是帶雜湊的檔名（內容跟別張圖相同的會共用那一張的網址，所以不能從檔名猜）。
 * @param {string} base
 * @returns {Promise<Map<string, string>>} 場景 id → 路徑
 */
async function roomPaths(base) {
  const [{ content }, manifest] = await Promise.all([
    import('../../helpers/content.js'),
    fetch(`${base}/assets/manifest.json`).then((res) => res.json()),
  ]);
  /** @type {Map<string, string>} */
  const paths = new Map();
  for (const [id, scene] of Object.entries(content.scenes)) {
    const entry = manifest[/** @type {string} */ (scene.bg)];
    const file = typeof entry === 'string' ? entry : entry?.file;
    if (file) paths.set(id, file.startsWith('/') ? file : `/assets/${file}`);
  }
  return paths;
}

/**
 * 畫布上有幾種顏色（每 8 px 取一點）。有背景時上百種；背景沒畫時只剩底色與幾個物件。
 * @param {import('playwright-core').Page} page
 */
const canvasColors = (page) => page.evaluate(() => {
  const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('game'));
  const g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  const { data } = g.getImageData(0, 0, canvas.width, canvas.height);
  const seen = new Set();
  for (let y = 4; y < canvas.height; y += 8) {
    for (let x = 4; x < canvas.width; x += 8) {
      const i = (y * canvas.width + x) * 4;
      seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
    }
  }
  return seen.size;
});

/** 從地圖走到某一間。 @param {import('playwright-core').Page} page @param {string} room */
async function mapTo(page, room) {
  await page.click('#map-btn');
  await waitState(page, (s) => s.sheet === 'map');
  await page.click(`[data-room="${room}"]`);
}

/**
 * 記下每個房間背景的請求（場景 id）。
 * @param {import('playwright-core').BrowserContext} context @param {Map<string, string>} paths
 */
function watchRooms(context, paths) {
  /** @type {string[]} */
  const rooms = [];
  context.on('request', (request) => {
    const { pathname } = new URL(request.url());
    for (const [id, path] of paths) if (path === pathname) rooms.push(id);
  });
  return rooms;
}

const midSave = () => makeSave({ scene: 'cluster', pos: [320, 274], cards: allCards().slice(0, 3), inspected: ['lobby/guide', 'cluster/__enter', 'services/__enter'] });
const lobbySave = () => makeSave({ scene: 'lobby', pos: [320, 268], inspected: ['lobby/guide', 'visited/lobby', 'lobby/__enter', 'services/__enter'] });
const QUIET = /** @type {const} */ ({ reducedMotion: 'reduce' });

/** @param {{ browser: import('playwright-core').Browser, url: string, paths: Map<string, string> }} env */
async function coldMidStory({ browser, url, paths }) {
  /** @type {string[]} */
  let rooms = [];
  const { page, context, errors } = await openGame(browser, url, { save: midSave(), context: QUIET, setup: async (ctx) => { rooms = watchRooms(ctx, paths); } });
  try {
    await enter(page);
    await waitPlayable(page);
    const state = await gameState(page);
    check(state.scene === 'cluster', `要從存檔的房間開始：${state.scene}`);
    check(rooms.includes('cluster'), `存檔那一間的背景要下載：${rooms.join('、')}`);
    await waitState(page, (s) => !s.loading);
    const colors = await canvasColors(page);
    check(colors > 100, `進去就要有背景（畫布只有 ${colors} 種顏色）`);
    // 閒置時先載主線的下一間（cluster 之後是 proddb），其他房間都不抓
    await sleep(1500);
    const extra = [...new Set(rooms)].filter((room) => !['lobby', 'cluster', 'proddb'].includes(room));
    check(extra.length === 0, `不該下載的房間背景：${extra.join('、')}（全部：${rooms.join('、')}）`);
    check(rooms.includes('proddb'), `閒置時要先載主線下一間：${rooms.join('、')}`);
    // 走到別間：那一間的背景這時才下載
    check(!rooms.includes('services'), '還沒去的房間不該先下載');
    await mapTo(page, 'services');
    await waitScene(page, 'services');
    await waitPlayable(page);
    check(rooms.includes('services'), '走過去時要下載那一間的背景');
    check(await canvasColors(page) > 100, '換場景後要有背景');
    noErrors(errors);
  } finally {
    await context.close();
  }
}

/** @param {{ browser: import('playwright-core').Browser, url: string, paths: Map<string, string> }} env */
async function slowBackground({ browser, url, paths }) {
  const DELAY_MS = 2500;
  let served = false;
  const { page, context, errors } = await openGame(browser, url, {
    save: lobbySave(),
    context: QUIET,
    async setup(ctx) {
      await ctx.route((target) => target.pathname === paths.get('services'), async (route) => {
        await sleep(DELAY_MS);
        served = true;
        await route.continue();
      });
    },
  });
  try {
    await enter(page);
    await waitPlayable(page);
    await mapTo(page, 'services');
    // 圖還沒到：過場沒有開始，角色留在大廳、不能操作，提示條顯示載入中
    await page.waitForFunction(() => {
      const toast = document.getElementById('toast');
      return Boolean(toast) && !toast?.hidden && Boolean(toast?.textContent?.trim());
    }, null, { timeout: DELAY_MS });
    const waiting = await gameState(page);
    check(!served, '提示條要在圖到之前出現');
    check(waiting.scene === 'lobby' && waiting.busy && waiting.loading, `等圖的時候要留在原地：${JSON.stringify({ scene: waiting.scene, busy: waiting.busy, loading: waiting.loading })}`);
    await waitScene(page, 'services');
    check(served, '圖到了才換場景');
    await waitPlayable(page);
    check(await page.locator('#toast').isHidden(), '換過去之後「載入中」要收掉');
    check(await canvasColors(page) > 100, '換過去就要有背景');
    noErrors(errors);
  } finally {
    await context.close();
  }
}

/** @param {{ browser: import('playwright-core').Browser, url: string, paths: Map<string, string> }} env */
async function failingBackground({ browser, url, paths }) {
  let broken = true;
  let tries = 0;
  /** @type {string[]} */
  const warnings = [];
  const { page, context, errors } = await openGame(browser, url, {
    save: lobbySave(),
    context: QUIET,
    async setup(ctx) {
      await ctx.route((target) => target.pathname === paths.get('services'), (route) => {
        tries += 1;
        return broken ? route.fulfill({ status: 503, body: '' }) : route.continue();
      });
    },
  });
  page.on('console', (m) => { if (m.type() === 'warning') warnings.push(m.text()); });
  try {
    await enter(page);
    await waitPlayable(page);
    await mapTo(page, 'services');
    // 載不到：照樣換過去、可以操作，只是那張背景先不畫
    await waitScene(page, 'services');
    await waitPlayable(page);
    const missing = warnings.filter((w) => w.includes('[sprites]') && w.includes(/** @type {string} */ (paths.get('services'))));
    check(missing.length === 1, `載不到要合成一則警告：${JSON.stringify(warnings)}`);
    const bare = await canvasColors(page);
    const start = (await gameState(page)).pos[0];
    await page.keyboard.down('ArrowRight');
    await waitState(page, (s, x) => s.pos[0] > x + 4, start);
    await page.keyboard.up('ArrowRight');
    // 網路好了：畫面每一幀都會再問那張圖，隔幾秒重試一次，背景自己補上
    const triesWhileBroken = tries;
    broken = false;
    await page.waitForFunction(() => {
      const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('game'));
      const g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
      const { data } = g.getImageData(0, 0, canvas.width, canvas.height);
      const seen = new Set();
      for (let y = 4; y < canvas.height; y += 8) for (let x = 4; x < canvas.width; x += 8) seen.add(data.slice((y * canvas.width + x) * 4, (y * canvas.width + x) * 4 + 3).join());
      return seen.size > 100;
    }, null, { timeout: 12_000, polling: 250 });
    check(tries > triesWhileBroken, '網路好了之後要再試一次');
    check(bare < 100, `背景載不到時不該有背景（畫布有 ${bare} 種顏色）`);
    check(warnings.filter((w) => w.includes('[sprites]')).length === 1, `重試期間不再警告：${JSON.stringify(warnings)}`);
    // 預期的錯誤只有那張圖的 503
    const other = errors.filter((e) => !e.includes(/** @type {string} */ (paths.get('services'))) && !/503/.test(e));
    noErrors(other);
  } finally {
    await context.close();
  }
}

export default {
  name: 'staged-assets',
  /** @param {{ browser: import('playwright-core').Browser, url: string }} env */
  async run({ browser, url }) {
    const env = { browser, url, paths: await roomPaths(url) };
    await coldMidStory(env);
    await slowBackground(env);
    await failingBackground(env);
  },
};
