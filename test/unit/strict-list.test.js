// Task RF7b：tsconfig.strict.json 的 include 清單跟檔頭的 `// @ts-check` 要一致。
// strict 設定把 checkJs 關掉，只有寫了 `// @ts-check` 的檔會被檢查；
// 清單裡有、檔頭沒寫 → 那個檔其實沒檢查；檔頭寫了、清單沒有 → 被 import 進來時才檢查，容易漏看。
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function readStrictConfig(file) {
  const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
  // tsconfig 可以有 `//` 註解；只拿掉整行的註解（設定值裡沒有 `//`）
  return JSON.parse(text.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n'));
}

function listJs(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return listJs(p);
    return /\.m?js$/.test(e.name) ? [path.relative(ROOT, p).split(path.sep).join('/')] : [];
  });
}

const config = readStrictConfig('tsconfig.strict.json');
const buildConfig = readStrictConfig('tsconfig.strict-build.json');
const listed = [...config.include, ...buildConfig.include].filter((p) => /\.m?js$/.test(p));
const checked = ['public/js', 'scripts', 'test'].flatMap((dir) => listJs(path.join(ROOT, dir)))
  .filter((f) => fs.readFileSync(path.join(ROOT, f), 'utf8').startsWith('// @ts-check\n'));

describe('tsconfig.strict.json', () => {
  it('延伸主設定、開 strict、關掉 checkJs', () => {
    expect(config.extends).toBe('./tsconfig.json');
    expect(config.compilerOptions.strict).toBe(true);
    expect(config.compilerOptions.checkJs).toBe(false);
  });

  it('清單裡的檔都存在，而且第一行是 // @ts-check', () => {
    for (const f of listed) {
      expect(fs.existsSync(path.join(ROOT, f)), f).toBe(true);
      expect(checked, f).toContain(f);
    }
  });

  it('寫了 // @ts-check 的檔都在清單裡', () => {
    for (const f of checked) expect(listed, f).toContain(f);
  });

  it('清單沒有重複', () => {
    expect(new Set(listed).size).toBe(listed.length);
  });
});
