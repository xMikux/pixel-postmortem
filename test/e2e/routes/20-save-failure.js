// @ts-check
import { check, enter, gameState, noErrors, openGame, readSaveData, SAVE_KEY, skipIntro, waitPlayable, waitState } from '../harness.js';

export default {
  name: 'save-failure',
  /** @param {{ browser: import('playwright-core').Browser, url: string }} env */
  async run({ browser, url }) {
    const { page, context, errors } = await openGame(browser, url, {
      async setup(ctx) {
        await ctx.addInitScript((key) => {
          const setItem = Storage.prototype.setItem;
          const quota = { blocked: true, attempts: /** @type {number[]} */ ([]) };
          /** @type {any} */ (globalThis).__quota = quota;
          Storage.prototype.setItem = function patched(k, v) {
            if (k === key && quota.blocked) {
              quota.attempts.push(performance.now());
              throw new DOMException('Full', 'QuotaExceededError');
            }
            return setItem.call(this, k, v);
          };
        }, SAVE_KEY);
      },
    });
    try {
      await enter(page);
      await skipIntro(page);
      await waitPlayable(page);
      check(await readSaveData(page) === null, '主存檔寫入失敗');
      const warning = page.locator('#save-warning');
      const menu = page.locator('#sheet .sheet-note');
      await page.click('#menu-btn');
      const message = await menu.innerText();
      check(message.includes('只保留在這個分頁') && !message.includes('自動存檔'), message);
      check(await warning.isVisible() && await warning.innerText() === message, '遊戲畫面也提示寫入失敗');
      await page.click('.menu-item[data-item="toTitle"]');
      check(await page.innerText('#loading') === message, '回標題仍提示');
      await page.click('.lang-btn[data-lang="en"]');
      await page.waitForSelector('html[lang="en"]');
      check((await page.innerText('#loading')).includes('only in this tab'), '英文提示');
      await enter(page);
      await waitPlayable(page);

      // 移動後停下來，選單保持打開。位置應該定時重試，恢復時即時更新提示。
      const start = (await gameState(page)).pos[0];
      await page.keyboard.down('ArrowRight');
      await waitState(page, (s, x) => s.pos[0] > x + 4, start);
      await page.keyboard.up('ArrowRight');
      await page.click('#menu-btn');
      const x = (await gameState(page)).pos[0];
      check((await menu.innerText()).includes('only in this tab'), '英文選單提示');
      await page.evaluate(() => { /** @type {any} */ (globalThis).__quota.attempts.length = 0; });
      await page.waitForFunction(() => /** @type {any} */ (globalThis).__quota.attempts.length >= 2, null, { timeout: 6000 });
      const [a, b] = await page.evaluate(() => {
        const quota = /** @type {any} */ (globalThis).__quota;
        quota.blocked = false;
        return quota.attempts;
      });
      check(b - a >= 1400, `重試間隔太短：${b - a} ms`);
      await page.waitForFunction((key) => localStorage.getItem(key), SAVE_KEY, { timeout: 5000 });
      check(Math.abs((await readSaveData(page)).pos[0] - x) < 0.1, '重試寫入最新位置');
      check(await warning.isHidden() && (await menu.innerText()).includes('saves automatically'), '成功後撤下提示並更新已開啟的選單');
      noErrors(errors);
    } finally {
      await context.close();
    }
  },
};
