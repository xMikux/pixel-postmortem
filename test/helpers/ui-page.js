// 介面測試共用的假頁面：測試環境是 node（沒有 DOM），這裡用一個很小的假 DOM 只模擬用得到的部分，
// 每個測試前搭出 index.html 裡用得到的骨架（標題、HUD、對話框、面板）。
import { afterEach, beforeEach, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import { dicts } from './content.js';

export class FakeElement {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase();
    this.id = '';
    this.className = '';
    this.hidden = false;
    this.disabled = false;
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.attrs = {};
    this.listeners = {};
    this.style = { setProperty() {} };
    this.focusVisible = false; // 測試用：這次的焦點是不是「用鍵盤移過來的」
    this.scrollTop = 0;
    this._text = '';
  }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this.children = []; this._text = String(v); }
  get isConnected() {
    let node = this;
    while (node.parentNode) node = node.parentNode;
    return node === fakeDoc.body;
  }
  append(...nodes) {
    for (const item of nodes) {
      // 字串是文字節點（append('字') 這種寫法）
      const n = typeof item === 'string' ? { textContent: item, children: [], parentNode: null } : item;
      if (n.parentNode) n.parentNode.children = n.parentNode.children.filter((c) => c !== n);
      n.parentNode = this;
      this.children.push(n);
    }
  }
  replaceChildren(...nodes) {
    for (const c of this.children) c.parentNode = null;
    this.children = [];
    this.append(...nodes);
  }
  before(n) { this.parentNode.append(n); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  emit(type, event) { for (const fn of this.listeners[type] ?? []) fn(event); }
  getBoundingClientRect() { return { left: 0, top: 60, width: 400, height: 720 }; }
  setPointerCapture(id) { this.capture = id; }
  hasPointerCapture(id) { return this.capture === id; }
  releasePointerCapture() { this.capture = undefined; }
  click() { if (!this.disabled) for (const fn of this.listeners.click ?? []) fn({ currentTarget: this, target: this }); }
  focus() { fakeDoc.activeElement = this; }
  blur() { if (fakeDoc.activeElement === this) fakeDoc.activeElement = fakeDoc.body; }
  contains(node) {
    for (let n = node; n; n = n.parentNode) if (n === this) return true;
    return false;
  }
  /** 只支援用到的選擇器：#id、標籤名、以逗號分開的清單 */
  matchesOne(sel) {
    sel = sel.trim();
    if (sel === ':focus-visible') return fakeDoc.activeElement === this && this.focusVisible;
    if (sel.startsWith('#')) return this.id === sel.slice(1);
    if (sel.startsWith('[role="')) return this.attrs.role === sel.slice(7, -2);
    if (sel.startsWith('[contenteditable')) return false;
    if (sel === 'a[href]') return this.tagName === 'A' && 'href' in this;
    return this.tagName === sel.toUpperCase();
  }
  matches(sel) { return sel.split(',').some((s) => this.matchesOne(s)); }
  closest(sel) {
    for (let n = this; n; n = n.parentNode) if (n.matches?.(sel)) return n;
    return null;
  }
  get classList() {
    const self = this;
    return {
      toggle(name, on) {
        const set = new Set(self.className.split(' ').filter(Boolean));
        if (on ?? !set.has(name)) set.add(name); else set.delete(name);
        self.className = [...set].join(' ');
      },
      contains(name) { return self.className.split(' ').includes(name); },
      add(name) { this.toggle(name, true); },
      remove(name) { this.toggle(name, false); },
    };
  }
}

export const fakeDoc = {
  body: new FakeElement('body'),
  activeElement: null,
  /** 分頁看不看得到（測試改它，再 emit('visibilitychange')）。 */
  visibilityState: 'visible',
  /** @type {Record<string, Function[]>} document 上的監聽 */
  listeners: {},
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); },
  removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] ?? []).filter((f) => f !== fn); },
  emit(type, event = {}) { for (const fn of this.listeners[type] ?? []) fn(event); },
  createElement: (tag) => new FakeElement(tag),
  getElementById(id) {
    const walk = (n) => (n.id === id ? n : n.children.map(walk).find(Boolean) ?? null);
    return walk(fakeDoc.body);
  },
};

/** @param {string} tag @param {string} id @param {FakeElement} parent */
export function add(parent, tag, id = '') {
  const node = new FakeElement(tag);
  node.id = id;
  parent.append(node);
  return node;
}

/** 搭出 index.html 裡用得到的骨架。 */
export function buildPage() {
  fakeDoc.body = new FakeElement('body');
  fakeDoc.activeElement = fakeDoc.body;
  fakeDoc.visibilityState = 'visible';
  fakeDoc.listeners = {};
  const title = add(fakeDoc.body, 'section', 'title');
  add(title, 'button', 'btn-settings');
  const app = add(fakeDoc.body, 'div', 'app');
  const tipbar = add(app, 'header', 'tipbar');
  add(tipbar, 'button', 'map-btn');
  add(tipbar, 'button', 'menu-btn');
  add(tipbar, 'button', 'bag-btn');
  add(app, 'canvas', 'game');
  const joystick = add(app, 'div', 'joystick');
  joystick.hidden = true;
  const dialogue = add(app, 'div', 'dialogue');
  dialogue.hidden = true;
  add(dialogue, 'span', 'speaker');
  add(dialogue, 'img', 'portrait');
  add(dialogue, 'p', 'dialogue-text');
  add(dialogue, 'span', 'dialogue-next');
  const dock = add(app, 'footer', 'dock');
  add(dock, 'span', 'dock-focus');
  add(dock, 'button', 'act-btn');
  const sheet = add(fakeDoc.body, 'div', 'sheet');
  sheet.hidden = true;
  const panel = add(sheet, 'section');
  const head = add(panel, 'header');
  add(head, 'h2', 'sheet-title');
  add(head, 'button', 'sheet-close');
  add(panel, 'div', 'sheet-tabs');
  add(panel, 'div', 'sheet-body');
  add(panel, 'footer', 'sheet-foot');
}

/** 每個測試前換上假 document、Element、HTMLElement 並搭好骨架，結束後還原（在測試檔最上層呼叫一次）。 */
export function useFakePage() {
  let saved;
  beforeEach(() => {
    saved = { document: globalThis.document, Element: globalThis.Element, HTMLElement: globalThis.HTMLElement };
    globalThis.document = /** @type {any} */ (fakeDoc);
    globalThis.Element = /** @type {any} */ (FakeElement);
    globalThis.HTMLElement = /** @type {any} */ (FakeElement);
    buildPage();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    globalThis.document = saved.document;
    globalThis.Element = saved.Element;
    globalThis.HTMLElement = saved.HTMLElement;
  });
}

export const zh = () => createI18n(dicts, 'zh-TW');
export const en = () => createI18n(dicts, 'en');
export const $ = (id) => fakeDoc.getElementById(id);
export const footLabels = () => $('sheet-foot').children.map((b) => b.textContent);
