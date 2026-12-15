// @ts-check
// 匿名統計的白名單（features/analytics.js）在 init 時就照內容算好，那時開發者小房間的內容還沒載，只有留在核心的欄位
// （game/content-bundle.js 的 LAZY_CONTENT）。小房間的曲目、衣服、謊言的 id 照樣要認得，結果跟完整的內容一樣。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import analytics from '../../public/js/game/features/analytics.js';
import { emptySave } from '../../public/js/game/save.js';
import { bootContent } from '../helpers/boot-content.js';
import { content, dicts } from '../helpers/content.js';

/** @import { Ctx } from '../../types/ctx' */

afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * 最小的假瀏覽器：Simple Analytics 的傳輸用 spy 接住。
 * @param {Ctx['content']} data
 */
function setup(data) {
  const saEvent = vi.fn(/** @type {(name: string, payload: Record<string, unknown>) => void} */ (() => {}));
  class Element {}
  const document = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
  vi.stubGlobal('window', {
    Element, document, location: new URL('https://game.example/'), navigator: { webdriver: false, maxTouchPoints: 1 },
    innerWidth: 390, innerHeight: 844, performance: { now: () => 0, getEntriesByType: () => [] }, sa_event: saEvent,
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
  });
  const save = emptySave('zh-TW');
  const i18n = createI18n(dicts, 'zh-TW');
  const ctx = /** @type {Ctx} */ (/** @type {unknown} */ ({
    content: data, i18n, t: i18n.t, keepStorage: null, pixelPerfect: false,
    game: { sceneId: 'lobby', inspected: new Set(), cards: [] },
    getSave: () => save,
    featureData: (/** @type {string} */ id) => save.ext?.[id],
  }));
  analytics.init?.(ctx);
  return {
    ctx,
    /** @param {string} name */
    events: (name) => saEvent.mock.calls.filter(([event]) => event === name).map(([, fields]) => fields),
  };
}

describe('匿名統計的白名單：小房間的內容還沒載的時候', () => {
  it('開機時的內容只留了 id：曲目、衣櫃、謊言的 id 都還在', async () => {
    const boot = await bootContent();
    const room = /** @type {NonNullable<Ctx['content']['devroom']>} */ (content.devroom);
    expect(boot.devroom?.jukebox?.groups[0].tracks[0]).toEqual({ id: room.jukebox?.groups[0].tracks[0].id });
    expect(boot.devroom?.extras.map(({ id, kind }) => ({ id, kind }))).toEqual(room.extras.map(({ id, kind }) => ({ id, kind })));
    expect(boot.devroom?.lies.items).toEqual(room.lies.items.map(({ id }) => ({ id })));
  });

  it('小房間的曲目、衣服、謊言照樣認得、不認得的照樣擋掉，送出去的跟用完整的內容時一樣', async () => {
    const boot = await bootContent();
    const room = /** @type {NonNullable<Ctx['content']['devroom']>} */ (content.devroom);
    const fields = {
      jukebox_played: (room.jukebox?.groups ?? []).flatMap(({ tracks }) => tracks).map(({ id }) => ({ track: id })),
      outfit_changed: [...room.extras.filter(({ kind }) => kind === 'wardrobe').map(({ id }) => ({ id })), { id: 'default' }],
      lie_eaten: room.lies.items.map(({ id }) => ({ id })),
    };
    expect(fields.jukebox_played.length).toBeGreaterThan(1);
    expect(fields.outfit_changed.length).toBeGreaterThan(1);
    expect(fields.lie_eaten.length).toBeGreaterThan(1);
    const sent = [boot, content].map((data) => {
      // 每頁上限拿掉，只看白名單
      const page = setup(/** @type {Ctx['content']} */ ({ ...data, analytics: { ...data.analytics, pageLimits: {} } }));
      for (const [event, list] of Object.entries(fields)) {
        for (const item of list) page.ctx.track?.(event, item);
        page.ctx.track?.(event, { id: 'not-in-the-room', track: 'not-a-track' });
      }
      return Object.fromEntries(Object.keys(fields).map((event) => [event, page.events(event)]));
    });
    expect(sent[0]).toEqual(sent[1]);
    expect(sent[0]).toEqual(fields);
  });
});
