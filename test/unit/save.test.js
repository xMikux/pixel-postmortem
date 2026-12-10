import { describe, expect, it } from 'vitest';
import { emptySave, inspectKey, loadSave, parseSave, SAVE_KEY, serializeSave, writeSave } from '../../public/js/game/save.js';

const content = {
  scenes: {
    lobby: { walk: [83, 205, 474, 118] },
    services: { walk: [112, 142, 419, 184] },
  },
  cards: { 'ev-nextchat': {}, 'ev-adminkey': {} },
};
const blank = { kind: 'robot', name: '', cards: [] };

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: (key) => { data.delete(key); },
    data,
  };
}

describe('存檔讀寫', () => {
  it('寫進去再讀出來是同一份', () => {
    const storage = memoryStorage();
    const save = {
      lang: 'en', scene: 'services', pos: [300, 200], inspected: [inspectKey('lobby', 'guide')],
      kind: 'octopus', name: '小明', cards: ['ev-nextchat'],
    };
    expect(writeSave(storage, save)).toBe(true);
    expect(loadSave(storage, content)).toEqual(save);
  });

  it('沒有存檔時回傳 null（從頭開始）', () => {
    expect(loadSave(memoryStorage(), content)).toBeNull();
  });

  it('還沒有進度、只選過語言的存檔', () => {
    const storage = memoryStorage();
    writeSave(storage, emptySave('en'));
    expect(loadSave(storage, content)).toEqual({ lang: 'en', scene: null, pos: null, inspected: [], ...blank });
  });

  it('位置存到小數一位', () => {
    const text = serializeSave({ lang: 'zh-TW', scene: 'lobby', pos: [100.123, 250.987], inspected: [], ...blank });
    expect(JSON.parse(text).pos).toEqual([100.1, 251]);
  });
});

describe('壞掉的存檔', () => {
  const read = (raw) => loadSave(memoryStorage({ [SAVE_KEY]: raw }), content);

  it('不是 JSON、不是物件、版本不對：當作沒有存檔', () => {
    expect(read('{oops')).toBeNull();
    expect(read('null')).toBeNull();
    expect(read('[1,2]')).toBeNull();
    expect(read('"text"')).toBeNull();
    expect(read(JSON.stringify({ v: 99, scene: 'lobby' }))).toBeNull();
    expect(parseSave(undefined, content)).toBeNull();
  });

  it('不認得的場景：沒有進度，語言保留', () => {
    expect(read(JSON.stringify({ v: 1, lang: 'en', scene: 'deleted-room', pos: [1, 2] })))
      .toEqual({ lang: 'en', scene: null, pos: null, inspected: [], ...blank });
    expect(read(JSON.stringify({ v: 1, scene: '__proto__' }))?.scene).toBeNull();
  });

  it('位置不是數字就丟掉，跑到範圍外的夾回可走範圍', () => {
    expect(read(JSON.stringify({ v: 1, scene: 'lobby', pos: ['a', 3] }))?.pos).toBeNull();
    expect(read(JSON.stringify({ v: 1, scene: 'lobby', pos: [1, 2, 3] }))?.pos).toBeNull();
    expect(read(JSON.stringify({ v: 1, scene: 'lobby', pos: [0, 9999] }))?.pos).toEqual([83, 323]);
  });

  it('不認得的語言退回繁中，調查紀錄只留字串並去掉重複', () => {
    const save = read(JSON.stringify({ v: 1, lang: 'klingon', scene: 'lobby', pos: [200, 250],
      inspected: ['lobby/guide', 'lobby/guide', 42, null, 'services/forklift'] }));
    expect(save?.lang).toBe('zh-TW');
    expect(save?.inspected).toEqual(['lobby/guide', 'services/forklift']);
  });

  it('角色不認得就用預設，暱稱去空白；證據卡只留認得的、去掉重複', () => {
    const save = read(JSON.stringify({ v: 1, scene: 'lobby', kind: 'dragon', name: '  Efina  ',
      cards: ['ev-nextchat', 'ev-nextchat', 'ev-fake', 7, '__proto__', 'ev-adminkey'] }));
    expect(save?.kind).toBe('robot');
    expect(save?.name).toBe('Efina');
    expect(save?.cards).toEqual(['ev-nextchat', 'ev-adminkey']);
  });

  it('Task 1 的舊存檔（沒有角色、暱稱、證據卡）照樣讀得到', () => {
    expect(read(JSON.stringify({ v: 1, lang: 'en', scene: 'services', pos: [300, 200], inspected: ['lobby/guide'] })))
      .toEqual({ lang: 'en', scene: 'services', pos: [300, 200], inspected: ['lobby/guide'], ...blank });
  });

  it('localStorage 讀寫丟錯（無痕視窗、被擋）時不會壞掉', () => {
    const throwing = {
      getItem() { throw new Error('SecurityError'); },
      setItem() { throw new Error('QuotaExceededError'); },
    };
    expect(loadSave(throwing, content)).toBeNull();
    expect(writeSave(throwing, emptySave())).toBe(false);
    expect(loadSave(null, content)).toBeNull();
    expect(writeSave(null, emptySave())).toBe(false);
  });
});
