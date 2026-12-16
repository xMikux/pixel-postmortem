// @ts-check
// 匿名統計送出的數值來自各功能資料的查詢（game/festival-state.js、eggs.js、feats.js）：舊存檔、沒計時、重玩、停用。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import { foundCount } from '../../public/js/game/eggs.js';
import analytics from '../../public/js/game/features/analytics.js';
import { lostCount } from '../../public/js/game/feats.js';
import { emptySave, inspectKey } from '../../public/js/game/save.js';
import { content, dicts } from '../helpers/content.js';

/** @import { Ctx } from '../../types/ctx' */

afterEach(() => {
  vi.unstubAllGlobals();
});

/** @param {Record<string, unknown>} [ext] */
function setup(ext = {}) {
  const saEvent = vi.fn(/** @type {(name: string, payload: Record<string, unknown>) => void} */ (() => {}));
  class Element {}
  const document = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
  vi.stubGlobal('window', {
    Element, document, location: new URL('https://game.example/'), navigator: { webdriver: false, maxTouchPoints: 1 },
    innerWidth: 390, innerHeight: 844, performance: { now: () => 0, getEntriesByType: () => [] }, sa_event: saEvent,
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
  });
  const save = { ...emptySave('zh-TW'), ext };
  const i18n = createI18n(dicts, 'zh-TW');
  const ctx = /** @type {Ctx} */ (/** @type {unknown} */ ({
    content, i18n, t: i18n.t, keepStorage: null, pixelPerfect: false,
    game: { sceneId: 'lobby', inspected: new Set(), cards: [] },
    getSave: () => save,
    featureData: (/** @type {string} */ id) => save.ext?.[id],
  }));
  analytics.init?.(ctx);
  return {
    ctx, saEvent,
    /** @param {string} name */
    events: (name) => saEvent.mock.calls.filter(([event]) => event === name).map(([, fields]) => fields),
  };
}

describe('匿名統計向各功能查詢的數值', () => {
  it.each([
    ['有計時', { done: true, ms: 983647 }, '10m-<17m'],
    ['沒計時', { done: true, ms: 983647, untimed: true }, 'unknown'],
    ['還沒停表', { ms: 983647 }, 'unknown'],
    ['舊存檔沒有紀錄', undefined, 'unknown'],
  ])('謝幕的時間：%s', (_label, run, time) => {
    const { ctx, events } = setup(run ? { plaza: { run } } : {});
    ctx.track?.('achievement_unlocked', { id: 'finale', ach: 0 });
    expect(events('finale_reached')).toEqual([{ time, ach: '0', eggs: '0' }]);
  });

  it('舊存檔沒有失敗紀錄：第一次解開附 0 的級距，重玩不附', () => {
    const { ctx, events } = setup();
    ctx.track?.('replay_won', { room: 'services' });
    ctx.game.cards.push('ev-nextchat');
    ctx.track?.('replay_won', { room: 'services' });
    expect(events('replay_won')).toEqual([{ room: 'services', fails: '0' }, { room: 'services' }]);
  });

  it('停用統計時，謝幕與過關都不送', () => {
    const { ctx, saEvent } = setup({ analytics: { enabled: false }, plaza: { run: { done: true, ms: 983647 } } });
    ctx.track?.('achievement_unlocked', { id: 'finale', ach: 0 });
    ctx.track?.('replay_won', { room: 'services' });
    expect(saEvent).not.toHaveBeenCalled();
  });

  it('彩蛋數合併已存的狀態與調查過的物件；失敗次數只看指定房間', () => {
    const list = content.eggs?.list ?? [];
    const own = list.find((/** @type {any} */ egg) => !egg.ref && !egg.flag);
    const ref = list.find((/** @type {any} */ egg) => egg.ref);
    const inspected = new Set([inspectKey(ref.scene, ref.ref)]);
    expect(foundCount(content, undefined, new Set())).toBe(0);
    expect(foundCount(content, { found: [own.id, own.id, 'nope'] }, inspected)).toBe(2);
    expect(lostCount({ lost: { services: 3 } }, 'services')).toBe(3);
    expect(lostCount({ lost: { services: 3 } }, 'proddb')).toBe(0);
    expect(lostCount(undefined, 'services')).toBe(0);
  });
});
