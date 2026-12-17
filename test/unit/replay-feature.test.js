import { afterEach, describe, expect, it, vi } from 'vitest';
import replay from '../../public/js/game/features/replay.js';
import { HIT_COOLDOWN_MS } from '../../public/js/game/features/replay/rules.js';
import { baseCtx } from '../helpers/fake-ctx.js';
import { $, add, en, fakeDoc, useFakePage, zh } from '../helpers/ui-page.js';

useFakePage();
afterEach(() => { vi.useRealTimers(); });

function setup(room = 'services') {
  const hud = add(fakeDoc.body, 'div', 'replay-hud');
  add(hud, 'span', 'hud-title');
  add(hud, 'span', 'hud-goal');
  add(hud, 'span', 'hud-time');
  add(hud, 'span', 'hud-scan').hidden = true;
  const quit = add(hud, 'button', 'hud-quit');
  const ctx = baseCtx({ sceneId: room });
  Object.assign(ctx.game, { replay: null, player: { pos: [300, 260] }, visual: { particles: [] } });
  Object.assign(ctx, {
    markInspected: vi.fn(), clearFloats: vi.fn(), addFloat: vi.fn(),
    placePlayer: vi.fn(), refreshObjects: vi.fn(), notifyScene: vi.fn(), showBanner: vi.fn(),
    showToast: vi.fn(), reduced: () => false,
    say: vi.fn(), grantCards: vi.fn(), afterRoomCards: vi.fn(),
  });
  replay.init(ctx);
  const start = () => {
    const fragment = ctx.game.scene.objects.find((obj) => obj.fragment);
    replay.onInteract(ctx, fragment, { now: 0 });
    ctx.say.mock.lastCall[2]();
    ctx.say.mockClear();
    return ctx.game.replay;
  };
  return { ctx, quit, start };
}

function win(ctx) {
  const { state } = ctx.game.replay;
  const target = state.objects.find((obj) => obj.target);
  for (let i = 0; i < target.maxHp; i++) replay.onInteract(ctx, target, { now: i * HIT_COOLDOWN_MS });
  expect(state.status).toBe('won');
}

describe('重播過關結算', () => {
  it('900 ms 內按離開不能取消發卡；結算後可以在同一房間再玩再離開', () => {
    vi.useFakeTimers();
    const { ctx, quit, start } = setup();
    const first = start();
    win(ctx);
    vi.advanceTimersByTime(899);
    quit.click();
    expect(quit.disabled).toBe(true);
    expect(ctx.game.replay).toBe(first);
    expect(ctx.busy).toBe(true);
    expect(ctx.say).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(ctx.busy).toBe(false);
    expect(ctx.say).toHaveBeenCalledTimes(1);
    ctx.say.mock.lastCall[2]();
    expect(ctx.grantCards).toHaveBeenCalledExactlyOnceWith(['ev-nextchat'], expect.any(Function));
    const second = start();
    expect(second.state.status).toBe('playing');
    quit.click();
    expect(ctx.game.replay).toBeNull();
  });

  it('正常等待 900 ms，結尾對話結束後發一次卡', () => {
    vi.useFakeTimers();
    const { ctx, start } = setup();
    start();
    win(ctx);
    vi.advanceTimersByTime(900);
    expect(ctx.game.replay).toBeNull();
    expect(ctx.say).toHaveBeenCalledTimes(1);
    expect(ctx.grantCards).not.toHaveBeenCalled();
    ctx.say.mock.lastCall[2]();
    vi.advanceTimersByTime(900);
    expect(ctx.grantCards).toHaveBeenCalledExactlyOnceWith(['ev-nextchat'], expect.any(Function));
  });

  it.each(['onLeaveScene', 'onStop'])('%s 清除該場計時器，同房重開不受影響', (hook) => {
    vi.useFakeTimers();
    const { ctx, start } = setup();
    start();
    win(ctx);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    replay[hook](ctx);
    expect(vi.getTimerCount()).toBe(0);
    const second = start();
    vi.advanceTimersByTime(900);
    expect(ctx.game.replay).toBe(second);
    expect(ctx.say).not.toHaveBeenCalled();
    expect(ctx.grantCards).not.toHaveBeenCalled();
  });

  it('舊回呼即使未被清除，也不能中止同房間的另一個重播實例', () => {
    vi.useFakeTimers();
    const { ctx, start } = setup();
    start();
    win(ctx);
    ctx.game.replay = null; // 刻意略過離場掛鉤，單獨驗證回呼的身分檢查
    const second = start();
    vi.advanceTimersByTime(900);
    expect(ctx.game.replay).toBe(second);
    expect(ctx.say).not.toHaveBeenCalled();
  });
});

describe('重播 HUD', () => {
  it('依鏡頭範圍顯示掃描圖，整片入鏡或結束就隱藏', () => {
    const { ctx, start, quit } = setup('proddb');
    const { state } = start();
    const map = $('hud-scan');
    const draw = (camX, viewW, camY = 0, viewH = 360) => {
      replay.drawOverlay(ctx, null, { now: 0, camX, viewW, camY, viewH });
      return map.hidden;
    };
    expect(draw(0, 640)).toBe(true);
    expect(draw(90, 461)).toBe(true);
    expect(draw(91, 461)).toBe(false);
    expect(draw(89, 461)).toBe(false);
    expect(draw(0, 640, 190, 90)).toBe(false);
    expect(draw(0, 640, 188, 80)).toBe(false);
    expect(draw(222.5, 195)).toBe(false);
    expect(draw(0, 640)).toBe(true);
    expect(draw(230, 180)).toBe(false);
    state.status = 'lost';
    expect(draw(230, 180)).toBe(true);
    state.status = 'playing';
    draw(230, 180);
    quit.click();
    expect(map.hidden).toBe(true);
  });

  it('按場地順序標出預告、分界線上的角色與末波，同格移動不重寫 DOM', () => {
    const { ctx, start } = setup('proddb');
    const { state } = start();
    const map = $('hud-scan');
    const draw = (x, now = 1) => {
      ctx.game.player.pos = [x, 230];
      replay.drawOverlay(ctx, null, { now, camX: x - 90, viewW: 180, camY: 0, viewH: 338 });
      return map.children.map((cell) => cell.className);
    };
    state.scans = ['db-q4', 'db-q2'].map((zone) => ({ zone, fireAt: 1000 }));
    expect(draw(320)).toEqual(['', 'is-red is-here', '', 'is-red']);
    const writes = vi.fn();
    for (const [node, key] of [[map, 'hidden'], ...map.children.map((cell) => [cell, 'className'])]) {
      let value = node[key];
      Object.defineProperty(node, key, { get: () => value, set: (v) => { writes(); value = v; } });
    }
    for (let x = 319; x > 280; x--) draw(x, 400);
    expect(writes).not.toHaveBeenCalled();
    expect(draw(321)).toEqual(['', 'is-red', 'is-here', 'is-red']);
    expect(writes).toHaveBeenCalledTimes(2);
    expect(draw(321, 1000)).toEqual(['', '', 'is-here', '']);
    state.scans = state.def.zones.map(({ id }) => ({ zone: id, fireAt: 3000, final: true }));
    expect(draw(501, 2000)).toEqual(['is-red', 'is-red', 'is-red', 'is-red is-here']);
  });

  it('同一秒目標和倒數沒有變化時不再寫入文字', () => {
    vi.useFakeTimers();
    const { ctx, start } = setup();
    start();
    replay.drawOverlay(ctx, null, { now: 50 });
    const writes = vi.spyOn(Object.getPrototypeOf($('game')), 'textContent', 'set');
    try {
      for (let now = 66; now < 550; now += 16) replay.drawOverlay(ctx, null, { now });
      expect(writes).not.toHaveBeenCalled();
      replay.drawOverlay(ctx, null, { now: 1000 });
      expect(writes).toHaveBeenCalledTimes(1);
      expect($('hud-time').textContent).toBe(ctx.t('ui.timeLeft', { s: 89 }));
    } finally {
      writes.mockRestore();
    }
  });

  it('下載進度維持 en-US 分隔符，小於畫面精度的變動不格式化或寫字', () => {
    vi.useFakeTimers();
    const { ctx, start } = setup('platformdb');
    const { state } = start();
    const draw = () => replay.drawOverlay(ctx, null, { now: 0 });
    const format = vi.spyOn(Number.prototype, 'toLocaleString');
    const translate = vi.spyOn(ctx, 't');
    const writes = vi.spyOn(Object.getPrototypeOf($('game')), 'textContent', 'set');
    try {
      state.progress = 0.5;
      draw();
      const text = $('hud-goal').textContent;
      expect(text).toContain('1,609,482');
      expect(format).toHaveBeenCalledTimes(2);
      format.mockClear();
      translate.mockClear();
      writes.mockClear();
      state.progress += 1e-9;
      draw();
      expect($('hud-goal').textContent).toBe(text);
      expect(format).not.toHaveBeenCalled();
      expect(translate).not.toHaveBeenCalled();
      expect(writes).not.toHaveBeenCalled();
      state.progress += 4e-7;
      draw();
      expect($('hud-goal').textContent).toContain('1,609,483');
      expect(format).toHaveBeenCalledTimes(1);
      expect(writes).toHaveBeenCalledTimes(1);
    } finally {
      format.mockRestore();
      translate.mockRestore();
      writes.mockRestore();
    }
  });

  it('語言、目標數量、階段和有無倒數改變時仍即時更新', () => {
    vi.useFakeTimers();
    const { ctx, start } = setup('octcluster');
    const { state } = start();
    ctx.t = zh().t;
    const draw = () => replay.drawOverlay(ctx, null, { now: 0 });
    const text = (id) => $(id).textContent;
    draw();
    expect(text('hud-goal')).toBe(ctx.t(state.def.goal, { n: 0, total: 865 }));
    expect(text('hud-time')).toBe(ctx.t('ui.timeLeft', { s: 120 }));

    ctx.t = en().t;
    draw();
    expect(text('hud-goal')).toBe(ctx.t(state.def.goal, { n: 0, total: 865 }));
    expect(text('hud-time')).toBe(ctx.t('ui.timeLeft', { s: 120 }));

    state.counter = 160;
    draw();
    expect(text('hud-goal')).toBe(ctx.t(state.def.goal, { n: 160, total: 865 }));
    state.phase = 'connect';
    draw();
    expect($('hud-scan').hidden).toBe(true);
    expect(text('hud-goal')).toBe(ctx.t(state.def.goalWait));
    state.deadline = 10_000;
    draw();
    expect($('hud-time').classList.contains('is-low')).toBe(true);
    state.deadline = null;
    draw();
    expect(text('hud-time')).toBe('');
    expect($('hud-time').classList.contains('is-low')).toBe(false);
  });
});

describe('分頁在背景的時間不算進重播', () => {
  it('platformdb：開始後在背景 61 秒、回來時人在下載區，不會一次下載完或逾時', () => {
    const { ctx, start } = setup('platformdb');
    const { state } = start();
    const [x, y, w, h] = state.def.zone;
    ctx.game.player.pos = [x + w / 2, y + h / 2];
    ctx.world = { ...ctx.world, speed: 112 };
    const base = state.lastTick;
    replay.tick(ctx, { now: base + 16, dt: 0.016, frozen: false });
    replay.tick(ctx, { now: base + 61_016, dt: 0.01, frozen: false, paused: 60_990 });
    expect(state.status).toBe('playing');
    expect(state.progress).toBeLessThan(0.01);
    expect(state.deadline).toBe(base + 60_990 + state.def.timeLimit * 1000);
  });
});

