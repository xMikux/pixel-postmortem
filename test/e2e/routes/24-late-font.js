// 冒煙路線：遊戲字型（Cubic_11-game.woff2）晚 3.5 秒才回來。
// - 標題畫面不等它：字型還沒到，按鈕就已經有字、可以按。
// - 進遊戲最多等 2 秒：逾時印一次警告，照樣進場、可以操作。
// - 字型之後才到：畫布上的字（標籤、名牌）要用新字型重新量，量字快取不能留著系統字的寬度。
import { blockAnalytics, check, noErrors, skipIntro, waitPlayable } from '../harness.js';

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const FONT_DELAY_MS = 3500;

export default {
  name: 'late-font',
  /** @param {{ browser: import('playwright-core').Browser, url: string }} env */
  async run({ browser, url }) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block', locale: 'zh-TW', reducedMotion: 'reduce' });
    try {
      await blockAnalytics(context);
      /** @type {number | null} */
      let fontServedAt = null;
      // 開發版是 /fonts/Cubic_11-game.woff2，發行版是 /fonts/hashed/Cubic_11-game-<雜湊>.woff2
      await context.route(/\/fonts\/(hashed\/)?Cubic_11-game[^/]*\.woff2(\?|$)/, async (route) => {
        await sleep(FONT_DELAY_MS);
        fontServedAt = Date.now();
        await route.continue();
      });
      const page = await context.newPage();
      /** @type {string[]} */
      const errors = [];
      /** @type {string[]} */
      const warnings = [];
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
        if (m.type() === 'warning') warnings.push(m.text());
      });
      page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(url)) errors.push(`${r.status()} ${r.url()}`); });
      // 記下：畫布用俐方體量過哪些字（量的時間），以及字型 loadingdone 的時間
      await page.addInitScript(() => {
        const log = { measured: /** @type {[number, string][]} */ ([]), loadingdone: /** @type {number[]} */ ([]) };
        /** @type {any} */ (globalThis).__font = log;
        const measureText = CanvasRenderingContext2D.prototype.measureText;
        CanvasRenderingContext2D.prototype.measureText = function patched(text) {
          if (this.font.includes('Cubic 11')) log.measured.push([performance.now(), text]);
          return measureText.call(this, text);
        };
        document.fonts.addEventListener('loadingdone', () => log.loadingdone.push(performance.now()));
      });
      const startedAt = Date.now();
      await page.goto(`${url}/?mute=1`, { waitUntil: 'commit' });
      await page.waitForFunction(() => document.querySelector('#btn-start')?.textContent?.trim(), null, { timeout: 20_000 });
      const titleMs = Date.now() - startedAt;
      check(fontServedAt === null, `標題畫面等了遊戲字型（${titleMs} ms 才出現）`);

      await page.click('#btn-start');
      await page.waitForSelector('#app:not([hidden])', { timeout: 15_000 });
      check(fontServedAt === null, '進遊戲等超過 2 秒（字型到了才進場）');
      await skipIntro(page);
      await waitPlayable(page);
      check(warnings.filter((w) => w.includes('[font]')).length === 1 && warnings.some((w) => w.includes('俐方體 2000 ms 內沒有載完')),
        `字型逾時要印一次警告：${JSON.stringify(warnings)}`);

      // 等字型到、瀏覽器換上（loadingdone），再多跑幾幀
      await page.waitForFunction(() => /** @type {any} */ (globalThis).__font.loadingdone.length > 0, null, { timeout: FONT_DELAY_MS + 5000 });
      check(fontServedAt !== null, '遊戲字型的請求沒有經過延遲的路由（網址對不上）');
      await page.evaluate(() => document.fonts.ready.then(() => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); })));
      await sleep(300);
      const { before, after } = await page.evaluate(() => {
        const log = /** @type {any} */ (globalThis).__font;
        const doneAt = log.loadingdone.at(-1);
        /** @param {[number, string][]} list */
        const texts = (list) => [...new Set(list.map(([, text]) => text))];
        return {
          before: texts(log.measured.filter((/** @type {[number, string]} */ [t]) => t < doneAt)),
          after: texts(log.measured.filter((/** @type {[number, string]} */ [t]) => t > doneAt)),
        };
      });
      check(before.length > 0, '字型到之前畫布就量過字');
      const again = before.filter((text) => after.includes(text));
      check(again.length > 0, `字型到了之後沒有重新量字（之前量過：${before.slice(0, 8).join('、')}）`);
      noErrors(errors);
    } finally {
      await context.close();
    }
  },
};
