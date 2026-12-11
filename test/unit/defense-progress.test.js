// 換你防守的進度（ext.defend）只有一套解讀（Task CQ-B，CQ1-04）。
// test/fixtures/defense-summary.json 是改之前（defense.js 的 cleanDefense、achievements.js 的 triedCombos／lastBuilt／wallsDone 各讀各的）
// 用同一批存檔算出來的摘要：每份存檔讀出來的防線、試過的組合、補牆進度、成就與神域反思。
// 範例存檔（test/fixtures/saves/、test/fixtures/defense/v*.json，遊戲寫過的格式）改完要一模一樣；
// 舊欄位案例（test/fixtures/defense/legacy-cases.json）成就、收集頁、神域讀到的要一樣，下面 CHANGED 列的是刻意改的地方。
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeSave } from '../../public/js/game/save.js';
import {
  allCombos, comboKey, EXT_ID, lastBuilt, parseCombo, readDefense, wallsDone, writeDefense,
} from '../../public/js/game/defense-progress.js';
import { cleanDefense } from '../../public/js/game/features/defense.js';
import { autoUnlocks } from '../../public/js/game/features/achievements.js';
import { savedUnlocks } from '../../public/js/game/features/feats.js';
import { content } from '../helpers/content.js';

const data = content.defense;
const baseline = JSON.parse(readFileSync(new URL('../fixtures/defense-summary.json', import.meta.url), 'utf8'));
const SAVES = new URL('../fixtures/saves/', import.meta.url);
const DEFENSE = new URL('../fixtures/defense/', import.meta.url);
const jsonFiles = (/** @type {URL} */ dir) => readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'legacy-cases.json').sort();
const read = (/** @type {URL} */ dir, /** @type {string} */ name) => readFileSync(new URL(name, dir), 'utf8');
const legacyCases = /** @type {Record<string, unknown>} */ (JSON.parse(read(DEFENSE, 'legacy-cases.json')).cases);
const legacyBase = JSON.parse(read(DEFENSE, 'v4-defend-empty.json'));

/** @param {string} raw */
function load(raw) {
  const { save } = decodeSave(raw, content);
  if (!save) throw new Error('fixture did not load');
  return save;
}

/** 摘要：各個讀的地方實際拿到的東西。 @param {import('../../public/js/game/save.js').SaveData} save */
function summary(save) {
  const defend = save.ext?.[EXT_ID];
  const room = cleanDefense(data, defend); // 防守房間
  return {
    room,
    unlocks: autoUnlocks(save, data, content.plaza?.combos ?? 20), // 成就（每秒看一次存檔）
    combos: [...readDefense(data, defend).tried].sort(), // 收集頁的「全部組合」進度
    wallsDone: wallsDone(data, defend),
    reflection: lastBuilt(data, defend), // 神域的柱子與反思
    feats: savedUnlocks(content, { inspected: new Set(save.inspected), cards: save.cards, ext: save.ext ?? {} })
      .filter((id) => id.startsWith('defend')).sort(),
  };
}

describe('改前摘要：遊戲寫過的存檔讀出來完全一樣', () => {
  it.each(jsonFiles(SAVES))('saves/%s', (name) => {
    expect(summary(load(read(SAVES, name)))).toEqual(baseline.saves[name]);
  });

  it.each(jsonFiles(DEFENSE))('defense/%s', (name) => {
    expect(summary(load(read(DEFENSE, name)))).toEqual(baseline.defense[name]);
  });

  it('範例都在基準裡（新增範例要重算基準）', () => {
    expect(Object.keys(baseline.saves)).toEqual(jsonFiles(SAVES));
    expect(Object.keys(baseline.defense)).toEqual(jsonFiles(DEFENSE));
    expect(Object.keys(baseline.legacy)).toEqual(Object.keys(legacyCases));
  });
});

/**
 * 舊欄位案例裡，刻意和改之前不一樣的地方（防守房間那一欄不列：以前它完全不看別名，現在跟其他地方讀到的一樣）。
 * - 順序：神域列防線的順序改成跟防守房間一樣照 m1…m6（以前照存的順序；遊戲自己寫的 built 本來就照 m1…m6）。
 * - 重複：同一道防線寫兩次，以前神域會列兩次。
 * - 正式欄位 built 是陣列時以它為準：以前成就讀者會略過沒蓋滿的 built、改讀別名，防守房間卻顯示 built，兩邊不一致。
 * - 牆：三道牆的 id 都蓋滿、旁邊多一個不是牆的數字，以前防守房間算蓋完、成就算沒蓋完。
 * - 小成就（feats.js，CQ-B2）：以前直接讀 ext.defend.tried 的原始字串，亂序的鍵（"m4+m1+m5"）、物件形式、別名欄位都讀不到；
 *   現在跟成就、收集頁一樣經過 readDefense，所以這四個案例的「第一次就選對」「蓋過 12/8 那天的三道」跟其他讀者一致。
 * @type {Record<string, Partial<ReturnType<typeof summary>>>}
 */
const CHANGED = {
  'chosen-out-of-order': { reflection: ['m1', 'm4', 'm5'] },
  'built-out-of-order': { reflection: ['m1', 'm4', 'm5'] },
  'built-dup': { reflection: ['m1', 'm4', 'm5'] },
  'built-partial-with-alias': { reflection: null },
  'built-empty-with-alias': { reflection: null },
  'walls-ids-plus-extra': { unlocks: ['walls'], wallsDone: true },
  'tried-out-of-order': { feats: ['defend-first'] },
  'tried-object': { feats: ['defend-first'] },
  'combos-all': { feats: ['defend-1208'] },
  'tried-split-fields': { feats: ['defend-1208'] },
};

describe('舊欄位案例：成就、收集頁、神域、小成就讀到的跟改之前一樣', () => {
  it.each(Object.keys(legacyCases))('%s', (id) => {
    const save = load(JSON.stringify({ ...legacyBase, ext: { [EXT_ID]: legacyCases[id] } }));
    const { room, ...rest } = summary(save);
    const { room: _before, ...before } = baseline.legacy[id];
    expect(rest).toEqual({ ...before, ...CHANGED[id] });
    // 防守房間跟其他地方讀到的是同一份：試過的組合、蓋滿的那組、牆
    expect([...room.tried].sort()).toEqual(rest.combos);
    if (room.built.length === data.limit) expect(room.built).toEqual(rest.reflection);
    else expect(rest.reflection).toBeNull();
    expect(data.walls.every((w) => room.walls[w.id] >= w.total)).toBe(rest.wallsDone);
  });

  it('CQ1 報告的最小案例：last／history 現在防守房間也讀得到', () => {
    expect(readDefense(data, { last: ['m1', 'm2', 'm3'], history: ['m1+m2+m3'] })).toMatchObject({ built: ['m1', 'm2', 'm3'], tried: ['m1+m2+m3'] });
  });
});

describe('組合與正規化入口', () => {
  it('組合鍵照 measures 的順序，20 種', () => {
    expect(allCombos(data)).toHaveLength(20);
    expect(comboKey(data, ['m5', 'm1', 'm4'])).toBe('m1+m4+m5');
  });

  it('parseCombo：陣列或各種分隔的字串，剛好三道、不重複、都認得', () => {
    expect(parseCombo(data, ['m4', 'm1', 'm5'])).toEqual(['m1', 'm4', 'm5']);
    expect(parseCombo(data, 'm5,m4 m1')).toEqual(['m1', 'm4', 'm5']);
    expect(parseCombo(data, ['m1', 'm1', 'm4', 'm5'])).toEqual(['m1', 'm4', 'm5']);
    for (const bad of [['m1', 'm4'], ['m1', 'm4', 'm9'], 'M1+M4+M5', 5, null, { m1: 1 }]) expect(parseCombo(data, bad), JSON.stringify(bad)).toBeNull();
  });

  it('正式欄位在就用正式欄位：built 是陣列（就算是空的）不看別名', () => {
    expect(readDefense(data, { built: [], last: 'm1+m4+m5' }).built).toEqual([]);
    expect(readDefense(data, { last: 'm1+m4+m5', chosen: 'm2+m3+m6' }).built).toEqual(['m1', 'm4', 'm5']);
    expect(readDefense(data, { built: 'm2+m3+m6' }).built).toEqual(['m2', 'm3', 'm6']);
  });

  it('沒有防守房間的內容：一律是空的進度，不丟錯', () => {
    expect(readDefense(undefined, { built: ['m1'] })).toEqual({ built: [], tried: [], walls: {}, achievement: false });
    expect(lastBuilt(undefined, { built: ['m1', 'm4', 'm5'] })).toBeNull();
    expect(wallsDone(undefined, { wallsDone: true })).toBe(false);
    expect(autoUnlocks({ ext: { defend: { wallsDone: true } } }, undefined)).toEqual([]);
  });
});

describe('寫回去：只換正式欄位，看不懂的資料留著', () => {
  it('別名、看不懂的欄位、walls 裡不是牆 id 的鍵都保留；讀回來跟寫的一樣', () => {
    const raw = { last: ['m1', 'm2', 'm3'], history: ['m1+m2+m3'], futureField: { a: [1, 2] }, walls: { done: false, 'wall-98': 120 } };
    const next = { ...readDefense(data, raw), built: ['m4'], tried: ['m1+m2+m3', 'm1+m4+m5'] };
    const written = writeDefense(raw, next);
    expect(written).toMatchObject({ last: ['m1', 'm2', 'm3'], history: ['m1+m2+m3'], futureField: { a: [1, 2] } });
    expect(written.walls).toEqual({ done: false, 'wall-98': 120, 'wall-83': 83, 'wall-147': 147 });
    expect(readDefense(data, written)).toEqual(next);
    // 拆光了：built 是空陣列，別名 last 不會再冒出來
    expect(readDefense(data, writeDefense(written, { ...next, built: [] })).built).toEqual([]);
  });

  it('遊戲寫過的格式：寫回去跟原本一樣（沒有多出欄位）', () => {
    const raw = JSON.parse(read(DEFENSE, 'v1-defend-canonical.json')).ext.defend;
    expect(writeDefense(raw, readDefense(data, raw))).toEqual(raw);
  });

  it('不是物件的 ext.defend：寫成只有正式欄位的物件', () => {
    expect(writeDefense(['m1'], readDefense(data, ['m1']))).toEqual({ built: [], tried: [], walls: { 'wall-98': 98, 'wall-83': 83, 'wall-147': 147 }, achievement: false });
  });
});

describe('CQ-B2：組合鍵與牆的寫回', () => {
  it('B-R-06：措施 id 有連字號時，正式組合鍵寫出去讀得回來（writeDefense → 存檔 → readDefense）', () => {
    const rules = { measures: ['wall-a', 'wall-b', 'wall-c', 'wall-d'], limit: 3, walls: [] };
    const key = comboKey(rules, ['wall-c', 'wall-a', 'wall-b']);
    expect(key).toBe('wall-a+wall-b+wall-c');
    const written = writeDefense({}, { built: ['wall-a', 'wall-b', 'wall-c'], tried: [key, 'wall-b+wall-c+wall-d'], walls: {}, achievement: false });
    const back = load(JSON.stringify({ ...legacyBase, ext: { [EXT_ID]: written } })).ext?.[EXT_ID];
    expect(readDefense(rules, back)).toMatchObject({ built: ['wall-a', 'wall-b', 'wall-c'], tried: ['wall-a+wall-b+wall-c', 'wall-b+wall-c+wall-d'] });
    expect(parseCombo(rules, 'wall-a+wall-b+wall-c')).toEqual(['wall-a', 'wall-b', 'wall-c']);
    expect(parseCombo(rules, 'wall-a+wall-b')).toBeNull();
  });

  it('B-R-06：舊欄位照樣用寬鬆的分割（m1…m6）', () => {
    expect(parseCombo(data, 'm5,m4,m1')).toEqual(['m1', 'm4', 'm5']);
    expect(parseCombo(data, 'm1 m4 m5')).toEqual(['m1', 'm4', 'm5']);
    expect(parseCombo(data, 'm4+m1+m5')).toEqual(['m1', 'm4', 'm5']);
    expect(parseCombo(data, 'm1+m4')).toBeNull();
  });

  it('B-R-07：舊式的牆陣列第一次寫回就整欄換成牆 id 物件（陣列裡的元素不保留），其他欄位照樣留著', () => {
    const raw = { walls: [200, 200, 200, { future: true }], futureField: 'keep' };
    const written = writeDefense(raw, readDefense(data, raw));
    // 有一項不是數字，D1 的「都蓋滿」不成立，三道牆照起始值算；陣列本身（含 { future: true }）不留
    expect(written.walls).toEqual(Object.fromEntries(data.walls.map((w) => [w.id, w.start])));
    expect(written.futureField).toBe('keep');
    // 全是到頂的數字：讀成蓋滿，寫回的物件也是蓋滿
    const full = writeDefense({ walls: [200, 200, 200] }, readDefense(data, { walls: [200, 200, 200] }));
    expect(full.walls).toEqual(Object.fromEntries(data.walls.map((w) => [w.id, w.total])));
    // 牆物件裡看不懂的鍵是保留的（對照）
    expect(writeDefense({ walls: { 'wall-98': 120, extra: 5 } }, readDefense(data, { walls: { 'wall-98': 120, extra: 5 } })).walls.extra).toBe(5);
  });
});
