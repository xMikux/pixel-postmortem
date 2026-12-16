// @ts-check
// 從頭開始：新局在開場與第一個場景準備好、真的開始遊戲時才寫進 storage，之前關頁或重新整理舊進度還在；
// 寫進去的第一筆就帶著裝置偏好（音量、特效、縮放、搖桿、統計開關），重新整理後照舊。
import assert from 'node:assert/strict';
import { GAME_ATLAS, check, makeSave, noErrors, openGame, readSaveData, skipIntro, waitPlayable } from '../harness.js';

const preferences = {
  music: { music: 0.21, sfx: 0.33, musicMuted: true, sfxMuted: false },
  display: { pixelPerfect: true }, joystick: { enabled: false }, fx: { level: 'low', auto: 'std' },
};
const toggle = '[aria-describedby="analytics-note"]';
/** 新局開始之後才有的這一局資料（主線計時）不比。 @param {Record<string, unknown>} ext */
const settingsOnly = ({ plaza: _run, ...rest }) => rest;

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
          // 第一頁不回進遊戲要等的合圖，重載後正常回應。
          if (loading) await ctx.route(GAME_ATLAS, () => {}, { times: 1 });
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
        // 新局還沒真的開始（等圖、開場中）：storage 裡還是舊進度，這時關頁或重新整理不會丟進度
        const pending = await readSaveData(page);
        check(pending.scene === 'services' && pending.cards.length === 1, '開始之前舊進度還在');
        /** @type {unknown} */
        let first = null;
        if (!loading) {
          await skipIntro(page);
          await waitPlayable(page);
          const started = await readSaveData(page);
          check(started.scene === 'lobby' && !started.inspected.includes('lobby/guide') && !started.cards.length, `新局不繼承進度：${JSON.stringify(started.inspected)}`);
          first = settingsOnly(started.ext);
        }
        await page.reload();
        await page.waitForSelector('#btn-continue:visible');
        const reloaded = await readSaveData(page);
        if (loading) check(reloaded.scene === 'services' && reloaded.cards.length === 1, '重新整理後仍是舊進度');
        await page.click('#btn-settings');
        results.push({ first, reload: loading ? reloaded.ext : settingsOnly(reloaded.ext), checked: await page.getAttribute(toggle, 'aria-checked') });
        noErrors(errors);
      } finally {
        await context.close();
      }
    }
    const ext = { ...preferences, analytics: { enabled: false } };
    const old = { ...preferences, causes: { wrong: 1 }, fx: { ...preferences.fx, unknown: true }, analytics: { enabled: false } };
    assert.deepEqual(results, [{ first: null, reload: old, checked: 'false' }, { first: ext, reload: ext, checked: 'false' }]);
  },
};
