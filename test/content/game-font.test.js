// @ts-check
// 俐方體分成兩段（scripts/game-font.sh）：Cubic_11-game.woff2 是遊戲用得到的字，Cubic_11-other.woff2 是其他的字。
// 加了新字（內容、字典、介面文字）卻沒重跑 scripts/game-font.sh，這裡會失敗。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { contentChars, gameChars } from '../../scripts/font-chars.mjs';
import { woff2Chars } from '../helpers/woff2.js';

const pub = (/** @type {string} */ path) => fileURLToPath(new URL(`../../public/${path}`, import.meta.url));
const font = (/** @type {string} */ name) => woff2Chars(readFileSync(pub(`fonts/${name}.woff2`)));
const tokens = readFileSync(pub('css/tokens.css'), 'utf8');
const RERUN = '重跑 sh scripts/game-font.sh';

/** tokens.css 裡某一段的 unicode-range，解成 [起, 迄] 的陣列。 @param {string} name */
function unicodeRange(name) {
  const face = tokens.match(new RegExp(`src: url\\("/fonts/Cubic_11-${name}\\.woff2"\\) format\\("woff2"\\);\\s*font-display: swap;\\s*unicode-range: ([^;]+);`));
  if (!face) throw new Error(`tokens.css 沒有 Cubic_11-${name}.woff2 的 @font-face`);
  return face[1].split(',').map((part) => {
    const [from, to = from] = part.trim().replace(/^U\+/i, '').split('-');
    return /** @type {[number, number]} */ ([parseInt(from, 16), parseInt(to, 16)]);
  });
}

/** @param {[number, number][]} ranges @param {number} cp */
const covers = (ranges, cp) => ranges.some(([from, to]) => cp >= from && cp <= to);
/** @param {string} ch */
const code = (ch) => /** @type {number} */ (ch.codePointAt(0));

describe('俐方體分兩段', () => {
  const full = font('Cubic_11');
  const game = font('Cubic_11-game');
  const other = font('Cubic_11-other');
  /** @type {string[]} */
  let used = [];
  beforeAll(async () => {
    used = await gameChars();
  }, 30_000);

  it('兩段的字不重疊，合起來就是完整字型的所有字', () => {
    for (const cp of game) expect(other.has(cp), `U+${cp.toString(16)}`).toBe(false);
    expect(game.size + other.size).toBe(full.size);
    for (const cp of full) expect(game.has(cp) || other.has(cp), `U+${cp.toString(16)}`).toBe(true);
  });

  it(`內容檔與字典用到的字（完整字型有的）都在遊戲那段：缺字就${RERUN}`, () => {
    const chars = [...contentChars()].filter((ch) => full.has(code(ch)));
    expect(chars.length).toBeGreaterThan(1000);
    const missing = chars.filter((ch) => !game.has(code(ch)));
    expect(missing.join(''), RERUN).toBe('');
    expect(game.has(code('開'))).toBe(true);
  });

  it(`HTML、CSS、程式字串用到的字也都在遊戲那段；遊戲那段沒有多餘的字：不一樣就${RERUN}`, () => {
    const wanted = new Set(used.map(code).filter((cp) => full.has(cp)));
    expect([...wanted].filter((cp) => !game.has(cp)).map((cp) => String.fromCodePoint(cp)).join(''), RERUN).toBe('');
    expect([...game].filter((cp) => !wanted.has(cp)).map((cp) => String.fromCodePoint(cp)).join(''), RERUN).toBe('');
  });

  it(`tokens.css 先宣告 Cubic_11-other（U+0-1F,U+7F-10FFFF 扣掉遊戲用到、字型沒有的字），再宣告 Cubic_11-game 的精確範圍：不一樣就${RERUN}`, () => {
    expect(tokens.indexOf('/fonts/Cubic_11-other.woff2')).toBeGreaterThan(-1);
    expect(tokens.indexOf('/fonts/Cubic_11-other.woff2')).toBeLessThan(tokens.indexOf('/fonts/Cubic_11-game.woff2'));
    const gameRange = unicodeRange('game');
    const otherRange = unicodeRange('other');
    // 遊戲用到、完整字型也沒有的字（▶、🔒 這類符號）：不能在其他那段的範圍，不然畫面上一出現就白白下載 Cubic_11-other.woff2
    const absent = [...new Set(used.map(code))].filter((cp) => cp >= 0x7f && !full.has(cp)).sort((a, b) => a - b);
    expect(absent.length).toBeGreaterThan(0);
    /** @type {[number, number][]} */
    const expected = [[0x0, 0x1f]];
    let start = 0x7f;
    for (const cp of absent) {
      if (cp > start) expected.push([start, cp - 1]);
      start = cp + 1;
    }
    expected.push([start, 0x10ffff]);
    expect(otherRange).toEqual(expected);
    for (const cp of absent) expect(covers(otherRange, cp), `U+${cp.toString(16)} 不能在其他那段的範圍`).toBe(false);
    for (const ch of ['▶', '▸', '▾', '◀', '✓', '⚠', '🔒']) expect(absent, ch).toContain(code(ch));
    for (const cp of game) {
      expect(covers(gameRange, cp), `U+${cp.toString(16)} 要在遊戲那段的範圍`).toBe(true);
    }
    for (const cp of other) {
      expect(covers(otherRange, cp), `U+${cp.toString(16)} 要在其他那段的範圍`).toBe(true);
      expect(covers(gameRange, cp), `U+${cp.toString(16)} 不能在遊戲那段的範圍`).toBe(false);
    }
    // 遊戲用到但字型沒有的字（例如 ▶）也要留在遊戲那段的範圍。
    for (const ch of used) expect(covers(gameRange, code(ch)), ch).toBe(true);
  });

  it('頁面不再直接載完整字型：tokens.css 與 404.html 只指到分段字型', () => {
    expect(tokens).not.toContain('/fonts/Cubic_11.woff2');
    const notFound = readFileSync(pub('404.html'), 'utf8');
    expect(notFound).toContain('src: url("/fonts/Cubic_11-game.woff2")');
    expect(notFound).not.toContain('/fonts/Cubic_11.woff2');
  });
});
