// 大廳練習掃描區：進區觸發、倒數結束在區內被送回、走出去算躲過、只觸發一次。
import { describe, expect, it } from 'vitest';
import { content, dicts } from '../helpers/content.js';
import feature, { FLAG, countdownSeconds, inRect, initialScan, sceneScan, stepScan } from '../../public/js/game/features/lobbyscan.js';
import { canStand, blockers } from '../../public/js/engine/world.js';
import { drawScene } from '../../public/js/engine/render.js';
import { canvasLog } from '../helpers/fake-canvas.js';

const CFG = content.lobbyscan;
const RECT = CFG.rect;
const INSIDE = [RECT[0] + 40, RECT[1] + 30];
const OUTSIDE = [320, 268];

/** 假的 ctx：只有 lobbyscan 用到的東西。 */
function fakeCtx({ sceneId = 'lobby', pos = OUTSIDE, reduced = false } = {}) {
  const log = { toasts: [], banners: [], placed: [], persists: 0 };
  const game = { sceneId, scene: content.scenes[sceneId], inspected: new Set(), player: { pos: [...pos] } };
  const ctx = /** @type {any} */ ({
    content, game, log, reducedMotion: reduced,
    t: (/** @type {string} */ key, /** @type {any} */ vars) => (vars ? `${key}:${JSON.stringify(vars)}` : key),
    replaying: () => false,
    reduced: () => ctx.reducedMotion,
    showToast: (/** @type {string} */ text) => log.toasts.push(text),
    showBanner: (/** @type {string} */ text, /** @type {boolean} */ red) => log.banners.push({ text, red }),
    placePlayer: (/** @type {number[]} */ p) => { log.placed.push(p); game.player.pos = [...p]; },
    persist: () => { log.persists += 1; },
  });
  feature.onStart();
  feature.onEnterScene(ctx);
  return ctx;
}

/** 走 seconds 秒（每幀 1/60 秒）。 */
function run(ctx, seconds, frozen = false) {
  const frames = Math.round(seconds * 60);
  for (let i = 0; i < frames; i++) feature.tick(ctx, { now: i * 16, dt: 1 / 60, frozen });
}

describe('純函式', () => {
  it('inRect：左上含、右下不含', () => {
    expect(inRect([RECT[0], RECT[1]], RECT)).toBe(true);
    expect(inRect([RECT[0] + RECT[2], RECT[1]], RECT)).toBe(false);
    expect(inRect([RECT[0] - 1, RECT[1] + 5], RECT)).toBe(false);
  });

  it('走進區域：開始倒數；一直在外面不會開始', () => {
    const out = stepScan(sceneScan(false), { inside: false, dt: 0.016, frozen: false, done: false, countMs: 2000 });
    expect(out.event).toBeNull();
    expect(out.state.phase).toBe('idle');
    const hit = stepScan(out.state, { inside: true, dt: 0.016, frozen: false, done: false, countMs: 2000 });
    expect(hit.event).toBe('start');
    expect(hit.state).toMatchObject({ phase: 'counting', left: 2000 });
  });

  it('一進場景人就在區域裡（讀檔）不算走進來，要先走出去', () => {
    let s = sceneScan(true);
    s = stepScan(s, { inside: true, dt: 0.016, frozen: false, done: false, countMs: 2000 }).state;
    expect(s.phase).toBe('idle');
    s = stepScan(s, { inside: false, dt: 0.016, frozen: false, done: false, countMs: 2000 }).state;
    expect(stepScan(s, { inside: true, dt: 0.016, frozen: false, done: false, countMs: 2000 }).event).toBe('start');
  });

  it('已經有旗標：走進去不再開始', () => {
    const r = stepScan(sceneScan(false), { inside: true, dt: 0.016, frozen: false, done: true, countMs: 2000 });
    expect(r.event).toBeNull();
  });

  it('倒數期間凍結（對話、面板）時時間不走', () => {
    let s = stepScan(sceneScan(false), { inside: true, dt: 0, frozen: false, done: false, countMs: 2000 }).state;
    s = stepScan(s, { inside: true, dt: 5, frozen: true, done: false, countMs: 2000 }).state;
    expect(s.left).toBe(2000);
  });

  it('countdownSeconds：2 → 1，不顯示 0', () => {
    expect([2000, 1500, 1000, 999, 10].map(countdownSeconds)).toEqual([2, 2, 1, 1, 1]);
  });

  it('initialScan 是閒置', () => {
    expect(initialScan().phase).toBe('idle');
  });
});

describe('掛鉤：整個流程', () => {
  it('走進區域觸發：toast、倒數中，還沒有旗標', () => {
    const ctx = fakeCtx();
    run(ctx, 0.5);
    expect(ctx.log.toasts).toEqual([]);
    ctx.game.player.pos = [...INSIDE];
    run(ctx, 0.1);
    expect(ctx.log.toasts).toEqual(['lobbyscan.start']);
    const snap = feature.snapshot(ctx, {});
    expect(snap.lobbyscan.phase).toBe('counting');
    expect(snap.lobbyscan.done).toBe(false);
  });

  it('倒數結束還在區域裡：被掃到、送回入口、提示、記旗標', () => {
    const ctx = fakeCtx();
    ctx.game.player.pos = [...INSIDE];
    run(ctx, 2.3);
    expect(ctx.log.placed).toEqual([content.scenes.lobby.entry]);
    expect(ctx.game.player.pos).toEqual(content.scenes.lobby.entry);
    expect(ctx.log.banners).toEqual([{ text: 'lobbyscan.caughtTitle', red: true }]);
    expect(ctx.log.toasts.at(-1)).toBe('lobbyscan.caughtBody');
    expect(ctx.game.inspected.has(FLAG)).toBe(true);
    expect(ctx.log.persists).toBe(1);
  });

  it('倒數期間走出去：躲過了，人不動', () => {
    const ctx = fakeCtx();
    ctx.game.player.pos = [...INSIDE];
    run(ctx, 1);
    ctx.game.player.pos = [...OUTSIDE];
    run(ctx, 1.3);
    expect(ctx.log.placed).toEqual([]);
    expect(ctx.log.banners).toEqual([{ text: 'lobbyscan.dodgedTitle', red: false }]);
    expect(ctx.log.toasts.at(-1)).toBe('lobbyscan.dodgedBody');
    expect(ctx.game.inspected.has(FLAG)).toBe(true);
  });

  it('只觸發一次：之後再走進區域什麼都不會發生（被掃到、躲過都一樣）', () => {
    for (const mode of ['caught', 'dodged']) {
      const ctx = fakeCtx();
      ctx.game.player.pos = [...INSIDE];
      run(ctx, mode === 'caught' ? 2.3 : 1);
      if (mode === 'dodged') { ctx.game.player.pos = [...OUTSIDE]; run(ctx, 1.3); }
      const before = [ctx.log.toasts.length, ctx.log.banners.length];
      ctx.game.player.pos = [...OUTSIDE]; run(ctx, 0.2);
      ctx.game.player.pos = [...INSIDE]; run(ctx, 3);
      expect([ctx.log.toasts.length, ctx.log.banners.length], mode).toEqual(before);
      // 換場景再回來也一樣（旗標在 inspected）
      feature.onLeaveScene(ctx);
      ctx.game.player.pos = [...OUTSIDE];
      feature.onEnterScene(ctx);
      ctx.game.player.pos = [...INSIDE]; run(ctx, 3);
      expect([ctx.log.toasts.length, ctx.log.banners.length], `${mode} 回來`).toEqual(before);
    }
  });

  it('對話中倒數暫停：講完才繼續', () => {
    const ctx = fakeCtx();
    ctx.game.player.pos = [...INSIDE];
    run(ctx, 0.5);
    run(ctx, 10, true);
    expect(ctx.log.banners).toEqual([]);
    run(ctx, 2);
    expect(ctx.log.banners.length).toBe(1);
  });

  it('倒數到一半離開大廳：取消，沒有旗標，回來再走進去還能觸發', () => {
    const ctx = fakeCtx();
    ctx.game.player.pos = [...INSIDE];
    run(ctx, 1);
    feature.onLeaveScene(ctx);
    expect(ctx.game.inspected.has(FLAG)).toBe(false);
    ctx.game.player.pos = [...OUTSIDE];
    feature.onEnterScene(ctx);
    run(ctx, 0.2);
    ctx.game.player.pos = [...INSIDE];
    run(ctx, 0.1);
    expect(feature.snapshot(ctx, {}).lobbyscan.phase).toBe('counting');
  });

  it('不在大廳不管；讀檔時人在區域裡不觸發', () => {
    const other = fakeCtx({ sceneId: 'services', pos: INSIDE });
    run(other, 3);
    expect(other.log.toasts).toEqual([]);
    const loaded = fakeCtx({ pos: INSIDE });
    run(loaded, 3);
    expect(loaded.log.toasts).toEqual([]);
  });

  it('減少動態：邏輯一樣，不閃（floor 畫成靜態紅框）', () => {
    const ctx = fakeCtx({ reduced: true });
    ctx.game.player.pos = [...INSIDE];
    run(ctx, 2.3);
    expect(ctx.log.banners.length).toBe(1);
  });

  /** 記下畫了什麼的假畫布。 */
  function fakeG() {
    /** @type {string[]} */
    const calls = [];
    const note = (/** @type {string} */ name) => () => { calls.push(name); };
    /** @type {any} */
    const g = {
      canvas: { width: 640 }, save() {}, restore() {}, setTransform() {}, beginPath() {}, rect() {}, clip() {},
      moveTo() {}, lineTo() {}, stroke: note('stroke'), fillRect: note('fillRect'), strokeRect: note('strokeRect'),
      fillText: note('fillText'), measureText: () => ({ width: 10 }),
    };
    return { g, calls };
  }
  const VIEW = { viewW: 640, camX: 0, camY: 0 };

  it('完成後保留閃光，閃光結束或讀到完成旗標後地板不再畫', () => {
    const ctx = fakeCtx();
    ctx.game.player.pos = [...INSIDE];
    feature.tick(ctx, { now: 0, dt: 0, frozen: false });
    feature.tick(ctx, { now: CFG.countMs, dt: CFG.countMs / 1000, frozen: false });
    const { g, calls } = fakeG();
    feature.drawFloor(ctx, g, { ...VIEW, now: CFG.countMs });
    expect(calls).toEqual(['fillRect']);
    calls.length = 0;
    feature.drawFloor(ctx, g, { ...VIEW, now: CFG.countMs + CFG.flashMs });
    feature.onLeaveScene(ctx);
    feature.onEnterScene(ctx);
    feature.drawFloor(ctx, g, { ...VIEW, now: 0 });
    expect(calls).toEqual([]);
  });

  it('drawFloor 畫地板（還沒掃過是淡線與框），draw 只在倒數中畫字；不在大廳、重播中都不畫', () => {
    const ctx = fakeCtx();
    const { g, calls } = fakeG();
    feature.drawFloor(ctx, g, { ...VIEW, now: 0 });
    expect(calls).toEqual(['stroke', 'strokeRect']);
    calls.length = 0;
    feature.draw(ctx, g, { ...VIEW, now: 0 });
    expect(calls).toEqual([]);
    ctx.game.player.pos = [...INSIDE];
    feature.tick(ctx, { now: 0, dt: 0, frozen: false });
    feature.draw(ctx, g, { ...VIEW, now: 0 });
    expect(calls).toEqual(['fillRect', 'fillText']);
    calls.length = 0;
    ctx.replaying = () => true;
    feature.drawFloor(ctx, g, { ...VIEW, now: 0 });
    feature.draw(ctx, g, { ...VIEW, now: 0 });
    expect(calls).toEqual([]);
    expect(feature.drawOptions).toBeUndefined();
  });

  it('drawScene 在背景之後、物件與角色之前呼叫 view.floorLayer（核心用它發 drawFloor 掛鉤）', () => {
    const { g, log } = canvasLog(640);
    const frame = (/** @type {string} */ img) => ({ img, sx: 0, sy: 0, sw: 8, sh: 8 });
    const sprites = { frame, charFrame: () => frame('hero') };
    const game = { content: { world: content.world, player: content.player }, scene: { bg: 'bg' }, player: { pos: [90, 90] } };
    const view = {
      objects: [{ id: 'a', sprite: 'a', x: 200, y: 80 }], now: 0, scale: 1, camX: 0, camY: 0, viewW: 640, viewH: 360, whole: true,
      t: (/** @type {string} */ key) => key,
      floorLayer(/** @type {any} */ layerG, /** @type {any} */ layerView) {
        expect(layerView).toBe(view);
        layerG.drawImage('floor');
      },
    };
    drawScene(g, /** @type {any} */ (game), /** @type {any} */ (sprites), /** @type {any} */ (view));
    expect(log.filter(([call]) => call === 'drawImage').map(([, img]) => img)).toEqual(['bg', 'floor', 'a', 'hero']);
  });
});

describe('內容與位置', () => {
  const lobby = content.scenes.lobby;

  it('區域用原版的 rect，整塊在大廳可走範圍裡', () => {
    expect(RECT).toEqual([378, 250, 179, 74]);
    const [wx, wy, ww, wh] = lobby.walk;
    expect(RECT[0]).toBeGreaterThanOrEqual(wx);
    expect(RECT[1]).toBeGreaterThanOrEqual(wy);
    expect(RECT[0] + RECT[2]).toBeLessThanOrEqual(wx + ww);
    expect(RECT[1] + RECT[3]).toBeLessThanOrEqual(wy + wh + 1);
  });

  it('入口、出生點、從別間走回大廳的落點都在區域外（出現就被掃不公平），入口站得住', () => {
    expect(inRect(lobby.entry, RECT)).toBe(false);
    expect(inRect(content.start.at, RECT)).toBe(false);
    for (const scene of Object.values(content.scenes)) {
      for (const obj of scene.objects) if (obj.door?.to === 'lobby') expect(inRect(obj.door.at, RECT), obj.id).toBe(false);
    }
    expect(canStand(lobby.entry, lobby, blockers(lobby))).toBe(true);
  });

  it('不新增物件：大廳沒有掃描相關的可點物件', () => {
    expect(lobby.objects.some((o) => /scan/i.test(o.id))).toBe(false);
  });

  it('導覽員的話有提到掃描區，且中英文都有字', () => {
    const guide = lobby.objects.find((o) => o.id === 'guide');
    expect(guide.lines).toContain('obj.guide.z4b');
    for (const lang of ['zh-TW', 'en']) {
      const d = dicts[lang];
      for (const key of ['lobbyscan.start', 'lobbyscan.count', 'lobbyscan.caughtTitle', 'lobbyscan.caughtBody', 'lobbyscan.dodgedTitle', 'lobbyscan.dodgedBody', 'obj.guide.z4b']) {
        expect(key.split('.').reduce((o, k) => o?.[k], d), `${lang} ${key}`).toBeTypeOf('string');
      }
    }
  });
});
