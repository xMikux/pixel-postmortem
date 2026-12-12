// 祭典廣場：點燈的跳過（開頭只吃掉、快轉、再按立刻結束）與點燈中的物件清單。

import { describe, expect, it, vi } from 'vitest';
import festival from '../../public/js/game/features/festival.js';
import { FINALE_FLAG } from '../../public/js/game/festival-state.js';
import { LIGHTUP_MS, SKIP_ARM_MS, SKIP_FAST_MS } from '../../public/js/game/features/festival-light.js';
import { scene, LATE, KEEP, fakeCtx, arriveFromShrine, useFakeDocument } from '../helpers/festival-ctx.js';

useFakeDocument();

describe('點燈的跳過：開頭只吃掉、之後快轉、快轉中再按立刻結束', () => {
  /** 開始點燈（performance.now 與 tick 的 now 用同一個假時鐘）。 */
  function lighting({ reduced = false } = {}) {
    const keys = new EventTarget();
    vi.stubGlobal('addEventListener', keys.addEventListener.bind(keys));
    const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
    const ctx = fakeCtx({ inspected: [FINALE_FLAG], reduced });
    ctx.busy = false;
    festival.onStart(ctx);
    arriveFromShrine(ctx);
    festival.tick(ctx, { now: 0, frozen: false });
    /** @param {number} now */
    const at = (now) => { clock.mockReturnValue(now); };
    /** @param {Event} event */
    const spied = (event) => {
      const prevent = vi.spyOn(event, 'preventDefault');
      const stop = vi.spyOn(event, 'stopImmediatePropagation');
      return { event, prevent, stop };
    };
    const pointer = () => {
      const s = spied(new Event('pointerdown', { cancelable: true }));
      ctx.canvas.dispatchEvent(s.event);
      return s;
    };
    const key = (repeat = false) => {
      const s = spied(Object.assign(new Event('keydown', { cancelable: true }), { key: ' ', repeat }));
      keys.dispatchEvent(s.event);
      return s;
    };
    const state = () => festival.snapshot(ctx, {}).festival;
    return { ctx, at, pointer, key, state };
  }

  it('開頭 0.5 秒內的點擊與按鍵只被吃掉：攔下、不往下傳，仍在點燈、沒有快轉', () => {
    const { ctx, at, pointer, key, state } = lighting();
    at(100);
    for (const press of [pointer(), key()]) {
      expect(press.prevent).toHaveBeenCalled();
      expect(press.stop).toHaveBeenCalled();
    }
    at(SKIP_ARM_MS - 1);
    pointer();
    expect(state()).toMatchObject({ phase: 'lighting', fast: false });
    expect(ctx.busy).toBe(true);
    expect(ctx.said).toEqual([]);
  });

  it('保護時間過後按一下：還在點燈但快轉；過 0.4 秒的 tick 就完成，歡迎的話說一次', () => {
    const { ctx, at, pointer, state } = lighting();
    at(1000);
    const press = pointer();
    expect(press.prevent).toHaveBeenCalled();
    expect(press.stop).toHaveBeenCalled();
    expect(state()).toMatchObject({ phase: 'lighting', fast: true });
    festival.tick(ctx, { now: 1000 + SKIP_FAST_MS - 1, frozen: false });
    expect(state().phase).toBe('lighting');
    festival.tick(ctx, { now: 1000 + SKIP_FAST_MS, frozen: false });
    expect(state().phase).toBe('lit');
    expect(ctx.busy).toBe(false);
    expect(ctx.said).toEqual([{ lines: ['festival.welcome'], speaker: 'scene.plaza.name' }]);
    expect(ctx.toasts).toEqual(['festival.start']);
  });

  it('快轉中再按一下：立刻完成（鍵盤也一樣）', () => {
    const { ctx, at, key, state } = lighting();
    at(700);
    key();
    expect(state().fast).toBe(true);
    at(750);
    key();
    expect(state().phase).toBe('lit');
    expect(ctx.said).toHaveLength(1);
  });

  it('快轉時播到哪是連續的：開始快轉前後不往回跳，之後一路往前到 1', () => {
    const { at, pointer, state } = lighting();
    at(1200);
    const before = state().progress;
    expect(before).toBeCloseTo(1200 / LIGHTUP_MS);
    pointer();
    const after = state().progress;
    expect(after).toBeCloseTo(before);
    let prev = after;
    for (let t = 1200; t <= 1200 + SKIP_FAST_MS; t += 50) {
      at(t);
      const p = state().progress;
      expect(p).toBeGreaterThanOrEqual(prev);
      prev = p;
    }
    expect(prev).toBe(1);
  });

  it('減少動態：保護時間過後按一下直接完成', () => {
    const { at, pointer, state } = lighting({ reduced: true });
    at(300);
    pointer();
    expect(state()).toMatchObject({ phase: 'lighting', reduced: true });
    at(SKIP_ARM_MS + 1);
    pointer();
    expect(state().phase).toBe('lit');
  });

  it('按住不放的重複按鍵不算第二下（但一樣被吃掉）', () => {
    const { at, key, state } = lighting();
    at(800);
    key();
    expect(state().fast).toBe(true);
    at(850);
    const held = key(true);
    expect(held.prevent).toHaveBeenCalled();
    expect(held.stop).toHaveBeenCalled();
    expect(state()).toMatchObject({ phase: 'lighting', fast: true });
  });

  it('點燈中回標題再繼續：從頭播，busy 放開，沒有殘留的監聽與快轉', () => {
    const { ctx, at, pointer, state } = lighting();
    at(900);
    pointer();
    expect(state().fast).toBe(true);
    festival.onStop(ctx);
    expect(ctx.busy).toBe(false);
    expect(state().phase).toBe('preparing');
    expect(state()).toMatchObject({ fast: false, progress: null });
    at(950);
    pointer();
    expect(state().phase).toBe('preparing');
    festival.onStart(ctx);
    festival.tick(ctx, { now: 2000, frozen: false });
    at(2000);
    expect(state()).toMatchObject({ phase: 'lighting', fast: false, progress: 0 });
    at(2100);
    pointer();
    expect(state().fast).toBe(false);
  });

  it('點燈中物件不在互動清單與碰撞裡，完成後才加回去；畫出來的攤位都不帶名牌，光圈碰到才浮現', () => {
    const { ctx, at, state } = lighting();
    const view = (now) => festival.drawOptions(ctx, /** @type {any} */ ({ now, objects: undefined, focus: null }));
    expect(ctx.visible.map(({ id }) => id)).toEqual(KEEP);
    expect(view(500).objects.map(({ id }) => id)).toEqual(KEEP);
    const mid = view(1300).objects.filter(({ id }) => !KEEP.includes(id));
    expect(mid.length).toBeGreaterThan(0);
    expect(mid.every((obj) => obj.hideLabel)).toBe(true);
    expect(mid.map(({ id }) => id)).toContain('stall-omikuji');
    expect(mid.map(({ id }) => id)).not.toContain('festival-bot');
    const late = view(3300).objects.filter(({ id }) => !KEEP.includes(id));
    expect(late.map(({ id }) => id).sort()).toEqual(LATE.slice().sort());
    expect(late.every((obj) => obj.alpha === 1 && obj.hideLabel)).toBe(true);
    at(LIGHTUP_MS);
    festival.tick(ctx, { now: LIGHTUP_MS, frozen: false });
    expect(state().phase).toBe('lit');
    expect(ctx.visible).toEqual(scene.objects);
  });
});
