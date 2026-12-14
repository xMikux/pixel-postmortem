// @ts-check
// 冒煙路線：樣式表分段載。一開始只載擋第一次繪製的那幾張（發行版合成一張），其他的要用時才載，而且要先載好才顯示。
// - 標題畫面：晚載的樣式表都還沒到，標題、設定、關於照樣是完整的樣子；按「成就」要等樣式表到了才開面板。
// - 進遊戲：遊戲畫面的樣式表到齊才換過去；只有某些房間用的這時不抓。背包、地圖、圖鑑、選單、成就第一次開都有樣式。
// - 換場景：目的地的樣式表很慢時角色留在原地等，到了才換；第一次開那一間的面板就有樣式。
// - 樣式表載不到：照樣換過去、說一次原因；網路好了之後下次進場景會重新載，不用重新整理。
// - 直接從存檔進到祭典廣場、開發者房間：那一間的面板第一次開就有樣式。
// 「畫面上有元素符合還沒載好的樣式表」由 harness 的 watchStyles 每條路線都在看（會變成 console.error）。
import assert from 'node:assert/strict';
import {
  advanceDialogue, allCards, check, clickObject, closeSheet, enter, gameState, investigateObject, makeSave, noErrors, openGame, skipIntro,
  waitDialogue, waitPlayable, waitScene, waitState,
} from '../harness.js';
import { content as loaded } from '../../helpers/content.js';

const content = /** @type {import('../../../types/ctx').Content} */ (loaded);
const toCauses = content.scenes.platformdb.objects.find((obj) => obj.door?.to === 'causes');
const pedestal = content.scenes.causes.objects.find((obj) => obj.pedestal === 2);
assert.ok(toCauses && pedestal);

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const QUIET = /** @type {const} */ ({ reducedMotion: 'reduce' });
/** 一開始就載的樣式表：開發版五張，發行版合成 core。 */
const CORE = ['core', 'tokens', 'game', 'version', 'fx', 'music'];
/** 進遊戲前要到齊的。 */
const GAME = ['art', 'intro', 'plaza', 'achicons', 'eggs', 'collection', 'mobilehints'];
/** 只有某些房間用的。 */
const ROOMS = ['review', 'event1208', 'devroom-making', 'devroom'];

/** /css/plaza.css、/css/plaza-0123456789ab.css → plaza @param {string} pathname */
const sheetName = (pathname) => pathname.replace(/^.*\/css\//, '').replace(/(?:-[a-f0-9]{12})?\.css$/, '');

/**
 * 攔住晚載的樣式表（names 沒給就是全部晚載的），呼叫 release 才放行；fail 設成 true 時回 503。
 * harness 的樣式檢查自己抓的那一份（?style-watch）不攔。
 * @param {import('playwright-core').BrowserContext} context @param {string[]} [names]
 */
async function holdStyles(context, names) {
  /** @type {(() => void)[]} */
  const waiting = [];
  const hold = {
    open: false,
    fail: false,
    /** @type {string[]} 被要過的樣式表 */
    asked: [],
    release() {
      hold.open = true;
      for (const go of waiting.splice(0)) go();
    },
  };
  await context.route((target) => {
    if (!target.pathname.startsWith('/css/') || target.search.includes('style-watch')) return false;
    const name = sheetName(target.pathname);
    return names ? names.includes(name) : !CORE.includes(name);
  }, async (route) => {
    hold.asked.push(sheetName(new URL(route.request().url()).pathname));
    if (hold.fail) return route.fulfill({ status: 503, body: '' });
    if (!hold.open) await new Promise((resolve) => { waiting.push(() => resolve(undefined)); });
    return route.continue();
  });
  return hold;
}

/** 已經載好的樣式表。 @param {import('playwright-core').Page} page @returns {Promise<string[]>} */
const loadedSheets = (page) => page.evaluate(() => [...document.querySelectorAll('link[rel="stylesheet"]')]
  .filter((link) => /** @type {HTMLLinkElement} */ (link).sheet)
  .map((link) => new URL(/** @type {HTMLLinkElement} */ (link).href).pathname)).then((paths) => paths.map(sheetName));

/**
 * 這張樣式表載好了，而且畫面上看得到的元素真的用到它（至少一條規則對得上）。
 * @param {import('playwright-core').Page} page @param {string} name
 */
const styledBy = (page, name) => page.evaluate((wanted) => {
  const link = /** @type {HTMLLinkElement | undefined} */ ([...document.querySelectorAll('link[rel="stylesheet"]')]
    .find((node) => new RegExp(`/css/${wanted}(?:-[a-f0-9]{12})?\\.css$`).test(new URL(/** @type {HTMLLinkElement} */ (node).href).pathname)));
  if (!link?.sheet) return false;
  /** @param {CSSRuleList} list @returns {boolean} */
  const used = (list) => [...list].some((rule) => {
    if (rule instanceof CSSStyleRule) {
      try {
        return [...document.querySelectorAll(rule.selectorText.replace(/::[\w-]+/g, ''))].some((node) => node.checkVisibility());
      } catch {
        return false;
      }
    }
    return 'cssRules' in rule && used(/** @type {CSSGroupingRule} */ (rule).cssRules);
  });
  return used(link.sheet.cssRules);
}, name);

/** @param {string[]} have @param {string[]} want */
const missing = (have, want) => want.filter((name) => !have.includes(name));

const lobbySave = () => makeSave({ scene: 'lobby', pos: [320, 268], inspected: ['lobby/guide', 'visited/lobby', 'lobby/__enter'] });
const beforeCauses = () => makeSave({
  scene: 'platformdb', pos: [507, 263], cards: allCards().filter((id) => id !== 'ev-rootcause' && id !== 'ev-afterfix'),
  inspected: ['platformdb/__enter', 'visited/platformdb', 'visited/causes', 'causes/__enter'],
});

/** 開一個 #sheet 的面板、確認有樣式、關掉。 @param {import('playwright-core').Page} page @param {string} button @param {string} what */
async function openAndClose(page, button, what) {
  await page.click(button);
  await page.waitForSelector('#sheet:not([hidden])', { timeout: 5000 }).catch(() => check(false, `${what}的面板要打開`));
  await closeSheet(page);
}

/** @param {{ browser: import('playwright-core').Browser, url: string }} env */
async function titleWithoutLazy({ browser, url }) {
  /** @type {Awaited<ReturnType<typeof holdStyles>> | undefined} */
  let hold;
  const { page, context, errors } = await openGame(browser, url, { context: QUIET, setup: async (ctx) => { hold = await holdStyles(ctx); } });
  try {
    assert.ok(hold);
    const first = await loadedSheets(page);
    check(first.length > 0 && first.every((name) => CORE.includes(name)), `標題畫面出來時只有一開始就要的樣式表：${first.join('、')}`);
    // 擋第一次繪製的 <link> 只有那幾張（發行版一張）：看伺服器給的 HTML，不看執行中才接上去的
    const html = await page.evaluate(() => fetch(location.pathname).then((res) => res.text()));
    const blocking = [...html.matchAll(/<link rel="?stylesheet"? href="?([^"> ]+)/g)].map((m) => sheetName(m[1]));
    check(blocking.length === first.length && missing(first, blocking).length === 0, `HTML 裡的樣式表 <link> 都是一開始就要的：${blocking.join('、')}`);
    check(blocking.length === (blocking.includes('core') ? 1 : 5), `發行版只有一張、開發版五張：${blocking.join('、')}`);
    await openAndClose(page, '#btn-settings', '標題的設定');
    await page.click('#btn-about');
    await page.waitForSelector('#about:not([hidden])');
    await page.click('#btn-about-back');
    // 成就面板要用遊戲畫面的樣式表：還沒到就先不開
    await page.click('#btn-achievements');
    await sleep(500);
    check(await page.locator('#sheet').isHidden(), '樣式表還沒到，成就面板不該先打開');
    hold.release();
    await page.waitForSelector('#sheet:not([hidden])', { timeout: 5000 });
    const now = await loadedSheets(page);
    check(missing(now, GAME).length === 0, `成就面板打開時遊戲畫面的樣式表都要載好，缺：${missing(now, GAME).join('、')}`);
    for (const name of ['plaza', 'achicons', 'collection']) check(await styledBy(page, name), `成就面板要有 ${name} 的樣式`);
    // 晚載的 <link> 都接在自己的標記後面：樣式表的先後（層疊順序）跟標記的順序一樣
    const misplaced = await page.evaluate(() => [...document.querySelectorAll('head > link[rel="stylesheet"]')].filter((link) => {
      const href = link.getAttribute('href');
      const mark = document.querySelector(`meta[name="stylesheet"][content="${href}"]`);
      return mark && link.previousElementSibling !== mark;
    }).map((link) => link.getAttribute('href')));
    check(misplaced.length === 0, `晚載的樣式表要接在自己的標記後面：${misplaced.join('、')}`);
    await closeSheet(page);
    noErrors(errors);
  } finally {
    await context.close();
  }
}

/** @param {{ browser: import('playwright-core').Browser, url: string }} env */
async function enterWaitsForStyles({ browser, url }) {
  /** @type {Awaited<ReturnType<typeof holdStyles>> | undefined} */
  let hold;
  const { page, context, errors } = await openGame(browser, url, {
    save: lobbySave(), context: QUIET, setup: async (ctx) => { hold = await holdStyles(ctx, GAME); },
  });
  try {
    assert.ok(hold);
    await page.click('#btn-continue');
    await sleep(600);
    check(await page.locator('#app').isHidden(), '遊戲畫面的樣式表還沒到，不該先換到遊戲畫面');
    hold.release();
    await page.waitForSelector('#app:not([hidden])', { timeout: 15_000 });
    const atEntry = await loadedSheets(page);
    check(missing(atEntry, GAME).length === 0, `換到遊戲畫面時樣式表要到齊，缺：${missing(atEntry, GAME).join('、')}`);
    await waitPlayable(page);
    check(await styledBy(page, 'art'), '上方列的背包鈕要有圖示的樣式');
    await openAndClose(page, '#bag-btn', '背包');
    await openAndClose(page, '#map-btn', '地圖');
    await openAndClose(page, '#eggs-btn', '圖鑑');
    await page.click('#menu-btn');
    await page.waitForSelector('#sheet .menu-item');
    await page.locator('#sheet .menu-item').first().click(); // 第一顆是成就
    await waitState(page, (s) => s.sheet === 'achievements');
    check(await styledBy(page, 'achicons'), '遊戲中的成就面板要有樣式');
    await closeSheet(page);
    // 只有某些房間用的樣式表到這裡都還沒抓（大廳的下一間不用它們）
    await sleep(1200);
    const rooms = (await loadedSheets(page)).filter((name) => ROOMS.includes(name));
    check(rooms.length === 0, `還沒去的房間的樣式表不該先載：${rooms.join('、')}`);
    noErrors(errors);
  } finally {
    await context.close();
  }
}

/** @param {{ browser: import('playwright-core').Browser, url: string }} env */
async function slowRoomStyles({ browser, url }) {
  /** @type {Awaited<ReturnType<typeof holdStyles>> | undefined} */
  let hold;
  const { page, context, errors } = await openGame(browser, url, {
    save: beforeCauses(), context: QUIET, setup: async (ctx) => { hold = await holdStyles(ctx, ['review']); },
  });
  try {
    assert.ok(hold);
    await enter(page);
    await waitPlayable(page);
    await clickObject(page, /** @type {string} */ (toCauses?.id));
    // 走到門口之後：樣式表還沒到，過場沒有開始，角色留在原地、提示條顯示載入中
    await waitState(page, (s) => s.busy && s.loading, null, { timeout: 12_000 });
    await page.waitForFunction(() => {
      const toast = document.getElementById('toast');
      return Boolean(toast) && !toast?.hidden && Boolean(toast?.textContent?.trim());
    }, null, { timeout: 5000 });
    const waiting = await gameState(page);
    check(waiting.scene === 'platformdb', `等樣式表的時候要留在原地：${waiting.scene}`);
    check(hold.asked.includes('review'), '進場景前要去載那一間的樣式表');
    hold.release();
    await waitScene(page, 'causes');
    check((await loadedSheets(page)).includes('review'), '換過去的時候樣式表已經載好');
    await waitPlayable(page);
    await investigateObject(page, /** @type {string} */ (pedestal?.id));
    await page.waitForSelector('#sheet:not([hidden])');
    check(await styledBy(page, 'review'), '台座的面板第一次開就要有樣式');
    await closeSheet(page);
    noErrors(errors);
  } finally {
    await context.close();
  }
}

/** 從地圖走到某一間。 @param {import('playwright-core').Page} page @param {string} room */
async function mapTo(page, room) {
  await page.click('#map-btn');
  await waitState(page, (s) => s.sheet === 'map');
  await page.click(`[data-room="${room}"]`);
  await waitScene(page, room);
  await waitPlayable(page);
}

/** @param {{ browser: import('playwright-core').Browser, url: string }} env */
async function failingRoomStyles({ browser, url }) {
  /** @type {Awaited<ReturnType<typeof holdStyles>> | undefined} */
  let hold;
  /** @type {string[]} */
  const warnings = [];
  const { page, context, errors } = await openGame(browser, url, {
    save: beforeCauses(),
    context: QUIET,
    async setup(ctx) {
      hold = await holdStyles(ctx, ['review']);
      hold.fail = true;
    },
  });
  page.on('console', (m) => { if (m.type() === 'warning') warnings.push(m.text()); });
  try {
    assert.ok(hold);
    await enter(page);
    await waitPlayable(page);
    await clickObject(page, /** @type {string} */ (toCauses?.id));
    // 載不到：照樣換過去、可以操作
    await waitScene(page, 'causes');
    await waitPlayable(page);
    const told = warnings.filter((w) => w.includes('[styles]') && w.includes('review'));
    check(told.length === 1, `樣式表載不到要說一次：${JSON.stringify(warnings)}`);
    check(!(await loadedSheets(page)).includes('review'), '這時那張樣式表還沒有');
    const tries = hold.asked.length;
    // 網路好了：下次進場景會重新載，不用重新整理
    hold.fail = false;
    hold.release();
    await mapTo(page, 'platformdb');
    await mapTo(page, 'causes');
    check(hold.asked.length > tries, '網路好了之後要再試一次');
    check((await loadedSheets(page)).includes('review'), '再進場景時樣式表載好了');
    await investigateObject(page, /** @type {string} */ (pedestal?.id));
    await page.waitForSelector('#sheet:not([hidden])');
    check(await styledBy(page, 'review'), '補上之後，台座的面板有樣式');
    await closeSheet(page);
    check(warnings.filter((w) => w.includes('[styles]')).length === 1, `之後不再警告：${JSON.stringify(warnings)}`);
    // 預期的錯誤只有那張樣式表的 503
    noErrors(errors.filter((e) => !(/503/.test(e) && /review/.test(e)) && !/Failed to load resource.*503/.test(e)));
  } finally {
    await context.close();
  }
}

/** @param {{ browser: import('playwright-core').Browser, url: string }} env */
async function roomPanelsFromSave({ browser, url }) {
  // 祭典廣場：繪馬架的紀錄面板（event1208.css）
  const plaza = makeSave({
    scene: 'plaza', pos: [252, 213], cards: 'all',
    inspected: ['lobby/guide', 'plaza/__enter', 'visited/plaza', 'sanctum/finale', 'plaza/festival-lit'],
    ext: { achievements: { finale: 1765400000000 } },
  });
  const first = await openGame(browser, url, { save: plaza, context: QUIET });
  try {
    await enter(first.page);
    await skipIntro(first.page);
    await waitState(first.page, (s) => s.scene === 'plaza' && s.running && !s.intro && !s.busy);
    await advanceDialogue(first.page);
    check((await loadedSheets(first.page)).includes('event1208'), '從存檔直接進祭典廣場：那一間的樣式表要載好');
    check(!(await loadedSheets(first.page)).includes('devroom'), '開發者房間的樣式表這時不該載');
    await clickObject(first.page, 'ema');
    await waitState(first.page, (s) => s.sheet === 'event1208', null, { timeout: 12_000 });
    check(await styledBy(first.page, 'event1208'), '繪馬架的紀錄面板第一次開就要有樣式');
    await closeSheet(first.page);
    noErrors(first.errors);
  } finally {
    await first.context.close();
  }

  // 開發者房間：展示品的面板（devroom.css）與水晶球的製作紀錄（devroom-making.css，程式是動態 import 的）
  const devroom = makeSave({
    scene: 'devroom', pos: [320, 290], cards: 'all',
    inspected: ['lobby/guide', 'visited/plaza', 'visited/devroom', 'sanctum/finale', 'plaza/festival-lit', 'devroom/door-found', 'devroom/entered'],
    ext: { achievements: { finale: 1765400000000 } },
  });
  const second = await openGame(browser, url, { save: devroom, context: QUIET, query: 'seed=7' });
  try {
    const { page } = second;
    await enter(page);
    await skipIntro(page);
    await waitDialogue(page, 3000).catch(() => {});
    await advanceDialogue(page);
    await waitState(page, (s) => s.scene === 'devroom' && s.running && !s.busy && !s.dialog);
    const have = await loadedSheets(page);
    check(have.includes('devroom') && have.includes('devroom-making'), `從存檔直接進開發者房間：那一間的樣式表要載好（${have.join('、')}）`);
    await investigateObject(page, 'plaque');
    await advanceDialogue(page); // 展示品先說一句才開面板
    await waitState(page, (s) => s.sheet === 'devroom', null, { timeout: 12_000 });
    check(await styledBy(page, 'devroom'), '展示品的面板第一次開就要有樣式');
    await closeSheet(page);
    await waitPlayable(page);
    await investigateObject(page, 'orb');
    await advanceDialogue(page);
    await waitState(page, (s) => s.sheet === 'devroom-making', null, { timeout: 12_000 });
    check(await styledBy(page, 'devroom-making'), '製作紀錄的面板第一次開就要有樣式');
    await closeSheet(page);
    noErrors(second.errors);
  } finally {
    await second.context.close();
  }
}

export default {
  name: 'lazy-styles',
  /** @param {{ browser: import('playwright-core').Browser, url: string }} env */
  async run(env) {
    await titleWithoutLazy(env);
    await enterWaitsForStyles(env);
    await slowRoomStyles(env);
    await failingRoomStyles(env);
    await roomPanelsFromSave(env);
  },
};
