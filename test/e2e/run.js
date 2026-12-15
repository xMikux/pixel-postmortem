// `npm run e2e`：用 headless Chrome 跑 routes/，另用已安裝的 WebKit 跑 webkit-smoke。
//   npm run e2e                 全部
//   npm run e2e -- --dist       建置後測試 dist/
//   npm run e2e -- plaza lobby  只跑名字含這些字的路線
// 環境變數：E2E_OUT（截圖資料夾，預設 test/e2e/out/）、E2E_BASE_URL（用現成的伺服器）、E2E_CHROME（Chrome 路徑）。
// 全部通過結束碼 0；有路線失敗就是 1。不併進 `npm test`（要開瀏覽器，慢）。
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  ROOT, check, enter, noErrors, openGame, skipIntro, startBrowser, startServer, startWebKit, waitPlayable, waitScene, watchStyles,
} from './harness.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(ROOT, process.env.E2E_OUT ?? 'test/e2e/out');
const args = process.argv.slice(2);
const filters = args.filter((arg) => arg !== '--dist');

const files = readdirSync(path.join(here, 'routes')).filter((f) => f.endsWith('.js')).sort();
/** @type {{ name: string, webkit?: boolean, run: (env: { browser: import('playwright-core').Browser, url: string, outDir: string }) => Promise<void> }[]} */
const routes = [{
  name: 'webkit-smoke',
  webkit: true,
  async run({ browser, url }) {
    const { page, context, errors } = await openGame(browser, url);
    try {
      check(await page.locator('#btn-start').isVisible(), 'WebKit 顯示標題和開始按鈕');
      await enter(page, { fresh: true });
      await skipIntro(page);
      await waitPlayable(page);
      await waitScene(page, 'lobby');
      await page.locator('#bag-btn').click();
      await page.waitForSelector('#sheet:not([hidden]) [role="dialog"]');
      check((await page.locator('#sheet-title').textContent())?.trim(), 'WebKit 顯示背包面板標題');
      noErrors(errors);
    } finally {
      await context.close();
    }
  },
}];
for (const file of files) {
  const mod = await import(pathToFileURL(path.join(here, 'routes', file)).href);
  routes.push(mod.default);
}
const selected = routes.filter((r) => !filters.length || filters.some((f) => r.name.includes(f)));
if (!selected.length) {
  console.error(`沒有符合的路線：${filters.join(' ')}（有：${routes.map((r) => r.name).join('、')}）`);
  process.exit(1);
}

// 每條路線都順便看：要用時才載的樣式表有沒有趕在畫面出現之前載好（harness.js 的 watchStyles）
watchStyles();
let failed = 0;
let skipped = 0;
const server = await startServer(args.includes('--dist') ? 'preview' : 'dev');
let chrome;
try {
  if (selected.some((route) => !route.webkit)) chrome = await startBrowser();
  console.log(`伺服器 ${server.url}（PID ${server.pid ?? '外部'}）${chrome ? `、Chrome PID ${chrome.pid}（靜音）` : ''}、截圖 ${path.relative(ROOT, outDir)}/`);
  for (const route of selected) {
    const t0 = Date.now();
    try {
      const webkit = route.webkit ? await startWebKit() : null;
      const browser = route.webkit ? webkit : chrome?.browser;
      if (!browser) {
        skipped++;
        console.log(`  – ${route.name}（略過：未安裝 Playwright WebKit，請執行 npx playwright-core install webkit）`);
        continue;
      }
      try {
        await route.run({ browser, url: server.url, outDir });
      } finally {
        await webkit?.close();
      }
      console.log(`  ✓ ${route.name}（${((Date.now() - t0) / 1000).toFixed(1)} 秒）`);
    } catch (error) {
      failed++;
      console.log(`  ✗ ${route.name}（${((Date.now() - t0) / 1000).toFixed(1)} 秒）\n${String(error?.stack ?? error).split('\n').map((l) => `      ${l}`).join('\n')}`);
    }
  }
} finally {
  await chrome?.stop();
  await server.stop();
}
const passed = selected.length - failed - skipped;
console.log(skipped ? `${passed} 條路線通過、${failed} 條失敗、${skipped} 條略過`
  : failed ? `${failed} 條路線失敗` : `${passed} 條路線全部通過`);
process.exit(failed ? 1 : 0);
