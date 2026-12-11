import { readdirSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { assembleContent, CORE_KEYS, coreLangs, dictionaryPaths, loadContent, mergeContent } from '../../public/js/game/content.js';
import { LANGS, createI18n, loadDicts, mergeDicts } from '../../public/js/engine/i18n.js';
import { content, dicts as realDicts, index as realIndex, readJson } from '../helpers/content.js';

/** 假的 fetch：網址 → JSON；沒有的回 404。 */
function fakeFetch(files) {
  const asked = [];
  const fetcher = vi.fn(async (url) => {
    asked.push(url);
    if (!(url in files)) return { ok: false, status: 404, json: async () => null };
    if (files[url] instanceof Error) throw files[url];
    return { ok: true, status: 200, json: async () => structuredClone(files[url]) };
  });
  return { fetcher, asked };
}

describe('內容檔多檔合併', () => {
  const index = { version: 2, start: { scene: 'a' }, data: ['shared/data/one.json', 'rooms/b/two.json'], rooms: ['a', 'b'], i18n: ['core'] };

  it('場景照 index 的順序放進 content.scenes，data 的物件欄位併在一起', () => {
    const { content: merged, conflicts } = mergeContent(index,
      [{ id: 'b', scene: { name: 'B' } }, { id: 'a', scene: { name: 'A' } }],
      [{ path: 'shared/data/one.json', data: { cards: { x: 1 }, dragon: { kind: 'dragon' } } },
        { path: 'rooms/b/two.json', data: { cards: { y: 2 } } }]);
    expect(conflicts).toEqual([]);
    expect(Object.keys(merged.scenes)).toEqual(['b', 'a']);
    expect(merged.cards).toEqual({ x: 1, y: 2 });
    expect(merged.dragon).toEqual({ kind: 'dragon' });
    expect(merged.start).toEqual({ scene: 'a' });
    expect(merged).not.toHaveProperty('i18n');
    expect(merged).not.toHaveProperty('data');
  });

  it('衝突：同一張卡兩個檔都有、場景重複、data 蓋 index 的欄位、非物件的欄位重複', () => {
    const { conflicts } = mergeContent(index,
      [{ id: 'a', scene: {} }, { id: 'a', scene: {} }],
      [
        { path: 'shared/data/one.json', data: { cards: { x: 1 }, list: [1] } },
        { path: 'rooms/b/two.json', data: { cards: { x: 2 }, start: { scene: 'b' }, list: [2] } },
      ]);
    expect(conflicts).toEqual([
      'rooms/b/two.json: cards.x 重複',
      'rooms/b/two.json: start 重複',
      'rooms/b/two.json: list 重複',
      'rooms/a/scene.json: 場景重複',
    ]);
  });

  it('合併不會改到原本的 data 物件', () => {
    const one = { cards: { x: 1 } };
    mergeContent(index, [], [{ path: 'shared/data/one.json', data: one }, { path: 'rooms/b/two.json', data: { cards: { y: 2 } } }]);
    expect(one).toEqual({ cards: { x: 1 } });
  });

  it('依 index 讀場景、共用及房間資料；有衝突就丟錯', async () => {
    const files = {
      '/c/index.json': index,
      '/c/rooms/a/scene.json': { name: 'A' },
      '/c/rooms/b/scene.json': { name: 'B' },
      '/c/shared/data/one.json': { cards: { x: 1 } },
      '/c/rooms/b/two.json': { cards: { y: 2 } },
    };
    const { fetcher, asked } = fakeFetch(files);
    const loaded = await loadContent('/c/index.json', fetcher);
    expect(asked.sort()).toEqual(Object.keys(files).sort());
    expect(Object.keys(loaded.scenes)).toEqual(['a', 'b']);
    expect(loaded.cards).toEqual({ x: 1, y: 2 });

    const clash = fakeFetch({ ...files, '/c/rooms/b/two.json': { cards: { x: 9 } } });
    await expect(loadContent('/c/index.json', clash.fetcher)).rejects.toThrow('cards.x 重複');
    const { fetcher: noB } = fakeFetch(Object.fromEntries(Object.entries(files).filter(([url]) => url !== '/c/rooms/b/scene.json')));
    await expect(assembleContent(index, '/c/', noB)).rejects.toThrow('/c/rooms/b/scene.json: 404');
  });
});

describe('i18n 命名空間合併', () => {
  it('深度合併：不同檔可以各放同一個上層（例如 scene）底下的不同鍵', () => {
    const { dict, conflicts } = mergeDicts([
      { ns: 'core', dict: { ui: { start: '開始' } } },
      { ns: 'chapter1', dict: { scene: { cache: { name: '路由快取' } } } },
      { ns: 'chapter2', dict: { scene: { octgate: { name: '城門' } } } },
    ]);
    expect(conflicts).toEqual([]);
    expect(dict).toEqual({ ui: { start: '開始' }, scene: { cache: { name: '路由快取' }, octgate: { name: '城門' } } });
  });

  it('同一個鍵兩個檔都有：後面的蓋過前面的，並回報衝突（含一邊是字一邊是物件）', () => {
    const { dict, conflicts } = mergeDicts([
      { ns: 'core', dict: { ui: { start: '開始', map: '地圖' } } },
      { ns: 'extra', dict: { ui: { start: '出發', map: { title: '地圖' } } } },
    ]);
    expect(dict.ui).toEqual({ start: '出發', map: { title: '地圖' } });
    expect(conflicts).toEqual(['extra: ui.start', 'extra: ui.map']);
  });

  it('依 namespaces 讀 <語言>/<命名空間>.json，合併順序照清單（不看哪個先載完）', async () => {
    const files = {
      '/i/zh-TW/core.json': { ui: { start: '開始', only: '只有中文' } },
      '/i/zh-TW/extra.json': { ui: { start: '出發' } },
      '/i/en/core.json': { ui: { start: 'Start' } },
      // en/extra.json 沒有：那些字退回繁中
    };
    const fetcher = async (url) => {
      await new Promise((resolve) => { setTimeout(resolve, url.includes('core') ? 5 : 0); });
      return url in files ? { ok: true, json: async () => files[url] } : { ok: false, json: async () => null };
    };
    const warn = vi.fn();
    const dicts = await loadDicts('/i/', /** @type {any} */ (fetcher), ['core', 'extra'], warn);
    expect(dicts['zh-TW'].ui.start).toBe('出發');
    // 一則是鍵名衝突，一則是載不到的檔（en/extra.json）
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0][0]).toContain('extra: ui.start');
    expect(warn.mock.calls[1][0]).toContain('en en/extra.json（HTTP ?）');
    const i18n = createI18n(dicts, 'en');
    expect(i18n.t('ui.start')).toBe('Start');
    expect(i18n.t('ui.only')).toBe('只有中文');
  });

  it('一個語言一個檔都載不到，就當作沒有這個語言', async () => {
    const fetcher = async (url) => {
      if (url.endsWith('/en.json')) throw new Error('offline');
      return { ok: true, json: async () => ({ ui: { start: '開始' } }) };
    };
    const dicts = await loadDicts('/i/', /** @type {any} */ (fetcher), (lang) => [`rooms/a/${lang}.json`]);
    expect(Object.keys(dicts)).toEqual(['zh-TW']);
    expect(createI18n(dicts, 'en').lang).toBe('zh-TW');
  });
});

describe('字典載入失敗（CQ1-09）', () => {
  const files = {
    '/c/shared/i18n/zh-TW/core.json': { ui: { loading: '載入中' } },
    '/c/shared/i18n/en/core.json': { ui: { loading: 'Loading' } },
    '/c/rooms/a/zh-TW.json': { scene: { a: { name: '大廳' } } },
    '/c/rooms/a/en.json': { scene: { a: { name: 'Lobby' } } },
  };
  const paths = (lang) => [`shared/i18n/${lang}/core.json`, `rooms/a/${lang}.json`];
  /** @param {Record<string, { status?: number, body?: string, error?: Error }>} broken */
  const fetchWith = (broken) => async (url) => {
    const bad = broken[url];
    if (bad?.error) throw bad.error;
    if (bad?.status) return { ok: false, status: bad.status, json: async () => null };
    if (bad?.body !== undefined) return { ok: true, status: 200, json: async () => JSON.parse(bad.body) };
    return url in files ? { ok: true, status: 200, json: async () => structuredClone(files[url]) } : { ok: false, status: 404, json: async () => null };
  };

  it('載不到的檔全部列在同一則訊息：語言、路徑、原因（HTTP、網路、JSON）', async () => {
    const warn = vi.fn();
    const dicts = await loadDicts('/c/', /** @type {any} */ (fetchWith({
      '/c/shared/i18n/zh-TW/core.json': { status: 503 },
      '/c/shared/i18n/en/core.json': { error: new TypeError('Failed to fetch') },
      '/c/rooms/a/en.json': { body: '{ broken' },
    })), paths, warn);
    expect(warn).toHaveBeenCalledTimes(1);
    const [message] = warn.mock.calls[0];
    expect(message).toContain('3 個字典檔載不到');
    expect(message).toContain('zh-TW shared/i18n/zh-TW/core.json（HTTP 503）');
    expect(message).toContain('en shared/i18n/en/core.json（network: Failed to fetch）');
    expect(message).toMatch(/en rooms\/a\/en\.json（JSON: [^）]+）/);
    // 其他的檔照樣合併
    expect(dicts['zh-TW'].scene.a.name).toBe('大廳');
    expect(dicts.en).toBeUndefined();
  });

  it('全部載到就不出聲', async () => {
    const warn = vi.fn();
    await loadDicts('/c/', /** @type {any} */ (fetchWith({})), paths, warn);
    expect(warn).not.toHaveBeenCalled();
  });

  it('真正的字典兩個語言都有開機要的核心字', () => {
    expect(coreLangs(realDicts)).toEqual([...LANGS]);
    for (const key of CORE_KEYS) expect(key.split('.').length).toBeGreaterThan(1);
  });

  it('coreLangs：只缺一個語言的 core.json 就用另一個；兩個都缺是空陣列（開機顯示重新整理）', () => {
    const withoutCore = (dict) => {
      const { meta, game, title, ui, ...rest } = dict;
      return rest;
    };
    expect(coreLangs({ 'zh-TW': withoutCore(realDicts['zh-TW']), en: realDicts.en })).toEqual(['en']);
    expect(coreLangs({ 'zh-TW': realDicts['zh-TW'], en: withoutCore(realDicts.en) })).toEqual(['zh-TW']);
    expect(coreLangs({ 'zh-TW': withoutCore(realDicts['zh-TW']), en: withoutCore(realDicts.en) })).toEqual([]);
    expect(coreLangs({})).toEqual([]);
  });
});

describe('真正的內容檔結構', () => {
  const index = realIndex;
  const files = readdirSync(new URL('../../public/content/', import.meta.url), { recursive: true, encoding: 'utf8' })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => file.endsWith('.json') && !file.startsWith('schema/')).sort();
  const paths = (lang) => dictionaryPaths(index, lang);

  it('所有場景、資料、字典和素材授權都由 index 定位', () => {
    const expected = [
      'index.json', `${index.credits}.json`, ...index.data,
      ...index.rooms.map((room) => `rooms/${room}/scene.json`), ...LANGS.flatMap(paths),
    ];
    expect(files).toEqual(expected.sort());
    expect(Object.keys(content.scenes)).toEqual(index.rooms);
  });

  it('房間及共用字典的繁中與英文鍵一樣，各語言的鍵彼此不重複', () => {
    const allKeys = (dict, prefix = '') => Object.entries(dict).flatMap(([key, value]) =>
      typeof value === 'object' ? allKeys(value, `${prefix}${key}.`) : [`${prefix}${key}`]);
    for (const lang of LANGS) {
      const { conflicts } = mergeDicts(paths(lang).map((path) => ({ ns: path, dict: readJson(`content/${path}`) })));
      expect(conflicts, lang).toEqual([]);
    }
    const zh = paths('zh-TW');
    for (const [i, path] of paths('en').entries()) {
      expect(allKeys(readJson(`content/${path}`)).sort(), path)
        .toEqual(allKeys(readJson(`content/${zh[i]}`)).sort());
    }
  });
});
