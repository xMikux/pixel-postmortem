// @ts-check
// 冒煙路線：存檔內容逐字不變，而且讀寫 localStorage 的次數不超過上限。
// 用假時鐘（Playwright 的 clock）與固定種子的亂數照劇本玩兩段，所以每次跑出來的存檔字串與讀寫次數都一樣：
// - 新遊戲（主線計時在跑）：開始、走路 60 秒、站著 60 秒、調查、再調查一次、切到背景、回標題、改暱稱（打完離開欄位）、繼續。
// - 玩到一半的存檔（不計時）：繼續、扭蛋、用鍵盤調音量、站著、回標題、在標題的設定用滑鼠拖音量。
// 檢查兩件事：
// 1. 主存檔與成就備份跟 test/fixtures/save-budget.json 逐字比對。重複調查沿用前一次存檔；其他檢查點照原樣比對。
//    檢查點都緊接在玩家的動作之後（同一個同步流程裡讀），不會讀到定時寫入寫到一半的狀態。
// 2. 每一段的 getItem／setItem 次數不超過 BUDGET（改之前的次數記在 fixture 的 counts，只當對照）。
// 重錄：`SAVE_BUDGET_RECORD=1 npm run e2e -- save-budget`（只有存檔格式或劇本真的要改時才重錄）。
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { allCards, check, KEEP_KEY, makeSave, noErrors, ROOT, SAVE_KEY } from '../harness.js';
import { enterGame, openScene, settle } from '../../../scripts/perf-lib/page.mjs';
import { DAY, LOBBY_WALK } from '../../../scripts/perf-lib/scenes.mjs';

const FIXTURE = path.join(ROOT, 'test/fixtures/save-budget.json');

/**
 * 每一段最多幾次（主存檔與成就備份分開算）。數字是改完之後實際量到的次數；假時鐘下每次都一樣，所以多一次就是退步。
 * 走路與站著各 60 秒：位置每 5 秒存一次、計時每 30 秒存一次，其他輪詢不碰 storage。
 * @type {Record<string, { saveGet: number, saveSet: number, keepGet: number, keepSet: number }>}
 */
const BUDGET = {
  'new:boot': { saveGet: 1, saveSet: 0, keepGet: 1, keepSet: 1 }, // 開機：讀主存檔一次；成就備份讀一次（標題的捷徑鈕），寫的那一次是測試自己放進去的
  'new:start': { saveGet: 3, saveSet: 2, keepGet: 0, keepSet: 0 }, // 新遊戲：清空存檔一筆（開場動畫之前），進場時各模組的資料與位置合成一筆
  'new:settle': { saveGet: 0, saveSet: 0, keepGet: 0, keepSet: 0 },
  'new:walk-60s': { saveGet: 13, saveSet: 13, keepGet: 0, keepSet: 0 }, // 走路：位置每 5 秒一筆（10 筆；每次存檔之後重新數 5 秒），加上路上觸發的 3 筆（寶箱、練習掃描區）
  'new:stand-60s': { saveGet: 2, saveSet: 2, keepGet: 0, keepSet: 0 }, // 站著：主線計時每 30 秒一筆
  'new:walk-to-terminal': { saveGet: 2, saveSet: 2, keepGet: 0, keepSet: 0 },
  'new:inspect': { saveGet: 1, saveSet: 1, keepGet: 0, keepSet: 0 },
  'new:after-inspect': { saveGet: 0, saveSet: 0, keepGet: 0, keepSet: 0 },
  'new:inspect-again': { saveGet: 0, saveSet: 0, keepGet: 0, keepSet: 0 },
  'new:hide': { saveGet: 1, saveSet: 1, keepGet: 0, keepSet: 0 }, // visibilitychange 與 pagehide 合用一次存檔
  'new:before-quit': { saveGet: 0, saveSet: 0, keepGet: 0, keepSet: 0 },
  'new:quit': { saveGet: 1, saveSet: 1, keepGet: 0, keepSet: 0 },
  'new:nickname': { saveGet: 1, saveSet: 1, keepGet: 0, keepSet: 0 }, // 暱稱打了兩個字：離開欄位時存一次
  'new:continue': { saveGet: 1, saveSet: 0, keepGet: 0, keepSet: 0 }, // 內容沒變：不寫
  'new:hide-again': { saveGet: 1, saveSet: 1, keepGet: 0, keepSet: 0 },
  'mid:boot': { saveGet: 1, saveSet: 1, keepGet: 1, keepSet: 0 }, // 寫的那一次是測試自己放進去的存檔
  'mid:start': { saveGet: 1, saveSet: 1, keepGet: 0, keepSet: 0 },
  'mid:walk-to-gacha': { saveGet: 1, saveSet: 1, keepGet: 0, keepSet: 0 },
  'mid:gacha-1': { saveGet: 1, saveSet: 1, keepGet: 0, keepSet: 0 },
  'mid:gacha-2': { saveGet: 1, saveSet: 1, keepGet: 0, keepSet: 0 }, // 抽到獎品：獎品與進度同一筆
  'mid:open-settings': { saveGet: 0, saveSet: 0, keepGet: 0, keepSet: 0 },
  'mid:volume': { saveGet: 2, saveSet: 2, keepGet: 0, keepSet: 0 }, // 鍵盤調音量：每按一下存一次（兩格）
  'mid:stand-10s': { saveGet: 0, saveSet: 0, keepGet: 0, keepSet: 0 },
  'mid:quit': { saveGet: 1, saveSet: 0, keepGet: 0, keepSet: 0 }, // 不計時、站著沒動：內容沒變，不寫
  'mid:title-open-settings': { saveGet: 0, saveSet: 0, keepGet: 0, keepSet: 0 },
  'mid:title-volume-dragging': { saveGet: 0, saveSet: 0, keepGet: 0, keepSet: 0 }, // 滑鼠拖過好幾格：還沒放開，不存
  'mid:title-volume-release': { saveGet: 1, saveSet: 1, keepGet: 0, keepSet: 0 }, // 放開：存一次
};

/** 頁面一開始就跑：數 localStorage 的讀寫（分鍵），`__budget.read()` 不算在內。 */
function countScript() {
  /** @type {Record<string, { get: number, set: number }>} */
  let keys = {};
  const proto = Storage.prototype;
  const get = proto.getItem;
  const set = proto.setItem;
  /** @param {'get' | 'set'} kind @param {(this: Storage, ...args: any[]) => any} fn */
  const wrap = (kind, fn) => function counted(/** @type {any[]} */ ...args) {
    // @ts-expect-error this 是 Storage
    if (this === globalThis.localStorage) (keys[String(args[0])] ??= { get: 0, set: 0 })[kind]++;
    // @ts-expect-error this 是 Storage
    return fn.apply(this, args);
  };
  proto.getItem = wrap('get', get);
  proto.setItem = wrap('set', set);
  /** @type {any} */ (globalThis).__budget = {
    take() { const out = keys; keys = {}; return out; },
    /** @param {string[]} names */
    read: (names) => names.map((name) => get.call(globalThis.localStorage, name)),
  };
}

/** @typedef {{ name: string, save: string | null, keep: string | null }} Checkpoint */
/** @typedef {{ saveGet: number, saveSet: number, keepGet: number, keepSet: number }} Counts */

/**
 * @param {import('playwright-core').Browser} browser @param {string} url @param {string} tag
 * @param {{ save: object | null, keep: object | null }} seed
 */
async function session(browser, url, tag, seed) {
  const { page, context, errors, driver: d } = await openScene(browser, url, {
    save: seed.save, keep: seed.keep, clock: DAY, init: async (ctx) => { await ctx.addInitScript(countScript); },
  });
  /** @type {Checkpoint[]} */
  const checkpoints = [];
  /** @type {Record<string, Counts>} */
  const counts = {};
  /** 讀現在的兩個鍵（不推進時鐘、不算進次數）。 @param {string} name */
  const mark = async (name) => {
    const [save, keep] = await page.evaluate((names) => /** @type {any} */ (globalThis).__budget.read(names), [SAVE_KEY, KEEP_KEY]);
    checkpoints.push({ name: `${tag}:${name}`, save, keep });
  };
  /** 這一段到現在的讀寫次數，然後歸零。 @param {string} name */
  const tally = async (name) => {
    const keys = await page.evaluate(() => /** @type {any} */ (globalThis).__budget.take());
    counts[`${tag}:${name}`] = {
      saveGet: keys[SAVE_KEY]?.get ?? 0, saveSet: keys[SAVE_KEY]?.set ?? 0, keepGet: keys[KEEP_KEY]?.get ?? 0, keepSet: keys[KEEP_KEY]?.set ?? 0,
    };
  };
  /** 走到地面上的一點，站定之後焦點要是 focus。 @param {number} x @param {number} y @param {string} focus */
  const walkTo = async (x, y, focus) => {
    await d.clickWorld(x, y);
    await d.wait(6000);
    const at = await d.state();
    check(Math.hypot(at.pos[0] - x, at.pos[1] - y) < 3 && !at.dialog && !at.sheet, `${tag}：走到 (${x}, ${y})（停在 ${at.pos}，對話框 ${at.dialog}）`);
    check(at.focus === focus, `${tag}：站在 (${x}, ${y}) 時焦點是 ${focus}（${at.focus}）`);
  };
  /** 把開著的對話框按掉。 */
  const closeDialog = async () => {
    for (let i = 0; i < 40 && (await d.state())?.dialog; i++) {
      await d.press('Space');
      await d.wait(80);
    }
    await d.wait(200);
  };
  const quit = async () => {
    await d.click('#menu-btn');
    await d.until((s) => s.sheet);
    await d.click('.menu-item[data-item="toTitle"]');
  };
  return { page, context, errors, d, checkpoints, counts, mark, tally, walkTo, closeDialog, quit };
}

/** 新遊戲：主線計時在跑。本機備份裡已經有一個成就（開始時併回存檔）。 @param {import('playwright-core').Browser} browser @param {string} url */
async function newGame(browser, url) {
  const s = await session(browser, url, 'new', { save: null, keep: { achievements: { 'stone-100': 1765400000000 }, stone: 120 } });
  const { page, d } = s;
  try {
    await s.tally('boot');
    await enterGame(d);
    await s.mark('start');
    await s.tally('start');
    await settle(d);
    await s.tally('settle');

    // 走路 60 秒：兩點之間來回，每 4 秒點一次
    for (let i = 0; i < 15; i++) {
      const [x, y] = LOBBY_WALK[i % 2];
      await d.clickWorld(x, y);
      await d.wait(4000);
    }
    await s.tally('walk-60s');
    await d.wait(60_000);
    await s.tally('stand-60s');

    // 調查公用終端機（按空白鍵：同一個同步流程裡存檔，馬上讀）
    await s.walkTo(118, 318, 'terminal');
    await s.tally('walk-to-terminal');
    await d.press('Space');
    await s.mark('inspect');
    await s.tally('inspect');
    await s.closeDialog();
    await d.wait(2000);
    await s.tally('after-inspect');
    await d.press('Space');
    await s.mark('inspect-again');
    await s.tally('inspect-again');
    await s.closeDialog();

    // 切到背景：visibilitychange 與 pagehide 連著來（關分頁時瀏覽器的順序）；
    // 再切回前景，跟瀏覽器一樣也發一次 visibilitychange（遊戲迴圈在背景時會停，要靠這個事件再排下一幀）
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      globalThis.dispatchEvent(new Event('pagehide'));
      document.dispatchEvent(new Event('visibilitychange'));
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await s.mark('hidden');
    await s.tally('hide');

    await d.wait(3000);
    await s.tally('before-quit');
    await s.quit();
    await s.mark('quit');
    await s.tally('quit');

    // 標題畫面改暱稱（打字時不存，離開欄位時存一次），再繼續
    await page.locator('#nickname').pressSequentially('Ab');
    await page.locator('#nickname').blur();
    await s.mark('nickname');
    await s.tally('nickname');
    await enterGame(d);
    await s.mark('continue');
    await s.tally('continue');
    // 再切到背景也要存一次，這次先發 visibilitychange。
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
      globalThis.dispatchEvent(new Event('pagehide'));
    });
    await s.tally('hide-again');
    check(s.counts['new:hide-again'].saveGet === 1, '再次切到背景，檢查主存檔一次');
    noErrors(s.errors);
    return s;
  } finally {
    await s.context.close();
  }
}

/** 玩到一半的存檔（手上有證據卡，主線不計時）：扭蛋、音量、回標題。 @param {import('playwright-core').Browser} browser @param {string} url */
async function midGame(browser, url) {
  const save = makeSave({
    scene: 'lobby', pos: [320, 268], cards: allCards().slice(0, 4), inspected: ['lobby/guide', 'visited/lobby', 'lobby/__enter'],
    ext: { fx: { level: 'std' } },
  });
  const s = await session(browser, url, 'mid', { save, keep: null });
  const { page, d } = s;
  try {
    await s.tally('boot');
    await enterGame(d);
    await s.mark('start');
    await s.tally('start');
    await settle(d);

    // 扭蛋機：抽兩次（攤位的獎品記進 ext.stalls）
    await s.walkTo(104, 262, 'gacha');
    await d.wait(2000);
    await s.tally('walk-to-gacha');
    await d.press('Space');
    await s.mark('gacha-1');
    await s.tally('gacha-1');
    await d.wait(2500);
    await d.press('Space');
    await s.mark('gacha-2');
    await s.tally('gacha-2');
    await d.wait(2500);
    await s.mark('gacha-settled');

    // 設定面板的音樂音量：方向鍵調兩格（每一格存一次）
    await d.click('#menu-btn');
    await d.until((st) => st.sheet);
    await d.click('.menu-item[data-item="settings"]');
    await page.locator('#music-vol-music').waitFor({ state: 'visible' });
    await s.tally('open-settings');
    await page.locator('#music-vol-music').focus();
    await d.press('ArrowLeft');
    await d.press('ArrowLeft');
    await s.mark('volume');
    await s.tally('volume');
    await d.press('Escape');
    await d.wait(500);
    if ((await d.state())?.sheet) await d.press('Escape');
    await d.wait(500);

    await d.wait(10_000);
    await s.mark('stand-10s');
    await s.tally('stand-10s');
    await s.quit();
    await s.mark('quit');
    await s.tally('quit');

    // 標題畫面的設定：用滑鼠拖音樂音量。拖的時候音量與數字跟著變、不存檔；放開才存一次
    await d.click('#btn-settings');
    const slider = page.locator('#music-vol-music');
    await slider.waitFor({ state: 'visible' });
    const box = await slider.boundingBox();
    if (!box) throw new Error('找不到音樂音量的滑桿');
    const y = box.y + box.height / 2;
    const before = await slider.inputValue();
    await s.tally('title-open-settings');
    await page.mouse.move(box.x + box.width * 0.5, y);
    await page.mouse.down();
    for (const at of [0.6, 0.7, 0.8, 0.9]) await page.mouse.move(box.x + box.width * at, y);
    const dragged = await slider.inputValue();
    check(dragged !== before && Number(dragged) >= 80, `拖的時候滑桿跟著動（${before} → ${dragged}）`);
    check(await page.locator('.music-row output').first().innerText() === `${dragged}%`, '拖的時候百分比跟著變');
    await s.tally('title-volume-dragging');
    await page.mouse.up();
    await s.tally('title-volume-release');
    const [stored] = await page.evaluate((names) => /** @type {any} */ (globalThis).__budget.read(names), [SAVE_KEY]);
    check(JSON.parse(stored).ext.music.music === Number(dragged) / 100, `放開之後存的是拖到的音量（${stored}）`);
    noErrors(s.errors);
    return s;
  } finally {
    await s.context.close();
  }
}

export default {
  name: 'save-budget',
  /** @param {{ browser: import('playwright-core').Browser, url: string }} env */
  async run({ browser, url }) {
    const runs = [await newGame(browser, url), await midGame(browser, url)];
    const checkpoints = runs.flatMap((r) => r.checkpoints);
    /** @type {Record<string, Counts>} */
    const counts = Object.assign({}, ...runs.map((r) => r.counts));
    if (process.env.SAVE_BUDGET_RECORD) {
      writeFileSync(FIXTURE, `${JSON.stringify({ note: '改存檔寫入之前（commit 6ded616）錄的；counts 是當時的讀寫次數，只當對照', checkpoints, counts }, null, 2)}\n`);
      console.log(`    已重錄 ${path.relative(ROOT, FIXTURE)}`);
      return;
    }
    const recorded = JSON.parse(readFileSync(FIXTURE, 'utf8'));
    check(checkpoints.length === recorded.checkpoints.length, `檢查點數量一樣（${checkpoints.length} / ${recorded.checkpoints.length}）`);
    for (const [i, now] of checkpoints.entries()) {
      const was = recorded.checkpoints[i];
      check(now.name === was.name, `檢查點順序一樣（${now.name} / ${was.name}）`);
      // 重複調查不再提早存主線計時，下一次正常寫入時再比對原本的存檔。
      const expectedSave = now.name === 'new:inspect-again' ? recorded.checkpoints[i - 1].save : was.save;
      check(now.save !== null && now.save === expectedSave, `${now.name}：主存檔逐字相同\n  現在：${now.save}\n  預期：${expectedSave}`);
      check(now.keep === was.keep, `${now.name}：成就備份逐字相同\n  現在：${now.keep}\n  原本：${was.keep}`);
    }
    if (process.env.SAVE_BUDGET_PRINT) console.log(JSON.stringify(counts, null, 2));
    for (const [name, got] of Object.entries(counts)) {
      const max = BUDGET[name];
      check(Boolean(max), `${name} 沒有上限（BUDGET 要補上）`);
      for (const k of /** @type {const} */ (['saveGet', 'saveSet', 'keepGet', 'keepSet'])) {
        check(got[k] <= max[k], `${name} 的 ${k} 是 ${got[k]} 次，超過上限 ${max[k]}（改之前 ${recorded.counts[name]?.[k]}）`);
      }
    }
    check(Object.keys(BUDGET).every((name) => name in counts), 'BUDGET 的每一段都有量到');
  },
};
