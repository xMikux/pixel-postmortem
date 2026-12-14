// 特效模組產生的 DOM：設定面板的特效那一段、拿到卡時疊在面板上的星星畫布。
// 用一個會記下所有屬性、屬性值（attribute）、data-*、事件監聽的假 DOM，把畫出來的樹整棵轉成文字比對；
// 中文與英文各比一次，點按鈕之後再比一次。假 DOM 跟 music-dom.test.js 的一樣。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFxFeature } from '../../public/js/game/features/fx.js';
import { createI18n } from '../../public/js/engine/i18n.js';
import { content, dicts } from '../helpers/content.js';

/** 假 DOM：只做這些模組用得到的部分。 */
function fakeDocument() {
  /** @param {string} tag */
  function createElement(tag) {
    const self = {
      tagName: tag.toUpperCase(), children: /** @type {any[]} */ ([]), attrs: /** @type {Record<string, string>} */ ({}),
      dataset: /** @type {Record<string, string>} */ ({}), listeners: /** @type {Record<string, Function[]>} */ ({}),
      props: /** @type {Record<string, any>} */ ({}), parent: /** @type {any} */ (null), rect: null,
    };
    /** @type {any} */
    let proxy;
    const adopt = (/** @type {any} */ node) => {
      if (typeof node !== 'string') node.parent = proxy;
      return node;
    };
    const api = {
      append(/** @type {any[]} */ ...nodes) { self.children.push(...nodes.map(adopt)); },
      replaceChildren(/** @type {any[]} */ ...nodes) { self.children = nodes.map(adopt); },
      insertBefore(/** @type {any} */ node, /** @type {any} */ ref) {
        const at = ref ? self.children.indexOf(ref) : -1;
        if (at < 0) self.children.push(adopt(node));
        else self.children.splice(at, 0, adopt(node));
      },
      setAttribute(/** @type {string} */ k, /** @type {any} */ v) { self.attrs[k] = String(v); },
      getAttribute(/** @type {string} */ k) { return self.attrs[k] ?? null; },
      addEventListener(/** @type {string} */ type, /** @type {Function} */ fn) { (self.listeners[type] ??= []).push(fn); },
      fire(/** @type {string} */ type) { for (const fn of self.listeners[type] ?? []) fn({ type, target: proxy }); },
      querySelector(/** @type {string} */ sel) { return query(proxy, sel); },
      getBoundingClientRect() { return self.rect ?? { left: 0, top: 0, width: 0, height: 0 }; },
      getContext() { return self.props.context ?? null; },
    };
    proxy = new Proxy(self, {
      get(target, key) {
        if (key in api) return /** @type {any} */ (api)[key];
        if (key === 'textContent') return textOf(target);
        if (key === 'firstElementChild') return target.children.find((n) => typeof n !== 'string') ?? null;
        if (key === 'id' || key === 'className') return target.props[key] ?? '';
        if (key in target) return /** @type {any} */ (target)[key];
        return target.props[/** @type {string} */ (key)];
      },
      set(target, key, value) {
        if (key === 'textContent') target.children = [String(value)];
        else if (key === 'parent' || key === 'rect') /** @type {any} */ (target)[key] = value;
        else target.props[/** @type {string} */ (key)] = value;
        return true;
      },
    });
    return proxy;
  }
  const body = createElement('body');
  const doc = {
    body,
    createElement,
    getElementById: (/** @type {string} */ id) => find(body, (n) => n.id === id),
    querySelector: (/** @type {string} */ sel) => query(body, sel),
  };
  return doc;
}

/** @param {any} node */
const textOf = (node) => node.children.map((/** @type {any} */ c) => (typeof c === 'string' ? c : textOf(c))).join('');

/** @param {any} root @param {(node: any) => boolean} pred @returns {any} */
function find(root, pred) {
  for (const child of root.children) {
    if (typeof child === 'string') continue;
    if (pred(child)) return child;
    const hit = find(child, pred);
    if (hit) return hit;
  }
  return null;
}

/** `#id`、`.class`、`[attr="v"]` 的組合，用空白分隔表示子孫。 @param {any} node @param {string} part */
function matches(node, part) {
  for (const [, kind, name, value] of part.matchAll(/([#.]?)([\w-]+)(?:="([^"]*)"\])?/g)) {
    if (kind === '#' && node.id !== name) return false;
    if (kind === '.' && !node.className.split(' ').includes(name)) return false;
    if (kind === '' && value !== undefined && node.getAttribute(name) !== value) return false;
  }
  return true;
}

/** @param {any} root @param {string} selector */
function query(root, selector) {
  const parts = selector.split(' ');
  const last = /** @type {string} */ (parts.pop());
  return find(root, (node) => {
    if (!matches(node, last)) return false;
    let up = node.parent;
    for (const part of [...parts].reverse()) {
      while (up && !matches(up, part)) up = up.parent;
      if (!up) return false;
      up = up.parent;
    }
    return true;
  });
}

/** 整棵樹轉成一行一個節點的文字。 @param {any} node @returns {string[]} */
function dump(node, depth = 0) {
  const pad = '  '.repeat(depth);
  if (typeof node === 'string') return [`${pad}${JSON.stringify(node)}`];
  const bits = [node.tagName.toLowerCase()];
  for (const [k, v] of Object.entries(node.props).sort()) if (k !== 'context') bits.push(`${k}=${JSON.stringify(v)}`);
  for (const [k, v] of Object.entries(node.attrs).sort()) bits.push(`[${k}]=${JSON.stringify(v)}`);
  for (const [k, v] of Object.entries(node.dataset).sort()) bits.push(`data-${k}=${JSON.stringify(v)}`);
  for (const [k, v] of Object.entries(node.listeners).sort()) bits.push(`on${k}×${v.length}`);
  return [`${pad}<${bits.join(' ')}>`, ...node.children.flatMap((/** @type {any} */ c) => dump(c, depth + 1))];
}


afterEach(() => { vi.unstubAllGlobals(); });

describe('設定面板：特效那一段', () => {
  /** @param {string} lang @param {boolean} [reduced] */
  const open = (lang, reduced = false) => {
    const doc = fakeDocument();
    vi.stubGlobal('document', doc);
    const i18n = createI18n(dicts, lang);
    const store = { ext: /** @type {Record<string, any>} */ ({}) };
    /** @type {any[]} */
    const tracked = [];
    const ctx = /** @type {any} */ ({
      t: i18n.t, reducedFlag: reduced, reduced() { return this.reducedFlag; },
      featureData: (/** @type {string} */ id) => store.ext[id],
      setFeatureData: (/** @type {string} */ id, /** @type {any} */ value) => { store.ext = { ...store.ext, [id]: value }; },
      track: (/** @type {string} */ name, /** @type {any} */ data) => { tracked.push([name, data]); },
    });
    const f = createFxFeature();
    const before = { sections: [{ id: 'other' }], footer: [], focus: null };
    const panel = /** @type {any} */ (f.hooks.settings?.(ctx, /** @type {any} */ (before)));
    const section = panel.sections.at(-1);
    return { f, ctx, store, tracked, panel, section, before };
  };
  /** @param {any} section @param {string} choice */
  const button = (section, choice) => find(section, (n) => n.dataset.fx === choice);

  it('中文：自動、四個等級；焦點放在選中的那顆', () => {
    const { panel, section, before } = open('zh-TW');
    expect(panel.sections[0]).toBe(before.sections[0]);
    expect(panel.focus).toBe(button(section, 'auto'));
    expect(dump(section)).toMatchInlineSnapshot(`
      [
        "<section className="menu-section menu-fx">",
        "  <p className="menu-heading" id="menu-fx-label">",
        "    "特效"",
        "  <div className="fx-choices" [aria-labelledby]="menu-fx-label" [role]="radiogroup">",
        "    <button className="fx-btn" type="button" [aria-checked]="true" [role]="radio" data-fx="auto" onclick×1>",
        "      "自動"",
        "    <button className="fx-btn" type="button" [aria-checked]="false" [role]="radio" data-fx="off" onclick×1>",
        "      "關"",
        "    <button className="fx-btn" type="button" [aria-checked]="false" [role]="radio" data-fx="low" onclick×1>",
        "      "少"",
        "    <button className="fx-btn" type="button" [aria-checked]="false" [role]="radio" data-fx="std" onclick×1>",
        "      "標準"",
        "    <button className="fx-btn" type="button" [aria-checked]="false" [role]="radio" data-fx="high" onclick×1>",
        "      "多"",
        "  <p className="menu-note" [aria-live]="polite">",
        "    "依這台裝置的速度自動調整，現在是「標準」。"",
      ]
    `);
  });

  it('英文', () => {
    expect(dump(open('en').section)).toMatchInlineSnapshot(`
      [
        "<section className="menu-section menu-fx">",
        "  <p className="menu-heading" id="menu-fx-label">",
        "    "Effects"",
        "  <div className="fx-choices" [aria-labelledby]="menu-fx-label" [role]="radiogroup">",
        "    <button className="fx-btn" type="button" [aria-checked]="true" [role]="radio" data-fx="auto" onclick×1>",
        "      "Auto"",
        "    <button className="fx-btn" type="button" [aria-checked]="false" [role]="radio" data-fx="off" onclick×1>",
        "      "Off"",
        "    <button className="fx-btn" type="button" [aria-checked]="false" [role]="radio" data-fx="low" onclick×1>",
        "      "Low"",
        "    <button className="fx-btn" type="button" [aria-checked]="false" [role]="radio" data-fx="std" onclick×1>",
        "      "Normal"",
        "    <button className="fx-btn" type="button" [aria-checked]="false" [role]="radio" data-fx="high" onclick×1>",
        "      "High"",
        "  <p className="menu-note" [aria-live]="polite">",
        "    "Adjusts to how fast this device is. Right now: Normal."",
      ]
    `);
  });

  it('按一個等級：存檔、記事件、勾選與說明跟著變；減少動態效果時說明換掉', () => {
    const { section, store, tracked, ctx, f } = open('zh-TW');
    button(section, 'low').fire('click');
    expect(store.ext.fx).toBeDefined();
    expect(tracked).toEqual([['settings_changed', { setting: 'effects', value: 'low' }]]);
    expect(f.state.choice).toBe('low');
    expect(dump(section)).toMatchInlineSnapshot(`
      [
        "<section className="menu-section menu-fx">",
        "  <p className="menu-heading" id="menu-fx-label">",
        "    "特效"",
        "  <div className="fx-choices" [aria-labelledby]="menu-fx-label" [role]="radiogroup">",
        "    <button className="fx-btn" type="button" [aria-checked]="false" [role]="radio" data-fx="auto" onclick×1>",
        "      "自動"",
        "    <button className="fx-btn" type="button" [aria-checked]="false" [role]="radio" data-fx="off" onclick×1>",
        "      "關"",
        "    <button className="fx-btn" type="button" [aria-checked]="true" [role]="radio" data-fx="low" onclick×1>",
        "      "少"",
        "    <button className="fx-btn" type="button" [aria-checked]="false" [role]="radio" data-fx="std" onclick×1>",
        "      "標準"",
        "    <button className="fx-btn" type="button" [aria-checked]="false" [role]="radio" data-fx="high" onclick×1>",
        "      "多"",
        "  <p className="menu-note" [aria-live]="polite">",
        "    "粒子少一點，沒有閃光與震動。"",
      ]
    `);
    ctx.reducedFlag = true;
    button(section, 'std').fire('click');
    expect(dump(section)).toMatchInlineSnapshot(`
      [
        "<section className="menu-section menu-fx">",
        "  <p className="menu-heading" id="menu-fx-label">",
        "    "特效"",
        "  <div className="fx-choices" [aria-labelledby]="menu-fx-label" [role]="radiogroup">",
        "    <button className="fx-btn" type="button" [aria-checked]="false" [role]="radio" data-fx="auto" onclick×1>",
        "      "自動"",
        "    <button className="fx-btn" type="button" [aria-checked]="false" [role]="radio" data-fx="off" onclick×1>",
        "      "關"",
        "    <button className="fx-btn" type="button" [aria-checked]="false" [role]="radio" data-fx="low" onclick×1>",
        "      "少"",
        "    <button className="fx-btn" type="button" [aria-checked]="true" [role]="radio" data-fx="std" onclick×1>",
        "      "標準"",
        "    <button className="fx-btn" type="button" [aria-checked]="false" [role]="radio" data-fx="high" onclick×1>",
        "      "多"",
        "  <p className="menu-note" [aria-live]="polite">",
        "    "系統開了「減少動態效果」，所以自動是關的。想看粒子可以自己選「少」以上，但不會有畫面閃光與震動。"",
      ]
    `);
    button(section, 'off').fire('click');
    expect(dump(section)).toMatchInlineSnapshot(`
      [
        "<section className="menu-section menu-fx">",
        "  <p className="menu-heading" id="menu-fx-label">",
        "    "特效"",
        "  <div className="fx-choices" [aria-labelledby]="menu-fx-label" [role]="radiogroup">",
        "    <button className="fx-btn" type="button" [aria-checked]="false" [role]="radio" data-fx="auto" onclick×1>",
        "      "自動"",
        "    <button className="fx-btn" type="button" [aria-checked]="true" [role]="radio" data-fx="off" onclick×1>",
        "      "關"",
        "    <button className="fx-btn" type="button" [aria-checked]="false" [role]="radio" data-fx="low" onclick×1>",
        "      "少"",
        "    <button className="fx-btn" type="button" [aria-checked]="false" [role]="radio" data-fx="std" onclick×1>",
        "      "標準"",
        "    <button className="fx-btn" type="button" [aria-checked]="false" [role]="radio" data-fx="high" onclick×1>",
        "      "多"",
        "  <p className="menu-note" [aria-live]="polite">",
        "    "不畫粒子，也沒有閃光。"",
      ]
    `);
  });

  it('面板已經有焦點目標時不搶', () => {
    const doc = fakeDocument();
    vi.stubGlobal('document', doc);
    const i18n = createI18n(dicts, 'zh-TW');
    const f = createFxFeature();
    const focus = { id: 'first' };
    const panel = /** @type {any} */ (f.hooks.settings?.(/** @type {any} */ ({ t: i18n.t, reduced: () => false }), /** @type {any} */ ({ sections: [], footer: [], focus })));
    expect(panel.focus).toBe(focus);
  });
});

describe('拿到卡：面板四周的星星與飛進背包', () => {
  function setup() {
    const doc = fakeDocument();
    vi.stubGlobal('document', doc);
    vi.stubGlobal('innerWidth', 800);
    vi.stubGlobal('innerHeight', 600);
    /** @type {string[]} */
    const log = [];
    const g = { clearRect: (/** @type {number[]} */ ...a) => log.push(`clearRect ${a.join(',')}`) };
    const realCreate = doc.createElement;
    doc.createElement = (tag) => {
      const node = realCreate(tag);
      if (tag === 'canvas') node.context = g;
      return node;
    };
    const sheet = doc.createElement('div');
    sheet.id = 'sheet';
    const panel = doc.createElement('div');
    panel.className = 'sheet-panel';
    panel.rect = { left: 100, top: 50, width: 300, height: 200 };
    const body = doc.createElement('div');
    body.id = 'sheet-body';
    panel.append(body);
    sheet.append(panel);
    const bag = doc.createElement('button');
    bag.id = 'bag-btn';
    bag.rect = { left: 700, top: 540, width: 40, height: 40 };
    doc.body.append(sheet, bag);
    const showCard = (/** @type {string} */ id) => {
      const card = doc.createElement('div');
      card.className = 'ev-card';
      card.dataset.card = id;
      body.replaceChildren(card);
    };
    const f = createFxFeature();
    const ctx = /** @type {any} */ ({
      content, world: content.world, sprites: null, t: (/** @type {string} */ k) => k, reduced: () => false,
      featureData: () => undefined, setFeatureData() {}, replaying: () => false,
      game: { sceneId: 'lobby', scene: content.scenes.lobby, player: { pos: [200, 292], moving: false }, visual: { particles: [] }, replay: null, doorOpen: () => true },
      visible: [], sheet: { kind: null, isOpen: false }, dialog: { open: false },
      canvas: { style: {} }, layout: { scale: 3 }, view: () => ({ camX: 0, camY: 0, viewW: 640, viewH: 360 }),
    });
    f.hooks.init(ctx);
    const engine = /** @type {any} */ (f.state.engine);
    const real = { cardShine: engine.cardShine, cardFly: engine.cardFly };
    engine.cardShine = (/** @type {any} */ rect, /** @type {number} */ unit) => {
      log.push(`cardShine ${JSON.stringify(rect)} ${unit}`);
      real.cardShine(rect, unit);
    };
    engine.cardFly = (/** @type {number[]} */ from, /** @type {number[]} */ to, /** @type {number} */ unit) => {
      log.push(`cardFly ${from} → ${to} ${unit}`);
      real.cardFly(from, to, unit);
    };
    engine.drawTop = (/** @type {any} */ gg, /** @type {number} */ dpr, /** @type {number} */ unit) => {
      log.push(`drawTop ${gg === g ? 'g' : '?'} ${dpr} ${unit} tops=${engine.state.tops.length}`);
    };
    engine.drawScreen = () => {};
    let now = 1000;
    const frame = (/** @type {string} */ label) => {
      log.push(`-- ${label}`);
      now += 16;
      f.hooks.drawOverlay?.(ctx, /** @type {any} */ ({}), { now });
    };
    return { doc, ctx, f, log, engine, frame, showCard, bag };
  }

  it('打開、換一張、收下、回標題：星星、飛進背包、上層畫布的大小與清除', () => {
    const { doc, ctx, f, log, engine, frame, showCard, bag } = setup();
    const query = vi.spyOn(doc, 'querySelector');
    frame('沒有面板');
    ctx.sheet.kind = 'card';
    showCard('ev-a');
    frame('第一張');
    frame('同一張');
    showCard('ev-b');
    frame('換一張');
    ctx.sheet.kind = null;
    frame('收下');
    frame('收下之後');
    const size = () => {
      const top = doc.getElementById('fx-top');
      log.push(`top ${top.width}x${top.height}`);
    };
    engine.state.tops.length = 0;
    frame('星星都沒了');
    size(); // 縮成 0×0：等於清空，也釋放記憶體
    frame('再一幀');
    bag.rect = { left: 0, top: 0, width: 0, height: 0 };
    ctx.sheet.kind = 'card';
    showCard('ev-c');
    frame('背包按鈕看不到');
    size(); // 又有星星：照視窗大小設回來
    ctx.sheet.kind = null;
    frame('收下（背包看不到不飛）');
    log.push('-- 回標題');
    f.hooks.onStop?.(ctx);
    const top = doc.getElementById('fx-top');
    log.push(`top ${top.width}x${top.height} ${JSON.stringify(top.attrs)}`);
    expect(doc.body.children.filter((/** @type {any} */ c) => c.id === 'fx-top')).toHaveLength(1);
    expect(query.mock.calls).toEqual([['#sheet .sheet-panel']]);
    expect(log).toMatchInlineSnapshot(`
      [
        "-- 沒有面板",
        "-- 第一張",
        "cardShine {"left":100,"top":50,"width":300,"height":200} 3",
        "clearRect 0,0,800,600",
        "drawTop g 1 3 tops=64",
        "-- 同一張",
        "clearRect 0,0,800,600",
        "drawTop g 1 3 tops=64",
        "-- 換一張",
        "cardFly 250,150 → 720,560 3",
        "cardShine {"left":100,"top":50,"width":300,"height":200} 3",
        "clearRect 0,0,800,600",
        "drawTop g 1 3 tops=144",
        "-- 收下",
        "cardFly 250,150 → 720,560 3",
        "clearRect 0,0,800,600",
        "drawTop g 1 3 tops=160",
        "-- 收下之後",
        "clearRect 0,0,800,600",
        "drawTop g 1 3 tops=160",
        "-- 星星都沒了",
        "top 0x0",
        "-- 再一幀",
        "-- 背包按鈕看不到",
        "cardShine {"left":100,"top":50,"width":300,"height":200} 3",
        "clearRect 0,0,800,600",
        "drawTop g 1 3 tops=64",
        "top 800x600",
        "-- 收下（背包看不到不飛）",
        "clearRect 0,0,800,600",
        "drawTop g 1 3 tops=64",
        "-- 回標題",
        "top 0x0 {"aria-hidden":"true"}",
      ]
    `);
  });

  it('沒有 DOM 時什麼都不做', () => {
    const f = createFxFeature();
    const ctx = /** @type {any} */ ({
      content, world: content.world, sprites: null, reduced: () => false, featureData: () => undefined, setFeatureData() {},
      sheet: { kind: 'card' }, canvas: { style: {} }, layout: { scale: 2 },
    });
    f.hooks.init(ctx);
    expect(() => f.hooks.drawOverlay?.(ctx, /** @type {any} */ ({}), { now: 0 })).not.toThrow();
  });
});
