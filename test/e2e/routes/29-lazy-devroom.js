// @ts-check
// 冒煙路線：開發者的小房間的程式與內容不在第一次下載裡，進房間前才載。
// - 從大廳開始：小房間那一包（程式與內容）完全不下載。
// - 冷啟動直接讀停在小房間的存檔：那一包在進遊戲前載好，進去就是完整的房間；面板裡展示的大圖載得出來。
// - 那一包很慢：走到後台門按「進入」，角色留在廣場等，提示條顯示「載入中」，到了才換過去。
// - 那一包的程式載不到：留在廣場、提示載入失敗；網路好了再走一次門就進得去。冷啟動也一樣：標題顯示載入失敗，再按一次就進去。
// - 發行版那一包的內容合成檔載不到：退回一個一個讀，照樣進得去。
import {
  advanceDialogue, check, closeSheet, enter, gameState, investigateObject, makeSave, noErrors, openGame, pointAtWorld, pressEnter, skipIntro,
  waitPlayable, waitRunnerClear, waitScene, waitState,
} from '../harness.js';
import { lookup } from '../../../public/js/engine/i18n.js';
import { dicts } from '../../helpers/content.js';
import { PLAZA_DOOR } from '../../../public/js/game/features/devroom/rules/access.js';

/** @typedef {{ browser: import('playwright-core').Browser, url: string, dist: boolean }} Env */

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** 小房間那一包的程式：開發版是功能模組的入口檔，發行版是帶雜湊的那一個檔（製作幕後是另一個檔，不算）。 @param {string} pathname */
const isCode = (pathname) => pathname === '/js/game/features/devroom.js' || /^\/js\/devroom-[0-9a-f]{12}\.js$/.test(pathname);
/** 發行版那一包的內容合成檔（開發版沒有，內容檔一個一個讀）。 @param {string} pathname */
const isContentBundle = (pathname) => /^\/bundle\/devroom-(?:zh-TW|en)-[0-9a-f]{12}\.json$/.test(pathname);
/** 小房間各自的內容檔（開發版開機就會讀一次來留核心要的欄位；發行版只有合成檔載不到時才讀）。 @param {string} pathname */
const isContentFile = (pathname) => /^\/content\/rooms\/devroom\/(?:devroom|making|zh-TW|en)\.json$/.test(pathname);

/**
 * 記下那一包的請求。
 * @param {import('playwright-core').BrowserContext} context
 */
function watchChunk(context) {
  const seen = { code: 0, bundle: 0, files: 0 };
  context.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (isCode(pathname)) seen.code += 1;
    if (isContentBundle(pathname)) seen.bundle += 1;
    if (isContentFile(pathname)) seen.files += 1;
  });
  return seen;
}

const QUIET = /** @type {const} */ ({ reducedMotion: 'reduce' });
/** 謝幕看完；亂跑的小蟲已經抓過（牠不會再出來，走路與點地面不會剛好碰到牠、跳出彩蛋的對話框）。 */
const FINALE = { achievements: { finale: 1765400000000 }, eggs: { found: ['bug'] } };
const lobbySave = () => makeSave({ scene: 'lobby', pos: [320, 268], inspected: ['lobby/guide', 'visited/lobby', 'lobby/__enter'] });
/** 謝幕之後、後台門已經找到，站在廣場。 */
const plazaSave = () => makeSave({
  scene: 'plaza', pos: [252, 213], cards: 'all',
  inspected: ['lobby/guide', 'visited/plaza', 'plaza/__enter', 'sanctum/finale', 'plaza/festival-lit', 'devroom/door-found'],
  ext: FINALE,
});
/** 停在小房間裡。 */
const devroomSave = () => makeSave({
  scene: 'devroom', pos: [320, 290], cards: 'all',
  inspected: ['lobby/guide', 'visited/plaza', 'visited/devroom', 'sanctum/finale', 'plaza/festival-lit', 'devroom/door-found', 'devroom/entered'],
  ext: FINALE,
});

/** 提示條現在寫的字（藏著就是空的）。 @param {import('playwright-core').Page} page */
const toastText = (page) => page.evaluate(() => {
  const toast = document.getElementById('toast');
  return toast && !toast.hidden ? toast.textContent?.trim() ?? '' : '';
});

/** 走到後台門前按「進入」。 @param {import('playwright-core').Page} page */
async function useDoor(page) {
  await waitState(page, (s, id) => s.running && !s.intro && !s.busy && !s.dialog && s.objects.some((/** @type {{ id: string }} */ obj) => obj.id === id), PLAZA_DOOR.id);
  await waitRunnerClear(page, ...PLAZA_DOOR.back);
  await pointAtWorld(page, ...PLAZA_DOOR.back);
  await pressEnter(page);
}

/**
 * 進了小房間、而且是完整的：小龍與回廣場的門都在（房間的物件由晚載的模組與內容提供），存檔記下進來過。
 * @param {import('playwright-core').Page} page
 */
async function insideDevroom(page) {
  await waitScene(page, 'devroom');
  await waitState(page, (s) => s.scene === 'devroom' && !s.busy && !s.loading
    && ['devroom-efina', 'door-plaza'].every((id) => s.objects.some((/** @type {{ id: string }} */ obj) => obj.id === id)));
  await waitState(page, (s) => s.inspected.includes('devroom/entered'));
  const state = await gameState(page);
  check(state.objects.length > 12, `小房間的展品要都在：只有 ${state.objects.length} 個物件`);
}

/** @param {Env} env */
async function coldLobby({ browser, url, dist }) {
  let seen = { code: 0, bundle: 0, files: 0 };
  const { page, context, errors } = await openGame(browser, url, { save: lobbySave(), context: QUIET, setup: async (ctx) => { seen = watchChunk(ctx); } });
  try {
    await enter(page);
    await skipIntro(page);
    await waitState(page, (s) => s.scene === 'lobby' && !s.loading);
    await sleep(1500); // 閒置時的預載也不該抓它
    check(seen.code === 0, `從大廳開始不該下載小房間的程式（${seen.code} 次）`);
    check(seen.bundle === 0, `從大廳開始不該下載小房間的內容合成檔（${seen.bundle} 次）`);
    if (dist) check(seen.files === 0, `發行版從大廳開始不該讀小房間的內容檔（${seen.files} 次）`);
    // 房間以外要的東西開機就有：地圖上的房間名字（字典留在核心的那幾個字）
    await page.click('#map-btn');
    await waitState(page, (s) => s.sheet === 'map');
    const name = lookup(dicts['zh-TW'], 'scene.devroom.name');
    check(typeof name === 'string' && name.length > 0, '字典要有小房間的名字');
    noErrors(errors);
  } finally {
    await context.close();
  }
}

/** @param {Env} env */
async function coldDevroom({ browser, url, dist }) {
  let seen = { code: 0, bundle: 0, files: 0 };
  const { page, context, errors } = await openGame(browser, url, { save: devroomSave(), context: QUIET, query: 'seed=7', setup: async (ctx) => { seen = watchChunk(ctx); } });
  try {
    await enter(page);
    await skipIntro(page);
    await insideDevroom(page);
    check(seen.code === 1, `小房間的程式要下載剛好一次（${seen.code} 次）`);
    if (dist) check(seen.bundle === 1 && seen.files === 0, `發行版的內容走合成檔、剛好一次（合成檔 ${seen.bundle} 次、個別檔 ${seen.files} 次）`);
    // 晚載的字也併進字典了：小龍開口說的是字典裡的字，不是鍵（進場那句會稍微晚一點出現）
    const spoke = await page.waitForFunction(() => {
      const box = document.querySelector('#dialogue');
      return Boolean(box) && !box?.hasAttribute('hidden') && (document.querySelector('#dialogue-text')?.textContent ?? '').length >= 4;
    }, null, { timeout: 4000 }).then(() => true, () => false);
    if (spoke) {
      const line = await page.evaluate(() => document.querySelector('#dialogue-text')?.textContent ?? '');
      check(!/devroom\.|^\w+(\.\w+)+$/.test(line), `對話要是字典裡的字：${line}`);
    }
    await advanceDialogue(page);
    // 面板裡展示的大圖：發行版雜湊檔名的對照表跟著這一包程式晚載，要查得到、圖真的載得出來
    await waitPlayable(page);
    await page.click('#menu-btn');
    await page.click('.menu-item[data-item="settings"]');
    await page.click('#sheet .lang-btn[data-lang="en"]');
    await page.waitForSelector('#sheet .lang-btn[data-lang="en"][aria-pressed="true"]');
    if (dist) check(seen.bundle === 2 && seen.files === 0, '換語言載入房間的新語言合成檔');
    await closeSheet(page);
    await investigateObject(page, 'easel');
    await advanceDialogue(page); // 展示品先說一句才開面板
    await waitState(page, (s) => s.sheet === 'devroom', null, { timeout: 12_000 });
    check((await page.locator('#sheet-title').textContent()) === lookup(dicts.en, 'devroom.exhibit.easel.name'), '展品標題使用晚載的英文');
    const picture = await page.waitForFunction(() => {
      const img = /** @type {HTMLImageElement | null} */ (document.querySelector('#sheet-body img'));
      return img?.complete && img.naturalWidth > 0 ? new URL(img.src).pathname : null;
    }, null, { timeout: 8000 }).then((handle) => handle.jsonValue());
    const expected = dist ? /^\/assets\/hashed\/devroom\/.+-[0-9a-f]{12}\.(?:webp|png)$/ : /^\/assets\/devroom\/.+\.png$/;
    check(expected.test(String(picture)), `展示圖的網址不對：${picture}`);
    await closeSheet(page);
    noErrors(errors);
  } finally {
    await context.close();
  }
}

/** @param {Env} env */
async function slowChunk({ browser, url }) {
  let release = () => {};
  /** @type {Promise<void>} */
  const gate = new Promise((resolve) => { release = resolve; });
  let released = false;
  const { page, context, errors } = await openGame(browser, url, {
    save: plazaSave(),
    context: QUIET,
    async setup(ctx) {
      await ctx.route((target) => isCode(target.pathname), async (route) => {
        await gate;
        await route.continue();
      });
    },
  });
  try {
    await enter(page);
    await skipIntro(page);
    await useDoor(page);
    // 程式還沒到：過場沒有開始，角色留在廣場、不能操作，提示條顯示載入中
    const loading = lookup(dicts['zh-TW'], 'ui.loading');
    await page.waitForFunction((text) => {
      const toast = document.getElementById('toast');
      return Boolean(toast) && !toast?.hidden && toast?.textContent?.trim() === text;
    }, loading, { timeout: 5000 });
    const waiting = await gameState(page);
    check(!released, '提示條要在程式到之前出現');
    check(waiting.scene === 'plaza' && waiting.busy && waiting.loading,
      `等那一包的時候要留在廣場：${JSON.stringify({ scene: waiting.scene, busy: waiting.busy, loading: waiting.loading })}`);
    released = true;
    release();
    await insideDevroom(page);
    check(await toastText(page) !== loading, '進去之後「載入中」要收掉');
    noErrors(errors);
  } finally {
    release();
    await context.close();
  }
}

/** @param {Env} env */
async function failingChunk({ browser, url }) {
  let broken = true;
  let tries = 0;
  const { page, context, errors } = await openGame(browser, url, {
    save: plazaSave(),
    context: QUIET,
    async setup(ctx) {
      await ctx.route((target) => isCode(target.pathname), (route) => {
        tries += 1;
        return broken ? route.fulfill({ status: 503, body: '' }) : route.continue();
      });
    },
  });
  try {
    await enter(page);
    await skipIntro(page);
    await useDoor(page);
    // 載不到：不換場景，留在廣場、放開操作，提示載入失敗
    const failed = lookup(dicts['zh-TW'], 'ui.loadFailed');
    await page.waitForFunction((text) => {
      const toast = document.getElementById('toast');
      return Boolean(toast) && !toast?.hidden && toast?.textContent?.trim() === text;
    }, failed, { timeout: 8000 });
    await waitState(page, (s) => s.scene === 'plaza' && !s.busy && !s.loading);
    const stuck = await gameState(page);
    check(stuck.scene === 'plaza' && stuck.running, `載不到要留在廣場：${stuck.scene}`);
    check(!stuck.inspected.includes('devroom/entered'), '沒進去就不該記下進過房間');
    const triesWhileBroken = tries;
    check(triesWhileBroken >= 1, '要試過下載那一包的程式');
    const expected = errors.filter((e) => /503|chunk devroom|Failed to load resource|Failed to fetch dynamically imported module/.test(e));
    check(expected.some((e) => e.includes('chunk devroom')), `載不到的原因要印出來：${JSON.stringify(errors)}`);
    // 網路好了：再走一次門就重新下載、進得去
    broken = false;
    await useDoor(page);
    await insideDevroom(page);
    check(tries > triesWhileBroken, '網路好了之後要重新下載');
    noErrors(errors.filter((e) => !expected.includes(e)));
  } finally {
    await context.close();
  }
}

/** @param {Env} env */
async function failingColdStart({ browser, url }) {
  let broken = true;
  let tries = 0;
  const { page, context, errors } = await openGame(browser, url, {
    save: devroomSave(),
    context: QUIET,
    query: 'seed=7',
    async setup(ctx) {
      await ctx.route((target) => isCode(target.pathname), (route) => {
        tries += 1;
        return broken ? route.fulfill({ status: 503, body: '' }) : route.continue();
      });
    },
  });
  try {
    // 存檔停在小房間、那一包載不到：按「繼續」留在標題，顯示載入失敗，按鈕可以再按
    const failed = lookup(dicts['zh-TW'], 'ui.loadFailed');
    await page.click('#btn-continue');
    await page.waitForFunction((text) => document.getElementById('loading')?.textContent?.trim() === text, failed, { timeout: 10_000 });
    check(await page.locator('#title').isVisible(), '載不到要留在標題畫面');
    check(await page.locator('#btn-continue').isEnabled(), '載不到之後「繼續」要能再按');
    const state = await gameState(page);
    check(!state?.running, '載不到就不該開始遊戲');
    const triesWhileBroken = tries;
    check(triesWhileBroken >= 1, '要試過下載那一包的程式');
    broken = false;
    await enter(page);
    await skipIntro(page);
    await insideDevroom(page);
    check(tries > triesWhileBroken, '再按一次要重新下載');
    const expected = errors.filter((e) => /503|chunk devroom|scene devroom|Failed to load resource|Failed to fetch dynamically imported module/.test(e));
    noErrors(errors.filter((e) => !expected.includes(e)));
  } finally {
    await context.close();
  }
}

/** 發行版：那一包的內容合成檔載不到 → 退回一個一個讀，照樣進得去。 @param {Env} env */
async function bundleFallback({ browser, url }) {
  let seen = { code: 0, bundle: 0, files: 0 };
  /** @type {string[]} */
  const warnings = [];
  const { page, context, errors } = await openGame(browser, url, {
    save: devroomSave(),
    context: QUIET,
    query: 'seed=7',
    async setup(ctx) {
      seen = watchChunk(ctx);
      await ctx.route((target) => isContentBundle(target.pathname), (route) => route.fulfill({ status: 503, body: '' }));
    },
  });
  page.on('console', (m) => { if (m.type() === 'warning') warnings.push(m.text()); });
  try {
    await enter(page);
    await skipIntro(page);
    await insideDevroom(page);
    check(seen.bundle >= 1 && seen.files === 3, `合成檔載不到要讀共用資料與該語言的字典（合成檔 ${seen.bundle} 次、個別檔 ${seen.files} 次）`);
    noErrors(errors.filter((e) => !/503|Failed to load resource/.test(e)));
  } finally {
    await context.close();
  }
}

export default {
  name: 'lazy-devroom',
  /** @param {{ browser: import('playwright-core').Browser, url: string }} env */
  async run({ browser, url }) {
    // 發行版沒有 /js/main.js（只有帶雜湊的檔）
    const dist = !(await fetch(`${url}/js/main.js`)).ok;
    const env = { browser, url, dist };
    await coldLobby(env);
    await coldDevroom(env);
    await slowChunk(env);
    await failingChunk(env);
    await failingColdStart(env);
    if (dist) await bundleFallback(env);
  },
};
