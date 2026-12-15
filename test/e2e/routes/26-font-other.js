// @ts-check
// 冒煙路線：打開地圖面板（還沒解開的房間前面有 🔒）不會下載 Cubic_11-other.woff2（324 KB）。
// 🔒、▶、✓ 這類符號兩段字型都沒有，tokens.css 把它們從 Cubic_11-other 的範圍扣掉，直接用系統字。
import { check, enter, noErrors, openGame, skipIntro, waitPlayable, waitState } from '../harness.js';

export default {
  name: 'font-other',
  /** @param {{ browser: import('playwright-core').Browser, url: string }} env */
  async run({ browser, url }) {
    /** @type {string[]} 從開機就記下的字型請求 */
    const fonts = [];
    const { page, context, errors } = await openGame(browser, url, {
      // 開發版是 /fonts/<名字>.woff2，發行版是 /fonts/hashed/<名字>-<雜湊>.woff2
      setup: async (ctx) => { ctx.on('request', (r) => { if (/\/fonts\/.+\.woff2(\?|$)/.test(r.url())) fonts.push(new URL(r.url()).pathname); }); },
    });
    try {
      await enter(page, { fresh: true });
      await skipIntro(page);
      await waitPlayable(page);
      await page.click('#map-btn');
      await waitState(page, (s) => s.sheet === 'map');
      check((await page.locator('#sheet').innerText()).includes('🔒'), '地圖面板上有還沒解開的房間（🔒）');
      await page.evaluate(() => document.fonts.ready.then(() => new Promise((resolve) => { setTimeout(resolve, 300); })));
      await page.waitForLoadState('networkidle');
      check(fonts.some((p) => p.includes('Cubic_11-game')), `有下載遊戲字型（確認有記到字型請求）：${fonts.join('、')}`);
      check(!fonts.some((p) => p.includes('Cubic_11-other')), `不該下載 Cubic_11-other：${fonts.join('、')}`);
      const loaded = await page.evaluate(() => [...document.fonts].filter((f) => f.status !== 'unloaded').map((f) => f.family));
      check(loaded.includes('"Cubic 11"') || loaded.includes('Cubic 11'), `遊戲字型有載入：${loaded.join('、')}`);
      noErrors(errors);
    } finally {
      await context.close();
    }
  },
};
