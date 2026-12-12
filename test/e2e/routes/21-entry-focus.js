// @ts-check
import assert from 'node:assert/strict';
import { check, enter, gameState, noErrors, openGame, skipIntro } from '../harness.js';

export default {
  name: 'entry-focus',
  /** @param {{ browser: import('playwright-core').Browser, url: string }} env */
  async run({ browser, url }) {
    let release = () => {};
    const ready = new Promise((resolve) => { release = () => resolve(undefined); });
    const { page, context, errors } = await openGame(browser, url, {
      async setup(ctx) {
        await ctx.route(/\/assets\/manifest\.json(\?|$)/, async (route) => {
          await ready;
          await route.continue();
        });
      },
    });
    try {
      await page.click('#btn-start');
      check(await page.locator('#loading').isVisible() && await page.locator('#loading').innerText()
        && !await page.locator('#loading').evaluate((el) => el.closest('[inert]') !== null), '載入訊息保留在可讀區');
      const box = await page.locator('#btn-settings').boundingBox();
      assert.ok(box);
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      const sheet = (await gameState(page)).sheet;
      if (sheet) await page.keyboard.press('Escape');
      release();
      await page.waitForSelector('#intro .intro-skip:focus');
      await page.keyboard.press('Shift+Tab');
      const background = await page.evaluate(() => document.activeElement?.closest('#app') ? document.activeElement.id : null);
      const inert = await page.locator('#app').evaluate((el) => el.hasAttribute('inert'));
      await skipIntro(page);
      const focus = await page.evaluate(() => document.activeElement?.id);
      assert.deepEqual({ sheet, background, inert, focus }, { sheet: null, background: null, inert: true, focus: 'game' });
      await page.click('#menu-btn');
      await page.click('.menu-item[data-item="toTitle"]');
      await page.fill('#nickname', 'Efina');
      await enter(page, { fresh: true });
      await skipIntro(page);
      check(await page.locator('#sheet :focus').count() === 1, '進場有小龍專屬卡時，焦點留在面板');
      noErrors(errors);
    } finally {
      release();
      await context.close();
    }
  },
};
