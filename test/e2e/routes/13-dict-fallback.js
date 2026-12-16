// @ts-check
// 冒煙路線：核心字典（shared/i18n/<語言>/core.json）載不到。
// - 兩個語言都載不到：標題畫面顯示可重新整理的訊息；字典載入器每次嘗試各印一則缺檔警告，開機錯誤只印一次。
// - 只有繁中載不到：改用英文開，按鈕不是鍵名。
import { blockAnalytics, check, shot } from '../harness.js';

/**
 * @param {import('playwright-core').Browser} browser @param {string} url @param {string[]} langs 哪些語言的 core.json 回 503
 * @param {string} outDir @param {string} name 截圖檔名
 */
async function open(browser, url, langs, outDir, name) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block', locale: 'zh-TW' });
  try {
    await blockAnalytics(context);
    const broken = new RegExp(`/shared/i18n/(${langs.join('|')})/core\\.json(\\?|$)`);
    await context.route(broken, (route) => route.fulfill({ status: 503, body: 'unavailable' }));
    // 發行版先讀合成的內容檔，它載不到才一個一個讀：一起擋掉，才會走到個別字典檔。
    await context.route(/\/bundle\/content-(?:zh-TW|en)-[0-9a-f]+\.json(\?|$)/, (route) => route.fulfill({ status: 503, body: 'unavailable' }));
    const page = await context.newPage();
    /** @type {{ type: string, text: string }[]} */
    const logs = [];
    /** @type {string[]} */
    const pageErrors = [];
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push({ type: m.type(), text: m.text() }); });
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.goto(`${url}/?mute=1`, { waitUntil: 'load' });
    await page.waitForFunction(() => {
      const loading = document.querySelector('#loading')?.textContent ?? '';
      return document.querySelector('#btn-start')?.textContent?.trim() || loading.includes('⚠');
    }, null, { timeout: 20_000 });
    const view = await page.evaluate(() => ({
      start: document.querySelector('#btn-start')?.textContent?.trim() ?? '',
      loading: document.querySelector('#loading')?.textContent ?? '',
      retry: Boolean(document.querySelector('#loading button')),
      lang: document.documentElement.lang,
    }));
    await shot(page, outDir, name);
    // 503 本身也會在主控台留一則「Failed to load resource」；只看程式自己印的
    const own = logs.filter((l) => !l.text.startsWith('Failed to load resource'));
    return { ...view, own, pageErrors };
  } finally {
    await context.close();
  }
}

export default {
  name: 'dict-fallback',
  /** @param {{ browser: import('playwright-core').Browser, url: string, outDir: string }} env */
  async run({ browser, url, outDir }) {
    const both = await open(browser, url, ['zh-TW', 'en'], outDir, 'dict-fallback-both');
    if (process.env.E2E_VERBOSE) console.log(`    ${JSON.stringify(both)}`);
    check(!both.start && both.retry && /重新整理/.test(both.loading) && /reload/i.test(both.loading),
      `兩個語言的 core.json 都載不到要顯示重新整理：${JSON.stringify(both)}`);
    const warns = both.own.filter((l) => l.type === 'warning' && l.text.includes('字典檔載不到'));
    const dist = both.own.some((l) => l.text.includes('內容合成檔載不到'));
    check(warns.length === (dist ? 2 : 1) && warns.some((l) => l.text.includes('zh-TW shared/i18n/zh-TW/core.json（HTTP 503）'))
      && warns.some((l) => l.text.includes('en shared/i18n/en/core.json（HTTP 503）')), `每次嘗試的缺檔警告列出路徑與原因：${JSON.stringify(both.own)}`);
    check(both.own.filter((l) => l.type === 'error').length === 1 && both.pageErrors.length === 0, `開機錯誤只印一則：${JSON.stringify(both)}`);

    const zhMissing = await open(browser, url, ['zh-TW'], outDir, 'dict-fallback-zh');
    if (process.env.E2E_VERBOSE) console.log(`    ${JSON.stringify(zhMissing)}`);
    check(zhMissing.start !== '' && !zhMissing.start.startsWith('title.') && zhMissing.lang === 'en' && !zhMissing.retry,
      `只缺繁中的 core.json 要改用英文開：${JSON.stringify(zhMissing)}`);
    check(zhMissing.own.filter((l) => l.type === 'error').length === 0 && zhMissing.pageErrors.length === 0,
      `只缺一個語言不算開機失敗：${JSON.stringify(zhMissing)}`);
  },
};
