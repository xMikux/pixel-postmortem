// 冒煙路線：調查三根柱子，等結論碑升起再點它謝幕，確認旗標與成就寫進存檔。
import {
  advanceDialogue, check, closeSheet, enter, investigate, makeSave, noErrors, openGame, readSaveData, shot, sheetOpen, waitDialogue,
} from '../harness.js';
import { content } from '../../helpers/content.js';

const objects = content.scenes.plaza.objects;
const pillars = objects.filter((obj) => obj.zt);
const stone = objects.find((obj) => obj.id === 'conclusion-stone');

async function touchStone(browser, url) {
  const inspected = ['plaza/__enter', ...pillars.map((obj) => `plaza/${obj.id}`)];
  // 從碑右邊點，確保同一手勢開面板的回歸檢查涵蓋左半畫布延後到放手的輕點。
  const save = makeSave({ scene: 'plaza', pos: [360, 243], cards: 'all', inspected });
  const { page, context, errors } = await openGame(browser, url, { save, mobile: true });
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await enter(page);
    await page.waitForFunction(() => globalThis.pixelRpg.state.running && !globalThis.pixelRpg.state.intro);
    const { camera, layout } = await page.evaluate(() => globalThis.pixelRpg.state);
    const box = await page.locator('#game').boundingBox();
    const stoneX = (stone.x - camera.camX) * box.width / layout.viewW;
    check(stoneX < box.width / 2, '結論碑應該在手機畫布左半邊');
    await page.touchscreen.tap(box.x + stoneX,
      box.y + (stone.y - 32 - camera.camY) * box.height / layout.viewH);
    await page.waitForFunction(() => globalThis.pixelRpg.state.sheet === 'conclusion', null, { timeout: 3000 });
    check(await closeSheet(page) === 3, '觸控調查結論碑後應該完整顯示結論、反思和謝幕三頁');
    noErrors(errors);
  } finally {
    await context.close();
  }
}

export default {
  name: 'plaza-finale',
  async run({ browser, url, outDir }) {
    const save = makeSave({ scene: 'plaza', pos: [320, 300], cards: 'all', inspected: ['lobby/guide', 'visited/plaza'] });
    const { page, context, errors } = await openGame(browser, url, { save });
    try {
      await enter(page);
      await page.waitForTimeout(1200);
      await waitDialogue(page, 3000); // 進廣場的開場白（有的話）
      const hasStone = () => page.evaluate(() => globalThis.pixelRpg.state.objects.some((obj) => obj.id === 'conclusion-stone'));
      check(!(await hasStone()), '柱子還沒看完時，結論碑不會出現在可調查物件裡');
      await shot(page, outDir, 'plaza-01-before');

      for (const [i, { x, y }] of pillars.entries()) {
        await investigate(page, x, y);
        if (!(await sheetOpen(page))) { await advanceDialogue(page); await page.waitForSelector('#sheet:not([hidden])', { timeout: 9000 }); }
        if (i === 0) await shot(page, outDir, 'plaza-02-pillar');
        check(!(await hasStone()), '柱子面板仍開著時，結論碑還沒升起');
        await closeSheet(page, 1);
        check(!(await sheetOpen(page)), '看完柱子應該回到廣場');
      }
      await page.waitForFunction(() => globalThis.pixelRpg.state.plaza.conclusion === 'ready');
      check(!(await sheetOpen(page)), '結論碑升起後要等玩家調查才開始謝幕');
      check(!(await readSaveData(page)).inspected.includes('plaza/finale'), '調查結論碑以前沒有謝幕旗標');
      await investigate(page, stone.x, stone.y - 32);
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
      // Task FX24：等「祭典開始了！」提示條收起，才顯示解開謝幕成就。
      await page.waitForSelector('#toast:not([hidden])');
      check(/祭典開始/.test((await page.locator('#toast').textContent()) ?? ''), '回廣場應該先看到「祭典開始了！」');
      check(!(await page.locator('#ach-toast').isVisible()), '祭典開始提示還在時，成就應該排隊');
      await page.waitForSelector('#ach-toast:not([hidden])', { timeout: 9000 });
      check(/謝幕/.test((await page.locator('#ach-toast').textContent()) ?? ''), '關掉謝幕卡片後應該看到「解開成就：謝幕」');
      check(!(await page.locator('#toast').isVisible()), '成就出現時，祭典開始提示應該已經收起');
      await shot(page, outDir, 'plaza-05-achievement');
      await page.waitForTimeout(1500);
      await shot(page, outDir, 'plaza-05-after');
      const after = await readSaveData(page);
      check(after.inspected.includes('plaza/finale'), `存檔應該有 plaza/finale 旗標（最後一頁：${title}）`);
      check(after.ext?.achievements?.finale, '成就 finale 應該解開');
      await investigate(page, stone.x, stone.y - 32);
      check(await closeSheet(page) === 3, '再次調查結論碑可以重看結論、反思和謝幕');
      noErrors(errors);
    } finally {
      await context.close();
    }
    await touchStone(browser, url);
  },
};
