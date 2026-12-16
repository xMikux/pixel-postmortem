// @ts-check
// 樣式表分段載入：一開始就要的寫成 <link>（發行版合成一張），其他的在 index.html 用 <meta name="stylesheet"> 標位置與時機，
// 要用時才載（engine/dom.js 的 ensureStylesheet／ensureStylesheets／whenStyled；場景的在 game/travel.js 的 loadSceneStyles／loadSceneAssets）。
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'parse5';
import {
  ensureStylesheet, ensureStylesheets, STYLE_WAIT_MS, stylesheetsPending, supersedePanels, whenStyled,
} from '../../public/js/engine/dom.js';
import { loadSceneAssets, loadSceneStyles } from '../../public/js/game/travel.js';
import { content as gameContent } from '../helpers/content.js';

/**
 * 夠用的假 document：head 裡的節點照順序排，<link> 可以手動觸發 load／error。
 * @typedef {{ tag: string, rel?: string, href?: string, sheet?: object | null, attrs: Record<string, string>,
 *   listeners: Record<string, Set<() => void>>, fire: (type: 'load' | 'error') => void,
 *   addEventListener: (type: string, fn: () => void) => void, removeEventListener: (type: string, fn: () => void) => void,
 *   getAttribute: (name: string) => string | null, after: (node: any) => void, remove: () => void }} FakeNode
 * @param {[href: string, when?: string][]} [marks] 入口頁的標記
 */
function fakeDoc(marks = []) {
  /** @type {FakeNode[]} */
  const head = [];
  /** @param {string} tag @param {Record<string, string>} [attrs] @returns {FakeNode} */
  const node = (tag, attrs = {}) => {
    /** @type {FakeNode} */
    const self = {
      tag, attrs, sheet: null, listeners: { load: new Set(), error: new Set() },
      fire(type) {
        if (type === 'load') self.sheet = {};
        for (const fn of [...self.listeners[type]]) fn();
      },
      addEventListener: (type, fn) => self.listeners[type].add(fn),
      removeEventListener: (type, fn) => self.listeners[type].delete(fn),
      getAttribute: (name) => self.attrs[name] ?? null,
      after: (other) => head.splice(head.indexOf(self) + 1, 0, other),
      remove: () => { if (head.includes(self)) head.splice(head.indexOf(self), 1); },
    };
    return self;
  };
  for (const [href, when] of marks) head.push(node('meta', { name: 'stylesheet', content: href, ...(when ? { 'data-when': when } : {}) }));
  const doc = {
    head: { append: (/** @type {FakeNode} */ link) => head.push(link) },
    createElement: (/** @type {string} */ tag) => node(tag),
    /** @param {string} sel */
    querySelector(sel) {
      const link = /^link\[href="(.+)"\]$/.exec(sel);
      if (link) return head.find((n) => n.tag === 'link' && n.href === link[1]) ?? null;
      const mark = /^meta\[name="stylesheet"\]\[content="(.+)"\]$/.exec(sel);
      if (mark) return head.find((n) => n.tag === 'meta' && n.attrs.content === mark[1]) ?? null;
      throw new Error(`沒想到的選擇器 ${sel}`);
    },
    /** @param {string} sel */
    querySelectorAll(sel) {
      if (sel !== 'meta[name="stylesheet"][data-when]') throw new Error(`沒想到的選擇器 ${sel}`);
      return head.filter((n) => n.tag === 'meta' && 'data-when' in n.attrs);
    },
  };
  /** @param {string} href */
  const linkOf = (href) => /** @type {FakeNode} */ (head.find((n) => n.tag === 'link' && n.href === href));
  return { doc: /** @type {Document} */ (/** @type {unknown} */ (doc)), head, linkOf, links: () => head.filter((n) => n.tag === 'link').map((n) => n.href) };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ensureStylesheet：載好了才算', () => {
  it('回傳的 Promise 等 <link> 的 load 才完成；同一個網址只加一次、拿到同一個 Promise', async () => {
    const { doc, links, linkOf } = fakeDoc();
    const first = ensureStylesheet('/css/a.css', doc);
    const again = ensureStylesheet('/css/a.css', doc);
    expect(again).toBe(first);
    expect(links()).toEqual(['/css/a.css']);
    expect(linkOf('/css/a.css').rel).toBe('stylesheet');
    let done = false;
    void first.then(() => { done = true; });
    await Promise.resolve();
    expect(done).toBe(false);
    expect(stylesheetsPending(doc)).toBe(true);
    linkOf('/css/a.css').fire('load');
    await expect(first).resolves.toBe(true);
    expect(stylesheetsPending(doc)).toBe(false);
    await expect(ensureStylesheet('/css/a.css', doc)).resolves.toBe(true); // 載好之後再要：馬上是 true，不會再加
    expect(links()).toEqual(['/css/a.css']);
  });

  it('<link> 接在自己的標記後面：不管哪張先載，樣式表的先後都跟標記的順序一樣；沒有標記的接在 head 最後', () => {
    const { doc, head } = fakeDoc([['/css/a.css', 'game'], ['/css/b.css', 'scene:x'], ['/css/c.css', 'game']]);
    void ensureStylesheet('/css/c.css', doc);
    void ensureStylesheet('/css/other.css', doc);
    void ensureStylesheet('/css/a.css', doc);
    void ensureStylesheet('/css/b.css', doc);
    expect(head.filter((n) => n.tag === 'link').map((n) => n.href)).toEqual(['/css/a.css', '/css/b.css', '/css/c.css', '/css/other.css']);
    expect(head.map((n) => n.tag)).toEqual(['meta', 'link', 'meta', 'link', 'meta', 'link', 'link']);
  });

  it('HTML 裡本來就有、已經載好的 <link>（有 sheet）：不再加，馬上是 true', async () => {
    const { doc, head, links } = fakeDoc();
    const link = /** @type {any} */ (doc.createElement('link'));
    Object.assign(link, { rel: 'stylesheet', href: '/css/core.css', sheet: {} });
    head.push(link);
    await expect(ensureStylesheet('/css/core.css', doc)).resolves.toBe(true);
    expect(links()).toEqual(['/css/core.css']);
    expect(stylesheetsPending(doc)).toBe(false);
  });

  it('載不到：結果是 false（不 reject）、主控台說一次、壞掉的 <link> 拿掉；下次再要會重新載，不會一直壞著', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { doc, links, linkOf } = fakeDoc([['/css/room.css', 'scene:x']]);
    const first = ensureStylesheet('/css/room.css', doc);
    linkOf('/css/room.css').fire('error');
    await expect(first).resolves.toBe(false);
    expect(links()).toEqual([]);
    expect(stylesheetsPending(doc)).toBe(false);
    const second = ensureStylesheet('/css/room.css', doc);
    expect(second).not.toBe(first);
    expect(links()).toEqual(['/css/room.css']);
    linkOf('/css/room.css').fire('error');
    await expect(second).resolves.toBe(false);
    expect(warn).toHaveBeenCalledTimes(1); // 同一張只說一次
    expect(String(warn.mock.calls[0][0])).toContain('/css/room.css');
    const third = ensureStylesheet('/css/room.css', doc);
    linkOf('/css/room.css').fire('load');
    await expect(third).resolves.toBe(true);
  });

  it('等超過 STYLE_WAIT_MS：先回 false 讓等的人往下走，<link> 留著；之後再問不用重等，晚到了之後再問就是 true', async () => {
    const { doc, links, linkOf } = fakeDoc();
    const slow = ensureStylesheet('/css/slow.css', doc);
    await vi.advanceTimersByTimeAsync(STYLE_WAIT_MS);
    await expect(slow).resolves.toBe(false);
    expect(links()).toEqual(['/css/slow.css']);
    expect(stylesheetsPending(doc)).toBe(true); // 還在載
    await expect(ensureStylesheet('/css/slow.css', doc)).resolves.toBe(false); // 馬上回，不再等一輪
    linkOf('/css/slow.css').fire('load');
    await expect(ensureStylesheet('/css/slow.css', doc)).resolves.toBe(true);
    expect(links()).toEqual(['/css/slow.css']);
    expect(stylesheetsPending(doc)).toBe(false);
  });

  it('等超過時間之後才失敗：壞掉的 <link> 照樣拿掉，下次再要會重新載', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { doc, links, linkOf } = fakeDoc();
    const slow = ensureStylesheet('/css/slow.css', doc);
    await vi.advanceTimersByTimeAsync(STYLE_WAIT_MS);
    await expect(slow).resolves.toBe(false);
    linkOf('/css/slow.css').fire('error');
    expect(links()).toEqual([]);
    expect(stylesheetsPending(doc)).toBe(false);
    const again = ensureStylesheet('/css/slow.css', doc);
    expect(links()).toEqual(['/css/slow.css']);
    linkOf('/css/slow.css').fire('load');
    await expect(again).resolves.toBe(true);
  });

  it('不容錯：缺 querySelector、缺 head、<link> 掛不了監聽都同步拋錯（不是沒人接的 rejected Promise）', () => {
    expect(() => ensureStylesheet('/css/x.css', /** @type {any} */ ({}))).toThrow(TypeError);
    const noHead = /** @type {any} */ ({ querySelector: () => null, createElement: () => ({}) });
    expect(() => ensureStylesheet('/css/x.css', noHead)).toThrow(TypeError);
    const bareLink = /** @type {any} */ ({ querySelector: () => null, createElement: () => ({}), head: { append: () => {} } });
    expect(() => ensureStylesheet('/css/x.css', bareLink)).toThrow(TypeError);
  });
});

describe('ensureStylesheets／whenStyled：照入口頁標的時機載', () => {
  const marks = /** @type {[string, string][]} */ ([
    ['/css/hud.css', 'game'], ['/css/map.css', 'travel'], ['/css/review.css', 'scene:causes scene:defend'], ['/css/toast.css', 'game'],
  ]);

  it('只載標了這些時機的；全部載好之後回傳 null（呼叫端不用等）', async () => {
    const { doc, links, linkOf } = fakeDoc(marks);
    const waiting = ensureStylesheets(['game'], doc);
    expect(links()).toEqual(['/css/hud.css', '/css/toast.css']);
    linkOf('/css/hud.css').fire('load');
    linkOf('/css/toast.css').fire('load');
    await expect(waiting).resolves.toBeUndefined();
    expect(ensureStylesheets(['game'], doc)).toBeNull();
    void ensureStylesheets(['scene:defend', 'travel'], doc);
    expect(links()).toEqual(['/css/hud.css', '/css/map.css', '/css/review.css', '/css/toast.css']);
    expect(ensureStylesheets(['scene:lobby'], doc)).toBeNull(); // 沒有標這個場景的樣式表
  });

  it('有一張載不到：等的人照樣往下走（不 reject），下次同一個時機會再試那一張', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { doc, links, linkOf } = fakeDoc(marks);
    const waiting = ensureStylesheets(['game'], doc);
    linkOf('/css/hud.css').fire('load');
    linkOf('/css/toast.css').fire('error');
    await expect(waiting).resolves.toBeUndefined();
    expect(links()).toEqual(['/css/hud.css']);
    const again = ensureStylesheets(['game'], doc);
    expect(again).not.toBeNull();
    expect(links()).toEqual(['/css/hud.css', '/css/toast.css']);
  });

  it('whenStyled：樣式表還沒到就等到了才顯示；已經到了就同步顯示；沒有 document 直接顯示', async () => {
    const show = vi.fn();
    whenStyled(['game'], show); // 沒有 document（測試環境）
    expect(show).toHaveBeenCalledTimes(1);
    const { doc, linkOf } = fakeDoc(marks);
    vi.stubGlobal('document', doc);
    whenStyled(['game'], show);
    expect(show).toHaveBeenCalledTimes(1);
    linkOf('/css/hud.css').fire('load');
    await Promise.resolve();
    expect(show).toHaveBeenCalledTimes(1); // 還差一張
    linkOf('/css/toast.css').fire('load');
    await vi.advanceTimersByTimeAsync(0);
    expect(show).toHaveBeenCalledTimes(2);
    whenStyled(['game'], show);
    expect(show).toHaveBeenCalledTimes(3); // 都到了：同步
  });

  it('面板請求亂序：等樣式表的舊請求，在較新的面板已經打開之後不再顯示（只認最新的那一個）', async () => {
    const { doc, linkOf } = fakeDoc(marks);
    vi.stubGlobal('document', doc);
    const achievements = vi.fn();
    const settings = vi.fn();
    whenStyled(['game'], achievements); // 冷啟動點成就：遊戲的樣式表還沒到
    whenStyled([], settings); // 改點設定：不用等，馬上打開
    expect(settings).toHaveBeenCalledTimes(1);
    linkOf('/css/hud.css').fire('load');
    linkOf('/css/toast.css').fire('load');
    await vi.advanceTimersByTimeAsync(0);
    expect(achievements).not.toHaveBeenCalled();
  });

  it('不經 whenStyled 打開的面板（sheet.js 的 open 呼叫 supersedePanels）、離開標題也讓舊請求作廢；最新的照樣顯示', async () => {
    const { doc, linkOf } = fakeDoc(marks);
    vi.stubGlobal('document', doc);
    const stale = vi.fn();
    const latest = vi.fn();
    whenStyled(['game'], stale);
    supersedePanels();
    whenStyled(['game'], latest);
    linkOf('/css/hud.css').fire('load');
    linkOf('/css/toast.css').fire('load');
    await vi.advanceTimersByTimeAsync(0);
    expect(stale).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);
  });
});

describe('場景的樣式表：進場景前跟圖一起等（game/travel.js）', () => {
  const content = /** @type {any} */ ({ scenes: { causes: { objects: [] }, lobby: { objects: [] } } });
  const marks = /** @type {[string, string][]} */ ([['/css/map.css', 'travel'], ['/css/review.css', 'scene:causes scene:defend']]);

  it('沒有 document、或 document 不完整（測試的假 DOM）：不等', () => {
    expect(loadSceneStyles('causes')).toBeNull();
    vi.stubGlobal('document', { getElementById: () => null });
    expect(loadSceneStyles('causes', ['travel'])).toBeNull();
    expect(loadSceneAssets(content, null, 'causes', { styles: ['travel'] })).toBeNull();
  });

  it('loadSceneStyles：載這個場景標的樣式表與額外的時機；都載好了回傳 null', async () => {
    const { doc, links, linkOf } = fakeDoc(marks);
    vi.stubGlobal('document', doc);
    expect(loadSceneStyles('lobby')).toBeNull();
    const waiting = loadSceneStyles('causes', ['travel']);
    expect(links()).toEqual(['/css/map.css', '/css/review.css']);
    linkOf('/css/map.css').fire('load');
    linkOf('/css/review.css').fire('load');
    await expect(waiting).resolves.toBeUndefined();
    expect(loadSceneStyles('causes', ['travel'])).toBeNull();
  });

  it('loadSceneAssets：圖已經到齊也要等樣式表；樣式表到了才完成，之後回傳 null', async () => {
    const { doc, linkOf } = fakeDoc(marks);
    vi.stubGlobal('document', doc);
    let done = false;
    const waiting = loadSceneAssets(content, null, 'causes');
    expect(waiting).not.toBeNull();
    void waiting?.then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(50);
    expect(done).toBe(false);
    linkOf('/css/review.css').fire('load');
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(true);
    expect(loadSceneAssets(content, null, 'causes')).toBeNull();
  });

  it('loadSceneAssets：樣式表一直沒到，最多等 limit 毫秒就放行（不會卡在過場）；等久了會叫 onSlow，完成時收掉', async () => {
    const { doc } = fakeDoc(marks);
    vi.stubGlobal('document', doc);
    const hide = vi.fn();
    const onSlow = vi.fn(() => hide);
    let done = false;
    void loadSceneAssets(content, null, 'causes', { limit: 3000, onSlow })?.then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(2999);
    expect(done).toBe(false);
    expect(onSlow).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
    expect(hide).toHaveBeenCalledTimes(1);
  });
});

describe('入口頁（public/index.html）怎麼列樣式表', () => {
  const html = readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');
  /** @type {any[]} */
  const headNodes = [];
  (function walk(/** @type {any} */ n) {
    if (n.nodeName === 'head') headNodes.push(...n.childNodes.filter((/** @type {any} */ c) => c.attrs));
    else for (const child of n.childNodes ?? []) walk(child);
  })(parse(html));
  /** @param {any} n @param {string} name */
  const attr = (n, name) => n.attrs.find((/** @type {any} */ a) => a.name === name)?.value;
  const links = headNodes.filter((n) => n.nodeName === 'link' && attr(n, 'rel') === 'stylesheet').map((n) => attr(n, 'href'));
  const marks = headNodes.filter((n) => n.nodeName === 'meta' && attr(n, 'name') === 'stylesheet');

  it('一開始就要的只有五張，其他的都是標記（不擋第一次繪製）；標記都排在 <link> 後面', () => {
    expect(links).toEqual(['/css/tokens.css', '/css/game.css', '/css/version.css', '/css/fx.css', '/css/music.css']);
    const lastLink = headNodes.findLastIndex((n) => n.nodeName === 'link' && attr(n, 'rel') === 'stylesheet');
    const firstMark = headNodes.findIndex((n) => n.nodeName === 'meta' && attr(n, 'name') === 'stylesheet');
    expect(firstMark).toBeGreaterThan(lastLink);
  });

  it('標記的順序就是樣式表的層疊順序（跟原本全部寫成 <link>、功能模組再接在後面時一樣）', () => {
    expect(marks.map((n) => attr(n, 'content'))).toEqual([
      '/css/art.css', '/css/intro.css', '/css/travelmap.css', '/css/plaza.css', '/css/review.css', '/css/event1208.css',
      '/css/devroom-making.css', '/css/devroom.css', '/css/achicons.css', '/css/eggs.css', '/css/collection.css', '/css/mobilehints.css',
    ]);
  });

  it('public/css 的每一張不是 <link> 就是標記，沒有漏掉的、沒有重複的', () => {
    const files = readdirSync(new URL('../../public/css/', import.meta.url)).filter((f) => f.endsWith('.css')).map((f) => `/css/${f}`);
    const listed = [...links, ...marks.map((n) => attr(n, 'content'))];
    expect([...listed].sort()).toEqual([...files].sort());
    expect(new Set(listed).size).toBe(listed.length);
  });

  it('每個標記都寫了時機：game、travel 或 scene:<存在的場景 id>', () => {
    for (const mark of marks) {
      const tags = String(attr(mark, 'data-when') ?? '').split(/\s+/).filter(Boolean);
      expect(tags.length, attr(mark, 'content')).toBeGreaterThan(0);
      for (const tag of tags) {
        if (tag === 'game' || tag === 'travel') continue;
        expect(tag, attr(mark, 'content')).toMatch(/^scene:/);
        expect(Object.keys(gameContent.scenes), tag).toContain(tag.slice('scene:'.length));
      }
    }
  });

  it('功能模組不再自己指定樣式表的網址：晚載的都由入口頁的標記列（發行版才能把順序與雜湊檔名對上）', () => {
    const dir = new URL('../../public/js/', import.meta.url);
    const files = /** @type {string[]} */ (readdirSync(dir, { recursive: true })).filter((f) => f.endsWith('.js') && !f.startsWith('tools/'));
    const named = files.filter((f) => /['"`]\/css\/[\w-]+\.css['"`]/.test(readFileSync(new URL(f, dir), 'utf8')));
    expect(named).toEqual([]);
  });
});
