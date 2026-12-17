// @ts-check
// 英文字典的機械檢查：套用英文校對之後（規則與結果句的列舉）。
import { describe, it, expect } from 'vitest';
import { joinList } from '../../public/js/game/features/defense.js';
import { dictionaryPaths } from '../../public/js/game/content.js';
import { dicts, index, readJson } from '../helpers/content.js';

/** @param {any} o @param {string} p @param {Record<string,string>} out */
const flat = (o, p = '', out = {}) => {
  for (const [k, v] of Object.entries(o)) {
    const q = p ? `${p}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flat(v, q, out); else out[q] = v;
  }
  return out;
};
const en = flat(dicts.en);
const zh = flat(dicts['zh-TW']);

describe('英文字典：英文字典的機械規則', () => {
  it('每個英文檔都能解析，鍵跟繁中一樣', () => {
    for (const path of dictionaryPaths(index, 'en')) expect(() => readJson(`content/${path}`), path).not.toThrow();
    expect(Object.keys(en).sort()).toEqual(Object.keys(zh).sort());
  });

  it('沒有全形標點、全形空格、三個點、em dash、彎引號', () => {
    for (const [key, value] of Object.entries(en)) {
      if (typeof value !== 'string') continue;
      expect(value, key).not.toMatch(/[，。：；「」（）、！？・／\u3000～『』]/);
      expect(value, key).not.toContain('...');
      expect(value, key).not.toContain('—');
      expect(value, key).not.toMatch(/[“”‘’]/);
    }
  });

  it('開發者房間叫 The Developer\'s Den，沒有 Backroom', () => {
    expect(en['scene.devroom.name']).toBe("The Developer's Den");
    expect(en['devroom.name']).toBe("The Developer's Den");
    for (const [key, value] of Object.entries(en)) expect(String(value), key).not.toMatch(/back ?room/i);
  });

  it('計數一律 {n} / {total}（斜線前後有空格）', () => {
    for (const [key, value] of Object.entries(en)) {
      expect(String(value), key).not.toMatch(/\{\w+\}\/\S/);
      expect(String(value), key).not.toMatch(/\{\w+\} of \{total\}/);
    }
  });

  it('幕後花絮的件數由程式帶入，不寫死', () => {
    expect(en['ach.devroomAll.body']).toContain('{total}');
    expect(en['ach.devroomAll.body']).not.toMatch(/\d/);
  });

  it('程式組字用的新鍵兩種語言都有', () => {
    for (const key of ['eggs.groupHead', 'devroom.ui.sep', 'devroom.ui.gap', 'defense.sum.pairSep', 'defense.sum.lastSep']) {
      expect(typeof en[key], key).toBe('string');
      expect(typeof zh[key], key).toBe('string');
    }
    expect(en['eggs.groupHead']).toBe('{name} {n} / {total}');
  });
});

describe('英文字典：結果句的列舉', () => {
  it('英文三項以上加序列逗號，兩項用 and；繁中照舊用逗號', () => {
    const parts = ['blocked 2', 'limited 1', 'left 2 undefended'];
    expect(joinList(parts, en['defense.sum.sep'], en['defense.sum.lastSep'])).toBe('blocked 2, limited 1, and left 2 undefended');
    expect(joinList(parts.slice(0, 2), en['defense.sum.sep'], en['defense.sum.pairSep'])).toBe('blocked 2 and limited 1');
    expect(joinList(['blocked 3'], ', ', ', and ')).toBe('blocked 3');
    expect(joinList(['擋住 2 步', '縮小範圍 1 步', '2 步沒有防線'], zh['defense.sum.sep'], zh['defense.sum.lastSep'])).toBe('擋住 2 步，縮小範圍 1 步，2 步沒有防線');
  });
});
