// @ts-check
// 從平台資料庫到屋頂，放完五張證據後，確認根因卡與樓梯間的門。
import assert from 'node:assert/strict';
import { SPRITE_WAIT_MS } from '../../../public/js/game/travel.js';
import {
  allCards, check, clickObject, closeSheet, enter, investigateObject, makeSave, noErrors, openGame, readSaveData, shot, waitDialogue, waitPlayable, waitScene,
} from '../harness.js';
import { content as loaded } from '../../helpers/content.js';

const content = /** @type {import('../../../types/ctx').Content} */ (loaded);
const source = content.scenes.platformdb.objects.find((obj) => obj.door?.to === 'causes');
const objects = content.scenes.causes.objects;
const stairwell = objects.find((obj) => obj.door?.to === 'defend');
const answers = ['ev-norotate', 'ev-rootkey', 'ev-platformdb', 'ev-aug-alarm', 'ev-report'];
assert.ok(source && stairwell);

// 冷啟動時屋頂和樓梯間的圖與樣式會在點門後才載完，之後才開始過場並寫存檔。
const travelTimeout = SPRITE_WAIT_MS + 5_000;

/** @typedef {import('../../../types/ctx').Snapshot & { objects: { door?: { to: string, open: boolean } }[] }} RouteState */
/** @typedef {{ pixelRpg: { state: RouteState } }} DebugWindow */

export default {
  name: 'causes-rooftop',
  /** @param {{ browser: import('playwright-core').Browser, url: string, outDir: string }} env */
  async run({ browser, url, outDir }) {
    const cards = allCards().filter((id) => id !== 'ev-rootcause' && id !== 'ev-afterfix');
    const save = makeSave({
      scene: 'platformdb', pos: [507, 263], cards, inspected: ['platformdb/__enter'],
      ext: { causes: { placed: { 1: answers[0], 2: 'constructor', 3: 42 } } },
    });
    const { page, context, errors } = await openGame(browser, url, { save });
    try {
      await enter(page);
      await waitPlayable(page);
      await clickObject(page, source.id);
      await waitScene(page, 'causes', travelTimeout);
      await waitDialogue(page);
      await shot(page, outDir, 'causes-01-rooftop');
      const doorOpen = () => page.evaluate(() => {
        const state = (/** @type {DebugWindow} */ (/** @type {unknown} */ (globalThis))).pixelRpg.state;
        return state.objects.some((obj) => obj.door?.to === 'defend' && obj.door.open);
      });
      check(!await doorOpen(), '尚未放滿證據，鐵門未開');
      const restored = await page.evaluate(() => (/** @type {DebugWindow} */ (/** @type {unknown} */ (globalThis))).pixelRpg.state.causes);
      assert.deepEqual(restored?.placed, { 1: answers[0] }, '混合好壞卡號時只保留合法台座');
      check(restored?.lit === 1, '合法的台座仍亮著');
      for (const obj of objects) {
        if (!obj.pedestal || obj.pedestal === 1) continue;
        await investigateObject(page, obj.id);
        await page.locator(`#sheet button[data-card="${answers[obj.pedestal - 1]}"]`).click();
        await page.waitForFunction((n) => (/** @type {DebugWindow} */ (/** @type {unknown} */ (globalThis))).pixelRpg.state.causes.lit === n, obj.pedestal);
      }
      await waitDialogue(page);
      await page.waitForSelector('#sheet:not([hidden])');
      await closeSheet(page);
      check((await readSaveData(page)).cards.includes('ev-rootcause'), '放完五張證據後拿到根因卡');
      check(await doorOpen(), '拿到根因卡後，鐵門打開');
      await shot(page, outDir, 'causes-02-door-open');
      await clickObject(page, stairwell.id);
      await waitScene(page, 'defend', travelTimeout);
      noErrors(errors);
    } finally {
      await context.close();
    }
  },
};
