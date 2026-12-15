// @ts-check
// 標題畫面的監聽只在標題畫面掛著：
// - 進了遊戲：Esc 關面板的 window 監聽拆掉，回饋入口的到期計時器、visibilitychange 監聽停掉；
// - 回到標題（show）再掛回來，掛一次就好；來回很多次也不會越積越多；
// - 進場出錯（標題還在）：照樣掛著。
import { readFileSync } from 'node:fs';
import { defaultTreeAdapter, parse } from 'parse5';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import { emptySave } from '../../public/js/game/save.js';
import { createTitle } from '../../public/js/ui/title.js';
import { dicts } from '../helpers/content.js';
import { fakeDocument } from '../helpers/dom-tree.js';

const page = parse(readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8'));

/** 從實際入口頁取出元素與屬性，交給假的 DOM。 @param {any} source @param {any} parent */
function mount(source, parent) {
  for (const node of source.childNodes.filter(defaultTreeAdapter.isElementNode)) {
    const element = document.createElement(node.tagName);
    for (const { name, value } of node.attrs) element.setAttribute(name, value);
    element.id = element.getAttribute('id') ?? '';
    element.className = element.getAttribute('class') ?? '';
    element.hidden = element.hasAttribute('hidden');
    element.dataset.lang = element.getAttribute('data-lang') ?? '';
    parent.append(element);
    mount(node, element);
  }
}

/** 回饋入口開著的設定（截止在很久以後）。 */
const feedback = { forms: { 'zh-TW': 'abc123', en: 'def456' }, closesAt: '2099-12-31T23:59:00+08:00' };

/** @param {(fresh: boolean) => Promise<void>} onEnter */
async function setup(onEnter) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const doc = fakeDocument();
  const docListeners = new Set();
  Object.assign(doc, {
    addEventListener: (/** @type {string} */ _type, /** @type {unknown} */ fn) => docListeners.add(fn),
    removeEventListener: (/** @type {string} */ _type, /** @type {unknown} */ fn) => docListeners.delete(fn),
  });
  vi.stubGlobal('document', doc);
  const keydown = new Set();
  vi.stubGlobal('addEventListener', (/** @type {string} */ type, /** @type {unknown} */ fn) => { if (type === 'keydown') keydown.add(fn); });
  vi.stubGlobal('removeEventListener', (/** @type {string} */ type, /** @type {unknown} */ fn) => { if (type === 'keydown') keydown.delete(fn); });
  mount(page, doc.body);
  Object.assign(doc, { documentElement: doc.querySelector('html'), querySelectorAll: doc.body.querySelectorAll });
  const i18n = createI18n(dicts, 'zh-TW');
  const sprites = Promise.resolve(null);
  const sheet = { isOpen: false, dismiss: vi.fn() };
  const title = createTitle({
    i18n, dicts, sprites, store: { get: () => emptySave(), set: vi.fn() },
    onEnter: async (fresh) => {
      await onEnter(fresh);
      doc.getElementById('title').hidden = true; // 跟 main.js 一樣：進場時藏起標題
    },
    game: { ctx: { content: { credits: { feedback } }, sheet }, renderText: vi.fn(), renderSaveNotice: vi.fn() },
  });
  await sprites;
  title.render();
  /** 現在掛著的：[window keydown, document 監聽, 計時器]。 */
  const counts = () => [keydown.size, docListeners.size, vi.getTimerCount()];
  return { doc, title, sheet, keydown, counts };
}

/** 等 Promise 鏈跑完。 */
const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('標題畫面的監聽：進遊戲拆掉、回標題掛回來', () => {
  it('標題上 Esc 關得掉面板；進遊戲之後拆掉；回標題（show）再掛回來', async () => {
    const { doc, title, sheet, keydown, counts } = await setup(async () => {});
    const link = doc.getElementById('title-feedback');
    expect(link.hidden).toBe(false); // 回饋入口開著：有到期計時器與 visibilitychange
    expect(counts()).toEqual([1, 1, 1]);
    sheet.isOpen = true;
    for (const fn of keydown) fn({ code: 'Escape', preventDefault() {} });
    expect(sheet.dismiss).toHaveBeenCalledOnce();

    doc.getElementById('btn-start').click();
    await settle();
    expect(counts()).toEqual([0, 0, 0]);

    title.show();
    expect(counts()).toEqual([1, 1, 1]);
    for (const fn of keydown) fn({ code: 'Escape', preventDefault() {} });
    expect(sheet.dismiss).toHaveBeenCalledTimes(2);
  });

  it('進遊戲、回標題來回 20 次：監聽與計時器的數量不會變多', async () => {
    const { doc, title, counts } = await setup(async () => {});
    for (let i = 0; i < 20; i++) {
      doc.getElementById(i % 2 ? 'btn-continue' : 'btn-start').click();
      await settle();
      expect(counts()).toEqual([0, 0, 0]);
      title.show();
      expect(counts()).toEqual([1, 1, 1]);
    }
  });

  it('進場出錯（標題還在）：Esc 監聽與回饋入口照樣掛著，只有一份', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { doc, counts } = await setup(async () => { throw new Error('boom'); });
    doc.getElementById('btn-start').click();
    await settle();
    expect(doc.getElementById('title').hidden).toBe(false);
    expect(counts()).toEqual([1, 1, 1]);
  });
});
