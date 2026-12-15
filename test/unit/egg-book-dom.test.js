// @ts-check
// 圖鑑的「道具」頁（egg-book.js）畫出來的 DOM：解開、上鎖、場景限定，點一下舉起來之後再比一次。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import { eggList, loadState } from '../../public/js/game/eggs.js';
import { openBook } from '../../public/js/game/features/egg-book.js';
import { st } from '../../public/js/game/features/egg-state.js';
import { content, dicts } from '../helpers/content.js';
import { baseCtx } from '../helpers/fake-ctx.js';
import { fakeDocument } from '../helpers/dom-tree.js';

/** @type {any} */
let doc;
/** @type {any} */
let saved;
beforeEach(() => {
  saved = globalThis.document;
  doc = fakeDocument();
  globalThis.document = doc;
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('removeEventListener', () => {});
});
afterEach(() => {
  globalThis.document = saved;
  vi.unstubAllGlobals();
});

/** 找到的彩蛋：大廳 3 個、別的場景 3 個（照資料的寫法放進 inspected 或 found）。 */
function someEggs() {
  const picked = [...eggList(content).filter((e) => e.scene === 'lobby').slice(0, 3), ...eggList(content).filter((e) => e.scene && e.scene !== 'lobby').slice(0, 3)];
  /** @type {string[]} */
  const inspected = [];
  /** @type {string[]} */
  const found = [];
  for (const e of picked) {
    if (e.ref) inspected.push(`${e.scene}/${e.ref}`);
    else if (e.flag) inspected.push(e.flag);
    else found.push(e.id);
  }
  return { inspected, found };
}

/** 圖鑑用的 ctx：面板記下來，小圖網址照名字。 @param {any} [data] */
function bookCtx(data = content) {
  const { inspected, found } = someEggs();
  st.state = loadState({ found, hat: null });
  const panels = /** @type {any[]} */ ([]);
  const ctx = baseCtx({ save: { inspected, cards: [], ext: {} }, sceneId: 'lobby', content: data });
  Object.assign(ctx, {
    t: createI18n(dicts, 'zh-TW').t, running: true, busy: false, held: new Set(), dialog: { open: false },
    sheet: { isOpen: false, showPanel: (/** @type {any} */ opts) => panels.push(opts), close: vi.fn() },
    sprites: { imageUrl: (/** @type {string} */ s) => `/sprites/${s}.png` },
    persist: vi.fn(() => true), track: vi.fn(),
  });
  return { ctx, panels };
}

describe('圖鑑的道具頁', () => {
  it('解開、上鎖、場景限定；點一下舉起來', () => {
    const { ctx, panels } = bookCtx();
    openBook(ctx, 'items');
    const pane = panels[0].nodes.find((/** @type {any} */ n) => n.className === 'egg-pane');
    expect(pane.dataset.page).toBe('items');
    expect(pane.querySelector('[data-item="straw"]').disabled).toBe(false);
    const locked = pane.querySelector('[data-item="party"]');
    expect(locked.disabled).toBe(true);
    expect(locked.querySelector('strong').textContent).toBe(ctx.t('eggs.unknown'));
    const image = locked.querySelector('img');
    expect([image.alt, image.src]).toEqual(['', '/sprites/hat-party.png']);
    const capsule = () => pane.querySelector('[data-item="capsule"]');
    capsule().click();
    expect(ctx.track).toHaveBeenCalledWith('hat_raised', { id: 'capsule' });
    expect(capsule().getAttribute('aria-pressed')).toBe('true');
    expect(capsule().classList.contains('is-worn')).toBe(true);
    expect(capsule().textContent).toContain(ctx.t('eggs.items.holding'));
    capsule().click();
    expect(capsule().getAttribute('aria-pressed')).toBe('false');
  });

  it('場景限定的道具：房間不在內容裡時用 sceneName 的字', () => {
    const data = { ...content, eggs: { ...content.eggs, items: [{ id: 'ghost', sprite: 'hat-ghost', at: 2, scene: 'nowhere' }, { id: 'straw', sprite: 'hat-straw', at: 99 }] } };
    const { ctx, panels } = bookCtx(data);
    openBook(ctx, 'items');
    const pane = panels[0].nodes.find((/** @type {any} */ n) => n.className === 'egg-pane');
    const ghost = pane.querySelector('[data-item="ghost"]');
    expect(ghost.disabled).toBe(true);
    expect(ghost.querySelector('span').textContent).toBe(ctx.t('eggs.items.lockedScene', { n: 2, room: 'eggs.sceneName.nowhere' }));
    expect(pane.querySelector('[data-item="straw"] span').textContent).toContain('93');
  });
});
