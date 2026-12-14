// @ts-check
// 發行版的內容合成檔（game/content-bundle.js）：合成檔裡有的檔不再發請求，其他照常讀；合成檔載不到就退回一個一個讀。
import { describe, expect, it, vi } from 'vitest';
import { contentFetcher } from '../../public/js/game/content-bundle.js';
import { fetchJson } from '../../public/js/game/content.js';
import { loadDicts } from '../../public/js/engine/i18n.js';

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
