// 四個會自己載樣式表的功能，遇到不完整的 DOM 各自的處理（共用的 ensureStylesheet 不容錯）：
// 圖鑑、彩蛋、手機提示在缺 querySelector／head 時照樣拋錯（由 registry 回報）；成就圖示一律容錯。
import { afterEach, describe, expect, it, vi } from 'vitest';
import collection from '../../public/js/game/features/collection.js';
import eggs from '../../public/js/game/features/eggs.js';
import mobilehints from '../../public/js/game/features/mobilehints.js';
import { ensureIconStyles } from '../../public/js/game/features/achicons.js';

afterEach(() => vi.unstubAllGlobals());

const noQuery = () => ({});
const noHead = () => ({ querySelector: () => null, createElement: () => ({}), getElementById: () => null });
/** @param {any[]} links */
const full = (links) => ({
  querySelector: () => null, createElement: () => ({}), getElementById: () => null,
  head: { append: (/** @type {any} */ l) => links.push(l) },
});

/** @type {[string, (ctx?: any) => void][]} */
const inits = [
  ['collection', () => /** @type {any} */ (collection).init()],
  ['eggs', (ctx) => /** @type {any} */ (eggs).init(ctx)],
  ['mobilehints', () => /** @type {any} */ (mobilehints).init()],
];

describe('樣式表載入：DOM 不完整時各模組原本的處理', () => {
  for (const [name, init] of inits) {
    it(`${name}：document 沒有 querySelector → 拋錯`, () => {
      vi.stubGlobal('document', noQuery());
      expect(() => init({})).toThrow(TypeError);
    });
    it(`${name}：沒有 head → 拋錯`, () => {
      vi.stubGlobal('document', noHead());
      expect(() => init({})).toThrow(TypeError);
    });
  }

  it('collection、mobilehints：沒有 document 就略過（不拋錯）；eggs 原本就會拋錯', () => {
    vi.stubGlobal('document', undefined);
    expect(() => /** @type {any} */ (mobilehints).init()).not.toThrow();
    expect(() => /** @type {any} */ (eggs).init({})).toThrow();
    vi.unstubAllGlobals();
    expect(typeof document).toBe('undefined');
    expect(() => /** @type {any} */ (collection).init()).not.toThrow();
  });

  it('mobilehints：完整的 DOM 會把樣式表接到 head', () => {
    /** @type {any[]} */
    const links = [];
    vi.stubGlobal('document', full(links));
    /** @type {any} */ (mobilehints).init();
    expect(links.map((l) => l.href)).toEqual(['/css/mobilehints.css']);
  });

  it('成就圖示：缺 document、缺 querySelector、缺 head 都容錯', () => {
    expect(() => ensureIconStyles()).not.toThrow();
    vi.stubGlobal('document', noQuery());
    expect(() => ensureIconStyles()).not.toThrow();
    vi.stubGlobal('document', noHead());
    expect(() => ensureIconStyles()).not.toThrow();
    /** @type {any[]} */
    const links = [];
    vi.stubGlobal('document', full(links));
    ensureIconStyles();
    expect(links.map((l) => l.href)).toEqual(['/css/achicons.css']);
  });
});
