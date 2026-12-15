// 冒煙路線：從防守走進準備中的廣場，上山看完三柱與謝幕，再走下台階點燈。
import {
  advanceDialogue, allCards, check, clickObject, closeSheet, enter, investigateObject, makeSave, nextSheetPage, noErrors, objectPoint,
  nextFrames, openGame, pointAtWorld, pressEnter, readSaveData, shot, sheetOpen, waitDialogue, waitPlayable, waitScene, waitState, worldPointOnCanvas,
} from '../harness.js';
import { content, dicts } from '../../helpers/content.js';
import { lookup } from '../../../public/js/engine/i18n.js';
import { LIGHTUP_MS, SKIP_ARM_MS, SKIP_FAST_MS } from '../../../public/js/game/features/festival-light.js';

const objects = content.scenes.sanctum.objects;
const pillars = objects.filter((obj) => obj.zt);
const stone = objects.find((obj) => obj.id === 'conclusion-stone');
const back = objects.find((obj) => obj.door?.to === 'plaza');
const plazaDoor = content.scenes.defend.objects.find((obj) => obj.door?.to === 'plaza');
const omikuji = content.scenes.plaza.objects.find((obj) => obj.id === 'stall-omikuji');
const hasStone = (page) => page.evaluate(() => globalThis.pixelRpg.state.objects.some((obj) => obj.id === 'conclusion-stone'));
const hasLetter = (page) => page.evaluate(() => globalThis.pixelRpg.state.objects.some((obj) => obj.id === 'letter'));

/** 謝幕後還沒讀信時，離開神域的提示（字典裡的字）。 @param {'zh-TW' | 'en'} lang */
const blockedText = (lang) => lookup(dicts[lang], 'letter.blocked');

/**
 * 謝幕後還沒讀信：試著離開神域，應該被對話框擋下、留在神域。
 * how＝door：調查下山的門；map：地圖面板選祭典廣場（面板要先關掉，對話框才看得到）。
 */
async function tryLeave(page, how, { lang = 'zh-TW', touch = false, shotName = '', outDir = '' } = {}) {
  if (how === 'door') {
    await clickObject(page, back.id, { touch });
  } else {
    if (touch) await page.tap('#map-btn'); else await page.locator('#map-btn').click();
    await waitState(page, (s) => s.sheet === 'map');
    const room = page.locator('[data-room="plaza"]');
    check(await room.isEnabled(), '地圖上的祭典廣場可以選');
    if (touch) await room.tap(); else await room.click();
  }
  await waitState(page, (s) => s.dialog);
  await page.waitForFunction((want) => document.querySelector('#dialogue-text')?.textContent === want, blockedText(lang));
  const state = await page.evaluate(() => globalThis.pixelRpg.state);
  check(state.scene === 'sanctum' && !state.busy, `沒讀信時用${how === 'door' ? '門' : '地圖'}離開神域要被擋下`);
  check(!state.sheet && !(await sheetOpen(page)), '被擋下時面板已經關掉，看得到對話框');
  check((await readSaveData(page)).scene === 'sanctum', '被擋下時存檔仍在神域');
  if (shotName) await shot(page, outDir, shotName);
  // 用一般的方式（空白鍵或點對話框）關掉提示，回到可以操作
  if (touch) {
    while (await page.locator('#dialogue').isVisible()) { await page.locator('#dialogue').tap(); await nextFrames(page); }
  } else {
    check(await advanceDialogue(page) > 0, '提示對話框可以用空白鍵關掉');
  }
  await waitState(page, (s) => !s.dialog && !s.sheet && s.scene === 'sanctum');
}

/** 謝幕後的信：提示一次、調查打開信紙、關掉記讀過。 */
async function readLetter(page, outDir, name, { touch = false, first = '' } = {}) {
  await page.waitForFunction(() => globalThis.pixelRpg.state.letter?.hinted);
  await investigateObject(page, 'letter', { touch });
  await waitState(page, (s) => s.sheet === 'letter');
  check(await page.locator('.letter-paper p').first().isVisible(), '信紙的第一段看得到');
  check(((await page.locator('.letter-paper p').first().textContent()) ?? '').startsWith(first), '信紙第一段的字對');
  check(await page.locator('.letter-paper time[datetime="2026-12-12"]').count() === 1, '署名的日期用 <time datetime>');
  if (name) await shot(page, outDir, name);
  check(await closeSheet(page) === 1, '信只有一頁、一個出口');
  check((await readSaveData(page)).inspected.includes('sanctum/letter'), '讀過信記在存檔');
}

const waitForTravel = (page, to, mode) => page.waitForFunction(([room, type]) => {
  const map = globalThis.pixelRpg.state.travelmap;
  return map?.to === room && map.mode === type;
}, [to, mode]);

const waitForFestival = (page, phase) => page.waitForFunction((wanted) => globalThis.pixelRpg.state.festival.phase === wanted, phase);
const festivalState = (page) => page.evaluate(() => globalThis.pixelRpg.state.festival);
const nextFrame = (page) => page.evaluate(() => new Promise((resolve) => { requestAnimationFrame(() => resolve(globalThis.pixelRpg.state.festival)); }));

/**
 * 每一幀記下廣場畫面的平均亮度（畫布縮成 64×36）、點燈的階段與是否快轉，用來確認點燈不會一幀換整張圖。
 * 要在下山之前裝上。
 */
const watchLight = (page) => page.evaluate(() => {
  const rec = /** @type {any[]} */ ([]);
  globalThis.lightFrames = rec;
  const small = document.createElement('canvas');
  small.width = 64;
  small.height = 36;
  const g = small.getContext('2d', { willReadFrequently: true });
  const loop = (now) => {
    const s = globalThis.pixelRpg?.state;
    if (s?.scene === 'plaza') {
      g.drawImage(document.querySelector('#game'), 0, 0, 64, 36);
      const d = g.getImageData(0, 0, 64, 36).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      rec.push({ t: now, luma: sum / (d.length / 4), phase: s.festival?.phase, fast: s.festival?.fast, dialog: Boolean(s.dialog) });
    }
    if (rec.length < 2000) requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
});

/** 點燈開始到完成後幾幀：相鄰兩幀的亮度差都小於 3（瞬間全亮時是 11～16）。 @param {string} what */
async function checkSmooth(page, what) {
  const frames = await page.evaluate(() => globalThis.lightFrames);
  const start = frames.findIndex((f) => f.phase === 'lighting');
  const lit = frames.findIndex((f) => f.phase === 'lit');
  check(start >= 0 && lit > start, `${what}：有經過點燈`);
  let worst = 0;
  let where = '';
  for (let i = start + 1; i <= Math.min(frames.length - 1, lit + 3); i++) {
    const step = Math.abs(frames[i].luma - frames[i - 1].luma);
    if (step > worst) {
      worst = step;
      where = `點燈後 ${Math.round(frames[i].t - frames[start].t)}ms，${frames[i].phase}${frames[i].fast ? '（快轉）' : ''}`;
    }
  }
  check(worst < 3, `${what}：相鄰兩幀的亮度差小於 3（最大 ${worst.toFixed(2)}，${where}）`);
  return frames;
}

/** 數對話框打開幾次（hidden 拿掉就算一次），用來確認歡迎的話只說一次。 */
const countDialogs = (page) => page.evaluate(() => {
  const box = document.querySelector('#dialogue');
  globalThis.dialogsShown = 0;
  new MutationObserver(() => { if (!box.hidden) globalThis.dialogsShown += 1; }).observe(box, { attributes: true, attributeFilter: ['hidden'] });
});

/**
 * 點燈完成：廣場用場景名說一次歡迎的話，點燈的提示條同時在畫面上、不跟對話框重疊。
 * 關掉後不會再跳出來，存檔記下 plaza/__enter。
 */
async function checkWelcome(page, { lang = 'zh-TW', touch = false, shotName = '', outDir = '' } = {}) {
  await page.waitForSelector('#dialogue:not([hidden])', { timeout: 3000 });
  check(await page.locator('#toast').isVisible(), '點燈完成的提示條跟歡迎的話同時在畫面上');
  check((await page.locator('#toast').textContent()) === lookup(dicts[lang], 'festival.start'), '提示條是祭典開始');
  check((await page.locator('#speaker').textContent()) === lookup(dicts[lang], 'scene.plaza.name'), '歡迎的話的名牌是祭典廣場');
  // 按一下把字打完（跟玩家一樣），提示條還在的時候看兩者的位置
  const welcome = lookup(dicts[lang], 'festival.welcome');
  if ((await page.locator('#dialogue-text').textContent()) !== welcome) {
    if (touch) await page.locator('#dialogue').tap(); else await page.keyboard.press('Space');
  }
  await page.waitForFunction((want) => document.querySelector('#dialogue-text')?.textContent === want, welcome, { timeout: 1000 });
  check(await page.locator('#toast').isVisible(), '字打完時提示條還在');
  const [dialog, toast] = [await page.locator('#dialogue').boundingBox(), await page.locator('#toast').boundingBox()];
  check(toast.y + toast.height <= dialog.y || dialog.y + dialog.height <= toast.y, '提示條與對話框不重疊');
  if (shotName) await shot(page, outDir, shotName);
  if (touch) {
    while (await page.locator('#dialogue').isVisible()) { await page.locator('#dialogue').tap(); await nextFrames(page); }
  } else {
    check(await advanceDialogue(page) > 0, '歡迎的話可以用空白鍵關掉');
  }
  await page.waitForTimeout(600);
  check(!(await page.locator('#dialogue').isVisible()), '歡迎的話關掉後不再跳出來');
  check(await page.evaluate(() => globalThis.dialogsShown) === 1, '點燈完成後對話框只出現一次');
  check((await readSaveData(page)).inspected.includes('plaza/__enter'), '歡迎的話記成看過');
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
    // 籤筒準備中不在畫面上：點它原本的位置（hitRect 中心）只會走路
    await clickObject(page, omikuji);
    await page.waitForFunction(() => globalThis.pixelRpg.state.pos[1] < 190);
    check(!(await readSaveData(page)).inspected.includes('plaza/stall-omikuji'), '點準備中的籤筒只走路，無法抽籤');
    await clickObject(page, 'door-sanctum');
    await waitScene(page, 'sanctum');
    await page.waitForFunction(() => !globalThis.pixelRpg.state.busy);
    await waitDialogue(page);
    await shot(page, outDir, 'sanctum-01-missing');
    const pillar = pillars[1];
    await investigateObject(page, pillar.id);
    check(!await sheetOpen(page), '證據還缺一張時只能看提示');
    await advanceDialogue(page);
    check(!await hasStone(page), '缺卡的玩家看不到結論碑');
    check(!(await readSaveData(page)).inspected.includes(`sanctum/${pillar.id}`), '缺卡時不記柱火進度');
    // 刻意點下山出口上方的台階（不點門本身，點門會直接下山）：走到門前再按底下的「進入」
    await pointAtWorld(page, back.x, back.y - 40);
    await pressEnter(page);
    await waitScene(page, 'plaza');
    await waitForFestival(page, 'preparing');
    check((await readSaveData(page)).pos[1] >= 175, '下山後站在神社台階前');
    noErrors(errors);
  } finally {
    await context.close();
  }
}

/**
 * 點燈中的輸入：開頭 0.5 秒只被吃掉；之後第一下快轉 0.4 秒；快轉中再一下立刻結束（twice）。
 * 減少動態（reduced）一樣經過點燈，0.9 秒淡入完才說歡迎的話。
 * @param {'pointer' | 'keyboard' | 'twice' | 'reduced'} skip
 */
async function skipLights(browser, url, skip) {
  const save = makeSave({ scene: 'sanctum', pos: [320, 310], cards: 'all',
    inspected: ['visited/plaza', 'sanctum/__enter', 'sanctum/finale'],
  });
  const { page, context, errors } = await openGame(browser, url, { save });
  try {
    if (skip === 'reduced') await page.emulateMedia({ reducedMotion: 'reduce' });
    await enter(page);
    await waitPlayable(page);
    // 謝幕過、沒讀過信的存檔：進神域後一樣要先讀信才能下山
    await tryLeave(page, 'door');
    await readLetter(page, '', '', { first: '首先，謝謝你玩這個遊戲！' });
    await countDialogs(page);
    await watchLight(page);
    await clickObject(page, back.id);
    await waitScene(page, 'plaza');
    // 點燈中點籤筒：只能跳過點燈，不能同時抽籤
    const press = () => (skip === 'pointer' ? clickObject(page, omikuji) : page.keyboard.press('Space'));
    if (skip !== 'reduced') {
      await waitForFestival(page, 'lighting');
      await press();
      // 等保護時間過去，同時留意第一下是否提早觸發快轉。
      await page.waitForFunction((armed) => {
        const { phase, fast, progress } = globalThis.pixelRpg.state.festival;
        return phase !== 'lighting' || fast || progress > armed;
      }, (SKIP_ARM_MS + 100) / LIGHTUP_MS);
      const early = await festivalState(page);
      check(early.phase === 'lighting' && !early.fast, `${skip}：開頭 0.5 秒內的那一下只被吃掉，不跳過`);
      check(!(await readSaveData(page)).inspected.includes('plaza/stall-omikuji'), `${skip}：被吃掉的那一下沒有抽籤`);
      const pressedAt = await page.evaluate(() => performance.now());
      await press();
      const fast = await festivalState(page);
      check(fast.fast || fast.phase === 'lit', `${skip}：保護時間過後按一下開始快轉`);
      if (skip === 'twice') {
        check(fast.phase === 'lighting', 'twice：第一下只是快轉');
        await page.keyboard.press('Space');
        check((await nextFrame(page)).phase === 'lit', 'twice：快轉中再按一下，下一幀就點亮');
      } else {
        await waitForFestival(page, 'lit');
        const frames = await checkSmooth(page, `${skip} 快轉`);
        const litAt = frames.find((f) => f.phase === 'lit').t;
        check(litAt - pressedAt <= SKIP_FAST_MS + 200, `${skip}：快轉 ${Math.round(litAt - pressedAt)}ms 內點亮（上限 ${SKIP_FAST_MS + 200}）`);
      }
    } else {
      await waitForFestival(page, 'lit');
      const frames = await checkSmooth(page, '減少動態');
      const arrived = frames[0].t;
      const lit = frames.find((f) => f.phase === 'lit').t;
      check(lit - arrived >= 800 && lit - arrived <= 1200, `減少動態：到場後 ${Math.round(lit - arrived)}ms 點亮（0.8～1.2 秒）`);
      const said = frames.find((f) => f.dialog)?.t;
      check(said === undefined || said >= lit, '減少動態：歡迎的話在點亮之後才出現');
    }
    await waitForFestival(page, 'lit');
    await checkWelcome(page); // 跳過點燈的那一下不會連帶關掉歡迎的話
    const after = await readSaveData(page);
    check(after.inspected.includes('plaza/festival-lit'), '跳過或減少動態後，旗標要照常存檔');
    check(!after.inspected.includes('plaza/stall-omikuji'), '跳過點燈的輸入不能同時抽籤');
    noErrors(errors);
  } finally {
    await context.close();
  }
}

async function touchStone(browser, url, outDir) {
  const inspected = ['sanctum/__enter', ...pillars.map((obj) => `sanctum/${obj.id}`)];
  // 從碑右邊點，確保同一手勢開面板的回歸檢查涵蓋左半畫布延後到放手的輕點。
  const save = makeSave({ scene: 'sanctum', pos: [370, 211], cards: 'all', inspected, lang: 'en' });
  const { page, context, errors } = await openGame(browser, url, { save, mobile: true, lang: 'en' });
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await enter(page);
    await page.waitForFunction(() => globalThis.pixelRpg.state.running && !globalThis.pixelRpg.state.intro);
    check(await page.locator('#scene-name').evaluate((tag) => tag.scrollWidth <= tag.clientWidth && tag.scrollHeight <= tag.clientHeight), '直式手機能顯示完整英文場景名');
    const box = await page.locator('#game').boundingBox();
    const [x, y] = await objectPoint(page, stone.id);
    const at = await worldPointOnCanvas(page, x, y);
    check(at.x - box.x < box.width / 2, '結論碑應該在手機畫布左半邊');
    await page.touchscreen.tap(at.x, at.y);
    await page.waitForFunction(() => globalThis.pixelRpg.state.sheet === 'conclusion', null, { timeout: 3000 });
    check(await closeSheet(page) === 3, '觸控調查結論碑後應該完整顯示結論、反思和謝幕三頁');
    check(await hasLetter(page), '手機上謝幕後信也出現');
    await readLetter(page, outDir, 'sanctum-04-letter-mobile-en', { touch: true, first: 'First of all, thank you for playing this game!' });
    noErrors(errors);
  } finally {
    await context.close();
  }
}

/** 手機直式 360、英文：謝幕過的存檔用觸控離開神域被擋，讀信後馬上能用地圖離開（不用換場景）。 */
async function blockedMobile(browser, url, outDir) {
  const save = makeSave({ scene: 'sanctum', pos: [320, 300], cards: 'all', lang: 'en',
    inspected: ['visited/plaza', 'sanctum/__enter', 'sanctum/finale', 'sanctum/letter-hint'],
    ext: { achievements: { finale: 1765400000000 }, mobilehints: { touchHint: true } },
  });
  const { page, context, errors } = await openGame(browser, url, { save, mobile: true, lang: 'en' });
  try {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await enter(page);
    await waitPlayable(page);
    await tryLeave(page, 'map', { lang: 'en', touch: true, shotName: 'sanctum-05-blocked-mobile360-en', outDir });
    await tryLeave(page, 'door', { lang: 'en', touch: true });
    await investigateObject(page, 'letter', { touch: true });
    await waitState(page, (s) => s.sheet === 'letter');
    check(await closeSheet(page) === 1, '信只有一頁、一個出口');
    await page.tap('#map-btn');
    await waitState(page, (s) => s.sheet === 'map');
    await page.locator('[data-room="plaza"]').tap();
    await waitScene(page, 'plaza');
    check((await readSaveData(page)).inspected.includes('sanctum/letter'), '讀完信就能用地圖離開神域');
    noErrors(errors);
  } finally {
    await context.close();
  }
}

/** 手機直式 360、英文：讀過信的存檔走台階下山，點燈跑完後的歡迎的話（觸控關掉）。 */
async function welcomeMobile(browser, url, outDir) {
  const save = makeSave({ scene: 'sanctum', pos: [back.x, back.y - 20], cards: 'all', lang: 'en',
    inspected: ['visited/plaza', 'sanctum/__enter', 'sanctum/finale', 'sanctum/letter-hint', 'sanctum/letter'],
    ext: { achievements: { finale: 1765400000000 }, mobilehints: { touchHint: true } },
  });
  const { page, context, errors } = await openGame(browser, url, { save, mobile: true, lang: 'en' });
  try {
    await page.setViewportSize({ width: 360, height: 780 });
    await enter(page);
    await waitPlayable(page);
    await countDialogs(page);
    await clickObject(page, back.id, { touch: true });
    await waitScene(page, 'plaza');
    await waitForFestival(page, 'lit');
    await checkWelcome(page, { lang: 'en', touch: true, shotName: 'plaza-07-lit-mobile360-en', outDir });
    noErrors(errors);
  } finally {
    await context.close();
  }
}

const finale = {
  name: 'plaza-finale',
  slow: true,
  async run({ browser, url, outDir }) {
    const save = makeSave({ scene: 'defend', pos: [plazaDoor.x, plazaDoor.y + 20], cards: 'all', inspected: ['lobby/guide', 'defend/__enter'] });
    const { page, context, errors } = await openGame(browser, url, { save });
    try {
      await enter(page);
      await waitPlayable(page);
      await clickObject(page, plazaDoor.id);
      await waitForTravel(page, 'plaza', 'full');
      await waitScene(page, 'plaza');
      await page.waitForFunction(() => !globalThis.pixelRpg.state.busy);
      await waitDialogue(page);
      await checkPrepPanels(page);
      await shot(page, outDir, 'plaza-01-before');
      await walkUp(page);
      check(!(await hasStone(page)), '柱子還沒看完時，結論碑不會出現在可調查物件裡');
      check(!(await hasLetter(page)), '謝幕前神域沒有信');

      for (const [i, { id }] of pillars.entries()) {
        await investigateObject(page, id);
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
      await investigateObject(page, stone.id);
      await waitState(page, (s) => s.sheet === 'conclusion');
      await shot(page, outDir, 'plaza-03-conclusion');
      let title = '';
      for (let i = 0; i < 6 && await sheetOpen(page); i++) {
        title = (await page.locator('#sheet-title').textContent()) ?? '';
        if (i === 2) {
          await shot(page, outDir, 'plaza-04-credits');
          check(!(await page.locator('#ach-toast').isVisible()), '謝幕卡片開著時成就提示不該出現');
        }
        await nextSheetPage(page);
      }
      check(!(await sheetOpen(page)), '謝幕走完面板應該關掉');
      const after = await readSaveData(page);
      check(after.inspected.includes('sanctum/finale'), `存檔應該有 sanctum/finale 旗標（最後一頁：${title}）`);
      check(after.ext?.achievements?.finale, '成就 finale 應該解開');
      check(!after.inspected.includes('plaza/festival-lit'), '關掉謝幕卡片仍在神域，廣場還沒點燈');
      check(await hasLetter(page), '關掉謝幕後信立刻出現在神域');
      await page.waitForFunction(() => /一封信/.test(document.querySelector('#toast')?.textContent ?? ''));
      check(!(await page.locator('#ach-toast').isVisible()), '信的提示條在畫面上時，成就提示先等');
      await tryLeave(page, 'door', { shotName: 'sanctum-03-blocked-desktop-zh', outDir });
      await tryLeave(page, 'map');
      await readLetter(page, outDir, 'sanctum-03-letter', { first: '首先，謝謝你玩這個遊戲！' });
      await investigateObject(page, stone.id);
      check(await closeSheet(page) === 3, '再次調查結論碑可以重看結論、反思和謝幕');
      await countDialogs(page);
      await watchLight(page);
      await clickObject(page, back.id);
      await waitScene(page, 'plaza');
      await waitForFestival(page, 'lighting');
      check(!(await page.locator('#dialogue').isVisible()), '點燈中還沒有歡迎的話');
      await page.waitForFunction(() => globalThis.pixelRpg.state.festival.progress >= 0.6);
      await shot(page, outDir, 'plaza-05-lighting');
      await waitForFestival(page, 'lit');
      await checkSmooth(page, '正常跑完');
      await page.waitForFunction(() => globalThis.pixelRpg.state.fx.ambient > 0);
      check(/祭典開始/.test((await page.locator('#toast').textContent()) ?? ''), '點燈完成後才提示祭典開始');
      check((await readSaveData(page)).inspected.includes('plaza/festival-lit'), '點燈旗標寫入存檔');
      await checkWelcome(page, { shotName: 'plaza-06-lit', outDir });
      await clickObject(page, omikuji.id);
      await page.waitForFunction(() => globalThis.pixelRpg.state.inspected.includes('plaza/stall-omikuji'));
      check((await readSaveData(page)).scene === 'plaza', '點正中的籤筒會抽籤，並留在廣場');
      noErrors(errors);
    } finally {
      await context.close();
    }
  },
};

export default [
  finale,
  ...[
    ['missing-card', checkMissing],
    ['touch-stone', touchStone],
    ['letter-blocked-mobile', blockedMobile],
    ['welcome-mobile', welcomeMobile],
  ].map(([name, run]) => ({ name: `plaza-finale-${name}`, run: ({ browser, url, outDir }) => run(browser, url, outDir) })),
  ...['pointer', 'keyboard', 'twice', 'reduced'].map((skip) => ({
    name: `plaza-finale-skip-${skip}`,
    run: ({ browser, url }) => skipLights(browser, url, skip),
  })),
];
