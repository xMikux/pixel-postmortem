// 冒煙路線：謝幕之後的存檔站在祭典廣場 → 調查燈籠旁的石板 → 門出現 → 走進開發者的小房間（只用英文代稱）。
import {
  advanceDialogue, check, clickWorld, enter, investigate, makeSave, noErrors, openGame, readSaveData, pressEnter, shot, waitDialogue, waitScene,
} from '../harness.js';

export default {
  name: 'devroom',
  async run({ browser, url, outDir }) {
    const save = makeSave({
      scene: 'plaza', pos: [380, 260], cards: 'all',
      inspected: ['lobby/guide', 'visited/plaza', 'sanctum/finale'],
      ext: { achievements: { finale: 1765400000000 } },
    });
    const { page, context, errors } = await openGame(browser, url, { save });
    try {
      await enter(page);
      await page.waitForTimeout(1200);
      await waitDialogue(page, 3000);

      // 兩座燈籠中間的石板（420, 184）
      await investigate(page, 420, 190);
      await advanceDialogue(page);
      await page.waitForTimeout(1500);
      await shot(page, outDir, 'devroom-01-door-found');
      check((await readSaveData(page)).inspected.includes('devroom/door-found'), '調查石板後存檔應該有 devroom/door-found');

      // 門出現在同一個位置：走過去、按「進入」
      await clickWorld(page, 420, 190);
      await pressEnter(page);
      await waitScene(page, 'devroom');
      await page.waitForTimeout(1500);
      await waitDialogue(page, 3000);
      await page.waitForTimeout(800);
      await shot(page, outDir, 'devroom-02-inside');
      check((await readSaveData(page)).inspected.includes('devroom/entered'), '進房間後存檔應該有 devroom/entered');
      noErrors(errors);
    } finally {
      await context.close();
    }
  },
};
