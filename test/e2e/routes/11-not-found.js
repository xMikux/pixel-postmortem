// @ts-check
// 冒煙路線：robots.txt 存在；建置版（dist/，跟正式站的 Cloudflare Pages 一樣）不存在的網址回 404 頁。
// 開發版（public/）沒有 en/index.html，維持「找不到就給首頁」，/en/ 才打得開（wrangler.jsonc 的 env.dev）。
import assert from 'node:assert/strict';
import { blockAnalytics, noErrors } from '../harness.js';

/** @import { Browser } from 'playwright-core' */

export default {
  name: 'not-found',
  /** @param {{ browser: Browser, url: string, outDir: string }} env */
  async run({ browser, url, outDir }) {
    const robots = await fetch(`${url}/robots.txt`);
    assert.equal(robots.status, 200);
    assert.match(robots.headers.get('content-type') ?? '', /^text\/plain/);
    assert.match(await robots.text(), /^User-agent: \*$/m);

    const home = await fetch(`${url}/`);
    const dist = !(await home.text()).includes('src="/js/main.js"');
    const missing = await fetch(`${url}/no-such-page`, { headers: { 'Sec-Fetch-Mode': 'navigate', Accept: 'text/html' } });
    const html = await missing.text();
    if (!dist) {
      assert.equal(missing.status, 200, '開發版維持 SPA，/en/ 才打得開');
      return;
    }
    assert.equal(missing.status, 404);
    assert.match(html, /這個房間不存在/);
    assert.match(html, /This room doesn't exist/);
    assert.match(html, /<meta name="robots" content="noindex">/);

    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
    await blockAnalytics(context);
    const page = await context.newPage();
    /** @type {string[]} */
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    try {
      // 404 頁本身會讓 Chrome 記一筆「Failed to load resource」，那是故意的；這裡只看 JS 錯誤
      const res = await page.goto(`${url}/no-such-page?mute=1`);
      assert.equal(res?.status(), 404);
      await page.screenshot({ path: `${outDir}/not-found.png` });
      await page.locator('a[href="/"]').click();
      await page.waitForFunction(() => document.querySelector('#btn-start')?.textContent?.trim(), null, { timeout: 20_000 });
      assert.equal(new URL(page.url()).pathname, '/');
      noErrors(errors);
    } finally {
      await context.close();
    }
  },
};
