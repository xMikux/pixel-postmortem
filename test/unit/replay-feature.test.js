import { afterEach, describe, expect, it, vi } from 'vitest';
import replay from '../../public/js/game/features/replay.js';
import { HIT_COOLDOWN_MS } from '../../public/js/game/replay.js';
import { baseCtx } from '../helpers/fake-ctx.js';
import { $, add, en, FakeElement, fakeDoc, useFakePage, zh } from '../helpers/ui-page.js';

useFakePage();
afterEach(() => { vi.useRealTimers(); });

function setup(room = 'services') {
  const hud = add(fakeDoc.body, 'div', 'replay-hud');
  add(hud, 'span', 'hud-title');
  add(hud, 'span', 'hud-goal');
  add(hud, 'span', 'hud-time');
  const quit = add(hud, 'button', 'hud-quit');
  const ctx = baseCtx({ sceneId: room });
  Object.assign(ctx.game, { replay: null, player: { pos: [300, 260] }, visual: { particles: [] } });
  Object.assign(ctx, {
    busy: false,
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
  it('同一秒目標和倒數沒有變化時不再寫入文字', () => {
    vi.useFakeTimers();
    const { ctx, start } = setup();
    start();
    replay.drawOverlay(ctx, null, { now: 50 });
    const writes = vi.spyOn(FakeElement.prototype, 'textContent', 'set');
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
