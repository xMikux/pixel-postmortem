// @ts-check
import {
  check, enter, makeSave, noErrors, openGame, skipIntro, waitPlayable,
} from '../harness.js';

/** @param {import('playwright-core').Page} page @param {string} entry */
async function checkDragonDetails(page, entry) {
  const sheet = page.locator('#sheet');
  const details = sheet.locator('.ach-dragon');
  const summary = details.locator('summary');
  await sheet.waitFor({ state: 'visible' });
  check(await sheet.locator('#sheet-foot button').evaluate((el) => el === document.activeElement), `${entry}：開啟時焦點在關閉鈕`);
  await page.keyboard.press('Shift+Tab');
  check(await summary.evaluate((el) => el === document.activeElement), `${entry}：Shift+Tab 移到小龍區標題`);
  /** @type {[string, boolean][]} */
  const presses = [['Enter', true], ['Space', false], ['Space', true], ['Enter', false]];
  for (const [key, open] of presses) {
    await page.keyboard.press(key);
    check(await sheet.isVisible(), `${entry}：${key} 後面板仍開著`);
    check(await details.evaluate((el) => el.hasAttribute('open')) === open, `${entry}：${key} 切換小龍區`);
  }
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'hidden' });
}

export default {
  name: 'achievements-keyboard',
  /** @param {{ browser: import('playwright-core').Browser, url: string }} env */
  async run({ browser, url }) {
    const save = makeSave({ scene: 'lobby', inspected: ['lobby/guide'] });
    const { page, context, errors } = await openGame(browser, url, { save });
    try {
      await page.locator('#btn-achievements').click();
      await checkDragonDetails(page, '標題');
      await enter(page);
      await skipIntro(page);
      await waitPlayable(page);
      await page.locator('#menu-btn').click();
      await page.locator('[data-item="achievements"]').click();
      await checkDragonDetails(page, '遊戲中');
      noErrors(errors);
    } finally {
      await context.close();
    }
  },
};
