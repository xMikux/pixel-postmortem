// @ts-check
// 兩個分頁共用同一份存檔：停在標題的舊分頁改暱稱或設定時，不能把別的分頁剛寫的新進度整份蓋掉。
// - 設定（語言、角色、暱稱、功能模組宣告的偏好）只把這一頁改過的欄位寫上去，其他欄位照 storage 裡現在的。
// - 別的分頁改了進度：這一頁的進度不寫，轉成「請重新整理」，之後每一次寫入也只寫設定。
import { describe, expect, it } from 'vitest';
import { createSaveStore, decodeSave, emptySave, readSaveSnapshot, SAVE_KEY, serializeSave } from '../../public/js/game/save.js';
import { content } from '../helpers/content.js';
import { memoryStorage } from '../helpers/storage.js';

const FEATURES = [{ id: 'music', preferences: ['music', 'sfx'] }];
const START = {
  ...emptySave('zh-TW'), scene: 'lobby', pos: /** @type {[number, number]} */ ([256, 292]), inspected: ['lobby/desk'], cards: ['ev-nextchat'],
  ext: { music: { music: 0.5, sfx: 0.5, heard: ['a'] } },
};

/** 照 main.js 的開機流程開一個分頁。 @param {ReturnType<typeof memoryStorage>} storage */
function openTab(storage) {
  const snapshot = readSaveSnapshot(/** @type {any} */ (storage));
  const { save, newer } = snapshot.decode(content, 'zh-TW');
  let changes = 0;
  const store = createSaveStore(/** @type {any} */ (storage), save ?? emptySave('zh-TW'), {
    readOnly: newer, content, features: FEATURES, synced: { raw: snapshot.raw, save: save ?? emptySave('zh-TW') },
    onWriteChange: () => { changes += 1; },
  });
  return { store, changes: () => changes };
}

/** @param {ReturnType<typeof memoryStorage>} storage */
const stored = (storage) => /** @type {import('../../public/js/game/save.js').SaveData} */ (decodeSave(storage.getItem(SAVE_KEY), content).save);

describe('兩個分頁', () => {
  it('A 拿到新卡之後，停在標題的 B 改暱稱：A 的卡還在，B 的暱稱寫上去，B 提示重新整理', () => {
    const storage = memoryStorage({ [SAVE_KEY]: serializeSave(START) });
    const a = openTab(storage);
    const b = openTab(storage);
    expect(a.store.set({ ...a.store.get(), cards: [...a.store.get().cards, 'ev-adminkey'], inspected: ['lobby/desk', 'lobby/door'] })).toBe(true);
    expect(b.store.set({ ...b.store.get(), name: '小明' })).toBe(true);
    const now = stored(storage);
    expect(now.cards).toEqual(['ev-nextchat', 'ev-adminkey']);
    expect(now.inspected).toEqual(['lobby/desk', 'lobby/door']);
    expect(now.name).toBe('小明');
    expect(b.store.stale).toBe('tab');
    expect(b.changes()).toBe(1);
  });

  it('B 之後在遊戲裡寫進度也不會蓋掉 A 的進度，只寫設定', () => {
    const storage = memoryStorage({ [SAVE_KEY]: serializeSave(START) });
    const a = openTab(storage);
    const b = openTab(storage);
    a.store.set({ ...a.store.get(), cards: ['ev-nextchat', 'ev-adminkey'] });
    b.store.set({ ...b.store.get(), kind: 'robot' });
    b.store.set({ ...b.store.get(), scene: 'plaza', pos: [100, 200], cards: [] });
    b.store.set({ ...b.store.get(), ext: { music: { music: 0.1, sfx: 0.5, heard: ['b'] } } });
    const now = stored(storage);
    expect(now.cards).toEqual(['ev-nextchat', 'ev-adminkey']);
    expect(now.scene).toBe('lobby');
    expect(now.kind).toBe('robot');
    expect(now.ext?.music).toEqual({ music: 0.1, sfx: 0.5, heard: ['a'] });
    // B 自己的記憶體照樣是它玩到的樣子（遊戲照常能玩）
    expect(b.store.get().scene).toBe('plaza');
  });

  it('A 只改了設定（音量）：B 寫進度照常，A 的音量保留，B 不用重新整理', () => {
    const storage = memoryStorage({ [SAVE_KEY]: serializeSave(START) });
    const a = openTab(storage);
    const b = openTab(storage);
    a.store.set({ ...a.store.get(), ext: { music: { music: 0.9, sfx: 0.5, heard: ['a'] } } });
    b.store.set({ ...b.store.get(), cards: ['ev-nextchat', 'ev-rootkey'] });
    const now = stored(storage);
    expect(now.cards).toEqual(['ev-nextchat', 'ev-rootkey']);
    expect(now.ext?.music).toEqual({ music: 0.9, sfx: 0.5, heard: ['a'] });
    expect(b.store.stale).toBe(false);
    // B 的記憶體也換成 A 的音量：之後再寫不會把它改回去
    expect(b.store.get().ext?.music.music).toBe(0.9);
  });

  it('只有一個分頁：照常寫，不會誤判成別的分頁改過', () => {
    const storage = memoryStorage({ [SAVE_KEY]: serializeSave(START) });
    const a = openTab(storage);
    a.store.set({ ...a.store.get(), name: 'x' });
    a.store.set({ ...a.store.get(), pos: [300.04, 250.01] });
    a.store.set({ ...a.store.get(), cards: ['ev-nextchat', 'ev-adminkey'] });
    expect(a.store.stale).toBe(false);
    expect(stored(storage).cards).toEqual(['ev-nextchat', 'ev-adminkey']);
  });
});
