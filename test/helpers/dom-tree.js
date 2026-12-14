// @ts-check
// 測試用的假 DOM，記得住「程式在元素上設定過的每一個屬性」：建元素、文字節點（用字串表示）、子節點、屬性值（attribute）、
// class、data-*、事件監聽、焦點。dump() 把整棵樹轉成一行一個節點的文字，用來比對「同樣的輸入畫出同樣的 DOM」。

/** 元素自己的欄位（其餘屬性都放在 props）。 */
class Raw {
  /** @param {string} tag @param {FakeDoc} doc */
  constructor(tag, doc) {
    this.doc = doc;
    this.tagName = tag.toUpperCase();
    /** @type {(any | string)[]} */
    this.childNodes = [];
    /** @type {Record<string, string>} */
    this.attrs = {};
    /** @type {Record<string, string>} */
    this.dataset = {};
    /** @type {Record<string, Function[]>} */
    this.listeners = {};
    /** @type {Record<string, any>} */
    this.props = {};
    /** @type {any} */
    this.parentNode = null;
    this.style = { setProperty() {} };
  }
}

/** @typedef {ReturnType<typeof fakeDocument>} FakeDoc */

/** @param {any} node @returns {string} */
const textOf = (node) => (typeof node === 'string' ? node : node.childNodes.map(textOf).join(''));

/** 很小的選擇器：`#id`、`.class`、`[attr="v"]`、`[data-x="v"]`、標籤名，可以接在一起（不支援子孫選擇）。 @param {any} node @param {string} sel */
function matches(node, sel) {
  if (typeof node === 'string') return false;
  if (sel === 'a[href]') return node.tagName === 'A' && node.getAttribute('href') !== null;
  if (sel === 'button:not([disabled])') return node.tagName === 'BUTTON' && !node.disabled;
  for (const [, kind, name, value] of sel.matchAll(/([#.]?)([\w-]+)(?:="([^"]*)"\])?/g)) {
    if (kind === '#' && node.id !== name) return false;
    if (kind === '.' && !String(node.className).split(' ').includes(name)) return false;
    if (kind === '' && value !== undefined) {
      const got = name.startsWith('data-') ? node.dataset[name.slice(5).replace(/-(\w)/g, (/** @type {string} */ _, /** @type {string} */ c) => c.toUpperCase())] : node.getAttribute(name);
      if (got !== value) return false;
    } else if (kind === '' && value === undefined && node.tagName !== name.toUpperCase()) return false;
  }
  return true;
}

/** @param {any} root @returns {any[]} 子孫元素（深度優先，不含自己） */
function descendants(root) {
  return root.childNodes.filter((/** @type {any} */ c) => typeof c !== 'string').flatMap((/** @type {any} */ c) => [c, ...descendants(c)]);
}

/** 假的 document。body 底下的節點算「接在頁面上」。 */
export function fakeDocument() {
  const doc = {
    /** @type {any} */ activeElement: null,
    /** @type {any} */ body: null,
    /** @param {string} tag */
    createElement: (tag) => makeElement(tag, doc),
    /** @param {string} text */
    createTextNode: (text) => String(text),
    /** @param {string} id */
    getElementById: (id) => descendants(doc.body).find((n) => n.id === id) ?? null,
    /** @param {string} sel */
    querySelector: (sel) => descendants(doc.body).find((n) => matches(n, sel)) ?? null,
    /** @type {Record<string, Function[]>} */
    listeners: {},
    /** @param {string} type @param {Function} fn */
    addEventListener(type, fn) { (doc.listeners[type] ??= []).push(fn); },
  };
  doc.body = makeElement('body', doc);
  return doc;
}

/** @param {any} node @param {any} parent */
function adopt(node, parent) {
  if (typeof node === 'string') return node;
  const old = node.parentNode;
  if (old) old.raw.childNodes = old.raw.childNodes.filter((/** @type {any} */ c) => c !== node);
  node.raw.parentNode = parent;
  return node;
}

/** @param {string} tag @param {FakeDoc} doc @returns {any} */
function makeElement(tag, doc) {
  const raw = new Raw(tag, doc);
  /** @type {any} */
  let self;
  const classes = () => String(raw.props.className ?? '').split(/\s+/).filter(Boolean);
  const setClasses = (/** @type {string[]} */ list) => { raw.props.className = list.join(' '); };
  const classList = {
    /** @param {string[]} names */
    add: (...names) => setClasses([...classes(), ...names.filter((c) => !classes().includes(c))]),
    /** @param {string[]} names */
    remove: (...names) => setClasses(classes().filter((c) => !names.includes(c))),
    /** @param {string} c */
    contains: (c) => classes().includes(c),
    /** @param {string} c @param {boolean} [on] */
    toggle(c, on) {
      const want = on ?? !classes().includes(c);
      if (want) classList.add(c); else classList.remove(c);
      return want;
    },
  };
  const api = {
    raw,
    classList,
    /** @param {any[]} nodes */
    append(...nodes) { raw.childNodes.push(...nodes.map((n) => adopt(n, self))); },
    /** @param {any[]} nodes */
    replaceChildren(...nodes) {
      for (const c of raw.childNodes) if (typeof c !== 'string') c.raw.parentNode = null;
      raw.childNodes = [];
      api.append(...nodes);
    },
    /** @param {any} node @param {any} ref */
    insertBefore(node, ref) {
      adopt(node, self);
      const at = ref ? raw.childNodes.indexOf(ref) : -1;
      if (at < 0) raw.childNodes.push(node); else raw.childNodes.splice(at, 0, node);
      return node;
    },
    /** @param {any[]} nodes */
    after(...nodes) {
      const parent = raw.parentNode;
      for (const n of nodes.reverse()) {
        adopt(n, parent);
        parent.raw.childNodes.splice(parent.raw.childNodes.indexOf(self) + 1, 0, n);
      }
    },
    /** @param {any[]} nodes */
    before(...nodes) {
      const parent = raw.parentNode;
      for (const n of nodes) {
        adopt(n, parent);
        parent.raw.childNodes.splice(parent.raw.childNodes.indexOf(self), 0, n);
      }
    },
    remove() { if (raw.parentNode) adopt(self, null); },
    /** @param {string} k @param {unknown} v */
    setAttribute(k, v) { raw.attrs[k] = String(v); },
    /** @param {string} k */
    getAttribute(k) { return raw.attrs[k] ?? (k === 'src' || k === 'href' ? raw.props[k] ?? null : null); },
    /** @param {string} k */
    removeAttribute(k) { delete raw.attrs[k]; },
    /** @param {string} k */
    hasAttribute(k) { return k in raw.attrs; },
    /** @param {string} k @param {boolean} [force] */
    toggleAttribute(k, force = !(k in raw.attrs)) {
      if (force) raw.attrs[k] = '';
      else delete raw.attrs[k];
      return force;
    },
    /** @param {string} type @param {Function} fn */
    addEventListener(type, fn) { (raw.listeners[type] ??= []).push(fn); },
    /** @param {string} type @param {Function} fn */
    removeEventListener(type, fn) { raw.listeners[type] = (raw.listeners[type] ?? []).filter((f) => f !== fn); },
    /** 照順序叫這個事件的處理函式。 @param {string} type @param {object} [event] */
    fire(type, event = {}) {
      for (const fn of raw.listeners[type] ?? []) fn({ type, target: self, currentTarget: self, preventDefault() {}, stopPropagation() {}, ...event });
    },
    click() { if (!raw.props.disabled) api.fire('click'); },
    focus() { doc.activeElement = self; },
    blur() { if (doc.activeElement === self) doc.activeElement = doc.body; },
    /** @param {any} node */
    contains(node) {
      for (let n = node; n; n = n.parentNode) if (n === self) return true;
      return false;
    },
    /** @param {string} sel */
    closest(sel) {
      for (let n = self; n; n = n.parentNode) if (matches(n, sel)) return n;
      return null;
    },
    /** @param {string} sel */
    matches: (sel) => matches(self, sel),
    /** @param {string} sel */
    querySelector: (sel) => descendants(self).find((n) => matches(n, sel)) ?? null,
    /** @param {string} sel */
    querySelectorAll: (sel) => descendants(self).filter((n) => sel.split(',').some((s) => matches(n, s.trim()))),
    getClientRects: () => [{}],
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
  };
  self = new Proxy(raw, {
    get(target, key) {
      if (key in api) return /** @type {any} */ (api)[key];
      switch (key) {
        case 'textContent': return textOf(self);
        case 'children': return target.childNodes.filter((c) => typeof c !== 'string');
        case 'childNodes': case 'tagName': case 'dataset': case 'style': case 'parentNode': return target[key];
        case 'id': case 'className': return target.props[key] ?? '';
        case 'isConnected': {
          let n = self;
          while (n.parentNode) n = n.parentNode;
          return n === doc.body;
        }
        default: return target.props[/** @type {string} */ (key)];
      }
    },
    set(target, key, value) {
      if (key === 'textContent') {
        api.replaceChildren();
        if (value !== '') target.childNodes = [String(value)];
      } else target.props[/** @type {string} */ (key)] = value;
      return true;
    },
  });
  return self;
}

/** JSON 字串，少見的空白（全形空白、不換行空白……）寫成 \\u 跳脫，快照裡看得出來。 @param {unknown} v */
const show = (v) => (JSON.stringify(v) ?? 'undefined').replace(/[\u00a0\u1680\u2000-\u200b\u2028\u2029\u202f\u205f\u3000\ufeff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/**
 * 整棵樹轉成一行一個節點的文字：標籤、設定過的屬性（照名字排）、attribute、data-*、事件監聽的數量，再往下是子節點；文字節點用 JSON 字串。
 * @param {any} node @returns {string[]}
 */
export function dump(node, depth = 0) {
  const pad = '  '.repeat(depth);
  if (typeof node === 'string') return [`${pad}${show(node)}`];
  const bits = [node.tagName.toLowerCase()];
  const raw = node.raw;
  for (const [k, v] of Object.entries(raw.props).sort(([a], [b]) => a.localeCompare(b))) bits.push(`${k}=${show(v)}`);
  for (const [k, v] of Object.entries(raw.attrs).sort(([a], [b]) => a.localeCompare(b))) bits.push(`[${k}]=${show(v)}`);
  for (const [k, v] of Object.entries(raw.dataset).sort(([a], [b]) => a.localeCompare(b))) bits.push(`data-${k}=${show(v)}`);
  for (const [k, v] of Object.entries(raw.listeners).sort(([a], [b]) => a.localeCompare(b))) if (/** @type {any[]} */ (v).length) bits.push(`on${k}×${/** @type {any[]} */ (v).length}`);
  return [`${pad}<${bits.join(' ')}>`, ...raw.childNodes.flatMap((/** @type {any} */ c) => dump(c, depth + 1))];
}

/** dump 的結果接成一個字串（快照用）。 @param {any} node */
export const tree = (node) => dump(node).join('\n');
