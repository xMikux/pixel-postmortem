// @ts-check
// 冒煙路線：遊戲字型（Cubic_11-game.woff2）在進場、用系統字量過之後才放行。
// - 標題畫面不等它：字型還沒到，按鈕就已經有字、可以按。
// - 進遊戲最多等 2 秒：逾時印一次警告，照樣進場、可以操作。
// - 字型之後才到：畫布上的字（標籤、名牌）要用新字型重新量，量字快取不能留著系統字的寬度。
import { blockAnalytics, check, noErrors, skipIntro, waitPlayable } from '../harness.js';

// 開發版是 /fonts/Cubic_11-game.woff2，發行版是 /fonts/hashed/Cubic_11-game-<雜湊>.woff2
const GAME_FONT = /\/fonts\/(hashed\/)?Cubic_11-game[^/]*\.woff2(\?|$)/;

export default {
  name: 'late-font',
  /** @param {{ browser: import('playwright-core').Browser, url: string }} env */
  async run({ browser, url }) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block', locale: 'zh-TW', reducedMotion: 'reduce' });
    /** @type {() => void} */
    let releaseFont = () => {};
    const fontHeld = new Promise((resolve) => { releaseFont = () => resolve(undefined); });
    try {
      await blockAnalytics(context);
      let fontRequested = false;
      await context.route(GAME_FONT, async (route) => {
        fontRequested = true;
        await fontHeld;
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
        document.fonts.addEventListener('loadingdone', (event) => {
          if (event.fontfaces.some((face) => face.family === 'Cubic 11')) log.loadingdone.push(performance.now());
        });
      });
      await page.goto(`${url}/?mute=1`, { waitUntil: 'commit' });
      await page.waitForFunction(() => document.querySelector('#btn-start')?.textContent?.trim(), null, { timeout: 20_000 });

      await page.click('#btn-start');
      await page.waitForSelector('#app:not([hidden])', { timeout: 15_000 });
      await skipIntro(page);
      await waitPlayable(page);
      check(warnings.filter((w) => w.includes('[font]')).length === 1 && warnings.some((w) => w.includes('俐方體 2000 ms 內沒有載完')),
        `字型逾時要印一次警告：${JSON.stringify(warnings)}`);

      check(fontRequested, '遊戲字型的請求沒有經過延遲的路由（網址對不上）');
      const before = await page.evaluate(() => {
        const log = /** @type {any} */ (globalThis).__font;
        return [...new Set(log.measured.map((/** @type {[number, string]} */ [, text]) => text))];
      });
      check(before.length > 0, '字型到之前畫布就量過字');
      releaseFont();
      await page.waitForFunction((previous) => {
        const log = /** @type {any} */ (globalThis).__font;
        const doneAt = log.loadingdone.at(-1);
        return log.measured.some((/** @type {[number, string]} */ [t, text]) => t > doneAt && previous.includes(text));
      }, before, { timeout: 10_000 });
      noErrors(errors);
    } finally {
      releaseFont();
      await context.close();
    }
  },
};
