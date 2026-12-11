// @ts-check
// 標題 h1 直接寫在 index.html，用標題專用的小字型（public/fonts/Cubic_11-title.woff2）畫。
// 改了 game.title 卻沒改 HTML、或沒重跑 scripts/title-font.sh，這裡會失敗。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { woff2Chars } from '../helpers/woff2.js';

const pub = (/** @type {string} */ path) => fileURLToPath(new URL(`../../public/${path}`, import.meta.url));
const title = (/** @type {string} */ lang) => JSON.parse(readFileSync(pub(`content/shared/i18n/${lang}/core.json`), 'utf8')).game.title;
const html = readFileSync(pub('index.html'), 'utf8');

describe('標題字與標題用的小字型', () => {
  it('兩種語言的 game.title 都跟 index.html 的 h1 一樣', () => {
    const h1 = html.match(/<h1 id="title-name">([^<]*)<\/h1>/)?.[1];
    expect(h1).toBe('Pixel Postmortem');
    for (const lang of ['zh-TW', 'en']) expect(title(lang), lang).toBe(h1);
  });

  it('標題的每個字元都在小字型裡（完整字型也有，讀 cmap 的方法沒錯）', () => {
    const subset = woff2Chars(readFileSync(pub('fonts/Cubic_11-title.woff2')));
    const full = woff2Chars(readFileSync(pub('fonts/Cubic_11.woff2')));
    const chars = [...new Set(['zh-TW', 'en'].map(title).join(''))];
    for (const ch of chars) {
      expect(subset.has(/** @type {number} */ (ch.codePointAt(0))), `小字型缺「${ch}」：重跑 scripts/title-font.sh`).toBe(true);
      expect(full.has(/** @type {number} */ (ch.codePointAt(0))), ch).toBe(true);
    }
    expect(full.has('龍'.codePointAt(0) ?? 0)).toBe(true);
    expect(subset.has('龍'.codePointAt(0) ?? 0)).toBe(false);
  });

  it('HTML 只預先載入小字型；h1 用小字型、後面接完整字型', () => {
    const preloads = [...html.matchAll(/<link rel="preload" href="([^"]+)" as="font"/g)].map((m) => m[1]);
    expect(preloads).toEqual(['/fonts/Cubic_11-title.woff2']);
    expect(readFileSync(pub('css/tokens.css'), 'utf8')).toMatch(/font-family: "Cubic 11 Title";\s*src: url\("\/fonts\/Cubic_11-title\.woff2"\)/);
    expect(readFileSync(pub('css/game.css'), 'utf8')).toContain('#title-name { margin: 0; font-family: "Cubic 11 Title", var(--font-pixel);');
  });
});
