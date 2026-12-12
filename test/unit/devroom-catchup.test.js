// 開發者小房間的成就補發：吃完四隻謊言（吃飽了）、規則裡的 16 件都看過（幕後花絮），
// 最後的對話或面板沒正常關掉（例如對話開著就重新整理）時，讀檔或進房間補發，而且只發一次。
import { describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import devroomFeature from '../../public/js/game/features/devroom.js';
import { checkAll } from '../../public/js/game/features/devroom/ui.js';
import { content, dicts } from '../helpers/content.js';

const room = content.devroom;
const zh = createI18n(dicts, 'zh-TW');

describe('小房間的成就補發：吃飽了、幕後花絮', () => {
  /** @param {{ name?: string, inspected?: string[], ext?: Record<string, any> }} [opts] */
  function fakeCtx({ name = 'Efina', inspected = [], ext = {} } = {}) {
    const save = { v: 1, lang: 'zh-TW', scene: 'devroom', pos: [0, 0], inspected: [...inspected], kind: 'robot', name, cards: [], ext: { ...ext } };
    return {
      content,
      game: { sceneId: 'devroom', inspected: new Set(inspected), player: { pos: [300, 230] } },
      persist: vi.fn(),
      showToast: vi.fn(),
      track: vi.fn(),
      dialog: { show: vi.fn(), open: false },
      keepStorage: null,
      replaying: () => false,
      getSave: () => save,
      setSave: (next) => Object.assign(save, next),
      featureData: (id) => save.ext?.[id],
      setFeatureData: (id, value) => { save.ext = { ...save.ext, [id]: value }; },
      t: zh.t,
      say: vi.fn(), // 對話不關：不跑收尾
      travel: vi.fn(),
      refreshObjects: vi.fn(),
      markInspected: vi.fn(),
      reduced: () => true,
      sheet: { isOpen: false },
    };
  }
  /** 解開時記一筆 achievement_unlocked：用它數發了幾次。 */
  const unlocks = (ctx, id) => ctx.track.mock.calls.filter(([name, info]) => name === 'achievement_unlocked' && info.id === id).length;
  const lieIds = room.lies.items.map((l) => l.id);
  const flags16 = room.achievements.find((a) => a.id === 'devroom-all').rule.flags;
  const flags14 = [...room.exhibits, ...room.extras].map((e) => e.flag);

  it('吃完第四隻、對話還開著就重新整理：讀檔（onStart）補發「吃飽了」一次，進房間不再發', () => {
    const ctx = fakeCtx({ ext: { devroom: { eaten: lieIds.slice(0, -1) } } });
    devroomFeature.onLeaveScene(ctx);
    const [last] = devroomFeature.objects(ctx, []).filter((o) => o.lie);
    devroomFeature.onInteract(ctx, last, { now: 100 });
    expect(ctx.getSave().ext.devroom.eaten.sort()).toEqual([...lieIds].sort());
    expect(ctx.getSave().ext.achievements?.['devroom-fed']).toBeUndefined();
    const reloaded = fakeCtx({ ext: ctx.getSave().ext });
    devroomFeature.onStart(reloaded);
    expect(reloaded.getSave().ext.achievements['devroom-fed']).toBeGreaterThan(0);
    expect(unlocks(reloaded, 'devroom-fed')).toBe(1);
    devroomFeature.onEnterScene(reloaded);
    devroomFeature.onStart(reloaded);
    expect(unlocks(reloaded, 'devroom-fed')).toBe(1);
    // 吃完的不再出現
    devroomFeature.onLeaveScene(reloaded);
    expect(devroomFeature.objects(reloaded, []).filter((o) => o.lie)).toEqual([]);
  });

  it('進房間（onEnterScene）也會補發「吃飽了」', () => {
    const ctx = fakeCtx({ ext: { devroom: { eaten: [...lieIds] } } });
    devroomFeature.onEnterScene(ctx);
    expect(unlocks(ctx, 'devroom-fed')).toBe(1);
  });

  it('正常看完最後的對話：只發一次；之後讀檔、進房間不再發；還沒吃完不發', () => {
    const ctx = fakeCtx({ ext: { devroom: { eaten: lieIds.slice(0, -1) } } });
    ctx.say = vi.fn((lines, speaker, then) => then?.());
    devroomFeature.onLeaveScene(ctx);
    const [last] = devroomFeature.objects(ctx, []).filter((o) => o.lie);
    devroomFeature.onInteract(ctx, last, { now: 100 });
    expect(unlocks(ctx, 'devroom-fed')).toBe(1);
    devroomFeature.onStart(ctx);
    devroomFeature.onEnterScene(ctx);
    expect(unlocks(ctx, 'devroom-fed')).toBe(1);
    const partial = fakeCtx({ ext: { devroom: { eaten: lieIds.slice(1) } } });
    devroomFeature.onStart(partial);
    devroomFeature.onEnterScene(partial);
    expect(partial.getSave().ext.achievements?.['devroom-fed']).toBeUndefined();
  });

  it('幕後花絮：看 14 件（沒看資料推車、無人機）不發，16 件才發，只發一次', () => {
    const ctx = fakeCtx({ inspected: flags14 });
    checkAll(ctx);
    devroomFeature.onEnterScene(ctx);
    expect(ctx.getSave().ext.achievements?.['devroom-all']).toBeUndefined();
    ctx.game.inspected.add('devroom/datacart');
    checkAll(ctx);
    expect(ctx.getSave().ext.achievements?.['devroom-all']).toBeUndefined();
    ctx.game.inspected.add('devroom/drone');
    checkAll(ctx);
    expect(ctx.getSave().ext.achievements['devroom-all']).toBeGreaterThan(0);
    checkAll(ctx);
    devroomFeature.onEnterScene(ctx);
    expect(unlocks(ctx, 'devroom-all')).toBe(1);
  });

  it('幕後花絮：存檔裡 16 件都看過但沒發（最後一個面板或對話沒關），讀檔補發；舊存檔已解開的不收回', () => {
    const ctx = fakeCtx({ inspected: flags16 });
    ctx.game.inspected = new Set(); // onStart 時 game.inspected 還是上一局的
    devroomFeature.onStart(ctx);
    expect(unlocks(ctx, 'devroom-all')).toBe(1);
    const old = fakeCtx({ inspected: flags14, ext: { achievements: { 'devroom-all': 1700000000000 } } });
    devroomFeature.onStart(old);
    devroomFeature.onEnterScene(old);
    checkAll(old);
    expect(old.getSave().ext.achievements['devroom-all']).toBe(1700000000000);
    expect(unlocks(old, 'devroom-all')).toBe(0);
  });
});
