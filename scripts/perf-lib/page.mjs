// @ts-check
/* global document:readonly */
// 量測（scripts/perf.mjs）與截圖（scripts/shots.mjs）共用：開一頁遊戲、固定環境，再用同一套「驅動」走到要的場景。
//
// 驅動有兩種，場景的步驟（scenes.mjs）只寫一次：
// - 真時鐘（量測用）：等待就是真的等，條件用 e2e 的 waitState。
// - 假時鐘（截圖用）：Playwright 的 clock 換掉 Date、performance.now、setTimeout、setInterval、requestAnimationFrame；
//   開機完成後暫停，之後所有時間都由 runFor 一段一段推進，所以同樣的步驟每次都停在同一幀。
/** @import { Browser, BrowserContext, Page } from 'playwright-core' */
import { openGame } from '../../test/e2e/harness.js';

/** 固定的環境：桌機 1280×800、像素比 1、台北時區、沒有減少動態。 */
export const CONTEXT = /** @type {const} */ ({
  viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, timezoneId: 'Asia/Taipei', reducedMotion: 'no-preference', colorScheme: 'dark',
});

/**
 * 頁面一開始就換掉 Math.random（mulberry32，固定種子），`__perfSeed(n)` 可以重設種子。
 * 遊戲本身會用 Math.random（粒子、扭蛋、小房間），截圖要每次一樣；量測也用同一串亂數，少一個變因。
 */
export function seededRandomScript() {
  let s = 0x2f6b3c1d;
  Math.random = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  /** @type {any} */ (globalThis).__perfSeed = (/** @type {number} */ n) => { s = n | 0; };
}

/**
 * @typedef {object} Driver
 * @property {Page} page
 * @property {boolean} fake 假時鐘嗎
 * @property {(predicate: (state: any, arg: any) => unknown, arg?: any, timeout?: number) => Promise<void>} until 等到 pixelRpg.state 符合
 * @property {(ms: number) => Promise<void>} wait 等（假時鐘就是往前推）
 * @property {(key: string) => Promise<void>} press
 * @property {(selector: string) => Promise<void>} click
 * @property {(x: number, y: number) => Promise<void>} clickWorld 點世界座標
 * @property {() => Promise<any>} state
 */

/** @param {Page} page @returns {Promise<any>} */
const readState = (page) => page.evaluate(() => {
  const p = /** @type {any} */ (globalThis).__perf;
  const get = () => /** @type {any} */ (globalThis).pixelRpg?.state ?? null;
  return p?.uncounted ? p.uncounted(get) : get();
});

/**
 * @param {Page} page @param {(state: any, arg: any) => unknown} predicate @param {any} arg
 * @returns {Promise<boolean>}
 */
function check(page, predicate, arg) {
  const expression = `(() => { const state = globalThis.pixelRpg?.state; return Boolean(state) && Boolean((${predicate})(state, ${JSON.stringify(arg ?? null)})); })()`;
  return page.evaluate(expression);
}

/**
 * 圖是分批載的（進遊戲、換場景、閒置時才下載），下載花的是真的時間。等到沒有圖在載才回來（用真的時間等，不推假時鐘）；
 * 回傳剛才是不是真的等過。假時鐘只在這之後才往前推，所以遊戲裡每件事發生在哪個假時間，跟圖下載得快慢無關。
 * @param {Page} page @param {number} [timeout]
 */
export async function assetsIdle(page, timeout = 30_000) {
  const deadline = Date.now() + timeout;
  let waited = false;
  while ((await readState(page))?.loading) {
    waited = true;
    if (Date.now() > deadline) throw new Error(`${timeout} ms 過了圖還沒載完（pixelRpg.state.loading）`);
    await new Promise((resolve) => { setTimeout(resolve, 10); });
  }
  return waited;
}

/** @param {Page} page @param {BrowserContext} context @param {boolean} fake @returns {Driver} */
export function createDriver(page, context, fake) {
  const STEP = 50;
  return {
    page,
    fake,
    async until(predicate, arg, timeout = 15_000) {
      if (!fake) {
        await page.waitForFunction(`(() => { const state = globalThis.pixelRpg?.state; return Boolean(state) && Boolean((${predicate})(state, ${JSON.stringify(arg ?? null)})); })()`,
          null, { timeout, polling: 100 });
        return;
      }
      for (let t = 0; t <= timeout; t += STEP) {
        if (await check(page, predicate, arg)) return;
        // 在等圖：圖到了先再看一次條件，不推時鐘（換場景的過場是圖到齊才開始的）
        if (await assetsIdle(page)) continue;
        await context.clock.runFor(STEP);
      }
      throw new Error(`假時鐘推了 ${timeout} ms 條件還不成立：${predicate}`);
    },
    async wait(ms) {
      if (!fake) {
        await page.waitForTimeout(ms);
        return;
      }
      await assetsIdle(page);
      await context.clock.runFor(ms);
      await assetsIdle(page);
    },
    press: (key) => page.keyboard.press(key),
    click: (selector) => page.click(selector),
    async clickWorld(x, y) {
      const [box, view] = await Promise.all([
        page.locator('#game').boundingBox(),
        page.evaluate(() => {
          const p = /** @type {any} */ (globalThis).__perf;
          const get = () => {
            const s = /** @type {any} */ (globalThis).pixelRpg?.state;
            return s?.camera && s?.layout ? { camX: s.camera.camX, camY: s.camera.camY, viewW: s.layout.viewW, viewH: s.layout.viewH } : null;
          };
          return p?.uncounted ? p.uncounted(get) : get();
        }),
      ]);
      if (!box) throw new Error('找不到 #game');
      if (!view) throw new Error('pixelRpg.state 沒有 camera／layout（遊戲還沒開始？）');
      await page.mouse.click(box.x + (x - view.camX) / view.viewW * box.width, box.y + (y - view.camY) / view.viewH * box.height);
    },
    state: () => readState(page),
  };
}

/**
 * 開一頁遊戲（e2e 的 openGame：攔統計、靜音、寫入存檔），停在標題畫面、字型與資源都載完。
 * clock 有給就裝假時鐘，開機完成後暫停在 clock + 10 秒。
 * @param {Browser} browser @param {string} url
 * @param {{ save?: object | null, keep?: object | null, query?: string, lang?: string, clock?: number,
 *   init?: (context: BrowserContext) => Promise<void> }} opts
 */
export async function openScene(browser, url, opts) {
  const fake = opts.clock !== undefined;
  const { page, context, errors } = await openGame(browser, url, {
    save: opts.save ?? null, keep: opts.keep ?? null, lang: opts.lang, query: opts.query, context: { ...CONTEXT },
    async setup(ctx) {
      await ctx.addInitScript(seededRandomScript);
      await opts.init?.(ctx);
      if (fake) await ctx.clock.install({ time: opts.clock });
    },
  });
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  if (fake) await context.clock.pauseAt(/** @type {number} */ (opts.clock) + 10_000);
  return { page, context, errors, driver: createDriver(page, context, fake) };
}

/** 標題畫面按「繼續」，跳過開場，直到可以操作。 @param {Driver} d */
export async function enterGame(d) {
  await d.page.evaluate(() => /** @type {any} */ (globalThis).__perfSeed?.(12345));
  const useContinue = await d.page.locator('#btn-continue').isVisible();
  await d.click(useContinue ? '#btn-continue' : '#btn-start');
  // 開場與第一個場景的圖這時才載：等它們到了再往下（假時鐘不動，遊戲開始的那一刻就跟圖早就載好時一樣）
  await assetsIdle(d.page);
  for (let i = 0; i < 200; i++) {
    const s = await d.state();
    if (s?.running && !s.intro && !s.busy) return;
    const pending = await d.page.evaluate(() => Boolean(document.querySelector('#intro:not(.is-leaving)')));
    if (pending) await d.press('Space');
    await d.wait(100);
  }
  throw new Error('進不了遊戲（開場或過場沒有結束）');
}

/** 把進場的對話都按掉，直到 1.5 秒內沒有新的對話框。 @param {Driver} d */
export async function settle(d) {
  for (let round = 0; round < 6; round++) {
    await d.wait(1500);
    const s = await d.state();
    if (!s?.dialog && !s?.busy) return;
    for (let i = 0; i < 60 && (await d.state())?.dialog; i++) {
      await d.press('Space');
      await d.wait(80);
    }
  }
}
