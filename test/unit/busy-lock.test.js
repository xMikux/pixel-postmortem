// @ts-check
// ctx.busy 是計數鎖：過場、重播結算、點燈各拿各的，先結束的一方不能把別人的鎖也放開。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBusyLock, installBusyLock } from '../../public/js/game/busy.js';
import replay from '../../public/js/game/features/replay.js';
import { HIT_COOLDOWN_MS } from '../../public/js/game/features/replay/rules.js';
import { createRegistry } from '../../public/js/game/registry.js';
import { createTravel } from '../../public/js/game/travel.js';
import { baseCtx } from '../helpers/fake-ctx.js';
import { add, fakeDoc, useFakePage } from '../helpers/ui-page.js';

useFakePage();
afterEach(() => { vi.useRealTimers(); });

describe('計數鎖', () => {
  it('重播開始、過場開始、重播結束之後，busy 仍然是 true；過場也結束才放開', () => {
    const lock = createBusyLock();
    expect(lock.busy).toBe(false);
    const endReplay = lock.acquire('replay');
    const endTravel = lock.acquire('travel');
    endReplay();
    expect(lock.busy).toBe(true);
    endTravel();
    expect(lock.busy).toBe(false);
  });

  it('同一把鎖重複放開只算一次，不會把別人的鎖扣掉', () => {
    const lock = createBusyLock();
    const first = lock.acquire('lightup');
    const second = lock.acquire('travel');
    first();
    first();
    first();
    expect(lock.busy).toBe(true);
    second();
    expect(lock.busy).toBe(false);
    second();
    const third = lock.acquire('replay');
    expect(lock.busy).toBe(true);
    third();
    expect(lock.busy).toBe(false);
  });

  it('裝到 ctx 上：busy 只能讀，直接寫會丟錯', () => {
    const ctx = installBusyLock(/** @type {any} */ ({}));
    const release = ctx.acquireBusy('travel');
    expect(ctx.busy).toBe(true);
    expect(() => { ctx.busy = false; }).toThrow(TypeError);
    expect(ctx.busy).toBe(true);
    release();
    expect(ctx.busy).toBe(false);
  });
});

describe('過場與重播結算重疊', () => {
  it('過場還沒走完時重播結算結束：busy 仍然是 true，過場走完才放開', async () => {
    vi.useFakeTimers();
    const hud = add(fakeDoc.body, 'div', 'replay-hud');
    for (const id of ['hud-title', 'hud-goal', 'hud-time', 'hud-scan']) add(hud, 'span', id);
    add(hud, 'button', 'hud-quit');
    /** @type {() => void} */
    let arrive = () => {};
    const walking = /** @type {Promise<void>} */ (new Promise((resolve) => { arrive = resolve; }));
    const ctx = installBusyLock(baseCtx({ sceneId: 'services' }));
    Object.assign(ctx.game, { replay: null, player: { pos: [300, 260] }, visual: { particles: [] } });
    Object.assign(ctx, {
      markInspected: vi.fn(), clearFloats: vi.fn(), addFloat: vi.fn(),
      placePlayer: vi.fn(), refreshObjects: vi.fn(), notifyScene: vi.fn(), showBanner: vi.fn(),
      showToast: vi.fn(), say: vi.fn(), grantCards: vi.fn(), afterRoomCards: vi.fn(),
      setScene: vi.fn(), persist: vi.fn(), dialog: { open: false },
      features: createRegistry([{ id: 'hold', transition: () => walking }]),
    });
    ctx.features.setContext(ctx);
    Object.assign(ctx, createTravel(ctx));
    replay.init(ctx);
    const fragment = ctx.game.scene.objects.find((/** @type {any} */ obj) => obj.fragment);
    replay.onInteract(ctx, fragment, { now: 0 });
    ctx.say.mock.lastCall[2]();

    const travelling = ctx.travel('lobby', [320, 268]);
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx.busy).toBe(true);

    const target = ctx.game.replay.state.objects.find((/** @type {any} */ obj) => obj.target);
    for (let i = 0; i < target.maxHp; i++) replay.onInteract(ctx, target, { now: i * HIT_COOLDOWN_MS });
    expect(ctx.game.replay.state.status).toBe('won');
    await vi.advanceTimersByTimeAsync(900);
    expect(ctx.game.replay).toBeNull();
    expect(ctx.busy).toBe(true);

    arrive();
    await travelling;
    expect(ctx.busy).toBe(false);
  });
});
