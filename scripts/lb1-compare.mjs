// @ts-check
/* global document:readonly, requestAnimationFrame:readonly */
// 拍原尺寸的實際遊戲畫面，再用本機 HTML 並排同場景的五種樣式。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, SAVE_KEY, blockAnalytics, check, enter, makeSave, noErrors, shot, startBrowser, startServer } from '../test/e2e/harness.js';

/** @import { Browser, Page } from 'playwright-core' */
const out = join(ROOT, 'docs/screenshots/LB1');
const scenarios = /** @type {{ id: string, name: string, pos: [number, number], inspected?: string[] }[]} */ ([
  { id: 'plaza', name: '祭典廣場', pos: [272, 257], inspected: ['sanctum/finale', 'devroom/door-found', 'devroom/door-hint'] },
  { id: 'lobby', name: '公網大廳', pos: [362, 281] },
  { id: 'services', name: '使用者的服務', pos: [416, 224] },
]);
const variants = [
  { id: 'default', name: '現狀' }, { id: 'a', name: 'A · 淡色' }, { id: 'b', name: 'B · 小一號字' },
  { id: 'c', name: 'C · 淡色＋小一號字' }, { id: 'd', name: 'D · 靠近才顯示' },
];
const sizes = [{ width: 1280, height: 720 }, { width: 390, height: 844 }];
const gameFile = readFileSync(join(ROOT, 'public/js/game.js'), 'utf8');
const drawCall = 'drawScene(g2d, game, ctx.sprites, view);';
check(gameFile.includes(drawCall), '找不到要傳入比較樣式的 drawScene 呼叫');
const gameWithStyles = `
  import { COLORS as lb1Colors } from '/js/engine/palette.js';
  import { styleFor } from '/__lb1/label-style.mjs';
  const lb1Style = styleFor(new URLSearchParams(location.search).get('labels'), lb1Colors.mist);
${gameFile.replace(drawCall, 'drawScene(g2d, game, ctx.sprites, view, view.replay ? undefined : lb1Style);')}`;

/**
 * @param {Browser} browser @param {string} base @param {typeof scenarios[number]} scenario
 * @param {typeof sizes[number]} viewport @param {typeof variants[number]} variant @param {string} stem
 */
async function capture(browser, base, { id, pos, inspected = [] }, viewport, variant, stem) {
  const mobile = viewport.width === 390;
  const context = await browser.newContext({ viewport, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile,
    locale: 'zh-TW', reducedMotion: 'reduce', timezoneId: 'Asia/Taipei' });
  try {
    await blockAnalytics(context);
    const query = variant.id === 'default' ? '' : `&labels=${variant.id}`;
    if (query) {
      await context.route(`${base}/js/game.js`, (route) => route.fulfill({ contentType: 'text/javascript', body: gameWithStyles }));
      await context.route(`${base}/__lb1/label-style.mjs`, (route) => route.fulfill({
        contentType: 'text/javascript', path: join(ROOT, 'scripts/lb1-label-style.mjs'),
      }));
    }
    const page = await context.newPage();
    /** @type {string[]} */
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('response', (response) => {
      if (response.url().startsWith(base) && response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
    });
    const save = makeSave({ scene: id, pos, cards: 'all', inspected: ['lobby/guide', `visited/${id}`, `${id}/__enter`, ...inspected],
      ext: { eggs: { found: ['bug'] }, mobilehints: { touchHint: true }, ...(id === 'plaza' ? { achievements: { finale: 1765400000000 } } : {}) } });
    await page.addInitScript(({ key, state }) => localStorage.setItem(key, JSON.stringify(state)), { key: SAVE_KEY, state: save });
    await page.goto(`${base}/?mute=1${query}`);
    await page.locator('#btn-continue').waitFor();
    await enter(page);
    await page.waitForFunction((scene) => {
      const { state } = /** @type {{pixelRpg: {state: import('../types/ctx').Snapshot & {intro?: boolean}}}} */ (/** @type {unknown} */ (globalThis)).pixelRpg;
      return state.running && state.scene === scene && !state.intro && !state.dialog && !state.sheet;
    }, id);
    await page.evaluate(async () => { await document.fonts.ready; await new Promise(requestAnimationFrame); });
    await page.locator('#toast').waitFor({ state: 'hidden' });
    const png = await shot(page, out, `${stem}-${variant.id}`, { scale: 'css', animations: 'disabled' });
    noErrors(errors);
    return png;
  } finally {
    await context.close();
  }
}

/**
 * @param {Page} page @param {typeof scenarios[number]} scene @param {typeof sizes[number]} size
 * @param {string[]} files @param {string} stem
 */
async function compare(page, scene, size, files, stem) {
  const columns = size.width > 390 ? 2 : 3;
  await page.setViewportSize({ width: columns * (size.width + 16) + 32, height: 900 });
  const panels = files.map((file, i) => `<figure><figcaption>${variants[i].name}</figcaption><img width="${size.width}" height="${size.height}" src="data:image/png;base64,${readFileSync(file).toString('base64')}" alt=""></figure>`).join('');
  await page.setContent(`<!doctype html><html lang="zh-Hant-TW"><meta charset="utf-8"><title>${scene.name}標籤樣式比較</title>
    <style>
      body { margin: 0; padding: 24px; color: #f4f4f4; background: #141725; font-family: system-ui, sans-serif; }
      h1 { margin: 0 0 16px; font-size: 22px; }
      .panels { display: grid; grid-template-columns: repeat(${columns}, ${size.width}px); gap: 18px 16px; justify-content: center; }
      figure { margin: 0; background: #333c57; }
      figcaption { padding: 7px 12px; font-size: 17px; color: #ffda91; }
      img { display: block; }
    </style>
    <h1>${scene.name}｜${size.width} × ${size.height}</h1><div class="panels">${panels}</div>`);
  await shot(page, out, `compare-${stem}`, { fullPage: true });
}

const server = await startServer();
let chrome;
try {
  chrome = await startBrowser();
  const comparison = await chrome.browser.newPage({ locale: 'zh-TW' });
  await comparison.route(`${server.url}/__lb1/compare?mute=1`, (route) => route.fulfill({ contentType: 'text/html', body: '' }));
  await comparison.goto(`${server.url}/__lb1/compare?mute=1`);
  for (const scene of scenarios) {
    for (const size of sizes) {
      const stem = `${scene.id}-${size.width}x${size.height}`;
      const files = [];
      for (const variant of variants) files.push(await capture(chrome.browser, server.url, scene, size, variant, stem));
      await compare(comparison, scene, size, files, stem);
      console.log(stem);
    }
  }
} finally {
  await chrome?.stop();
  await server.stop();
}
