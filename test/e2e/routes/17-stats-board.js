// 開發者房間的即時統計看板：走到後牆下面的統計螢幕，打開看板。
// 不連到真的 simpleanalytics.com：harness 預設中止這個網域；這條路線只對看板的那個網址（精確比對）回 fixture 或失敗，
// 只用 fulfill／abort。頁面上用注入的讀取函式走同一個網址與解析（正式網站以外不會自己連線）。
// 用攔截次數證明：打開前 0 次、打開讀 1 次、快轉 60 秒再讀 1 次；Esc、點遮罩、換面板、分頁隱藏、pagehide 之後快轉也不再讀；
// 設定裡關掉匿名統計也一樣照常讀；被限流 30 天時寫日期與時間、冷卻中重開不送；沒有注入讀取函式時（非正式環境）0 次、不寫連線告知。
// 時間用 Playwright 的 clock 快轉。
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  advanceDialogue, check, enter, gameState, investigateObject, makeSave, noErrors, openGame, ROOT, shot, skipIntro, waitDialogue, waitState,
} from '../harness.js';
import { lookup } from '../../../public/js/engine/i18n.js';
import { STATS_URL, TIMING } from '../../../public/js/game/features/devroom/stats-board.js';
import { STATS_FETCH_HOOK } from '../../../public/js/game/features/devroom/stats.js';
import { dicts } from '../../helpers/content.js';

const FIXTURE = readFileSync(path.join(ROOT, 'test/fixtures/simple-analytics.json'), 'utf8');
/** 中止請求時 Chrome 自己印的那一行（只在故意讓它失敗時出現）。 */
const ABORT_LOG = /^console\.error: Failed to load resource: net::ERR_FAILED$/;
/** mode rate 的 Retry-After：30 天（超過 setTimeout 一次能等的上限）。 */
const RATE_WAIT_S = 30 * 86_400;
/** 快轉超過一次更新間隔。 */
const PAST_INTERVAL = TIMING.intervalMs + 5_000;

/**
 * 攔截 simpleanalytics.com。看板的網址（精確比對的 GET）：mode ok 回 fixture、fail 中止、http 回 500、rate 回 429（Retry-After 30 天）、
 * hold 先不回（等 release）；
 * hits 記攔到幾次，stray 記其他打到這個網域的網址，aborted 記頁面自己中止的看板請求。
 * inject 為 false 時不注入讀取函式（看板用示範資料，應該 0 次）。
 * @param {import('playwright-core').BrowserContext} context @param {{ inject?: boolean }} [o]
 */
async function interceptStats(context, { inject = true } = {}) {
  /** @type {(() => void)[]} */
  const held = [];
  const box = {
    mode: 'ok', hits: 0, aborted: 0, stray: /** @type {string[]} */ ([]),
    /** 放行 hold 住的請求。 */
    release() { for (const go of held.splice(0)) go(); },
  };
  await context.route((url) => url.hostname === 'simpleanalytics.com', async (route) => {
    const url = route.request().url();
    if (url !== STATS_URL || route.request().method() !== 'GET') {
      box.stray.push(url);
      return route.abort('blockedbyclient');
    }
    box.hits += 1;
    if (box.mode === 'fail') return route.abort('failed');
    if (box.mode === 'http') return route.fulfill({ status: 500, body: 'oops', headers: { 'Access-Control-Allow-Origin': '*' } });
    if (box.mode === 'rate') {
      return route.fulfill({
        status: 429, body: 'slow down',
        headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Retry-After', 'Retry-After': String(RATE_WAIT_S) },
      });
    }
    if (box.mode === 'hold') await new Promise((go) => { held.push(() => go(undefined)); });
    return route.fulfill({
      status: 200, contentType: 'application/json', body: FIXTURE, headers: { 'Access-Control-Allow-Origin': '*' },
    }).catch(() => {}); // 頁面已經中止這個請求
  });
  context.on('requestfailed', (request) => {
    if (request.url() === STATS_URL && /ABORTED/.test(request.failure()?.errorText ?? '')) box.aborted += 1;
  });
  if (inject) {
    // 頁面上 __statsStall 為 true 時：標頭照實際回應，本體只給開頭一小段就卡住不結束；被取消的次數記在 __statsCancel
    await context.addInitScript((hook) => {
      const g = /** @type {any} */ (globalThis);
      g.__statsCancel = 0;
      g[hook] = async (/** @type {string} */ url, /** @type {RequestInit} */ init) => {
        const response = await fetch(url, init);
        if (!g.__statsStall) return response;
        const text = await response.text();
        const body = new ReadableStream({
          start(c) { c.enqueue(new TextEncoder().encode(text.slice(0, 8))); },
          cancel() { g.__statsCancel += 1; },
        });
        return new Response(body, { status: response.status, headers: response.headers });
      };
    }, STATS_FETCH_HOOK);
  }
  await context.clock.install();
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

/** 看板開著、正在讀。 @param {import('playwright-core').Page} page */
function waitBusy(page) {
  return waitState(page, (s) => s.sheet === 'devroom' && s.devroom?.panel?.kind === 'stats' && s.devroom.panel.busy);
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

/** 快轉時間，再等一下讓請求有機會送出、回來。 @param {import('playwright-core').Page} page @param {number} ms */
async function fastForward(page, ms) {
  await page.clock.fastForward(ms);
  await page.waitForTimeout(400);
}

/** 等攔截次數變成 n（最多 5 秒）。 @param {{ hits: number }} box @param {number} n */
async function hitsBecome(box, n) {
  for (let i = 0; i < 50 && box.hits < n; i++) await new Promise((go) => { setTimeout(go, 100); });
  return box.hits === n;
}

/** 把分頁當成隱藏／回來（改 visibilityState 再發 visibilitychange）。 @param {import('playwright-core').Page} page @param {boolean} hidden */
function setHidden(page, hidden) {
  return page.evaluate((h) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

/** @param {string} lang @param {string} key @param {Record<string, string | number>} [vars] */
function t(lang, key, vars = {}) {
  return String(lookup(dicts[lang], key)).replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`));
}

/** 電腦版（中文）：有資料、每分鐘更新、關掉後不再讀；讀不到、重試。 */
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
      t('zh-TW', 'devroom.stats.autoGroup'), t('zh-TW', 'devroom.stats.event.viewport_measured'), '最後讀取', t('zh-TW', 'devroom.stats.source') + t('zh-TW', 'devroom.stats.connect'),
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

    // 開著：快轉 60 秒多一點，再讀一次
    await fastForward(page, PAST_INTERVAL);
    check(await hitsBecome(box, 2), `開著時每分鐘再讀（${box.hits} 次）`);
    await waitBoard(page, 'ready');

    // Esc 關掉：快轉超過一次間隔也不再讀
    await closeBoard(page);
    await fastForward(page, PAST_INTERVAL);
    check(box.hits === 2, `Esc 關掉後快轉也不再讀（${box.hits} 次）`);

    // 讀不到：顯示「暫時讀不到統計」與重試；重試成功
    box.mode = 'fail';
    await openBoard(page, false);
    await waitBoard(page, 'error');
    text = await boardText(page);
    check(box.hits === 3, `失敗的那次（${box.hits} 次）`);
    check(text.includes('暫時讀不到統計'), '讀不到時顯示「暫時讀不到統計」');
    const retry = page.locator('.dr-stats-action');
    check(await retry.isVisible() && (await retry.innerText()).trim() === '重試', '讀不到時有重試按鈕（在面板內容裡）');
    check(await page.locator('#sheet-foot button').count() === 0, '重試不是頁尾按鈕（Esc 不會觸發）');
    await shot(page, outDir, 'sa2-panel-error-zh');
    box.mode = 'ok';
    await retry.click();
    await waitBoard(page, 'ready');
    check(box.hits === 4, `按重試讀一次（${box.hits} 次）`);
    check((await boardText(page)).includes('140 次'), '重試成功後看到數字');
    check(!(await retry.isVisible()), '讀到之後重試按鈕收起來');
    await closeBoard(page);
    check(box.stray.length === 0, `沒有其他打到 simpleanalytics.com 的請求（${box.stray.join(', ')}）`);
    noErrors(errors.filter((e) => !ABORT_LOG.test(e)));
  } finally {
    await context.close();
  }
}

/** 設定裡關掉匿名統計（電腦版中文）：看板照常讀、每分鐘更新；點遮罩關掉後不再讀。 */
async function optedOut(browser, url, outDir) {
  let box;
  const { page, context, errors } = await openGame(browser, url, {
    save: devroomSave({ ext: { analytics: { enabled: false } } }), query: 'seed=7', setup: async (c) => { box = await interceptStats(c); },
  });
  try {
    await standInRoom(page, false);
    check(box.hits === 0, `關掉匿名統計：打開看板前不連線（${box.hits} 次）`);
    await openBoard(page, false);
    await waitBoard(page, 'ready');
    check(box.hits === 1, `關掉匿名統計：打開看板照常讀一次（${box.hits} 次）`);
    const text = await boardText(page);
    check(text.includes('140 次') && text.includes(t('zh-TW', 'devroom.stats.auto')), '關掉匿名統計也看得到數字與每分鐘更新的說明');
    check(!/讀取一次/.test(text), '沒有「讀取一次」');
    await shot(page, outDir, 'sa2-panel-off-zh');
    await fastForward(page, PAST_INTERVAL);
    check(await hitsBecome(box, 2), `關掉匿名統計：開著時每分鐘再讀（${box.hits} 次）`);
    await waitBoard(page, 'ready');

    // 點遮罩（面板外面）關掉：快轉也不再讀
    await page.locator('#sheet').click({ position: { x: 4, y: 4 } });
    await waitState(page, (s) => !s.sheet);
    await fastForward(page, PAST_INTERVAL);
    check(box.hits === 2, `點遮罩關掉後快轉也不再讀（${box.hits} 次）`);
    check(box.stray.length === 0, '沒有其他打到 simpleanalytics.com 的請求');
    noErrors(errors);
  } finally {
    await context.close();
  }
}

/**
 * 面板離開與分頁在背景（電腦版中文）：讀取中（回應還沒回來）分頁隱藏、pagehide、換成地圖或選單面板，
 * 在途請求都被中止、快轉也不再讀；回到前景才再讀。
 */
async function lifecycle(browser, url) {
  let box;
  const { page, context, errors } = await openGame(browser, url, {
    save: devroomSave(), query: 'seed=7', setup: async (c) => { box = await interceptStats(c); },
  });
  try {
    await standInRoom(page, false);
    box.mode = 'hold';

    // 讀取中分頁隱藏：中止；隱藏時快轉不讀；回來馬上重讀
    await openBoard(page, false);
    await waitBusy(page);
    check(await hitsBecome(box, 1), `打開就送出（${box.hits} 次）`);
    await setHidden(page, true);
    await waitState(page, (s) => s.devroom?.panel?.kind === 'stats' && !s.devroom.panel.busy);
    box.release();
    await fastForward(page, PAST_INTERVAL);
    check(box.hits === 1, `分頁在背景時不讀（${box.hits} 次）`);
    box.mode = 'ok';
    await setHidden(page, false);
    await waitBoard(page, 'ready');
    check(box.hits === 2, `回到前景再讀（${box.hits} 次）`);

    // 讀取中 pagehide：中止；pageshow 回來再讀
    box.mode = 'hold';
    await fastForward(page, PAST_INTERVAL);
    await waitBusy(page);
    check(await hitsBecome(box, 3), `每分鐘的更新送出（${box.hits} 次）`);
    await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
    await waitState(page, (s) => s.devroom?.panel?.kind === 'stats' && !s.devroom.panel.busy);
    box.release();
    await fastForward(page, PAST_INTERVAL);
    check(box.hits === 3, `pagehide 之後不讀（${box.hits} 次）`);
    box.mode = 'ok';
    await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    // 請求由計時器排送，送出前面板仍是上一次的 ready。
    check(await hitsBecome(box, 4), `pageshow 回來再讀（${box.hits} 次）`);
    await waitBoard(page, 'ready');

    // 讀取中換成地圖面板（不經過關閉）：中止，之後快轉不讀
    box.mode = 'hold';
    await fastForward(page, PAST_INTERVAL);
    await waitBusy(page);
    check(await hitsBecome(box, 5), `每分鐘的更新送出（${box.hits} 次）`);
    const abortedBefore = box.aborted;
    await page.evaluate(() => /** @type {HTMLButtonElement} */ (document.getElementById('map-btn')).click());
    await waitState(page, (s) => s.sheet === 'map');
    await page.waitForTimeout(300);
    check(box.aborted > abortedBefore, `換面板時在途請求被中止（中止 ${box.aborted} 次）`);
    box.release();
    await fastForward(page, PAST_INTERVAL * 2);
    check(box.hits === 5, `換成地圖後快轉也不再讀（${box.hits} 次）`);
    await closeBoard(page);

    // 讀完後換成選單面板：排好的下一次也取消
    box.mode = 'ok';
    await openBoard(page, false);
    await waitBoard(page, 'ready');
    check(box.hits === 6, `再打開讀一次（${box.hits} 次）`);
    await page.evaluate(() => /** @type {HTMLButtonElement} */ (document.getElementById('menu-btn')).click());
    await waitState(page, (s) => s.sheet === 'menu');
    await fastForward(page, PAST_INTERVAL * 2);
    check(box.hits === 6, `換成選單後快轉也不再讀（${box.hits} 次）`);
    await closeBoard(page);
    check(box.stray.length === 0, '沒有其他打到 simpleanalytics.com 的請求');
    noErrors(errors.filter((e) => !ABORT_LOG.test(e)));
  } finally {
    await context.close();
  }
}

/** 標頭到了、本體卡住：2xx 在 8 秒逾時時取消本體、顯示讀不到；錯誤狀態不讀本體，馬上取消。 */
async function stalledBody(browser, url) {
  let box;
  const { page, context, errors } = await openGame(browser, url, {
    save: devroomSave(), query: 'seed=7', setup: async (c) => { box = await interceptStats(c); },
  });
  const cancels = () => page.evaluate(() => /** @type {any} */ (globalThis).__statsCancel);
  try {
    await standInRoom(page, false);
    await page.evaluate(() => { /** @type {any} */ (globalThis).__statsStall = true; });
    await openBoard(page, false);
    await waitBusy(page);
    check(await hitsBecome(box, 1), `打開就送出（${box.hits} 次）`);
    await page.waitForTimeout(300);
    check(await cancels() === 0, '逾時前本體還在讀');
    await fastForward(page, TIMING.timeoutMs + 100);
    await waitBoard(page, 'error');
    check(await cancels() === 1, `2xx 本體卡住：逾時時取消本體（${await cancels()} 次）`);
    check((await boardText(page)).includes('暫時讀不到統計'), '逾時顯示讀不到');

    box.mode = 'http';
    await page.locator('.dr-stats-action').click();
    await waitBoard(page, 'error');
    check(box.hits === 2, `按重試送出（${box.hits} 次）`);
    check(await cancels() === 2, `500 的本體不讀、馬上取消（${await cancels()} 次）`);
    await closeBoard(page);
    await fastForward(page, PAST_INTERVAL);
    check(box.hits === 2, `關掉後不再讀（${box.hits} 次）`);
    noErrors(errors.filter((e) => !/status of 500/.test(e)));
  } finally {
    await context.close();
  }
}

/**
 * 被限流、Retry-After 30 天（電腦版中文）：寫明要等到哪一天幾點（跨日加日期）；快轉兩小時不再讀，關掉再打開也不送，照樣寫等待。
 */
async function rateLimited(browser, url, outDir) {
  let box;
  const { page, context, errors } = await openGame(browser, url, {
    save: devroomSave(), query: 'seed=7', setup: async (c) => { box = await interceptStats(c); box.mode = 'rate'; },
  });
  const waitLine = /統計服務要求稍等，請 (\d{4}\/)?\d{1,2}\/\d{1,2} \d{2}:\d{2} 之後再試。/;
  try {
    await standInRoom(page, false);
    await openBoard(page, false);
    await waitBoard(page, 'error');
    check(box.hits === 1, `429：讀一次（${box.hits} 次）`);
    let text = await boardText(page);
    check(waitLine.test(text), `等待超過當天：寫日期與時間（${text.match(/統計服務[^。]*。/)?.[0]}）`);
    check(!text.includes(t('zh-TW', 'devroom.stats.retrySoon')), '被限流：不寫「稍後會自動再試」');
    await shot(page, outDir, 'sa2-panel-wait-zh');
    await fastForward(page, 2 * 3_600_000);
    check(box.hits === 1, `冷卻中快轉兩小時也不讀（${box.hits} 次）`);
    await closeBoard(page);
    await openBoard(page, false);
    await waitBoard(page, 'error');
    text = await boardText(page);
    check(box.hits === 1 && waitLine.test(text), `冷卻中重開：不送，寫要等到什麼時候（${box.hits} 次）`);
    await closeBoard(page);
    check(box.stray.length === 0, '沒有其他打到 simpleanalytics.com 的請求');
    noErrors(errors.filter((e) => !/status of 429/.test(e)));
  } finally {
    await context.close();
  }
}

/** 非正式環境、沒有注入讀取函式：看板用示範資料，攔截器看到 0 次外連。 */
async function sampleOnly(browser, url, outDir) {
  let box;
  const { page, context, errors } = await openGame(browser, url, {
    save: devroomSave(), query: 'seed=7', setup: async (c) => { box = await interceptStats(c, { inject: false }); },
  });
  try {
    await standInRoom(page, false);
    await openBoard(page, false);
    await waitBoard(page, 'ready');
    const text = await boardText(page);
    check(text.includes(t('zh-TW', 'devroom.stats.sample')), '沒有注入：顯示示範資料的說明');
    check(text.includes(t('zh-TW', 'devroom.stats.source')) && !text.includes(t('zh-TW', 'devroom.stats.connect')),
      '示範資料：只寫資料來源，不寫瀏覽器會連到 Simple Analytics');
    await shot(page, outDir, 'sa2-panel-sample-zh');
    await fastForward(page, PAST_INTERVAL);
    await closeBoard(page);
    check(box.hits === 0 && box.stray.length === 0, `沒有注入：0 次連到 simpleanalytics.com（${box.hits}＋${box.stray.length}）`);
    noErrors(errors);
  } finally {
    await context.close();
  }
}

/** 手機 360（英文）：房間裡的物件、有資料、讀不到、關掉匿名統計也有資料。 */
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
      await waitBoard(page, variant === 'error' ? 'error' : 'ready');
      const text = await boardText(page);
      if (variant !== 'error') check(box.hits === 1 && text.includes('140 times') && text.includes('Last read'), `手機英文看得到數字（${variant}）`);
      check(text.includes(`${t('en', 'devroom.stats.source')} ${t('en', 'devroom.stats.connect')}`), `手機英文：資料來源與連線告知（${variant}）`);
      if (variant === 'error') check(text.includes(t('en', 'devroom.stats.error')), '手機英文讀不到');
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
    await lifecycle(browser, url);
    await stalledBody(browser, url);
    await rateLimited(browser, url, outDir);
    await sampleOnly(browser, url, outDir);
    await mobile(browser, url, outDir);
  },
};
