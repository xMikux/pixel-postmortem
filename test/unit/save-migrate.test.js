// 存檔版本與轉換步驟。
// 範例存檔在 test/fixtures/saves/（每一版至少一份）；test/fixtures/save-progress.json 是改成轉換步驟之前，
// 各模組自己做舊存檔相容時，同一批存檔讀進來的關鍵進度（test/helpers/save-progress.js 算的）。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  createSaveStore, decodeSave, emptySave, loadSave, migrateSave, MIGRATIONS, parseSave, readSave, SAVE_KEY, SAVE_VERSION, serializeSave,
} from '../../public/js/game/save.js';
import { lookup } from '../../public/js/engine/i18n.js';
import { content, dicts } from '../helpers/content.js';
import { fixtureNames, fixtureText, progressSummary } from '../helpers/save-progress.js';
import { memoryStorage } from '../helpers/storage.js';

const baseline = JSON.parse(readFileSync(new URL('../fixtures/save-progress.json', import.meta.url), 'utf8'));
const names = fixtureNames();

describe('版本號與轉換步驟清單', () => {
  it('每一版到下一版各一個步驟', () => {
    expect(Number.isInteger(SAVE_VERSION)).toBe(true);
    expect(MIGRATIONS).toHaveLength(SAVE_VERSION - 1);
    expect(Object.isFrozen(MIGRATIONS)).toBe(true);
  });

  it('寫出去的存檔帶著現在的版本號（欄位名還是 v）', () => {
    expect(JSON.parse(serializeSave(emptySave())).v).toBe(SAVE_VERSION);
  });

  it('每一版都有範例存檔（改存檔格式、升版本時要放一份新的）', () => {
    const versions = new Set(names.map((name) => JSON.parse(fixtureText(name)).v));
    for (let v = 1; v <= SAVE_VERSION; v++) expect(versions.has(v), `test/fixtures/saves/ 缺第 ${v} 版`).toBe(true);
  });

  it('每個步驟把版本號加一，不改傳進來的物件', () => {
    for (const name of names) {
      const data = JSON.parse(fixtureText(name));
      const copy = structuredClone(data);
      for (let v = data.v; v < SAVE_VERSION; v++) {
        const next = MIGRATIONS[v - 1]({ ...data, v }, content);
        expect(next.v).toBe(v + 1);
      }
      expect(data).toEqual(copy);
    }
  });
});

describe('範例存檔：每一版都轉得到最新版，關鍵進度不變', () => {
  it('基準涵蓋全部的範例存檔', () => {
    expect(Object.keys(baseline).sort()).toEqual(names);
  });

  for (const name of names) {
    it(name, () => {
      const raw = fixtureText(name);
      const original = JSON.parse(raw);
      const { save, newer } = decodeSave(raw, content);
      expect(newer).toBe(false);
      expect(save).not.toBeNull();
      if (!save) return;
      // 跟轉換之前（各模組自己做相容的時候）讀到的一模一樣
      expect(progressSummary(content, save)).toEqual(baseline[name]);
      // 原本的旗標一個都沒少；只會多出轉換步驟補上的
      for (const flag of original.inspected ?? []) expect(save.inspected).toContain(flag);
      // 存回去就是最新版；再讀一次不會再變（轉換只做一次）
      const again = serializeSave(save);
      expect(JSON.parse(again).v).toBe(SAVE_VERSION);
      expect(parseSave(again, content)).toEqual(save);
    });
  }
});

describe('第 1 版 → 第 2 版', () => {
  const step = (/** @type {any} */ data) => /** @type {any} */ (migrateSave({ v: 1, ...data }, content)?.data);

  it('<房間>/__enter、<房間>/entered → visited/<房間>（用轉換前的旗標算）', () => {
    expect(step({ inspected: ['plaza/__enter', 'interlude/__enter', 'lobby/guide'] }).inspected)
      .toEqual(['plaza/__enter', 'interlude/__enter', 'lobby/guide', 'visited/plaza', 'visited/interlude']);
    expect(step({ inspected: ['devroom/entered', 'visited/devroom'] }).inspected).toEqual(['devroom/entered', 'visited/devroom']);
    // 只有房間裡的調查旗標（有 devroom/entered 之前）：補 devroom/entered，但不補 visited/devroom（以前地圖也不列）
    expect(step({ inspected: ['devroom/easel'] }).inspected).toEqual(['devroom/easel', 'devroom/entered']);
  });

  it('房間裡的旗標或 ext.devroom 的資料 → devroom/entered；只有後台門的旗標不算', () => {
    const doors = ['devroom/door-open', 'devroom/door-found', 'devroom/door-hint'];
    expect(step({ inspected: doors }).inspected).toEqual(doors);
    expect(step({ inspected: [], ext: { devroom: { drawn: [], eaten: [], spot: [], crate: { seen: [] }, dressed: false } } }).inspected).toEqual([]);
    for (const devroom of [{ drawn: ['npc'] }, { eaten: ['cache-quiet'] }, { spot: ['a'] }, { crate: { seen: ['x'] } }, { dressed: true }]) {
      expect(step({ inspected: [], ext: { devroom } }).inspected, JSON.stringify(devroom)).toEqual(['devroom/entered']);
    }
    // 型別不對的不算
    expect(step({ ext: { devroom: { drawn: [1, null], dressed: 'yes' } } }).inspected).toEqual([]);
  });

  it('ext.stalls.collected 的舊扭蛋、抽籤 → ext.stalls.prizes，舊的那組拿掉，其他欄位照舊', () => {
    const out = step({ ext: { stalls: { collected: { gacha: [0, 2, 3, 99], omikuji: [4, 0], other: [1] }, prizes: { omikuji: ['kyo', 'daikyo'], shoot: ['cat'] } }, music: { muted: true } } });
    expect(out.ext.stalls).toEqual({
      collected: { other: [1] },
      prizes: { omikuji: ['kyo', 'daikyo', 'daikichi'], shoot: ['cat'], gacha: ['padlock', 'mfa'] },
    });
    expect(out.ext.music).toEqual({ muted: true });
    // 只有「卡住了」那句（不算獎品）：舊的拿掉，不多出 prizes
    expect(step({ ext: { stalls: { collected: { gacha: [3] } } } }).ext.stalls).toEqual({ collected: {} });
    // 沒有舊資料的不動
    const now = { collected: {}, prizes: { gacha: ['golden'] } };
    expect(step({ ext: { stalls: now } }).ext.stalls).toEqual(now);
  });

  it('缺欄位、壞掉的欄位、內容檔沒有 prizes：照樣轉，不丟錯', () => {
    expect(step({}).v).toBe(SAVE_VERSION);
    expect(step({ inspected: 'x', ext: 5 })).toMatchObject({ v: SAVE_VERSION, inspected: [], ext: 5 });
    expect(migrateSave({ v: 1, ext: { stalls: { collected: { gacha: [0] } } } }, { scenes: {} })?.data?.ext.stalls).toEqual({ collected: { gacha: [0] } });
    expect(parseSave(JSON.stringify({ v: 1, scene: 'lobby', inspected: ['plaza/__enter'] }), { scenes: { lobby: { walk: [0, 0, 640, 360] } } })?.inspected)
      .toEqual(['plaza/__enter', 'visited/plaza']);
  });
});

describe('比這個程式新的版本：不讀、不覆蓋、提示', () => {
  const future = JSON.stringify({ v: SAVE_VERSION + 1, lang: 'en', scene: 'lobby', inspected: ['lobby/guide'], cards: [], newField: { x: 1 } });

  it('decodeSave／readSave 說明是新版本；parseSave／loadSave 跟以前一樣回傳 null', () => {
    expect(decodeSave(future, content)).toEqual({ save: null, newer: true });
    expect(migrateSave(JSON.parse(future), content)).toEqual({ newer: true });
    const storage = memoryStorage({ [SAVE_KEY]: future });
    expect(readSave(storage, content)).toEqual({ save: null, newer: true });
    expect(loadSave(storage, content)).toBeNull();
    expect(parseSave(future, content)).toBeNull();
  });

  it('readOnly 的 store：改的只在記憶體，storage 裡新版本的存檔原封不動', () => {
    const storage = memoryStorage({ [SAVE_KEY]: future });
    const { newer } = readSave(storage, content);
    const store = createSaveStore(storage, emptySave('en'), { readOnly: newer });
    expect(store.readOnly).toBe(true);
    store.set({ ...emptySave('zh-TW'), scene: 'lobby', pos: [300, 260] });
    expect(store.get().scene).toBe('lobby');
    expect(storage.data.get(SAVE_KEY)).toBe(future);
    // 一般的 store 寫入前也會看一次：storage 裡是新版本，就轉成唯讀、不蓋掉
    const normal = createSaveStore(storage, emptySave('en'));
    expect(normal.readOnly).toBe(false);
    expect(normal.set(emptySave('en'))).toBe(true);
    expect(normal.readOnly).toBe(true);
    expect(storage.data.get(SAVE_KEY)).toBe(future);
  });

  it('store 建立之後，另一個分頁把存檔升到新版本：下一次寫入就停手，轉成唯讀並通知', () => {
    const storage = memoryStorage();
    let notified = 0;
    const store = createSaveStore(storage, emptySave('en'), { onReadOnly: () => { notified++; } });
    expect(store.set({ ...emptySave('en'), scene: 'lobby', pos: [300, 260] })).toBe(true);
    expect(JSON.parse(storage.data.get(SAVE_KEY) ?? '{}')).toMatchObject({ v: SAVE_VERSION, scene: 'lobby' });
    // 另一個分頁（新版程式）寫進新版本的存檔，帶著這個程式不認得的欄位
    storage.setItem(SAVE_KEY, future);
    expect(store.readOnly).toBe(false);
    expect(store.set({ ...emptySave('en'), scene: 'lobby', pos: [100, 260] })).toBe(true); // 更新按鈕照樣可以重新整理
    expect(store.readOnly).toBe(true);
    expect(notified).toBe(1);
    expect(storage.data.get(SAVE_KEY)).toBe(future);
    expect(store.get().pos).toEqual([100, 260]); // 記憶體照常更新，遊戲可以繼續玩
    // 之後的寫入都不碰 storage，也不重複通知
    store.set(emptySave('zh-TW'));
    expect(storage.data.get(SAVE_KEY)).toBe(future);
    expect(notified).toBe(1);
  });

  it('另一個分頁寫的是同版本或舊版本、壞掉的資料：照樣寫（只擋比較新的）', () => {
    for (const other of [serializeSave({ ...emptySave('en'), scene: 'lobby' }), JSON.stringify({ v: 1, scene: 'lobby' }), '{oops', JSON.stringify({ v: '9' })]) {
      const storage = memoryStorage();
      const store = createSaveStore(storage, emptySave('en'));
      storage.setItem(SAVE_KEY, other);
      expect(store.set(emptySave('zh-TW')), other).toBe(true);
      expect(store.readOnly, other).toBe(false);
      expect(JSON.parse(storage.data.get(SAVE_KEY) ?? '{}')).toMatchObject({ v: SAVE_VERSION, lang: 'zh-TW' });
    }
  });

  it('storage 讀寫被擋住（丟錯）或根本沒有：記憶體照常更新，回報沒寫成，不當成唯讀', () => {
    const blocked = {
      getItem: () => { throw new Error('SecurityError'); },
      setItem: () => { throw new Error('QuotaExceededError'); },
    };
    for (const storage of [blocked, null]) {
      const store = createSaveStore(/** @type {any} */ (storage), emptySave('en'));
      expect(store.set({ ...emptySave('en'), scene: 'lobby' })).toBe(false);
      expect(store.writeFailed).toBe(true);
      expect(store.readOnly).toBe(false);
      expect(store.get().scene).toBe('lobby');
    }
    // 讀得到、寫不進去
    let full = true;
    const readable = { getItem: () => null, setItem: () => { if (full) throw new Error('QuotaExceededError'); } };
    let changes = 0;
    const store = createSaveStore(/** @type {any} */ (readable), emptySave('en'), { onWriteChange: () => { changes++; } });
    expect(store.set(emptySave('zh-TW'))).toBe(false);
    expect(store.get().lang).toBe('zh-TW');
    expect(store.writeFailed).toBe(true);
    expect(store.set(store.get())).toBe(false);
    expect(changes).toBe(1);
    full = false;
    expect(store.set(store.get())).toBe(true);
    expect(store.writeFailed).toBe(false);
    expect(changes).toBe(2);
  });

  it('版本號壞掉的（不是正整數）：當作沒有存檔', () => {
    for (const v of [0, -1, 1.5, '1', null, undefined]) {
      expect(decodeSave(JSON.stringify({ v, scene: 'lobby' }), content), String(v)).toEqual({ save: null, newer: false });
    }
  });

  it('提示文字中英都有', () => {
    for (const lang of ['zh-TW', 'en']) {
      const text = lookup(dicts[lang], 'save.newer');
      expect(typeof text, lang).toBe('string');
      expect(text.length, lang).toBeGreaterThan(20);
    }
  });
});
