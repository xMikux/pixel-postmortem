// @ts-check
// 遊戲畫面上可能出現的字元：內容檔與字典的字串、兩個 HTML 的文字、CSS 的 content、打包後程式裡的字串。
// scripts/game-font.sh 用它把完整字型分成「遊戲用到的字」與「其他」兩段；test/content/game-font.test.js 用它檢查分段字型沒有缺字。
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = join(root, 'public');

/** @param {string} dir @param {RegExp} pattern */
function files(dir, pattern) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((file) => file.isFile())
    .map((file) => relative(source, join(file.parentPath, file.name)).split(sep).join('/'))
    .filter((file) => pattern.test(file))
    .sort();
}

/** @param {string} text @param {Set<string>} out 不收換行之類的控制字元 */
function collectText(text, out) {
  for (const ch of text) if (/** @type {number} */ (ch.codePointAt(0)) >= 0x20) out.add(ch);
}

/** @param {unknown} value @param {Set<string>} out */
function collectStrings(value, out) {
  if (typeof value === 'string') collectText(value, out);
  else if (Array.isArray(value)) for (const item of value) collectStrings(item, out);
  else if (value && typeof value === 'object') for (const item of Object.values(value)) collectStrings(item, out);
}

/** 內容檔與字典（不含 schema）裡所有字串值的字元。 */
export function contentChars() {
  /** @type {Set<string>} */
  const chars = new Set();
  for (const file of files(join(source, 'content'), /^content\/(?!schema\/).+\.json$/)) {
    collectStrings(JSON.parse(readFileSync(join(source, file), 'utf8')), chars);
  }
  return chars;
}

/** 遊戲用得到的所有字元（含可列印的 ASCII），照字元碼排序。 */
export async function gameChars() {
  const chars = contentChars();
  for (let code = 0x20; code < 0x7f; code++) chars.add(String.fromCharCode(code));
  for (const file of ['index.html', '404.html']) {
    collectText(readFileSync(join(source, file), 'utf8').replace(/<!--[\s\S]*?-->/g, ''), chars);
  }
  for (const file of files(join(source, 'css'), /\.css$/)) {
    collectText(readFileSync(join(source, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''), chars);
  }
  // 打包、壓縮過的程式沒有註解，留下來的非 ASCII 字元都在字串裡。
  const { outputFiles } = await build({
    absWorkingDir: source, entryPoints: ['js/main.js'], bundle: true, minify: true, charset: 'utf8',
    legalComments: 'none', format: 'esm', write: false, logLevel: 'silent',
    define: { __BUILD__: 'undefined', __ASSETS__: 'undefined', __CONTENT__: 'undefined' },
  });
  collectText(outputFiles[0].text, chars);
  return [...chars].sort((a, b) => /** @type {number} */ (a.codePointAt(0)) - /** @type {number} */ (b.codePointAt(0)));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.stdout.write((await gameChars()).join(''));
}
