// 介面測試共用的假頁面：測試環境是 node（沒有 DOM），這裡用一個很小的假 DOM 只模擬用得到的部分，
// 每個測試前搭出 index.html 裡用得到的骨架（標題、HUD、對話框、面板）。
import { afterEach, beforeEach, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import { dicts } from './content.js';
import { fakeDocument } from './dom-tree.js';

export const fakeDoc = fakeDocument();

export class FakeElement {
  constructor(tag = 'div') {
    return fakeDoc.createElement(tag);
  }
  static [Symbol.hasInstance](node) { return node?.raw?.doc === fakeDoc; }
}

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
  add(app, 'canvas', 'game').rect = { left: 0, top: 60, width: 400, height: 720 };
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
