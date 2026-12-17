// 共用小工具：dom.js 的 el／must／stopKeys（ensureStylesheet 在 stylesheets.test.js）、geom.js 的 inRect／inRectInclusive／seededRng、util.js 的 isObject／asObject／clamp、palette.js 跟 tokens.css 是同一套色。
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { $, el, must, stopKeys } from '../../public/js/engine/dom.js';
import { inRect, inRectInclusive, seededRng } from '../../public/js/engine/geom.js';
import { COLORS, INK_SCRIM } from '../../public/js/engine/palette.js';
import { asObject, clamp, isObject } from '../../public/js/engine/util.js';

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

  it('seededRng：舊的位置（重播規則 features/replay/rules.js）轉出去的是同一個函式', async () => {
    const replay = await import('../../public/js/game/features/replay/rules.js');
    expect(replay.seededRng).toBe(seededRng);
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

  it('調色盤的色碼只寫在 palette.js 與 tokens.css：其他程式用 COLORS，樣式表用 var(--…)', () => {
    const root = new URL('../../public/', import.meta.url);
    // 不查的：調色盤自己、場景編輯器（開發工具，有自己的一套色）
    const skip = (/** @type {string} */ file) => file === 'js/engine/palette.js' || file === 'css/tokens.css' || file.startsWith('js/tools/');
    const files = ['js', 'css'].flatMap((dir) => readdirSync(new URL(`${dir}/`, root), { recursive: true }).map((f) => `${dir}/${String(f).replaceAll('\\', '/')}`))
      .filter((file) => /\.(js|css)$/.test(file) && !skip(file));
    expect(files.length).toBeGreaterThan(100);
    const hex = new RegExp(Object.values(COLORS).filter((value) => value !== COLORS.white).join('|'), 'gi');
    const found = files.flatMap((file) => (readFileSync(new URL(file, root), 'utf8').match(hex) ?? []).map((value) => `${file}: ${value}`));
    expect(found).toEqual([]);
  });

  it('INK_SCRIM 是墨色 85%，也只寫在 palette.js', () => {
    const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(COLORS.ink.slice(i, i + 2), 16));
    expect(INK_SCRIM).toBe(`rgba(${r}, ${g}, ${b}, 0.85)`);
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

  it('must：找到就回傳元素，找不到就丟錯；$ 找不到時照舊是 null', () => {
    const node = { id: 'here' };
    vi.stubGlobal('document', { getElementById: (/** @type {string} */ id) => (id === 'here' ? node : null) });
    expect(must('here')).toBe(node);
    expect(() => must('gone')).toThrow('#gone');
    expect($('gone')).toBeNull();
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

describe('util.js', () => {
  it('isObject：只有一般物件算，null、陣列、字串、數字都不算', () => {
    expect(isObject({})).toBe(true);
    expect(isObject({ a: 1 })).toBe(true);
    for (const v of [null, undefined, [], [1], 'x', 0, 1, true]) expect(isObject(v), String(v)).toBe(false);
  });

  it('asObject：物件原樣回傳，其他（含陣列）都當空物件', () => {
    const obj = { a: 1 };
    expect(asObject(obj)).toBe(obj);
    for (const v of [null, undefined, [], [1], 'x', 0, true]) expect(asObject(v), String(v)).toEqual({});
  });

  it('clamp：預設夾進 0..1，也可以給上下限', () => {
    expect(clamp(-0.5)).toBe(0);
    expect(clamp(0.25)).toBe(0.25);
    expect(clamp(3)).toBe(1);
    expect(clamp(0, 1, 8)).toBe(1);
    expect(clamp(5, 1, 8)).toBe(5);
    expect(clamp(12, 1, 8)).toBe(8);
  });

  it('clamp：固定現有的邊界結果（NaN 傳遞、-0 變 0、反向上下限回傳下限參數）', () => {
    expect(clamp(NaN)).toBeNaN();
    expect(Object.is(clamp(-0), 0)).toBe(true);
    expect(clamp(5, 8, 1)).toBe(8);
    expect(clamp(0, 8, 1)).toBe(8);
  });

  it('isObject：Date、類別實例也算', () => {
    expect(isObject(new Date())).toBe(true);
    expect(isObject(new (class A {})())).toBe(true);
  });
});
