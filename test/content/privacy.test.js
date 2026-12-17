// @ts-check
// 掃 public/ 底下所有文字檔，確認沒有組員真名、組別、課名、學校（禁字清單在 repo 外的私有檔）。
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DENY, HAS_DENYLIST } from '../helpers/privacy.js';

const ROOT = new URL('../../public/', import.meta.url).pathname;
const TEXT = /\.(json|js|css|html|md|txt|svg)$/;

/** @param {string} dir @param {string[]} [out] */
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (TEXT.test(name)) out.push(p);
  }
  return out;
}

describe('公開內容的個資界線', () => {
  it.skipIf(!HAS_DENYLIST)('public/ 裡沒有禁字', () => {
    const hits = [];
    for (const file of walk(ROOT)) {
      const text = readFileSync(file, 'utf8');
      for (const word of DENY) if (text.includes(word)) hits.push(`${file.slice(ROOT.length)}: ${word}`);
    }
    expect(hits).toEqual([]);
  });
});
