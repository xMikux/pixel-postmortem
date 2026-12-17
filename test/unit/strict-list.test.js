// @ts-check
// 型別檢查的設定：public/js 全部用 strict（tsconfig.json）；scripts/ 與 test/ 用 tsconfig.strict-build.json，
// 那裡關掉 checkJs，只有第一行寫了 `// @ts-check` 的檔會被檢查（寫上就有作用，不用登記清單）。
// 還沒寫 `// @ts-check` 的舊測試檔只能變少：新的測試檔都要寫。
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/** 還沒寫 `// @ts-check` 的 test/ 檔最多幾個。補上之後把這個數字調低，不要調高。 */
const UNCHECKED_TESTS_MAX = 104;

/** @param {string} file */
function readConfig(file) {
  const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
  // tsconfig 可以有 `//` 註解；只拿掉整行的註解（設定值裡沒有 `//`）
  return JSON.parse(text.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n'));
}

// e2e 與效能量測的輸出資料夾不進版本控制，裡面的檔不算測試檔
const OUTPUT_DIRS = new Set(['test/e2e/out', 'test/perf/out']);

/** @param {string} dir @returns {string[]} */
function listJs(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      return OUTPUT_DIRS.has(path.relative(ROOT, p).split(path.sep).join('/')) ? [] : listJs(p);
    }
    return /\.m?js$/.test(e.name) ? [path.relative(ROOT, p).split(path.sep).join('/')] : [];
  });
}

/** @param {string} file */
const hasCheck = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8').startsWith('// @ts-check\n');

const main = readConfig('tsconfig.json');
const build = readConfig('tsconfig.strict-build.json');

describe('tsconfig.json（public/js）', () => {
  it('開 strict、checkJs，檢查 public/js 的每一個檔', () => {
    expect(main.compilerOptions.strict).toBe(true);
    expect(main.compilerOptions.checkJs).toBe(true);
    expect(main.include).toEqual(['public/js/**/*.js', 'types/**/*.d.ts']);
  });

  it('沒有另外一份手動列檔的 strict 設定', () => {
    expect(fs.existsSync(path.join(ROOT, 'tsconfig.strict.json'))).toBe(false);
  });

  it('public/js 的檔第一行都是 // @ts-check', () => {
    for (const f of listJs(path.join(ROOT, 'public/js'))) expect(hasCheck(f), f).toBe(true);
  });
});

describe('tsconfig.strict-build.json（scripts/ 與 test/）', () => {
  it('延伸主設定（strict），關掉 checkJs，用 glob 收 scripts/ 與 test/ 的每一個檔', () => {
    expect(build.extends).toBe('./tsconfig.json');
    expect(build.compilerOptions.checkJs).toBe(false);
    expect(build.compilerOptions.types).toEqual(['node']);
    expect(build.include).toEqual(expect.arrayContaining(['scripts/**/*.mjs', 'test/**/*.js', 'test/**/*.mjs']));
  });

  it(`還沒寫 // @ts-check 的測試檔不超過 ${UNCHECKED_TESTS_MAX} 個`, () => {
    const unchecked = listJs(path.join(ROOT, 'test')).filter((f) => !hasCheck(f));
    expect(unchecked.length, unchecked.join('\n')).toBeLessThanOrEqual(UNCHECKED_TESTS_MAX);
  });
});
