// 祭典廣場：點燈完成時廣場說一次歡迎的話。

import { describe, expect, it, vi } from 'vitest';
import { lookup } from '../../public/js/engine/i18n.js';
import festival from '../../public/js/game/features/festival.js';
import { FESTIVAL_LIT_FLAG, FINALE_FLAG } from '../../public/js/game/festival-state.js';
import { LIGHTUP_MS, LIGHTUP_REDUCED_MS, SKIP_ARM_MS, SKIP_FAST_MS } from '../../public/js/game/features/festival-light.js';
import { parseSave } from '../../public/js/game/save.js';
import { createRegistry } from '../../public/js/game/registry.js';
import { createTravel } from '../../public/js/game/travel.js';
import { content, dicts } from '../helpers/content.js';
import { scene, shrineObj, fakeCtx, useFakeDocument } from '../helpers/festival-ctx.js';

useFakeDocument();

describe('點燈完成時廣場說一次歡迎的話', () => {
  const WELCOME = {
    'zh-TW': '攻擊者走了，祭典還在。這裡是祭典廣場，好好享受祭典吧！',
    en: 'The attacker is gone, but the festival goes on. Welcome to the Festival Plaza. Enjoy the festival!',
  };

  /** 用真的掛載點與換場景：只裝 festival 和一個立刻換過去的過場；記下對話與提示條的先後。 */
  function travelCtx(opts) {
    if (!globalThis.addEventListener) vi.stubGlobal('addEventListener', () => {});
    const ctx = /** @type {any} */ (fakeCtx(opts));
    ctx.busy = false;
    ctx.order = /** @type {string[]} */ ([]);
    ctx.say = (lines, speaker) => { ctx.said.push({ lines, speaker }); ctx.order.push('say'); };
    ctx.showToast = (text) => { ctx.toasts.push(text); ctx.order.push('toast'); };
    ctx.features = createRegistry([festival, { id: 'walk', transition: async (c, info) => { info.swap(); } }]);
    ctx.setScene = (id, pos, reason) => {
      const from = ctx.game.sceneId;
      ctx.game.sceneId = id;
      ctx.game.scene = content.scenes[id];
      ctx.refreshObjects();
      ctx.features.emit('onEnterScene', { sceneId: id, from, reason });
    };
    ctx.persist = () => {};
    ctx.dialog = { open: false, show: vi.fn() };
    ctx.features.setContext(ctx);
    Object.assign(ctx, createTravel(ctx));
    festival.onStart(ctx);
    return ctx;
  }

  /** 從神域走下山的門。 */
  async function walkDown(ctx) {
    ctx.features.claim('onInteract', shrineObj('door-plaza'));
    await ctx.travel('plaza', [320, 200]);
  }

  /** 之後從後台門、地圖、台階回廣場：都不該再有進場對話。 */
  async function comeBackAll(ctx) {
    for (const from of ['devroom', 'lobby', 'sanctum']) {
      ctx.setScene(from, [320, 300], 'travel');
      if (from === 'sanctum') await walkDown(ctx);
      else await ctx.travel('plaza', [420, 198]);
      expect(ctx.game.sceneId, from).toBe('plaza');
      festival.tick(ctx, { now: 99_000, frozen: false });
    }
    ctx.maybeEnterLines(); // 回標題再「繼續」
  }

  it('字典：新的歡迎話，舊的 enter1、enter2 拿掉；廣場沒有 enterLines', () => {
    for (const lang of ['zh-TW', 'en']) {
      expect(lookup(dicts[lang], 'festival.welcome'), lang).toBe(WELCOME[lang]);
      expect(lookup(dicts[lang], 'scene.plaza.enter1'), lang).toBeUndefined();
      expect(lookup(dicts[lang], 'scene.plaza.enter2'), lang).toBeUndefined();
    }
    expect(scene.enterLines).toBeUndefined();
  });

  it('點燈跑完：名牌是場景名、只說一次，對話先、提示條跟著；之後從後台門、地圖、台階回來都不再說', async () => {
    const ctx = travelCtx({ inspected: [FINALE_FLAG], sceneId: 'sanctum' });
    await walkDown(ctx);
    expect(ctx.dialog.show).not.toHaveBeenCalled(); // 下山那一刻不說，等點燈
    festival.tick(ctx, { now: 0, frozen: false });
    expect(festival.snapshot(ctx, {}).festival.phase).toBe('lighting');
    expect(ctx.said).toEqual([]);
    festival.tick(ctx, { now: LIGHTUP_MS, frozen: false });
    expect(ctx.said).toEqual([{ lines: ['festival.welcome'], speaker: 'scene.plaza.name' }]);
    expect(ctx.order).toEqual(['say', 'toast']);
    expect(ctx.toasts).toEqual(['festival.start']);
    expect(ctx.game.inspected.has('plaza/__enter')).toBe(true);
    await comeBackAll(ctx);
    expect(ctx.said).toHaveLength(1);
    expect(ctx.toasts).toHaveLength(1);
    expect(ctx.dialog.show).not.toHaveBeenCalled();
  });

  it('點燈中跳過（點畫面）：快轉完也說一次', async () => {
    const keys = new EventTarget();
    vi.stubGlobal('addEventListener', keys.addEventListener.bind(keys));
    const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
    const ctx = travelCtx({ inspected: [FINALE_FLAG], sceneId: 'sanctum' });
    await walkDown(ctx);
    festival.tick(ctx, { now: 0, frozen: false });
    clock.mockReturnValue(SKIP_ARM_MS + 100);
    ctx.canvas.dispatchEvent(new Event('pointerdown'));
    expect(festival.snapshot(ctx, {}).festival).toMatchObject({ phase: 'lighting', fast: true });
    festival.tick(ctx, { now: SKIP_ARM_MS + 100 + SKIP_FAST_MS, frozen: false });
    expect(festival.snapshot(ctx, {}).festival.phase).toBe('lit');
    expect(ctx.said).toHaveLength(1);
    festival.tick(ctx, { now: LIGHTUP_MS, frozen: false });
    expect(ctx.said).toHaveLength(1);
  });

  it('減少動態：0.9 秒淡入後完成，也說一次；之後不再說', async () => {
    const ctx = travelCtx({ inspected: [FINALE_FLAG], sceneId: 'sanctum', reduced: true });
    await walkDown(ctx);
    festival.tick(ctx, { now: 0, frozen: false });
    expect(festival.snapshot(ctx, {}).festival.phase).toBe('lighting');
    expect(ctx.said).toEqual([]);
    festival.tick(ctx, { now: LIGHTUP_REDUCED_MS, frozen: false });
    expect(festival.snapshot(ctx, {}).festival.phase).toBe('lit');
    expect(ctx.said).toEqual([{ lines: ['festival.welcome'], speaker: 'scene.plaza.name' }]);
    expect(ctx.order).toEqual(['say', 'toast']);
    await comeBackAll(ctx);
    expect(ctx.said).toHaveLength(1);
    expect(ctx.dialog.show).not.toHaveBeenCalled();
  });

  it('剛到廣場的保護時間內點燈就完成（減少動態）：等保護時間過了才說，提示條一起等', async () => {
    const ctx = travelCtx({ inspected: [FINALE_FLAG], sceneId: 'sanctum', reduced: true });
    await walkDown(ctx);
    let guarded = true;
    ctx.arrivalGuarded = () => guarded;
    festival.tick(ctx, { now: 0, frozen: false });
    festival.tick(ctx, { now: LIGHTUP_REDUCED_MS, frozen: false });
    expect(festival.snapshot(ctx, {}).festival.phase).toBe('lit');
    expect(ctx.said).toEqual([]);
    expect(ctx.toasts).toEqual([]);
    expect(ctx.game.inspected.has('plaza/__enter')).toBe(false);
    festival.tick(ctx, { now: 950, frozen: false });
    expect(ctx.said).toEqual([]);
    guarded = false;
    festival.tick(ctx, { now: 1000, frozen: false });
    expect(ctx.said).toEqual([{ lines: ['festival.welcome'], speaker: 'scene.plaza.name' }]);
    expect(ctx.order).toEqual(['say', 'toast']);
    expect(ctx.game.inspected.has('plaza/__enter')).toBe(true);
    festival.tick(ctx, { now: 2000, frozen: false });
    expect(ctx.said).toHaveLength(1);
  });

  it('已經點過燈、沒看過這段的舊存檔：不補說，進廣場與「繼續」都沒有對話', async () => {
    for (const before of [
      { v: 3, scene: 'devroom', inspected: ['visited/plaza', FINALE_FLAG] },
      { v: 4, scene: 'devroom', inspected: ['visited/plaza', FINALE_FLAG, FESTIVAL_LIT_FLAG] },
    ]) {
      const save = parseSave(JSON.stringify(before), content);
      expect(save.inspected).toContain(FESTIVAL_LIT_FLAG);
      expect(save.inspected).not.toContain('plaza/__enter');
      const ctx = travelCtx({ inspected: save.inspected, sceneId: 'devroom' });
      await comeBackAll(ctx);
      expect(ctx.said).toEqual([]);
      expect(ctx.toasts).toEqual([]);
      expect(ctx.dialog.show).not.toHaveBeenCalled();
    }
  });
});
