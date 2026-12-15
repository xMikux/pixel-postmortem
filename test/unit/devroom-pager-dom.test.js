// @ts-check
// 開發者房間翻頁面板畫出來的 DOM：有沒有圓點、按住看前一版、手機的提示、文字頁、額外的節點、找不同的按鈕。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openSpot, pager } from '../../public/js/game/features/devroom/pages.js';
import { fakeDocument } from '../helpers/dom-tree.js';

/** 解碼馬上成功的假 Image。 */
class InstantImage {
  /** @param {string} v */
  set src(v) { this.url = v; }
  decode() { return Promise.resolve(); }
}

const dict = /** @type {Record<string, string>} */ ({
  'devroom.ui.prev': '上一張', 'devroom.ui.next': '下一張', 'devroom.ui.page': '{n} / {total}', 'devroom.ui.sep': '・',
  'devroom.ui.loadFail': '載入失敗', 'devroom.room.rooms': '房間', 'devroom.room.holdBtn': '按住看前一版',
  'devroom.ui.hold': '按住空白鍵', 'devroom.ui.swipe': '左右滑動', 'devroom.ui.date': '{m}/{d}', 'devroom.room.spotStart': '找不同',
  'devroom.ui.source': '出處：{text}', 'devroom.ui.quote': '「{text}」',
});
/** @param {string} id @param {object} [more] */
const page = (id, more = {}) => ({ id, img: id, date: '12-07', caption: `cap-${id}`, tag: `tag-${id}`, quote: null, ...more });
const ctx = /** @type {any} */ ({
  t: (/** @type {string} */ key, /** @type {Record<string, unknown>} */ p) => (dict[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => String(p?.[k])),
  content: { devroom: {
    assetBase: 'assets/x/', quotes: { q1: { text: 'quote-text', by: 'quote-by' } },
    images: {
      a: { file: 'a.png', size: [640, 360] }, b: { file: 'b.png', size: [100, 80] }, c: { file: 'c.png', size: [640, 360] }, d: { file: 'd.png', size: [640, 360] },
      book: { file: 'book.png', size: [16, 16] },
    },
  } },
});

/** @type {any} */
let saved;
/** @type {boolean} */
let coarse;
beforeEach(() => {
  vi.useFakeTimers();
  saved = { document: globalThis.document, Image: globalThis.Image, matchMedia: globalThis.matchMedia };
  coarse = false;
  globalThis.document = /** @type {any} */ (fakeDocument());
  globalThis.Image = /** @type {any} */ (InstantImage);
  globalThis.matchMedia = /** @type {any} */ (() => ({ matches: coarse }));
});
afterEach(() => {
  Object.assign(globalThis, saved);
  vi.useRealTimers();
});

const flush = () => vi.advanceTimersByTimeAsync(0);

it('找不同點錯照樣顯示提示，完成時只存一次答案、旗標與成就', () => {
  const spot = {
    before: 'a', after: 'c', size: [640, 360], title: 'spot', prompt: 'prompt', miss: 'miss', done: 'done',
    spots: [{ id: 'change', label: 'change', rect: [10, 10, 20, 20] }],
  };
  const spotCtx = {
    ...ctx, keepStorage: null, featureData: () => undefined,
    content: { devroom: { ...ctx.content.devroom, spot }, achievements: [{ id: 'devroom-spot', title: 'spot-title' }] },
    game: { inspected: new Set() }, sheet: { showPanel: vi.fn() },
    persist: vi.fn(() => true),
  };
  openSpot(spotCtx, { sets: [{ pages: [page('a'), page('c')] }] }, 0);
  const [root] = spotCtx.sheet.showPanel.mock.calls[0][0].nodes;
  const box = root.querySelector('.dr-spot-box');
  box.querySelector('img').rect = { left: 0, top: 0, width: 640, height: 360 };
  box.emit('click', { clientX: 60, clientY: 30 });
  expect(root.querySelector('.dr-spot-status').textContent).toContain('miss');
  expect(spotCtx.persist).not.toHaveBeenCalled();
  box.emit('click', { clientX: 15, clientY: 15 });
  expect(spotCtx.game.inspected).toContain('devroom/spot');
  expect(spotCtx.persist).toHaveBeenCalledExactlyOnceWith({
    devroom: expect.objectContaining({ spot: ['change'] }),
    achievements: { 'devroom-spot': expect.any(Number) },
  });
});

describe('翻頁面板的 DOM', () => {
  it('兩組、有圓點、可以按住：第一次畫、翻頁、按住、放開', async () => {
    const sets = [
      { id: 's1', label: 'set-one', book: 'book', pages: [page('a', { quote: 'q1', source: 'src-a' }), page('b', { time: '10:00' }), page('c')] },
      { id: 's2', label: 'set-two', pages: [page('c', { img: null })] },
    ];
    const p = pager(ctx, {}, { sets, dots: true, hold: true });
    await flush();
    const root = /** @type {any} */ (p.root);
    expect(root.querySelector('[role="tablist"]').getAttribute('aria-label')).toBe(dict['devroom.room.rooms']);
    expect(root.querySelectorAll('[role="tab"]').map((/** @type {any} */ n) => [n.dataset.set, n.getAttribute('aria-selected')])).toEqual([['s1', 'true'], ['s2', 'false']]);
    expect(root.querySelector('.dr-book').src).toBe('/assets/x/book.png');
    const image = root.querySelector('.dr-img');
    expect([image.src, image.alt, image.hidden]).toEqual(['/assets/x/a.png', 'tag-a', false]);
    expect(root.querySelector('.dr-prev').disabled).toBe(true);
    expect(root.querySelector('.dr-hold').disabled).toBe(true);
    expect(root.querySelector('.dr-count').getAttribute('aria-live')).toBe('polite');
    expect(root.querySelector('.dr-quote cite').textContent).toBe('quote-by');
    expect(root.querySelector('.dr-source').textContent).toContain('src-a');
    const click = async (/** @type {string} */ sel) => { /** @type {any} */ (p.root).querySelector(sel).click(); await flush(); };
    await click('.dr-next');
    p.hold(true);
    await flush();
    expect(root.querySelector('.dr-figure.is-holding')).not.toBeNull();
    expect(root.querySelector('.dr-img').src).toBe('/assets/x/a.png');
    expect(root.querySelector('.dr-count').textContent).toBe('2 / 3');
    expect(root.querySelector('.dr-caption').textContent).toBe('cap-b');
    expect(root.querySelector('.dr-hold').disabled).toBe(false);
    p.hold(false);
    await flush();
    expect(root.querySelector('.dr-figure.is-small')).not.toBeNull();
    expect(root.querySelector('.dr-figure.is-holding')).toBeNull();
    expect([image.src, image.alt]).toEqual(['/assets/x/b.png', 'tag-b']);
    await click('.dr-prev');
    expect(/** @type {any} */ (p.root).querySelector('.dr-count').textContent).toBe('1 / 3');
    expect(/** @type {any} */ (p.root).querySelector('.dr-tag').textContent).toBe('tag-a');
  });

  it('點圓點換到只有一頁的文字頁', async () => {
    const sets = [
      { id: 's1', label: 'set-one', pages: [page('a'), page('b')] },
      { id: 's2', pages: [page('c', { img: null, tag: null })] },
    ];
    const p = pager(ctx, {}, { sets, dots: true, set: 0, page: 1 });
    await flush();
    const dot = /** @type {any} */ (p.root).children.find((/** @type {any} */ n) => n.className === 'dr-dots').children[1];
    dot.click();
    await flush();
    const root = /** @type {any} */ (p.root);
    expect(root.querySelector('[aria-selected="true"]')).toBe(dot);
    expect(root.querySelector('.dr-img').hidden).toBe(true);
    const textPage = root.querySelector('.dr-textpage');
    expect([textPage.hidden, textPage.textContent]).toEqual([false, 'cap-c']);
    expect(root.querySelector('.dr-nav').hidden).toBe(true);
  });

  it('手機：只有「左右滑動」的提示；一組多頁沒有圓點', async () => {
    coarse = true;
    const p = pager(ctx, {}, { sets: [{ id: 's1', pages: [page('a'), page('b')] }], dots: true, hold: true });
    await flush();
    const root = /** @type {any} */ (p.root);
    expect(root.querySelector('.dr-dots')).toBeNull();
    expect(root.querySelector('.dr-nav').hidden).toBe(false);
    expect(root.querySelector('.dr-hint').textContent).toBe(dict['devroom.ui.swipe']);
  });

  it('只有一頁：沒有提示、翻頁列藏起來；額外的節點與找不同按鈕', async () => {
    const extra = (/** @type {any} */ pg) => [document.createElement('hr'), document.createTextNode(`extra-${pg.id}`)];
    const onSpot = vi.fn();
    const p = pager(ctx, { spot: true }, { sets: [{ id: 's1', pages: [page('a', { spot: true })] }], extra: /** @type {any} */ (extra), onSpot });
    await flush();
    const panel = /** @type {any} */ ({});
    p.bind(panel);
    expect(panel).toEqual({ set: 's1', page: 'a', index: 0, holding: false });
    const root = /** @type {any} */ (p.root);
    expect(root.querySelector('.dr-nav').hidden).toBe(true);
    expect(root.querySelector('.dr-hint')).toBeNull();
    expect(root.querySelector('.dr-meta').textContent).toContain('extra-a');
    expect(root.querySelector('.dr-meta hr')).not.toBeNull();
    root.querySelector('.dr-spot-btn').click();
    expect(onSpot).toHaveBeenCalledOnce();
  });

  it('載入失敗：留在原本那頁並顯示提示', async () => {
    globalThis.Image = /** @type {any} */ (class extends InstantImage {
      decode() { return this.url?.endsWith('/d.png') ? Promise.reject(new Error('decode')) : super.decode(); }
    });
    const p = pager(ctx, {}, { sets: [{ id: 's1', pages: [page('a'), page('d')] }] });
    await flush();
    p.go(1);
    await flush();
    const root = /** @type {any} */ (p.root);
    expect(root.querySelector('.dr-img').src).toBe('/assets/x/a.png');
    expect(root.querySelector('.dr-count').textContent).toBe('1 / 2');
    expect(root.querySelector('.dr-next').disabled).toBe(false);
    const status = root.querySelector('[role="status"]');
    expect([status.hidden, status.textContent]).toEqual([false, dict['devroom.ui.loadFail']]);
    p.dispose();
  });
});
