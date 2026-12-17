// @ts-check
// 重播的時間（可控時鐘）：
// - 跨過期限的那一段只算期限之前、而且上一次與這一次都在下載區裡的時間。
//   報告裡的案例：platformdb 開始之後第一次更新就在 61 秒、人在下載區，60 秒的期限要判輸。
// - 分頁在背景的時間不算：tick 收到的 paused（上一幀之後在背景的毫秒）先從重播的時鐘扣掉。
import { describe, expect, it } from 'vitest';
import { createReplay, replayTick, seededRng } from '../../public/js/game/features/replay/rules.js';
import { content } from '../helpers/content.js';

const def = content.scenes.platformdb.replay;
/** @param {any[]} events */
const types = (events) => events.map((ev) => ev.type);
const [zx, zy, zw, zh] = def.zone;
const inside = /** @type {[number, number]} */ ([zx + zw / 2, zy + zh / 2]);
const outside = /** @type {[number, number]} */ ([...def.spawn]);

describe('跨過期限的那一段', () => {
  it('第一次更新在 61 秒、人在下載區：判輸', () => {
    const state = createReplay(def, { now: 0, rng: seededRng(1) });
    const events = types(replayTick(state, 61_000, inside));
    expect(events).toContain('lost');
    expect(events).not.toContain('won');
    expect(state.status).toBe('lost');
  });

  it('期限前已經在區內、期限前那一段剛好補滿：判贏', () => {
    const state = createReplay(def, { now: 0, rng: seededRng(1) });
    replayTick(state, 52_000, outside);
    replayTick(state, 56_000, inside);
    expect(state.progress).toBe(0.5);
    expect(types(replayTick(state, 61_000, inside))).toContain('won');
  });

  it('期限前那一段不夠：判輸，進度只算到期限', () => {
    const state = createReplay(def, { now: 0, rng: seededRng(1) });
    replayTick(state, 53_000, outside);
    replayTick(state, 57_000, inside);
    expect(state.progress).toBe(0.5);
    expect(types(replayTick(state, 61_000, inside))).toContain('lost');
    expect(state.progress).toBeCloseTo(1 - 1 / 8, 10);
  });

  it('跨過期限時剛走進區內：那一段不算', () => {
    const state = createReplay(def, { now: 0, rng: seededRng(1) });
    replayTick(state, 52_000, outside);
    replayTick(state, 56_000, inside);
    replayTick(state, 56_500, outside);
    expect(types(replayTick(state, 61_000, inside))).toContain('lost');
    expect(state.progress).toBe(0.5);
  });
});
