// @ts-check
// 冒煙路線：一個動作只寫一次主存檔，而且第一筆就是完整的。
// 用真的遊戲入口（按空白鍵調查、點圖鑑的道具、跟攻擊者說話讓影子跑完），在頁面包一層 Storage.prototype.setItem，
// 記下每一筆 pixel-postmortem-save 與 pixel-postmortem-keep 的寫入：
// - 找到第 37 個彩蛋：主存檔一筆，裡面已經有新彩蛋、稱號成就、目前的場景、位置、旗標；成就備份在主存檔之後才寫。
// - 圖鑑換道具：主存檔一筆，裡面是新的道具。
// - 防守房間影子跑完：主存檔一筆，裡面有這次的組合、場景、位置、旗標。
// 每一種都重新整理一次，從 storage 讀回來：存檔裡不認得的 ext 鍵（future-mod）還在。
// 另外（唯讀提示在 title.js）：同一個 context 兩頁，第二頁把主存檔與成就備份換成新版的之後，
// 第一頁在標題畫面換角色、換語言、進遊戲、回標題，兩個鍵都維持原字串，標題下方一直顯示「存檔來自比較新版」。
import {
  advanceDialogue, allCards, blockAnalytics, check, closeSheet, enter, gameState, makeSave, nextFrames, noErrors, readSaveData,
  SAVE_KEY, waitDialogue, waitPlayable, waitState,
} from '../harness.js';
import { content as loaded } from '../../helpers/content.js';
import { readFileSync } from 'node:fs';

const content = /** @type {import('../../../types/ctx').Content} */ (loaded);
const KEEP_KEY = 'pixel-postmortem-keep';
const FUTURE = { 'future-mod': { keep: 'me', n: [1, 2, 3] } };
/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** @typedef {{ k: string, v: string }} Write */

/**
 * 開一個新的瀏覽器 context：第一次載入時寫好存檔，之後每次載入（含重新整理）都記下兩個鍵的寫入。
 * @param {import('playwright-core').Browser} browser @param {string} url @param {object} save
 */
async function openCounting(browser, url, save) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block', locale: 'zh-TW', reducedMotion: 'reduce' });
  await blockAnalytics(context);
  const page = await context.newPage();
  /** @type {string[]} */
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });
  page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(url)) errors.push(`${r.status()} ${r.url()}`); });
  await page.addInitScript(({ key, keep, data }) => {
    if (!sessionStorage.getItem('e2e-seeded')) {
      sessionStorage.setItem('e2e-seeded', '1');
      localStorage.setItem(key, JSON.stringify(data));
      localStorage.removeItem(keep);
    }
    /** @type {{ k: string, v: string }[]} */
    const writes = [];
    /** @type {any} */ (globalThis).__writes = writes;
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function patched(k, v) {
      if (k === key || k === keep) writes.push({ k, v: String(v) });
      return setItem.call(this, k, v);
    };
  }, { key: SAVE_KEY, keep: KEEP_KEY, data: save });
  await page.goto(`${url}/?mute=1`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.querySelector('#btn-start')?.textContent?.trim(), null, { timeout: 20_000 });
  return { page, context, errors };
}

/** 拿走目前記下的寫入（之後重新記）。 @param {import('playwright-core').Page} page @returns {Promise<Write[]>} */
function takeWrites(page) {
  return page.evaluate(() => /** @type {any} */ (globalThis).__writes.splice(0));
}

/** 只留主存檔的寫入，解析好。 @param {Write[]} writes */
const mainWrites = (writes) => writes.filter((w) => w.k === SAVE_KEY).map((w) => JSON.parse(w.v));

/** 進遊戲、把進場對話看完、等到可以操作。 @param {import('playwright-core').Page} page */
async function enterPlayable(page) {
  await enter(page);
  await waitState(page, (s) => s.running && !s.intro && !s.busy, null, { timeout: 15_000 });
  await waitDialogue(page, 1200);
  await waitPlayable(page);
}

/**
 * 第一筆主存檔就是完整的：場景、位置、旗標跟遊戲現在的狀態一樣，不認得的 ext 鍵還在。
 * @param {any} saved @param {any} state pixelRpg.state @param {string} what
 */
function checkComplete(saved, state, what) {
  check(saved.scene === state.scene, `${what}：存檔的場景是 ${state.scene}（${saved.scene}）`);
  const round = (/** @type {number} */ n) => Math.round(n * 10) / 10;
  check(saved.pos?.[0] === round(state.pos[0]) && saved.pos?.[1] === round(state.pos[1]), `${what}：存檔的位置是目前位置（${saved.pos} / ${state.pos}）`);
  check(JSON.stringify([...saved.inspected].sort()) === JSON.stringify([...state.inspected].sort()), `${what}：存檔的旗標跟遊戲裡一樣`);
  check(JSON.stringify(saved.ext?.['future-mod']) === JSON.stringify(FUTURE['future-mod']), `${what}：不認得的 ext.future-mod 還在`);
}

/** 重新整理之後從 storage 讀：不認得的 ext 鍵還在；再進遊戲（開始時會存一次）也還在。 @param {import('playwright-core').Page} page @param {string} what */
async function checkReload(page, what, extra = (/** @type {any} */ _s) => true) {
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => {
    const btn = /** @type {HTMLElement | null} */ (document.querySelector('#btn-continue'));
    return Boolean(btn?.textContent?.trim()) && !btn?.hidden;
  }, null, { timeout: 20_000 });
  const before = await readSaveData(page);
  check(JSON.stringify(before.ext?.['future-mod']) === JSON.stringify(FUTURE['future-mod']), `${what}：重新整理後 ext.future-mod 還在`);
  check(extra(before), `${what}：重新整理後讀回這次的資料`);
  await enterPlayable(page);
  const after = await readSaveData(page);
  check(JSON.stringify(after.ext?.['future-mod']) === JSON.stringify(FUTURE['future-mod']), `${what}：再進遊戲存過一次後 ext.future-mod 還在`);
  check(extra(after), `${what}：再進遊戲後這次的資料還在`);
}

/** @param {import('playwright-core').Browser} browser @param {string} url */
async function eggsRoute(browser, url) {
  const own = content.eggs?.list.filter((e) => !e.ref && !e.flag && !e.runner && content.scenes[e.scene ?? ''] && e.group !== 'dragon') ?? [];
  const found = own.filter((e) => e.id !== 'plant').slice(0, 36).map((e) => e.id);
  check(found.length === 36, '範例：先找到 36 個彩蛋');
  const save = makeSave({ scene: 'lobby', pos: [83, 210], ext: { eggs: { found, hat: null }, ...FUTURE } });
  const { page, context, errors } = await openCounting(browser, url, save);
  try {
    await enterPlayable(page);
    check((await gameState(page)).focus === 'egg-plant', '站在盆栽旁邊（焦點是盆栽的彩蛋）');

    // ── 找到第 37 個 ──
    await takeWrites(page);
    await page.keyboard.press('Space');
    await waitState(page, (s) => s.dialog || s.sheet);
    await advanceDialogue(page);
    await waitState(page, (s) => s.sheet === 'eggs-unlock' || s.sheet, null, { timeout: 5000 });
    await sleep(800);
    let writes = await takeWrites(page);
    let main = mainWrites(writes);
    let state = await gameState(page);
    check(main.length === 1, `找到彩蛋只寫一次主存檔（寫了 ${main.length} 次）`);
    check(main[0].ext.eggs.found.includes('plant'), '第一筆就有新的彩蛋');
    check(main[0].ext.eggs.title === true, '第一筆就有稱號');
    check(main[0].ext.achievements?.['eggs-37'] > 0, '第一筆就有稱號成就（同一次寫入）');
    checkComplete(main[0], state, '找到彩蛋');
    const mainAt = writes.findIndex((w) => w.k === SAVE_KEY);
    const keepAt = writes.findIndex((w) => w.k === KEEP_KEY && JSON.parse(w.v).achievements?.['eggs-37']);
    check(keepAt > mainAt, '成就備份在主存檔寫成功之後才寫');
    await closeSheet(page);
    await advanceDialogue(page);
    await waitPlayable(page);

    // ── 圖鑑換道具 ──
    await takeWrites(page);
    await page.click('#eggs-btn');
    await page.click('#sheet .tab-btn[data-page="items"]');
    const item = await page.evaluate(() => {
      const btn = /** @type {HTMLButtonElement | null} */ (document.querySelector('#sheet .egg-item:not([disabled])[aria-pressed="false"]'));
      return btn?.dataset.item ?? null;
    });
    check(Boolean(item), '道具頁有一個可以換的道具');
    await page.click(`#sheet .egg-item[data-item="${item}"]`);
    await nextFrames(page, 4);
    await sleep(500);
    writes = await takeWrites(page);
    main = mainWrites(writes);
    state = await gameState(page);
    check(main.length === 1, `換道具只寫一次主存檔（寫了 ${main.length} 次）`);
    check(main[0].ext.eggs.hat === item, `第一筆就是新的道具（${main[0].ext.eggs.hat} / ${item}）`);
    checkComplete(main[0], state, '換道具');
    await closeSheet(page);

    await checkReload(page, '彩蛋', (s) => s.ext?.eggs?.found?.includes('plant') && s.ext?.eggs?.hat === item && s.ext?.achievements?.['eggs-37'] > 0);
    noErrors(errors);
  } finally {
    await context.close();
  }
}

/** @param {import('playwright-core').Browser} browser @param {string} url */
async function defenseRoute(browser, url) {
  const save = makeSave({
    scene: 'defend', pos: [104, 300], cards: allCards().filter((id) => id !== 'ev-afterfix'),
    inspected: ['lobby/guide', 'defend/__enter', 'visited/defend'],
    // 不是最好的組合、也不是 12/8 那天的（不會順便解開小成就）
    ext: { defend: { built: ['m1', 'm2', 'm3'], tried: ['m4+m5+m6'], walls: {}, achievement: false }, ...FUTURE },
  });
  const { page, context, errors } = await openCounting(browser, url, save);
  try {
    await enterPlayable(page);
    check((await gameState(page)).focus === 'attacker', '站在攻擊者旁邊');
    await page.keyboard.press('Space');
    await waitState(page, (s) => s.dialog);
    await takeWrites(page); // 跟攻擊者說話（調查旗標）是另一個動作；從影子開始跑算起
    await advanceDialogue(page);
    await waitState(page, (s) => s.sheet === 'defense-result', null, { timeout: 20_000 });
    await sleep(800);
    const main = mainWrites(await takeWrites(page));
    const state = await gameState(page);
    check(main.length === 1, `影子跑完只寫一次主存檔（寫了 ${main.length} 次）`);
    check(JSON.stringify(main[0].ext.defend.tried) === JSON.stringify(['m4+m5+m6', 'm1+m2+m3']), `第一筆就有這次的組合（${main[0].ext.defend.tried}）`);
    check(main[0].inspected.includes('defend/attacker'), '第一筆有調查旗標');
    checkComplete(main[0], state, '影子跑完');
    await closeSheet(page);
    await checkReload(page, '防守', (s) => s.ext?.defend?.tried?.includes('m1+m2+m3'));
    noErrors(errors);
  } finally {
    await context.close();
  }
}

const NEWER_TEXT = Object.fromEntries(['zh-TW', 'en'].map((lang) => [lang,
  JSON.parse(readFileSync(new URL(`../../../public/content/shared/i18n/${lang}/save.json`, import.meta.url), 'utf8')).save.newer]));

/** @param {import('playwright-core').Browser} browser @param {string} url */
async function newerTabRoute(browser, url) {
  const save = makeSave({ scene: 'lobby', pos: [320, 268], ext: { ...FUTURE } });
  const { page, context, errors } = await openCounting(browser, url, save);
  try {
    const newerMain = JSON.stringify({ v: 99, future: { id: 'preserve' } });
    const newerKeep = JSON.stringify({ achievements: { 'newer-only': 123 }, stone: 15 });
    // 別的分頁用新版程式寫了兩個鍵（同一個 origin 共用 localStorage；這裡直接寫，效果一樣）
    await page.evaluate(([key, keep, main, k]) => { localStorage.setItem(key, main); localStorage.setItem(keep, k); }, [SAVE_KEY, KEEP_KEY, newerMain, newerKeep]);
    const keys = () => page.evaluate(([key, keep]) => [localStorage.getItem(key), localStorage.getItem(keep)], [SAVE_KEY, KEEP_KEY]);
    const notice = () => page.evaluate(() => document.querySelector('#loading')?.textContent ?? '');
    await page.locator('.kind-btn').nth(1).click();
    check(JSON.stringify(await keys()) === JSON.stringify([newerMain, newerKeep]), '換角色之後兩個鍵都沒動');
    check(await notice() === NEWER_TEXT['zh-TW'], '換角色（第一次寫入時轉唯讀）之後，標題下方就顯示新版提示');
    await page.click('.lang-btn[data-lang="en"]');
    await page.waitForSelector('html[lang="en"]');
    check(await notice() === NEWER_TEXT.en, '換語言之後提示跟著換成英文');
    await enterPlayable(page);
    await page.click('#menu-btn');
    await page.click('.menu-item[data-item="toTitle"]');
    await page.waitForSelector('#title:not([hidden])');
    check(await notice() === NEWER_TEXT.en, '進遊戲再回標題，提示還在');
    check(JSON.stringify(await keys()) === JSON.stringify([newerMain, newerKeep]), '進遊戲（開始時存檔、成就併回 ext）再回標題，兩個鍵都沒動');
    noErrors(errors);
  } finally {
    await context.close();
  }
}

export default {
  name: 'save-writes',
  /** @param {{ browser: import('playwright-core').Browser, url: string }} env */
  async run({ browser, url }) {
    await eggsRoute(browser, url);
    await defenseRoute(browser, url);
    await newerTabRoute(browser, url);
  },
};
