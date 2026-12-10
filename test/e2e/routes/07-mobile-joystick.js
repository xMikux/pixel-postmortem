// @ts-check
import assert from 'node:assert/strict';
import { makeSave, noErrors, openGame, shot } from '../harness.js';
/** @import { Browser, Page } from 'playwright-core' */
/** @typedef {typeof globalThis & { pixelRpg: { state: { running: boolean, pos: [number, number] } } }} DebugWindow */

/** @param {Page} page @param {string} outDir @param {string} label */
async function walkAndInvestigate(page, outDir, label) {
  const stick = page.locator('#joystick');
  const act = page.locator('#act-btn');
  const board = await page.locator('#game').boundingBox();
  assert.ok(board);
  const action = await act.boundingBox();
  assert.ok(action);
  const cdp = await page.context().newCDPSession(page);
  const start = { x: Math.round(board.x + board.width * .24), y: Math.round(board.y + board.height * .66), id: 2 };
  const moved = { ...start, x: start.x - 28, y: start.y - 10 };
  const second = { x: Math.round(action.x + action.width / 2), y: Math.round(action.y + action.height / 2), id: 1 };
  const [beforeX, beforeY] = await page.evaluate(() => (/** @type {DebugWindow} */ (globalThis)).pixelRpg.state.pos);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
    assert.equal(await stick.isVisible(), false);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [moved] });
    await stick.waitFor({ state: 'visible' });
    await page.waitForFunction(([x, y]) => {
      const [currentX, currentY] = (/** @type {DebugWindow} */ (globalThis)).pixelRpg.state.pos;
      return currentX < x - 5 && currentY < y - 1;
    }, [beforeX, beforeY], { timeout: 3000 });
    await shot(page, outDir, `${label}-joystick`, { scale: 'css' });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [moved, second] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [second] });
    await page.locator('#dialogue').waitFor({ state: 'visible', timeout: 3000 });
    await stick.waitFor({ state: 'hidden' });
  } finally {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  }
}

/** @param {Page} page @param {string} lang @param {string} outDir @param {string} label */
async function finishDialogue(page, lang, outDir, label) {
  const act = page.locator('#act-btn');
  const next = lang === 'en' ? 'Next' : '下一句';
  const close = lang === 'en' ? 'Close' : '關閉';
  const text = page.locator('#dialogue-text');
  await page.waitForFunction((value) => document.querySelector('#act-btn')?.textContent === value, next);
  assert.equal(await act.isEnabled(), true);
  await shot(page, outDir, `${label}-next`, { scale: 'css' });
  for (let line = 0; line < 12 && await act.textContent() === next; line++) {
    const previous = await text.textContent();
    await act.tap();
    await page.waitForFunction((value) => document.querySelector('#dialogue-text')?.textContent !== value, previous);
    await page.evaluate(() => new Promise(requestAnimationFrame)); // 等 HUD 更新按鈕文字
  }
  assert.equal(await act.textContent(), close);
  await act.tap();
  await page.locator('#dialogue').waitFor({ state: 'hidden' });
}

export default {
  name: 'mobile-joystick',
  /** @param {{ browser: Browser, url: string, outDir: string }} env */
  async run({ browser, url, outDir }) {
    for (const lang of ['zh-TW', 'en']) {
      for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
        const label = `${lang}-${viewport.width}x${viewport.height}`;
        const save = makeSave({ lang, ext: { mobilehints: { touchHint: true } } });
        const { page, context, errors } = await openGame(browser, url, { lang, mobile: true, save });
        try {
          await page.setViewportSize(viewport);
          await page.emulateMedia({ reducedMotion: 'reduce' });
          await page.locator('#btn-continue').tap();
          await page.waitForFunction(() => (/** @type {DebugWindow} */ (globalThis)).pixelRpg.state.running);
          assert.equal(await page.locator('#app.is-compact').count(), viewport.width > viewport.height ? 1 : 0);
          await walkAndInvestigate(page, outDir, label);
          await finishDialogue(page, lang, outDir, label);
          noErrors(errors);
        } finally {
          await context.close();
        }
      }
    }
  },
};
