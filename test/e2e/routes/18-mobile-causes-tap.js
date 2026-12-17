// @ts-check
// 觸控展示台後重點同一個螢幕座標，不能把面板上的錯誤證據送出。
import {
  allCards, check, enter, gameState, makeSave, noErrors, objectPoint, openGame, readSaveData, skipIntro, waitPlayable, waitState, worldPointOnCanvas,
} from '../harness.js';

export default {
  name: 'mobile-causes-tap',
  /** @param {{ browser: import('playwright-core').Browser, url: string }} env */
  async run({ browser, url }) {
    const cards = allCards().filter((id) => id !== 'ev-rootcause' && id !== 'ev-afterfix');
    const save = makeSave({ scene: 'causes', pos: [197, 260], cards, inspected: ['causes/__enter'] });
    const { page, context, errors } = await openGame(browser, url, { mobile: true, save });
    try {
      await enter(page);
      await skipIntro(page, { touch: true });
      await waitPlayable(page);
      const at = await worldPointOnCanvas(page, ...await objectPoint(page, 'pedestal-1'));
      await page.touchscreen.tap(at.x, at.y);
      check(!(await gameState(page)).sheet, '第一下觸控後角色還在走，面板尚未打開');
      await waitState(page, (s) => s.sheet === 'causes-pick');
      const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('.rv-pick')?.getAttribute('data-card'), at);
      check(hit === 'ev-report', '同一個螢幕座標在面板開啟後落在錯誤的證據卡上');
      await page.touchscreen.tap(at.x, at.y);
      const after = await gameState(page);
      const progress = (await readSaveData(page)).ext.causes;
      check((progress?.wrong ?? 0) === 0, '緊接著再點同一處，存檔仍沒有放錯紀錄');
      check(after.sheet === 'causes-pick' && after.causes.lit === 0 && !after.dialog, '重點同一處後仍可選卡');

      // 鍵盤立即關閉，改用「調查」開同一座展示台，直接觸控正確選項。
      await page.keyboard.press('Escape');
      await page.tap('#act-btn');
      await page.tap('#sheet button[data-card="ev-norotate"]');
      await waitState(page, (s) => s.causes.lit === 1);
      check((await readSaveData(page)).ext.causes.wrong === 0, '按「調查」後可以直接放對證據');
      noErrors(errors);
    } finally {
      await context.close();
    }
  },
};
