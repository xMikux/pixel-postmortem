// 小龍吃謊言的中斷：吃掉最後一個、對話還開著就重新整理 → 「繼續」後補發成就（吃飽了、謊言美食家），只發一次。
// 另看成就面板（電腦、中文）補發後的樣子；幕後花絮要 16 件都看過才發，看過但沒發的存檔進房間補發。
import {
  advanceDialogue, check, closeSheet, enter, gameState, investigateObject, makeSave, noErrors, openGame, pointAtWorld,
  readSaveData, shot, skipIntro, waitDialogue, waitState,
} from '../harness.js';
import { lookup } from '../../../public/js/engine/i18n.js';
import { content, dicts } from '../../helpers/content.js';
import { snackObject } from '../../../public/js/game/lies.js';

const DRAGON = 'Efina';
const DEVROOM_LIES = content.devroom.lies.items.map((/** @type {any} */ l) => l.id);
const SNACKS = content.lies.items;
/** 留到最後吃的那一個：快取房的謊言（場景單純，沒有點燈之類的進場對話）。 */
const LAST_SNACK = SNACKS.find((/** @type {any} */ i) => i.id === 'cache-quiet');

/** 重新整理後回到遊戲：標題按「繼續」、跳過短版開場、把進場對話按完。 @param {import('playwright-core').Page} page */
async function reloadAndContinue(page) {
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => document.querySelector('#btn-start')?.textContent?.trim(), null, { timeout: 20_000 });
  await enter(page);
  await skipIntro(page);
  await waitDialogue(page, 2500);
  await waitState(page, (s) => s.running && !s.intro && !s.busy && !s.dialog);
}

/** 補發的提示（右上的成就提示）跳出來、寫著這個成就，截一張，再等它收起來。 @param {import('playwright-core').Page} page @param {string} id */
async function waitAchToast(page, id, outDir, name) {
  const title = lookup(dicts['zh-TW'], content.achievements.find((/** @type {any} */ a) => a.id === id).title);
  await page.waitForFunction((want) => {
    const node = document.getElementById('ach-toast');
    return Boolean(node && !node.hidden && node.textContent?.includes(want));
  }, title, { timeout: 15_000 });
  await shot(page, outDir, name);
  await page.waitForFunction(() => document.getElementById('ach-toast')?.hidden !== false, null, { timeout: 15_000 });
}

/** 遊戲中選單 → 成就面板，捲到這個成就那一格。 @param {import('playwright-core').Page} page @param {string} id */
async function openAchievementAt(page, id) {
  await page.click('#menu-btn');
  await page.click('[data-item="achievements"]');
  await waitState(page, (s) => s.sheet === 'achievements');
  const cell = page.locator(`[data-ach="${id}"]`);
  await cell.scrollIntoViewIfNeeded();
  return cell;
}

/** 開發者小房間：第四隻謊言吃掉、對話開著就重新整理。 */
async function devroomFed(browser, url, outDir) {
  const save = makeSave({
    scene: 'devroom', pos: [320, 290], cards: 'all', name: DRAGON,
    inspected: ['lobby/guide', 'visited/plaza', 'visited/devroom', 'sanctum/finale', 'plaza/festival-lit', 'devroom/door-found', 'devroom/entered', 'dragon/arrived'],
    ext: { achievements: { finale: 1765400000000 }, devroom: { eaten: DEVROOM_LIES.slice(0, -1) } },
  });
  const { page, context, errors } = await openGame(browser, url, { save, query: 'seed=7' });
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await enter(page);
    await skipIntro(page);
    await waitDialogue(page, 2500);
    const lastId = `lie-${DEVROOM_LIES.at(-1)}`;
    await waitState(page, (s, id) => s.scene === 'devroom' && !s.busy && !s.dialog && s.objects.some((o) => o.id === id), lastId);
    // 謊言會飄：點牠現在的位置，沒吃到就再點
    for (let i = 0; i < 12; i++) {
      const state = await gameState(page);
      if (state.devroom?.eaten?.length === DEVROOM_LIES.length) break;
      if (state.dialog) {
        await advanceDialogue(page);
        continue;
      }
      const lie = state.objects.find((/** @type {any} */ o) => o.id === lastId);
      if (!lie) break;
      await pointAtWorld(page, lie.x, lie.y - 10);
      await waitState(page, (s, n) => s.devroom?.eaten?.length === n, DEVROOM_LIES.length, { timeout: 4000 }).catch(() => {});
    }
    await waitState(page, (s) => s.dialog);
    const before = await readSaveData(page);
    check(before.ext.devroom.eaten.length === DEVROOM_LIES.length, `吃完第四隻：存檔的 eaten 是 ${DEVROOM_LIES.length} 個（${before.ext.devroom.eaten}）`);
    check(!before.ext.achievements?.['devroom-fed'], '對話還開著：「吃飽了」還沒發');

    await reloadAndContinue(page);
    const after = await readSaveData(page);
    const at = after.ext.achievements?.['devroom-fed'];
    check(Number.isFinite(at), '重新整理、繼續之後補發「吃飽了」');
    check(!(await gameState(page)).objects.some((/** @type {any} */ o) => o.lie), '吃掉的謊言不再出現');
    await waitAchToast(page, 'devroom-fed', outDir, 'dragon-reload-01-devroom-fed-toast');
    const cell = await openAchievementAt(page, 'devroom-fed');
    check(!(await cell.getAttribute('class'))?.includes('is-locked'), '成就面板裡「吃飽了」是解開的');
    await shot(page, outDir, 'dragon-reload-02-devroom-fed-panel');
    await closeSheet(page);

    // 再整理一次：不重發（時間不變）
    await reloadAndContinue(page);
    check((await readSaveData(page)).ext.achievements['devroom-fed'] === at, '再重新整理一次，「吃飽了」的時間不變（沒有重發）');
    noErrors(errors);
  } finally {
    await context.close();
  }
}

/** 一路上的謊言與真相：最後一個在快取房，吃掉、對話開著就重新整理。 */
async function dragonSnacks(browser, url, outDir) {
  const save = makeSave({
    scene: LAST_SNACK.scene, pos: [LAST_SNACK.x - 40, LAST_SNACK.y], cards: 'all', name: DRAGON,
    inspected: ['lobby/guide', 'dragon/arrived', `visited/${LAST_SNACK.scene}`],
    ext: { dragon: { eaten: SNACKS.filter((/** @type {any} */ i) => i.id !== LAST_SNACK.id).map((/** @type {any} */ i) => i.id) } },
  });
  const { page, context, errors } = await openGame(browser, url, { save });
  try {
    await enter(page);
    await skipIntro(page);
    await waitDialogue(page, 2500);
    await waitState(page, (s) => s.running && !s.intro && !s.busy && !s.dialog);
    await investigateObject(page, snackObject(LAST_SNACK));
    await waitState(page, (s, n) => s.lies?.eaten?.length === n && s.dialog, SNACKS.length);
    const before = await readSaveData(page);
    check(before.ext.dragon.eaten.length === SNACKS.length, '吃完最後一個：存檔的 eaten 是全部');
    check(!before.ext.achievements?.['dragon-snacks'], '對話還開著：「謊言美食家」還沒發');

    await reloadAndContinue(page);
    const after = await readSaveData(page);
    const at = after.ext.achievements?.['dragon-snacks'];
    check(Number.isFinite(at), '重新整理、繼續之後補發「謊言美食家」');
    await waitAchToast(page, 'dragon-snacks', outDir, 'dragon-reload-03-dragon-snacks-toast');
    const cell = await openAchievementAt(page, 'dragon-snacks');
    check(!(await cell.getAttribute('class'))?.includes('is-locked'), '成就面板裡「謊言美食家」是解開的');
    await shot(page, outDir, 'dragon-reload-04-dragon-snacks-panel');
    await closeSheet(page);
    await reloadAndContinue(page);
    check((await readSaveData(page)).ext.achievements['dragon-snacks'] === at, '再重新整理一次，「謊言美食家」的時間不變（沒有重發）');
    noErrors(errors);
  } finally {
    await context.close();
  }
}

/**
 * 幕後花絮：看過 14 件（沒看資料推車、無人機）不發、進度 14 / 16；16 件都看過但沒發的存檔，「繼續」進房間就補發。
 * @param {import('playwright-core').Browser} browser @param {string} url @param {string} outDir
 */
async function devroomAll(browser, url, outDir) {
  const flags16 = content.devroom.achievements.find((/** @type {any} */ a) => a.id === 'devroom-all').rule.flags;
  const flags14 = flags16.filter((/** @type {string} */ f) => f !== 'devroom/datacart' && f !== 'devroom/drone');
  const base = ['lobby/guide', 'visited/plaza', 'visited/devroom', 'sanctum/finale', 'plaza/festival-lit', 'devroom/door-found', 'devroom/entered'];
  for (const [flags, want] of /** @type {const} */ ([[flags14, false], [flags16, true]])) {
    const save = makeSave({ scene: 'devroom', pos: [320, 290], cards: 'all', inspected: [...base, ...flags], ext: { achievements: { finale: 1765400000000 } } });
    const { page, context, errors } = await openGame(browser, url, { save, query: 'seed=7' });
    try {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await enter(page);
      await skipIntro(page);
      await waitDialogue(page, 2500);
      await waitState(page, (s) => s.scene === 'devroom' && !s.busy && !s.dialog);
      const got = Number.isFinite((await readSaveData(page)).ext.achievements?.['devroom-all']);
      check(got === want, `看過 ${flags.length} 件：幕後花絮${want ? '補發' : '不發'}`);
      if (want) await waitAchToast(page, 'devroom-all', outDir, 'dragon-reload-05-devroom-all-toast');
      const cell = await openAchievementAt(page, 'devroom-all');
      if (!want) check(await cell.getAttribute('data-progress') === '14/16', `看過 14 件：進度 14 / 16（${await cell.getAttribute('data-progress')}）`);
      else check(!(await cell.getAttribute('class'))?.includes('is-locked'), '成就面板裡「幕後花絮」是解開的');
      await shot(page, outDir, `dragon-reload-06-devroom-all-${flags.length}`);
      await closeSheet(page);
      noErrors(errors);
    } finally {
      await context.close();
    }
  }
}

export default {
  name: 'dragon-reload',
  async run({ browser, url, outDir }) {
    await devroomFed(browser, url, outDir);
    await dragonSnacks(browser, url, outDir);
    await devroomAll(browser, url, outDir);
  },
};
