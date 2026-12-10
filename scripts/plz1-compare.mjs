// @ts-check
/* global document:readonly, requestAnimationFrame:readonly */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { approachPoint, blockers, moveToward, nearestInteractable, pathGrid, pickObject, planRoute, segmentClear, withinReach } from '../public/js/engine/world.js';
import { cellCenter } from '../public/js/engine/pathfind.js';
import { inspectSpacing } from '../public/js/tools/editor/spacing.js';
import { content } from '../test/helpers/content.js';
import { REACH, TAP_R, drawnImage, heightOf, sceneObjects, tapCenter } from '../test/helpers/spacing.js';
import { ROOT, SAVE_KEY, blockAnalytics, check, enter, makeSave, noErrors, shot, startBrowser, startServer } from '../test/e2e/harness.js';

/** @import { Scene, SceneObject } from '../types/ctx' */
/** @import { Browser } from 'playwright-core' */
/** @typedef {{ x: number, y: number, labelOffset?: [number, number] }} Placement */
const out = join(ROOT, 'docs/screenshots/PLZ1');
const scenePath = '/content/rooms/plaza/scene.json';
const scene = /** @type {Scene} */ (JSON.parse(readFileSync(join(ROOT, 'public', scenePath), 'utf8')));
const allowed = new Set(['monument', 'ema', 'taiko', 'wishpond', 'festival-vending', 'festival-bot', 'festival-chest', 'festival-admin', 'festival-cloud', 'stall-goldfish']);
const sizes = [{ width: 1280, height: 720 }, { width: 390, height: 844 }];
const save = makeSave({ scene: 'plaza', pos: [320, 258], cards: 'all',
  inspected: ['lobby/guide', 'visited/plaza', 'plaza/__enter', 'sanctum/finale', 'devroom/door-found', 'devroom/door-hint'],
  ext: { achievements: { finale: 1765400000000 }, eggs: { found: ['bug'] }, mobilehints: { touchHint: true } } });

/** @param {string} name @returns {Record<string, Placement>} */
function readLayout(name) {
  const layout = /** @type {Record<string, Placement>} */ (JSON.parse(readFileSync(join(out, `${name}.json`), 'utf8')));
  for (const [id, { x, y, labelOffset, ...rest }] of Object.entries(layout)) {
    check(allowed.has(id) && !Object.keys(rest).length, `${name} 的 ${id} 只可調整座標及標籤偏移`);
    check(Number.isFinite(x) && Number.isFinite(y), `${name} 的 ${id} 缺少座標`);
    check(!labelOffset || (labelOffset.length === 2 && labelOffset.every(Number.isFinite)), `${name} 的 ${id} 標籤偏移無效`);
  }
  return layout;
}

/** @param {[number, number]} entry @param {SceneObject} obj @param {ReturnType<typeof blockers>} blocks */
function tapCanReach(entry, obj, blocks) {
  const stepSize = 2;
  const { w, h, standOff } = content.world;
  const target = approachPoint(entry, obj, standOff, scene);
  let pos = entry;
  for (let step = 0; step < Math.ceil((w + h) / stepSize); step++) {
    const next = moveToward(pos, target, stepSize, scene, blocks);
    pos = next.pos;
    if (next.arrived || next.stuck) return withinReach(pos, obj, REACH);
  }
  return false;
}

/** @param {string} name @param {Record<string, Placement>} layout */
function checkAccess(name, layout) {
  const entry = /** @type {[number, number]} */ (scene.entry);
  for (const dragon of [false, true]) {
    const objects = /** @type {SceneObject[]} */ (sceneObjects('plaza', { dragon }).map((obj) => ({ ...obj, ...layout[obj.id] })));
    const blocks = blockers({ objects });
    const grid = pathGrid(scene, blocks);
    for (let x = 290; x <= 350; x++) {
      check(segmentClear([x, entry[1]], [x, 185], scene, blocks), `${name} 中央通道受阻（x=${x}）`);
    }
    check(segmentClear(entry, [320, 128], scene, blocks), `${name} 神社台階受阻`);
    const rows = inspectSpacing(scene, objects, REACH, TAP_R, heightOf, { imageOf: drawnImage, tapStep: 2 });
    for (const { obj, neighbors, key, tap } of rows) {
      const tag = `${name} ${obj.id}`;
      check(neighbors.every(({ overlaps, pixels }) => !overlaps && !pixels), `${tag} 與其他物件的點選區或圖片重疊`);
      check(key !== null && key >= 0.7 && tap >= 0.9, `${tag} 選取比例不足（鍵盤 ${key}、點選 ${tap}）`);
      check(pickObject(tapCenter(obj), objects, TAP_R, heightOf) === obj && tapCanReach(entry, obj, blocks), `${tag} 從入口點選後走不到調查範圍`);
      check(grid.open.some((open, i) => {
        if (!open) return false;
        const pt = cellCenter(grid, i % grid.cols, Math.floor(i / grid.cols));
        return nearestInteractable(pt, objects, REACH)?.id === obj.id && planRoute(entry, pt, scene, blocks).reached;
      }), `${tag} 從入口找不到可調查的位置`);
    }
    const key = Math.min(...rows.map((row) => row.key ?? 0));
    const tap = Math.min(...rows.map((row) => row.tap));
    const gap = Math.min(...rows.flatMap(({ neighbors }) => neighbors.map((neighbor) => neighbor.gap)));
    console.log(`${name} ${dragon ? '小龍' : '一般角色'} ${rows.length} 件皆可達，最小間距 ${gap.toFixed(1)} px、鍵盤 ${(key * 100).toFixed(1)}%、點選 ${(tap * 100).toFixed(1)}%`);
  }
}

/**
 * @param {Browser} browser @param {string} base @param {string} name @param {Record<string, Placement> | null} layout
 * @param {typeof sizes[number]} viewport @param {string} lang @param {[number, number]} pos
 */
async function capture(browser, base, name, layout, viewport, lang, pos) {
  const mobile = viewport.width === 390;
  const context = await browser.newContext({ viewport, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile,
    locale: lang, reducedMotion: 'reduce', timezoneId: 'Asia/Taipei' });
  try {
    await blockAnalytics(context);
    if (layout) {
      const objects = scene.objects.map((obj) => ({ ...obj, ...layout[obj.id] }));
      await context.route(`${base}${scenePath}`, (route) => route.fulfill({ json: { ...scene, objects } }));
    }
    const page = await context.newPage();
    /** @type {string[]} */
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('response', (response) => {
      if (response.url().startsWith(base) && response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
    });
    await page.addInitScript(({ key, state }) => localStorage.setItem(key, JSON.stringify(state)), { key: SAVE_KEY, state: { ...save, lang, pos } });
    await page.goto(`${base}/?mute=1`);
    await page.locator('#btn-continue').waitFor();
    await enter(page);
    await page.waitForFunction(() => {
      const { state } = /** @type {{pixelRpg: {state: import('../types/ctx').Snapshot & {intro?: boolean}}}} */ (/** @type {unknown} */ (globalThis)).pixelRpg;
      return state.running && state.scene === 'plaza' && !state.intro && !state.dialog && !state.sheet;
    });
    await page.evaluate(async () => { await document.fonts.ready; await new Promise(requestAnimationFrame); });
    await page.locator('#toast').waitFor({ state: 'hidden' });
    await shot(page, out, `${name}-${viewport.width}x${viewport.height}`, { scale: 'css', animations: 'disabled' });
    noErrors(errors);
  } finally {
    await context.close();
  }
}

const final = process.argv.includes('--final');
/** @type {{name: string, lang: string, layout: Record<string, Placement> | null}[]} */
let cases;
if (final) {
  checkAccess('final', {});
  cases = [{ name: 'final-zh', lang: 'zh-TW', layout: null }, { name: 'final-en', lang: 'en', layout: null }];
} else {
  const before = readLayout('preview-base');
  const layouts = ['layout-a', 'layout-b', 'layout-c'].map((name) => ({ name, lang: 'zh-TW', layout: { ...before, ...readLayout(name) } }));
  for (const { name, layout } of layouts) checkAccess(name, layout);
  cases = [{ name: 'current', lang: 'zh-TW', layout: before }, ...layouts];
}

const server = await startServer();
let chrome;
try {
  chrome = await startBrowser();
  for (const { name, layout, lang } of cases) {
    for (const viewport of sizes) {
      const pos = /** @type {[number, number]} */ (final && viewport.width === 390 ? [252, 213] : [320, 258]);
      await capture(chrome.browser, server.url, name, layout, viewport, lang, pos);
    }
  }
} finally {
  await chrome?.stop();
  await server.stop();
}
