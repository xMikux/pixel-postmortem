// 冒煙路線：主線通關的存檔站在祭典廣場 → 逐一調查三根柱子 → 結論 → 反思 → 謝幕 → 回廣場，謝幕旗標與成就都寫進存檔。
import {
  advanceDialogue, check, closeSheet, enter, investigate, makeSave, noErrors, openGame, readSaveData, shot, sheetOpen, waitDialogue,
} from '../harness.js';

const PILLARS = [['pillar-verify', 191, 232], ['pillar-least', 336, 245], ['pillar-assume', 432, 264]];

export default {
  name: 'plaza-finale',
  async run({ browser, url, outDir }) {
    const save = makeSave({ scene: 'plaza', pos: [320, 300], cards: 'all', inspected: ['lobby/guide', 'visited/plaza'] });
    const { page, context, errors } = await openGame(browser, url, { save });
    try {
      await enter(page);
      await page.waitForTimeout(1200);
      await waitDialogue(page, 3000); // 進廣場的開場白（有的話）
      await shot(page, outDir, 'plaza-01-before');

      for (const [i, [, x, y]] of PILLARS.entries()) {
        await investigate(page, x, y);
        if (!(await sheetOpen(page))) { await advanceDialogue(page); await page.waitForSelector('#sheet:not([hidden])', { timeout: 9000 }); }
        if (i === 0) await shot(page, outDir, 'plaza-02-pillar');
        if (i < PILLARS.length - 1) {
          await closeSheet(page);
          await advanceDialogue(page);
        }
      }
      // 第三根的面板關掉 → 結論 → 反思 → 謝幕，一頁頁往下
      await page.locator('#sheet-foot button').last().click();
      await page.waitForTimeout(700);
      await shot(page, outDir, 'plaza-03-conclusion');
      let title = '';
      for (let i = 0; i < 6 && await sheetOpen(page); i++) {
        title = (await page.locator('#sheet-title').textContent()) ?? '';
        if (i === 2) {
          await shot(page, outDir, 'plaza-04-credits');
          check(!(await page.locator('#ach-toast').isVisible()), '謝幕卡片開著時成就提示不該出現（Task FX24）');
        }
        await page.locator('#sheet-foot button').last().click();
        await page.waitForTimeout(600);
      }
      check(!(await sheetOpen(page)), '謝幕走完面板應該關掉');
      // Task FX24：關掉卡片之後才跳「解開成就：謝幕」，而且排在「祭典開始了！」提示條後面、不蓋住它
      await page.waitForSelector('#ach-toast:not([hidden])', { timeout: 9000 });
      check(/謝幕/.test((await page.locator('#ach-toast').textContent()) ?? ''), '關掉謝幕卡片後應該看到「解開成就：謝幕」');
      const overlap = await page.evaluate(() => {
        const a = document.getElementById('ach-toast')?.getBoundingClientRect();
        const t = document.getElementById('toast');
        const b = t && !t.hidden ? t.getBoundingClientRect() : null;
        return Boolean(a && b && !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom));
      });
      check(!overlap, '成就提示不該蓋住上方的黃色提示條');
      await shot(page, outDir, 'plaza-05-achievement');
      await page.waitForTimeout(1500);
      await shot(page, outDir, 'plaza-05-after');
      const after = await readSaveData(page);
      check(after.inspected.includes('plaza/finale'), `存檔應該有 plaza/finale 旗標（最後一頁：${title}）`);
      check(after.ext?.achievements?.finale, '成就 finale 應該解開');
      noErrors(errors);
    } finally {
      await context.close();
    }
  },
};
