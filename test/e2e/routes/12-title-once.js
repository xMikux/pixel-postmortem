// @ts-check
// 冒煙路線：進遊戲要等的道具合圖晚 1.8 秒才回來，這段時間在標題畫面連按，只能進場一次。
// （以前是讓圖檔清單慢；發行版的清單現在放在程式裡不另外下載，所以改成讓進遊戲才載的合圖慢。）
// 「繼續」連按兩下、「開始」再按「繼續」；跟只按一下的同一種情況比：開場只出現一次、存檔寫入次數一樣。
import { GAME_ATLAS, SAVE_KEY, blockAnalytics, check, makeSave, noErrors } from '../harness.js';

/** @typedef {{ pixelRpg: { state: any }, __cq: { writes: number, intros: number } }} DebugWindow */
/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const ATLAS_DELAY_MS = 1800;
const save = () => makeSave({ scene: 'services', pos: [416, 224], cards: ['ev-nextchat'], inspected: ['lobby/guide', 'visited/services'] });

/**
 * @param {import('playwright-core').Browser} browser @param {string} url
 * @param {('#btn-start' | '#btn-continue')[]} clicks 依序點的按鈕（每下隔 150 ms，都在合圖回來之前）
 * @param {{ again?: boolean }} [o] again：進場後從選單回標題，按鈕要能再按，再按一次繼續要進得去
 */
async function run(browser, url, clicks, { again = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block', locale: 'zh-TW', reducedMotion: 'reduce' });
  try {
    await blockAnalytics(context);
    await context.route(GAME_ATLAS, async (route) => {
      await sleep(ATLAS_DELAY_MS);
      await route.continue();
    });
    const page = await context.newPage();
    /** @type {string[]} */
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });
    page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(url)) errors.push(`${r.status()} ${r.url()}`); });
    // 先寫好存檔；之後記下：存檔寫了幾次、開場畫面（#intro）加進來幾次
    await page.addInitScript(({ key, data }) => {
      localStorage.setItem(key, JSON.stringify(data));
      const counts = { writes: 0, intros: 0 };
      /** @type {any} */ (globalThis).__cq = counts;
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function patched(k, v) {
        if (k === key) counts.writes++;
        return setItem.call(this, k, v);
      };
      new MutationObserver((records) => {
        for (const r of records) for (const n of r.addedNodes) if (/** @type {Element} */ (n).id === 'intro') counts.intros++;
      }).observe(document, { childList: true, subtree: true });
    }, { key: SAVE_KEY, data: save() });
    await page.goto(`${url}/?mute=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelector('#btn-continue')?.textContent?.trim()
      && !(/** @type {HTMLElement} */ (document.querySelector('#btn-continue'))).hidden, null, { timeout: 20_000 });
    await page.evaluate(() => { (/** @type {DebugWindow} */ (/** @type {unknown} */ (globalThis))).__cq.writes = 0; });
    for (const [i, selector] of clicks.entries()) {
      const box = await page.locator(selector).boundingBox();
      if (!box) throw new Error(`找不到 ${selector}`);
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      if (i < clicks.length - 1) await sleep(150);
    }
    const disabled = await page.evaluate(() => ['#btn-start', '#btn-continue']
      .every((s) => /** @type {HTMLButtonElement} */ (document.querySelector(s)).disabled));
    await page.waitForFunction(() => {
      const s = (/** @type {Partial<DebugWindow>} */ (/** @type {unknown} */ (globalThis))).pixelRpg?.state;
      return s?.running && !s.intro;
    }, null, { timeout: 20_000 });
    await sleep(1500); // 第二次進場（如果有）會在這段時間裡跑完
    const result = await page.evaluate(() => {
      const w = /** @type {DebugWindow} */ (/** @type {unknown} */ (globalThis));
      return { ...w.__cq, scene: w.pixelRpg.state.scene };
    });
    /** @type {{ enabled: boolean, scene: string } | null} */
    let back = null;
    if (again) {
      await page.click('#menu-btn');
      await page.click('.menu-item[data-item="toTitle"]');
      await page.waitForSelector('#title:not([hidden])');
      const enabled = await page.evaluate(() => ['#btn-start', '#btn-continue']
        .every((s) => !(/** @type {HTMLButtonElement} */ (document.querySelector(s))).disabled));
      await page.click('#btn-continue');
      await page.waitForFunction(() => {
        const s = (/** @type {DebugWindow} */ (/** @type {unknown} */ (globalThis))).pixelRpg.state;
        return s.running && !s.intro;
      }, null, { timeout: 20_000 });
      back = { enabled, scene: await page.evaluate(() => (/** @type {DebugWindow} */ (/** @type {unknown} */ (globalThis))).pixelRpg.state.scene) };
      await page.click('#menu-btn');
      // 同一幀內退出再繼續。依函式本身計數，避免發行版壓縮改名或其他動畫影響。
      const counts = await page.evaluate(async () => {
        const request = window.requestAnimationFrame;
        const calls = new Map();
        window.requestAnimationFrame = (callback) => request((now) => {
          if (!calls.has(now)) calls.set(now, new Map());
          const frame = calls.get(now);
          frame.set(callback, (frame.get(callback) ?? 0) + 1);
          callback(now);
        });
        (/** @type {HTMLElement} */ (document.querySelector('.menu-item[data-item="toTitle"]'))).click();
        document.getElementById('btn-continue')?.click();
        for (let i = 0; i < 10; i++) await new Promise((resolve) => request(resolve));
        window.requestAnimationFrame = request;
        return [...calls.values()].map((frame) => Math.max(...frame.values()));
      });
      check(counts.length >= 8 && counts.every((n) => n === 1), `同一幀回標題再繼續，每幀同一回呼最多一次：${counts}`);
    }
    noErrors(errors);
    return { ...result, disabled, back };
  } finally {
    await context.close();
  }
}

export default {
  name: 'title-once',
  /** @param {{ browser: import('playwright-core').Browser, url: string }} env */
  async run({ browser, url }) {
    const once = await run(browser, url, ['#btn-continue'], { again: true });
    const twice = await run(browser, url, ['#btn-continue', '#btn-continue']);
    const fresh = await run(browser, url, ['#btn-start']);
    const freshThenContinue = await run(browser, url, ['#btn-start', '#btn-continue']);
    if (process.env.E2E_VERBOSE) console.log(`    ${JSON.stringify({ once, twice, fresh, freshThenContinue })}`);
    check(once.intros === 1 && once.scene === 'services' && once.disabled, `按一下繼續：${JSON.stringify(once)}`);
    check(once.back?.enabled === true && once.back.scene === 'services', `回標題後按鈕要還原、能再進場：${JSON.stringify(once)}`);
    check(twice.intros === 1 && twice.writes === once.writes && twice.scene === 'services',
      `連按兩下繼續只能進場一次（只按一下：${JSON.stringify(once)}；兩下：${JSON.stringify(twice)}）`);
    check(fresh.intros === 1 && fresh.scene === 'lobby', `按一下開始：${JSON.stringify(fresh)}`);
    check(freshThenContinue.intros === 1 && freshThenContinue.writes === fresh.writes && freshThenContinue.scene === 'lobby',
      `開始再按繼續只能進場一次（只按開始：${JSON.stringify(fresh)}；開始→繼續：${JSON.stringify(freshThenContinue)}）`);
  },
};
