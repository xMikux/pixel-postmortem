// @ts-check
// 哪個場景要哪些圖（travel.js 的 spritePlan／sceneSprites）、進場景前等圖（loadSceneSprites、travel）、閒置時預載下一間。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSpritesFromLoaded, parseManifestEntry } from '../../public/js/engine/sprites.js';
import { createRegistry } from '../../public/js/game/registry.js';
import {
  createTravel, forgetSpritePlans, LOADING_NOTE_MS, loadSceneAssets, loadSceneSprites, nextRoom, preloadDoorScenes, preloadNextRoom, sceneSprites,
  SPRITE_WAIT_MS, spritePlan,
} from '../../public/js/game/travel.js';
import { content, readJson } from '../helpers/content.js';
import { installBusyLock } from '../../public/js/game/busy.js';

/** @typedef {import('../../types/ctx').Sprites} Sprites */

const manifest = /** @type {Record<string, unknown>} */ (readJson('assets/manifest.json'));
/** @type {Record<string, NonNullable<ReturnType<typeof parseManifestEntry>>>} */
const metas = {};
for (const [key, value] of Object.entries(manifest)) {
  const meta = parseManifestEntry(value);
  if (meta) metas[key] = meta;
}
/** 鍵 → 它的來源（合圖或單張圖）。 @param {string} name */
const sourceOf = (name) => metas[name]?.atlas ?? metas[name]?.file ?? '';

/**
 * 假的分批圖庫：真的清單，load 由測試決定什麼時候完成。
 * @param {{ loaded?: string[] }} [o] 一開始就載好的來源
 */
function stagedSprites({ loaded = [] } = {}) {
  const done = new Set(loaded);
  /** @type {{ names: string[], finish: () => void }[]} */
  const calls = [];
  const loader = {
    load: (/** @type {Iterable<string>} */ names) => new Promise((/** @type {(ok: boolean) => void} */ resolve) => {
      const list = [...names];
      calls.push({ names: list, finish: () => { for (const name of list) done.add(sourceOf(name)); resolve(true); } });
    }),
    ready: (/** @type {Iterable<string>} */ names) => [...names].every((name) => done.has(sourceOf(name))),
    pending: () => 0,
    onReady: () => {},
  };
  return { sprites: createSpritesFromLoaded(metas, new Map(), (img) => img, loader), calls, done };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('spritePlan：每個場景要哪些圖', () => {
  const { sprites } = stagedSprites();
  const plan = spritePlan(content, sprites);
  const sourcesOf = (/** @type {string[]} */ names) => names.map(sourceOf).sort();

  it('每個場景都要的：道具、物品、帽子、獎品、角色、介面、包裹這幾張合圖；沒有房間背景，也沒有開發者房間的合圖', () => {
    expect(sourcesOf(plan.common)).toEqual([
      'atlas/characters.json', 'atlas/hats.json', 'atlas/items.json', 'atlas/parcel.json', 'atlas/prizes.json', 'atlas/props.json', 'atlas/ui.json',
    ]);
  });

  it('每個場景自己的：背景那一張；別的房間的背景不在裡面', () => {
    for (const [id, scene] of Object.entries(content.scenes)) {
      const own = sourcesOf(plan.scenes.get(id) ?? []);
      expect(own, id).toContain(sourceOf(/** @type {string} */ (scene.bg)));
      const others = Object.values(content.scenes).map((s) => sourceOf(/** @type {string} */ (s.bg))).filter((file) => file !== sourceOf(/** @type {string} */ (scene.bg)));
      for (const file of others) expect(own, `${id} 不該載 ${file}`).not.toContain(file);
    }
    expect(sourcesOf(plan.scenes.get('lobby') ?? [])).toEqual(['rooms/room-lobby.png']);
  });

  it('開發者房間：自己的合圖、背景，加上 content.devroom 提到的法陣動畫', () => {
    expect(sourcesOf(plan.scenes.get('devroom') ?? [])).toEqual(['atlas/devroom.json', 'rooms/magic.png', 'rooms/room-devroom.png']);
  });

  it('場景檔與資料檔提到的每一個圖鍵，都在那個場景要等的來源裡', () => {
    for (const id of Object.keys(content.scenes)) {
      const have = new Set(sceneSprites(content, sprites, id).map(sourceOf));
      /** @param {unknown} node */
      const walk = (node) => {
        if (typeof node === 'string') {
          if (metas[node]) expect(have.has(sourceOf(node)), `${id}: ${node}`).toBe(true);
        } else if (node && typeof node === 'object') Object.values(node).forEach(walk);
      };
      walk(content.scenes[id]);
    }
  });

  it('沒有圖庫、或圖庫不是分批載的：沒有東西要等', () => {
    expect(sceneSprites(content, null, 'lobby')).toEqual([]);
    expect(sceneSprites(content, /** @type {any} */ ({ frame: () => null }), 'lobby')).toEqual([]);
    expect(loadSceneSprites(content, null, 'lobby')).toBeNull();
  });
});

describe('loadSceneSprites：等場景的圖', () => {
  it('都載好了就回 null（呼叫端不用等）', () => {
    const { sprites, calls } = stagedSprites({ loaded: Object.keys(metas).map(sourceOf) });
    expect(loadSceneSprites(content, sprites, 'services')).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('還沒載：等到 load 完成；要的是共用的合圖加這個場景的背景', async () => {
    const { sprites, calls } = stagedSprites();
    const waiting = loadSceneSprites(content, sprites, 'services');
    expect(waiting).toBeInstanceOf(Promise);
    let done = false;
    void waiting?.then(() => { done = true; });
    await Promise.resolve();
    expect(done).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0].names.map(sourceOf)).toContain('rooms/room-services.png');
    expect(calls[0].names.map(sourceOf)).not.toContain('rooms/room-cache.png');
    calls[0].finish();
    await waiting;
    expect(done).toBe(true);
  });

  it('等超過 LOADING_NOTE_MS 才顯示載入中，等完收掉；最多等 SPRITE_WAIT_MS 就放行', async () => {
    vi.useFakeTimers();
    const { sprites } = stagedSprites();
    const hide = vi.fn();
    const onSlow = vi.fn(() => hide);
    let done = false;
    void loadSceneSprites(content, sprites, 'cache', { onSlow })?.then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(LOADING_NOTE_MS - 1);
    expect(onSlow).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(onSlow).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(SPRITE_WAIT_MS - LOADING_NOTE_MS - 1);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
    expect(hide).toHaveBeenCalledTimes(1);
  });

  it('很快就載到：不顯示載入中', async () => {
    vi.useFakeTimers();
    const { sprites, calls } = stagedSprites();
    const onSlow = vi.fn(() => () => {});
    const waiting = loadSceneSprites(content, sprites, 'cache', { onSlow });
    calls[0].finish();
    await waiting;
    await vi.advanceTimersByTimeAsync(LOADING_NOTE_MS * 2);
    expect(onSlow).not.toHaveBeenCalled();
  });
});

describe('travel：圖到齊才開始過場', () => {
  /** @param {Sprites} sprites @param {string[]} log */
  function travelCtx(sprites, log) {
    const ctx = /** @type {any} */ ({
      running: true, content, sprites,
      game: { sceneId: 'lobby', scene: content.scenes.lobby, inspected: new Set(), player: { pos: [0, 0] } },
      dialog: { open: true, show: () => {} },
      t: (/** @type {string} */ key) => key,
      showToast: (/** @type {string} */ text) => log.push(`toast ${text}`),
      features: createRegistry([{ id: 'walk', transition: async (/** @type {any} */ _c, /** @type {any} */ info) => { log.push('transition'); info.swap(); } }]),
      setScene: (/** @type {string} */ id) => { log.push(`setScene ${id}`); ctx.game.sceneId = id; ctx.game.scene = content.scenes[id]; },
      persist: () => {},
      reduced: () => true,
    });
    installBusyLock(ctx);
    ctx.features.setContext(ctx);
    Object.assign(ctx, createTravel(ctx));
    return ctx;
  }

  it('目的地的圖還沒到：角色留在原地（busy），到了才過場、換場景', async () => {
    const { sprites, calls } = stagedSprites();
    /** @type {string[]} */
    const log = [];
    const ctx = travelCtx(sprites, log);
    const going = ctx.travel('services', [320, 268]);
    await Promise.resolve();
    expect(ctx.busy).toBe(true);
    expect(log).toEqual([]);
    expect(ctx.game.sceneId).toBe('lobby');
    calls[0].finish();
    await going;
    expect(log).toEqual(['transition', 'setScene services']);
    expect(ctx.busy).toBe(false);
  });

  it('圖已經載好：不用等，也不另外要圖', async () => {
    const { sprites, calls } = stagedSprites({ loaded: Object.keys(metas).map(sourceOf) });
    /** @type {string[]} */
    const log = [];
    const ctx = travelCtx(sprites, log);
    await ctx.travel('services', [320, 268]);
    expect(log).toEqual(['transition', 'setScene services']);
    expect(calls).toHaveLength(0);
  });

  it('等得久：提示條顯示載入中；一直等不到也會在 SPRITE_WAIT_MS 後換過去', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('document', { getElementById: () => null });
    const { sprites } = stagedSprites();
    /** @type {string[]} */
    const log = [];
    const ctx = travelCtx(sprites, log);
    const going = ctx.travel('services', [320, 268]);
    await vi.advanceTimersByTimeAsync(LOADING_NOTE_MS);
    expect(log).toEqual(['toast ui.loading']);
    await vi.advanceTimersByTimeAsync(SPRITE_WAIT_MS);
    await going;
    expect(log.slice(-2)).toEqual(['transition', 'setScene services']);
    expect(ctx.busy).toBe(false);
    const toasts = log.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(log).toHaveLength(toasts); // 換過去之後不再顯示
  });
});

describe('閒置時預載主線的下一間', () => {
  it('nextRoom：照章節順序；最後一站之後看門', () => {
    expect(nextRoom(content, 'lobby')).toBe(content.flow[0].room);
    expect(nextRoom(content, content.flow[0].room)).toBe(content.flow[1].room);
    const last = content.flow[content.flow.length - 1].room;
    const after = nextRoom(content, last);
    expect(after === null || Boolean(content.scenes[after])).toBe(true);
    expect(after).not.toBe(last);
  });

  it('排在 requestIdleCallback：載下一間要的圖；排了之後又換場景就不載', () => {
    /** @type {(() => void)[]} */
    const idle = [];
    vi.stubGlobal('requestIdleCallback', (/** @type {() => void} */ fn) => { idle.push(fn); });
    const { sprites, calls } = stagedSprites();
    const ctx = /** @type {any} */ ({ content, sprites, running: true, game: { sceneId: 'lobby' } });
    preloadNextRoom(ctx);
    preloadNextRoom(ctx); // 同一個場景只排一次
    expect(idle).toHaveLength(1);
    expect(calls).toHaveLength(0);
    idle[0]();
    expect(calls).toHaveLength(1);
    expect(calls[0].names.map(sourceOf)).toContain(sourceOf(/** @type {string} */ (content.scenes[content.flow[0].room].bg)));

    ctx.game.sceneId = 'cache';
    preloadNextRoom(ctx);
    ctx.game.sceneId = 'mgmt';
    idle[1]();
    expect(calls).toHaveLength(1);
  });

  it('沒有 requestIdleCallback 就用計時器；沒有分批圖庫就什麼都不做', () => {
    vi.useFakeTimers();
    vi.stubGlobal('requestIdleCallback', undefined);
    const { sprites, calls } = stagedSprites();
    preloadNextRoom(/** @type {any} */ ({ content, sprites, running: true, game: { sceneId: 'lobby' } }));
    vi.advanceTimersByTime(750);
    expect(calls).toHaveLength(1);
    preloadNextRoom(/** @type {any} */ ({ content, sprites: null, running: true, game: { sceneId: 'lobby' } }));
    vi.advanceTimersByTime(750);
    expect(calls).toHaveLength(1);
  });
});

describe('程式與內容進去前才載的場景（game/scene-chunks.js）：先等那一包，再等圖', () => {
  /**
   * 假的 scene-chunks：只有 devroom 是晚載的，load 由測試決定什麼時候、成功或失敗。
   * @param {{ done?: boolean }} [o]
   */
  function fakeChunks({ done = false } = {}) {
    /** @type {((ok: boolean) => void)[]} */
    const pending = [];
    const state = { done, pending, loads: 0 };
    /** @type {Promise<boolean> | null} */
    let loading = null;
    const chunks = /** @type {import('../../public/js/game/scene-chunks.js').SceneChunks} */ ({
      load(sceneId) {
        if (sceneId !== 'devroom' || state.done) return null;
        state.loads += 1;
        loading ??= new Promise((/** @type {(ok: boolean) => void} */ resolve) => { state.pending.push(resolve); })
          .then((ok) => { loading = null; if (ok) state.done = true; return ok; });
        return loading;
      },
      waiting: (sceneId) => sceneId === 'devroom' && !state.done,
      anyWaiting: () => !state.done,
      loading: () => loading !== null,
    });
    /** @param {boolean} ok */
    const settle = (ok) => { for (const resolve of state.pending.splice(0)) resolve(ok); };
    return { chunks, state, settle };
  }

  /** @param {Sprites} sprites @param {string[]} log @param {ReturnType<typeof fakeChunks>['chunks']} chunks */
  function travelCtx(sprites, log, chunks) {
    const ctx = /** @type {any} */ ({
      running: true, content, sprites, chunks, visible: [],
      game: { sceneId: 'plaza', scene: content.scenes.plaza, inspected: new Set(), player: { pos: [0, 0] } },
      dialog: { open: true, show: () => {} },
      t: (/** @type {string} */ key) => key,
      showToast: (/** @type {string} */ text) => log.push(`toast ${text}`),
      features: createRegistry([{ id: 'walk', transition: async (/** @type {any} */ _c, /** @type {any} */ info) => { log.push('transition'); info.swap(); } }]),
      setScene: (/** @type {string} */ id) => { log.push(`setScene ${id}`); ctx.game.sceneId = id; ctx.game.scene = content.scenes[id]; },
      persist: () => {},
      reduced: () => true,
    });
    installBusyLock(ctx);
    ctx.features.setContext(ctx);
    Object.assign(ctx, createTravel(ctx));
    return ctx;
  }

  afterEach(() => {
    forgetSpritePlans();
  });

  it('那一包還沒到：角色留在原地、還不要圖；到了才要那個場景的圖，圖到了才過場', async () => {
    const { sprites, calls } = stagedSprites();
    const { chunks, state, settle } = fakeChunks();
    /** @type {string[]} */
    const log = [];
    const ctx = travelCtx(sprites, log, chunks);
    const then = vi.fn();
    const going = ctx.travel('devroom', [320, 290], then);
    await Promise.resolve();
    expect(state.loads).toBe(1);
    expect(ctx.busy).toBe(true);
    expect(calls).toHaveLength(0); // 要哪些圖寫在那一包的內容裡，到了才算
    settle(true);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].names.map(sourceOf)).toContain('rooms/room-devroom.png');
    expect(log).toEqual([]);
    expect(ctx.game.sceneId).toBe('plaza');
    calls[0].finish();
    await going;
    expect(log).toEqual(['transition', 'setScene devroom']);
    expect(ctx.busy).toBe(false);
    expect(then).toHaveBeenCalledTimes(1);
  });

  it('那一包載不到：不過場、不換場景，放開操作、提示載入失敗；再走一次會重載，載到就進去', async () => {
    const { sprites } = stagedSprites({ loaded: Object.keys(metas).map(sourceOf) });
    const { chunks, state, settle } = fakeChunks();
    /** @type {string[]} */
    const log = [];
    const ctx = travelCtx(sprites, log, chunks);
    const then = vi.fn();
    const going = ctx.travel('devroom', [320, 290], then);
    await Promise.resolve();
    settle(false);
    await going;
    expect(log).toEqual(['toast ui.loadFailed']);
    expect(ctx.game.sceneId).toBe('plaza');
    expect(ctx.busy).toBe(false);
    expect(then).not.toHaveBeenCalled();
    const again = ctx.travel('devroom', [320, 290], then);
    await Promise.resolve();
    expect(state.loads).toBe(2);
    settle(true);
    await again;
    expect(log).toEqual(['toast ui.loadFailed', 'transition', 'setScene devroom']);
    expect(then).toHaveBeenCalledTimes(1);
  });

  it('等得久先顯示載入中；等到 SPRITE_WAIT_MS 還沒到就當作沒載到，留在原地（那一包繼續載，下次就快）', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('document', { getElementById: () => null });
    const { sprites } = stagedSprites({ loaded: Object.keys(metas).map(sourceOf) });
    const { chunks, state, settle } = fakeChunks();
    /** @type {string[]} */
    const log = [];
    const ctx = travelCtx(sprites, log, chunks);
    const going = ctx.travel('devroom', [320, 290]);
    await vi.advanceTimersByTimeAsync(LOADING_NOTE_MS);
    expect(log).toEqual(['toast ui.loading']);
    await vi.advanceTimersByTimeAsync(SPRITE_WAIT_MS);
    await going;
    // 等的時候「載入中」會重複顯示（提示條自己會收）；最後換成載入失敗
    expect(new Set(log.slice(0, -1))).toEqual(new Set(['toast ui.loading']));
    expect(log.at(-1)).toBe('toast ui.loadFailed');
    expect(ctx.game.sceneId).toBe('plaza');
    expect(ctx.busy).toBe(false);
    // 晚到的那一包照樣收下：下一次不用再等
    settle(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(state.done).toBe(true);
    await ctx.travel('devroom', [320, 290]);
    expect(log.slice(-2)).toEqual(['transition', 'setScene devroom']);
  });

  it('已經載好的那一包、不是晚載的場景：跟以前一樣只等圖', async () => {
    const { sprites, calls } = stagedSprites({ loaded: Object.keys(metas).map(sourceOf) });
    const { chunks, state } = fakeChunks({ done: true });
    expect(loadSceneAssets(content, sprites, 'devroom', { chunks })).toBeNull();
    expect(loadSceneAssets(content, sprites, 'services', { chunks: fakeChunks().chunks })).toBeNull();
    expect(state.loads).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it('loadSceneAssets 的結果：那一包到了是 true（圖沒到齊也算），沒到是 false', async () => {
    const { sprites, calls } = stagedSprites();
    const ok = fakeChunks();
    const waiting = loadSceneAssets(content, sprites, 'devroom', { chunks: ok.chunks });
    ok.settle(true);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    calls[0].finish();
    expect(await waiting).toBe(true);
    const failed = fakeChunks();
    const refused = loadSceneAssets(content, sprites, 'devroom', { chunks: failed.chunks });
    failed.settle(false);
    expect(await refused).toBe(false);
    expect(calls).toHaveLength(1); // 沒到就不要圖
  });

  it('看得到通往那種場景的門：閒下來先載那一包，到了再載它的圖；只排一次，換了場景就不載', async () => {
    /** @type {(() => void)[]} */
    const idle = [];
    vi.stubGlobal('requestIdleCallback', (/** @type {() => void} */ fn) => { idle.push(fn); });
    const { sprites, calls } = stagedSprites();
    const { chunks, state, settle } = fakeChunks();
    const ctx = /** @type {any} */ ({
      content, sprites, chunks, running: true, game: { sceneId: 'plaza' },
      visible: [{ id: 'stall' }, { id: 'door-devroom', door: { to: 'devroom' } }, { id: 'door-lobby', door: { to: 'lobby' } }],
    });
    preloadDoorScenes(ctx);
    preloadDoorScenes(ctx); // 物件重算好幾次也只排一次
    expect(idle).toHaveLength(1);
    expect(state.loads).toBe(0);
    idle[0]();
    expect(state.loads).toBe(1);
    expect(calls).toHaveLength(0);
    settle(true);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].names.map(sourceOf)).toContain('rooms/room-devroom.png');
    // 都載好了：之後看到門什麼都不做
    preloadDoorScenes(ctx);
    expect(idle).toHaveLength(1);

    const later = fakeChunks();
    const moved = /** @type {any} */ ({ content, sprites, chunks: later.chunks, running: true, game: { sceneId: 'plaza' }, visible: [{ id: 'door-devroom', door: { to: 'devroom' } }] });
    preloadDoorScenes(moved);
    moved.game.sceneId = 'lobby';
    idle[1]();
    expect(later.state.loads).toBe(0);
    // 回來再看到門：可以再排
    moved.game.sceneId = 'plaza';
    preloadDoorScenes(moved);
    expect(idle).toHaveLength(3);
  });

  it('閒置預載時那一包沒載到：不要圖、不報錯，真的要進去時再試', async () => {
    /** @type {(() => void)[]} */
    const idle = [];
    vi.stubGlobal('requestIdleCallback', (/** @type {() => void} */ fn) => { idle.push(fn); });
    const { sprites, calls } = stagedSprites();
    const { chunks, state, settle } = fakeChunks();
    const ctx = /** @type {any} */ ({ content, sprites, chunks, running: true, game: { sceneId: 'plaza' }, visible: [{ id: 'door-devroom', door: { to: 'devroom' } }] });
    preloadDoorScenes(ctx);
    idle[0]();
    settle(false);
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toHaveLength(0);
    expect(state.done).toBe(false);
    expect(chunks.waiting('devroom')).toBe(true);
  });

  it('沒有晚載的場景（ctx.chunks 沒給）：看到門什麼都不做', () => {
    /** @type {(() => void)[]} */
    const idle = [];
    vi.stubGlobal('requestIdleCallback', (/** @type {() => void} */ fn) => { idle.push(fn); });
    const { sprites } = stagedSprites();
    preloadDoorScenes(/** @type {any} */ ({ content, sprites, running: true, game: { sceneId: 'plaza' }, visible: [{ id: 'door-devroom', door: { to: 'devroom' } }] }));
    expect(idle).toHaveLength(0);
  });
});
