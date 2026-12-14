// 圖鑑、彩蛋、手機提示、成就這四個功能的樣式表不再由各自的 init 接上去：
// 入口頁的標記列了它們（data-when="game"），進遊戲前一起載好（stylesheets.test.js）。這裡看 init 在不完整的 DOM 上各自的處理沒有變。
import { afterEach, describe, expect, it, vi } from 'vitest';
import achievements from '../../public/js/game/features/achievements.js';
import collection from '../../public/js/game/features/collection.js';
import eggs from '../../public/js/game/features/eggs.js';
import mobilehints from '../../public/js/game/features/mobilehints.js';

afterEach(() => vi.unstubAllGlobals());

/** @param {any[]} links 有人接樣式表就會記在這裡 */
const full = (links) => ({
  querySelector: () => null, querySelectorAll: () => [], getElementById: () => null,
  createElement: () => ({ setAttribute: () => {}, append: () => {}, addEventListener: () => {} }),
  head: { append: (/** @type {any} */ l) => links.push(l) },
});

describe('四個功能的 init：不接樣式表；DOM 不完整時各自原本的處理', () => {
  it('完整的 DOM：四個 init 都沒有往 head 接東西', () => {
    /** @type {any[]} */
    const links = [];
    vi.stubGlobal('document', full(links));
    const ctx = { t: (/** @type {string} */ key) => key, content: {}, canvas: { addEventListener: () => {} } };
    /** @type {any} */ (collection).init();
    /** @type {any} */ (mobilehints).init();
    /** @type {any} */ (eggs).init(ctx);
    /** @type {any} */ (achievements).init(ctx);
    expect(links).toEqual([]);
  });

  it('collection：不碰 DOM，有沒有 document 都不拋錯', () => {
    expect(typeof document).toBe('undefined');
    expect(() => /** @type {any} */ (collection).init()).not.toThrow();
    vi.stubGlobal('document', {});
    expect(() => /** @type {any} */ (collection).init()).not.toThrow();
  });

  it('mobilehints：沒有 document 就略過；document 缺 getElementById 照樣拋錯（由 registry 回報）', () => {
    vi.stubGlobal('document', undefined);
    expect(() => /** @type {any} */ (mobilehints).init()).not.toThrow();
    vi.stubGlobal('document', {});
    expect(() => /** @type {any} */ (mobilehints).init()).toThrow(TypeError);
  });

  it('eggs：沒有 document、document 缺 getElementById 都拋錯（由 registry 回報）', () => {
    vi.stubGlobal('document', undefined);
    expect(() => /** @type {any} */ (eggs).init({})).toThrow();
    vi.stubGlobal('document', {});
    expect(() => /** @type {any} */ (eggs).init({})).toThrow(TypeError);
  });
});
