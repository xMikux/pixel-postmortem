// @ts-check
// 英文字典的用字（FX28）：單複數、英文介面沒有中文、多句的浮字句尾有句點；紀念碑提示的方位跟繪馬架一致。
import { describe, expect, it } from 'vitest';
import { createI18n, format } from '../../public/js/engine/i18n.js';
import { content, dicts } from '../helpers/content.js';

/** @param {any} o @param {string} [p] @param {Record<string, string>} [out] */
const flat = (o, p = '', out = {}) => {
  for (const [k, v] of Object.entries(o)) {
    const q = p ? `${p}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flat(v, q, out); else if (typeof v === 'string') out[q] = v;
  }
  return out;
};
const en = flat(dicts.en);
const zh = flat(dicts['zh-TW']);

describe('format 的單複數 {name:單數|複數}', () => {
  it('值是 1 用單數，其他用複數；沒給的值保留原樣', () => {
    expect(format('{n} {n:lie|lies}', { n: 1 })).toBe('1 lie');
    expect(format('{n} {n:lie|lies}', { n: 0 })).toBe('0 lies');
    expect(format('{n} {n:lie|lies}', { n: 2 })).toBe('2 lies');
    expect(format('{n} {n:lie|lies}', { m: 1 })).toBe('{n} {n:lie|lies}');
    expect(format('{a} {a:sheet of paper is|sheets of paper are}', { a: '1' })).toBe('1 sheet of paper is');
  });

  it('吃過的謊言：1 lie, 1 truth', () => {
    const i18n = createI18n(dicts, 'en');
    expect(i18n.t('lies.count', { n: 2, total: 10, lies: 1, truths: 1 })).toBe('Eaten 2 / 10 (1 lie, 1 truth)');
    expect(i18n.t('lies.count', { n: 5, total: 10, lies: 3, truths: 2 })).toBe('Eaten 5 / 10 (3 lies, 2 truths)');
  });

  it('12/8 排名同分的人數（資料是 1）', () => {
    const i18n = createI18n(dicts, 'en');
    expect(i18n.t('event1208.players.tied', { n: 1, eggs: 37 })).toContain('1 more traveler also found 37.');
  });

  it('英文字典裡「數字＋可數名詞」的字串都改用單複數寫法（數量可能是 1 的那些）', () => {
    for (const key of ['lies.count', 'event1208.players.tied', 'event1208.scenes.row', 'event1208.scenes.finds', 'event1208.crowd.people',
      'devroom.room.faceCount', 'devroom.crate.notesIntro']) {
      expect(en[key], key).toMatch(/\{\w+:[^|}]*\|[^}]*\}/);
    }
  });

  it('單複數語法只用在英文；繁中沒有', () => {
    for (const [key, value] of Object.entries(zh)) expect(value, key).not.toMatch(/\{\w+:[^}]*\|/);
  });
});

describe('英文介面沒有中文（神域三根柱子）', () => {
  it('柱子的「原名」欄英文版留空（標題本身就是原名），繁中版用 Microsoft 的寫法', () => {
    for (const id of ['verify', 'least', 'assume']) {
      expect(en[`plaza.pillar.${id}.en`]).toBe('');
      expect(zh[`plaza.pillar.${id}.en`]).toBe(en[`plaza.pillar.${id}.title`]);
    }
    expect(en['plaza.pillar.least.title']).toBe('Use least privilege access');
  });

  it('英文字典的柱子、神域與 12/8 紀錄沒有漢字（字型名稱「俐方體」是專有名詞，不在這裡）', () => {
    for (const [key, value] of Object.entries(en)) {
      if (!/^(plaza\.pillar|event1208|scene\.sanctum)\./.test(key)) continue;
      expect(value, key).not.toMatch(/\p{Script=Han}/u);
    }
  });
});

describe('多句的英文句尾有標點（B11）', () => {
  // 範本（intro.spoken 是程式組的念稿）與縮寫的短標籤不算句子
  const skip = new Set(['intro.spoken', 'making.field.costAllAgents', 'making.panel.costShort', 'stalls.wishpond.l3']);
  it('句中有句點、驚嘆號或問號的字串，最後也要有', () => {
    const missing = Object.entries(en)
      .filter(([key, value]) => !skip.has(key) && /[.!?]["')]?\s+\S/.test(value.trim()) && !/[.!?:)"'…]$/.test(value.trim()))
      .map(([key]) => key);
    expect(missing).toEqual([]);
  });
});

describe('紀念碑提示的方位', () => {
  it('繪馬架在廣場左半邊、紀念碑正上方；提示不再寫「右上」', () => {
    const objs = content.scenes.plaza.objects;
    const ema = objs.find((/** @type {any} */ o) => o.id === 'ema');
    const monument = objs.find((/** @type {any} */ o) => o.id === 'monument');
    expect(ema && monument).toBeTruthy();
    expect(/** @type {any} */ (ema).x).toBeLessThan(content.world.w / 2);
    expect(Math.abs(/** @type {any} */ (ema).x - /** @type {any} */ (monument).x)).toBeLessThan(20);
    expect(/** @type {any} */ (ema).y).toBeLessThan(/** @type {any} */ (monument).y);
    expect(zh['event1208.hint']).toMatch(/左側.*紀念碑正上方/);
    expect(en['event1208.hint']).toMatch(/left side.*above this monument/);
    expect(zh['event1208.hint']).not.toContain('右上');
    expect(en['event1208.hint']).not.toMatch(/top right/);
  });
});
