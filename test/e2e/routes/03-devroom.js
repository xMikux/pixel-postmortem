// 冒煙路線：謝幕之後的存檔站在祭典廣場 → 調查燈籠旁的石板 → 門出現 → 走進開發者的小房間（只用英文代稱）。
import {
  advanceDialogue, check, clickObject, enter, investigateObject, makeSave, noErrors, openGame, pointAtWorld, readSaveData, pressEnter, shot,
  skipIntro, waitDialogue, waitScene, waitState,
} from '../harness.js';
import { LANTERN, PLAZA_DOOR } from '../../../public/js/game/devroom.js';
import { REVEAL_MS } from '../../../public/js/game/features/devroom/state.js';

/** 等一下（進場對話會稍微晚一點出現），確認沒有對話框。 */
async function noDialogue(page, message) {
  await page.waitForTimeout(1200);
  const text = await page.locator('#dialogue').isVisible() ? await page.locator('#dialogue').textContent() : '';
  check(!text && !(await page.evaluate(() => globalThis.pixelRpg.state.dialog)), `${message}（${text}）`);
}

async function checkEmaOnMobile(browser, url) {
  const save = makeSave({ scene: 'plaza', pos: [252, 213], cards: 'all', lang: 'en',
    inspected: ['plaza/__enter', 'sanctum/finale', 'plaza/festival-lit', 'devroom/door-found'],
    ext: { achievements: { finale: 1765400000000 }, eggs: { found: ['bug'] }, mobilehints: { touchHint: true } },
  });
  const { page, context, errors } = await openGame(browser, url, { save, mobile: true, lang: 'en' });
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await enter(page);
    await page.waitForFunction(() => {
      const state = globalThis.pixelRpg.state;
      return state.running && !state.intro && !state.dialog && state.objects.some((obj) => obj.id === 'door-devroom');
    });
    await clickObject(page, 'ema', { touch: true });
    await page.waitForFunction(() => globalThis.pixelRpg.state.sheet === 'event1208');
    const state = await page.evaluate(() => globalThis.pixelRpg.state);
    check(state.scene === 'plaza' && state.inspected.includes('plaza/ema'), '英文手機點繪馬架後走到新位置並打開紀錄');
    noErrors(errors);
  } finally {
    await context.close();
  }
}

export default {
  name: 'devroom',
  async run({ browser, url, outDir }) {
    const save = makeSave({
      scene: 'plaza', pos: [380, 260], cards: 'all',
      inspected: ['lobby/guide', 'visited/plaza', 'sanctum/finale', 'plaza/festival-lit'],
      ext: { achievements: { finale: 1765400000000 } },
    });
    const { page, context, errors } = await openGame(browser, url, { save });
    try {
      await enter(page);
      await skipIntro(page); // 「繼續」的短版開場
      await noDialogue(page, '點過燈的存檔「繼續」回到廣場，不會跳出廣場的進場對話');

      // 兩座燈籠中間的石板（devroom.js 的 LANTERN）
      await investigateObject(page, LANTERN);
      await advanceDialogue(page);
      await waitState(page, (s, id) => s.inspected.includes('devroom/door-found') && s.objects.some((obj) => obj.id === id) && !s.dialog,
        PLAZA_DOOR.id);
      await page.waitForTimeout(REVEAL_MS); // 只為了截圖：等門浮現的動畫（snapshot 沒有這個進度）
      await shot(page, outDir, 'devroom-01-door-found');
      check((await readSaveData(page)).inspected.includes('devroom/door-found'), '調查石板後存檔應該有 devroom/door-found');

      // 門出現在同一個位置：刻意點門前站的位置（不點門本身），走過去再按「進入」
      await pointAtWorld(page, ...PLAZA_DOOR.back);
      await pressEnter(page);
      await waitScene(page, 'devroom');
      await waitState(page, (s) => s.scene === 'devroom' && !s.busy);
      await waitDialogue(page, 3000);
      await waitState(page, (s) => s.inspected.includes('devroom/entered') && !s.dialog);
      await shot(page, outDir, 'devroom-02-inside');
      check((await readSaveData(page)).inspected.includes('devroom/entered'), '進房間後存檔應該有 devroom/entered');

      // 從後台門回廣場：點過燈之後不會再有廣場的進場對話（先聽完小龍的導覽，免得它在路上說）
      await waitDialogue(page, 8000);
      await waitState(page, (s) => !s.dialog && !s.busy);
      await clickObject(page, 'door-plaza');
      await waitScene(page, 'plaza');
      await waitState(page, (s) => s.scene === 'plaza' && !s.busy);
      await noDialogue(page, '從後台門回到點過燈的廣場，不會跳出廣場的進場對話');
      noErrors(errors);
    } finally {
      await context.close();
    }
    await checkEmaOnMobile(browser, url);
  },
};
