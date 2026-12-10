import { describe, expect, it } from 'vitest';
import { cleanExt, createSaveStore, EXT_MAX_CHARS, loadSave, parseSave, SAVE_KEY, serializeSave } from '../../public/js/game/save.js';

const content = { scenes: { lobby: { walk: [83, 205, 474, 118] } }, cards: {} };
const base = { lang: 'zh-TW', scene: 'lobby', pos: [100, 250], inspected: [], kind: 'robot', name: '', cards: [] };

describe('功能模組的存檔欄位（ext）', () => {
  it('沒有模組存東西時不寫 ext，舊存檔讀進來也沒有 ext', () => {
    expect(JSON.parse(serializeSave(base))).not.toHaveProperty('ext');
    expect(JSON.parse(serializeSave({ ...base, ext: {} }))).not.toHaveProperty('ext');
    expect(parseSave(JSON.stringify({ v: 1, scene: 'lobby' }), content)).not.toHaveProperty('ext');
  });

  it('寫進去再讀出來一樣', () => {
    const save = { ...base, ext: { defense: { picks: ['mfa', 'rotate'] }, 'egg-stone': 34979 } };
    expect(parseSave(serializeSave(save), content)).toEqual(save);
  });

  it('id 格式不對、太大、轉不成 JSON 的丟掉，其他的留著', () => {
    const big = 'x'.repeat(EXT_MAX_CHARS);
    expect(cleanExt({ ok: 1, Bad: 1, __proto__x: 1, huge: big, nope: undefined })).toEqual({ ok: 1 });
    expect(cleanExt([1, 2])).toBeUndefined();
    expect(cleanExt('text')).toBeUndefined();
    const raw = JSON.stringify({ v: 1, scene: 'lobby', ext: { music: { muted: true }, 'Bad id': 1 } });
    expect(parseSave(raw, content)?.ext).toEqual({ music: { muted: true } });
  });

  it('createSaveStore：set 同時寫進 storage', () => {
    const data = new Map();
    const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
    const store = createSaveStore(storage, base);
    store.set({ ...base, ext: { music: { muted: true } } });
    expect(store.get().ext).toEqual({ music: { muted: true } });
    expect(JSON.parse(data.get(SAVE_KEY)).ext).toEqual({ music: { muted: true } });
    expect(loadSave(storage, content)?.ext).toEqual({ music: { muted: true } });
  });
});
