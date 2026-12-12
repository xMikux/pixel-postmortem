// @ts-check
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SAVE_KEY, blockAnalytics, noErrors, shot } from '../harness.js';

/** @import { Browser, Locator, Page } from 'playwright-core' */
/** @import { Scene, Vec } from '../../../types/content' */

/**
 * 編輯器的畫板永遠畫整個場景（640×360，不跟角色捲），所以直接按比例換算；遊戲畫面請用 harness 的 worldPointOnCanvas。
 * @param {Page} page @param {Locator} canvas @param {Vec} from @param {Vec} to
 */
async function drag(page, canvas, from, to) {
  const box = await canvas.boundingBox();
  assert.ok(box);
  await page.mouse.move(box.x + box.width * from[0] / 640, box.y + box.height * from[1] / 360);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * to[0] / 640, box.y + box.height * to[1] / 360, { steps: 6 });
  await page.mouse.up();
}

/** @param {Page} page */
async function readyTitle(page) {
  await page.waitForFunction(() => document.querySelector('#btn-start')?.textContent?.trim());
  assert.equal(await page.locator('.scene-editor').count(), 0);
}

/** @param {Page} page @param {string} expected */
async function awaitCoordinates(page, expected) {
  await page.waitForFunction((value) => document.querySelector('.editor-coordinates')?.textContent?.includes(value), expected);
}

/** @param {Page} page @param {string} url @param {string} outDir */
async function editScene(page, url, outDir) {
  const canvas = page.locator('.editor-board canvas');
  const raw = await page.request.get(`${url}/content/rooms/lobby/scene.json`);
  /** @type {Scene} */
  const original = await raw.json();
  await canvas.waitFor();
  assert.match(await page.locator('.editor-path').innerText(), /public\/content\/rooms\/lobby\/scene\.json/);
  assert.match(await page.locator('.editor-rules').innerText(), /52 px.*70%.*90%/);
  assert.equal(await page.locator('.editor-issues .editor-issue').count(), 0);
  await shot(page, outDir, 'editor-01-lobby');

  // 拉到扭蛋機旁，應該即時變紅。接著驗證一般鍵與 Shift 鍵各移動的距離。
  await drag(page, canvas, [192, 242], [136, 240]);
  await awaitCoordinates(page, 'sign-zeabur · x 136, y 254');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  await awaitCoordinates(page, 'sign-zeabur · x 137, y 264');
  await page.locator('.editor-issues').getByRole('button', { name: 'sign-zeabur', exact: true }).waitFor();
  assert.match(await page.locator('.editor-issues').innerText(), /\d+(\.\d+)? px/);
  await drag(page, canvas, [137, 272], [152, 260]);
  await awaitCoordinates(page, 'labelOffset [15, -12]');
  await page.keyboard.press('Shift+ArrowRight');
  await awaitCoordinates(page, 'labelOffset [25, -12]');
  assert.match(await page.locator('.editor-change-list').innerText(), /sign-zeabur.*x\s+192 → 137.*y\s+256 → 264.*labelOffset\s+\[0,0\] → \[25,-12\]/s);
  await shot(page, outDir, 'editor-02-spacing-and-diff');

  await page.locator('.editor-exports button').first().click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  const edit = { id: 'sign-zeabur', x: 137, y: 264, labelOffset: [25, -12] };
  assert.deepEqual(JSON.parse(copied), { objects: [edit] });
  const downloadEvent = page.waitForEvent('download');
  await page.locator('.editor-exports button').last().click();
  const download = await downloadEvent;
  assert.equal(download.suggestedFilename(), 'scene.json');
  assert.ok(original.$schema);
  const expected = structuredClone(original);
  Object.assign(expected.objects[0], edit);
  assert.deepEqual(JSON.parse(await readFile(await download.path(), 'utf8')), expected);

  const room = page.locator('.editor-toolbar select').first();
  const layer = page.locator('.editor-toolbar select').last();
  await room.selectOption('devroom');
  await page.locator('.editor-object-label select').selectOption('board');
  await awaitCoordinates(page, 'board · x 372, y 136');
  await shot(page, outDir, 'editor-03-devroom-hitrect');
  await room.selectOption('plaza');
  await page.locator('.editor-object-label select').selectOption('stall-omikuji');
  await shot(page, outDir, 'editor-04-plaza');
  await room.selectOption('sanctum');
  await page.locator('.editor-object-label select').selectOption('conclusion-stone');
  await awaitCoordinates(page, 'conclusion-stone · x 320, y 233');
  assert.match(await page.locator('.editor-path').innerText(), /public\/content\/rooms\/sanctum\/scene\.json/);
  await room.selectOption('cache');
  await layer.selectOption('replay');
  await canvas.focus();
  await page.keyboard.press('ArrowRight');
  await page.locator('.editor-change-list b').first().waitFor();
  assert.match(await page.locator('.editor-change-list').innerText(), /replay\.objects.*x.*→/s);
  await room.selectOption('lobby');
  assert.match(await page.locator('.editor-change-list').innerText(), /sign-zeabur.*25,-12/s);
  assert.equal(await page.evaluate((key) => localStorage.getItem(key), SAVE_KEY), null);
}

export default {
  name: 'scene-editor',
  /** @param {{ browser: Browser, url: string, outDir: string }} env */
  async run({ browser, url, outDir }) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 920 }, serviceWorkers: 'block', locale: 'zh-TW' });
    await blockAnalytics(context);
    const page = await context.newPage();
    /** @type {string[]} */
    const editorRequests = [];
    /** @type {string[]} */
    const errors = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/js/tools/editor/')) editorRequests.push(request.url());
    });
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('response', (response) => {
      if (response.url().startsWith(url) && response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
    });
    try {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.goto(`${url}/?mute=1`);
      await readyTitle(page);
      assert.equal(editorRequests.length, 0);
      const dev = await page.locator('script[type="module"]').getAttribute('src') === '/js/main.js';
      await page.goto(`${url}/?mute=1&edit=1`);
      if (dev) {
        await editScene(page, url, outDir);
        assert.ok(editorRequests.some((request) => request.endsWith('/index.js')));
      } else {
        await readyTitle(page);
        assert.equal(editorRequests.length, 0);
      }
      noErrors(errors);
    } finally {
      await context.close();
    }
  },
};
