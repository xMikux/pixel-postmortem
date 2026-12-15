// @ts-check
/* global document:readonly */
// 第一次造訪要下載多少：`node scripts/first-load.mjs` 先建置、開 dist/，用沒有快取的 headless Chrome 量三個時間點
// 已經下載完的請求數與位元組：
//   1. 「開始」可以按：標題畫面的按鈕填好字（開機完成）。
//   2. 標題靜下來：停在標題畫面、500 ms 沒有新的請求（含閒置時先載的圖）。
//   3. 按了就進遊戲：「開始」一能按就按，到遊戲畫面出現（開場動畫開始）。
// 只算同一個網站的請求（統計腳本被 e2e 的工具攔下，不算）。兩個數字：
//   - 傳輸：伺服器實際送的位元組（本機的 wrangler 送什麼算什麼）。
//   - gzip：文字類（html、js、css、json、svg）照 gzip -9 壓過的大小，圖與字型照原樣；正式網站會壓縮，用這個數字比。
// 發行版另外列出 dist/js 與 dist/bundle 的每個檔（程式與內容合成檔）：多大、是第一次造訪就下載，還是進某個場景前才載。
// `--dev` 量 public/（不建置）；`--json <檔>` 另存每個請求的明細。
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { openGame, ROOT, startBrowser, startServer } from '../test/e2e/harness.js';

const TEXT = /\.(html|js|css|json|svg)$|\/$/;

/** @typedef {{ url: string, type: string, transfer: number, gzip: number }} Entry */

/**
 * 開一頁（沒有快取、沒有存檔），記下每個下載完的同站請求。
 * @param {import('playwright-core').Browser} browser @param {string} base
 */
async function openCold(browser, base) {
  /** @type {Entry[]} */
  const done = [];
  let started = 0;
  /** @type {Promise<void>[]} */
  const reading = [];
  const { page, context } = await openGame(browser, base, {
    async setup(ctx) {
      ctx.on('request', (request) => { if (request.url().startsWith(base)) started += 1; });
      ctx.on('requestfinished', (request) => {
        if (!request.url().startsWith(base)) return;
        reading.push((async () => {
          const response = await request.response();
          const [sizes, body] = await Promise.all([request.sizes(), response?.body().catch(() => Buffer.alloc(0))]);
          const url = request.url().slice(base.length).replace(/\?.*$/, '');
          const bytes = body ?? Buffer.alloc(0);
          done.push({ url, type: request.resourceType(), transfer: sizes.responseBodySize, gzip: TEXT.test(url) ? gzipSync(bytes, { level: 9 }).length : bytes.length });
        })().catch(() => {}));
      });
    },
  });
  /** 到現在為止下載完的。 */
  const snapshot = async () => {
    await Promise.all(reading);
    return [...done];
  };
  /** 500 ms 沒有新的請求、也沒有還在跑的。 */
  const quiet = async () => {
    for (let last = -1, since = Date.now(); ;) {
      await new Promise((resolve) => { setTimeout(resolve, 50); });
      await Promise.all(reading);
      if (started !== last || done.length < started) {
        last = started;
        since = Date.now();
      } else if (Date.now() - since >= 500) return;
    }
  };
  return { page, context, snapshot, quiet };
}

/** @param {Entry[]} list */
const total = (list) => ({
  requests: list.length,
  transfer: list.reduce((sum, e) => sum + e.transfer, 0),
  gzip: list.reduce((sum, e) => sum + e.gzip, 0),
});

/** @param {number} bytes */
const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;

/**
 * 發行版的程式與內容合成檔（dist/js、dist/bundle）：每個檔多大，第一次造訪有沒有下載。
 * @param {Set<string>} loaded 第一次造訪下載過的網址（路徑）
 */
function bundledFiles(loaded) {
  return ['js', 'bundle'].flatMap((folder) => readdirSync(path.join(ROOT, 'dist', folder)).sort().map((name) => {
    const bytes = readFileSync(path.join(ROOT, 'dist', folder, name));
    const url = `/${folder}/${name}`;
    return { url, bytes: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length, first: loaded.has(url) };
  }));
}

const args = process.argv.slice(2);
const jsonAt = args.indexOf('--json');
const server = await startServer(args.includes('--dev') ? 'dev' : 'preview');
const chrome = await startBrowser();
/** @type {Record<string, Entry[]>} */
const marks = {};
try {
  // 第一趟：停在標題畫面
  const first = await openCold(chrome.browser, server.url);
  marks['「開始」可以按'] = await first.snapshot();
  await first.quiet();
  marks['標題靜下來'] = await first.snapshot();
  await first.context.close();
  // 第二趟：一能按就按「開始」
  const second = await openCold(chrome.browser, server.url);
  await second.page.click('#btn-start');
  await second.page.waitForSelector('#app:not([hidden])', { timeout: 30_000 });
  marks['按了就進遊戲'] = await second.snapshot();
  await second.page.evaluate(() => document.title); // 頁面還活著
  await second.context.close();
} finally {
  await chrome.stop();
  await server.stop();
}

console.log(`第一次造訪（${args.includes('--dev') ? 'public/' : 'dist/'}，沒有快取）`);
console.log('| 時間點 | 請求 | 傳輸 | gzip 後 |');
console.log('|---|---:|---:|---:|');
for (const [name, list] of Object.entries(marks)) {
  const sum = total(list);
  console.log(`| ${name} | ${sum.requests} | ${kb(sum.transfer)} | ${kb(sum.gzip)} |`);
}
const types = [...new Set(Object.values(marks).flat().map((e) => e.type))].sort();
console.log('\n各類請求數／gzip 後大小：');
for (const [name, list] of Object.entries(marks)) {
  const parts = types.map((type) => {
    const sum = total(list.filter((e) => e.type === type));
    return sum.requests ? `${type} ${sum.requests}／${kb(sum.gzip)}` : '';
  }).filter(Boolean);
  console.log(`  ${name}：${parts.join('、')}`);
}
if (!args.includes('--dev')) {
  const files = bundledFiles(new Set(Object.values(marks).flat().map((e) => e.url)));
  console.log('\n程式與內容合成檔（dist/js、dist/bundle）：');
  console.log('| 檔 | 位元組 | gzip 後 | 什麼時候下載 |');
  console.log('|---|---:|---:|---|');
  for (const file of files) console.log(`| ${file.url} | ${file.bytes.toLocaleString('en-US')} | ${kb(file.gzip)} | ${file.first ? '第一次造訪' : '進場景前才載'} |`);
  for (const first of [true, false]) {
    const list = files.filter((file) => file.first === first);
    console.log(`  ${first ? '第一次造訪' : '進場景前才載'}：${list.length} 個檔、gzip 後 ${kb(list.reduce((sum, file) => sum + file.gzip, 0))}`);
  }
}
if (jsonAt >= 0 && args[jsonAt + 1]) {
  const file = path.resolve(process.env.INIT_CWD ?? process.cwd(), args[jsonAt + 1]);
  writeFileSync(file, `${JSON.stringify(marks, null, 2)}\n`);
  console.log(`\n明細：${file}`);
}
