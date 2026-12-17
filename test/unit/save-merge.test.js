// @ts-check
// game.js 的存檔段：
// - 開始遊戲、回標題：各模組在 onStart／onStop 寫的資料跟流程最後的 persist 合成一筆 setItem，
//   記憶體裡的存檔每一步都跟原本一樣，所以最後寫進去的字串逐字相同。
// - 合併只在這兩個流程裡；平常的 setFeatureData 照樣馬上寫、回傳寫入結果。
// - 沒有 storage 時不排重試（不然定時白跑一次 persist 與 onSave）；storage 只是暫時寫不進去時照樣重試。
// 周邊（HUD、對話框、面板、輸入、畫面）都換成假的，只留下 createGame 自己的存檔與迴圈。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSaveStore, emptySave, EXT_MAX_CHARS, SAVE_KEY } from '../../public/js/game/save.js';

const fake = vi.hoisted(() => ({ markPositionDirty: /** @type {(() => void) | null} */ (null) }));

vi.mock('../../public/js/engine/dom.js', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  $: (/** @type {string} */ id) => (id === 'game' ? { getContext: () => ({}), focus: () => {} } : {}),
  reduced: () => false,
}));
vi.mock('../../public/js/engine/render.js', () => ({
  cameraFor: () => ({ camX: 0, camY: 0 }),
  layoutFor: () => ({ scale: 1, viewW: 640, viewH: 360, whole: true }),
  drawScene: () => {},
}));
vi.mock('../../public/js/ui/dialog.js', () => ({
  createDialogBox: () => ({ open: false, render: () => {}, close: () => {} }),
}));
vi.mock('../../public/js/ui/hud.js', () => ({
  createHud: () => ({
    floats: [], renderText: () => {}, updateDock: () => {}, resize: () => {}, clearFloats: () => {},
    view: () => ({ scale: 1, viewW: 640, viewH: 360, whole: true, camX: 0, camY: 0 }),
  }),
}));
vi.mock('../../public/js/game/actions.js', () => ({ createActions: () => ({}) }));
vi.mock('../../public/js/ui/panels.js', () => ({ createPanels: () => ({ renderSaveNotice: () => {} }) }));
vi.mock('../../public/js/game/travel.js', () => ({
  createTravel: () => ({ travel: async () => {}, maybeEnterLines: () => {}, arrivalGuarded: () => false }),
  loadSceneAssets: () => null,
  preloadNextRoom: () => {},
  preloadDoorScenes: () => {},
  forgetSpritePlans: () => {},
}));
vi.mock('../../public/js/engine/input.js', () => ({ bindInput: () => () => null }));
vi.mock('../../public/js/game/frame.js', () => ({
  createUpdate: (/** @type {{ markPositionDirty: () => void }} */ deps) => {
    fake.markPositionDirty = deps.markPositionDirty;
    return () => {};
  },
}));

const { createGame } = await import('../../public/js/game.js');

/** @type {((now: number) => void)[]} */
let frames = [];
let clock = 0;

beforeEach(() => {
  frames = [];
  clock = 1000;
  vi.stubGlobal('requestAnimationFrame', (/** @type {(now: number) => void} */ fn) => frames.push(fn));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('innerWidth', 1280);
  vi.stubGlobal('innerHeight', 800);
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** 假 localStorage：記下每一筆主存檔的寫入。setItem 可以換成會丟錯的。 */
function recordingStorage() {
  /** @type {Map<string, string>} */
  const data = new Map();
  /** @type {string[]} */
  const writes = [];
  const state = { blocked: false, gets: 0 };
  const storage = /** @type {Storage} */ (/** @type {unknown} */ ({
    getItem: (/** @type {string} */ key) => { state.gets += 1; return data.get(key) ?? null; },
    setItem: (/** @type {string} */ key, /** @type {string} */ value) => {
      if (state.blocked) throw new Error('full');
      if (key === SAVE_KEY) writes.push(value);
      data.set(key, value);
    },
  }));
  return { storage, data, writes, state };
}

/**
 * 三個會在開始與回標題時寫自己資料的模組（照成就、音量、計時的寫法），其中一個在 onSave 再補一次。
 * @param {{ onSave: number, results: boolean[] }} log
 * @returns {any[]}
 */
function writers(log) {
  let run = { ms: 0 };
  return [
    { id: 'aaa', onStart(/** @type {any} */ ctx) { log.results.push(ctx.setFeatureData('aaa', { merged: [1, 2] })); } },
    { id: 'bbb', onStart(/** @type {any} */ ctx) { log.results.push(ctx.setFeatureData('bbb', { ...ctx.featureData('bbb'), volume: 0.25 })); } },
    {
      id: 'ccc',
      onStart(/** @type {any} */ ctx) { run = { ms: 0 }; log.results.push(ctx.setFeatureData('ccc', { run: { ...run } })); },
      onStop(/** @type {any} */ ctx) { run.ms += 500; log.results.push(ctx.setFeatureData('ccc', { run: { ...run } })); },
      onSave(/** @type {any} */ _ctx, /** @type {any} */ data) { log.onSave += 1; return { ...data, ext: { ...data.ext, ccc: { run: { ...run } } } }; },
    },
  ];
}

/** @param {{ storage: Storage | null, merge?: boolean }} o merge: false＝store 沒有 stage（原本一筆一筆寫的做法，當對照） */
function setup({ storage, merge = true }) {
  const content = /** @type {any} */ ({
    world: { w: 640, h: 360 },
    start: { scene: 'lobby', at: [10, 10] },
    scenes: { lobby: { name: 'scene.lobby.name', objects: [] } },
    flow: [],
  });
  const real = createSaveStore(storage, { ...emptySave('zh-TW'), ext: { fx: { level: 'std' } } });
  const store = merge ? real : { get: real.get, set: real.set, writable: real.writable, get hasStorage() { return real.hasStorage; } };
  const i18n = /** @type {any} */ ({ lang: 'zh-TW', t: (/** @type {string} */ key) => key });
  const sheet = /** @type {any} */ ({ isOpen: false, close: () => {} });
  const log = { onSave: 0, results: /** @type {boolean[]} */ ([]) };
  const game = createGame({ content, i18n, sheet, store, features: writers(log) });
  /** 跑排好的下一幀。 @param {number} ms 離上一幀多久 */
  const step = (ms) => {
    clock += ms;
    const next = frames.shift();
    if (!next) throw new Error('沒有排下一幀');
    next(clock);
  };
  return { game, store: real, log, step };
}

describe('開始遊戲、回標題：合成一筆寫入', () => {
  it('開始遊戲只 setItem 一次，內容跟一筆一筆寫的最後一筆逐字相同', () => {
    const merged = recordingStorage();
    const a = setup({ storage: merged.storage });
    a.game.start(null, a.store.get());
    const plain = recordingStorage();
    const b = setup({ storage: plain.storage, merge: false });
    b.game.start(null, b.store.get());

    expect(plain.writes.length).toBeGreaterThan(1); // 對照組：每個模組各寫一次，最後 persist 沒變就不再寫
    expect(merged.writes).toHaveLength(1);
    expect(merged.writes[0]).toBe(plain.writes.at(-1));
    expect(a.store.get()).toEqual(b.store.get()); // 記憶體裡的存檔也一樣
    expect(Object.keys(/** @type {object} */ (a.store.get().ext))).toEqual(['fx', 'aaa', 'bbb', 'ccc']); // 鍵的順序照各模組寫的先後
    expect(a.log.results).toEqual([true, true, true]);
    expect(merged.state.gets).toBe(1); // 守門也只讀一次
  });

  it('回標題只 setItem 一次，內容跟一筆一筆寫的最後一筆逐字相同', () => {
    const merged = recordingStorage();
    const a = setup({ storage: merged.storage });
    a.game.start(null, a.store.get());
    const plain = recordingStorage();
    const b = setup({ storage: plain.storage, merge: false });
    b.game.start(null, b.store.get());
    merged.writes.length = 0;
    plain.writes.length = 0;
    a.game.ctx.game.player.pos = [33, 44];
    b.game.ctx.game.player.pos = [33, 44];
    a.game.ctx.quitToMenu();
    b.game.ctx.quitToMenu();
    expect(plain.writes).toHaveLength(2);
    expect(merged.writes).toHaveLength(1);
    expect(merged.writes[0]).toBe(plain.writes[1]);
    expect(JSON.parse(merged.writes[0])).toMatchObject({ pos: [33, 44], ext: { ccc: { run: { ms: 500 } } } });
  });

  it('合併中模組的資料存不下：setFeatureData 當下就回傳 false', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { storage, writes } = recordingStorage();
    const real = createSaveStore(storage, emptySave('zh-TW'));
    /** @type {boolean[]} */
    const results = [];
    const big = { id: 'big', onStart(/** @type {any} */ ctx) { results.push(ctx.setFeatureData('big', 'x'.repeat(EXT_MAX_CHARS + 1))); } };
    const content = /** @type {any} */ ({ world: { w: 640, h: 360 }, start: { scene: 'lobby', at: [10, 10] }, scenes: { lobby: { name: 'n', objects: [] } }, flow: [] });
    const game = createGame({
      content, i18n: /** @type {any} */ ({ lang: 'zh-TW', t: (/** @type {string} */ k) => k }), sheet: /** @type {any} */ ({ isOpen: false, close: () => {} }),
      store: real, features: /** @type {any[]} */ ([big]),
    });
    game.start(null, real.get());
    expect(results).toEqual([false]);
    expect(writes).toHaveLength(1);
    expect(JSON.parse(writes[0]).ext).toBeUndefined();
    expect(real.writeFailed).toBe(true); // 最後那一次寫入照原本的規則回報
    warn.mockRestore();
  });

  it('平常（不在這兩個流程裡）setFeatureData 照樣馬上寫，回傳寫入結果', () => {
    const { storage, writes, state } = recordingStorage();
    const { game, store } = setup({ storage });
    game.start(null, store.get());
    writes.length = 0;
    expect(game.ctx.setFeatureData('later', { n: 1 })).toBe(true);
    expect(writes).toHaveLength(1);
    state.blocked = true;
    expect(game.ctx.setFeatureData('later', { n: 2 })).toBe(false);
    expect(store.get().ext?.later).toEqual({ n: 2 }); // 記憶體照樣更新
    expect(game.ctx.persist()).toBe(false);
    state.blocked = false;
    expect(game.ctx.persist()).toBe(true);
    expect(JSON.parse(/** @type {string} */ (writes.at(-1))).ext.later).toEqual({ n: 2 });
  });
});

describe('存檔失敗的重試', () => {
  it('沒有 storage：不排重試，走路時也不會定時白跑一次 persist 與 onSave', () => {
    const { game, store, log, step } = setup({ storage: null });
    game.start(null, store.get());
    expect(store.writeFailed).toBe(true); // 提示照樣出現
    const after = log.onSave;
    for (let i = 0; i < 20; i += 1) {
      fake.markPositionDirty?.(); // 一直在走
      step(500);
    }
    expect(log.onSave).toBe(after);
    game.ctx.game.player.pos = [50, 60];
    game.ctx.quitToMenu(); // 明確的存檔照樣更新記憶體裡的存檔
    expect(store.get().pos).toEqual([50, 60]);
  });

  it('storage 只是寫不進去：照原本每 1.5 秒重試，恢復之後寫進最新的位置', () => {
    const { storage, writes, state } = recordingStorage();
    const { game, store, log, step } = setup({ storage });
    state.blocked = true;
    game.start(null, store.get());
    expect(store.writeFailed).toBe(true);
    const after = log.onSave;
    for (let i = 0; i < 10; i += 1) step(500); // 5 秒、每幀 0.5 秒：隔超過 1.5 秒才重試，所以是第 2、4 秒各一次
    expect(log.onSave - after).toBe(2);
    expect(writes).toHaveLength(0);
    state.blocked = false;
    game.ctx.game.player.pos = [70, 80];
    for (let i = 0; i < 4; i += 1) step(500);
    expect(writes).toHaveLength(1);
    expect(JSON.parse(writes[0]).pos).toEqual([70, 80]);
    expect(store.writeFailed).toBe(false);
    const settled = log.onSave;
    for (let i = 0; i < 10; i += 1) step(500); // 寫成功之後站著不動：不再存
    expect(log.onSave).toBe(settled);
  });

  it('有 storage 時走路每 5 秒存一次位置（重試的 1.5 秒只用在寫不進去的時候）', () => {
    const { storage, writes } = recordingStorage();
    const { game, store, step } = setup({ storage });
    game.start(null, store.get());
    writes.length = 0;
    /** 每一幀 0.5 秒，都在走、位置都不同。 @param {number} from @param {number} frames */
    const walk = (from, frames) => {
      for (let i = from; i < from + frames; i += 1) {
        game.ctx.game.player.pos = [10 + i, 10];
        fake.markPositionDirty?.();
        step(500);
      }
    };
    walk(0, 10); // 前 5 秒：還沒超過間隔，不寫
    expect(writes).toHaveLength(0);
    walk(10, 1);
    expect(writes).toHaveLength(1);
    expect(JSON.parse(writes[0]).pos).toEqual([20, 10]);
    walk(11, 13); // 到第 12 秒：再一筆
    expect(writes).toHaveLength(2);
  });
});
