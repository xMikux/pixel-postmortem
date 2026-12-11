// 存檔的即時版本守門（Task CQ-B2）：主存檔（pixel-postmortem-save）與成就備份（pixel-postmortem-keep）走同一個守門。
// - B-R-01：已經開著的舊分頁，在別的分頁把存檔升到新版本之後，解開成就、點計數石都不能改寫兩個鍵。
// - B-R-03：這次讀不到版本（getItem 丟錯）就不寫，只改記憶體、回傳 false，下次再看。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSaveStore, decodeSave, probeSave, SAVE_KEY, serializeSave } from '../../public/js/game/save.js';
import { KEEP_KEY, keepWrite, persistWithUnlocks, unlock, writeKeep } from '../../public/js/game/features/achievements.js';
import plaza from '../../public/js/game/features/plaza.js';
import { content } from '../helpers/content.js';
import { memoryStorage } from '../helpers/storage.js';

const V4 = { lang: 'zh-TW', scene: 'plaza', pos: null, inspected: [], kind: 'robot', name: '', cards: [], ext: { other: { keep: 1 } } };
/** 別的分頁（新版程式）寫進去的兩個鍵：審查報告的重現步驟。 */
const NEWER_MAIN = JSON.stringify({ v: 99, future: { id: 'preserve' } });
const NEWER_KEEP = JSON.stringify({ achievements: { 'newer-only': 123 }, stone: 15 });

/**
 * 一個「分頁」：用真的 createSaveStore 開機，ctx 的存檔服務跟 game.js 一樣接到 store。
 * @param {ReturnType<typeof memoryStorage>} storage
 */
function openTab(storage) {
  const { save } = decodeSave(storage.getItem(SAVE_KEY), content);
  let notified = 0;
  const store = createSaveStore(/** @type {any} */ (storage), save ?? /** @type {any} */ ({ ...V4 }), { onReadOnly: () => { notified += 1; } });
  const toasts = /** @type {string[]} */ ([]);
  const said = /** @type {unknown[]} */ ([]);
  const ctx = /** @type {any} */ ({
    content,
    keepStorage: storage,
    t: (/** @type {string} */ key) => key,
    visible: [],
    game: { sceneId: 'plaza', inspected: new Set(), cards: [], player: { pos: [100, 200] } },
    getSave: store.get,
    setSave: store.set,
    saveWritable: () => store.writable(),
    featureData: (/** @type {string} */ id) => store.get().ext?.[id],
    setFeatureData: (/** @type {string} */ id, /** @type {unknown} */ value) => store.set({ ...store.get(), ext: { ...store.get().ext, [id]: value } }),
    persist: (/** @type {Record<string, unknown> | undefined} */ ext) => store.set({ ...store.get(), ...(ext ? { ext: { ...store.get().ext, ...ext } } : {}) }),
    markInspected: (/** @type {string} */ id) => ctx.game.inspected.add(`plaza/${id}`),
    replaying: () => false,
    say: (/** @type {unknown} */ lines) => said.push(lines),
    showToast: (/** @type {string} */ text) => toasts.push(text),
    addFloat: () => {},
  });
  return { store, ctx, toasts, notified: () => notified };
}

describe('B-R-01：新版唯讀時，主存檔與成就備份兩個鍵都不動', () => {
  beforeEach(() => vi.stubGlobal('document', undefined));
  afterEach(() => vi.unstubAllGlobals());

  /** 先用 v4 開好分頁 A（並寫過一次），再讓「分頁 B」把兩個鍵都換成新版的。 */
  function upgradedElsewhere() {
    const storage = memoryStorage({ [SAVE_KEY]: serializeSave(V4) });
    const tab = openTab(storage);
    expect(tab.store.set({ ...tab.store.get() })).toBe(true); // 升版之前照常寫
    storage.setItem(SAVE_KEY, NEWER_MAIN);
    storage.setItem(KEEP_KEY, NEWER_KEEP);
    return { storage, ...tab };
  }

  it('解開成就（unlock）：兩個鍵都維持原字串；分頁轉唯讀、通知一次，記憶體照樣解開', () => {
    const { storage, store, ctx, notified } = upgradedElsewhere();
    expect(unlock(ctx, 'walls', 456)).toBe(true);
    expect(storage.getItem(SAVE_KEY)).toBe(NEWER_MAIN);
    expect(storage.getItem(KEEP_KEY)).toBe(NEWER_KEEP);
    expect(store.readOnly).toBe(true);
    expect(notified()).toBe(1);
    expect(store.get().ext?.achievements).toEqual({ walls: 456 });
  });

  it('找到彩蛋時一起解開（persistWithUnlocks）：兩個鍵都不動', () => {
    const { storage, ctx } = upgradedElsewhere();
    expect(persistWithUnlocks(ctx, { eggs: { found: ['cat'], hat: null } }, ['eggs-37'])).toBe(true);
    expect(storage.getItem(SAVE_KEY)).toBe(NEWER_MAIN);
    expect(storage.getItem(KEEP_KEY)).toBe(NEWER_KEEP);
  });

  it('點計數石（只寫本機那份）：兩個鍵都不動，也轉唯讀', () => {
    const { storage, store, ctx, notified } = upgradedElsewhere();
    plaza.onStart(ctx);
    const stone = content.scenes.plaza.objects.find((obj) => obj.plaza === 'monument');
    expect(plaza.onInteract(ctx, stone)).toBe(true);
    expect(storage.getItem(KEEP_KEY)).toBe(NEWER_KEEP);
    expect(storage.getItem(SAVE_KEY)).toBe(NEWER_MAIN);
    expect(store.readOnly).toBe(true);
    expect(notified()).toBe(1);
  });

  it('對照：沒有別的分頁時，兩個鍵照常寫', () => {
    const storage = memoryStorage({ [SAVE_KEY]: serializeSave(V4) });
    const { ctx, store } = openTab(storage);
    expect(unlock(ctx, 'walls', 456)).toBe(true);
    expect(JSON.parse(/** @type {string} */ (storage.getItem(KEEP_KEY))).achievements).toEqual({ walls: 456 });
    expect(JSON.parse(/** @type {string} */ (storage.getItem(SAVE_KEY))).ext.achievements).toEqual({ walls: 456 });
    expect(store.readOnly).toBe(false);
  });

  it('writeKeep 自己也看同一個 storage 的主存檔版本（不經過 ctx 的呼叫也擋得住）', () => {
    const storage = memoryStorage({ [SAVE_KEY]: NEWER_MAIN, [KEEP_KEY]: NEWER_KEEP });
    expect(writeKeep(/** @type {any} */ (storage), { stone: 1 })).toBe(false);
    expect(storage.getItem(KEEP_KEY)).toBe(NEWER_KEEP);
    // ctx 沒有 saveWritable（測試的假 ctx）時只靠 writeKeep 的檢查
    expect(keepWrite(/** @type {any} */ ({ keepStorage: storage }), { stone: 2 })).toBe(false);
    expect(storage.getItem(KEEP_KEY)).toBe(NEWER_KEEP);
  });
});

describe('B-R-03：版本探測讀取丟錯時不寫', () => {
  /** getItem 丟錯、setItem 可以寫的 storage（裡面先放一份 v5）。 */
  function readBroken() {
    const data = new Map([[SAVE_KEY, JSON.stringify({ v: 5, future: true })]]);
    let failReads = true;
    const setItem = vi.fn((/** @type {string} */ k, /** @type {string} */ v) => { data.set(k, v); });
    const storage = {
      getItem: (/** @type {string} */ k) => {
        if (failReads) throw new Error('blocked');
        return data.get(k) ?? null;
      },
      setItem,
    };
    return { storage, data, setItem, heal: () => { failReads = false; } };
  }

  it('讀失敗、寫可用：set 回傳 false、完全不呼叫 setItem、記憶體照樣更新、不當唯讀；讀得到之後才判斷', () => {
    const { storage, data, setItem, heal } = readBroken();
    const store = createSaveStore(/** @type {any} */ (storage), { ...V4 });
    expect(probeSave(/** @type {any} */ (storage))).toBe('unknown');
    const next = { ...V4, scene: 'lobby' };
    expect(store.set(next)).toBe(false);
    expect(setItem).not.toHaveBeenCalled();
    expect(store.get()).toBe(next);
    expect(store.readOnly).toBe(false);
    expect(store.writable()).toBe(false);
    expect(JSON.parse(/** @type {string} */ (data.get(SAVE_KEY))).v).toBe(5);
    // 下次再試：讀得到了，看到的是新版 → 轉唯讀，仍然不寫
    heal();
    expect(store.set({ ...V4 })).toBe(true);
    expect(store.readOnly).toBe(true);
    expect(setItem).not.toHaveBeenCalled();
  });

  it('讀失敗之後讀得到、而且是舊版：照常寫', () => {
    const { storage, data, setItem, heal } = readBroken();
    data.set(SAVE_KEY, serializeSave(V4));
    const store = createSaveStore(/** @type {any} */ (storage), { ...V4 });
    expect(store.set({ ...V4 })).toBe(false);
    heal();
    expect(store.set({ ...V4, scene: 'lobby' })).toBe(true);
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(JSON.parse(/** @type {string} */ (data.get(SAVE_KEY))).scene).toBe('lobby');
  });

  it('成就備份也一樣：讀不到版本就不寫', () => {
    const { storage, setItem } = readBroken();
    expect(writeKeep(/** @type {any} */ (storage), { stone: 3 })).toBe(false);
    expect(setItem).not.toHaveBeenCalled();
  });
});
