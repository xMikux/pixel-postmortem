// @ts-check
// 浮字的顏色直接交給 Canvas 的 fillStyle：Canvas 不認得 CSS 變數（'var(--red)' 會被忽略，字畫成底框的顏色、看不到），
// 所以 addFloat 的顏色要用 engine/palette.js 的 COLORS（色碼），不能寫 var(…)。
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { COLORS } from '../../public/js/engine/palette.js';

const JS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public/js');

/** @param {string} dir @returns {string[]} */
function listJs(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return listJs(file);
    return entry.name.endsWith('.js') ? [file] : [];
  });
}

/**
 * 從 `(` 後面開始，切出這次呼叫的參數（只看最外層的逗號；略過字串、樣板字串與括號裡的逗號）。
 * @param {string} text @param {number} start `(` 後面的位置 @returns {string[]}
 */
function callArgs(text, start) {
  const args = [];
  let depth = 0;
  let quote = '';
  let current = '';
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      current += ch;
      if (ch === '\\') { current += text[i + 1]; i += 1; } else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '\'' || ch === '"' || ch === '`') quote = ch;
    else if ('([{'.includes(ch)) depth += 1;
    else if (')]}'.includes(ch)) {
      if (depth === 0) {
        args.push(current.trim());
        return args;
      }
      depth -= 1;
    } else if (ch === ',' && depth === 0) {
      args.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  throw new Error('addFloat：找不到呼叫的右括號');
}

/** 每一個 addFloat 呼叫：檔名與參數。 */
const calls = listJs(JS).flatMap((file) => {
  const text = readFileSync(file, 'utf8');
  return [...text.matchAll(/\baddFloat(?:\?\.)?\(/g)]
    .filter((match) => !/function\s+$/.test(text.slice(Math.max(0, match.index - 9), match.index)))
    .map((match) => ({ file: path.relative(JS, file), args: callArgs(text, match.index + match[0].length) }));
});

describe('浮字的顏色', () => {
  it('找得到呼叫（掃描本身有在運作）', () => {
    expect(calls.length).toBeGreaterThanOrEqual(8);
    expect(calls.filter((call) => call.args.length >= 4).length).toBeGreaterThanOrEqual(5);
  });

  it('addFloat 的顏色不能以 var( 開頭，也不寫死色碼：用 COLORS 的色', () => {
    for (const { file, args } of calls) {
      const color = args[3];
      if (color === undefined) continue;
      expect(color, file).not.toMatch(/^['"`]\s*var\(/);
      expect(color, file).toMatch(/^COLORS\.[a-zA-Z]+$/);
      const value = /** @type {Record<string, string>} */ (COLORS)[color.slice('COLORS.'.length)];
      expect(value, `${file} ${color}`).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('重播被抓到、根因答對、防守加牆、紀念碑：分別是紅、綠、金、金', () => {
    const colorOf = (/** @type {string} */ file, /** @type {string} */ text) => calls.find((call) => call.file === file && call.args[2] === text)?.args[3];
    expect(colorOf('game/features/replay.js', '\'!\'')).toBe('COLORS.red');
    expect(colorOf('game/features/causes.js', '\'✓\'')).toBe('COLORS.lime');
    expect(colorOf('game/features/defense.js', 't(\'defense.wall.add\', { n: next - now })')).toBe('COLORS.gold');
    expect(colorOf('game/features/plaza.js', '`+1`')).toBe('COLORS.gold');
    // 紀念碑原本寫死 '#ffcd75'：換成 COLORS.gold 必須是同一個色，畫面才不會變
    expect(COLORS.gold).toBe('#ffcd75');
  });
});
