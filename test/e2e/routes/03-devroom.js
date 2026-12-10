// 冒煙路線：謝幕之後的存檔站在祭典廣場 → 調查燈籠旁的石板 → 門出現 → 走進開發者的小房間（只用英文代稱）。
import {
  advanceDialogue, check, clickWorld, enter, investigate, makeSave, noErrors, openGame, readSaveData, pressEnter, shot, waitDialogue, waitScene,
} from '../harness.js';
import { content } from '../../helpers/content.js';
import { tapCenter } from '../../helpers/spacing.js';

async function checkEmaOnMobile(browser, url) {
  const ema = content.scenes.plaza.objects.find((obj) => obj.id === 'ema');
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
    const { camera, layout } = await page.evaluate(() => globalThis.pixelRpg.state);
    const box = await page.locator('#game').boundingBox();
    const [x, y] = tapCenter(ema);
    await page.touchscreen.tap(box.x + (x - camera.camX) * box.width / layout.viewW,
      box.y + (y - camera.camY) * box.height / layout.viewH);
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
    await checkEmaOnMobile(browser, url);
  },
};
