// @ts-check
import assert from 'node:assert/strict';
import {
  allCards, check, enter, gameState, investigateObject, makeSave, noErrors, openGame, readSaveData, skipIntro, waitPlayable, waitState,
} from '../harness.js';

/** @param {import('playwright-core').Page} page */
async function exitDialogue(page) {
  await waitState(page, (s) => s.dialog);
  await page.click('#menu-btn');
  await page.click('.menu-item[data-item="toTitle"]');
  await page.waitForSelector('#title:visible');
  const { running, dialog, replay } = await gameState(page);
  return { running, dialog, replay: replay?.status ?? null };
}

export default {
  name: 'dialog-exit',
  /** @param {{ browser: import('playwright-core').Browser, url: string }} env */
  async run({ browser, url }) {
    const fragment = await openGame(browser, url, { save: makeSave({ scene: 'services', inspected: ['services/__enter'] }) });
    let fragmentExit;
    try {
      const { page } = fragment;
      await enter(page);
      await skipIntro(page);
      await waitPlayable(page);
      await investigateObject(page, 'fragment');
      fragmentExit = await exitDialogue(page);
      await enter(page);
      await waitPlayable(page);
      await investigateObject(page, 'fragment');
      await page.keyboard.press('Escape');
      await waitState(page, (s) => s.replay?.status === 'playing');
      noErrors(fragment.errors);
    } finally {
      await fragment.context.close();
    }

    const placed = { 1: 'ev-norotate', 2: 'ev-rootkey', 3: 'ev-platformdb', 4: 'ev-aug-alarm' };
    const save = makeSave({
      scene: 'causes', pos: [503, 300], inspected: ['causes/__enter'], ext: { causes: { placed } },
      cards: allCards().filter((id) => id !== 'ev-rootcause' && id !== 'ev-afterfix'),
    });
    for (const fresh of [true, false]) {
      const { page, context, errors } = await openGame(browser, url, { save });
      try {
        await enter(page);
        await skipIntro(page);
        await waitPlayable(page);
        await investigateObject(page, 'pedestal-5');
        await page.click('#sheet button[data-card="ev-report"]');
        const roofExit = await exitDialogue(page);
        check(!(await readSaveData(page)).cards.includes('ev-rootcause'), '退出時尚未領卡');
        if (fresh) await page.click('.lang-btn[data-lang="en"]');
        await enter(page, { fresh });
        await skipIntro(page);
        if (fresh) {
          const { scene, dialog } = await gameState(page);
          await page.keyboard.press('Escape');
          const stopped = { running: false, dialog: false, replay: null };
          assert.deepEqual({ fragmentExit, roofExit, scene, dialog, cards: (await readSaveData(page)).cards },
            { fragmentExit: stopped, roofExit: stopped, scene: 'lobby', dialog: false, cards: [] });
        } else {
          await waitState(page, (s) => s.sheet && s.cards.includes('ev-rootcause'));
          check((await readSaveData(page)).cards.includes('ev-rootcause'), '繼續原局補領根因卡');
        }
        noErrors(errors);
      } finally {
        await context.close();
      }
    }
  },
};
