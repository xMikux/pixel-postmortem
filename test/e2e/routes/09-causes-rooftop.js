// @ts-check
// 從平台資料庫到屋頂，放完五張證據後，確認根因卡與樓梯間的門。
import assert from 'node:assert/strict';
import { allCards, check, clickWorld, closeSheet, enter, investigate, makeSave, noErrors, openGame, readSaveData, shot, waitDialogue, waitScene } from '../harness.js';
import { content as loaded } from '../../helpers/content.js';

const content = /** @type {import('../../../types/ctx').Content} */ (loaded);
const source = content.scenes.platformdb.objects.find((obj) => obj.door?.to === 'causes');
const objects = content.scenes.causes.objects;
const stairwell = objects.find((obj) => obj.door?.to === 'defend');
const answers = ['ev-norotate', 'ev-rootkey', 'ev-platformdb', 'ev-aug-alarm', 'ev-report'];
assert.ok(source && stairwell);

/** @typedef {import('../../../types/ctx').Snapshot & { objects: { door?: { to: string, open: boolean } }[] }} RouteState */
/** @typedef {{ pixelRpg: { state: RouteState } }} DebugWindow */

export default {
  name: 'causes-rooftop',
  /** @param {{ browser: import('playwright-core').Browser, url: string, outDir: string }} env */
  async run({ browser, url, outDir }) {
    const cards = allCards().filter((id) => id !== 'ev-rootcause' && id !== 'ev-afterfix');
    const save = makeSave({ scene: 'platformdb', pos: [507, 263], cards, inspected: ['platformdb/__enter'] });
    const { page, context, errors } = await openGame(browser, url, { save });
    try {
      await enter(page);
      await page.waitForFunction(() => {
        const state = (/** @type {DebugWindow} */ (/** @type {unknown} */ (globalThis))).pixelRpg.state;
        return state.running && !state.intro && !state.busy && !state.dialog;
      });
      await clickWorld(page, source.x, source.y - 16);
      await waitScene(page, 'causes');
      await waitDialogue(page);
      await shot(page, outDir, 'causes-01-rooftop');
      const doorOpen = () => page.evaluate(() => {
        const state = (/** @type {DebugWindow} */ (/** @type {unknown} */ (globalThis))).pixelRpg.state;
        return state.objects.some((obj) => obj.door?.to === 'defend' && obj.door.open);
      });
      check(!await doorOpen(), '放證據前，鐵門未開');
      for (const obj of objects) {
        if (!obj.pedestal) continue;
        await investigate(page, obj.x, obj.y - 24);
        await page.locator(`#sheet button[data-card="${answers[obj.pedestal - 1]}"]`).click();
        await page.waitForFunction((n) => (/** @type {DebugWindow} */ (/** @type {unknown} */ (globalThis))).pixelRpg.state.causes.lit === n, obj.pedestal);
      }
      await waitDialogue(page);
      await page.waitForSelector('#sheet:not([hidden])');
      await closeSheet(page);
      check((await readSaveData(page)).cards.includes('ev-rootcause'), '放完五張證據後拿到根因卡');
      check(await doorOpen(), '拿到根因卡後，鐵門打開');
      await shot(page, outDir, 'causes-02-door-open');
      await clickWorld(page, stairwell.x, stairwell.y - 11);
      await waitScene(page, 'defend');
      noErrors(errors);
    } finally {
      await context.close();
    }
  },
};
