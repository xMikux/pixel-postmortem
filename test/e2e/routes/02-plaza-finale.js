// 冒煙路線：從防守走進準備中的廣場，上山看完三柱與謝幕，再走下台階點燈。
import {
  advanceDialogue, allCards, check, clickWorld, closeSheet, enter, investigate, makeSave, noErrors, openGame, pressEnter, readSaveData,
  shot, sheetOpen, waitDialogue, waitScene,
} from '../harness.js';
import { content } from '../../helpers/content.js';

const objects = content.scenes.sanctum.objects;
const pillars = objects.filter((obj) => obj.zt);
const stone = objects.find((obj) => obj.id === 'conclusion-stone');
const back = objects.find((obj) => obj.door?.to === 'plaza');
const plazaDoor = content.scenes.defend.objects.find((obj) => obj.door?.to === 'plaza');
const omikuji = content.scenes.plaza.objects.find((obj) => obj.id === 'stall-omikuji');
const hasStone = (page) => page.evaluate(() => globalThis.pixelRpg.state.objects.some((obj) => obj.id === 'conclusion-stone'));

const waitForTravel = (page, to, mode) => page.waitForFunction(([room, type]) => {
  const map = globalThis.pixelRpg.state.travelmap;
  return map?.to === room && map.mode === type;
}, [to, mode]);

const waitForFestival = (page, phase) => page.waitForFunction((wanted) => globalThis.pixelRpg.state.festival.phase === wanted, phase);

async function waitPlayable(page) {
  await page.waitForFunction(() => {
    const state = globalThis.pixelRpg.state;
    return state.running && !state.intro && !state.busy && !state.dialog;
  });
}

async function checkPrepPanels(page) {
  await page.locator('#map-btn').click();
  check(await page.locator('[data-room="sanctum"]').isEnabled(), '準備中也可以從地圖前往神域');
  check(await page.locator('[data-room="devroom"]').count() === 0, '未探索的後台不會出現在地圖上');
  await closeSheet(page);
  await page.locator('#menu-btn').click();
  await page.locator('[data-item="achievements"]').click();
  check(await page.locator('[data-ach="plaza-stalls"].is-locked').count() === 1, '成就面板保留待收集的攤位成就');
  await page.locator('.col-open').click();
  check(await page.locator('.col-summary').getByText('廣場的收藏品會在祭典點燈後開放。').isVisible(), '圖鑑說明廣場的收藏品何時開放');
  await closeSheet(page);
}

async function walkUp(page) {
  await waitPlayable(page);
  await page.keyboard.down('ArrowUp');
  try {
    await waitForTravel(page, 'sanctum', 'quick');
    await waitScene(page, 'sanctum', 5000);
  } finally {
    await page.keyboard.up('ArrowUp');
  }
  await page.waitForFunction(() => !globalThis.pixelRpg.state.busy);
  await waitDialogue(page);
}

async function checkMissing(browser, url, outDir) {
  const save = makeSave({ scene: 'plaza', pos: [320, 218], cards: allCards().slice(0, -1), inspected: ['plaza/__enter-preparing'] });
  const { page, context, errors } = await openGame(browser, url, { save });
  try {
    await enter(page);
    await waitPlayable(page);
    const visible = await page.evaluate(() => globalThis.pixelRpg.state.objects.map(({ id }) => id));
    check(visible.join(',') === 'festival-admin,door-sanctum,door-defend', '準備中只看得到管理員和兩扇門');
    check(await page.evaluate(() => globalThis.pixelRpg.state.fx.ambient === 0), '準備中不跑煙火和其他氣氛粒子');
    await clickWorld(page, omikuji.x, 166);
    await page.waitForFunction(() => globalThis.pixelRpg.state.pos[1] < 190);
    check(!(await readSaveData(page)).inspected.includes('plaza/stall-omikuji'), '點準備中的籤筒只走路，無法抽籤');
    await clickWorld(page, 320, 117);
    await waitScene(page, 'sanctum');
    await page.waitForFunction(() => !globalThis.pixelRpg.state.busy);
    await waitDialogue(page);
    await shot(page, outDir, 'sanctum-01-missing');
    const pillar = pillars[1];
    await investigate(page, pillar.x, pillar.y - 19);
    check(!await sheetOpen(page), '證據還缺一張時只能看提示');
    await advanceDialogue(page);
    check(!await hasStone(page), '缺卡的玩家看不到結論碑');
    check(!(await readSaveData(page)).inspected.includes(`sanctum/${pillar.id}`), '缺卡時不記柱火進度');
    await clickWorld(page, back.x, back.y - 40);
    await pressEnter(page);
    await waitScene(page, 'plaza');
    await waitForFestival(page, 'preparing');
    check((await readSaveData(page)).pos[1] >= 175, '下山後站在神社台階前');
    noErrors(errors);
  } finally {
    await context.close();
  }
}

async function skipLights(browser, url, skip) {
  const save = makeSave({ scene: 'sanctum', pos: [320, 310], cards: 'all',
    inspected: ['visited/plaza', 'sanctum/__enter', 'sanctum/finale'],
  });
  const { page, context, errors } = await openGame(browser, url, { save });
  try {
    if (skip === 'reduced') await page.emulateMedia({ reducedMotion: 'reduce' });
    await enter(page);
    await waitPlayable(page);
    await clickWorld(page, back.x, back.y - 11);
    await waitScene(page, 'plaza');
    if (skip !== 'reduced') {
      await waitForFestival(page, 'lighting');
      if (skip === 'keyboard') await page.keyboard.press('Space');
      else await clickWorld(page, omikuji.x, 166);
    }
    await waitForFestival(page, 'lit');
    const after = await readSaveData(page);
    check(after.inspected.includes('plaza/festival-lit'), '跳過或減少動態後，旗標要照常存檔');
    check(!after.inspected.includes('plaza/stall-omikuji'), '跳過點燈的輸入不能同時抽籤');
    noErrors(errors);
  } finally {
    await context.close();
  }
}

async function touchStone(browser, url) {
  const inspected = ['sanctum/__enter', ...pillars.map((obj) => `sanctum/${obj.id}`)];
  // 從碑右邊點，確保同一手勢開面板的回歸檢查涵蓋左半畫布延後到放手的輕點。
  const save = makeSave({ scene: 'sanctum', pos: [370, 211], cards: 'all', inspected, lang: 'en' });
  const { page, context, errors } = await openGame(browser, url, { save, mobile: true, lang: 'en' });
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await enter(page);
    await page.waitForFunction(() => globalThis.pixelRpg.state.running && !globalThis.pixelRpg.state.intro);
    check(await page.locator('#scene-name').evaluate((tag) => tag.scrollWidth <= tag.clientWidth && tag.scrollHeight <= tag.clientHeight), '直式手機能顯示完整英文場景名');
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
    const save = makeSave({ scene: 'defend', pos: [plazaDoor.x, plazaDoor.y + 20], cards: 'all', inspected: ['lobby/guide', 'defend/__enter'] });
    const { page, context, errors } = await openGame(browser, url, { save });
    try {
      await enter(page);
      await waitPlayable(page);
      await clickWorld(page, plazaDoor.x, plazaDoor.y - 11);
      await waitForTravel(page, 'plaza', 'full');
      await waitScene(page, 'plaza');
      await page.waitForFunction(() => !globalThis.pixelRpg.state.busy);
      await waitDialogue(page);
      await checkPrepPanels(page);
      await shot(page, outDir, 'plaza-01-before');
      await walkUp(page);
      check(!(await hasStone(page)), '柱子還沒看完時，結論碑不會出現在可調查物件裡');

      for (const [i, { x, y }] of pillars.entries()) {
        await investigate(page, x, y - 19);
        if (!(await sheetOpen(page))) { await advanceDialogue(page); await page.waitForSelector('#sheet:not([hidden])', { timeout: 9000 }); }
        if (i === 0) await shot(page, outDir, 'plaza-02-pillar');
        check(!(await hasStone(page)), '柱子面板仍開著時，結論碑還沒升起');
        await closeSheet(page, 1);
        check(!(await sheetOpen(page)), '看完柱子應該回到神域');
      }
      await page.waitForFunction(() => globalThis.pixelRpg.state.sanctum.conclusion === 'ready');
      await shot(page, outDir, 'sanctum-02-ready');
      check(!(await sheetOpen(page)), '結論碑升起後要等玩家調查才開始謝幕');
      check(!(await readSaveData(page)).inspected.includes('sanctum/finale'), '調查結論碑以前沒有謝幕旗標');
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
      const after = await readSaveData(page);
      check(after.inspected.includes('sanctum/finale'), `存檔應該有 sanctum/finale 旗標（最後一頁：${title}）`);
      check(after.ext?.achievements?.finale, '成就 finale 應該解開');
      check(!after.inspected.includes('plaza/festival-lit'), '關掉謝幕卡片仍在神域，廣場還沒點燈');
      await investigate(page, stone.x, stone.y - 32);
      check(await closeSheet(page) === 3, '再次調查結論碑可以重看結論、反思和謝幕');
      await clickWorld(page, back.x, back.y - 11);
      await waitScene(page, 'plaza');
      await waitForFestival(page, 'lighting');
      await shot(page, outDir, 'plaza-05-lighting');
      await waitForFestival(page, 'lit');
      await page.waitForFunction(() => globalThis.pixelRpg.state.fx.ambient > 0);
      check(/祭典開始/.test((await page.locator('#toast').textContent()) ?? ''), '點燈完成後才提示祭典開始');
      check((await readSaveData(page)).inspected.includes('plaza/festival-lit'), '點燈旗標寫入存檔');
      await shot(page, outDir, 'plaza-06-lit');
      await clickWorld(page, omikuji.x, 166);
      await page.waitForFunction(() => globalThis.pixelRpg.state.inspected.includes('plaza/stall-omikuji'));
      check((await readSaveData(page)).scene === 'plaza', '點正中的籤筒會抽籤，並留在廣場');
      noErrors(errors);
    } finally {
      await context.close();
    }
    await checkMissing(browser, url, outDir);
    await touchStone(browser, url);
    for (const skip of ['pointer', 'keyboard', 'reduced']) await skipLights(browser, url, skip);
  },
};
