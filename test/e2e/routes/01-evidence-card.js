// 冒煙路線：新存檔 → 開場 → 大廳 → 第一間（使用者的服務）→ 紀錄碎片 → 重播 → 第一張證據卡。
// 全程用真的滑鼠與鍵盤。重播的服務位置每次重排，所以逐個走過去、看底下「附近的東西」是不是 Node.js 再打。
import {
  advanceDialogue, check, clickWorld, closeSheet, enter, noErrors, openGame, readSaveData, pressEnter, shot, sheetOpen, skipIntro, waitDialogue, waitScene,
} from '../harness.js';

// 重播裡 12 個服務的位置（content/rooms/services/scene.json 的 replay.objects；每場重排，所以只看「有哪些位置」）
const SPOTS = [[134, 202], [205, 202], [275, 202], [365, 202], [506, 202], [134, 320], [275, 320], [435, 320], [435, 202], [205, 320], [365, 320], [506, 320]];

export default {
  name: 'evidence-card',
  async run({ browser, url, outDir }) {
    const { page, context, errors } = await openGame(browser, url);
    try {
      await shot(page, outDir, 'evidence-01-title');
      await enter(page, { fresh: true });
      await skipIntro(page);
      await shot(page, outDir, 'evidence-02-lobby');

      // 大廳的門在正上方：點門走過去，底下的按鈕變「進入」
      await clickWorld(page, 320, 200);
      await pressEnter(page);
      await waitScene(page, 'services');
      await waitDialogue(page); // 進房間的開場白
      await shot(page, outDir, 'evidence-03-services');

      // 紀錄碎片：走過去調查 → 說明對話 → 重播開始
      await clickWorld(page, 320, 262);
      await page.waitForSelector('#dialogue:not([hidden])', { timeout: 8000 });
      await advanceDialogue(page);
      await page.waitForSelector('#replay-hud:not([hidden])', { timeout: 5000 });
      await shot(page, outDir, 'evidence-04-replay');

      // 找 Node.js 那個服務（打 8 下才倒；其他服務打不動或血少、沒用）
      let won = false;
      for (const [x, y] of SPOTS) {
        await clickWorld(page, x, y);
        let focus = '';
        for (let i = 0; i < 16; i++) {
          await page.waitForTimeout(250);
          focus = (await page.locator('#dock-focus').textContent()) ?? '';
          if (focus.includes('Node.js')) break;
        }
        if (!focus.includes('Node.js')) continue;
        for (let i = 0; i < 14 && !(won = await sheetOpen(page)); i++) {
          await page.keyboard.press('Space');
          await page.waitForTimeout(300);
        }
        if (won) break;
      }
      check(won, '90 秒內應該找到並打倒 Node.js 服務、拿到證據卡');
      await page.waitForTimeout(600);
      await shot(page, outDir, 'evidence-05-card');
      check((await page.locator('#sheet-body').textContent())?.includes('NextChat'), '證據卡面板應該是 NextChat 那張');

      await closeSheet(page);
      await advanceDialogue(page);
      const save = await readSaveData(page);
      check(save?.cards?.includes('ev-nextchat'), '存檔裡應該有 ev-nextchat');
      noErrors(errors);
    } finally {
      await context.close();
    }
  },
};
