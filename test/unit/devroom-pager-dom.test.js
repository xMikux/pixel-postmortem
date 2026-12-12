// @ts-check
// 開發者房間翻頁面板畫出來的 DOM：有沒有圓點、按住看前一版、手機的提示、文字頁、額外的節點、找不同的按鈕。
// 用會記下每個屬性的假 DOM，把整棵樹轉成文字比對；翻頁、按住之後再比一次。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pager } from '../../public/js/game/features/devroom/pages.js';
import { fakeDocument, tree } from '../helpers/dom-tree.js';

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

describe('翻頁面板的 DOM', () => {
  it('兩組、有圓點、可以按住：第一次畫、翻頁、按住、放開', async () => {
    const sets = [
      { id: 's1', label: 'set-one', book: 'book', pages: [page('a', { quote: 'q1', source: 'src-a' }), page('b', { time: '10:00' }), page('c')] },
      { id: 's2', label: 'set-two', pages: [page('c', { img: null })] },
    ];
    const p = pager(ctx, {}, { sets, dots: true, hold: true });
    await flush();
    expect(tree(p.root)).toMatchInlineSnapshot(`
      "<div className="dr-pager">
        <p className="dr-set">
          <img alt="" className="dr-book" decoding="async" draggable=false src="/assets/x/book.png">
          "set-one"
        <div className="dr-dots" [aria-label]="房間" [role]="tablist">
          <button className="dr-dot" title="set-one" type="button" [aria-label]="set-one" [aria-selected]="true" [role]="tab" data-set="s1" onclick×1>
          <button className="dr-dot" title="set-two" type="button" [aria-label]="set-two" [aria-selected]="false" [role]="tab" data-set="s2" onclick×1>
        <figure className="dr-figure" onpointercancel×1 onpointerdown×1 onpointerup×1>
          <img alt="tag-a" className="dr-img" decoding="async" draggable=false hidden=false src="/assets/x/a.png">
          <div className="dr-textpage" hidden=true>
        <div className="dr-nav" hidden=false>
          <button className="plain-btn dr-prev" disabled=true type="button" onclick×1>
            "◀ 上一張"
          <span className="dr-count" [aria-live]="polite">
            "1 / 3"
          <button className="plain-btn dr-next" disabled=false type="button" onclick×1>
            "下一張 ▶"
        <p className="dr-loadfail" hidden=true [role]="status">
        <div className="dr-meta">
          <p className="dr-tag">
            "tag-a"
          <p className="dr-caption">
            "cap-a"
          <blockquote className="dr-quote">
            <p>
              "「quote-text」"
            <cite>
              "quote-by"
          <p className="dr-source">
            "出處：src-a"
        <p className="dr-hint">
          "按住空白鍵・左右滑動"
        <button className="plain-btn dr-hold" disabled=true hidden=false type="button" onclick×1 onpointercancel×1 onpointerdown×1 onpointerleave×1 onpointerup×1>
          "按住看前一版""
    `);
    const click = async (/** @type {string} */ sel) => { /** @type {any} */ (p.root).querySelector(sel).click(); await flush(); };
    await click('.dr-next');
    p.hold(true);
    await flush();
    expect(tree(p.root)).toMatchInlineSnapshot(`
      "<div className="dr-pager">
        <p className="dr-set">
          <img alt="" className="dr-book" decoding="async" draggable=false src="/assets/x/book.png">
          "set-one"
        <div className="dr-dots" [aria-label]="房間" [role]="tablist">
          <button className="dr-dot" title="set-one" type="button" [aria-label]="set-one" [aria-selected]="true" [role]="tab" data-set="s1" onclick×1>
          <button className="dr-dot" title="set-two" type="button" [aria-label]="set-two" [aria-selected]="false" [role]="tab" data-set="s2" onclick×1>
        <figure className="dr-figure is-holding" onpointercancel×1 onpointerdown×1 onpointerup×1>
          <img alt="tag-a" className="dr-img" decoding="async" draggable=false hidden=false src="/assets/x/a.png">
          <div className="dr-textpage" hidden=true>
        <div className="dr-nav" hidden=false>
          <button className="plain-btn dr-prev" disabled=false type="button" onclick×1>
            "◀ 上一張"
          <span className="dr-count" [aria-live]="polite">
            "2 / 3"
          <button className="plain-btn dr-next" disabled=false type="button" onclick×1>
            "下一張 ▶"
        <p className="dr-loadfail" hidden=true [role]="status">
        <div className="dr-meta">
          <p className="dr-tag">
            "tag-b"
          <p className="dr-caption">
            "cap-b"
        <p className="dr-hint">
          "按住空白鍵・左右滑動"
        <button className="plain-btn dr-hold" disabled=false hidden=false type="button" onclick×1 onpointercancel×1 onpointerdown×1 onpointerleave×1 onpointerup×1>
          "按住看前一版""
    `);
    p.hold(false);
    await flush();
    expect(tree(p.root)).toMatchInlineSnapshot(`
      "<div className="dr-pager">
        <p className="dr-set">
          <img alt="" className="dr-book" decoding="async" draggable=false src="/assets/x/book.png">
          "set-one"
        <div className="dr-dots" [aria-label]="房間" [role]="tablist">
          <button className="dr-dot" title="set-one" type="button" [aria-label]="set-one" [aria-selected]="true" [role]="tab" data-set="s1" onclick×1>
          <button className="dr-dot" title="set-two" type="button" [aria-label]="set-two" [aria-selected]="false" [role]="tab" data-set="s2" onclick×1>
        <figure className="dr-figure is-small" onpointercancel×1 onpointerdown×1 onpointerup×1>
          <img alt="tag-b" className="dr-img" decoding="async" draggable=false hidden=false src="/assets/x/b.png">
          <div className="dr-textpage" hidden=true>
        <div className="dr-nav" hidden=false>
          <button className="plain-btn dr-prev" disabled=false type="button" onclick×1>
            "◀ 上一張"
          <span className="dr-count" [aria-live]="polite">
            "2 / 3"
          <button className="plain-btn dr-next" disabled=false type="button" onclick×1>
            "下一張 ▶"
        <p className="dr-loadfail" hidden=true [role]="status">
        <div className="dr-meta">
          <p className="dr-tag">
            "tag-b"
          <p className="dr-caption">
            "cap-b"
        <p className="dr-hint">
          "按住空白鍵・左右滑動"
        <button className="plain-btn dr-hold" disabled=false hidden=false type="button" onclick×1 onpointercancel×1 onpointerdown×1 onpointerleave×1 onpointerup×1>
          "按住看前一版""
    `);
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
    expect(tree(p.root)).toMatchInlineSnapshot(`
      "<div className="dr-pager">
        <p className="dr-set">
        <div className="dr-dots" [aria-label]="房間" [role]="tablist">
          <button className="dr-dot" title="set-one" type="button" [aria-label]="set-one" [aria-selected]="false" [role]="tab" data-set="s1" onclick×1>
          <button className="dr-dot" title="" type="button" [aria-label]="2" [aria-selected]="true" [role]="tab" data-set="s2" onclick×1>
        <figure className="dr-figure is-small" onpointercancel×1 onpointerdown×1 onpointerup×1>
          <img alt="tag-b" className="dr-img" decoding="async" draggable=false hidden=true src="/assets/x/b.png">
          <div className="dr-textpage" hidden=false>
            "cap-c"
        <div className="dr-nav" hidden=true>
          <button className="plain-btn dr-prev" disabled=true type="button" onclick×1>
            "◀ 上一張"
          <span className="dr-count" [aria-live]="polite">
            "1 / 1"
          <button className="plain-btn dr-next" disabled=true type="button" onclick×1>
            "下一張 ▶"
        <p className="dr-loadfail" hidden=true [role]="status">
        <div className="dr-meta">
          <p className="dr-tag">
        <p className="dr-hint">
          "左右滑動""
    `);
  });

  it('手機：只有「左右滑動」的提示；一組多頁沒有圓點', async () => {
    coarse = true;
    const p = pager(ctx, {}, { sets: [{ id: 's1', pages: [page('a'), page('b')] }], dots: true, hold: true });
    await flush();
    expect(tree(p.root)).toMatchInlineSnapshot(`
      "<div className="dr-pager">
        <figure className="dr-figure" onpointercancel×1 onpointerdown×1 onpointerup×1>
          <img alt="tag-a" className="dr-img" decoding="async" draggable=false hidden=false src="/assets/x/a.png">
          <div className="dr-textpage" hidden=true>
        <div className="dr-nav" hidden=false>
          <button className="plain-btn dr-prev" disabled=true type="button" onclick×1>
            "◀ 上一張"
          <span className="dr-count" [aria-live]="polite">
            "1 / 2"
          <button className="plain-btn dr-next" disabled=false type="button" onclick×1>
            "下一張 ▶"
        <p className="dr-loadfail" hidden=true [role]="status">
        <div className="dr-meta">
          <p className="dr-tag">
            "tag-a"
          <p className="dr-caption">
            "cap-a"
        <p className="dr-hint">
          "左右滑動"
        <button className="plain-btn dr-hold" disabled=true hidden=false type="button" onclick×1 onpointercancel×1 onpointerdown×1 onpointerleave×1 onpointerup×1>
          "按住看前一版""
    `);
  });

  it('只有一頁：沒有提示、翻頁列藏起來；額外的節點與找不同按鈕', async () => {
    const extra = (/** @type {any} */ pg) => [document.createElement('hr'), document.createTextNode(`extra-${pg.id}`)];
    const onSpot = vi.fn();
    const p = pager(ctx, { spot: true }, { sets: [{ id: 's1', pages: [page('a', { spot: true })] }], extra: /** @type {any} */ (extra), onSpot });
    await flush();
    const panel = /** @type {any} */ ({});
    p.bind(panel);
    expect(panel).toEqual({ set: 's1', page: 'a', index: 0, holding: false });
    expect(tree(p.root)).toMatchInlineSnapshot(`
      "<div className="dr-pager">
        <figure className="dr-figure" onpointercancel×1 onpointerdown×1 onpointerup×1>
          <img alt="tag-a" className="dr-img" decoding="async" draggable=false hidden=false src="/assets/x/a.png">
          <div className="dr-textpage" hidden=true>
        <div className="dr-nav" hidden=true>
          <button className="plain-btn dr-prev" disabled=true type="button" onclick×1>
            "◀ 上一張"
          <span className="dr-count" [aria-live]="polite">
            "1 / 1"
          <button className="plain-btn dr-next" disabled=true type="button" onclick×1>
            "下一張 ▶"
        <p className="dr-loadfail" hidden=true [role]="status">
        <div className="dr-meta">
          <p className="dr-tag">
            "tag-a"
          <p className="dr-caption">
            "cap-a"
          <hr>
          "extra-a"
          <button className="px-btn dr-spot-btn" type="button" onclick×1>
            "找不同""
    `);
  });

  it('載入失敗：留在原本那頁並顯示提示', async () => {
    let fail = false;
    globalThis.Image = /** @type {any} */ (class extends InstantImage {
      decode() { return fail ? Promise.reject(new Error('decode')) : Promise.resolve(); }
    });
    const p = pager(ctx, {}, { sets: [{ id: 's1', pages: [page('a'), page('d')] }] });
    await flush();
    fail = true;
    p.go(1);
    await flush();
    expect(tree(p.root)).toMatchInlineSnapshot(`
      "<div className="dr-pager">
        <figure className="dr-figure" onpointercancel×1 onpointerdown×1 onpointerup×1>
          <img alt="tag-d" className="dr-img" decoding="async" draggable=false hidden=false src="/assets/x/d.png">
          <div className="dr-textpage" hidden=true>
        <div className="dr-nav" hidden=false>
          <button className="plain-btn dr-prev" disabled=false type="button" onclick×1>
            "◀ 上一張"
          <span className="dr-count" [aria-live]="polite">
            "2 / 2"
          <button className="plain-btn dr-next" disabled=true type="button" onclick×1>
            "下一張 ▶"
        <p className="dr-loadfail" hidden=true [role]="status">
        <div className="dr-meta">
          <p className="dr-tag">
            "tag-d"
          <p className="dr-caption">
            "cap-d"
        <p className="dr-hint">
          "左右滑動""
    `);
    p.dispose();
  });
});
