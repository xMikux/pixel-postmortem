// @ts-check
// 遊戲迴圈的一幀出錯不能讓畫面永久凍結：印到主控台、照樣排下一幀；連續出錯 MAX_FRAME_ERRORS 次才停下並顯示錯誤。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { guardFrame, MAX_FRAME_ERRORS } from '../../public/js/game.js';

afterEach(() => {
  vi.restoreAllMocks();
});

/** 照 `plan` 決定每一幀要不要丟錯（true＝丟錯）。 @param {boolean[]} plan */
function scripted(plan) {
  let i = 0;
  return vi.fn(() => {
    const fail = plan[i] ?? false;
    i += 1;
    if (fail) throw new Error(`frame ${i} boom`);
  });
}

describe('guardFrame', () => {
  it('連續停下來的門檻是 3 次', () => {
    expect(MAX_FRAME_ERRORS).toBe(3);
  });

  it('沒出錯：每一幀都排下一幀，不會停', () => {
    const onFatal = vi.fn();
    const run = guardFrame(scripted([]), onFatal);
    for (let i = 0; i < 10; i += 1) expect(run(i)).toBe(true);
    expect(onFatal).not.toHaveBeenCalled();
  });

  it('偶發出錯：印到主控台，照樣排下一幀；中間有一幀成功就重新數', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onFatal = vi.fn();
    const run = guardFrame(scripted([true, true, false, true, true, false, true]), onFatal);
    const next = Array.from({ length: 8 }, (_, i) => run(i));
    expect(next).toEqual(Array(8).fill(true));
    expect(error).toHaveBeenCalledTimes(5);
    expect(onFatal).not.toHaveBeenCalled();
  });

  it('連續出錯 3 次：第 3 次才停下（不再排下一幀），並交出最後的錯誤', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onFatal = vi.fn();
    const step = scripted([true, true, true, true]);
    const run = guardFrame(step, onFatal);
    expect(run(1)).toBe(true);
    expect(run(2)).toBe(true);
    expect(onFatal).not.toHaveBeenCalled();
    expect(run(3)).toBe(false);
    expect(onFatal).toHaveBeenCalledTimes(1);
    expect(/** @type {Error} */ (onFatal.mock.calls[0][0]).message).toBe('frame 3 boom');
    expect(error).toHaveBeenCalledTimes(3);
    expect(step).toHaveBeenCalledWith(3);
  });

  it('停下後重新開始（例如回標題再繼續）：從 0 重新數', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onFatal = vi.fn();
    const run = guardFrame(scripted([true, true, true, true, true, false]), onFatal);
    expect([run(1), run(2), run(3)]).toEqual([true, true, false]);
    expect([run(4), run(5), run(6)]).toEqual([true, true, true]);
    expect(onFatal).toHaveBeenCalledTimes(1);
  });

  it('顯示錯誤本身又丟錯：照樣停下，不往外丟', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const run = guardFrame(scripted([true, true, true]), () => { throw new Error('fatal boom'); });
    expect([run(1), run(2)]).toEqual([true, true]);
    expect(run(3)).toBe(false);
  });
});
