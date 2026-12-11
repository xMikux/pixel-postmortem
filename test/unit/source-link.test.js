// @ts-check
// 原始碼連結（FX28 第 12 項）：credits.json 的 sourceUrl 有值才顯示「關於」與標題畫面底部的連結。
import { describe, expect, it } from 'vitest';
import { renderSourceLink } from '../../public/js/ui/title.js';
import { content, dicts } from '../helpers/content.js';

/** @returns {any} 只有用得到的欄位的假 <a> */
const link = () => ({ href: '', textContent: '', hidden: true, target: '', rel: '' });

describe('renderSourceLink', () => {
  it('有網址：顯示連結，開新分頁並帶 noopener noreferrer', () => {
    const a = link();
    const box = { hidden: true };
    expect(renderSourceLink(a, box, 'https://github.com/xMikux/pixel-postmortem', 'Source code (GitHub)')).toBe(true);
    expect(a).toEqual({ href: 'https://github.com/xMikux/pixel-postmortem', textContent: 'Source code (GitHub)', hidden: false, target: '_blank', rel: 'noopener noreferrer' });
    expect(box.hidden).toBe(false);
  });

  it('空字串、只有空白、沒有設定：連結與外框都藏起來', () => {
    for (const url of ['', '   ', undefined, null]) {
      const a = link();
      a.hidden = false;
      const box = { hidden: false };
      expect(renderSourceLink(a, box, url, 'x'), String(url)).toBe(false);
      expect(a.hidden).toBe(true);
      expect(a.href).toBe('');
      expect(box.hidden).toBe(true);
    }
  });

  it('沒有外框（標題畫面底部）也可以', () => {
    const a = link();
    expect(renderSourceLink(a, null, 'https://example.com/', 'x')).toBe(true);
    expect(a.hidden).toBe(false);
  });
});

describe('credits.json 的 sourceUrl 與文字', () => {
  it('欄位存在而且是字串（repo 公開前是空字串，連結不顯示）', () => {
    expect(typeof /** @type {any} */ (content).credits.sourceUrl).toBe('string');
  });

  it('連結文字兩種語言都有', () => {
    expect(dicts['zh-TW'].title.source).toBe('原始碼（GitHub）');
    expect(dicts.en.title.source).toBe('Source code (GitHub)');
  });
});
