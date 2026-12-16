// @ts-check
// 共用的假 DOM：查詢節點、文字、屬性、事件和焦點。文字節點以字串表示。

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
    this.style = {
      /** @param {string} name @param {string} value */
      setProperty(name, value) { Object.assign(this, { [name]: value }); },
    };
  }

  get textContent() { return this.childNodes.map(textOf).join(''); }
  set textContent(value) {
    for (const child of this.childNodes) if (typeof child !== 'string') child.raw.parentNode = null;
    this.childNodes = value === '' ? [] : [String(value)];
  }
}

/** @typedef {ReturnType<typeof fakeDocument>} FakeDoc */

const reflected = new Map([
  ['src', 'src'], ['href', 'href'], ['type', 'type'], ['tabindex', 'tabIndex'], ['for', 'htmlFor'], ['id', 'id'], ['class', 'className'],
]);

/** @param {any} node @returns {string} */
const textOf = (node) => (typeof node === 'string' ? node : node.childNodes.map(textOf).join(''));

/** @param {any} node @param {string} name */
function attr(node, name) {
  if (name.startsWith('data-')) return node.dataset[name.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase())] ?? null;
  return node.getAttribute(name);
}

/** 支援測試用到的標籤、id、class、屬性與偽類。 @param {any} node @param {string} sel */
function matches(node, sel) {
  if (typeof node === 'string') return false;
  if (sel === ':focus-visible') return node.raw.doc.activeElement === node && node.focusVisible;
  if (sel.startsWith('[contenteditable')) return Boolean(node.isContentEditable);
  const excluded = [...sel.matchAll(/:not\(\[([\w-]+)\]\)/g)].map((m) => m[1]);
  const simple = sel.replace(/:not\([^)]*\)/g, '');
  const tag = /^[\w-]+/.exec(simple)?.[0];
  if (tag && node.tagName !== tag.toUpperCase()) return false;
  const selectors = simple.slice(tag?.length ?? 0).matchAll(/([#.])([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]/g);
  return excluded.every((name) => attr(node, name) === null)
    && [...selectors].every(([, kind, token, name, value]) => {
      if (kind === '#') return node.id === token;
      if (kind === '.') return node.classList.contains(token);
      const actual = attr(node, name);
      return value === undefined ? actual !== null : actual === value;
    });
}

/** @param {any} node @param {string} list */
function matchesSelector(node, list) {
  return list.split(',').some((selector) => {
    const parts = selector.trim().split(/\s+(?![^[]*\])/).reverse();
    if (!matches(node, parts[0])) return false;
    let ancestor = node.parentNode;
    for (const part of parts.slice(1)) {
      while (ancestor && !matches(ancestor, part)) ancestor = ancestor.parentNode;
      if (!ancestor) return false;
      ancestor = ancestor.parentNode;
    }
    return true;
  });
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
    querySelector: (sel) => doc.body.querySelector(sel),
    /** @param {string} sel */
    querySelectorAll: (sel) => doc.body.querySelectorAll(sel),
    visibilityState: 'visible',
    /** @type {Record<string, Function[]>} */
    listeners: {},
    /** @param {string} type @param {Function} fn */
    addEventListener(type, fn) { (doc.listeners[type] ??= []).push(fn); },
    /** @param {string} type @param {Function} fn */
    removeEventListener(type, fn) { doc.listeners[type] = (doc.listeners[type] ?? []).filter((listener) => listener !== fn); },
    /** @param {string} type @param {object} [event] */
    emit(type, event = {}) { for (const fn of doc.listeners[type] ?? []) fn(event); },
  };
  doc.body = makeElement('body', doc);
  doc.activeElement = doc.body;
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
    attrs: raw.attrs,
    listeners: raw.listeners,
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
    getAttribute(k) {
      if (k === 'hidden' || k === 'disabled') return raw.props[k] ? '' : raw.attrs[k] ?? null;
      const prop = reflected.get(k);
      return raw.attrs[k] ?? (prop && raw.props[prop] !== undefined ? String(raw.props[prop]) : null);
    },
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
    /** @param {string} type @param {object} [event] */
    emit(type, event) { api.fire(type, event); },
    click() { if (!self.disabled) api.fire('click'); },
    focus() { doc.activeElement = self; },
    blur() { if (doc.activeElement === self) doc.activeElement = doc.body; },
    /** @param {any} node */
    contains(node) {
      for (let n = node; n; n = n.parentNode) if (n === self) return true;
      return false;
    },
    /** @param {string} sel */
    closest(sel) {
      for (let n = self; n; n = n.parentNode) if (matchesSelector(n, sel)) return n;
      return null;
    },
    /** @param {string} sel */
    matches: (sel) => matchesSelector(self, sel),
    /** @param {string} sel */
    querySelector: (sel) => descendants(self).find((n) => matchesSelector(n, sel)) ?? null,
    /** @param {string} sel */
    querySelectorAll: (sel) => descendants(self).filter((n) => matchesSelector(n, sel)),
    getClientRects: () => [{}],
    getBoundingClientRect: () => self.rect ?? { left: 0, top: 0, width: 0, height: 0 },
    /** @param {number} id */
    setPointerCapture(id) { self.capture = id; },
    /** @param {number} id */
    hasPointerCapture(id) { return self.capture === id; },
    releasePointerCapture() { self.capture = undefined; },
    getContext: () => self.context ?? null,
  };
  self = new Proxy(raw, {
    get(target, key) {
      if (key in target) return Reflect.get(target, key);
      if (Object.hasOwn(target.props, key)) return target.props[/** @type {string} */ (key)];
      if (key in api) return /** @type {any} */ (api)[key];
      switch (key) {
        case 'children': return target.childNodes.filter((c) => typeof c !== 'string');
        case 'firstElementChild': return self.children[0] ?? null;
        case 'parentElement': return target.parentNode;
        case 'childElementCount': return self.children.length;
        case 'id': case 'className': return target.props[key] ?? '';
        case 'hidden': case 'disabled': return Boolean(target.props[key] ?? target.attrs[key] !== undefined);
        case 'scrollTop': return target.props[key] ?? 0;
        case 'isConnected': {
          let n = self;
          while (n.parentNode) n = n.parentNode;
          return n === doc.body;
        }
        default: return target.props[/** @type {string} */ (key)];
      }
    },
    set(target, key, value) {
      if (key in target) return Reflect.set(target, key, value);
      target.props[/** @type {string} */ (key)] = value;
      return true;
    },
    has(target, key) { return key in api || key in target || Object.hasOwn(target.props, key); },
  });
  return self;
}
