// @ts-check
// 存檔寫入與輪詢：寫得少，但存檔內容、回傳值、跨分頁的安全都跟原本一樣。
// - createSaveStore：內容沒變就不 setItem，條件是「跟上一次自己寫的一樣，而且 storage 裡現在還是那一串」；每次 set 只讀一次 storage。
// - 寫進 storage 的字串跟原本的算法（serializeSave：整份 ext 再 cleanExt 一次）逐字相同；cleanExt 改用 fitExt 之後結果不變。
// - 成就備份（pixel-postmortem-keep）放在記憶體：重複讀不碰 storage；自己寫、別的分頁寫（storage 事件）都會更新。
// - 已經解開的成就再 unlock 一次：完全不碰 storage。每秒的檢查在存檔沒變時不重算，變了的那一次照樣解開。
// - 主線計時：onSave 帶出去的是複製的一份，存檔之後 30 秒內不再另外寫一次。
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanExt, createSaveStore, decodeSave, emptySave, EXT_MAX_CHARS, fitExt, SAVE_KEY, serializeSave,
} from '../../public/js/game/save.js';
import achievements, {
  createSaveWatch, KEEP_KEY, readKeep, resetKeepCache, resetToasts, unlock, unlockedOf, writeKeep,
} from '../../public/js/game/features/achievements.js';
import feats from '../../public/js/game/features/feats.js';
import collection from '../../public/js/game/features/collection.js';
import plaza from '../../public/js/game/features/plaza.js';
import { defenseUnlocks, wallsDone } from '../../public/js/game/defense-progress.js';
import { content } from '../helpers/content.js';

const SAVES = new URL('../fixtures/saves/', import.meta.url);

/** 會數讀寫次數的假 localStorage（分鍵）。 @param {Record<string, string>} [initial] */
function countingStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  /** @type {Record<string, { get: number, set: number }>} */
  let counts = {};
  let failing = false;
  const row = (/** @type {string} */ key) => (counts[key] ??= { get: 0, set: 0 });
  const storage = {
    getItem: (/** @type {string} */ key) => { row(key).get += 1; return data.get(key) ?? null; },
    setItem: (/** @type {string} */ key, /** @type {string} */ value) => {
      row(key).set += 1;
      if (failing) throw new Error('QuotaExceededError');
      data.set(key, String(value));
    },
    removeItem: (/** @type {string} */ key) => { data.delete(key); },
  };
  return {
    storage: /** @type {Storage} */ (/** @type {unknown} */ (storage)),
    data,
    /** 之後的 setItem 要不要丟錯。 @param {boolean} on */
    fail(on) { failing = on; },
    /** 到現在的次數，然後歸零。 @param {string} key */
    take(key) { const out = counts[key] ?? { get: 0, set: 0 }; delete counts[key]; return out; },
    total() { const out = Object.values(counts).reduce((s, r) => ({ get: s.get + r.get, set: s.set + r.set }), { get: 0, set: 0 }); counts = {}; return out; },
  };
}

const BASE = /** @type {import('../../public/js/game/save.js').SaveData} */ ({
  lang: 'zh-TW', scene: 'lobby', pos: [100, 200], inspected: ['lobby/guide'], kind: 'robot', name: '', cards: [], ext: { other: { keep: 1 } },
});

describe('createSaveStore：內容沒變就不寫', () => {
  it('同樣的內容第二次不 setItem，回傳值照樣是 true；每次 set 只讀一次 storage', () => {
    const { storage, take } = countingStorage();
    const store = createSaveStore(storage, BASE);
    expect(store.set({ ...BASE })).toBe(true);
    expect(take(SAVE_KEY)).toEqual({ get: 1, set: 1 }); // 開機後第一次一定寫
    expect(store.set({ ...BASE })).toBe(true);
    expect(store.set({ ...BASE, ext: { other: { keep: 1 } } })).toBe(true);
    expect(take(SAVE_KEY)).toEqual({ get: 2, set: 0 });
    expect(store.writeFailed).toBe(false);
    expect(store.set({ ...BASE, pos: [101, 200] })).toBe(true);
    expect(take(SAVE_KEY)).toEqual({ get: 1, set: 1 });
  });

  it('別的分頁刪掉或蓋掉存檔：內容跟上一次寫的一樣也照樣寫回去', () => {
    const { storage, data, take } = countingStorage();
    const store = createSaveStore(storage, BASE);
    store.set({ ...BASE });
    const mine = data.get(SAVE_KEY);
    data.delete(SAVE_KEY); // 別的分頁刪掉
    expect(store.set({ ...BASE })).toBe(true);
    expect(data.get(SAVE_KEY)).toBe(mine);
    data.set(SAVE_KEY, serializeSave({ ...BASE, scene: 'plaza' })); // 別的分頁寫了同版的別份進度
    expect(store.set({ ...BASE })).toBe(true);
    expect(data.get(SAVE_KEY)).toBe(mine);
    expect(take(SAVE_KEY)).toEqual({ get: 3, set: 3 });
    store.set({ ...BASE }); // storage 又是自己寫的那一串了
    expect(take(SAVE_KEY)).toEqual({ get: 1, set: 0 });
  });

  it('寫入失敗過之後，同樣的內容下一次照樣重試；模組資料存不下時不寫也回傳 false', () => {
    const { storage, data } = countingStorage();
    let blocked = true;
    const real = storage.setItem;
    storage.setItem = (key, value) => { if (blocked) throw new Error('full'); real(key, value); };
    const store = createSaveStore(storage, BASE);
    expect(store.set({ ...BASE })).toBe(false);
    expect(store.writeFailed).toBe(true);
    blocked = false;
    expect(store.set({ ...BASE })).toBe(true);
    expect(data.get(SAVE_KEY)).toBe(serializeSave(BASE));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const big = { ...BASE, ext: { other: { keep: 'x'.repeat(EXT_MAX_CHARS + 1) } } };
    expect(store.set(big)).toBe(false);
    expect(store.set({ ...big })).toBe(false); // 內容一樣沒有再寫，結果照樣是「沒有完整寫進去」
    expect(warn).toHaveBeenCalledTimes(2);
    expect(data.get(SAVE_KEY)).toBe(serializeSave(BASE)); // 存不下的模組留著上一次的值
    warn.mockRestore();
  });

  it('hasStorage：沒有 storage 時是 false（game.js 用來決定要不要排重試）', () => {
    expect(createSaveStore(null, BASE).hasStorage).toBe(false);
    expect(createSaveStore(countingStorage().storage, BASE).hasStorage).toBe(true);
  });

  it('stage：只換記憶體、不碰 storage，回傳資料存不存得下；之後的 set 把它一起寫進去', () => {
    const { storage, data, total } = countingStorage();
    const store = createSaveStore(storage, BASE);
    expect(store.stage({ ...BASE, ext: { ...BASE.ext, plaza: { run: { ms: 0 } } } })).toBe(true);
    expect(store.get().ext?.plaza).toEqual({ run: { ms: 0 } });
    expect(total()).toEqual({ get: 0, set: 0 });
    expect(store.stage({ ...store.get(), ext: { ...store.get().ext, big: 'x'.repeat(EXT_MAX_CHARS + 1) } })).toBe(false);
    expect(store.set({ ...BASE, ext: { ...BASE.ext, plaza: { run: { ms: 0 } } } })).toBe(true);
    expect(JSON.parse(/** @type {string} */ (data.get(SAVE_KEY))).ext).toEqual({ other: { keep: 1 }, plaza: { run: { ms: 0 } } });
  });

  it('stage 幾次再 set，寫進去的字串跟一筆一筆 set 一樣（同一個模組先存得下、再存不下：留前面那一份）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const big = 'x'.repeat(EXT_MAX_CHARS + 1);
    /** @type {Array<Record<string, unknown>>} 每一步的 ext */
    const steps = [
      { ...BASE.ext, mod: { n: 1 } },
      { ...BASE.ext, mod: big },
      { ...BASE.ext, mod: big, late: [1, 2] },
      { late: big, mod: { n: 2 }, other: big },
    ];
    for (let last = 0; last < steps.length; last += 1) {
      const one = countingStorage();
      const byOne = createSaveStore(one.storage, BASE);
      const merged = countingStorage();
      const byStage = createSaveStore(merged.storage, BASE);
      const results = [];
      for (let i = 0; i <= last; i += 1) {
        const next = /** @type {any} */ ({ ...BASE, ext: steps[i] });
        const ok = byOne.set(next);
        results.push(ok === (i < last ? byStage.stage(next) : byStage.set(next)));
      }
      expect(results.every(Boolean)).toBe(true);
      expect(merged.data.get(SAVE_KEY)).toBe(one.data.get(SAVE_KEY));
      expect(merged.total().set).toBe(1);
      // 之後再寫一筆存不下的：頂替用的那一份也要一樣
      const after = /** @type {any} */ ({ ...BASE, ext: { mod: big, late: big, other: big } });
      expect(byStage.set(after)).toBe(byOne.set(after));
      expect(merged.data.get(SAVE_KEY)).toBe(one.data.get(SAVE_KEY));
    }
    warn.mockRestore();
  });

  it('stage 之後那一次寫失敗：沒寫進去的資料不會被拿來頂替', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { storage, data, fail } = countingStorage();
    const store = createSaveStore(storage, BASE);
    const big = 'x'.repeat(EXT_MAX_CHARS + 1);
    store.stage(/** @type {any} */ ({ ...BASE, ext: { ...BASE.ext, mod: { n: 1 } } }));
    fail(true);
    expect(store.set(/** @type {any} */ ({ ...BASE, ext: { ...BASE.ext, mod: big } }))).toBe(false);
    fail(false);
    expect(store.set(/** @type {any} */ ({ ...BASE, ext: { ...BASE.ext, mod: big } }))).toBe(false);
    expect(JSON.parse(/** @type {string} */ (data.get(SAVE_KEY))).ext).toEqual(BASE.ext);
    warn.mockRestore();
  });
});

describe('寫進 storage 的字串逐字不變', () => {
  /** 改之前的 cleanExt（原樣抄下來當對照）。 @param {unknown} raw */
  function oldCleanExt(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    /** @type {Record<string, any>} */
    const ext = {};
    for (const [id, value] of Object.entries(raw)) {
      if (!/^[a-z][a-z0-9-]{0,31}$/.test(id) || value === undefined) continue;
      let text;
      try { text = JSON.stringify(value); } catch { continue; }
      if (typeof text === 'string' && text.length <= EXT_MAX_CHARS) ext[id] = JSON.parse(text);
    }
    return Object.keys(ext).length ? ext : undefined;
  }
  /** 改之前 store 寫的字串：fitExt 之後整份再 cleanExt 一次（serializeSave 現在還是這樣算）。 @param {any} save @param {any} stored */
  const oldText = (save, stored) => serializeSave({ ...save, ext: fitExt(save.ext, stored).ext });

  const cyclic = /** @type {any} */ ({});
  cyclic.self = cyclic;
  const ODD = [
    undefined, null, [], 'x', 3, {},
    { a: 1, 'Bad': 2, '9x': 3, [`a${'b'.repeat(32)}`]: 4, ok: undefined },
    { deep: { n: [1, -0, 1e21, null, 'é', '\ud800'], d: new Date(0), u: undefined, f() {}, nan: Number.NaN } },
    { big: 'x'.repeat(EXT_MAX_CHARS), over: 'x'.repeat(EXT_MAX_CHARS - 1), fine: 'y' },
    { cyc: cyclic, bigint: /** @type {any} */ (10n), fn: /** @type {any} */ (() => 1), keep: { 2: 'b', 1: 'a', z: 0 } },
  ];

  it('cleanExt 改用 fitExt 之後，各種奇怪的 ext 結果都跟原本一樣', () => {
    for (const raw of ODD) expect(cleanExt(raw)).toEqual(oldCleanExt(raw));
    for (const raw of ODD) expect(JSON.stringify(cleanExt(raw))).toBe(JSON.stringify(oldCleanExt(raw)));
  });

  it('每一份範例存檔：store 寫出來的字串跟原本的算法一樣', () => {
    const files = readdirSync(SAVES).filter((f) => f.endsWith('.json'));
    expect(files.length).toBeGreaterThan(5);
    for (const file of files) {
      const { save } = decodeSave(readFileSync(new URL(file, SAVES), 'utf8'), content);
      if (!save) continue;
      const { storage, data } = countingStorage();
      const store = createSaveStore(storage, save);
      store.set({ ...save, pos: save.pos ? [save.pos[0] + 0.26, save.pos[1]] : null });
      expect(data.get(SAVE_KEY), file).toBe(oldText(store.get(), save.ext));
      expect(decodeSave(data.get(SAVE_KEY), content).save, file).toEqual(decodeSave(oldText(store.get(), save.ext), content).save);
    }
  });

  it('開機的 ext 與之後寫的 ext 不管多奇怪（存不下、轉不成 JSON、id 不對），字串都跟原本的算法一樣', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const initial of ODD) {
      for (const next of ODD) {
        const { storage, data } = countingStorage();
        const start = /** @type {any} */ ({ ...BASE, ext: initial });
        const store = createSaveStore(storage, start);
        store.set(/** @type {any} */ ({ ...BASE, ext: next }));
        let want;
        try { want = oldText({ ...BASE, ext: next }, isPlain(initial) ? initial : undefined); } catch { want = undefined; } // 整份轉不成 JSON（BigInt）：原本也是寫不進去
        expect(data.get(SAVE_KEY)).toBe(want);
        // 再寫一次別的：頂替用的「上一次寫進去的 ext」也跟原本一致
        const prev = /** @type {Record<string, any> | undefined} */ (isPlain(initial) ? initial : undefined);
        const before = want === undefined ? prev : fitExt(next, prev).ext;
        const third = { ...BASE, scene: 'plaza', ext: { .../** @type {object} */ (isPlain(next) ? next : {}), big: 'x'.repeat(EXT_MAX_CHARS + 5) } };
        store.set(/** @type {any} */ (third));
        let wantThird;
        try { wantThird = oldText(third, before); } catch { wantThird = want; }
        expect(data.get(SAVE_KEY)).toBe(wantThird);
      }
    }
    warn.mockRestore();
  });

  /** @param {unknown} v */
  function isPlain(v) { return Boolean(v) && typeof v === 'object' && !Array.isArray(v); }
});

/** 接到真的 createSaveStore 的假 ctx（存檔服務跟 game.js 一樣）。 @param {Storage} storage @param {any} [save] */
function tab(storage, save = { ...BASE, ext: {} }) {
  const store = createSaveStore(storage, save);
  /** @type {string[]} */
  const toasts = [];
  const ctx = /** @type {any} */ ({
    content, keepStorage: storage, running: true,
    t: (/** @type {string} */ key) => key,
    game: { sceneId: save.scene ?? 'lobby', scene: content.scenes[save.scene ?? 'lobby'], inspected: new Set(save.inspected), cards: [...save.cards], player: { pos: [100, 200] }, replay: null },
    visible: [], replaying: () => false, reduced: () => true,
    getSave: store.get, setSave: store.set, saveWritable: () => store.writable(), playTime: () => 0,
    featureData: (/** @type {string} */ id) => store.get().ext?.[id],
    setFeatureData: (/** @type {string} */ id, /** @type {unknown} */ value) => store.set({ ...store.get(), ext: { ...store.get().ext, [id]: value } }),
    persist: (/** @type {Record<string, unknown> | undefined} */ ext) => store.set({ ...store.get(), ...(ext ? { ext: { ...store.get().ext, ...ext } } : {}) }),
    showToast: (/** @type {string} */ text) => toasts.push(text),
    refreshObjects: () => {},
  });
  return { ctx, store, toasts };
}

describe('成就備份放在記憶體', () => {
  beforeEach(() => { vi.stubGlobal('document', undefined); resetKeepCache(); resetToasts(); });
  afterEach(() => { vi.unstubAllGlobals(); resetKeepCache(); resetToasts(); });

  it('同一個 storage 重複讀只碰一次；寫的時候重新讀 storage 再併，寫完記憶體就是新的', () => {
    const { storage, data, take } = countingStorage({ [KEEP_KEY]: JSON.stringify({ stone: 3 }) });
    expect(readKeep(storage)).toEqual({ stone: 3 });
    expect(readKeep(storage)).toEqual({ stone: 3 });
    expect(take(KEEP_KEY)).toEqual({ get: 1, set: 0 });
    data.set(KEEP_KEY, JSON.stringify({ stone: 9, achievements: { finale: 5 } })); // 別的分頁剛寫，storage 事件還沒到
    expect(writeKeep(storage, { extra: 1 })).toBe(true);
    expect(JSON.parse(/** @type {string} */ (data.get(KEEP_KEY)))).toEqual({ stone: 9, achievements: { finale: 5 }, extra: 1 }); // 沒有蓋掉別的分頁寫的
    take(KEEP_KEY);
    expect(readKeep(storage)).toEqual({ stone: 9, achievements: { finale: 5 }, extra: 1 });
    expect(take(KEEP_KEY)).toEqual({ get: 0, set: 0 });
  });

  it('讀不到（getItem 丟錯）當作空的，而且不記下來，下次再讀', () => {
    let broken = true;
    const storage = /** @type {Storage} */ (/** @type {unknown} */ ({
      getItem: () => { if (broken) throw new Error('denied'); return JSON.stringify({ stone: 4 }); }, setItem() {},
    }));
    expect(readKeep(storage)).toEqual({});
    broken = false;
    expect(readKeep(storage)).toEqual({ stone: 4 });
  });

  it('別的分頁寫了（window 的 storage 事件）：記憶體那一份跟著換', () => {
    /** @type {((event: any) => void)[]} */
    const listeners = [];
    vi.stubGlobal('addEventListener', (/** @type {string} */ type, /** @type {(event: any) => void} */ fn) => { if (type === 'storage') listeners.push(fn); });
    const { storage, data, take } = countingStorage({ [KEEP_KEY]: JSON.stringify({ achievements: { walls: 1 } }) });
    const { ctx } = tab(storage);
    expect(unlockedOf(ctx)).toEqual({ walls: 1 });
    expect(listeners).toHaveLength(1);
    data.set(KEEP_KEY, JSON.stringify({ achievements: { walls: 1, finale: 2 } }));
    expect(unlockedOf(ctx)).toEqual({ walls: 1 }); // 事件還沒到：還是舊的
    listeners[0]({ key: 'something-else', storageArea: storage });
    expect(unlockedOf(ctx)).toEqual({ walls: 1 });
    listeners[0]({ key: KEEP_KEY, storageArea: storage });
    expect(unlockedOf(ctx)).toEqual({ walls: 1, finale: 2 });
    data.delete(KEEP_KEY);
    listeners[0]({ key: null, storageArea: storage }); // 別的分頁清掉整個 storage
    expect(unlockedOf(ctx)).toEqual({});
    take(KEEP_KEY);
    readKeep(storage);
    readKeep(storage);
    expect(take(KEEP_KEY)).toEqual({ get: 0, set: 0 });
    expect(listeners).toHaveLength(1); // 只接一次
  });

  it('已經解開的成就再 unlock：回傳 false，兩個鍵都完全不碰', () => {
    const { storage, total } = countingStorage();
    const { ctx, toasts } = tab(storage);
    expect(unlock(ctx, 'walls', 1000)).toBe(true);
    expect(toasts).toHaveLength(1);
    total();
    for (let i = 0; i < 50; i += 1) expect(unlock(ctx, 'walls', 2000 + i)).toBe(false);
    expect(unlock(ctx, 'not-an-achievement')).toBe(false);
    expect(total()).toEqual({ get: 0, set: 0 });
    expect(toasts).toHaveLength(1);
  });

  it('別的分頁剛解開同一個成就（storage 事件還沒到）：這邊不會再解開一次', () => {
    const { storage, data } = countingStorage();
    const { ctx, toasts } = tab(storage);
    expect(unlockedOf(ctx)).toEqual({}); // 記憶體那一份是空的
    data.set(KEEP_KEY, JSON.stringify({ achievements: { walls: 77 }, stone: 5 }));
    expect(unlock(ctx, 'walls', 9999)).toBe(false);
    expect(toasts).toEqual([]);
    expect(unlock(ctx, 'finale', 9999)).toBe(true); // 真的是新的：照樣解開，而且別的分頁寫的都還在
    expect(JSON.parse(/** @type {string} */ (data.get(KEEP_KEY)))).toEqual({ achievements: { finale: 9999, walls: 77 }, stone: 5 });
  });
});

/** tick 掛鉤收到的資訊。 @param {number} now @returns {any} */
const at = (now) => ({ now, dt: 0.016 });

describe('每秒的檢查：沒變就不重算，也不碰 storage', () => {
  beforeEach(() => { vi.stubGlobal('document', undefined); resetKeepCache(); resetToasts(); });
  afterEach(() => { vi.unstubAllGlobals(); resetKeepCache(); resetToasts(); });

  it('createSaveWatch：第一次、存檔換了、多了旗標、多了卡、本機那份換了，才算有變', () => {
    const { storage } = countingStorage();
    const { ctx } = tab(storage);
    const watch = createSaveWatch();
    expect(watch.changed(ctx)).toBe(true);
    expect(watch.changed(ctx)).toBe(false);
    ctx.setFeatureData('feats', { flags: [] });
    expect(watch.changed(ctx)).toBe(true);
    ctx.game.inspected.add('lobby/terminal'); // 還沒存檔的旗標
    expect(watch.changed(ctx)).toBe(true);
    ctx.game.cards = [...ctx.game.cards, 'ev-nextchat'];
    expect(watch.changed(ctx)).toBe(true);
    writeKeep(storage, { stone: 1 });
    expect(watch.changed(ctx)).toBe(true);
    expect(watch.changed(ctx)).toBe(false);
    watch.reset();
    expect(watch.changed(ctx)).toBe(true);
  });

  it('成就全部解開的存檔站著 60 秒：成就、特技、收集三個檢查加起來讀寫 0 次', () => {
    const when = 1765400000000;
    const all = Object.fromEntries((content.achievements ?? []).map((/** @type {{ id: string }} */ a, /** @type {number} */ i) => [a.id, when + i]));
    const { storage, total } = countingStorage({ [KEEP_KEY]: JSON.stringify({ achievements: all }) });
    const { ctx, toasts } = tab(storage, { ...BASE, scene: 'plaza', ext: { achievements: all, defend: { tried: [], walls: {} } } });
    for (const feature of [achievements, feats, collection]) feature.onStart?.(ctx);
    for (const feature of [achievements, feats, collection]) feature.tick?.(ctx, at(1000));
    total();
    for (let now = 2000; now <= 62_000; now += 1000) {
      for (const feature of [achievements, feats, collection]) feature.tick?.(ctx, at(now));
    }
    expect(total()).toEqual({ get: 0, set: 0 });
    expect(toasts).toEqual([]);
  });

  it('存檔變了的下一次檢查照樣解開（時機跟原本一樣：最多晚一秒）', () => {
    const defense = /** @type {NonNullable<typeof content.defense>} */ (content.defense);
    const { storage } = countingStorage();
    const { ctx, toasts } = tab(storage);
    achievements.onStart?.(ctx);
    achievements.tick?.(ctx, at(1000));
    achievements.tick?.(ctx, at(2000));
    expect(unlockedOf(ctx).walls).toBeUndefined();
    const done = Object.fromEntries(defense.walls.map((/** @type {{ id: string, total: number }} */ w) => [w.id, w.total]));
    ctx.setFeatureData('defend', { built: [], tried: [], walls: done, achievement: false });
    achievements.tick?.(ctx, at(2500)); // 還沒到一秒：不檢查
    expect(unlockedOf(ctx).walls).toBeUndefined();
    achievements.tick?.(ctx, at(3000));
    expect(unlockedOf(ctx).walls).toBeGreaterThan(0);
    expect(toasts).toHaveLength(1);
  });

  it('defenseUnlocks 只讀一次防守進度，結果跟分開問一樣', () => {
    const defense = /** @type {NonNullable<typeof content.defense>} */ (content.defense);
    const done = Object.fromEntries(defense.walls.map((/** @type {{ id: string, total: number }} */ w) => [w.id, w.total]));
    expect(defenseUnlocks(defense, { walls: done }, 20)).toEqual(['walls']);
    expect(wallsDone(defense, { walls: done })).toBe(true);
    expect(defenseUnlocks(defense, { wallsDone: true, tried: [] }, 0)).toEqual(['all-combos', 'walls']);
    expect(defenseUnlocks(defense, {}, 20)).toEqual([]);
    expect(defenseUnlocks(null, { walls: done }, 0)).toEqual([]);
    expect(wallsDone({ measures: [], limit: 3, walls: [] }, {})).toBe(false);
  });
});

describe('主線計時：原地累加、存檔時才複製', () => {
  beforeEach(() => { vi.stubGlobal('document', undefined); resetKeepCache(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); resetKeepCache(); });

  it('存檔裡的 run 是當下的一份，之後時間繼續走不會改到它；每次存檔之後 30 秒內不另外再寫', () => {
    let clock = 10_000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const { storage, take } = countingStorage();
    const { ctx, store } = tab(storage, { ...emptySave('zh-TW'), scene: 'lobby', ext: {} });
    ctx.playTime = () => clock;
    plaza.onStart?.(ctx);
    expect(store.get().ext?.plaza).toEqual({ run: { ms: 0 } });
    take(SAVE_KEY);
    const held = store.get().ext?.plaza.run;
    /** @param {number} ms */
    const tick = (ms) => { clock += ms; plaza.tick?.(ctx, { now: clock, dt: ms / 1000, frozen: false }); };
    for (let i = 0; i < 20; i += 1) tick(1000);
    expect(held).toEqual({ ms: 0 }); // 記憶體裡的存檔沒有被原地改到
    expect(take(SAVE_KEY).set).toBe(0);
    // 存檔（persist 會經過 onSave）：帶出目前的時間，而且是複製的
    const saved = /** @type {any} */ (plaza.onSave?.(ctx, store.get()));
    expect(saved.ext.plaza.run).toEqual({ ms: 20_000 });
    tick(1000);
    expect(saved.ext.plaza.run).toEqual({ ms: 20_000 });
    // onSave 之後重新數 30 秒：原本（不重設）再過 10 秒就會另外寫一次
    for (let i = 0; i < 29; i += 1) tick(1000);
    expect(take(SAVE_KEY).set).toBe(0);
    tick(1000);
    expect(take(SAVE_KEY).set).toBe(1);
    expect(store.get().ext?.plaza).toEqual({ run: { ms: 51_000 } });
  });
});
