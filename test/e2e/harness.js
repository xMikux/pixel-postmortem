// 瀏覽器走查的共用工具：自己開伺服器、自己開 headless Chrome、收 JS 錯誤、截圖。
//
// 規則：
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
import { chromium, webkit } from 'playwright-core';
import { SAVE_VERSION } from '../../public/js/game/save.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const SAVE_KEY = 'pixel-postmortem-save';
export const KEEP_KEY = 'pixel-postmortem-keep';

const CHROME_CANDIDATES = [
  process.env.E2E_CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

/**
 * 進遊戲才載、而且一定要等的那張合圖（道具）的資料檔：開發版 /assets/atlas/props.json，發行版 /assets/atlas/hashed/props-<雜湊>.json。
 * 要讓「按了開始還在等圖」的路線攔這個請求（圖檔清單在發行版放在程式裡，不會另外下載，攔它沒有用）。
 */
export const GAME_ATLAS = /\/assets\/atlas\/(hashed\/)?props[^/]*\.json(\?|$)/;

const ANALYTICS_HOSTS = new Set([
  'scripts.simpleanalyticscdn.com',
  'queue.simpleanalyticscdn.com',
  'simpleanalyticsbadges.com',
  'simpleanalytics.com',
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
 * @param {{ concurrent?: boolean }} [options]
 * @returns {Promise<{ browser: import('playwright-core').Browser, pid: number, stop: () => Promise<void> }>}
 */
export async function startBrowser({ concurrent = false } = {}) {
  const executablePath = CHROME_CANDIDATES.find((p) => existsSync(p));
  if (!executablePath) throw new Error('找不到 Chrome：設環境變數 E2E_CHROME 指到 Chrome／Chromium 的執行檔');
  const port = await freePort();
  const profile = mkdtempSync(path.join(tmpdir(), 'pixel-postmortem-e2e-'));
  // 跟 Playwright 啟動 Chromium 時一樣，避免其他 context 開頁面時節流遊戲動畫與計時器。
  const foreground = concurrent ? [
    '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
  ] : [];
  const child = spawn(executablePath, [
    '--headless=new', '--mute-audio', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking', ...foreground, 'about:blank',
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

/** 已安裝才跑，讓只有 Chrome 的環境也能跑完整套走查。 */
export function startWebKit() {
  return existsSync(webkit.executablePath()) ? webkit.launch() : null;
}

/**
 * 統計服務一律攔下，不連到外面：統計腳本回空的 JS；開發者房間看板讀的公開統計（simpleanalytics.com）直接中止。
 * 要看板讀到資料的路線自己再加一條精確比對網址的路由（後加的優先）。
 * @param {import('playwright-core').BrowserContext} context
 */
export function blockAnalytics(context) {
  return context.route(({ hostname }) => ANALYTICS_HOSTS.has(hostname), (route) => (new URL(route.request().url()).hostname === 'simpleanalytics.com'
    ? route.abort('blockedbyclient')
    : route.fulfill({ status: 200, contentType: 'application/javascript', body: '' })));
}

let styleWatch = false;
/**
 * 打開「樣式表有沒有趕上畫面」的檢查（`npm run e2e` 一開始就打開；量測與截圖的工具不開，頁面裡才不會多一個計時器）。
 * 入口頁用 <meta name="stylesheet"> 標出來、要用時才載的樣式表（engine/dom.js 的 ensureStylesheet）：
 * 畫面上看得到的元素符合其中一條規則、那張樣式表卻還沒載好，就是先露出了沒有樣式的畫面。
 * 頁面裡每 100 毫秒看一次，發現了用 console.error 說（每張、每條規則只說一次），所以每條路線的 noErrors 都會抓到。
 * @param {boolean} [on]
 */
export function watchStyles(on = true) {
  styleWatch = on;
}

/** 在頁面裡跑的檢查（見 watchStyles）。自己另外抓一份樣式表的文字來讀規則，網址多一個 ?style-watch，路線攔樣式表時可以放它過。 */
function styleWatchScript() {
  /** @type {Map<string, string[] | null>} 樣式表網址 → 規則的選擇器（還在抓的是 null） */
  const rules = new Map();
  const told = new Set();
  /** @param {CSSRuleList} list @param {string[]} out */
  const collect = (list, out) => {
    for (const rule of list) {
      if (rule instanceof CSSStyleRule) out.push(rule.selectorText.replace(/::[\w-]+/g, ''));
      else if ('cssRules' in rule) collect(/** @type {CSSGroupingRule} */ (rule).cssRules, out);
    }
    return out;
  };
  /** @param {string} href */
  const read = (href) => {
    rules.set(href, null);
    fetch(`${href}?style-watch`).then((res) => (res.ok ? res.text() : '')).then((text) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(text);
      rules.set(href, collect(sheet.cssRules, []));
    }).catch(() => {});
  };
  const check = () => {
    for (const mark of document.querySelectorAll('meta[name="stylesheet"]')) {
      const href = mark.getAttribute('content') ?? '';
      const link = /** @type {HTMLLinkElement | null} */ (document.querySelector(`link[rel="stylesheet"][href="${href}"]`));
      if (link?.sheet) continue;
      if (!rules.has(href)) read(href);
      for (const selector of rules.get(href) ?? []) {
        if (told.has(`${href} ${selector}`)) continue;
        try {
          if (![...document.querySelectorAll(selector)].some((node) => node.checkVisibility())) continue;
        } catch {
          continue; // 這個瀏覽器不認得的選擇器
        }
        told.add(`${href} ${selector}`);
        console.error(`[style-watch] 樣式表 ${href} 還沒載好，畫面上已經有它要管的元素：${selector}`);
      }
    }
  };
  setInterval(check, 100);
}

/**
 * 一頁遊戲。`errors` 收：未捕捉的例外、console.error、同源請求失敗（>= 400）。
 * @param {import('playwright-core').Browser} browser
 * @param {string} baseUrl
 * @param {{ mobile?: boolean, width?: number, save?: object | null, keep?: object | null, lang?: string, path?: string, query?: string,
 *   setup?: (context: import('playwright-core').BrowserContext) => Promise<void>, context?: import('playwright-core').BrowserContextOptions }} [opts]
 *   mobile：390×844 觸控（width 可以改寬度）；save：先寫進 localStorage 的存檔（null／省略＝新存檔）；
 *   keep：一起寫進 pixel-postmortem-keep（成就備份、紀念碑點的次數）；setup：開頁面之前再加路由、初始腳本或假時鐘；
 *   context：額外的 context 設定（量測與截圖用來固定時區、像素比），蓋過上面的預設。
 */
export async function openGame(browser, baseUrl, opts = {}) {
  const context = await browser.newContext({
    ...(opts.mobile
      ? { viewport: { width: opts.width ?? 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: opts.lang ?? 'zh-TW', serviceWorkers: 'block' }
      : { viewport: { width: 1280, height: 800 }, locale: opts.lang ?? 'zh-TW', serviceWorkers: 'block' }),
    ...opts.context,
  });
  try {
    await blockAnalytics(context);
    if (styleWatch) await context.addInitScript(styleWatchScript);
    await opts.setup?.(context);
    const page = await context.newPage();
    /** @type {string[]} */
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });
    page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(baseUrl)) errors.push(`${r.status()} ${r.url()}`); });
    // 只在第一次載入時寫存檔（之後重新整理要保留遊戲自己存的）
    await page.addInitScript(({ key, save, keepKey, keep }) => {
      if (sessionStorage.getItem('e2e-seeded')) return;
      sessionStorage.setItem('e2e-seeded', '1');
      if (save) localStorage.setItem(key, JSON.stringify(save)); else localStorage.removeItem(key);
      if (keep) localStorage.setItem(keepKey, JSON.stringify(keep));
    }, { key: SAVE_KEY, save: opts.save ?? null, keepKey: KEEP_KEY, keep: opts.keep ?? null });
    const query = opts.query ? `&${opts.query}` : '';
    await page.goto(`${baseUrl}${opts.path ?? '/'}?mute=1${query}`, { waitUntil: 'load' });
    // 開機完成＝標題畫面的按鈕已經填了字（HTML 一開始就有按鈕，但事件還沒接上）
    await page.waitForFunction(() => document.querySelector('#btn-start')?.textContent?.trim(), null, { timeout: 20_000 });
    return { page, context, errors };
  } catch (error) {
    await context.close().catch(() => {});
    throw error;
  }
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

// ── 遊戲狀態：路線等 `pixelRpg.state`，不等固定的毫秒 ──

/**
 * 讀一次 `pixelRpg.state`（main.js 掛的唯讀 snapshot）。
 * @param {import('playwright-core').Page} page
 * @returns {Promise<any>}
 */
export function gameState(page) {
  return page.evaluate(() => /** @type {any} */ (globalThis).pixelRpg?.state ?? null);
}

/**
 * 把 `predicate(state, arg)` 包成在頁面裡讀 `pixelRpg.state` 再呼叫它的函式（參數是 arg）。
 * @param {Function} predicate @returns {(arg: unknown) => boolean}
 */
export function statePredicate(predicate) {
  return /** @type {(arg: unknown) => boolean} */ (new Function('arg', `const state = globalThis.pixelRpg?.state; return Boolean(state) && Boolean((${predicate})(state, arg));`));
}

/**
 * 等到 `predicate(pixelRpg.state, arg)` 為真。predicate 會被轉成字串送進頁面執行，
 * 所以只能用參數與 state，不能用外面的變數；要用的值放 arg（會 JSON 序列化）。
 * @template A
 * @param {import('playwright-core').Page} page
 * @param {(state: any, arg: A) => unknown} predicate
 * @param {A} [arg]
 * @param {{ timeout?: number, polling?: number | 'raf' }} [o]
 */
export async function waitState(page, predicate, arg, { timeout = 15_000, polling = 'raf' } = {}) {
  // 傳函式不傳字串：字串會在頁面裡用 eval 執行，CSP 沒開 'unsafe-eval' 會擋下來；函式由 Playwright 從外面呼叫，不受 CSP 影響。
  await page.waitForFunction(statePredicate(predicate), arg ?? null, { timeout, polling });
}

/** 可以操作：遊戲在跑、開場與過場結束、沒有對話框與面板。 @param {import('playwright-core').Page} page */
export function waitPlayable(page, { timeout = 15_000 } = {}) {
  return waitState(page, (s) => s.running && !s.intro && !s.busy && !s.dialog && !s.sheet, null, { timeout });
}

/**
 * 世界座標 → 畫面（CSS px）座標。桌機的整數倍縮放鏡頭固定在左上角（camX = camY = 0，viewW×viewH = 640×360）；
 * 手機鏡頭跟著角色捲，看得到的範圍是 viewW×viewH。兩種都照 `pixelRpg.state.camera`／`layout` 與畫布的框換算，
 * 跟遊戲的 toWorldPoint 反過來。鏡頭會跟著角色動，所以要在點之前一刻才算。
 * @param {import('playwright-core').Page} page @param {number} x @param {number} y
 * @returns {Promise<{ x: number, y: number }>}
 */
export async function worldPointOnCanvas(page, x, y) {
  const [box, state] = await Promise.all([page.locator('#game').boundingBox(), gameState(page)]);
  if (!box) throw new Error('找不到 #game');
  if (!state?.camera || !state.layout) throw new Error('pixelRpg.state 沒有 camera／layout（遊戲還沒開始？）');
  const { camX, camY } = state.camera;
  const { viewW, viewH } = state.layout;
  return { x: box.x + (x - camX) / viewW * box.width, y: box.y + (y - camY) / viewH * box.height };
}

/**
 * 點（或觸控）世界座標。一般流程請用 clickObject（以 id 找物件）；這個留給刻意要點某個位置的檢查。
 * @param {import('playwright-core').Page} page @param {number} x @param {number} y @param {{ touch?: boolean }} [o]
 */
export async function pointAtWorld(page, x, y, { touch = false } = {}) {
  const at = await worldPointOnCanvas(page, x, y);
  if (touch) await page.touchscreen.tap(at.x, at.y); else await page.mouse.click(at.x, at.y);
}

/**
 * 圖高與場景內容的工具（test/helpers/spacing.js 會載入遊戲模組，用到時才載，免得不找物件的路線也跟著載）。
 * @returns {Promise<{ content: any, sceneObjects: (sceneId: string) => any[], tapCenter: (obj: any) => [number, number] }>}
 */
async function sceneTools() {
  const [{ content }, { sceneObjects, tapCenter }] = await Promise.all([import('../helpers/content.js'), import('../helpers/spacing.js')]);
  return { content, sceneObjects, tapCenter };
}

/** 場景內容裡的物件定義：場景檔、彩蛋、廣場的後台門、重播的物件。 @param {string} sceneId @param {string} id */
async function objectDef(sceneId, id) {
  const { content, sceneObjects } = await sceneTools();
  const scene = content.scenes[sceneId];
  if (!scene) return null;
  const list = [...sceneObjects(sceneId), ...(scene.replay?.objects ?? [])];
  return list.find((obj) => obj.id === id) ?? null;
}

/**
 * 物件的點選中心（世界座標）：有 hitRect 用框的中心，沒有就是 (x, y − 圖高／2)，跟遊戲點選用的一樣。
 * 位置用 snapshot 現在的（重播會重排），圖用場景內容的。target 可以是 id，或場景內容以外的物件（例如 devroom.js 的石板）。
 * @param {import('playwright-core').Page} page
 * @param {string | { id: string, x: number, y: number, sprite?: string, hitRect?: number[] }} target
 * @returns {Promise<[number, number]>}
 */
export async function objectPoint(page, target) {
  const state = await gameState(page);
  const id = typeof target === 'string' ? target : target.id;
  const def = typeof target === 'string' ? await objectDef(state?.scene, id) : target;
  const live = state?.objects?.find((/** @type {{ id: string }} */ obj) => obj.id === id);
  if (!def && !live) throw new Error(`場景 ${state?.scene} 找不到物件 ${id}`);
  const base = def ?? { id, x: live.x, y: live.y, sprite: 'none' };
  const dx = live ? live.x - base.x : 0;
  const dy = live ? live.y - base.y : 0;
  if (base.hitRect) {
    const [left, top, w, h] = base.hitRect;
    return [left + w / 2 + dx, top + h / 2 + dy];
  }
  const [cx, cy] = (await sceneTools()).tapCenter(base);
  return [cx + dx, cy + dy];
}

/**
 * 點（或觸控）物件的點選中心：角色走過去，到了會自動調查（門會直接走進去）。
 * @param {import('playwright-core').Page} page @param {Parameters<typeof objectPoint>[1]} target @param {{ touch?: boolean }} [o]
 */
export async function clickObject(page, target, { touch = false } = {}) {
  const [x, y] = await objectPoint(page, target);
  await waitRunnerClear(page, x, y);
  await pointAtWorld(page, x, y, { touch });
}

/**
 * 亂跑的小蟲（彩蛋）每 50 秒在場景裡跑過一次，剛開頁面的頭幾秒就在跑。點到牠或走路碰到牠會抓到、跳出對話框，
 * 把要點的東西蓋掉。所以點之前先等牠離開點的位置與角色附近（最多等 8 秒，牠跑完一趟不會更久）。
 * @param {import('playwright-core').Page} page @param {number} x @param {number} y
 */
export async function waitRunnerClear(page, x, y, { margin = 120 } = {}) {
  await page.waitForFunction(([px, py, far]) => {
    const s = /** @type {any} */ (globalThis).pixelRpg?.state;
    const runner = s?.eggs?.runner;
    if (!runner) return true;
    const away = (/** @type {number} */ ax, /** @type {number} */ ay) => Math.hypot(runner.x - ax, runner.y - ay) > far;
    return away(px, py) && (!s.pos || away(s.pos[0], s.pos[1]));
  }, [x, y, margin], { timeout: 8_000, polling: 'raf' }).catch(() => {});
}

/**
 * 等角色站定在物件旁（焦點是它、位置 100 ms 內沒變），或已經打開對話框／面板。
 * @param {import('playwright-core').Page} page @param {string} id
 */
export async function waitStandingAt(page, id, { timeout = 12_000 } = {}) {
  await page.waitForFunction((want) => {
    const g = /** @type {any} */ (globalThis);
    const s = g.pixelRpg?.state;
    if (!s) return false;
    if (s.dialog || s.sheet) return true;
    const pos = s.pos.join(',');
    const still = g.__e2eLastPos === pos;
    g.__e2eLastPos = pos;
    return s.focus === want && still;
  }, id, { timeout, polling: 100 });
}

/**
 * 以 id 調查物件：點過去；走到了還沒自動調查，就按空白鍵（觸控按「調查」）。等到對話框或面板打開才回來。
 * @param {import('playwright-core').Page} page @param {Parameters<typeof objectPoint>[1]} target
 * @param {{ touch?: boolean, timeout?: number }} [o]
 */
export async function investigateObject(page, target, { touch = false, timeout = 12_000 } = {}) {
  const id = typeof target === 'string' ? target : target.id;
  await clickObject(page, target, { touch });
  await waitStandingAt(page, id, { timeout });
  const state = await gameState(page);
  if (!state?.dialog && !state?.sheet) {
    if (touch) await page.tap('#act-btn'); else await page.keyboard.press('Space');
  }
  await waitState(page, (s) => s.dialog || s.sheet, null, { timeout });
}

/**
 * 進遊戲後跳過開場動畫（新存檔播完整版，「繼續」播短版）。開場一開始有一小段不能跳（SKIP_GRACE_MS），
 * 所以在開場還沒交還遊戲（#intro 沒有 is-leaving）時重按，直到交還；再等開場層拿掉、可以操作。
 * 觸控點開場層的中間（開場層會攔下這一下，不會傳到遊戲）。
 * @param {import('playwright-core').Page} page
 * @param {{ touch?: boolean }} [o]
 */
export async function skipIntro(page, { touch = false } = {}) {
  await waitState(page, (s) => s.running || s.intro, null, { timeout: 10_000 });
  const pending = () => page.evaluate(() => {
    const layer = document.querySelector('#intro');
    return Boolean(layer && !layer.classList.contains('is-leaving'));
  });
  const deadline = Date.now() + 10_000;
  while (await pending()) {
    if (Date.now() > deadline) throw new Error('10 秒內沒能跳過開場');
    if (touch) {
      const box = await page.locator('#intro').boundingBox();
      if (box) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    } else {
      await page.keyboard.press('Space');
    }
    await page.waitForFunction(() => !document.querySelector('#intro:not(.is-leaving)'), null, { timeout: 300 }).catch(() => {});
  }
  await waitState(page, (s) => s.running && !s.intro && !s.busy, null, { timeout: 10_000 });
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

/** 面板（#sheet）開著嗎。 */
export const sheetOpen = (page) => page.locator('#sheet').isVisible();

/**
 * 面板底下的按鈕一顆一顆按（每次都按最後一顆＝「下一頁／知道了／回廣場」），直到面板關掉；回傳按了幾次。
 * 沒有按鈕的面板按 Esc。
 */
export async function closeSheet(page, max = 12) {
  let n = 0;
  while (n < max && await sheetOpen(page)) {
    await nextSheetPage(page);
    n++;
  }
  return n;
}

/**
 * 按面板底下最後一顆按鈕（沒有按鈕就按 Esc），等面板換頁或關掉（換頁＝標題、內容或按鈕變了），
 * 再多等兩幀，讓接著打開的面板或對話框有機會出現。
 * @param {import('playwright-core').Page} page
 */
export async function nextSheetPage(page) {
  const before = await sheetContent(page);
  const buttons = page.locator('#sheet-foot:not([hidden]) button');
  if (await buttons.count()) await buttons.last().click(); else await page.keyboard.press('Escape');
  await page.waitForFunction((prev) => {
    const root = /** @type {HTMLElement | null} */ (document.querySelector('#sheet'));
    if (!root || root.hidden) return true;
    const text = (/** @type {string} */ sel) => document.querySelector(sel)?.textContent ?? '';
    return [text('#sheet-title'), text('#sheet-body'), text('#sheet-foot')].join('\u0000') !== prev;
  }, before, { timeout: 3000 }).catch(() => {});
  await nextFrames(page);
}

/** 面板的標題、內容與按鈕文字（判斷換頁用）。 @param {import('playwright-core').Page} page */
function sheetContent(page) {
  return page.evaluate(() => {
    const text = (/** @type {string} */ sel) => document.querySelector(sel)?.textContent ?? '';
    return [text('#sheet-title'), text('#sheet-body'), text('#sheet-foot')].join('\u0000');
  });
}

/** 等頁面畫兩幀。 @param {import('playwright-core').Page} page */
export function nextFrames(page, frames = 2) {
  return page.evaluate((n) => new Promise((resolve) => {
    const step = (/** @type {number} */ left) => (left ? requestAnimationFrame(() => step(left - 1)) : resolve(undefined));
    step(n);
  }), frames);
}

/** 對話框開著就按空白鍵往下，直到關掉（最多 max 次）；回傳按了幾次。 */
export async function advanceDialogue(page, max = 40) {
  let n = 0;
  while (n < max && await page.locator('#dialogue').isVisible()) {
    await page.keyboard.press('Space'); // 還沒打完字的一句先打完，打完了換下一句
    n++;
    await nextFrames(page);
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
 * 組一份最新版的存檔，給「先站在後半段」的路線用（存檔格式見 public/js/game/save.js）。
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
