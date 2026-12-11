// 開發者小房間的小龍：收藏家（collect-all）解開後，每次進房間第一次說話先說「收齊了」那句，不佔原本的順序。
import { describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import devroomFeature from '../../public/js/game/features/devroom.js';
import { content, dicts } from '../helpers/content.js';

const room = content.devroom;
const zh = createI18n(dicts, 'zh-TW');
const en = createI18n(dicts, 'en');

/** 小房間用得到的假 ctx；unlocked 是解開的成就。 @param {Record<string, number>} [unlocked] */
function fakeCtx(unlocked = {}) {
  const save = { v: 1, lang: 'zh-TW', scene: 'devroom', pos: [0, 0], inspected: [], kind: 'robot', name: '', cards: [], ext: { achievements: unlocked } };
  return /** @type {any} */ ({
    content,
    game: { sceneId: 'devroom', inspected: new Set(), player: { pos: [424, 200] } },
    persist: vi.fn(),
    showToast: vi.fn(),
    dialog: { show: vi.fn(), open: false },
    keepStorage: null,
    replaying: () => false,
    getSave: () => save,
    featureData: (/** @type {string} */ id) => save.ext[id],
    setFeatureData: (/** @type {string} */ id, /** @type {any} */ value) => { save.ext = { ...save.ext, [id]: value }; },
    t: zh.t,
    say: vi.fn(),
    travel: vi.fn(),
    refreshObjects: vi.fn(),
    markInspected: vi.fn(),
    reduced: () => true,
  });
}

describe('小龍：收齊之後多一句', () => {
  it('收藏家解開後：這次進房間第一次說話先說「收齊了」，下一次才照原本的順序；離開再進來又會先說一次', () => {
    const ctx = fakeCtx({ 'collect-all': 1 });
    devroomFeature.onLeaveScene(ctx);
    let efina = devroomFeature.objects(ctx, []).find((o) => o.efina);
    efina.mode = 'idle';
    devroomFeature.onInteract(ctx, efina, { now: 0 });
    expect(ctx.say.mock.calls[0][0]).toEqual([zh.t('devroom.efina.complete')]);
    expect(ctx.say.mock.calls[0][1]).toBe(zh.t('kinds.dragon'));
    devroomFeature.onInteract(ctx, efina, { now: 0 });
    expect(ctx.say.mock.calls[1][0][1]).toBe(zh.t('devroom.efina.talk1'));
    devroomFeature.onInteract(ctx, efina, { now: 0 });
    expect(ctx.say.mock.calls[2][0]).toEqual([zh.t('devroom.efina.talk2')]);
    devroomFeature.onLeaveScene(ctx);
    efina = devroomFeature.objects(ctx, []).find((o) => o.efina);
    efina.mode = 'idle';
    devroomFeature.onInteract(ctx, efina, { now: 0 });
    expect(ctx.say.mock.calls[3][0]).toEqual([zh.t('devroom.efina.complete')]);
  });

  it('收藏家沒解開（只有一個都沒漏也一樣）：順序跟原本一樣，不說「收齊了」', () => {
    const ctx = fakeCtx({ 'eggs-all': 1 });
    devroomFeature.onLeaveScene(ctx);
    const efina = devroomFeature.objects(ctx, []).find((o) => o.efina);
    efina.mode = 'idle';
    devroomFeature.onInteract(ctx, efina, { now: 0 });
    expect(ctx.say.mock.calls[0][0][1]).toBe(zh.t('devroom.efina.talk1'));
    expect(ctx.say.mock.calls.flatMap((c) => c[0])).not.toContain(zh.t('devroom.efina.complete'));
  });

  it('睡著的小龍叫不醒：收藏家解開了也一樣，醒來後第一次說話才說「收齊了」', () => {
    const ctx = fakeCtx({ 'collect-all': 1 });
    devroomFeature.onLeaveScene(ctx);
    const efina = devroomFeature.objects(ctx, []).find((o) => o.efina);
    efina.mode = 'sleep';
    devroomFeature.onInteract(ctx, efina, { now: 0 });
    expect(ctx.say.mock.calls[0][0]).toEqual([zh.t('devroom.efina.sleep')]);
    efina.mode = 'idle';
    devroomFeature.onInteract(ctx, efina, { now: 0 });
    expect(ctx.say.mock.calls[1][0]).toEqual([zh.t('devroom.efina.complete')]);
  });

  it('「收齊了」那句：兩種語言', () => {
    expect(room.efina.complete).toBe('devroom.efina.complete');
    expect(zh.t('devroom.efina.complete')).toBe('你把能收的都收齊了耶。……亮晶晶不算，那是我的。');
    expect(en.t('devroom.efina.complete')).toBe("You collected everything there is. …The shinies don't count. Those are mine.");
  });
});
