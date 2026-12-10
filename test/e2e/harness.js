// 瀏覽器走查的共用工具（Task RF14）：自己開伺服器、自己開 headless Chrome、收 JS 錯誤、截圖。
//
// 規則（使用者 12/9）：
// - 伺服器走 `npm run dev`（public/）或 `npm run preview`（dist/）的指令。
//   從 package.json 讀指令、換成可用的埠號、加 `--ip 127.0.0.1`。
//   工作目錄是 repo 根目錄，不要在 public/ 裡開 wrangler（會產生 public/.wrangler/）。
// - 一律靜音：Chrome 加 `--mute-audio`，網址加 `?mute=1`。
// - 只關自己開的程序：伺服器用自己的 process group（PID）、瀏覽器用 spawn 回傳的 PID（自己的 process group）；不用 pkill、不依名稱關。
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { SAVE_VERSION } from '../../public/js/game/save.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const SAVE_KEY = 'pixel-postmortem-save';
export const WORLD = { w: 640, h: 360 }; // content/index.json 的 world；點世界座標時換算成畫面座標用

const CHROME_CANDIDATES = [
  process.env.E2E_CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

const ANALYTICS_HOSTS = new Set([
  'scripts.simpleanalyticscdn.com',
  'queue.simpleanalyticscdn.com',
  'simpleanalyticsbadges.com',
]);

/** @returns {Promise<number>} */
function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = /** @type {import('node:net').AddressInfo} */ (srv.address());
      srv.close(() => resolve(port));
    });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 結束某個 process group（只用自己記下的 PID）。 */
function killGroup(pid, signal = 'SIGTERM') {
  try { process.kill(-pid, signal); } catch { /* 已經結束 */ }
}

/**
 * 開伺服器。E2E_BASE_URL 有設就直接用那個（例如自己已經開著 `npm run dev`），不開也不關。
 * @param {'dev' | 'preview'} script
 * @returns {Promise<{ url: string, pid: number | null, stop: () => Promise<void> }>}
 */
export async function startServer(script = 'dev') {
  if (process.env.E2E_BASE_URL) return { url: process.env.E2E_BASE_URL.replace(/\/$/, ''), pid: null, stop: async () => {} };
  const serve = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts?.[script];
  if (!serve || !/--port\s+\d+/.test(serve)) throw new Error(`package.json 的 scripts.${script} 要有 \`--port <數字>\`（e2e 會換掉埠號）`);
  const port = await freePort();
  const cmd = `${serve.replace(/--port\s+\d+/, `--port ${port}`)} --ip 127.0.0.1`;
  const child = spawn('sh', ['-c', cmd], {
    cwd: ROOT,
    detached: true, // 自己一個 process group，結束時只關這一組
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PATH: `${path.join(ROOT, 'node_modules/.bin')}${path.delimiter}${process.env.PATH}`, WRANGLER_SEND_METRICS: 'false' },
  });
  const pid = /** @type {number} */ (child.pid);
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  let exited = false;
  child.on('exit', () => { exited = true; });
  const url = `http://127.0.0.1:${port}`;
  const stop = async () => {
    killGroup(pid);
    for (let i = 0; i < 20 && !exited; i++) await sleep(100);
    if (!exited) killGroup(pid, 'SIGKILL');
  };
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (exited) throw new Error(`伺服器提早結束：\n${log.slice(-1500)}`);
    try {
      const res = await fetch(`${url}/index.html`);
      if (res.ok) return { url, pid, stop };
    } catch { /* 還沒好 */ }
    await sleep(250);
  }
  await stop();
  throw new Error(`伺服器 60 秒內沒有起來：\n${log.slice(-1500)}`);
}

/**
 * 開 headless Chrome（靜音）：自己用 `--remote-debugging-port` 開，記下 PID，再用 CDP 連上去。
 * @returns {Promise<{ browser: import('playwright-core').Browser, pid: number, stop: () => Promise<void> }>}
 */
export async function startBrowser() {
  const executablePath = CHROME_CANDIDATES.find((p) => existsSync(p));
  if (!executablePath) throw new Error('找不到 Chrome：設環境變數 E2E_CHROME 指到 Chrome／Chromium 的執行檔');
  const port = await freePort();
  const profile = mkdtempSync(path.join(tmpdir(), 'pixel-postmortem-e2e-'));
  const child = spawn(executablePath, [
    '--headless=new', '--mute-audio', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking', 'about:blank',
  ], { detached: true, stdio: 'ignore' });
  const pid = /** @type {number} */ (child.pid);
  let exited = false;
  child.on('exit', () => { exited = true; });
  const stop = async () => {
    await browser?.close().catch(() => {});
    killGroup(pid);
    for (let i = 0; i < 20 && !exited; i++) await sleep(100);
    if (!exited) killGroup(pid, 'SIGKILL');
    rmSync(profile, { recursive: true, force: true });
  };
  /** @type {import('playwright-core').Browser | undefined} */
  let browser;
  const deadline = Date.now() + 20_000;
  while (!browser && Date.now() < deadline) {
    if (exited) throw new Error('Chrome 提早結束');
    try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`); } catch { await sleep(200); }
  }
  if (!browser) { await stop(); throw new Error('Chrome 20 秒內沒有準備好'); }
  return { browser, pid, stop };
}

/** @param {import('playwright-core').BrowserContext} context */
export function blockAnalytics(context) {
  return context.route(({ hostname }) => ANALYTICS_HOSTS.has(hostname), (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }));
}

/**
 * 一頁遊戲。`errors` 收：未捕捉的例外、console.error、同源請求失敗（>= 400）。
 * @param {import('playwright-core').Browser} browser
 * @param {string} baseUrl
 * @param {{ mobile?: boolean, save?: object | null, lang?: string, path?: string, query?: string }} [opts]
 *   mobile：390×844 觸控；save：先寫進 localStorage 的存檔（null／省略＝新存檔）。
 */
export async function openGame(browser, baseUrl, opts = {}) {
  const context = await browser.newContext(opts.mobile
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: opts.lang ?? 'zh-TW' }
    : { viewport: { width: 1280, height: 800 }, locale: opts.lang ?? 'zh-TW' });
  await blockAnalytics(context);
  const page = await context.newPage();
  /** @type {string[]} */
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });
  page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(baseUrl)) errors.push(`${r.status()} ${r.url()}`); });
  // 只在第一次載入時寫存檔（之後重新整理要保留遊戲自己存的）
  await page.addInitScript(({ key, save }) => {
    if (sessionStorage.getItem('e2e-seeded')) return;
    sessionStorage.setItem('e2e-seeded', '1');
    if (save) localStorage.setItem(key, JSON.stringify(save)); else localStorage.removeItem(key);
  }, { key: SAVE_KEY, save: opts.save ?? null });
  const query = opts.query ? `&${opts.query}` : '';
  await page.goto(`${baseUrl}${opts.path ?? '/'}?mute=1${query}`, { waitUntil: 'load' });
  // 開機完成＝標題畫面的按鈕已經填了字（HTML 一開始就有按鈕，但事件還沒接上）
  await page.waitForFunction(() => document.querySelector('#btn-start')?.textContent?.trim(), null, { timeout: 20_000 });
  return { page, context, errors };
}

/** 標題畫面按「開始」（新存檔）或「繼續」（有存檔時）。 */
export async function enter(page, { fresh = false } = {}) {
  const useContinue = !fresh && await page.locator('#btn-continue').isVisible();
  await page.click(useContinue ? '#btn-continue' : '#btn-start');
  await page.waitForSelector('#app:not([hidden])', { timeout: 15_000 });
}

/** 等場景名稱（左上的標籤）出現文字；回傳文字。 */
export async function sceneName(page) {
  return (await page.locator('#scene-name').textContent())?.trim() ?? '';
}

/**
 * 點世界座標（640×360 的座標）。canvas 的實際大小由頁面決定，所以按比例換算。
 * @param {import('playwright-core').Page} page
 */
export async function clickWorld(page, x, y) {
  const box = await page.locator('#game').boundingBox();
  if (!box) throw new Error('找不到 #game');
  await page.mouse.click(box.x + (x / WORLD.w) * box.width, box.y + (y / WORLD.h) * box.height);
}

/** 觸控版的點世界座標。 */
export async function tapWorld(page, x, y) {
  const box = await page.locator('#game').boundingBox();
  if (!box) throw new Error('找不到 #game');
  await page.touchscreen.tap(box.x + (x / WORLD.w) * box.width, box.y + (y / WORLD.h) * box.height);
}

/**
 * 進遊戲後跳過開場動畫（新存檔才有）。開場結束前存檔的 scene 不會寫，所以看場景名稱標籤有沒有字。
 * @param {import('playwright-core').Page} page
 * @param {{ touch?: boolean }} [o]
 */
export async function skipIntro(page, { touch = false } = {}) {
  await page.waitForFunction(() => document.querySelector('#scene-name')?.textContent?.trim(), null, { timeout: 10_000 });
  await page.waitForTimeout(800);
  if (touch) await page.touchscreen.tap(195, 420); else await page.keyboard.press('Space');
  await page.waitForTimeout(1500);
}

/**
 * 走到門前（要先點過門，讓角色走過去）、按底下的「進入」。
 * 走路途中底下的按鈕也可能是別的東西的「調查」，所以要等按鈕寫的是「進入」才按。
 * @param {import('playwright-core').Page} page
 * @param {{ touch?: boolean }} [o]
 */
export async function pressEnter(page, { touch = false } = {}) {
  await page.waitForFunction(() => {
    const b = /** @type {HTMLButtonElement | null} */ (document.querySelector('#act-btn'));
    return b && !b.disabled && /^(進入|Enter)$/.test(b.textContent?.trim() ?? '');
  }, null, { timeout: 12_000 });
  if (touch) await page.tap('#act-btn'); else await page.click('#act-btn');
}

/**
 * 點世界座標的東西：角色走過去；走到了沒有自動調查就按空白鍵（底下的「調查」）。
 * 等到對話框或面板出現才回來；都沒出現就丟錯。
 * @param {import('playwright-core').Page} page
 */
export async function investigate(page, x, y, timeout = 9000) {
  const opened = () => page.locator('#dialogue:not([hidden]), #sheet:not([hidden])').first();
  await clickWorld(page, x, y);
  try {
    await opened().waitFor({ state: 'visible', timeout: 3500 });
  } catch {
    await page.waitForTimeout(1200); // 走路還沒到
    await page.keyboard.press('Space');
    await opened().waitFor({ state: 'visible', timeout });
  }
}

/** 面板（#sheet）開著嗎。 */
export const sheetOpen = (page) => page.locator('#sheet').isVisible();

/**
 * 面板底下的按鈕一顆一顆按（每次都按最後一顆＝「下一頁／知道了／回廣場」），直到面板關掉；回傳按了幾次。
 * 沒有按鈕的面板按 Esc。
 */
export async function closeSheet(page, max = 12) {
  let n = 0;
  while (n < max && await sheetOpen(page)) {
    const buttons = page.locator('#sheet-foot:not([hidden]) button');
    if (await buttons.count()) await buttons.last().click(); else await page.keyboard.press('Escape');
    n++;
    await page.waitForTimeout(450);
  }
  return n;
}

/** 對話框開著就按空白鍵往下，直到關掉（最多 max 次）；回傳按了幾次。 */
export async function advanceDialogue(page, max = 20) {
  let n = 0;
  while (n < max && await page.locator('#dialogue').isVisible()) {
    await page.keyboard.press('Space');
    n++;
    await page.waitForTimeout(350);
  }
  return n;
}

/** 等對話框出現（進房間的開場白會稍微晚一點），再全部按完。 */
export async function waitDialogue(page, timeout = 6000) {
  await page.waitForSelector('#dialogue:not([hidden])', { timeout }).catch(() => {});
  return advanceDialogue(page);
}

/** 等到存檔裡的場景 id 是 id（場景名稱會隨語言變，所以看存檔）。 */
export async function waitScene(page, id, timeout = 10_000) {
  await page.waitForFunction(([key, want]) => JSON.parse(localStorage.getItem(key) ?? 'null')?.scene === want, [SAVE_KEY, id], { timeout });
}

/** 讀目前存檔（localStorage）。 */
export async function readSaveData(page) {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), SAVE_KEY);
}

/** 截圖存到 dir（會建資料夾）；回傳路徑。 */
export async function shot(page, dir, name, options = {}) {
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}.png`);
  await page.screenshot({ path: file, ...options });
  return file;
}

/** 主線全部的證據卡 id（content/index.json 的 flow）。 @returns {string[]} */
export function allCards() {
  const index = JSON.parse(readFileSync(path.join(ROOT, 'public/content/index.json'), 'utf8'));
  return index.flow.flatMap((/** @type {{ cards: string[] }} */ step) => step.cards);
}

/**
 * 組一份最新版的存檔，給「先站在後半段」的路線用（存檔格式見 docs/architecture.md 第 7 節）。
 * cards 給 'all' 就是主線全部證據卡（所有房間都解開）。
 * @param {{ scene?: string, pos?: [number, number], cards?: string[] | 'all', inspected?: string[], ext?: object, lang?: string, kind?: string, name?: string }} [o]
 */
export function makeSave(o = {}) {
  return {
    v: SAVE_VERSION,
    lang: o.lang ?? 'zh-TW',
    scene: o.scene ?? 'lobby',
    pos: o.pos ?? [320, 268],
    inspected: o.inspected ?? ['lobby/guide'],
    kind: o.kind ?? 'robot',
    name: o.name ?? '',
    cards: o.cards === 'all' ? allCards() : (o.cards ?? []),
    ext: o.ext ?? {},
  };
}

/** 簡單的斷言（失敗就丟錯，run.js 會印出來）。 */
export function check(cond, message) {
  if (!cond) throw new Error(`斷言失敗：${message}`);
}

/** 路線結束前呼叫：有 JS 錯誤就丟錯。 */
export function noErrors(errors) {
  check(errors.length === 0, `頁面有錯誤：\n  ${errors.join('\n  ')}`);
}
