// @ts-check
// 發行版的內容合成檔（game/content-bundle.js）：合成檔裡有的檔不再發請求，其他照常讀；合成檔載不到就退回一個一個讀。
// 進場景前才載的那幾包：開機時只留核心要的欄位（keepFields、coreContent、coreFetcher），要進去時再載完整的、併進來
// （loadLazyContent、mergeLazyContent）。用真的內容比對「開機時」與「完整」的在 lazy-content.test.js。
import { describe, expect, it, vi } from 'vitest';
import {
  contentFetcher, coreContent, coreFetcher, keepFields, LAZY_CONTENT, loadLazyContent, mergeLazyContent,
} from '../../public/js/game/content-bundle.js';
import { fetchJson } from '../../public/js/game/content.js';
import { createI18n, extendDict, LANGS, loadDicts, textRevision } from '../../public/js/engine/i18n.js';

const BUNDLE = '/bundle/content-0123456789ab.json';
const files = {
  'index.json': { rooms: ['lobby'] },
  'shared/i18n/zh-TW/core.json': { ui: { loading: '載入中' } },
  'shared/i18n/en/core.json': { ui: { loading: 'Loading' } },
};

/** @param {Record<string, unknown>} served 網址 → JSON；沒有的回 404 */
function network(served) {
  return vi.fn(/** @type {typeof fetch} */ (async (input) => {
    const url = String(input);
    return url in served ? Response.json(served[url]) : new Response('missing', { status: 404 });
  }));
}

describe('contentFetcher', () => {
  it('開發版沒有合成檔：直接用原本的 fetch', async () => {
    const fetcher = network({});
    expect(await contentFetcher('/content/', fetcher, null)).toBe(fetcher);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('合成檔裡的檔直接拿，只發一個請求；字典照樣合併', async () => {
    const fetcher = network({ [BUNDLE]: files });
    const get = await contentFetcher('/content/', fetcher, BUNDLE);
    expect(await fetchJson('/content/index.json', get)).toEqual({ rooms: ['lobby'] });
    const dicts = await loadDicts('/content/', get, (lang) => [`shared/i18n/${lang}/core.json`]);
    expect(dicts['zh-TW'].ui.loading).toBe('載入中');
    expect(dicts.en.ui.loading).toBe('Loading');
    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([BUNDLE]);
  });

  it('合成檔沒有的檔、content/ 以外的網址照常向伺服器要', async () => {
    const fetcher = network({ [BUNDLE]: files, '/content/rooms/lobby/scene.json': { id: 'lobby' }, '/assets/manifest.json': {} });
    const get = await contentFetcher('/content/', fetcher, BUNDLE);
    expect(await fetchJson('/content/rooms/lobby/scene.json', get)).toEqual({ id: 'lobby' });
    expect(await fetchJson('/assets/manifest.json', get)).toEqual({});
    await expect(fetchJson('/content/nope.json', get)).rejects.toThrow('404');
  });

  it('合成檔裡的值是 null、字串或數字：當作沒有這筆，改讀個別檔', async () => {
    const served = { '/content/index.json': { rooms: ['lobby'] }, '/content/rooms/lobby/scene.json': { id: 'lobby' }, '/content/shared/data.json': [1] };
    const fetcher = network({ [BUNDLE]: { 'index.json': null, 'rooms/lobby/scene.json': 'oops', 'shared/data.json': 7, 'shared/list.json': [2] }, ...served });
    const get = await contentFetcher('/content/', fetcher, BUNDLE);
    expect(await fetchJson('/content/index.json', get)).toEqual({ rooms: ['lobby'] });
    expect(await fetchJson('/content/rooms/lobby/scene.json', get)).toEqual({ id: 'lobby' });
    expect(await fetchJson('/content/shared/data.json', get)).toEqual([1]);
    expect(await fetchJson('/content/shared/list.json', get)).toEqual([2]); // 陣列有效
  });

  it('合成檔載不到、壞掉或最外層不是物件：警告一次原因，退回一個一個讀', async () => {
    const single = { '/content/index.json': { rooms: [] } };
    /** @type {[typeof fetch, RegExp][]} */
    const cases = [
      [network(single), /HTTP 404/],
      [vi.fn(/** @type {typeof fetch} */ (async (input) => String(input) === BUNDLE ? new Response('{oops') : Response.json(single['/content/index.json']))), /JSON/],
      [vi.fn(/** @type {typeof fetch} */ (async (input) => {
        if (String(input) === BUNDLE) throw new TypeError('offline');
        return Response.json(single['/content/index.json']);
      })), /offline/],
      [network({ [BUNDLE]: [files], ...single }), /不是物件：array/],
      [network({ [BUNDLE]: null, ...single }), /不是物件：null/],
    ];
    for (const [fetcher, reason] of cases) {
      const warn = vi.fn();
      const get = await contentFetcher('/content/', fetcher, BUNDLE, warn);
      expect(get).toBe(fetcher);
      expect(await fetchJson('/content/index.json', get)).toEqual({ rooms: [] });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain(`內容合成檔載不到，改成一個一個讀（${BUNDLE}：`);
      expect(warn.mock.calls[0][0]).toMatch(reason);
    }
  });

  it('合成檔載到了：不警告', async () => {
    const warn = vi.fn();
    await contentFetcher('/content/', network({ [BUNDLE]: files }), BUNDLE, warn);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('keepFields：照規則留欄位', () => {
  const data = {
    version: 3,
    unlock: { achievement: 'finale' },
    exhibits: [{ id: 'frame', flag: 'devroom/frame', title: 'devroom.exhibit.frame.title', pages: [1, 2] }, { id: 'orb', flag: 'devroom/orb', lines: ['a'] }],
    lies: { achievement: 'devroom-fed', items: [{ id: 'fib', text: 'devroom.lie.fib' }], speed: 20 },
    jukebox: { groups: [{ name: 'g', tracks: [{ id: 't1', file: '/audio/t1.mp3' }] }] },
    notes: 'room only',
  };

  it('true＝整個留（同一個物件）；物件＝只留列出的欄位；[規則]＝陣列每一項都照規則；沒列的不留', () => {
    expect(keepFields(data, true)).toBe(data);
    expect(keepFields(data, {
      version: true, unlock: true, exhibits: [{ id: true, flag: true }], lies: { achievement: true, items: [{ id: true }] },
      jukebox: { groups: [{ tracks: [{ id: true }] }] },
    })).toEqual({
      version: 3,
      unlock: { achievement: 'finale' },
      exhibits: [{ id: 'frame', flag: 'devroom/frame' }, { id: 'orb', flag: 'devroom/orb' }],
      lies: { achievement: 'devroom-fed', items: [{ id: 'fib' }] },
      jukebox: { groups: [{ tracks: [{ id: 't1' }] }] },
    });
    expect(keepFields(data, {})).toEqual({});
  });

  it('不改原本的值；規則列了但資料沒有的欄位不會憑空出現', () => {
    const before = structuredClone(data);
    const kept = /** @type {Record<string, unknown>} */ (keepFields(data, { version: true, crate: { pool: true }, papers: [{ id: true }] }));
    expect(data).toEqual(before);
    expect(Object.keys(kept)).toEqual(['version']);
  });

  it('規則是物件或陣列、值卻不是：當作沒有這個欄位', () => {
    expect(keepFields({ lies: 'oops', exhibits: { id: 'x' }, jukebox: null, crate: [1] }, {
      lies: { items: true }, exhibits: [{ id: true }], jukebox: { groups: true }, crate: { pool: true },
    })).toEqual({});
    expect(keepFields(null, { a: true })).toBeUndefined();
    expect(keepFields('text', [{ a: true }])).toBeUndefined();
  });
});

describe('coreContent、coreFetcher：晚載的檔在開機時只留核心要的欄位', () => {
  const path = 'rooms/devroom/devroom.json';
  const whole = { devroom: { version: 1, unlock: { achievement: 'finale' }, exhibits: [{ id: 'frame', flag: 'devroom/frame', title: 't' }], boardSegments: 5 } };
  const pruned = { devroom: { version: 1, unlock: { achievement: 'finale' }, exhibits: [{ id: 'frame', flag: 'devroom/frame' }] } };

  it('LAZY_CONTENT：小房間那一包有資料檔、製作幕後與每個語言的字典；場景檔不在裡面（整個留在核心）', () => {
    expect(Object.keys(LAZY_CONTENT)).toEqual(['devroom']);
    expect(Object.keys(LAZY_CONTENT.devroom).sort()).toEqual([path, 'rooms/devroom/making.json', ...LANGS.map((lang) => `rooms/devroom/${lang}.json`)].sort());
    expect(Object.isFrozen(LAZY_CONTENT)).toBe(true);
  });

  it('coreContent：晚載的檔照規則裁，其他的檔原樣（同一個物件）', () => {
    expect(coreContent(path, whole)).toEqual(pruned);
    expect(coreContent('rooms/devroom/making.json', { making: { milestones: [1] } })).toEqual({});
    expect(coreContent('rooms/devroom/en.json', { scene: { devroom: { name: 'Room' } }, devroom: { door: { name: 'Door' }, about: { shortcut: 'S' }, ui: { close: 'Close' } }, making: { title: 'M' } }))
      .toEqual({ scene: { devroom: { name: 'Room' } }, devroom: { door: { name: 'Door' }, about: { shortcut: 'S' } } });
    const scene = { id: 'devroom', objects: [] };
    expect(coreContent('rooms/devroom/scene.json', scene)).toBe(scene);
    const lobby = { lobby: true };
    expect(coreContent('rooms/lobby/zh-TW.json', lobby)).toBe(lobby);
    // 裁過的再裁一次結果一樣（發行版的核心合成檔建置時已經裁過）
    expect(coreContent(path, coreContent(path, whole))).toEqual(pruned);
  });

  it('coreFetcher：只裁 content/ 底下晚載的檔；其他網址、載不到的回應原樣交出去', async () => {
    const other = { rooms: ['lobby'] };
    const fetcher = network({ [`/content/${path}`]: whole, '/content/index.json': other, [`/elsewhere/${path}`]: whole });
    const get = coreFetcher('/content/', fetcher);
    expect(await fetchJson(`/content/${path}`, get)).toEqual(pruned);
    expect(await fetchJson('/content/index.json', get)).toEqual(other);
    expect(await fetchJson(`/elsewhere/${path}`, get)).toEqual(whole);
    const missing = await get('/content/rooms/devroom/making.json');
    expect(missing.ok).toBe(false);
    expect(missing.status).toBe(404);
  });
});

describe('loadLazyContent：載一包晚載的內容（完整的檔）', () => {
  const CHUNK = '/bundle/devroom-0123456789ab.json';
  const paths = Object.keys(LAZY_CONTENT.devroom);
  const chunk = Object.fromEntries(paths.map((path) => [path, { from: path }]));
  const single = Object.fromEntries(paths.map((path) => [`/content/${path}`, { from: path }]));

  it('發行版：只發一個請求拿那一包的合成檔', async () => {
    const fetcher = network({ [CHUNK]: chunk });
    expect(await loadLazyContent('devroom', '/content/', { fetcher, url: CHUNK })).toEqual(chunk);
    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([CHUNK]);
  });

  it('開發版（沒有合成檔）：一個一個讀', async () => {
    const fetcher = network(single);
    expect(await loadLazyContent('devroom', '/content/', { fetcher, url: null })).toEqual(chunk);
    expect(fetcher.mock.calls.map(([url]) => String(url)).sort()).toEqual(Object.keys(single).sort());
  });

  it('合成檔載不到：警告一次，退回一個一個讀；合成檔少了某個檔也改讀個別的', async () => {
    const warn = vi.fn();
    expect(await loadLazyContent('devroom', '/content/', { fetcher: network(single), url: CHUNK, warn })).toEqual(chunk);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain(CHUNK);
    const { [paths[0]]: _dropped, ...partial } = chunk;
    const fetcher = network({ [CHUNK]: partial, ...single });
    expect(await loadLazyContent('devroom', '/content/', { fetcher, url: CHUNK })).toEqual(chunk);
    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([CHUNK, `/content/${paths[0]}`]);
  });

  it('任何一個檔都載不到：reject（呼叫端什麼都不併，下次再試）', async () => {
    const { [`/content/${paths[1]}`]: _dropped, ...rest } = single;
    await expect(loadLazyContent('devroom', '/content/', { fetcher: network(rest), url: null })).rejects.toThrow('404');
    await expect(loadLazyContent('devroom', '/content/', { fetcher: network({}), url: CHUNK, warn: () => {} })).rejects.toThrow('404');
  });

  it('不認得的包名：沒有檔要載', async () => {
    const fetcher = network({});
    expect(await loadLazyContent('attic', '/content/', { fetcher, url: null })).toEqual({});
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('mergeLazyContent、extendDict：併進執行中的 content 與字典', () => {
  /** 開機時的樣子：小房間只有留在核心的欄位。 */
  const boot = () => ({
    content: /** @type {Record<string, any>} */ ({ scenes: { lobby: { id: 'lobby' } }, devroom: { version: 1, exhibits: [{ id: 'frame' }] }, eggs: { list: [] } }),
    dicts: /** @type {Record<string, any>} */ ({
      'zh-TW': { ui: { loading: '載入中' }, devroom: { door: { name: '後台門' } } },
      en: { ui: { loading: 'Loading' }, devroom: { door: { name: 'Stage door' } } },
    }),
  });
  const late = () => ({
    'rooms/devroom/devroom.json': { $schema: '../../schema/devroom.schema.json', devroom: { version: 1, exhibits: [{ id: 'frame', title: 'devroom.exhibit.frame.title' }], boardSegments: 5 } },
    'rooms/devroom/making.json': { $schema: 'x', making: { milestones: [{ id: 'm1' }] } },
    'rooms/devroom/zh-TW.json': { $schema: 'x', _note: '彩蛋', devroom: { door: { name: '後台門' }, ui: { close: '關閉' } }, making: { title: '製作幕後' } },
    'rooms/devroom/en.json': { devroom: { door: { name: 'Stage door' }, ui: { close: 'Close' } }, making: { title: 'Making of' } },
  });

  it('資料檔的每個頂層欄位換成完整的；字典併進各自的語言；$schema 與 _note 不併', () => {
    const { content, dicts } = boot();
    const eggs = content.eggs;
    const warn = vi.fn();
    mergeLazyContent(late(), content, dicts, warn);
    expect(content.devroom).toEqual({ version: 1, exhibits: [{ id: 'frame', title: 'devroom.exhibit.frame.title' }], boardSegments: 5 });
    expect(content.making).toEqual({ milestones: [{ id: 'm1' }] });
    expect(content.$schema).toBeUndefined();
    expect(content.eggs).toBe(eggs);
    expect(dicts['zh-TW']).toEqual({ ui: { loading: '載入中' }, devroom: { door: { name: '後台門' }, ui: { close: '關閉' } }, making: { title: '製作幕後' } });
    expect(dicts.en.devroom.ui.close).toBe('Close');
    expect(dicts['zh-TW']._note).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it('就地改：已經建好的 i18n 下一次 t() 就查得到晚載的字，量字快取跟著失效', () => {
    const { content, dicts } = boot();
    const i18n = createI18n(dicts, 'zh-TW');
    expect(i18n.t('devroom.ui.close')).toBe('devroom.ui.close'); // 還沒載：查不到，顯示鍵
    const revision = textRevision;
    mergeLazyContent(late(), content, dicts);
    expect(i18n.t('devroom.ui.close')).toBe('關閉');
    expect(i18n.t('devroom.door.name')).toBe('後台門');
    expect(textRevision).toBeGreaterThan(revision);
    i18n.setLang('en');
    expect(i18n.t('making.title')).toBe('Making of');
  });

  it('場景檔放進 content.scenes；開機時沒載到的語言不補', () => {
    const { content, dicts } = boot();
    delete dicts.en;
    mergeLazyContent({ ...late(), 'rooms/attic/scene.json': { $schema: 'x', id: 'attic', objects: [] } }, content, dicts);
    expect(content.scenes.attic).toEqual({ id: 'attic', objects: [] });
    expect(content.scenes.lobby).toEqual({ id: 'lobby' });
    expect(Object.keys(dicts)).toEqual(['zh-TW']);
  });

  it('晚載的字跟開機載的不一樣：晚載的蓋過去，警告列出是哪個檔的哪個鍵；一樣的不算', () => {
    const { content, dicts } = boot();
    const files = late();
    files['rooms/devroom/zh-TW.json'].devroom.door.name = '另一扇門';
    const warn = vi.fn();
    mergeLazyContent(files, content, dicts, warn);
    expect(dicts['zh-TW'].devroom.door.name).toBe('另一扇門');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('i18n zh-TW');
    expect(warn.mock.calls[0][0]).toContain('rooms/devroom/zh-TW.json: devroom.door.name');
  });

  it('extendDict：回傳衝突；一邊是字一邊是物件也算，晚載的蓋過去', () => {
    const dict = { a: { b: 'one', c: 'same' }, d: 'text' };
    expect(extendDict(dict, [{ ns: 'late.json', dict: { a: { b: 'two', c: 'same', e: 'new' }, d: { f: 'now an object' } } }]))
      .toEqual(['late.json: a.b', 'late.json: d']);
    expect(dict).toEqual({ a: { b: 'two', c: 'same', e: 'new' }, d: { f: 'now an object' } });
    expect(extendDict(dict, [{ ns: 'empty.json', dict: null }])).toEqual([]);
  });
});
