// @ts-check
// 程式分 engine／game／ui 三層，import 的方向有規定。
// - engine/  畫面、輸入、尋路、世界、音訊、幾何、縮放、字典（不知道這是什麼遊戲）：只能 import engine/
// - game/    規則、進度、存檔、內容載入、功能模組（game/features/）：可以 import engine/、game/；功能模組可以共用 ui/panel-controls.js
// - ui/      面板、對話框、清單、HUD、標題畫面：可以 import engine/、game/、ui/；不 import game/features/
// - public/js 根目錄只有 main.js（開機）與 game.js（組裝）：它們把三層接起來，不被三層 import
// - game/features/ 只被 main.js（載入 features/index.js）與自己人 import
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const JS = resolve(dirname(fileURLToPath(import.meta.url)), '../../public/js');

/** 檔案裡所有 import 的目標（先拿掉註解）。 @param {string} source */
function specifiers(source) {
  const code = source.replace(/\/\*(?!\*\s*@import)[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  const found = [];
  for (const re of [/\b(?:import|export)\b[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/g, /\bimport\s*['"]([^'"]+)['"]/g, /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g]) {
    for (const match of code.matchAll(re)) found.push(match[1]);
  }
  return found;
}

/** 檔案屬於哪一層。 @param {string} file 相對於 public/js、用 / 分隔 */
function layerOf(file) {
  if (file.startsWith('engine/')) return 'engine';
  if (file.startsWith('ui/')) return 'ui';
  if (file.startsWith('game/features/')) return 'features';
  if (file.startsWith('game/')) return 'game';
  if (file.startsWith('tools/')) return 'tools';
  return 'root';
}

const files = readdirSync(JS, { recursive: true }).map(String).filter((f) => f.endsWith('.js')).map((f) => f.split(sep).join('/'));

/** 每個檔的相對 import（解析成相對於 public/js 的路徑）。 */
const edges = files.flatMap((file) => specifiers(readFileSync(resolve(JS, file), 'utf8'))
  .filter((spec) => spec.startsWith('.'))
  .map((spec) => ({ from: file, to: relative(JS, resolve(JS, file, '..', spec)).split(sep).join('/') }))
  .filter((e) => !e.to.startsWith('..'))); // 指到 public/js 外面的（types/ 的型別定義）不算

/** 找出違規的 import，格式 `來源 → 目標`。 @param {(from: string, to: string, path: string) => boolean} bad */
const violations = (bad) => edges.filter((e) => bad(layerOf(e.from), layerOf(e.to), e.to)).map((e) => `${e.from} → ${e.to}`);

describe('三層 import 的方向', () => {
  it('抓得到 import，每個檔都在某一層，根目錄只有 main.js 與 game.js', () => {
    expect(specifiers("import { a } from './x.js';\nexport * from './y.js';\nimport './z.js';\nconst m = await import('./w.js');\n// import q from './no.js'"))
      .toEqual(['./x.js', './y.js', './z.js', './w.js']);
    expect(edges.length).toBeGreaterThan(200);
    expect(files.filter((f) => layerOf(f) === 'root').sort()).toEqual(['game.js', 'main.js']);
    for (const layer of ['engine', 'ui', 'game', 'features']) expect(files.some((f) => layerOf(f) === layer), layer).toBe(true);
  });

  it('import 的檔都存在（路徑沒打錯）', () => {
    expect(edges.filter((e) => !files.includes(e.to)).map((e) => `${e.from} → ${e.to}`)).toEqual([]);
  });

  it('engine 只 import engine（不 import game、ui、根目錄）', () => {
    expect(violations((from, to) => from === 'engine' && to !== 'engine')).toEqual([]);
  });

  it('game 與功能模組只共用指定的面板元件，不 import 根目錄', () => {
    expect(violations((from, to, path) => {
      if (from === 'features' && path === 'ui/panel-controls.js') return false;
      return (from === 'game' || from === 'features') && (to === 'ui' || to === 'root');
    })).toEqual([]);
  });

  it('game 的規則檔不 import 功能模組（game/features/）', () => {
    expect(violations((from, to) => from === 'game' && to === 'features')).toEqual([]);
  });

  it('ui 不 import 功能模組、不 import 根目錄', () => {
    expect(violations((from, to) => from === 'ui' && (to === 'features' || to === 'root'))).toEqual([]);
  });

  it('功能模組只被 main.js 載入（game/features/index.js）與自己人 import', () => {
    expect(violations((from, to) => to === 'features' && from !== 'features')).toEqual(['main.js → game/features/index.js']);
  });

  it('根目錄的檔不被任何層 import（main.js、game.js 是最上面那層）', () => {
    expect(violations((from, to) => to === 'root' && from !== 'root')).toEqual([]);
  });

  it('開發工具不被遊戲各層 import', () => {
    expect(violations((from, to) => to === 'tools' && from !== 'tools' && from !== 'root')).toEqual([]);
  });
});
