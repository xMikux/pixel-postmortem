// @ts-check
// 兩個分頁共用存檔：同一個 context 開兩頁，A 進遊戲走動（進度寫進 storage），停在標題的 B 改暱稱。
// B 只把暱稱寫上去，A 的位置留著；B 的標題下方提示「其他分頁更新了進度，請重新整理」，重新整理後讀到的是 A 的進度與 B 的暱稱。
import { check, enter, gameState, makeSave, noErrors, openGame, readSaveData, SAVE_KEY, skipIntro, waitPlayable, waitState } from '../harness.js';
import { readFileSync } from 'node:fs';

const OTHER_TAB = JSON.parse(readFileSync(new URL('../../../public/content/shared/i18n/zh-TW/save.json', import.meta.url), 'utf8')).save.otherTab;

export default {
  name: 'save-tabs',
  /** @param {{ browser: import('playwright-core').Browser, url: string }} env */
  async run({ browser, url }) {
    const { page: a, context, errors } = await openGame(browser, url, { save: makeSave({ scene: 'lobby', pos: [320, 268], name: '' }) });
    try {
      const b = await context.newPage();
      b.on('pageerror', (e) => errors.push(`B pageerror: ${e.message}`));
      b.on('console', (m) => { if (m.type() === 'error') errors.push(`B console.error: ${m.text()}`); });
      await b.goto(`${url}/?mute=1`, { waitUntil: 'load' });
      await b.waitForFunction(() => document.querySelector('#btn-start')?.textContent?.trim(), null, { timeout: 20_000 });

      await enter(a);
      await skipIntro(a);
      await waitPlayable(a);
      const start = (await gameState(a)).pos[0];
      await a.keyboard.down('ArrowRight');
      await waitState(a, (s, x) => s.pos[0] > x + 20, start);
      await a.keyboard.up('ArrowRight');
      await a.click('#menu-btn'); // 打開選單會存一次目前的位置
      await a.waitForFunction(([key, x]) => (JSON.parse(localStorage.getItem(key) ?? 'null')?.pos?.[0] ?? 0) > x + 20, [SAVE_KEY, start]);
      const progress = await readSaveData(a);

      await b.fill('#nickname', '分頁B');
      await b.locator('#nickname').blur(); // 打字時不存，離開欄位才寫
      const after = await readSaveData(b);
      check(after.name === '分頁B', `B 的暱稱寫進去了：${after.name}`);
      check(JSON.stringify(after.pos) === JSON.stringify(progress.pos), `A 的位置沒被 B 蓋掉：${after.pos} / ${progress.pos}`);
      check(JSON.stringify(after.inspected) === JSON.stringify(progress.inspected), 'A 的旗標沒被 B 蓋掉');
      check(await b.innerText('#loading') === OTHER_TAB, `B 提示重新整理：${await b.innerText('#loading')}`);

      await b.reload({ waitUntil: 'load' });
      await b.waitForFunction(() => document.querySelector('#btn-start')?.textContent?.trim(), null, { timeout: 20_000 });
      check(await b.inputValue('#nickname') === '分頁B', '重新整理後讀到 B 的暱稱');
      check(await b.locator('#btn-continue').isVisible(), '重新整理後可以繼續');
      check(await b.innerText('#loading') === '', '重新整理後不再提示');
      noErrors(errors);
    } finally {
      await context.close();
    }
  },
};
