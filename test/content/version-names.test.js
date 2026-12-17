// @ts-check
// 玩家看得到的字：兩個版本的叫法（多人版／單人版），以及金額都標明幣別。
// 信（letter.*）是製作者自己寫的原文，照原樣保留，不在檢查範圍。
import { describe, expect, it } from 'vitest';
import { content, dicts } from '../helpers/content.js';

/** 攤平成 [鍵, 字串]。 @param {unknown} node @param {string} [path] @returns {[string, string][]} */
function strings(node, path = '') {
  if (typeof node === 'string') return [[path, node]];
  if (Array.isArray(node)) return node.flatMap((v, i) => strings(v, `${path}[${i}]`));
  if (node && typeof node === 'object') return Object.entries(node).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k));
  return [];
}

const LANGS = /** @type {const} */ (['zh-TW', 'en']);
const isLetter = (/** @type {string} */ key) => key === 'letter' || key.startsWith('letter.');

describe('兩個版本的叫法：多人版（12/8 上台）、單人版', () => {
  const OLD = /上台版|公開版|stage version|public version/i;

  it('字典裡（信以外）沒有「上台版」「公開版」「stage version」「public version」', () => {
    for (const lang of LANGS) {
      const hits = strings(dicts[lang]).filter(([key, text]) => !isLetter(key) && OLD.test(text)).map(([key]) => key);
      expect(hits, lang).toEqual([]);
    }
  });

  it('信保留原文', () => {
    expect(dicts['zh-TW'].letter.p2).toMatch(/^上台版/);
  });

  it('水晶球「兩個版本」的名字', () => {
    expect(dicts['zh-TW'].making.phase).toEqual({ staged: '多人版（12/8 上台）', public: '單人版（現在這個）', optimization: '上線後的優化：效能、載入與程式整理' });
    expect(dicts.en.making.phase).toEqual({ staged: 'Multiplayer version (on stage, Dec 8)', public: 'Single-player version (this one)', optimization: 'Optimization after launch: performance, loading, and code cleanup' });
  });
});

describe('金額：美元寫 US$ 或「美元」，不能只寫 $', () => {
  // $ 後面接數字或 {…} 佔位，前面必須是 US（美元）或 NT（新台幣，明寫了幣別）
  const BARE = /(?<!US|NT)\$\s?[\d{]/;

  it('字典與內容檔裡沒有只寫 $ 的金額', () => {
    const hits = [
      ...LANGS.flatMap((lang) => strings(dicts[lang]).map(([key, text]) => [`${lang}:${key}`, text])),
      ...strings(content).map(([key, text]) => [`content:${key}`, text]),
    ].filter(([, text]) => BARE.test(text));
    expect(hits).toEqual([]);
  });

  it('檢查本身抓得到只寫 $ 的寫法', () => {
    for (const bad of ['$1,780', '約 $12.60', '< $0.01', 'about ${usd}']) expect(bad).toMatch(BARE);
    for (const ok of ['US$1,780', '約 US$12.60', '< US$0.01', 'NT$152 a can', '1,366 美元', '{usd}']) expect(ok).not.toMatch(BARE);
  });
});
