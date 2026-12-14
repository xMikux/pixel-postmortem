// 開發者房間的翻頁：圖與說明同一幀換、連翻只換最後一頁、解碼失敗／逾時／關面板的收尾。
// 測試環境是 node：用很小的假 DOM 與可以手動決定「解碼何時完成」的假 Image 跑真的 pager()。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openFlip, openPages, pager } from '../../public/js/game/features/devroom/pages.js';
import { forgetImage, openPanel } from '../../public/js/game/features/devroom/ui.js';
import { S } from '../../public/js/game/features/devroom/state.js';

class ClassList {
  constructor(owner) { this.owner = owner; }
  list() { return this.owner.className.split(/\s+/).filter(Boolean); }
  add(c) { if (!this.list().includes(c)) this.owner.className = [...this.list(), c].join(' '); }
  remove(c) { this.owner.className = this.list().filter((x) => x !== c).join(' '); }
  contains(c) { return this.list().includes(c); }
  toggle(c, on) { if (on) this.add(c); else this.remove(c); }
}
class El {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase(); this.className = ''; this.hidden = false; this.disabled = false;
    this.children = []; this.parentNode = null; this.dataset = {}; this.listeners = {}; this._t = ''; this.attrs = {};
    this.classList = new ClassList(this);
  }
  get textContent() { return this._t + this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this.children = []; this._t = String(v); }
  set src(v) { this.attrs.src = v; }
  get src() { return this.attrs.src; }
  append(...nodes) { for (const n of nodes) { n.parentNode = this; this.children.push(n); } }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  after(node) { const i = this.parentNode.children.indexOf(this); node.parentNode = this.parentNode; this.parentNode.children.splice(i + 1, 0, node); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  click() { if (!this.disabled) for (const fn of this.listeners.click ?? []) fn({}); }
  closest(sel) { for (let n = this; n; n = n.parentNode) if (sel.startsWith('.') && n.className?.split?.(' ').includes(sel.slice(1))) return n; return null; }
}
const doc = { createElement: (tag) => new El(tag), createTextNode: (text) => Object.assign(new El('#text'), { _t: text }) };

/** 每個網址的解碼請求，由測試決定何時完成。 */
let pending;
class FakeImage {
  set src(v) { this.url = v; }
  decode() {
    return new Promise((resolve, reject) => { (pending[this.url] ??= []).push({ resolve, reject }); });
  }
}
const ok = async (key) => { for (const d of pending[`/assets/x/${key}.png`] ?? []) d.resolve(); await vi.advanceTimersByTimeAsync(0); };
const bad = async (key) => { for (const d of pending[`/assets/x/${key}.png`] ?? []) d.reject(new Error('decode')); await vi.advanceTimersByTimeAsync(0); };

const dict = {
  'devroom.ui.prev': '上一張', 'devroom.ui.next': '下一張', 'devroom.ui.page': '{n} / {total}', 'devroom.ui.sep': '・',
  'devroom.ui.loadFail': '載入失敗', 'devroom.room.rooms': 'rooms',
};
const pagesData = ['a', 'b', 'c', 'd'].map((id) => ({ id, img: id, date: '12-07', caption: `cap-${id}`, tag: `tag-${id}`, quote: null }));
const ctx = {
  t: (key, p) => (dict[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => p?.[k]),
  content: { devroom: {
    assetBase: 'assets/x/', quotes: {},
    images: Object.fromEntries(pagesData.map((p) => [p.img, { file: `${p.img}.png`, size: [640, 360] }])),
  } },
};
const sets = [{ id: 's', label: 'set', pages: pagesData }];

let saved;
let p;
const find = (name) => p.root.children.flatMap(function walk(n) { return [n, ...n.children.flatMap(walk)]; }).find((n) => n.className.split(' ').includes(name));
const state = () => ({
  src: find('dr-img').getAttribute('src'),
  alt: find('dr-img').alt,
  count: find('dr-count').textContent,
  meta: find('dr-meta').textContent,
  prev: find('dr-prev').disabled,
  next: find('dr-next').disabled,
  loading: find('dr-figure').classList.contains('is-loading'),
  fail: find('dr-loadfail').hidden ? '' : find('dr-loadfail').textContent,
});
const SHOWN = (key, n) => ({ src: `/assets/x/${key}.png`, alt: `tag-${key}`, count: `${n} / 4`, meta: expect.stringContaining(`cap-${key}`) });

beforeEach(() => {
  vi.useFakeTimers();
  saved = { document: globalThis.document, Image: globalThis.Image };
  globalThis.document = doc;
  globalThis.Image = FakeImage;
  pending = {};
  for (const { img } of pagesData) forgetImage(`/assets/x/${img}.png`);
  S.panel = { kind: 'gallery' };
  p = pager(ctx, {}, { sets, dots: false });
  p.bind(S.panel);
});
afterEach(() => {
  vi.useRealTimers();
  globalThis.document = saved.document;
  globalThis.Image = saved.Image;
  S.panel = null;
  S.keys = null;
});

describe('開發者房間翻頁', () => {
  it('第一次打開直接顯示第 1 頁', () => {
    expect(state()).toMatchObject(SHOWN('a', 1));
    expect(state().prev).toBe(true);
  });

  it('等新圖解碼時，圖、頁碼與說明都留在原頁，只有變暗', async () => {
    p.go(1);
    await vi.advanceTimersByTimeAsync(300);
    expect(state()).toMatchObject({ ...SHOWN('a', 1), loading: true });
    expect(state().meta).not.toContain('cap-b');
    expect(S.panel.page).toBe('a');
  });

  it('解碼完成的同一幀，圖、alt、頁碼、說明、按鈕與存檔的目前頁一起換', async () => {
    p.go(1);
    await vi.advanceTimersByTimeAsync(300);
    await ok('b');
    expect(state()).toMatchObject({ ...SHOWN('b', 2), loading: false, prev: false, next: false });
    expect(S.panel).toMatchObject({ page: 'b', index: 1 });
  });

  it('連翻只換最後想看的頁；舊請求晚到被丟掉', async () => {
    p.go(1);
    p.go(1);
    p.go(1);
    await ok('d');
    expect(state()).toMatchObject({ ...SHOWN('d', 4), next: true });
    await ok('b');
    await ok('c');
    expect(state()).toMatchObject(SHOWN('d', 4));
  });

  it('等的時候連按下一頁，頁數以想看的頁為準', async () => {
    p.go(1);
    p.go(1);
    expect(state().prev).toBe(false);
    p.go(1);
    expect(state().next).toBe(true); // 想看的是最後一頁，畫面還在第 1 頁
    p.go(1); // 已經在最後，不會超過
    await ok('d');
    expect(state().count).toBe('4 / 4');
    p.go(-1);
    await ok('c');
    expect(state().count).toBe('3 / 4');
  });

  it('解碼失敗：不換成破圖，保留原頁、解除變暗，再按一次可以重試', async () => {
    p.go(1);
    await vi.advanceTimersByTimeAsync(300);
    await bad('b');
    expect(state()).toMatchObject({ ...SHOWN('a', 1), loading: false, fail: '載入失敗', prev: true, next: false });
    pending = {};
    p.go(1);
    expect(state().fail).toBe('');
    await ok('b');
    expect(state()).toMatchObject(SHOWN('b', 2));
  });

  it('等超過 8 秒：同樣保留原頁並解除變暗，晚到的圖不會再換上', async () => {
    p.go(1);
    await vi.advanceTimersByTimeAsync(7900);
    expect(state().loading).toBe(true);
    await vi.advanceTimersByTimeAsync(200);
    expect(state()).toMatchObject({ ...SHOWN('a', 1), loading: false, fail: '載入失敗' });
    await ok('b');
    expect(state()).toMatchObject(SHOWN('a', 1));
  });

  it('關掉面板：計時器清掉，舊回呼不動畫面', async () => {
    p.go(1);
    await vi.advanceTimersByTimeAsync(300);
    p.dispose();
    expect(state().loading).toBe(false);
    await ok('b');
    expect(state()).toMatchObject(SHOWN('a', 1));
    expect(vi.getTimerCount()).toBe(0);
    expect(S.panel.page).toBe('a');
  });

  it('開好面板後補上目前頁的快照', () => {
    expect(S.panel).toMatchObject({ set: 's', page: 'a', index: 0, holding: false });
  });

  describe('面板被另一個面板取代', () => {
    const sheetCtx = { ...ctx, sheet: { showPanel: vi.fn() } };
    const open = (opts) => {
      const mine = pager(ctx, {}, { sets, dots: false, hold: true });
      openPanel(sheetCtx, 't', [mine.root], { panel: { kind: 'gallery', ...opts }, onClose: mine.dispose });
      mine.bind(S.panel);
      return mine;
    };

    it('換組還在等 → 點找不同取代面板 → 舊解碼完成：新面板與舊畫面都不變', async () => {
      const old = open();
      const oldPanel = S.panel;
      const oldImg = old.root.children.flatMap(function walk(n) { return [n, ...n.children.flatMap(walk)]; }).find((n) => n.className.split(' ').includes('dr-img'));
      old.go(1);
      await vi.advanceTimersByTimeAsync(300);
      const spot = { kind: 'spot', spotFound: [] };
      openPanel(sheetCtx, 'spot', [], { panel: spot });
      expect(vi.getTimerCount()).toBe(0);
      await ok('b');
      expect(spot).toEqual({ kind: 'spot', spotFound: [] });
      expect(oldPanel).toMatchObject({ page: 'a', index: 0 });
      expect(oldImg.getAttribute('src')).toBe('/assets/x/a.png');
    });

    it('舊翻頁器只寫自己的面板，即使新面板已經是 S.panel', async () => {
      const old = open();
      const oldPanel = S.panel;
      old.go(1);
      S.panel = { kind: 'spot' }; // 沒經過 openPanel 的取代
      await ok('b');
      expect(S.panel).toEqual({ kind: 'spot' });
      expect(oldPanel.page).toBe('a');
    });
  });

  describe('sheet.close() 直接收掉（只叫 onRemoved，不叫 onClose）', () => {
    /** window 上的鍵盤監聽（listenKeys 掛的）：種類 → 監聽。 */
    let listeners;
    const count = () => [...listeners.values()].reduce((n, list) => n + list.length, 0);
    /** 面板交給 sheet 的參數，與它的 onRemoved 叫過沒。 */
    let shown;
    beforeEach(() => {
      listeners = new Map();
      const of = (type) => listeners.get(type) ?? [];
      vi.stubGlobal('addEventListener', (type, fn) => listeners.set(type, [...of(type), fn]));
      vi.stubGlobal('removeEventListener', (type, fn) => listeners.set(type, of(type).filter((f) => f !== fn)));
      shown = null;
    });
    afterEach(() => vi.unstubAllGlobals());
    const sheetCtx = () => ({
      ...ctx,
      getSave: () => ({ name: '', kind: 'robot' }),
      sheet: { kind: null, showPanel(opts) { shown = opts; this.kind = opts.kind; } },
    });
    const walk = (n) => [n, ...(n.children ?? []).flatMap(walk)];
    const button = (cls) => shown.nodes.flatMap(walk).find((n) => String(n.className).split(' ').includes(cls));
    /** sheet.js 的 close()：不叫 onClose，只叫 onRemoved。 */
    const close = (sctx) => { sctx.sheet.kind = null; shown.onRemoved(); };

    for (const [name, open] of /** @type {const} */ ([
      ['圖頁面板（openPages）', (sctx) => openPages(sctx, { id: 'easel', panel: 'gallery', name: 'n', sets })],
      ['相框（openFlip）', (sctx) => openFlip(sctx, {
        id: 'frame', name: 'n', intro: 'i', sets, back: { title: 't', sprites: [], date: '12-07', caption: 'c', quote: null },
      })],
    ])) {
      it(`${name}：翻頁還在等圖時被收掉，200 毫秒與 8 秒的計時器、鍵盤監聽都不留`, async () => {
        const sctx = sheetCtx();
        open(sctx);
        expect(count()).toBe(2); // keydown、keyup
        button('dr-next').click();
        await vi.advanceTimersByTimeAsync(100);
        expect(vi.getTimerCount()).toBe(2); // 變暗、放棄
        close(sctx);
        expect(vi.getTimerCount()).toBe(0);
        expect(count()).toBe(0);
        await ok('b'); // 晚到的圖不再動畫面
        expect(button('dr-img').getAttribute('src')).toBe('/assets/x/a.png');
      });
    }

    it('同一個面板開關 20 次：計時器與監聽都不會變多', async () => {
      const sctx = sheetCtx();
      for (let i = 0; i < 20; i += 1) {
        openPages(sctx, { id: 'easel', panel: 'gallery', name: 'n', sets });
        button('dr-next').click();
        await vi.advanceTimersByTimeAsync(10);
        close(sctx);
        expect(vi.getTimerCount(), `第 ${i + 1} 次`).toBe(0);
        expect(count(), `第 ${i + 1} 次`).toBe(0);
      }
    });
  });

  describe('按住看上一版', () => {
    beforeEach(async () => {
      p.go(1);
      await ok('b'); // 在第 2 頁，上一版是 a
    });

    it('按住中連翻：先結束按住，圖示與旗標還原，翻頁照常完成', async () => {
      p.hold(true);
      expect(find('dr-figure').classList.contains('is-holding')).toBe(true);
      expect(S.panel.holding).toBe(true);
      p.go(1);
      expect(find('dr-figure').classList.contains('is-holding')).toBe(false);
      expect(S.panel.holding).toBe(false);
      await ok('c');
      expect(state()).toMatchObject(SHOWN('c', 3));
      expect(find('dr-img').getAttribute('src')).toBe('/assets/x/c.png');
    });

    it('按住中的預覽解碼完成時，換頁後的舊預覽不會再蓋掉圖', async () => {
      p.hold(true);
      p.go(1);
      await ok('c');
      await ok('a');
      expect(find('dr-img').getAttribute('src')).toBe('/assets/x/c.png');
    });

    it('按住中換組（點頁籤）也結束按住', async () => {
      p.hold(true);
      await ok('a');
      expect(find('dr-img').getAttribute('src')).toBe('/assets/x/a.png');
      p.go(-1);
      expect(S.panel.holding).toBe(false);
      expect(find('dr-figure').classList.contains('is-holding')).toBe(false);
      expect(state()).toMatchObject({ count: '2 / 4' });
    });

    it('換到沒有上一版的頁後放開：按住狀態一定清掉', async () => {
      p.hold(true);
      await ok('a');
      p.go(-1);
      await ok('a');
      expect(state().count).toBe('1 / 4');
      p.hold(false);
      expect(S.panel.holding).toBe(false);
      expect(find('dr-figure').classList.contains('is-holding')).toBe(false);
    });

    it('放開後圖回到目前顯示的頁', async () => {
      p.hold(true);
      await ok('a');
      p.hold(false);
      expect(find('dr-img').getAttribute('src')).toBe('/assets/x/b.png');
      expect(S.panel.holding).toBe(false);
    });

    it('預覽解碼失敗：只收掉按住，不丟掉待翻的頁', async () => {
      p.go(1); // 想看第 3 頁，等待中
      p.hold(true);
      await bad('a');
      expect(S.panel.holding).toBe(false);
      expect(find('dr-figure').classList.contains('is-holding')).toBe(false);
      expect(state().fail).toBe('');
      await ok('c');
      expect(state()).toMatchObject(SHOWN('c', 3));
    });
  });
});
