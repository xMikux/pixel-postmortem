// @ts-check
// 冒煙路線：面板開著時遊戲迴圈停下來（不再排 requestAnimationFrame），關掉之後恢復。
// 停著的時候：主線計時照走、畫面大小變了會照新的大小重畫一幀、再停。
// （成就提示在面板開著時排隊由 plaza-finale 看；統計看板由 stats-board 看。）
import { check, enter, noErrors, openGame, gameState, skipIntro, waitPlayable } from '../harness.js';

/** 頁面一開始就跑：數頁面排了幾次 requestAnimationFrame。 */
function countFrames() {
  const raf = globalThis.requestAnimationFrame;
  const win = /** @type {any} */ (globalThis);
  win.__frames = 0;
  globalThis.requestAnimationFrame = (callback) => {
    win.__frames += 1;
    return raf.call(globalThis, callback);
  };
}

/** @param {import('playwright-core').Page} page @returns {Promise<number>} */
const frames = (page) => page.evaluate(() => /** @type {any} */ (globalThis).__frames);

/** 這段時間排了幾次 requestAnimationFrame（用真的時間等；中間不碰頁面）。 @param {import('playwright-core').Page} page @param {number} ms */
async function framesDuring(page, ms) {
  const before = await frames(page);
  await page.waitForTimeout(ms);
  return await frames(page) - before;
}

/** 畫布的像素大小。 @param {import('playwright-core').Page} page @returns {Promise<string>} */
const canvasSize = (page) => page.evaluate(() => {
  const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('game'));
  return `${canvas.width}x${canvas.height}`;
});

export default {
  name: 'panel-pause',
  /** @param {{ browser: import('playwright-core').Browser, url: string }} env */
  async run({ browser, url }) {
    const { page, context, errors } = await openGame(browser, url, {
      async setup(ctx) { await ctx.addInitScript(countFrames); },
    });
    try {
      await enter(page, { fresh: true });
      await skipIntro(page);
      await waitPlayable(page);
      const running = await framesDuring(page, 600);
      check(running > 15, `沒開面板時迴圈在跑（0.6 秒排了 ${running} 次 rAF）`);

      // 打開背包：存檔寫入之後的那一小段（1.2 秒）過了就停
      await page.click('#bag-btn');
      await page.waitForSelector('#sheet:not([hidden])');
      await page.waitForTimeout(2000);
      const parked = await framesDuring(page, 1500);
      check(parked === 0, `背包開著時不再排 rAF（1.5 秒排了 ${parked} 次）`);

      // 停著時主線計時照走（面板開著也算）
      const before = (await gameState(page)).plaza.run.ms;
      await page.waitForTimeout(1200);
      const after = (await gameState(page)).plaza.run.ms;
      check(after - before > 1000 && after - before < 2500, `面板開著 1.2 秒，主線計時多了 ${Math.round(after - before)} ms`);
      check(await framesDuring(page, 300) === 0, '讀狀態不會把迴圈叫起來');

      // 停著時畫面大小變了：照新的大小重畫，畫完再停
      const size = await canvasSize(page);
      const resizeFrom = await frames(page);
      await page.setViewportSize({ width: 1000, height: 700 });
      await page.waitForTimeout(600);
      check(await frames(page) > resizeFrom, '畫面大小變了：補畫');
      check(await canvasSize(page) !== size, `畫布照新的大小重設（${size} → ${await canvasSize(page)}）`);
      const afterResize = await framesDuring(page, 1000);
      check(afterResize === 0, `重畫完再停（1 秒排了 ${afterResize} 次）`);

      // 關掉背包：恢復
      await page.keyboard.press('Escape');
      await page.waitForSelector('#sheet', { state: 'hidden' });
      const resumed = await framesDuring(page, 600);
      check(resumed > 15, `關掉面板之後迴圈恢復（0.6 秒排了 ${resumed} 次 rAF）`);
      const later = (await gameState(page)).plaza.run.ms;
      check(later > after, '主線計時接著走');
      noErrors(errors);
    } finally {
      await context.close();
    }
  },
};
