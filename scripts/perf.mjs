// @ts-check
/* global document:readonly */
// Z1 量測：`npm run perf -- [場景…] [--runs N] [--out 檔] [--against 檔] [--dist]`
//
// 開真的遊戲（e2e 的伺服器與 headless Chrome），每個場景跑 N 輪（預設 3），每輪：
//   開頁面、寫存檔 → 走到場景（scenes.mjs）→ 暖身 1 秒 →
//   第一段（時間）：只開探針（probe.mjs），量每幀 JS 時間、每秒 rAF 次數、localStorage 讀寫；
//   第二段（配置）：再開取樣配置分析器與 GC 追蹤（heap.mjs），量每幀配置量、GC。兩段分開，分析器的負擔不會算進幀時間。
// 印出各指標的中位數與多輪之間的變動幅度，寫一份 JSON（預設 test/perf/out/latest.json；基準在 test/perf/baseline.json）。
// --against 檔：再印一張「新 / 舊（差 %）」的對照表，差距在變動幅度之內的標 ~。
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, startBrowser, startServer } from '../test/e2e/harness.js';
import { openScene } from './perf-lib/page.mjs';
import { LOBBY_WALK, SCENES } from './perf-lib/scenes.mjs';
import { probeScript } from './perf-lib/probe.mjs';
import { startGcTrace, startHeap, stopGcTrace, stopHeap } from './perf-lib/heap.mjs';
import { formatAgainst, formatTables, frameStats, median, summarize } from './perf-lib/stats.mjs';
/** @import { Browser, BrowserContext, Page } from 'playwright-core' */
/** @import { Driver } from './perf-lib/page.mjs' */
/** @import { RunMetrics } from './perf-lib/stats.mjs' */

/**
 * @typedef {object} Scenario
 * @property {string} id
 * @property {string} scene SCENES 的鍵
 * @property {number} seconds 第一段（時間）多長
 * @property {number} [allocSeconds] 第二段（配置）多長，預設跟 seconds 一樣
 * @property {string} [what] 覆寫場景的說明
 * @property {(page: Page, d: Driver, ms: number) => Promise<boolean | void>} [during] 量測期間做什麼（預設什麼都不做）；回傳 true 表示分頁在背景
 */

/** @type {Scenario[]} */
const SCENARIOS = [
  { id: 'title', scene: 'title', seconds: 10 },
  { id: 'lobby-idle', scene: 'lobby', seconds: 10 },
  { id: 'lobby-walk', scene: 'lobby', seconds: 10, what: '大廳，點地面在兩點之間來回走（world.js 的直線檢查與尋路）', during: walkBackAndForth },
  { id: 'lobby-hidden', scene: 'lobby', seconds: 10, what: '大廳，分頁在背景（模擬：visibilityState 換成 hidden，瀏覽器照樣給 rAF）', during: hideTab },
  { id: 'lobby-map', scene: 'lobby-map', seconds: 10 },
  { id: 'plaza-lantern', scene: 'plaza-lantern', seconds: 10 },
  { id: 'devroom', scene: 'devroom', seconds: 10 },
  { id: 'replay', scene: 'replay', seconds: 10 },
  { id: 'plaza-late-60s', scene: 'plaza-late', seconds: 60, allocSeconds: 15 },
];

/** 只回傳走路迴圈需要的座標與對話／面板狀態，並用 __perf.uncounted 排除 snapshot 引起的 localStorage 讀取。 @param {Page} page */
const readWalkStatus = (page) => page.evaluate(() => {
  const p = /** @type {any} */ (globalThis).__perf;
  const get = () => {
    const s = /** @type {any} */ (globalThis).pixelRpg?.state;
    return s ? { x: s.pos[0], y: s.pos[1], dialog: Boolean(s.dialog), sheet: Boolean(s.sheet) } : null;
  };
  return p?.uncounted ? p.uncounted(get) : get();
});

/** 在 LOBBY_WALK 兩點之間來回點，直到時間到。 @param {Page} page @param {Driver} d @param {number} ms */
async function walkBackAndForth(page, d, ms) {
  const end = Date.now() + ms;
  let i = 0;
  while (Date.now() < end) {
    const [x, y] = LOBBY_WALK[i++ % 2];
    await d.clickWorld(x, y);
    const stop = Math.min(end, Date.now() + 6000);
    let openedDialog = false;
    while (Date.now() < stop) {
      await page.waitForTimeout(200);
      const s = await readWalkStatus(page);
      if (!s) break;
      if (s.dialog) { openedDialog = true; break; }
      if (Math.hypot(s.x - x, s.y - y) < 3 || s.sheet) break;
    }
    if (openedDialog) throw new Error('來回走時點到物件，打開了對話框：換 LOBBY_WALK 的點');
  }
}

/**
 * 讓遊戲以為分頁在背景：headless Chrome 的分頁永遠是 visible（開另一頁蓋過去、把視窗縮小都不會變），
 * 所以在頁面裡把 document.visibilityState／hidden 換成 hidden，發一次 visibilitychange；時間到再換回來。
 * 瀏覽器照樣每秒給 60 次 rAF，量到的 rAF/s 是「遊戲自己還要不要畫」：迴圈有停的話會是 0。
 * @param {Page} page @param {Driver} _d @param {number} ms
 */
async function hideTab(page, _d, ms) {
  const set = (/** @type {boolean} */ hidden) => page.evaluate((h) => {
    for (const [prop, value] of /** @type {const} */ ([['visibilityState', h ? 'hidden' : 'visible'], ['hidden', h]])) {
      Object.defineProperty(document, prop, { configurable: true, get: () => value });
    }
    document.dispatchEvent(new Event('visibilitychange'));
    return document.visibilityState === 'hidden';
  }, hidden);
  const hidden = await set(true);
  await page.waitForTimeout(ms);
  await set(false);
  return hidden;
}

/** @param {Scenario} sc @param {Page} page @param {Driver} d @param {number} ms */
async function measure(sc, page, d, ms) {
  await page.evaluate(() => /** @type {any} */ (globalThis).__perf.start());
  const hidden = sc.during ? await sc.during(page, d, ms) : await page.waitForTimeout(ms);
  const raw = await page.evaluate(() => /** @type {any} */ (globalThis).__perf.stop());
  // 量完時遊戲在哪裡：確認場景沒有中途結束（例如重播輸了、面板關了）
  const s = await d.state();
  const end = s && { scene: s.scene, replay: s.replay?.status ?? null, sheet: s.sheet ?? null, dialog: Boolean(s.dialog) };
  return { raw, hidden: hidden === true, end };
}

/**
 * 跑一輪。
 * @param {Browser} browser @param {string} url @param {Scenario} sc
 * @returns {Promise<{ metrics: RunMetrics, keys: Record<string, { get: number, set: number, remove: number }>, sites: Record<string, number>, gc: object, end: object, errors: string[] }>}
 */
async function runOnce(browser, url, sc) {
  const scene = SCENES[sc.scene];
  const { page, context, errors, driver } = await openScene(browser, url, {
    save: scene.save, keep: scene.keep, query: scene.query, init: async (ctx) => { await ctx.addInitScript(probeScript); },
  });
  try {
    await scene.reach?.(driver);
    await page.waitForTimeout(1000);
    const timing = await measure(sc, page, driver, sc.seconds * 1000);
    const cdp = await context.newCDPSession(page);
    await startHeap(cdp);
    await startGcTrace(browser, page);
    const alloc = await measure(sc, page, driver, (sc.allocSeconds ?? sc.seconds) * 1000);
    const heap = await stopHeap(cdp, url);
    const gc = await stopGcTrace(browser, url);
    await cdp.detach();
    const f = frameStats(timing.raw.frames);
    const minutes = timing.raw.wallMs / 60_000;
    const allocMinutes = alloc.raw.wallMs / 60_000;
    /** @type {Record<string, { get: number, set: number, remove: number }>} */
    const keys = timing.raw.keys;
    const total = (/** @type {'get' | 'set' | 'remove'} */ k) => Object.values(keys).reduce((s, row) => s + row[k], 0);
    const allocFrames = alloc.raw.frames.length / 2;
    return {
      metrics: {
        frames: f.frames, frameMean: f.mean, frameP50: f.p50, frameP95: f.p95, frameMax: f.max,
        rafPerSec: timing.raw.cbs / (timing.raw.wallMs / 1000),
        allocKBPerFrame: allocFrames ? heap.bytes / allocFrames / 1024 : 0,
        gcPerMin: gc.count / allocMinutes, gcMsPerMin: gc.ms / allocMinutes,
        getPerMin: total('get') / minutes, setPerMin: total('set') / minutes, removePerMin: total('remove') / minutes,
        ...(sc.during === hideTab ? { hidden: timing.hidden } : {}),
      },
      keys: Object.fromEntries(Object.entries(keys).map(([k, row]) => [k, { get: row.get / minutes, set: row.set / minutes, remove: row.remove / minutes }])),
      sites: Object.fromEntries(Object.entries(heap.sites).map(([k, bytes]) => [k, allocFrames ? bytes / allocFrames : 0])),
      gc: { ...gc, seconds: alloc.raw.wallMs / 1000, allocBytes: heap.bytes, allocFrames },
      end: { timing: timing.end, alloc: alloc.end },
      errors,
    };
  } finally {
    await context.close();
  }
}

/** 多輪的分鍵讀寫次數取中位數。 @param {Record<string, { get: number, set: number, remove: number }>[]} runs */
function keysMedian(runs) {
  const names = [...new Set(runs.flatMap((r) => Object.keys(r)))].sort();
  return Object.fromEntries(names.map((k) => [k, {
    getPerMin: median(runs.map((r) => r[k]?.get ?? 0)),
    setPerMin: median(runs.map((r) => r[k]?.set ?? 0)),
    removePerMin: median(runs.map((r) => r[k]?.remove ?? 0)),
  }]));
}

/** 配置最多的呼叫位置（每幀位元組，多輪平均）。 @param {Record<string, number>[]} runs */
function topSites(runs, n = 12) {
  /** @type {Record<string, number>} */
  const sum = {};
  for (const r of runs) for (const [k, v] of Object.entries(r)) sum[k] = (sum[k] ?? 0) + v / runs.length;
  return Object.entries(sum).sort((a, b) => b[1] - a[1]).slice(0, n).map(([site, bytes]) => ({ site, bytesPerFrame: Math.round(bytes) }));
}

function environment() {
  const git = (/** @type {string[]} */ args) => {
    try { return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { return ''; }
  };
  return {
    commit: git(['rev-parse', '--short', 'HEAD']), dirty: git(['status', '--porcelain', '--', 'public']) !== '',
    os: `${os.type()} ${os.release()} ${os.arch()}`, cpu: os.cpus()[0]?.model ?? '', cores: os.cpus().length, node: process.version,
  };
}

/** @param {string[]} argv */
function parseArgs(argv) {
  const args = [...argv];
  const take = (/** @type {string} */ name) => {
    const i = args.indexOf(name);
    return i < 0 ? undefined : args.splice(i, 2)[1];
  };
  const runs = Number(take('--runs') ?? 3);
  const out = take('--out');
  const against = take('--against');
  const dist = args.includes('--dist');
  const filters = args.filter((a) => a !== '--dist');
  const base = process.env.INIT_CWD ?? process.cwd();
  return {
    runs, dist, filters,
    out: path.resolve(out ? path.resolve(base, out) : path.join(ROOT, 'test/perf/out/latest.json')),
    against: against ? path.resolve(base, against) : undefined,
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const selected = SCENARIOS.filter((s) => !opts.filters.length || opts.filters.some((f) => s.id.includes(f)));
  if (!selected.length || !(opts.runs >= 1)) {
    console.error(`用法：npm run perf -- [場景…] [--runs N] [--out 檔] [--against 檔] [--dist]\n場景：${SCENARIOS.map((s) => s.id).join(' ')}`);
    return 2;
  }
  const server = await startServer(opts.dist ? 'preview' : 'dev');
  const chrome = await startBrowser();
  const results = [];
  try {
    console.log(`Chrome ${chrome.browser.version()}，每個場景 ${opts.runs} 輪`);
    for (const sc of selected) {
      const runs = [];
      for (let r = 0; r < opts.runs; r++) {
        const t0 = Date.now();
        runs.push(await runOnce(chrome.browser, server.url, sc));
        const m = runs.at(-1)?.metrics;
        console.log(`  ${sc.id} 第 ${r + 1} 輪（${((Date.now() - t0) / 1000).toFixed(0)} 秒）：幀平均 ${m?.frameMean.toFixed(3)} ms、${m?.allocKBPerFrame.toFixed(1)} KB/幀、get ${m?.getPerMin.toFixed(0)}/分、set ${m?.setPerMin.toFixed(0)}/分`);
        const errors = runs.at(-1)?.errors ?? [];
        if (errors.length) console.log(`    頁面錯誤：\n      ${errors.join('\n      ')}`);
      }
      results.push({
        id: sc.id, what: sc.what ?? SCENES[sc.scene].what, seconds: sc.seconds, allocSeconds: sc.allocSeconds ?? sc.seconds,
        summary: summarize(runs.map((r) => r.metrics)),
        storageKeys: keysMedian(runs.map((r) => r.keys)),
        topAlloc: topSites(runs.map((r) => r.sites)),
        runs: runs.map((r) => ({ ...r.metrics, gc: r.gc, end: r.end, errors: r.errors.length })),
      });
    }
    const report = {
      date: new Date().toISOString(), chrome: chrome.browser.version(), runsPerScenario: opts.runs, target: opts.dist ? 'dist' : 'public', ...environment(),
      scenarios: Object.fromEntries(results.map((r) => [r.id, r])),
    };
    mkdirSync(path.dirname(opts.out), { recursive: true });
    writeFileSync(opts.out, `${JSON.stringify(report, null, 1)}\n`);
    console.log(`\n${formatTables(results)}\n`);
    if (opts.against) {
      const before = JSON.parse(readFileSync(opts.against, 'utf8')).scenarios;
      console.log(`對照 ${path.relative(ROOT, opts.against)}（新 / 差 %，~ ＝ 在變動幅度之內）：\n${formatAgainst(results, before)}\n`);
    }
    console.log(`寫入 ${path.relative(process.env.INIT_CWD ?? ROOT, opts.out)}`);
  } finally {
    await chrome.stop();
    await server.stop();
  }
  return 0;
}

process.exitCode = await main();
