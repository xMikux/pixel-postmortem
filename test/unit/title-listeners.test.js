// @ts-check
// 標題畫面的監聽只在標題畫面掛著：
// - 進了遊戲：Esc 關面板的 window 監聽拆掉，回饋入口的到期計時器、visibilitychange 監聽停掉；
// - 回到標題（show）再掛回來，掛一次就好；來回很多次也不會越積越多；
// - 進場出錯（標題還在）：照樣掛著。
// 暱稱：打字時只換預覽，離開欄位、按開始或繼續、分頁切到背景或關掉時才存；切背景與關掉的監聽也只在標題畫面掛著。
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

/**
 * @param {(fresh: boolean) => Promise<void>} onEnter
 * @param {{ get: () => any, set: (save: any) => void }} [store] 預設是空的存檔、寫了也不留
 */
async function setup(onEnter, store = { get: () => emptySave(), set: vi.fn() }) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const doc = fakeDocument();
  const docListeners = new Set();
  Object.assign(doc, {
    addEventListener: (/** @type {string} */ _type, /** @type {unknown} */ fn) => docListeners.add(fn),
    removeEventListener: (/** @type {string} */ _type, /** @type {unknown} */ fn) => docListeners.delete(fn),
  });
  vi.stubGlobal('document', doc);
  const keydown = new Set();
  /** @type {Set<() => void>} */
  const pagehide = new Set();
  /** @param {string} type */
  const windowListeners = (type) => (type === 'keydown' ? keydown : type === 'pagehide' ? pagehide : null);
  vi.stubGlobal('addEventListener', (/** @type {string} */ type, /** @type {any} */ fn) => { windowListeners(type)?.add(fn); });
  vi.stubGlobal('removeEventListener', (/** @type {string} */ type, /** @type {any} */ fn) => { windowListeners(type)?.delete(fn); });
  mount(page, doc.body);
  Object.assign(doc, { documentElement: doc.querySelector('html'), querySelectorAll: doc.body.querySelectorAll });
  const i18n = createI18n(dicts, 'zh-TW');
  const sprites = Promise.resolve(null);
  const sheet = { isOpen: false, dismiss: vi.fn() };
  const title = createTitle({
    i18n, dicts, sprites, store,
    onEnter: async (fresh) => {
      await onEnter(fresh);
      doc.getElementById('title').hidden = true; // 跟 main.js 一樣：進場時藏起標題
    },
    game: { ctx: { content: { credits: { feedback } }, sheet }, renderText: vi.fn(), renderSaveNotice: vi.fn() },
  });
  await sprites;
  title.render();
  /** 現在掛著的：[window keydown, document 監聽（回饋入口與暱稱各一個）, 計時器]。 */
  const counts = () => [keydown.size, docListeners.size, vi.getTimerCount()];
  return { doc, title, sheet, keydown, pagehide, docListeners, counts };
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
    expect(counts()).toEqual([1, 2, 1]);
    sheet.isOpen = true;
    for (const fn of keydown) fn({ code: 'Escape', preventDefault() {} });
    expect(sheet.dismiss).toHaveBeenCalledOnce();

    doc.getElementById('btn-start').click();
    await settle();
    expect(counts()).toEqual([0, 0, 0]);

    title.show();
    expect(counts()).toEqual([1, 2, 1]);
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
      expect(counts()).toEqual([1, 2, 1]);
    }
  });

  it('進場出錯（標題還在）：Esc 監聽與回饋入口照樣掛著，只有一份', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { doc, counts } = await setup(async () => { throw new Error('boom'); });
    doc.getElementById('btn-start').click();
    await settle();
    expect(doc.getElementById('title').hidden).toBe(false);
    expect(counts()).toEqual([1, 2, 1]);
  });
});

/** 記得住的存檔，數寫了幾次。 @param {Partial<ReturnType<typeof emptySave>>} [patch] */
function memoryStore(patch = {}) {
  let save = { ...emptySave(), ...patch };
  const set = vi.fn((/** @type {any} */ next) => { save = next; });
  return { get: () => save, set };
}

/** 在暱稱欄位打字：一個字一個 input 事件。 @param {any} field @param {string} text */
function type(field, text) {
  for (const ch of text) {
    field.value += ch;
    field.fire('input');
  }
}

describe('標題畫面的暱稱：打字不存，離開欄位或送出才存', () => {
  it('打字時一次都不寫；離開欄位寫一次，change 與 blur 連著來也只寫一次', async () => {
    const store = memoryStore();
    const { doc } = await setup(async () => {}, store);
    const field = doc.getElementById('nickname');
    type(field, '小明abc');
    expect(store.set).not.toHaveBeenCalled();
    field.fire('change');
    field.fire('blur');
    expect(store.set).toHaveBeenCalledOnce();
    expect(store.get().name).toBe('小明abc');
    field.fire('blur'); // 沒再改：不寫
    expect(store.set).toHaveBeenCalledOnce();
  });

  it('預覽跟著欄位裡正在打的字換（還沒存）：打出小龍的名字就換成小龍，刪掉一個字換回來', async () => {
    const store = memoryStore();
    const { doc } = await setup(async () => {}, store);
    const field = doc.getElementById('nickname');
    const note = doc.getElementById('nickname-note');
    expect(note.classList.contains('is-dragon')).toBe(false);
    type(field, 'Efina');
    expect(note.classList.contains('is-dragon')).toBe(true);
    expect(store.set).not.toHaveBeenCalled();
    field.value = 'Efin';
    field.fire('input');
    expect(note.classList.contains('is-dragon')).toBe(false);
    expect(store.set).not.toHaveBeenCalled();
  });

  it('焦點還在欄位就按開始：進場之前先存好', async () => {
    const store = memoryStore();
    /** @type {string[]} */
    const seen = [];
    const { doc } = await setup(async () => { seen.push(store.get().name); }, store);
    type(doc.getElementById('nickname'), '阿龍');
    doc.getElementById('btn-start').click();
    await settle();
    expect(seen).toEqual(['阿龍']);
    expect(store.set).toHaveBeenCalledOnce();
  });

  it('存進去的是整理過的暱稱；整理完跟存檔一樣就不寫', async () => {
    const store = memoryStore({ name: '小明' });
    const { doc } = await setup(async () => {}, store);
    const field = doc.getElementById('nickname');
    expect(field.value).toBe('小明');
    type(field, '  ');
    field.fire('blur');
    expect(store.set).not.toHaveBeenCalled();
  });

  it('打到一半分頁切到背景或關掉（欄位沒有失焦）：存一次；回到前景不寫', async () => {
    const store = memoryStore();
    const { doc, pagehide, docListeners } = await setup(async () => {}, store);
    const field = doc.getElementById('nickname');
    const visibility = () => { for (const fn of docListeners) fn(); };
    type(field, 'Ab');
    visibility(); // 還看得到：不寫
    expect(store.set).not.toHaveBeenCalled();
    doc.visibilityState = 'hidden';
    visibility();
    for (const fn of pagehide) fn();
    expect(store.set).toHaveBeenCalledOnce();
    expect(store.get().name).toBe('Ab');
    doc.visibilityState = 'visible';
    visibility();
    type(field, 'c');
    expect(pagehide.size).toBe(1);
    for (const fn of pagehide) fn(); // 只有 pagehide 到（關分頁時兩個事件的順序不一定）
    expect(store.get().name).toBe('Abc');
    expect(store.set).toHaveBeenCalledTimes(2);
  });

  it('進了遊戲之後不再看切背景與關分頁（遊戲裡的存檔由遊戲自己負責）；回標題再掛回來', async () => {
    const store = memoryStore();
    const { doc, title, pagehide } = await setup(async () => {}, store);
    expect(pagehide.size).toBe(1);
    doc.getElementById('btn-start').click();
    await settle();
    expect(pagehide.size).toBe(0);
    title.show();
    expect(pagehide.size).toBe(1);
  });
});
