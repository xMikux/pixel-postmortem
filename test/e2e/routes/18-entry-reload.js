// @ts-check
import assert from 'node:assert/strict';
import { check, makeSave, noErrors, openGame, readSaveData } from '../harness.js';

const preferences = {
  music: { music: 0.21, sfx: 0.33, musicMuted: true, sfxMuted: false },
  display: { pixelPerfect: true }, joystick: { enabled: false }, fx: { level: 'low', auto: 'std' },
};
const toggle = '[aria-describedby="analytics-note"]';

export default {
  name: 'entry-reload',
  /** @param {{ browser: import('playwright-core').Browser, url: string }} env */
  async run({ browser, url }) {
    const results = [];
    for (const loading of [true, false]) {
      const save = makeSave({
        scene: 'services', cards: ['ev-nextchat'],
        ext: { ...preferences, causes: { wrong: 1 }, fx: { ...preferences.fx, unknown: true } },
      });
      const { page, context, errors } = await openGame(browser, url, {
        save,
        async setup(ctx) {
          // 第一頁不回 manifest，重載後正常回應。
          if (loading) await ctx.route(/\/assets\/manifest\.json(\?|$)/, () => {}, { times: 1 });
        },
      });
      try {
        await page.click('#btn-settings');
        await page.click(toggle);
        await page.keyboard.press('Escape');
        check((await readSaveData(page)).ext.analytics.enabled === false, '標題已關閉統計');
        await page.click('#btn-start');
        if (loading) check(await page.isVisible('#title'), '仍在等圖');
        else await page.waitForSelector('#intro');
        const first = await readSaveData(page);
        check(first.scene === 'lobby' && !first.inspected.length && !first.cards.length, '新局不繼承進度');
        await page.reload();
        await page.waitForSelector('#btn-continue:visible');
        await page.click('#btn-settings');
        results.push({ first: first.ext, reload: (await readSaveData(page)).ext, checked: await page.getAttribute(toggle, 'aria-checked') });
        noErrors(errors);
      } finally {
        await context.close();
      }
    }
    const ext = { ...preferences, analytics: { enabled: false } };
    assert.deepEqual(results, Array(2).fill({ first: ext, reload: ext, checked: 'false' }));
  },
};
