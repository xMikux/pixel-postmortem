// @ts-check
// 開機讀存檔分成三種：沒有存檔、讀取失敗（getItem 丟錯）、存檔損毀（讀得到但讀不懂）。
// 讀取失敗時，開機用的是空白狀態，但 storage 裡可能還有原本的進度：在重新讀到並解碼原檔之前都不准覆寫，
// 讀到之後原本的進度一律保留（設定照常寫），畫面提示重新整理。損毀的存檔照舊在下一次存檔時蓋掉。
import { describe, expect, it, vi } from 'vitest';
import { createSaveStore, decodeSave, emptySave, readSaveSnapshot, SAVE_KEY, serializeSave } from '../../public/js/game/save.js';
import { content } from '../helpers/content.js';
import { memoryStorage } from '../helpers/storage.js';

const ORIGINAL = serializeSave({
  ...emptySave('zh-TW'), scene: 'cache', pos: [300, 250], inspected: ['lobby/guide'], cards: ['ev-nextchat', 'ev-adminkey'],
});

/** getItem 前 failures 次丟錯，之後正常。 @param {Record<string, string>} initial @param {number} failures */
function flakyStorage(initial, failures) {
  const storage = memoryStorage(initial);
  const getItem = storage.getItem;
  let left = failures;
  const sets = vi.fn(storage.setItem);
  return Object.assign(storage, {
    getItem: (/** @type {string} */ key) => {
      if (left > 0) { left -= 1; throw new DOMException('denied', 'SecurityError'); }
      return getItem(key);
    },
    setItem: sets,
    sets,
  });
}

/** 照 main.js 的開機流程。 @param {ReturnType<typeof memoryStorage>} storage */
function boot(storage) {
  const snapshot = readSaveSnapshot(/** @type {any} */ (storage));
  const { save, newer } = snapshot.decode(content, 'zh-TW');
  let changes = 0;
  const store = createSaveStore(/** @type {any} */ (storage), save ?? emptySave('zh-TW'), {
    readOnly: newer, content, synced: { raw: snapshot.raw, save }, onWriteChange: () => { changes += 1; },
  });
  return { snapshot, store, changes: () => changes };
}

describe('開機讀存檔', () => {
  it('分得出沒有存檔、讀取失敗、存檔損毀', () => {
    expect(readSaveSnapshot(/** @type {any} */ (memoryStorage())).status).toBe('none');
    expect(readSaveSnapshot(/** @type {any} */ (flakyStorage({ [SAVE_KEY]: ORIGINAL }, 1))).status).toBe('failed');
    expect(readSaveSnapshot(/** @type {any} */ (memoryStorage({ [SAVE_KEY]: '{oops' }))).status).toBe('corrupt');
    expect(readSaveSnapshot(/** @type {any} */ (memoryStorage({ [SAVE_KEY]: '{"v":"x"}' }))).status).toBe('corrupt');
    expect(readSaveSnapshot(/** @type {any} */ (memoryStorage({ [SAVE_KEY]: ORIGINAL }))).status).toBe('ok');
  });

  it('第一次讀取失敗：之後改暱稱不會蓋掉原本的卡片與位置，暱稱照樣寫上去', () => {
    const storage = flakyStorage({ [SAVE_KEY]: ORIGINAL }, 1);
    const { store, changes } = boot(storage);
    expect(store.get().cards).toEqual([]);
    expect(store.set({ ...store.get(), name: '阿明' })).toBe(true);
    const now = /** @type {any} */ (decodeSave(storage.getItem(SAVE_KEY), content).save);
    expect(now.cards).toEqual(['ev-nextchat', 'ev-adminkey']);
    expect(now.scene).toBe('cache');
    expect(now.name).toBe('阿明');
    expect(store.stale).toBe('read');
    expect(changes()).toBe(1);
  });

  it('讀取一直失敗：一次都不寫', () => {
    const storage = flakyStorage({ [SAVE_KEY]: ORIGINAL }, 3);
    const { store } = boot(storage);
    expect(store.set({ ...store.get(), name: '阿明' })).toBe(false);
    expect(store.set({ ...store.get(), kind: 'bug' })).toBe(false);
    expect(storage.sets).not.toHaveBeenCalled();
  });

  it('讀取失敗但其實沒有存檔：恢復後照常寫，不用重新整理', () => {
    const storage = flakyStorage({}, 1);
    const { store } = boot(storage);
    expect(store.set({ ...store.get(), name: '阿明' })).toBe(true);
    expect(store.stale).toBe(false);
    expect(JSON.parse(/** @type {string} */ (storage.getItem(SAVE_KEY))).name).toBe('阿明');
  });

  it('存檔損毀：照舊從頭開始，下一次存檔蓋掉', () => {
    const storage = flakyStorage({ [SAVE_KEY]: '{oops' }, 0);
    const { store } = boot(storage);
    expect(store.set({ ...store.get(), name: '阿明' })).toBe(true);
    expect(store.stale).toBe(false);
    expect(JSON.parse(/** @type {string} */ (storage.getItem(SAVE_KEY))).name).toBe('阿明');
  });
});
