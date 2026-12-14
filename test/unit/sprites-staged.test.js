// @ts-check
// 圖分批載（sprites.js 的 openSprites）：只讀清單不載圖，load(鍵…) 才載那幾個鍵所在的合圖或單張圖；
// 合圖的格子第一次用到才切；還沒載就被用到會在背景補載；載不到的下次再試，警告只印一次。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openSprites, SPRITE_RETRY_MS } from '../../public/js/engine/sprites.js';

const cell = (/** @type {number} */ x) => ({ frame: { x, y: 0, w: 8, h: 8 }, sourceSize: { w: 8, h: 8 } });
const MANIFEST = {
  'char-robot': { atlas: 'atlas/characters.json' },
  'char-bug': { atlas: 'atlas/characters.json' },
  sign: { atlas: 'atlas/props.json' },
  'room-lobby': 'rooms/room-lobby.png',
  'room-cache': 'rooms/room-cache.png',
};
const ATLASES = {
  '/assets/atlas/characters.json': { meta: { image: 'characters.png' }, frames: { 'char-robot': cell(0), 'char-bug': cell(8) } },
  '/assets/atlas/props.json': { meta: { image: 'props.png' }, frames: { sign: cell(0) } },
};

/**
 * 假的網路：fetch 讀 files，Image 照 broken 決定成功或失敗。回傳記錄與「切了幾張 canvas」。
 * @param {Record<string, unknown>} files @param {Set<string>} [broken]
 */
function stubNetwork(files, broken = new Set()) {
  /** @type {string[]} */
  const fetched = [];
  /** @type {string[]} */
  const images = [];
  const cut = { count: 0 };
  vi.stubGlobal('fetch', vi.fn(async (/** @type {string} */ url) => {
    fetched.push(url);
    return Object.hasOwn(files, url) && !broken.has(url)
      ? { ok: true, status: 200, json: async () => files[url] }
      : { ok: false, status: 404, json: async () => { throw new Error('404'); } };
  }));
  vi.stubGlobal('Image', class {
    constructor() {
      this.width = 16; this.height = 16; this.naturalWidth = 16; this.naturalHeight = 16;
      /** @type {(() => void) | null} */ this.onload = null;
      /** @type {(() => void) | null} */ this.onerror = null;
      this._src = '';
    }
    set src(value) {
      this._src = value;
      images.push(value);
      queueMicrotask(() => (broken.has(value) ? this.onerror?.() : this.onload?.()));
    }
    get src() { return this._src; }
  });
  vi.stubGlobal('document', {
    createElement: () => {
      cut.count += 1;
      return { width: 0, height: 0, getContext: () => ({ drawImage() {}, fillRect() {} }), toDataURL: () => 'data:cut' };
    },
  });
  return { fetched, images, cut, broken };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('openSprites：只讀清單', () => {
  it('圖先不載；清單已經在手上（發行版放進程式）就連清單也不下載', async () => {
    const net = stubNetwork(ATLASES);
    const sprites = await openSprites('/assets/manifest.json', vi.fn(), MANIFEST);
    expect(net.fetched).toEqual([]);
    expect(net.images).toEqual([]);
    expect(sprites.names()).toEqual(Object.keys(MANIFEST));
    expect(sprites.has('char-robot')).toBe(false);
    expect(sprites.ready(['char-robot'])).toBe(false);
    expect(sprites.ready(['不在清單裡的'])).toBe(true);
  });

  it('沒給清單就下載（開發版）；載不到就丟錯，由開機流程接', async () => {
    const net = stubNetwork({ ...ATLASES, '/assets/manifest.json': MANIFEST });
    const sprites = await openSprites('/assets/manifest.json');
    expect(net.fetched).toEqual(['/assets/manifest.json']);
    expect(sprites.names()).toHaveLength(5);
    stubNetwork({});
    await expect(openSprites('/assets/manifest.json')).rejects.toThrow(/Failed to load manifest/);
  });
});

describe('load：只載要的那幾個來源', () => {
  it('載角色合圖：只抓那一張合圖，其他合圖與房間背景都沒動；格子第一次用到才切', async () => {
    const net = stubNetwork(ATLASES);
    const sprites = await openSprites('/assets/manifest.json', vi.fn(), MANIFEST);
    const loading = sprites.load(['char-robot', 'char-bug']);
    expect(sprites.pending()).toBe(1);
    expect(await loading).toBe(true);
    expect(sprites.pending()).toBe(0);
    expect(net.fetched).toEqual(['/assets/atlas/characters.json']);
    expect(net.images).toEqual(['/assets/atlas/characters.png']);
    expect(sprites.ready(['char-robot', 'char-bug'])).toBe(true);
    expect(sprites.has('char-bug')).toBe(true);
    expect(net.cut.count).toBe(0);
    expect(sprites.frame('char-robot')).toMatchObject({ sx: 0, sy: 0, frame: 0 });
    expect(net.cut.count).toBe(1);
    sprites.frame('char-robot');
    sprites.image('char-robot');
    expect(net.cut.count).toBe(1);
    expect(sprites.imageUrl('char-bug')).toBe('data:cut');
    expect(net.cut.count).toBe(2);
  });

  it('同一個來源同時要兩次只抓一次；載好之後再要不會重抓', async () => {
    const net = stubNetwork(ATLASES);
    const sprites = await openSprites('/assets/manifest.json', vi.fn(), MANIFEST);
    await Promise.all([sprites.load(['room-lobby']), sprites.load(['room-lobby', 'sign'])]);
    await sprites.load(['room-lobby', 'sign']);
    expect(net.images.filter((url) => url === '/assets/rooms/room-lobby.png')).toHaveLength(1);
    expect(net.fetched).toEqual(['/assets/atlas/props.json']);
    expect(sprites.imageUrl('room-lobby')).toBe('/assets/rooms/room-lobby.png');
  });

  it('loadAll 全部載（場景編輯器、分享圖）', async () => {
    const net = stubNetwork(ATLASES);
    const sprites = await openSprites('/assets/manifest.json', vi.fn(), MANIFEST);
    expect(await sprites.loadAll()).toBe(true);
    expect(net.images).toHaveLength(4);
    expect(sprites.ready(sprites.names())).toBe(true);
  });
});

describe('還沒載就被用到', () => {
  it('這一次回 null，背景補載，到了之後就有', async () => {
    const net = stubNetwork(ATLASES);
    const sprites = await openSprites('/assets/manifest.json', vi.fn(), MANIFEST);
    expect(sprites.frame('room-cache')).toBeNull();
    expect(sprites.pending()).toBe(1);
    expect(sprites.frame('room-cache')).toBeNull(); // 正在載：不重抓
    await sprites.load(['room-cache']);
    expect(net.images).toEqual(['/assets/rooms/room-cache.png']);
    expect(sprites.frame('room-cache')).toMatchObject({ sw: 16, sh: 16 });
  });

  it('角色圖晚到：先畫替代色塊，合圖到了換成真的圖', async () => {
    stubNetwork(ATLASES);
    const sprites = await openSprites('/assets/manifest.json', vi.fn(), MANIFEST);
    const before = sprites.charFrame('robot', 0);
    expect(before?.img.width).toBe(32); // 替代色塊是 32×32 的 canvas
    await sprites.load(['char-robot']);
    const after = sprites.charFrame('robot', 0);
    expect(after).not.toBe(before);
    expect(after?.img).not.toBe(before?.img);
    expect(sprites.charFrame('robot', 0)).toBe(after);
  });
});

describe('載不到', () => {
  it('load 不會 reject、回 false、警告一次；下一次 load 會再試，成功就有圖', async () => {
    vi.useFakeTimers();
    const url = '/assets/rooms/room-cache.png';
    const net = stubNetwork(ATLASES, new Set([url]));
    const warn = vi.fn();
    const sprites = await openSprites('/assets/manifest.json', warn, MANIFEST);
    const first = sprites.load(['room-cache', 'room-lobby']);
    await vi.runAllTimersAsync();
    expect(await first).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toBe(`[sprites] 有 1 個檔載不到（畫面上不畫這些圖）：${url}`);
    expect(sprites.imageUrl('room-lobby')).toBe('/assets/rooms/room-lobby.png');
    expect(sprites.ready(['room-cache'])).toBe(false);
    expect(net.images.filter((u) => u === url)).toHaveLength(2); // 每一次嘗試自己重試一次

    net.broken.clear();
    const second = sprites.load(['room-cache']);
    await vi.runAllTimersAsync();
    expect(await second).toBe(true);
    expect(sprites.frame('room-cache')).not.toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('被用到時隔 SPRITE_RETRY_MS 才再試，一直載不到也只警告一次', async () => {
    vi.useFakeTimers();
    const url = '/assets/rooms/room-cache.png';
    const net = stubNetwork(ATLASES, new Set([url]));
    const warn = vi.fn();
    const sprites = await openSprites('/assets/manifest.json', warn, MANIFEST);
    const first = sprites.load(['room-cache']);
    await vi.runAllTimersAsync();
    await first;
    const tries = () => net.images.filter((u) => u === url).length;
    expect(tries()).toBe(2);
    // 每一幀都會問：等待期間不重抓
    for (let i = 0; i < 20; i++) expect(sprites.frame('room-cache')).toBeNull();
    expect(tries()).toBe(2);
    await vi.advanceTimersByTimeAsync(SPRITE_RETRY_MS);
    expect(sprites.frame('room-cache')).toBeNull();
    await vi.runAllTimersAsync();
    expect(tries()).toBe(4);
    expect(warn).toHaveBeenCalledTimes(1);
    // 網路好了：下一次重試就載到
    net.broken.clear();
    await vi.advanceTimersByTimeAsync(SPRITE_RETRY_MS);
    expect(sprites.frame('room-cache')).toBeNull();
    await vi.runAllTimersAsync();
    expect(sprites.frame('room-cache')).not.toBeNull();
  });

  it('合圖的資料載不到：那張合圖的鍵都沒有圖，其他來源照常', async () => {
    vi.useFakeTimers();
    stubNetwork(ATLASES, new Set(['/assets/atlas/props.json']));
    const warn = vi.fn();
    const sprites = await openSprites('/assets/manifest.json', warn, MANIFEST);
    const loading = sprites.loadAll();
    await vi.runAllTimersAsync();
    expect(await loading).toBe(false);
    expect(warn.mock.calls[0][0]).toContain('/assets/atlas/props.json');
    expect(sprites.has('sign')).toBe(false);
    expect(sprites.has('char-robot')).toBe(true);
  });
});
