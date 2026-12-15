// @ts-check
// 存檔讀寫出錯不再靜默：主存檔寫不進去（容量滿）、主存檔讀不懂、本機備份寫不進去，各在主控台警告一次。
// 回傳值照舊是同步的（寫入當下就知道成敗），不加畫面上的提示（#save-warning 本來就有）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryStorage as fakeStorage } from '../helpers/storage.js';
import { content } from '../helpers/content.js';

/** 每個測試重新載入，警告過的紀錄才會清空。 */
async function load() {
  vi.resetModules();
  const save = await import('../../public/js/game/save.js');
  const ach = await import('../../public/js/game/features/achievements.js');
  return { save, ach };
}

/** 假的 storage 當成 Storage 傳進程式（只用到 getItem／setItem／removeItem）。 @param {Record<string, string>} [initial] */
const memoryStorage = (initial) => /** @type {Storage} */ (/** @type {unknown} */ (fakeStorage(initial)));

/** setItem 一律丟 QuotaExceededError 的 storage（讀照常）。 @param {Record<string, string>} [initial] */
function fullStorage(initial = {}) {
  const storage = memoryStorage(initial);
  storage.setItem = () => { throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); };
  return storage;
}

/** @type {import('vitest').MockInstance} */
let warn;
beforeEach(() => { warn = vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

const saveWarnings = () => warn.mock.calls.filter(([message]) => String(message).startsWith('[save]'));

describe('主存檔寫不進去', () => {
  it('每一次 set 都同步回傳 false，警告只印一次（附上原本的錯誤）', async () => {
    const { save } = await load();
    const store = save.createSaveStore(fullStorage(), save.emptySave('zh-TW'));
    for (let i = 0; i < 5; i += 1) expect(store.set({ ...store.get(), pos: [i, 0] })).toBe(false);
    expect(store.writeFailed).toBe(true);
    expect(saveWarnings()).toHaveLength(1);
    expect(saveWarnings()[0][0]).toContain('存檔寫不進去');
    expect(saveWarnings()[0][1]).toMatchObject({ name: 'QuotaExceededError' });
    // writeSave 是同一種，不再印
    expect(save.writeSave(fullStorage(), save.emptySave('zh-TW'))).toBe(false);
    expect(saveWarnings()).toHaveLength(1);
  });

  it('寫得進去就不警告', async () => {
    const { save } = await load();
    const store = save.createSaveStore(memoryStorage(), save.emptySave('zh-TW'));
    expect(store.set({ ...store.get(), pos: [1, 0] })).toBe(true);
    expect(save.writeSave(memoryStorage(), save.emptySave('zh-TW'))).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('主存檔讀不懂', () => {
  it('JSON 壞掉：當作沒有存檔、警告一次；轉換時丟錯也是同一種', async () => {
    const { save } = await load();
    expect(save.decodeSave('{"v":', content)).toEqual({ save: null, newer: false });
    expect(save.decodeSave('not json', content)).toEqual({ save: null, newer: false });
    expect(save.readSave(memoryStorage({ [save.SAVE_KEY]: '{' }), content)).toEqual({ save: null, newer: false });
    expect(saveWarnings()).toHaveLength(1);
    expect(saveWarnings()[0][0]).toContain('存檔讀不懂');
    expect(saveWarnings()[0][1]).toBeInstanceOf(SyntaxError);
  });

  it('沒有存檔（null、空字串）不算讀不懂', async () => {
    const { save } = await load();
    expect(save.decodeSave(null, content).save).toBeNull();
    expect(save.decodeSave('', content).save).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('本機備份寫不進去', () => {
  it('writeKeep 回傳 false、警告一次；主存檔版本不對而不寫的情況不警告', async () => {
    const { save, ach } = await load();
    const storage = fullStorage();
    expect(ach.writeKeep(storage, { stone: 1 })).toBe(false);
    expect(ach.writeKeep(storage, { stone: 2 })).toBe(false);
    expect(saveWarnings()).toHaveLength(1);
    expect(saveWarnings()[0][0]).toContain('本機備份');
    // 別的分頁寫了比較新的主存檔：照規則不寫，不是錯誤
    const newer = memoryStorage({ [save.SAVE_KEY]: JSON.stringify({ v: 999 }) });
    vi.resetModules();
    const fresh = await import('../../public/js/game/features/achievements.js');
    warn.mockClear();
    expect(fresh.writeKeep(newer, { stone: 1 })).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });

  it('主存檔與備份是不同種類，各印一次', async () => {
    const { save, ach } = await load();
    const storage = fullStorage();
    save.createSaveStore(storage, save.emptySave('zh-TW')).set(save.emptySave('zh-TW'));
    ach.writeKeep(storage, { stone: 1 });
    save.decodeSave('{', content);
    const messages = saveWarnings().map(([message]) => String(message));
    expect(messages).toHaveLength(3);
    for (const [i, part] of ['存檔寫不進去', '本機備份', '存檔讀不懂'].entries()) expect(messages[i]).toContain(part);
  });
});
