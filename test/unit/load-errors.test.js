// @ts-check
// 載入失敗的記錄：圖與合圖載不到時合成一則警告（不一個檔一則），沒有網址的 <img> 不設 src（空字串會讓瀏覽器再抓一次頁面）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSprites } from '../../public/js/engine/sprites.js';

/**
 * 假的 Image：網址在 broken 裡就 onerror，不然 onload。
 * @param {Set<string>} broken
 */
function stubImages(broken) {
  /** @type {string[]} */
  const requested = [];
  vi.stubGlobal('Image', class {
    constructor() {
      this.width = 16; this.height = 16; this.naturalWidth = 16; this.naturalHeight = 16;
      /** @type {string} */
      this._src = '';
      /** @type {(() => void) | undefined} */
      this.onerror = undefined;
      /** @type {(() => void) | undefined} */
      this.onload = undefined;
    }
    /** @param {string} value */
    set src(value) {
      this._src = value;
      requested.push(value);
      queueMicrotask(() => (broken.has(value) ? this.onerror?.() : this.onload?.()));
    }
    /** @returns {string} */
    get src() { return this._src; }
  });
  vi.stubGlobal('document', {
    createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage() {} }) }),
  });
  return requested;
}

/** @param {Record<string, unknown>} files 網址 → JSON（沒有的網址回 404） */
function stubFetch(files) {
  vi.stubGlobal('fetch', vi.fn(async (url) => (Object.hasOwn(files, url)
    ? { ok: true, status: 200, json: async () => files[url] }
    : { ok: false, status: 404, json: async () => { throw new Error('404'); } })));
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('loadSprites：載不到的圖', () => {
  it('合圖資料、合圖、單張圖載不到：全部載完後只警告一次，列出每個網址；其他圖照常可用', async () => {
    vi.useFakeTimers();
    stubFetch({
      '/assets/manifest.json': {
        ok: 'ok.png', gone: 'gone.png', a: { atlas: 'atlas/missing.json' }, b: { atlas: 'atlas/broken.json' },
      },
      '/assets/atlas/broken.json': { meta: { image: 'broken.png' }, frames: { b: { frame: { x: 0, y: 0, w: 8, h: 8 }, sourceSize: { w: 8, h: 8 } } } },
    });
    const requested = stubImages(new Set(['/assets/gone.png', '/assets/atlas/broken.png']));
    const warn = vi.fn();
    const loading = loadSprites('/assets/manifest.json', warn);
    await vi.runAllTimersAsync();
    const sprites = await loading;
    expect(warn).toHaveBeenCalledTimes(1);
    const [message] = warn.mock.calls[0];
    expect(message).toMatch(/^\[sprites\] 有 3 個檔載不到（畫面上不畫這些圖）：/);
    for (const url of ['/assets/atlas/missing.json', '/assets/atlas/broken.png', '/assets/gone.png']) expect(message).toContain(url);
    expect(sprites.imageUrl('ok')).toBe('/assets/ok.png');
    expect(sprites.imageUrl('gone')).toBe('');
    // 載不到的圖重試一次（暫時的網路問題），不會一直重抓
    expect(requested.filter((u) => u === '/assets/gone.png')).toHaveLength(2);
  });

  it('全部載到：不警告', async () => {
    stubFetch({ '/assets/manifest.json': { ok: 'ok.png' } });
    stubImages(new Set());
    const warn = vi.fn();
    await loadSprites('/assets/manifest.json', warn);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('沒有網址的圖不設 src', () => {
  it('開發者房間的 img()：網址是空字串就不設 src', async () => {
    const { fakeDocument } = await import('../helpers/dom-tree.js');
    vi.stubGlobal('document', fakeDocument());
    const { img } = await import('../../public/js/game/features/devroom/ui.js');
    const none = img('', '', 'dr-critter');
    expect('src' in none).toBe(false);
    expect(img('/a.png').src).toBe('/a.png');
  });
});

describe('開發者房間的小圖（roomImage）', () => {
  /** 假的 Image：記下每一張，測試自己決定 onload 或 onerror。 */
  function stubRoomImages() {
    /** @type {any[]} */
    const made = [];
    vi.stubGlobal('Image', class {
      constructor() { this.complete = false; this.naturalWidth = 0; made.push(this); }
    });
    return made;
  }

  it('載不到：從快取淘汰，5 秒內不重抓，之後再試；載到了就照常回傳', async () => {
    const made = stubRoomImages();
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.resetModules();
    const { roomImage, ROOM_IMAGE_RETRY_MS } = await import('../../public/js/game/features/devroom/ui.js');
    expect(roomImage('/walk.png')).toBeNull();
    expect(roomImage('/walk.png')).toBeNull();
    expect(made).toHaveLength(1);
    made[0].onerror();
    expect(warn).toHaveBeenCalledTimes(1);
    // 每一幀都會問：等待期間不建新的圖
    for (let i = 0; i < 10; i += 1) {
      now += 100;
      expect(roomImage('/walk.png')).toBeNull();
    }
    expect(made).toHaveLength(1);
    now = 1000 + ROOM_IMAGE_RETRY_MS;
    expect(roomImage('/walk.png')).toBeNull();
    expect(made).toHaveLength(2);
    expect(made[1].src).toBe('/walk.png');
    Object.assign(made[1], { complete: true, naturalWidth: 32 });
    made[1].onload();
    expect(roomImage('/walk.png')).toBe(made[1]);
    expect(made).toHaveLength(2);
    // 等待與重試期間都沒有再警告
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('沒有網址：不建圖', async () => {
    const made = stubRoomImages();
    vi.resetModules();
    const { roomImage } = await import('../../public/js/game/features/devroom/ui.js');
    expect(roomImage('')).toBeNull();
    expect(made).toHaveLength(0);
  });
});
