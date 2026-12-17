// @ts-check
// 重播的時間（可控時鐘）：
// - 跨過期限的那一段只算期限之前、而且上一次與這一次都在下載區裡的時間。
//   報告裡的案例：platformdb 開始之後第一次更新就在 61 秒、人在下載區，60 秒的期限要判輸。
// - 分頁在背景的時間不算：tick 收到的 paused（上一幀之後在背景的毫秒）先從重播的時鐘扣掉。
// - 暫停中（對話、面板開著）每一幀都把時鐘往後推，倒數與掃描都不偷跑。
import { describe, expect, it } from 'vitest';
import { createReplay, markHit, pauseReplay, replayTick, seededRng, timeLeft } from '../../public/js/game/features/replay/rules.js';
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

describe('暫停中的時鐘（pauseReplay）', () => {
  it('連續凍結好幾幀：期限、開始、上一幀一起往後推，恢復後第一幀只算恢復之後的時間', () => {
    const state = createReplay(def, { now: 0, rng: seededRng(1) });
    replayTick(state, 1000, inside);
    const progress = state.progress;
    for (const now of [1016, 1032, 5000, 11_000]) pauseReplay(state, now);
    expect(state.lastTick).toBe(11_000);
    expect(state.startedAt).toBe(10_000);
    expect(state.deadline).toBe(70_000);
    expect(timeLeft(state, 11_000)).toBe(59);
    replayTick(state, 11_016, inside);
    expect(state.progress).toBeCloseTo(progress + 16 / (def.seconds * 1000), 10);
  });

  it('沒有時間限制：期限維持 null，其他時鐘照推', () => {
    const scan = content.scenes.proddb.replay;
    const state = createReplay(scan, { now: 0, rng: seededRng(1) });
    pauseReplay(state, 3000);
    expect(state.deadline).toBeNull();
    expect(state.startedAt).toBe(3000);
    expect(state.phaseAt).toBe(3000);
    expect(state.lastTick).toBe(3000);
  });

  it('掃描預告之後凍結：發動時間跟著推，恢復後照原本剩下的間隔才發動', () => {
    const scan = content.scenes.proddb.replay;
    const state = createReplay(scan, { now: 0, rng: seededRng(1) });
    const pos = /** @type {[number, number]} */ ([...scan.spawn]);
    let now = 0;
    while (!state.scans.length) {
      now += 16;
      replayTick(state, now, pos);
    }
    const fireIn = state.scans[0].fireAt - now;
    pauseReplay(state, now + 4000);
    pauseReplay(state, now + 9000);
    expect(state.scans[0].fireAt - (now + 9000)).toBe(fireIn);
    expect(types(replayTick(state, now + 9000 + fireIn - 1, pos))).not.toContain('scanFire');
    expect(types(replayTick(state, now + 9000 + fireIn, pos))).toContain('scanFire');
  });
});

describe('第一次擊中的時間（markHit）', () => {
  it('記下第一次，再擊中不覆蓋；找不到的物件回傳 null', () => {
    const state = createReplay(content.scenes.services.replay, { now: 0, rng: seededRng(1) });
    const id = state.objects[0].id;
    expect(markHit(state, id, 1200)?.hitAt).toBe(1200);
    expect(markHit(state, id, 3400)?.hitAt).toBe(1200);
    expect(markHit(state, 'nope', 1)).toBeNull();
  });
});
