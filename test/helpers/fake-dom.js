// @ts-check
// 測試用的很小的假 DOM 元素：只做面板與設定段落用得到的部分（建立節點、加子節點、屬性、事件、找節點）。
// textContent 讀的時候把自己的字與子節點的字接起來；寫的時候跟真的 DOM 一樣清掉子節點。

export class FakeElement {
  /** @param {string} [tag] */
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase();
    this.id = '';
    this.className = '';
    this.value = '';
    /** @type {(FakeElement | string)[]} */
    this.children = [];
    /** @type {Record<string, string>} */
    this.dataset = {};
    this.style = { setProperty() {} };
    /** @type {Record<string, string>} */
    this.attrs = {};
    /** @type {Record<string, ((event: any) => void)[]>} */
    this.listeners = {};
    this._t = '';
    this.classList = {
      /** @param {string} c */
      add: (c) => { this.className = `${this.className} ${c}`.trim(); },
      toggle: () => {},
    };
  }

  /** @returns {string} */
  get textContent() { return this._t + this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
  set textContent(v) { this.children = []; this._t = String(v); }

  /** @param {...(FakeElement | string)} nodes */
  append(...nodes) { this.children.push(...nodes); }
  /** @param {...(FakeElement | string)} nodes */
  replaceChildren(...nodes) { this.children = [...nodes]; }
  /** @param {string} k @param {unknown} v */
  setAttribute(k, v) { this.attrs[k] = String(v); }
  /** @param {string} type @param {(event: any) => void} fn */
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  /** 照順序叫這個事件的處理函式。 @param {string} type @param {object} [event] */
  fire(type, event = {}) { for (const fn of this.listeners[type] ?? []) fn(event); }
  /**
   * 自己或子孫裡第一個符合的節點（深度優先）。
   * @param {(node: FakeElement) => boolean} pred
   * @returns {FakeElement | null}
   */
  find(pred) {
    if (pred(this)) return this;
    for (const child of this.children) {
      const hit = typeof child === 'string' ? null : child.find(pred);
      if (hit) return hit;
    }
    return null;
  }
  closest() { return null; }
  focus() {}
}

/** 只會建立 FakeElement 的假 document。 */
export function fakeElementDocument() {
  return { createElement: (/** @type {string} */ tag) => new FakeElement(tag) };
}
