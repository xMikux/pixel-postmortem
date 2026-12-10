// 共用小工具（RF2）：dom.js 的 el／stopKeys、geom.js 的 inRect／inRectInclusive／seededRng、palette.js 跟 tokens.css 是同一套色。
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { el, stopKeys } from '../../public/js/engine/dom.js';
import { inRect, inRectInclusive, seededRng } from '../../public/js/engine/geom.js';
import { COLORS } from '../../public/js/engine/palette.js';

describe('geom.js', () => {
  const RECT = [10, 20, 30, 40];

  it('inRect：左上含、右下不含', () => {
    expect(inRect([10, 20], RECT)).toBe(true);
    expect(inRect([39, 59], RECT)).toBe(true);
    expect(inRect([40, 30], RECT)).toBe(false);
    expect(inRect([20, 60], RECT)).toBe(false);
    expect(inRect([9, 30], RECT)).toBe(false);
  });

  it('inRectInclusive：四邊都含', () => {
    expect(inRectInclusive([10, 20], RECT)).toBe(true);
    expect(inRectInclusive([40, 60], RECT)).toBe(true);
    expect(inRectInclusive([41, 60], RECT)).toBe(false);
    expect(inRectInclusive([40, 61], RECT)).toBe(false);
    expect(inRectInclusive([9, 20], RECT)).toBe(false);
  });

  it('seededRng：同一個種子同一串、值在 [0, 1)、不同種子不同串', () => {
    const a = seededRng(42);
    const b = seededRng(42);
    const first = Array.from({ length: 20 }, () => a());
    expect(first).toEqual(Array.from({ length: 20 }, () => b()));
    expect(first.every((v) => v >= 0 && v < 1)).toBe(true);
    expect(first).not.toEqual(Array.from({ length: 20 }, seededRng(43)));
  });

  it('seededRng：舊的位置（replay.js、規則檔 devroom.js）轉出去的是同一個函式', async () => {
    const replay = await import('../../public/js/game/replay.js');
    const rules = await import('../../public/js/game/devroom.js');
    expect(replay.seededRng).toBe(seededRng);
    expect(rules.seededRng).toBe(seededRng);
  });
});

describe('palette.js', () => {
  it('每個值都是色碼，而且跟 css/tokens.css 的變數一樣（white 是 tokens 沒有的純白）', () => {
    const css = readFileSync(new URL('../../public/css/tokens.css', import.meta.url), 'utf8');
    const tokens = Object.fromEntries([...css.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map(([, k, v]) => [k, v.toLowerCase()]));
    const camel = (/** @type {string} */ k) => k.replace(/-(\w)/g, (_, c) => c.toUpperCase());
    for (const [name, value] of Object.entries(COLORS)) {
      expect(value, name).toMatch(/^#[0-9a-f]{6}$/);
      if (name !== 'white') expect(tokens[Object.keys(tokens).find((k) => camel(k) === name) ?? ''], name).toBe(value);
    }
    // tokens.css 的每個色碼變數（除了字型）都收進來了
    for (const key of Object.keys(tokens)) expect(COLORS, key).toHaveProperty(camel(key), tokens[key]);
  });
});

describe('dom.js', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('el：標籤、class、文字；沒給的就不動', () => {
    const made = [];
    vi.stubGlobal('document', {
      createElement: (/** @type {string} */ tag) => {
        const node = { tag, className: '', textContent: undefined };
        made.push(node);
        return node;
      },
    });
    expect(el('p')).toMatchObject({ tag: 'p', className: '', textContent: undefined });
    expect(el('p', 'a b', 'hi')).toMatchObject({ className: 'a b', textContent: 'hi' });
    expect(el('p', '', '')).toMatchObject({ className: '', textContent: '' }); // 空字串也算給了
    expect(el('button', undefined, 'x')).toMatchObject({ tag: 'button', className: '', textContent: 'x' });
  });

  it('stopKeys：keydown 與 keyup 都拆（用掛的時候的 capture），holder.keys 清成 null；沒掛過也不出錯', () => {
    const removed = [];
    vi.stubGlobal('removeEventListener', (/** @type {string} */ type, /** @type {unknown} */ fn, /** @type {boolean} */ capture) => removed.push([type, fn, capture]));
    const handler = () => {};
    const holder = { keys: handler };
    stopKeys(holder, true);
    expect(holder.keys).toBeNull();
    expect(removed).toEqual([['keydown', handler, true], ['keyup', handler, true]]);
    stopKeys(holder);
    expect(removed).toHaveLength(2);
  });
});
