// @ts-check
// 離開場景、回標題時，還沒跑的計時器不留下來：
// - 防守房間蓋滿之後 0.3 秒才跳的「準備好了」橫幅；
// - 彩蛋右上角提示的收起計時器；
// - HUD 的提示條與橫幅（回標題時收起來）；
// - 背景光效分批準備：很快又換了場景，上一個場景還沒做完的批次就不做了。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prepareBackgroundEffectsSoon } from '../../public/js/engine/background-effects.js';
import { doorOpen } from '../../public/js/game/progress.js';
import { sceneEggObjects } from '../../public/js/game/eggs.js';
import defenseFeature, { toggle } from '../../public/js/game/features/defense.js';
import eggs from '../../public/js/game/features/eggs.js';
import { clearHudMessages, createHud } from '../../public/js/ui/hud.js';
import { content } from '../helpers/content.js';
import { baseCtx, spacedKeyText } from '../helpers/fake-ctx.js';
import { $, add, FakeElement, useFakePage } from '../helpers/ui-page.js';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('防守房間：蓋滿之後的「準備好了」橫幅', () => {
  /** 假的 ctx：只放 defense 模組用得到的東西。 */
  function defenseCtx() {
    /** @type {any[]} */
    const log = [];
    const ctx = baseCtx({ save: { v: 1, ext: {} }, sceneId: 'defend' });
    const { game } = ctx;
    Object.assign(game, { visual: { particles: [] }, doorOpen: (/** @type {any} */ obj) => doorOpen(content, game.cards, obj.door) });
    Object.assign(ctx, {
      keepStorage: null,
      t: spacedKeyText,
      reduced: () => true,
      refreshObjects: () => { ctx.visible = defenseFeature.objects(ctx, [...game.scene.objects]); },
      showToast: () => {},
      showBanner: (/** @type {any} */ text) => log.push(text),
      markInspected: () => {},
    });
    ctx.refreshObjects();
    return { ctx, log };
  }
  const fill = (/** @type {any} */ ctx) => {
    for (const m of content.defense.measures.slice(0, content.defense.limit)) toggle(ctx, m.id ?? m);
  };

  it('平常：0.3 秒後跳出來', () => {
    const { ctx, log } = defenseCtx();
    fill(ctx);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(300);
    expect(log).toEqual(['defense.ready']);
    expect(vi.getTimerCount()).toBe(0);
  });

  for (const hook of /** @type {const} */ (['onLeaveScene', 'onStop'])) {
    it(`還沒跳就 ${hook}：計時器清掉，之後也不跳`, () => {
      const { ctx, log } = defenseCtx();
      fill(ctx);
      expect(vi.getTimerCount()).toBe(1);
      defenseFeature[hook](ctx);
      expect(vi.getTimerCount()).toBe(0);
      vi.advanceTimersByTime(1000);
      expect(log).toEqual([]);
    });
  }
});

describe('彩蛋：右上角提示', () => {
  it('找到彩蛋的提示開著時回標題：收起來、計時器清掉', () => {
    const toast = { hidden: true, textContent: '' };
    vi.stubGlobal('document', { getElementById: (/** @type {any} */ id) => (id === 'egg-toast' ? toast : null), querySelector: () => null });
    vi.stubGlobal('performance', { now: () => 1000 });
    const ctx = baseCtx({ save: { ext: {} }, sceneId: 'interlude' });
    ctx.game = { sceneId: 'interlude', scene: content.scenes.interlude, inspected: new Set(), player: { pos: [0, 0] }, visual: { actions: new Map() } };
    Object.assign(ctx, {
      sheet: { isOpen: false, showPanel: () => {} },
      sprites: null,
      persist: () => true,
      say: (/** @type {any} */ _lines, /** @type {any} */ _speaker, /** @type {any} */ then) => then?.(),
      features: { get: () => null },
      keepStorage: null,
    });
    eggs.onStart(ctx);
    const cat = sceneEggObjects(content, 'interlude').find((o) => o.eggId === 'cat');
    expect(eggs.onInteract(ctx, /** @type {any} */ (cat))).toBe(true);
    expect(toast.hidden).toBe(false);
    const before = vi.getTimerCount();
    expect(before).toBeGreaterThan(0);
    /** @type {any} */ (eggs).onStop(ctx);
    expect(toast.hidden).toBe(true);
    expect(vi.getTimerCount()).toBe(before - 1);
  });
});

describe('HUD：回標題時收起提示條與橫幅', () => {
  useFakePage();

  it('提示條、橫幅都開著：clearHudMessages 收起來，計時器清掉；之後照常可以再顯示', () => {
    /** @type {any} */ (add($('app'), 'div', 'toast')).hidden = true;
    /** @type {any} */ (add($('app'), 'div', 'banner')).hidden = true;
    vi.stubGlobal('addEventListener', /** @type {any} */ (new FakeElement()).addEventListener);
    const hud = createHud(/** @type {any} */ ({ t: (/** @type {any} */ k) => k, canvas: $('game') }));
    hud.showToast('hi');
    hud.showBanner('ready', false, 2400);
    expect([$('toast').hidden, $('banner').hidden]).toEqual([false, false]);
    expect(vi.getTimerCount()).toBe(2);
    clearHudMessages();
    expect([$('toast').hidden, $('banner').hidden]).toEqual([true, true]);
    expect(vi.getTimerCount()).toBe(0);
    hud.showToast('again');
    expect($('toast').hidden).toBe(false);
    vi.runAllTimers();
    expect($('toast').hidden).toBe(true);
  });
});

describe('背景光效分批準備：換場景時上一個沒做完的不做了', () => {
  /** 會記下讀了多少像素的假畫布。 */
  function canvases() {
    /** @type {any[]} */
    const reads = [];
    const source = {
      drawImage() {},
      getImageData: (/** @type {any} */ _x, /** @type {any} */ _y, /** @type {any} */ w, /** @type {any} */ h) => {
        reads.push([w, h]);
        return { data: new Uint8ClampedArray(w * h * 4).fill(200) };
      },
      createImageData: (/** @type {any} */ w, /** @type {any} */ h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData() {},
    };
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => source, width: 0, height: 0 }), hidden: false });
    return reads;
  }
  const frame = { img: /** @type {any} */ ({}), sx: 0, sy: 0, sw: 640, sh: 360 };

  it('連換兩次場景：只做最後那一個的', async () => {
    const reads = canvases();
    const first = structuredClone(content.scenes.platformdb.bgFx);
    const second = structuredClone(content.scenes.platformdb.bgFx);
    prepareBackgroundEffectsSoon(first, frame, 'whole');
    prepareBackgroundEffectsSoon(second, frame, 'whole');
    await vi.runAllTimersAsync();
    const both = reads.length;
    expect(both).toBeGreaterThan(0);
    // 只換一次（基準）：讀的次數一樣多，表示第一個那一批完全沒做
    reads.length = 0;
    prepareBackgroundEffectsSoon(structuredClone(content.scenes.platformdb.bgFx), frame, 'whole');
    await vi.runAllTimersAsync();
    expect(reads.length).toBe(both);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('做到一半又換場景：舊的那一批停在原地，新的做完', async () => {
    const reads = canvases();
    let clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (clock += 3)); // 每一批只做一點
    const first = structuredClone(content.scenes.platformdb.bgFx);
    prepareBackgroundEffectsSoon(first, frame, 'whole');
    await vi.advanceTimersByTimeAsync(0);
    const started = reads.length;
    expect(started).toBeGreaterThan(0);
    const second = structuredClone(content.scenes.platformdb.bgFx);
    prepareBackgroundEffectsSoon(second, frame, 'whole');
    await vi.runAllTimersAsync();
    expect(vi.getTimerCount()).toBe(0);
    // 新的那一份做完了：再叫一次什麼都不用讀
    reads.length = 0;
    prepareBackgroundEffectsSoon(second, frame, 'whole');
    await vi.runAllTimersAsync();
    expect(reads.length).toBe(0);
    // 舊的那一份停在半路（以前會在背景繼續做完）：之後畫到時才補
    prepareBackgroundEffectsSoon(first, frame, 'whole');
    await vi.runAllTimersAsync();
    expect(reads.length).toBeGreaterThan(0);
  });
});
