// @ts-check
// game.js 的遊戲迴圈：面板開著時畫完一幀就停，不再排 requestAnimationFrame。
// - 面板換了、關了、寫了存檔、有人要求重畫（ctx.redraw；畫面大小變了時 hud.js 會叫）：再排一幀；沒事就再停。
// - 證據卡面板與面板上面的星星（animates 掛鉤）、寫不進去等著重試的存檔：不停。
// - 停著的時間算進遊戲時間（主線計時用的 ctx.playTime），分頁在背景的不算；也當成 paused 交給 tick。
// 周邊（HUD、對話框、輸入、畫面）都換成假的，只留下 createGame 自己的迴圈。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptySave } from '../../public/js/game/save.js';
import achievements, { pendingToasts, resetKeepCache, resetToasts, unlockedOf } from '../../public/js/game/features/achievements.js';
import plaza from '../../public/js/game/features/plaza.js';
import { content as realContent } from '../helpers/content.js';

const fake = vi.hoisted(() => ({
  /** update 收到的 dt @type {number[]} */ dts: [],
  /** update 收到的 paused @type {number[]} */ paused: [],
  /** 假裝玩家走了一步（game.js 交給 createUpdate 的 markPositionDirty） */ markDirty: () => {},
  /** 畫面上跳出來的提示條 @type {string[]} */ toasts: [],
}));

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
    showToast: (/** @type {string} */ text) => { fake.toasts.push(text); },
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
  createUpdate: (/** @type {{ ctx: any, sheet: { isOpen: boolean }, markPositionDirty: () => void }} */ deps) => {
    fake.markDirty = deps.markPositionDirty;
    // 跟真的 update 一樣發 tick（功能模組每秒一次的檢查、主線計時都掛在上面），只是玩家不會動
    return (/** @type {number} */ now, /** @type {number} */ dt, /** @type {number} */ paused = 0) => {
      fake.dts.push(dt);
      fake.paused.push(paused);
      deps.ctx.features.emit('tick', { now, dt, frozen: deps.sheet.isOpen, distance: 0, paused });
    };
  },
}));

const { createGame, PANEL_SETTLE_MS } = await import('../../public/js/game.js');

/** 排著還沒跑的 rAF（id → callback）；cancelAnimationFrame 會拿掉。 @type {Map<number, (now: number) => void>} */
let pending = new Map();
/** 總共排過幾次 rAF。 */
let requested = 0;
/** 同一時間最多排著幾個（兩條鏈就會變成 2）。 */
let mostPending = 0;
let nextId = 1;
let clock = 0;
/** 假的 document：只有 visibilityState 與 visibilitychange 事件。 */
let doc = /** @type {EventTarget & { visibilityState: string }} */ (/** @type {unknown} */ (null));

beforeEach(() => {
  pending = new Map();
  requested = 0;
  mostPending = 0;
  nextId = 1;
  clock = 1000;
  fake.dts = [];
  fake.paused = [];
  fake.toasts = [];
  doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('requestAnimationFrame', (/** @type {(now: number) => void} */ fn) => {
    const id = nextId++;
    pending.set(id, fn);
    requested += 1;
    mostPending = Math.max(mostPending, pending.size);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (/** @type {number} */ id) => { pending.delete(id); });
  vi.stubGlobal('innerWidth', 1280);
  vi.stubGlobal('innerHeight', 800);
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** 分頁切到背景（true）或前景，跟瀏覽器一樣先改狀態再發事件。 @param {boolean} hidden */
function setHidden(hidden) {
  doc.visibilityState = hidden ? 'hidden' : 'visible';
  doc.dispatchEvent(new Event('visibilitychange'));
}

/** 只有一個空場景的內容（只測迴圈時用）。 */
const BARE = /** @type {any} */ ({
  world: { w: 640, h: 360 },
  start: { scene: 'lobby', at: [10, 10] },
  scenes: { lobby: { name: 'scene.lobby.name', objects: [] } },
  flow: [],
});

/**
 * @param {{ writes?: () => boolean, features?: any[], content?: any }} [opts]
 *   writes：store.set 這一次寫不寫得進去；features：另外掛上的真的功能模組；content：遊戲內容（預設只有一個空場景）
 */
function setup({ writes = () => true, features: extra = [], content = BARE } = {}) {
  let save = emptySave('zh-TW');
  let sets = 0;
  const store = { get: () => save, set: (/** @type {any} */ next) => { save = next; sets += 1; return writes(); } };
  const i18n = /** @type {any} */ ({ lang: 'zh-TW', t: (/** @type {string} */ key) => key });
  /** 假的面板：跟 ui/sheet.js 一樣，打開、換一個、關掉之後各叫一次 onChange。 */
  const sheet = /** @type {any} */ ({
    kind: /** @type {string | null} */ (null),
    get isOpen() { return this.kind !== null; },
    onChange: /** @type {(() => void) | null} */ (null),
    /** @param {string} kind */
    open(kind) { this.kind = kind; this.onChange?.(); },
    close() {
      if (this.kind === null) return;
      this.kind = null;
      this.onChange?.();
    },
  });
  /** busy：animates 掛鉤回什麼（面板上面還有星星）。 */
  const probe = { busy: false };
  const feature = { id: 'probe', animates: () => probe.busy };
  const game = createGame({ content, i18n, sheet, store, features: [feature, ...extra] });
  Object.assign(game, { onMenu: vi.fn(), onFatal: vi.fn() });
  game.start(null, save);
  /** 跑排好的那一幀（只能有一個）；回傳之後排著幾個。 @param {number} now */
  const step = (now) => {
    expect(pending.size, '排著的 rAF 只能有一個').toBe(1);
    const [[id, fn]] = pending;
    pending.delete(id);
    clock = now;
    fn(now);
    return pending.size;
  };
  /** 從 from 開始每 16 ms 跑一幀，跑到不再排下一幀為止；回傳最後一幀的時間。 @param {number} from */
  const runUntilParked = (from) => {
    let now = from;
    for (let i = 0; pending.size && i < 1000; i += 1, now += 16) step(now);
    expect(pending.size).toBe(0);
    return now - 16;
  };
  return { game, sheet, probe, step, runUntilParked, sets: () => sets };
}

describe('面板開著時停掉迴圈', () => {
  it('打開面板：畫完一幀就不再排 requestAnimationFrame；關掉面板又開始排', () => {
    const { sheet, step } = setup();
    clock = 20_000; // 開始遊戲時寫的那一筆存檔已經過了 PANEL_SETTLE_MS
    expect(step(20_000)).toBe(1);
    sheet.open('menu');
    expect(step(20_016), '面板打開後的那一幀照樣畫').toBe(0);
    const before = requested;
    clock = 80_000; // 面板開著一分鐘
    expect(pending.size).toBe(0);
    expect(requested).toBe(before);
    sheet.close();
    expect(pending.size).toBe(1);
    expect(step(80_010)).toBe(1);
    expect(step(80_026)).toBe(1);
    expect(mostPending).toBe(1);
  });

  it('面板換成另一個、要求重畫（ctx.redraw，畫面大小變了）：各補畫一幀，畫完再停', () => {
    const { game, sheet, step } = setup();
    step(20_000);
    sheet.open('menu');
    expect(step(20_016)).toBe(0);
    clock = 25_000;
    sheet.open('settings');
    expect(pending.size).toBe(1);
    expect(step(25_010)).toBe(0);
    clock = 30_000;
    game.ctx.redraw?.();
    expect(pending.size).toBe(1);
    expect(step(30_010)).toBe(0);
    expect(mostPending).toBe(1);
  });

  it('沒有面板時要求重畫、面板變化都不會多排一幀', () => {
    const { game, sheet, step } = setup();
    step(20_000);
    game.ctx.redraw?.();
    sheet.close();
    expect(pending.size).toBe(1);
    expect(step(20_016)).toBe(1);
    expect(mostPending).toBe(1);
  });

  it('模組說還有東西在動（證據卡、面板上面的星星）就不停；動完了才停', () => {
    const { sheet, probe, step } = setup();
    step(20_000);
    probe.busy = true;
    sheet.open('card');
    for (let now = 20_016; now < 21_000; now += 16) expect(step(now)).toBe(1);
    probe.busy = false;
    expect(step(21_000)).toBe(0);
  });

  it('面板開著時寫了存檔：再跑 PANEL_SETTLE_MS（每秒一次的檢查輪得到）才停，中間再寫就重新算', () => {
    const { game, sheet, step, runUntilParked } = setup();
    step(20_000);
    sheet.open('defense');
    expect(step(20_016)).toBe(0);
    clock = 30_000;
    game.ctx.setFeatureData('defend', { built: ['a'] });
    expect(pending.size).toBe(1);
    const frames = fake.dts.length;
    const last = runUntilParked(30_010);
    expect(last - 30_000).toBeGreaterThan(PANEL_SETTLE_MS);
    expect(last - 30_000).toBeLessThanOrEqual(PANEL_SETTLE_MS + 32);
    expect(fake.dts.length - frames).toBeGreaterThan(60); // 這段時間每一幀照跑（成就、收集的每秒檢查在 tick 裡）
    // 跑到一半又寫一筆：從那一筆重新算
    clock = 40_000;
    game.ctx.setFeatureData('defend', { built: ['a', 'b'] });
    for (let now = 40_010; now < 40_800; now += 16) step(now);
    clock = 40_800;
    game.ctx.setFeatureData('defend', { built: ['a', 'b', 'c'] });
    expect(runUntilParked(40_816) - 40_800).toBeGreaterThan(PANEL_SETTLE_MS);
  });

  it('定時存的那一筆（routine，主線計時）：補畫的那一幀剛好輪到它也照存，但不用為它多跑一段', () => {
    const { game, sheet, step, sets } = setup();
    step(20_000);
    sheet.open('bag');
    expect(step(20_016)).toBe(0);
    clock = 50_000;
    game.ctx.redraw?.();
    const before = sets();
    clock = 50_010;
    game.ctx.setFeatureData('plaza', { run: { ms: 49_010 } }, true); // 那一幀的 tick 裡存的
    expect(sets() - before).toBe(1);
    expect(step(50_010)).toBe(0);
  });

  it('剛寫完存檔就開面板（調查之後跳出來的面板）：跑滿 PANEL_SETTLE_MS 才停', () => {
    const { game, sheet, runUntilParked } = setup();
    clock = 20_000;
    game.ctx.persist();
    sheet.open('pillar');
    expect(runUntilParked(20_010) - 20_000).toBeGreaterThan(PANEL_SETTLE_MS);
  });

  it('存檔寫不進去、等著重試：不停（隔一段時間重寫的那一次要跑得到）', () => {
    let ok = true;
    const { game, sheet, step } = setup({ writes: () => ok });
    step(20_000);
    sheet.open('menu');
    ok = false;
    game.ctx.persist();
    for (let now = 20_016; now < 26_000; now += 16) expect(step(now)).toBe(1);
    ok = true; // 之後某一次重試寫進去了：過了 PANEL_SETTLE_MS 就停
    let parkedAt = 0;
    for (let now = 26_000; now < 60_000 && !parkedAt; now += 16) if (step(now) === 0) parkedAt = now;
    expect(parkedAt).toBeGreaterThan(0);
  });

  it('走過還沒存的位置：迴圈要停下來的那一幀先存一次，而且不用為它多跑一段', () => {
    const { game, sheet, step, sets } = setup();
    clock = 18_700;
    game.ctx.persist(); // 剛存過：還沒到定時存位置的時間
    step(20_000);
    fake.markDirty();
    const before = sets();
    sheet.open('menu');
    expect(step(20_016)).toBe(0);
    expect(sets() - before).toBe(1);
    // 沒走動就不多存
    sheet.close();
    step(20_100);
    sheet.open('menu');
    expect(step(20_116)).toBe(0);
    expect(sets() - before).toBe(1);
  });

  it('定時存位置的那一筆剛好落在面板打開之後：照存，也不用為它多跑一段', () => {
    const { sheet, step, sets } = setup();
    step(20_000);
    fake.markDirty();
    const before = sets();
    sheet.open('menu');
    expect(step(20_016)).toBe(0);
    expect(sets() - before).toBe(1);
  });

  it('停著時回標題：不會自己動起來；再開始只有一條鏈', () => {
    const { game, sheet, step } = setup();
    step(20_000);
    sheet.open('menu');
    expect(step(20_016)).toBe(0);
    game.ctx.quitToMenu();
    expect(game.ctx.running).toBe(false);
    expect(pending.size).toBe(0);
    game.ctx.redraw?.();
    setHidden(true);
    setHidden(false);
    expect(pending.size).toBe(0);
    game.start(null, game.ctx.getSave());
    clock = 60_000;
    expect(step(60_000)).toBe(1);
    expect(mostPending).toBe(1);
  });

  it('停著時切到背景再回來：補畫一幀就再停；在背景時面板變了也不排', () => {
    const { sheet, step } = setup();
    step(20_000);
    sheet.open('menu');
    expect(step(20_016)).toBe(0);
    clock = 30_000;
    setHidden(true);
    clock = 40_000;
    sheet.open('settings');
    expect(pending.size).toBe(0);
    clock = 90_000;
    setHidden(false);
    expect(pending.size).toBe(1);
    expect(step(90_010)).toBe(0);
    sheet.close();
    expect(step(90_100)).toBe(1);
    expect(mostPending).toBe(1);
  });
});

describe('停著的時間', () => {
  it('遊戲時間（ctx.playTime）：迴圈在跑時每一幀才往前走，面板開著停下來時照實際時間走', () => {
    const { game, sheet, step } = setup();
    const start = game.ctx.playTime();
    step(20_000);
    const at = game.ctx.playTime();
    expect(at - start).toBe(19_000);
    clock = 20_010; // 兩幀之間：不動
    expect(game.ctx.playTime()).toBe(at);
    sheet.open('menu');
    expect(step(20_016)).toBe(0);
    expect(game.ctx.playTime() - at).toBe(16);
    clock = 50_016; // 面板開著 30 秒，沒有任何一幀
    expect(game.ctx.playTime() - at).toBe(30_016);
    sheet.close();
    expect(game.ctx.playTime() - at).toBe(30_016);
    step(50_032);
    expect(game.ctx.playTime() - at).toBe(30_032);
  });

  it('分頁在背景的時間不算：停著時切背景、沒停時切背景都一樣', () => {
    const { game, sheet, step } = setup();
    step(20_000);
    const at = game.ctx.playTime();
    sheet.open('menu');
    expect(step(20_016)).toBe(0);
    clock = 30_016; // 面板開著 10 秒
    setHidden(true);
    clock = 630_016; // 在背景 10 分鐘
    expect(game.ctx.playTime() - at).toBe(10_016);
    setHidden(false);
    expect(game.ctx.playTime() - at).toBe(10_016);
    expect(step(630_032)).toBe(0);
    expect(game.ctx.playTime() - at).toBe(10_032);
    clock = 635_032; // 回來之後面板又開了 5 秒
    sheet.close();
    step(635_048);
    expect(game.ctx.playTime() - at).toBe(15_048);
    // 沒有面板：切背景一分鐘
    clock = 635_050;
    setHidden(true);
    clock = 695_050;
    setHidden(false);
    step(695_060);
    expect(game.ctx.playTime() - at).toBe(15_060);
  });

  it('在背景時寫了存檔（停著）：只算到切背景那一刻，回來之後接著算', () => {
    const { game, sheet, step } = setup();
    step(20_000);
    const at = game.ctx.playTime();
    sheet.open('menu');
    expect(step(20_016)).toBe(0);
    clock = 25_016;
    setHidden(true);
    clock = 80_000;
    game.ctx.persist(); // 例如 pagehide 的那一筆
    expect(pending.size).toBe(0);
    expect(game.ctx.playTime() - at).toBe(5016);
    clock = 100_000;
    setHidden(false);
    step(100_010);
    expect(game.ctx.playTime() - at).toBe(5026);
  });

  it('關分頁時 pagehide 比 visibilitychange 早到（已經是 hidden，事件還沒發）：那一筆存檔照樣算到現在', () => {
    const { game, sheet, step } = setup();
    step(20_000);
    setHidden(true); // 以前切過一次背景
    clock = 21_000;
    setHidden(false);
    step(21_016);
    const at = game.ctx.playTime();
    sheet.open('menu');
    for (let now = 21_032; pending.size; now += 16) step(now);
    const parkedAt = clock;
    clock = parkedAt + 40_000;
    doc.visibilityState = 'hidden';
    game.ctx.persist(); // pagehide 的那一筆
    expect(game.ctx.playTime() - at).toBe(parkedAt - 21_016 + 40_000);
    doc.dispatchEvent(new Event('visibilitychange'));
    clock = parkedAt + 100_000;
    expect(game.ctx.playTime() - at).toBe(parkedAt - 21_016 + 40_000);
  });

  it('停著的時間當成 paused 交給下一幀的 tick（重播的倒數要扣掉），那一幀的 dt 只有醒來之後的那一小段', () => {
    const { sheet, step } = setup();
    step(20_000);
    sheet.open('lost');
    expect(step(20_016)).toBe(0);
    clock = 50_016;
    sheet.close();
    step(50_026);
    step(50_042);
    expect(fake.paused.slice(-3)).toEqual([0, 30_000, 0]);
    expect(fake.dts.at(-2)).toBeCloseTo(0.01, 10);
    // 停著時又切到背景：兩段都在 paused 裡
    sheet.open('lost');
    expect(step(50_058)).toBe(0);
    clock = 51_058;
    setHidden(true);
    clock = 61_058;
    setHidden(false);
    step(61_068);
    expect(fake.paused.at(-1)).toBe(11_000);
    expect(fake.dts.at(-1)).toBeCloseTo(0.01, 10);
  });

  it('醒來那一幀 rAF 的時間戳比醒來的時間早：dt 不會是負的，遊戲時間也不倒退', () => {
    const { game, sheet, step } = setup();
    step(20_000);
    sheet.open('menu');
    expect(step(20_016)).toBe(0);
    clock = 30_000;
    sheet.close();
    const at = game.ctx.playTime();
    step(29_995);
    expect(fake.dts.at(-1)).toBe(0);
    expect(game.ctx.playTime()).toBe(at);
    clock = 30_000;
    step(30_011);
    expect(game.ctx.playTime() - at).toBe(11);
  });
});

describe('面板開著時功能模組照常運作（真的模組接真的迴圈）', () => {
  beforeEach(() => { resetKeepCache(); resetToasts(); });
  afterEach(() => { resetKeepCache(); resetToasts(); });

  it('成就：面板裡做的事寫進存檔，面板還開著就解開；提示排隊等面板關掉才出來', () => {
    const defense = /** @type {NonNullable<typeof realContent.defense>} */ (realContent.defense);
    const { game, sheet, step, runUntilParked } = setup({ features: [achievements], content: realContent });
    const { ctx } = game;
    runUntilParkedOr(step, 20_000, 22_000); // 開始之後每秒一次的檢查跑過幾輪
    sheet.open('defense');
    runUntilParked(22_016);
    expect(unlockedOf(ctx).walls).toBeUndefined();
    // 面板開了一分鐘才在面板裡把牆蓋完
    clock = 82_000;
    const done = Object.fromEntries(defense.walls.map((/** @type {{ id: string, total: number }} */ w) => [w.id, w.total]));
    ctx.setFeatureData('defend', { built: [], tried: [], walls: done, achievement: false });
    const parkedAt = runUntilParked(82_010);
    expect(unlockedOf(ctx).walls, '面板還開著，成就已經解開並寫進存檔').toBeGreaterThan(0);
    expect(ctx.featureData('achievements')).toHaveProperty('walls');
    expect(fake.toasts, '提示還沒出來').toEqual([]);
    expect(pendingToasts()).toBe(1);
    // 關掉面板：下一幀就把排隊的提示放出來
    clock = parkedAt + 5000;
    sheet.close();
    step(parkedAt + 5010);
    expect(fake.toasts).toHaveLength(1);
    expect(pendingToasts()).toBe(0);
  });

  it('主線計時：面板開著（迴圈停著）的時間照算，這時存檔帶到現在的時間；分頁在背景的不算', () => {
    const { game, sheet, step } = setup({ features: [plaza], content: realContent });
    const { ctx } = game;
    const run = () => ctx.getSave().ext?.plaza?.run;
    expect(run()).toEqual({ ms: 0 });
    step(20_000);
    sheet.open('bag');
    for (let now = 20_016; pending.size; now += 16) step(now);
    const before = run().ms; // 停下來之前最後一次定時存的
    clock = 320_000; // 面板開著五分鐘，沒有任何一幀
    ctx.persist();
    expect(run().ms).toBe(319_000); // 從 1000 開始到現在
    expect(run().ms - before).toBeGreaterThan(290_000);
    // 存檔叫醒了迴圈；跑到再停下來，然後切到背景十分鐘（切走時也存一次）：背景的時間不算
    let now = 320_016;
    for (; pending.size; now += 16) step(now);
    clock = now;
    setHidden(true);
    ctx.persist();
    const hiddenAt = run().ms;
    expect(hiddenAt).toBe(now - 1000);
    const back = now + 600_000;
    clock = back;
    ctx.persist();
    expect(run().ms).toBe(hiddenAt);
    setHidden(false);
    step(back + 16);
    sheet.close();
    step(back + 32);
    ctx.persist();
    expect(run().ms).toBe(hiddenAt + 32);
  });
});

/** 每 16 ms 跑一幀，跑到 until（迴圈還在跑）。 @param {(now: number) => number} step @param {number} from @param {number} until */
function runUntilParkedOr(step, from, until) {
  for (let now = from; now < until && pending.size; now += 16) step(now);
}
