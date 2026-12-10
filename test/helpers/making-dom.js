// 水晶球製作紀錄面板的測試用假 DOM：只做 features/devroom-making.js 畫三屏用得到的部分，
// 讓測試看「畫出來的字與 class」，不用去讀原始碼。
import { expect, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import { openMakingPanel } from '../../public/js/game/features/devroom-making.js';
import { dicts } from './content.js';

class El {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase(); this.className = ''; this.children = []; this.dataset = {}; this.style = { setProperty() {} }; this.attrs = {}; this.listeners = {}; this._t = '';
    this.classList = { add: (c) => { this.className = `${this.className} ${c}`.trim(); }, toggle: () => {} };
  }
  get textContent() { return this._t + this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
  set textContent(v) { this.children = []; this._t = String(v); }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = [...nodes]; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  closest() { return null; }
  focus() {}
}
/**
 * 用真的 i18n 打開面板、翻到第 `start` 屏，回傳那一屏畫出來的字，以及程式要過的字典鍵。
 * @param {object} content 面板讀的內容（making、devroom.making）
 */
export function renderScreen(content, start, lang = 'zh-TW') {
  const i18n = createI18n(dicts, lang);
  const keys = new Set();
  let panel = null;
  const ctx = {
    content, i18n, t: (key, vars) => { keys.add(key); return i18n.t(key, vars); }, reduced: () => false,
    sheet: { showPanel: (opts) => { panel = opts; }, dismiss() {}, kind: 'devroom-making' },
  };
  const savedDoc = globalThis.document;
  globalThis.document = /** @type {any} */ ({ createElement: (tag) => new El(tag) });
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('removeEventListener', () => {});
  try {
    expect(openMakingPanel(ctx, { start })).toBe(true);
    const page = panel.nodes[0].children.find((c) => c.className === 'dm-page');
    const text = page.textContent;
    const classes = new Set();
    const walk = (n) => { if (typeof n === 'string') return; n.className.split(' ').forEach((c) => c && classes.add(c)); n.children.forEach(walk); };
    walk(page);
    panel.onClose(); // 面板收掉，下一次從頭開始
    return { text, keys, classes };
  } finally {
    globalThis.document = savedDoc;
    vi.unstubAllGlobals();
  }
}

