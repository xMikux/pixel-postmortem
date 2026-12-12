// 開發者房間的即時統計看板：走到後牆下面的統計螢幕，打開看板。
// 不連到真的 simpleanalytics.com：harness 預設中止這個網域；這條路線只對看板的那個網址（精確比對）回 fixture 或失敗，
// 只用 fulfill／abort。頁面上用注入的讀取函式走同一個網址與解析（正式網站以外不會自己連線）。
// 用攔截次數證明：打開前 0 次、打開讀 1 次、關掉統計後打開 0 次、Esc 不觸發讀取、按「讀取一次」恰好 1 次、關掉後不再讀。
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  advanceDialogue, check, enter, gameState, investigateObject, makeSave, noErrors, openGame, ROOT, shot, skipIntro, waitDialogue, waitState,
} from '../harness.js';
import { lookup } from '../../../public/js/engine/i18n.js';
import { STATS_URL } from '../../../public/js/game/stats-board.js';
import { STATS_FETCH_HOOK } from '../../../public/js/game/features/devroom/stats.js';
import { dicts } from '../../helpers/content.js';

const FIXTURE = readFileSync(path.join(ROOT, 'test/fixtures/simple-analytics.json'), 'utf8');
/** 中止請求時 Chrome 自己印的那一行（只在故意讓它失敗時出現）。 */
const ABORT_LOG = /^console\.error: Failed to load resource: net::ERR_FAILED$/;

/**
 * 攔截看板的網址。mode：ok 回 fixture、fail 中止；hits 記攔到幾次，stray 記其他打到 simpleanalytics.com 的網址。
 * @param {import('playwright-core').BrowserContext} context
 */
async function interceptStats(context) {
  const box = { mode: 'ok', hits: 0, stray: /** @type {string[]} */ ([]) };
  await context.route((url) => url.hostname === 'simpleanalytics.com', (route) => {
    const url = route.request().url();
    if (url !== STATS_URL || route.request().method() !== 'GET') {
      box.stray.push(url);
      return route.abort('blockedbyclient');
    }
    box.hits += 1;
    if (box.mode === 'fail') return route.abort('failed');
    return route.fulfill({
      status: 200, contentType: 'application/json', body: FIXTURE, headers: { 'Access-Control-Allow-Origin': '*' },
    });
  });
  await context.addInitScript((hook) => {
    /** @type {any} */ (globalThis)[hook] = (/** @type {string} */ url, /** @type {RequestInit} */ init) => fetch(url, init);
  }, STATS_FETCH_HOOK);
  return box;
}

/** @param {{ ext?: object, lang?: string }} [o] */
function devroomSave(o = {}) {
  return makeSave({
    scene: 'devroom', pos: [430, 190], cards: 'all', lang: o.lang,
    inspected: ['lobby/guide', 'visited/plaza', 'visited/devroom', 'sanctum/finale', 'plaza/festival-lit', 'devroom/door-found', 'devroom/entered'],
    ext: { achievements: { finale: 1765400000000 }, mobilehints: { touchHint: true }, ...o.ext },
  });
}

/** 進遊戲、跳過開場與進場的話，站在房間裡。 @param {import('playwright-core').Page} page @param {boolean} touch */
async function standInRoom(page, touch) {
  await enter(page);
  await skipIntro(page, { touch });
  await waitDialogue(page, 3000);
  await waitState(page, (s) => s.scene === 'devroom' && !s.busy && !s.dialog && !s.sheet);
}

/** 看板面板開著，而且狀態是 want。 @param {import('playwright-core').Page} page @param {string} want */
function waitBoard(page, want) {
  return waitState(page, (s, w) => s.sheet === 'devroom' && s.devroom?.panel?.kind === 'stats' && s.devroom.panel.status === w && !s.devroom.panel.busy, want);
}

/** 看板的字。 @param {import('playwright-core').Page} page */
const boardText = (page) => page.locator('.dr-stats').innerText();

/** 打開看板（走過去調查統計螢幕）。 @param {import('playwright-core').Page} page @param {boolean} touch */
async function openBoard(page, touch) {
  await investigateObject(page, 'stats', { touch });
  await advanceDialogue(page);
  await waitState(page, (s) => s.sheet === 'devroom' && s.devroom?.panel?.kind === 'stats');
}

/** Esc 關掉面板。 @param {import('playwright-core').Page} page */
async function closeBoard(page) {
  await page.keyboard.press('Escape');
  await waitState(page, (s) => !s.sheet);
}

/** @param {string} lang @param {string} key @param {Record<string, string | number>} [vars] */
function t(lang, key, vars = {}) {
  return String(lookup(dicts[lang], key)).replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`));
}

/** 電腦版（中文）：有資料、讀不到、重試；關掉匿名統計時只讀一次。 */
async function desktop(browser, url, outDir) {
  let box;
  const { page, context, errors } = await openGame(browser, url, {
    save: devroomSave(), query: 'seed=7', setup: async (c) => { box = await interceptStats(c); },
  });
  try {
    await standInRoom(page, false);
    check(box.hits === 0, `打開看板前不連線（${box.hits} 次）`);
    await page.locator('#game').screenshot({ path: path.join(outDir, 'sa2-room-zh.png') });

    // 有資料
    await openBoard(page, false);
    await waitBoard(page, 'ready');
    let text = await boardText(page);
    check(box.hits === 1, `打開看板讀一次（${box.hits} 次）`);
    for (const want of [
      t('zh-TW', 'devroom.stats.event.achievement_unlocked'), '140 次', '68 次', '42',
      t('zh-TW', 'devroom.stats.autoGroup'), t('zh-TW', 'devroom.stats.event.viewport_measured'), '最後讀取',
    ]) check(text.includes(want), `看板上有「${want}」`);
    check(!/spam_event|onerror|999/.test(text), '不在清單裡的事件不顯示');
    check(!text.includes(t('zh-TW', 'devroom.stats.sample')), '注入讀取函式時不是示範資料');
    const order = await page.locator('.dr-stats-group').first().locator('.dr-stats-value').allInnerTexts();
    const counts = order.map((v) => Number(v.replace(/\D/g, '')));
    check(counts.every((n, i) => i === 0 || counts[i - 1] >= n), `次數由多到少（${counts.join(', ')}）`);
    const autoNames = await page.locator('.dr-stats-group').last().locator('.dr-stats-name').allInnerTexts();
    check(autoNames.length === 3, `自動量測那組 3 個（${autoNames.join('、')}）`);
    const state = await gameState(page);
    check(!JSON.stringify(state).includes('spam_event') && !JSON.stringify(state).includes('"pageviews"'), 'snapshot 裡沒有回應的原始資料');
    await shot(page, outDir, 'sa2-panel-data-zh');

    // 關掉之後不再讀
    await closeBoard(page);
    await page.waitForTimeout(1500);
    check(box.hits === 1, `關掉看板後不再讀（${box.hits} 次）`);

    // 讀不到：顯示「暫時讀不到統計」與重試；重試成功
    box.mode = 'fail';
    await openBoard(page, false);
    await waitBoard(page, 'error');
    text = await boardText(page);
    check(box.hits === 2, `失敗的那次（${box.hits} 次）`);
    check(text.includes('暫時讀不到統計'), '讀不到時顯示「暫時讀不到統計」');
    const retry = page.locator('.dr-stats-action');
    check(await retry.isVisible() && (await retry.innerText()).trim() === '重試', '讀不到時有重試按鈕（在面板內容裡）');
    check(await page.locator('#sheet-foot button').count() === 0, '重試不是頁尾按鈕（Esc 不會觸發）');
    await shot(page, outDir, 'sa2-panel-error-zh');
    box.mode = 'ok';
    await retry.click();
    await waitBoard(page, 'ready');
    check(box.hits === 3, `按重試讀一次（${box.hits} 次）`);
    check((await boardText(page)).includes('140 次'), '重試成功後看到數字');
    await closeBoard(page);
    check(box.stray.length === 0, `沒有其他打到 simpleanalytics.com 的請求（${box.stray.join(', ')}）`);
    noErrors(errors.filter((e) => !ABORT_LOG.test(e)));
  } finally {
    await context.close();
  }
}

/** 關掉匿名統計（電腦版中文）：打開不連線、Esc 不讀、按「讀取一次」恰好一次、之後不自動重讀。 */
async function optedOut(browser, url, outDir) {
  let box;
  const { page, context, errors } = await openGame(browser, url, {
    save: devroomSave({ ext: { analytics: { enabled: false } } }), query: 'seed=7', setup: async (c) => { box = await interceptStats(c); },
  });
  try {
    await standInRoom(page, false);
    await openBoard(page, false);
    await waitBoard(page, 'consent');
    await page.waitForTimeout(1500);
    check(box.hits === 0, `關掉匿名統計時打開看板不連線（${box.hits} 次）`);
    const text = await boardText(page);
    check(text.includes(t('zh-TW', 'devroom.stats.consent')), '說明關掉統計、按讀取一次才連線');
    await shot(page, outDir, 'sa2-panel-off-zh');
    await closeBoard(page);
    check(box.hits === 0, `Esc 關掉不觸發讀取（${box.hits} 次）`);

    await openBoard(page, false);
    await waitBoard(page, 'consent');
    await page.locator('.dr-stats-action').click();
    await waitBoard(page, 'ready');
    check(box.hits === 1, `按「讀取一次」恰好一次（${box.hits} 次）`);
    check((await boardText(page)).includes(t('zh-TW', 'devroom.stats.once')), '寫明只讀這一次');
    await page.waitForTimeout(1500);
    check(box.hits === 1, `讀完不自動重讀（${box.hits} 次）`);
    await closeBoard(page);
    check(box.stray.length === 0, '沒有其他打到 simpleanalytics.com 的請求');
    noErrors(errors);
  } finally {
    await context.close();
  }
}

/** 手機 360（英文）：房間裡的物件、有資料、讀不到、關掉統計。 */
async function mobile(browser, url, outDir) {
  for (const variant of ['data', 'error', 'off']) {
    let box;
    const ext = variant === 'off' ? { analytics: { enabled: false } } : {};
    const { page, context, errors } = await openGame(browser, url, {
      save: devroomSave({ lang: 'en', ext }), mobile: true, width: 360, lang: 'en', query: 'seed=7',
      setup: async (c) => { box = await interceptStats(c); box.mode = variant === 'error' ? 'fail' : 'ok'; },
    });
    try {
      await standInRoom(page, true);
      await openBoard(page, true);
      await waitBoard(page, variant === 'data' ? 'ready' : variant === 'error' ? 'error' : 'consent');
      const text = await boardText(page);
      if (variant === 'data') check(text.includes('140 times') && text.includes('Last read'), '手機英文看得到數字');
      if (variant === 'error') check(text.includes(t('en', 'devroom.stats.error')), '手機英文讀不到');
      if (variant === 'off') check(box.hits === 0 && text.includes(t('en', 'devroom.stats.consent')), '手機英文關掉統計時不連線');
      await shot(page, outDir, `sa2-panel-${variant}-en-360`);
      if (variant === 'data') {
        await closeBoard(page);
        await page.waitForTimeout(400);
        await shot(page, outDir, 'sa2-room-en-360');
      }
      noErrors(errors.filter((e) => !(variant === 'error' && ABORT_LOG.test(e))));
    } finally {
      await context.close();
    }
  }
}

export default {
  name: 'stats-board',
  async run({ browser, url, outDir }) {
    await desktop(browser, url, outDir);
    await optedOut(browser, url, outDir);
    await mobile(browser, url, outDir);
  },
};
