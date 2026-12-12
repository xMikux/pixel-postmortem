// 冒煙路線：新存檔 → 開場 → 大廳 → 第一間（使用者的服務）→ 紀錄碎片 → 重播 → 第一張證據卡。
// 全程用真的滑鼠與鍵盤。重播的服務位置每次重排：用 id 從 pixelRpg.state 找 Node.js 那個服務現在的位置再點。
import {
  advanceDialogue, check, closeSheet, enter, gameState, investigateObject, noErrors, openGame, pointAtWorld, readSaveData, pressEnter,
  shot, sheetOpen, skipIntro, waitDialogue, waitScene, waitStandingAt, waitState, clickObject,
} from '../harness.js';
import { content } from '../../helpers/content.js';

const lobbyDoor = content.scenes.lobby.objects.find((obj) => obj.door?.to === 'services');
const TARGET = content.scenes.services.replay.objects.find((obj) => obj.target)?.id ?? 'svc-nextchat';

/** @param {import('playwright-core').Page} page */
async function checkCardMotion(page) {
  const bag = page.locator('#bag-btn.has-new');
  const cardTitle = page.locator('#sheet-body > .ev-card[data-card] h3');
  check(await bag.evaluate((el) => getComputedStyle(el, '::before').animationName) === 'ev-hop', '一般設定仍會跳動背包圖示');
  check(await cardTitle.evaluate((el) => getComputedStyle(el, '::before').animationName) === 'ev-pop', '一般設定仍會彈出卡片圖示');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  check(await bag.evaluate((el) => getComputedStyle(el, '::before').animationName) === 'none', '減少動態效果時背包圖示停止跳動');
  check(await cardTitle.evaluate((el) => getComputedStyle(el, '::before').animationName) === 'none', '減少動態效果時卡片圖示停止彈跳');
  check(await bag.evaluate((el) => getComputedStyle(el).boxShadow) !== 'none', '減少動態效果時仍有靜態的新卡提示');
}

export default {
  name: 'evidence-card',
  async run({ browser, url, outDir }) {
    const { page, context, errors } = await openGame(browser, url);
    try {
      await shot(page, outDir, 'evidence-01-title');
      await enter(page, { fresh: true });
      await skipIntro(page);
      await shot(page, outDir, 'evidence-02-lobby');

      // 刻意點門前的地板（不點門本身，點門會直接走進去）：走到門前，底下的按鈕變「進入」再按
      await pointAtWorld(page, lobbyDoor.x, lobbyDoor.y + 18);
      await pressEnter(page);
      await waitScene(page, 'services');
      await waitDialogue(page); // 進房間的開場白
      await shot(page, outDir, 'evidence-03-services');

      // 紀錄碎片：走過去調查 → 說明對話 → 重播開始
      await investigateObject(page, 'fragment');
      await advanceDialogue(page);
      await waitState(page, (s) => s.replay?.status === 'playing');
      await page.locator('#replay-hud').waitFor({ state: 'visible' });
      await shot(page, outDir, 'evidence-04-replay');

      // 找 Node.js 那個服務（打 8 下才倒；其他服務打不動或血少、沒用）：走過去，確認底下「附近的東西」是它再打
      await clickObject(page, TARGET);
      await waitStandingAt(page, TARGET);
      check(((await page.locator('#dock-focus').textContent()) ?? '').includes('Node.js'), '走到的服務應該是 Node.js');
      const hp = async () => (await gameState(page)).objects.find((/** @type {{ id: string }} */ obj) => obj.id === TARGET)?.hp ?? 0;
      let won = false;
      for (let i = 0; i < 20 && !(won = await sheetOpen(page)); i++) {
        const before = await hp();
        await page.keyboard.press('Space');
        // 每一下要等冷卻結束才算數：等血少一格或證據卡面板打開；冷卻中沒打到就再按
        await waitState(page, (s, { id, hp: was }) => s.sheet || (s.objects.find((obj) => obj.id === id)?.hp ?? 0) < was,
          { id: TARGET, hp: before }, { timeout: 1500 }).catch(() => {});
      }
      check(won, '應該打倒 Node.js 服務、拿到證據卡');
      await waitState(page, (s) => s.sheet);
      await shot(page, outDir, 'evidence-05-card');
      check((await page.locator('#sheet-body').textContent())?.includes('NextChat'), '證據卡面板應該是 NextChat 那張');
      await checkCardMotion(page);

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
