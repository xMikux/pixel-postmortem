// @ts-check
/* global document:readonly, getComputedStyle:readonly */
// Z2 截圖比對：`npm run shots -- capture <資料夾> [場景…]` 截一組固定的畫面；`npm run shots -- compare <資料夾A> <資料夾B>` 逐像素比對。
//
// 截圖要「同一份程式每次都一樣」：
// - 時間：Playwright 的假時鐘（Date、performance.now、setTimeout、setInterval、requestAnimationFrame 都是假的）。
//   開機完成後暫停，之後只用 runFor 一段一段推進，所以每個場景都停在同一幀。
// - 亂數：Math.random 換成固定種子的 mulberry32，進遊戲前再重設一次種子（page.mjs）。
// - 畫面：1280×800、像素比 1、台北時區、沒有減少動態；等 document.fonts.ready 與網路閒置才開始。
// - CSS 動畫與轉場不跟假時鐘走：截整頁時用 animations: 'disabled'（有限的直接跳到結尾、無限的回到起點）。
// 每個場景存「每一張看得到的畫布」（<場景>.<畫布 id>.png，畫布原始像素）與整頁（<場景>.page.png，含 DOM 的對話框、HUD、面板）。
//
// compare：兩個資料夾的同名 PNG 逐像素比，印出每張不同的像素數，不同的寫差異圖到 <資料夾B>-diff/（或 --diff <資料夾>），
// 有任何不同或缺圖就結束碼 1。--tolerance N：每個通道差超過 N 才算不同（預設 0）。
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, startBrowser, startServer } from '../test/e2e/harness.js';
import { openScene } from './perf-lib/page.mjs';
import { DAY, SCENES } from './perf-lib/scenes.mjs';
import { diffPixels, readRgba, writeDiff } from './perf-lib/image-diff.mjs';

/** 印路徑：在下指令的目錄底下就印相對路徑，不然印絕對路徑。 @param {string} p */
const show = (p) => {
  const rel = path.relative(process.env.INIT_CWD ?? process.cwd(), p);
  return rel && !rel.startsWith('..') ? rel : p;
};

/** 要截的畫面：場景、走到之後再等幾毫秒（假時鐘）。 */
const SHOTS = /** @type {const} */ ([
  { scene: 'title', after: 0 },
  { scene: 'lobby', after: 2000 },
  { scene: 'lobby-dialog', after: 2500 },
  { scene: 'lobby-map', after: 500 },
  { scene: 'lobby-bag', after: 500 },
  { scene: 'travel-map', after: 1200 },
  { scene: 'plaza-lit', after: 2000 },
  { scene: 'plaza-lit-high', after: 2000 },
  { scene: 'plaza-lantern', after: 2000 },
  { scene: 'plaza-late', after: 2000 },
  { scene: 'devroom', after: 2000 },
  { scene: 'replay', after: 1500 },
  { scene: 'replay-scan', after: 1500 },
]);

/**
 * 每一張看得到的畫布的原始像素（PNG data URL）。
 * @param {import('playwright-core').Page} page
 * @returns {Promise<{ name: string, url: string }[]>}
 */
function canvases(page) {
  return page.evaluate(() => [...document.querySelectorAll('canvas')].flatMap((c, i) => {
    const visible = c.width > 0 && c.height > 0 && c.getClientRects().length > 0 && getComputedStyle(c).visibility !== 'hidden';
    return visible ? [{ name: c.id || `canvas${i}`, url: c.toDataURL('image/png') }] : [];
  }));
}

/** @param {string} outDir @param {string[]} only */
async function capture(outDir, only) {
  const list = SHOTS.filter((s) => !only.length || only.includes(s.scene));
  if (!list.length) throw new Error(`沒有符合的場景：${only.join(' ')}（有：${SHOTS.map((s) => s.scene).join(' ')}）`);
  mkdirSync(outDir, { recursive: true });
  // 只清掉這次要截的場景的舊圖（只截幾個場景時，其他的留著）
  for (const f of readdirSync(outDir)) if (f.endsWith('.png') && list.some((shot) => f.startsWith(`${shot.scene}.`))) rmSync(path.join(outDir, f));
  const server = await startServer('dev');
  const chrome = await startBrowser();
  let failed = 0;
  try {
    for (const shot of list) {
      const scene = SCENES[shot.scene];
      // 假時鐘時燈籠時間由時鐘決定，不用網址的 ?now=
      const query = scene.query?.replace(/(^|&)now=[^&]*/, '') || undefined;
      const { page, context, errors, driver } = await openScene(chrome.browser, server.url, { save: scene.save, keep: scene.keep, query, clock: scene.clock ?? DAY });
      try {
        await scene.reach?.(driver);
        await driver.wait(shot.after);
        const files = [];
        for (const { name, url } of await canvases(page)) {
          writeFileSync(path.join(outDir, `${shot.scene}.${name}.png`), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
          files.push(`${name}.png`);
        }
        await page.screenshot({ path: path.join(outDir, `${shot.scene}.page.png`), animations: 'disabled', caret: 'hide' });
        files.push('page.png');
        if (errors.length) throw new Error(`頁面有錯誤：\n  ${errors.join('\n  ')}`);
        console.log(`  ✓ ${shot.scene}：${files.join('、')}`);
      } catch (error) {
        failed++;
        console.log(`  ✗ ${shot.scene}：${String(/** @type {Error} */ (error)?.stack ?? error)}`);
      } finally {
        await context.close();
      }
    }
  } finally {
    await chrome.stop();
    await server.stop();
  }
  console.log(failed ? `${failed} 個場景沒截成` : `${list.length} 個場景截好，放在 ${show(outDir)}/`);
  return failed ? 1 : 0;
}

/** @param {string} dirA @param {string} dirB @param {{ tolerance: number, diffDir: string }} o */
async function compare(dirA, dirB, { tolerance, diffDir }) {
  const pngs = (/** @type {string} */ dir) => readdirSync(dir).filter((f) => f.endsWith('.png')).sort();
  const a = new Set(pngs(dirA));
  const b = new Set(pngs(dirB));
  const names = [...new Set([...a, ...b])].sort();
  let bad = 0;
  rmSync(diffDir, { recursive: true, force: true });
  for (const name of names) {
    if (!a.has(name) || !b.has(name)) {
      bad++;
      console.log(`  ✗ ${name}：只有 ${a.has(name) ? 'A' : 'B'} 有`);
      continue;
    }
    const [imgA, imgB] = await Promise.all([readRgba(path.join(dirA, name)), readRgba(path.join(dirB, name))]);
    const result = diffPixels(imgA, imgB, tolerance);
    if (!result.differing) {
      console.log(`  ✓ ${name}：0 / ${result.total} 像素不同`);
      continue;
    }
    bad++;
    if (result.sizeMismatch) {
      console.log(`  ✗ ${name}：尺寸不同（${imgA.width}×${imgA.height} 對 ${imgB.width}×${imgB.height}）`);
      continue;
    }
    mkdirSync(diffDir, { recursive: true });
    const file = path.join(diffDir, name);
    await writeDiff(imgA, /** @type {Uint8Array} */ (result.mask), file);
    console.log(`  ✗ ${name}：${result.differing} / ${result.total} 像素不同（${(100 * result.differing / result.total).toFixed(3)}%），差異圖 ${show(file)}`);
  }
  console.log(bad ? `${bad} / ${names.length} 張不同或缺少（容許每通道差 ${tolerance}）` : `${names.length} 張全部相同（容許每通道差 ${tolerance}）`);
  return bad ? 1 : 0;
}

/** npm run 會把工作目錄換成 repo 根目錄；相對路徑照下指令的目錄算（INIT_CWD）。 @param {string} p */
const resolveArg = (p) => path.resolve(process.env.INIT_CWD ?? process.cwd(), p);

/** @param {string[]} argv */
async function main(argv) {
  const [cmd, ...rest] = argv;
  const flag = (/** @type {string} */ name) => {
    const i = rest.indexOf(name);
    if (i < 0) return undefined;
    const [value] = rest.splice(i, 2).slice(1);
    return value;
  };
  if (cmd === 'capture' && rest[0]) return capture(resolveArg(rest[0]), rest.slice(1));
  if (cmd === 'compare') {
    const tolerance = Number(flag('--tolerance') ?? 0);
    const diffDir = flag('--diff');
    if (rest.length === 2 && Number.isFinite(tolerance) && tolerance >= 0) {
      const [dirA, dirB] = rest.map(resolveArg);
      return compare(dirA, dirB, { tolerance, diffDir: diffDir ? resolveArg(diffDir) : `${dirB}-diff` });
    }
  }
  console.error([
    '用法：',
    '  npm run shots -- capture <資料夾> [場景…]          截圖（場景：' + SHOTS.map((s) => s.scene).join(' ') + '）',
    '  npm run shots -- compare <資料夾A> <資料夾B> [--tolerance N] [--diff <資料夾>]',
    `（相對路徑照下指令的目錄算；repo 在 ${ROOT}）`,
  ].join('\n'));
  return 2;
}

process.exitCode = await main(process.argv.slice(2));
