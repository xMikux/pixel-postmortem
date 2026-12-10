import { describe, expect, it } from 'vitest';
import { lookup } from '../../public/js/engine/i18n.js';
import { cleanExt, parseSave, serializeSave } from '../../public/js/game/save.js';
import achievements, {
  addUnlock, autoUnlocks, cleanUnlocked, comboKey, KEEP_KEY, lastBuilt, mergeUnlocked, readKeep, triedCombos, unlock,
  unlockedOf, wallsDone, writeKeep,
} from '../../public/js/game/features/achievements.js';
import { content, dicts } from '../helpers/content.js';

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
  };
}

function fakeCtx({ save = {}, storage = memoryStorage() } = {}) {
  let current = { lang: 'zh-TW', scene: 'lobby', pos: null, inspected: [], kind: 'robot', name: '', cards: [], ...save };
  const toasts = [];
  return {
    content,
    keepStorage: storage,
    t: (key, vars) => `${key}${vars ? JSON.stringify(vars) : ''}`,
    getSave: () => current,
    featureData: (id) => current.ext?.[id],
    setFeatureData: (id, value) => { current = { ...current, ext: { ...current.ext, [id]: value } }; },
    showToast: (text) => toasts.push(text),
    toasts,
  };
}

/** 六選三的全部組合。 */
function allCombos() {
  const ids = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'];
  const out = [];
  for (let a = 0; a < 6; a += 1) for (let b = a + 1; b < 6; b += 1) for (let c = b + 1; c < 6; c += 1) out.push([ids[a], ids[b], ids[c]]);
  return out;
}

describe('成就清單', () => {
  it('已知的成就都在，名字與說明兩種語言都有', () => {
    const ids = content.achievements.map((a) => a.id);
    expect(ids).toEqual(expect.arrayContaining(['fast-run', 'all-combos', 'walls', 'stone-100', 'eggs-37']));
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of content.achievements) {
      for (const key of [a.title, a.body, 'ach.title', 'ach.count', 'ach.locked', 'ach.toast']) {
        expect(lookup(dicts['zh-TW'], key), `zh-TW ${key}`).toBeTypeOf('string');
        expect(lookup(dicts.en, key), `en ${key}`).toBeTypeOf('string');
      }
    }
  });
});

describe('解開（純函式）', () => {
  const known = ['a', 'b'];

  it('不認得的、已經解開的都不變', () => {
    expect(addUnlock({}, 'a', known, 5)).toEqual({ unlocked: { a: 5 }, added: true });
    const once = { a: 5 };
    expect(addUnlock(once, 'a', known, 9)).toEqual({ unlocked: once, added: false });
    expect(addUnlock(once, 'zzz', known, 9)).toEqual({ unlocked: once, added: false });
  });

  it('讀存檔時只留認得的 id 與正的時間；兩份併起來留比較早的時間', () => {
    expect(cleanUnlocked({ a: 5, b: 'x', c: 3, d: -1 }, known)).toEqual({ a: 5 });
    expect(cleanUnlocked([1, 2], known)).toEqual({});
    expect(cleanUnlocked(null)).toEqual({});
    expect(mergeUnlocked({ a: 5, b: 2 }, { a: 3, c: 9 })).toEqual({ a: 3, b: 2, c: 9 });
  });

  it('本機那份讀寫：壞掉的、丟錯的儲存空間都當作空的', () => {
    const storage = memoryStorage({ [KEEP_KEY]: '{bad json' });
    expect(readKeep(storage)).toEqual({});
    expect(writeKeep(storage, { stone: 3 })).toBe(true);
    expect(writeKeep(storage, { achievements: { a: 1 } })).toBe(true);
    expect(readKeep(storage)).toEqual({ stone: 3, achievements: { a: 1 } });
    const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
    expect(readKeep(broken)).toEqual({});
    expect(writeKeep(broken, { stone: 1 })).toBe(false);
    expect(writeKeep(null, { stone: 1 })).toBe(false);
  });
});

describe('unlock(ctx, id)', () => {
  it('存進 ext.achievements 與本機那份、跳提示；第二次與不認得的回傳 false', () => {
    const storage = memoryStorage();
    const ctx = fakeCtx({ storage });
    expect(unlock(ctx, 'walls', 1000)).toBe(true);
    expect(ctx.getSave().ext.achievements).toEqual({ walls: 1000 });
    expect(JSON.parse(storage.getItem(KEEP_KEY)).achievements).toEqual({ walls: 1000 });
    expect(ctx.toasts[0]).toContain('ach.toast');
    expect(unlock(ctx, 'walls', 2000)).toBe(false);
    expect(unlock(ctx, 'no-such-thing')).toBe(false);
    expect(ctx.getSave().ext.achievements).toEqual({ walls: 1000 });
  });

  it('存檔寫出去再讀回來，解開的還在（舊存檔沒有這欄也讀得到）', () => {
    const ctx = fakeCtx({ storage: memoryStorage() });
    unlock(ctx, 'finale', 1234);
    const back = parseSave(serializeSave(ctx.getSave()), content);
    expect(back.ext.achievements).toEqual({ finale: 1234 });
    expect(cleanExt({ achievements: { finale: 1234 } })).toEqual({ achievements: { finale: 1234 } });
    const old = parseSave(JSON.stringify({ v: 1, lang: 'zh-TW', scene: 'lobby', inspected: [], cards: [] }), content);
    expect(old.ext).toBeUndefined();
  });

  it('「從頭開始」清掉 ext 之後，開始遊戲時從本機那份併回來', () => {
    const storage = memoryStorage({ [KEEP_KEY]: JSON.stringify({ achievements: { 'stone-100': 7, bogus: 1 } }) });
    const ctx = fakeCtx({ storage });
    expect(unlockedOf(ctx)).toEqual({ 'stone-100': 7 });
    achievements.onStart(ctx);
    expect(ctx.getSave().ext.achievements).toEqual({ 'stone-100': 7 });
  });
});

describe('防守房間的資料（ext.defend）', () => {
  it('組合正規化：三道不重複、都認得才算', () => {
    expect(comboKey(['m5', 'm1', 'm4'])).toBe('m1+m4+m5');
    expect(comboKey('m4,m1,m5')).toBe('m1+m4+m5');
    expect(comboKey('m1+m4+m5')).toBe('m1+m4+m5');
    expect(comboKey(['m1', 'm1', 'm4'])).toBeNull();
    expect(comboKey(['m1', 'm4'])).toBeNull();
    expect(comboKey(['m1', 'm4', 'm9'])).toBeNull();
    expect(comboKey(42)).toBeNull();
  });

  it('20 種組合都試過才解開（陣列、字串、物件的鍵都接受，重複的只算一次）', () => {
    const combos = allCombos();
    expect(combos).toHaveLength(20);
    expect(autoUnlocks({ ext: { defend: { tried: combos.slice(0, 19) } } })).toEqual([]);
    expect(autoUnlocks({ ext: { defend: { tried: [...combos.slice(0, 19), combos[0]] } } })).toEqual([]);
    expect(autoUnlocks({ ext: { defend: { tried: combos } } })).toEqual(['all-combos']);
    expect(triedCombos({ combos: combos.map((c) => c.join('+')) }).size).toBe(20);
    expect(triedCombos({ tried: Object.fromEntries(combos.map((c) => [c.join(','), 1])) }).size).toBe(20);
    expect(triedCombos(undefined).size).toBe(0);
  });

  it('玩家最後蓋的三道', () => {
    expect(lastBuilt({ built: ['m4', 'm1', 'm5'] })).toEqual(['m4', 'm1', 'm5']);
    expect(lastBuilt({ last: 'm2+m3+m6' })).toEqual(['m2', 'm3', 'm6']);
    expect(lastBuilt({ built: ['m4'] })).toBeNull();
    expect(lastBuilt(null)).toBeNull();
  });

  it('三道牆蓋完：旗標，或三個數字都到 200', () => {
    expect(wallsDone({ wallsDone: true })).toBe(true);
    expect(wallsDone({ walls: { done: true } })).toBe(true);
    expect(wallsDone({ walls: [200, 200, 200] })).toBe(true);
    expect(wallsDone({ walls: { 'wall-98': 200, 'wall-83': 200, 'wall-147': 200 } })).toBe(true);
    expect(wallsDone({ walls: [98, 200, 200] })).toBe(false);
    expect(wallsDone({ walls: [200, 200] })).toBe(false);
    expect(wallsDone({})).toBe(false);
    expect(autoUnlocks({ ext: { defend: { walls: [200, 200, 200] } } })).toEqual(['walls']);
  });

  it('tick 每秒看一次存檔，自己解開', () => {
    const ctx = fakeCtx({ save: { ext: { defend: { walls: [200, 200, 200], tried: allCombos() } } } });
    achievements.onStart(ctx);
    achievements.tick(ctx, { now: 5000, dt: 0.016 });
    expect(Object.keys(ctx.getSave().ext.achievements).sort()).toEqual(['all-combos', 'walls']);
  });
});
