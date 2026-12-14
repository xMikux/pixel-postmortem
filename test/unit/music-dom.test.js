// 音樂模組產生的 DOM：「關於」的素材來源、設定面板的音量那一段。
// 用一個會記下所有屬性、屬性值（attribute）、data-*、事件監聽的假 DOM，把畫出來的樹整棵轉成文字比對；
// 中文與英文各比一次，拉滑桿、按靜音之後再比一次。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMusicFeature } from '../../public/js/game/features/music.js';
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
        if (key === 'isConnected') return target.tagName === 'BODY' || Boolean(target.parent?.isConnected);
        if (key === 'textContent') return textOf(target);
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


/** 音樂模組要的 ctx：存檔記在記憶體裡。 @param {string} lang */
function musicCtx(lang, store = { ext: /** @type {Record<string, any>} */ ({}) }) {
  const i18n = createI18n(dicts, lang);
  /** @type {any[]} */
  const tracked = [];
  return {
    content, t: i18n.t, i18n, store, tracked,
    game: { cards: [], replay: null, inspected: new Set(), sceneId: 'lobby' },
    sheet: { kind: null },
    featureData: (/** @type {string} */ id) => store.ext[id],
    setFeatureData: (/** @type {string} */ id, /** @type {any} */ value) => { store.ext = { ...store.ext, [id]: value }; },
    track: (/** @type {string} */ name, /** @type {any} */ data) => { tracked.push([name, data]); },
  };
}

/** 素材來源的假資料：涵蓋合成一組、同一張專輯、沒網址（自製）、兩個出處、音效包、重複網址、網址跟授權一樣、沒登記的授權。 */
const CREDITS = {
  licenses: {
    cc0: { name: 'CC0 1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/' },
    ccby4: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
    arr: { name: 'All rights reserved', url: '' },
  },
  items: [
    {
      kind: 'music', title: { 'zh-TW': '朧月', en: 'Hazy Moon' }, author: 'Composer A', collection: 'Album One', license: 'ccby4',
      url: 'https://example.org/a/hazy', modified: true, changes: { 'zh-TW': '剪掉頭尾靜音', en: 'Trimmed silence' },
      note: { 'zh-TW': '同一張專輯。第一首。', en: 'Same album. First one.' },
    },
    {
      kind: 'music', title: 'Second Song', author: 'Composer A', collection: 'Album One', license: 'ccby4', url: 'https://example.org/a/second',
      modified: true, note: { 'zh-TW': '同一張專輯。第二首。', en: 'Same album. Second one.' },
    },
    { kind: 'music', title: { 'zh-TW': '開場', en: 'Opening' }, copyright: 'The Team', license: 'arr' },
    { kind: 'music', title: 'Left', author: 'Composer B', collection: 'X', license: 'cc0', url: 'https://example.org/b/left' },
    { kind: 'music', title: 'Right', author: 'Composer B', collection: 'Y', license: 'cc0', url: 'https://example.org/b/right' },
    { kind: 'sfx', title: 'Click', author: 'Sound Maker', collection: 'UI Pack', license: 'cc0', url: 'https://example.org/pack' },
    { kind: 'sfx', title: 'Ding', author: 'Sound Maker', collection: 'UI Pack', license: 'cc0', url: 'https://example.org/pack' },
    { kind: 'sfx', title: 'Boom', author: 'Sound Maker', license: 'cc0', url: 'https://creativecommons.org/publicdomain/zero/1.0/' },
    { kind: 'font', title: 'Pixel Font', author: 'Font Maker', license: 'ofl', url: 'https://example.org/font', modified: true },
  ],
};

/** 「關於」頁：返回鈕前面放素材來源。 */
function aboutPage() {
  const doc = fakeDocument();
  const about = doc.createElement('section');
  about.id = 'about';
  const intro = doc.createElement('p');
  intro.textContent = 'intro';
  const back = doc.createElement('button');
  back.id = 'btn-about-back';
  about.append(intro, back);
  doc.body.append(about);
  return { doc, about };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('「關於」的素材來源', () => {
  /** @param {string} lang @param {any} credits */
  const render = (lang, credits = CREDITS) => {
    const { doc, about } = aboutPage();
    const feature = createMusicFeature(/** @type {any} */ ({ document: doc, location: { search: '?mute=1' } }));
    const ctx = musicCtx(lang);
    const withCredits = { ...ctx, content: { ...content, credits } };
    feature.init(withCredits);
    feature.onRenderText(withCredits);
    return { doc, about, feature, ctx: withCredits };
  };

  it('中文：分區、合成一組、連結與授權', () => {
    expect(dump(render('zh-TW').about)).toMatchInlineSnapshot(`
      [
        "<section id="about">",
        "  <p>",
        "    "intro"",
        "  <div className="about-music" id="about-music">",
        "    <h3>",
        "      "音樂與音效"",
        "    <p className="about-music-note">",
        "      "音樂與音效的作者和授權列在下面，要另外使用請照各自的授權。"",
        "    <h4>",
        "      "音樂"",
        "    <div className="music-credit" data-credit="music:Composer A（專輯《Album One》）">",
        "      <p className="music-credit-by">",
        "        "作者：Composer A（專輯《Album One》）"",
        "      <p className="music-credit-tracks">",
        "        "來源："",
        "        <a href="https://example.org/a/hazy" rel="noopener noreferrer" target="_blank">",
        "          "朧月"",
        "        "、"",
        "        <a href="https://example.org/a/second" rel="noopener noreferrer" target="_blank">",
        "          "Second Song"",
        "      <p className="music-credit-license">",
        "        "授權："",
        "        <a href="https://creativecommons.org/licenses/by/4.0/" rel="noopener noreferrer" target="_blank">",
        "          "CC BY 4.0"",
        "      <p className="music-credit-changes">",
        "        "更動：剪掉頭尾靜音"",
        "      <p className="music-credit-note">",
        "        "同一張專輯。第一首。"",
        "      <p className="music-credit-note">",
        "        "第二首。"",
        "    <div className="music-credit" data-credit="music:The Team">",
        "      <p className="music-credit-by">",
        "        "名稱：開場"",
        "      <p className="music-credit-by">",
        "        "著作權：The Team"",
        "      <p className="music-credit-license">",
        "        "授權："",
        "        "All rights reserved"",
        "      <p className="music-credit-changes">",
        "        "更動：沒有更動"",
        "    <div className="music-credit" data-credit="music:Composer B">",
        "      <p className="music-credit-by">",
        "        "作者：Composer B"",
        "      <p className="music-credit-tracks">",
        "        "來源："",
        "        <a href="https://example.org/b/left" rel="noopener noreferrer" target="_blank">",
        "          "Left"",
        "        "、"",
        "        <a href="https://example.org/b/right" rel="noopener noreferrer" target="_blank">",
        "          "Right"",
        "      <p className="music-credit-license">",
        "        "授權："",
        "        <a href="https://creativecommons.org/publicdomain/zero/1.0/" rel="noopener noreferrer" target="_blank">",
        "          "CC0 1.0"",
        "      <p className="music-credit-changes">",
        "        "更動：沒有更動"",
        "    <h4>",
        "      "音效"",
        "    <div className="music-credit" data-credit="sfx:Sound Maker">",
        "      <p className="music-credit-by">",
        "        "作者：Sound Maker"",
        "      <p className="music-credit-tracks">",
        "        "來源："",
        "        <a href="https://example.org/pack" rel="noopener noreferrer" target="_blank">",
        "          "UI Pack"",
        "      <p className="music-credit-license">",
        "        "授權："",
        "        <a href="https://creativecommons.org/publicdomain/zero/1.0/" rel="noopener noreferrer" target="_blank">",
        "          "CC0 1.0"",
        "      <p className="music-credit-changes">",
        "        "更動：沒有更動"",
        "    <h3>",
        "      "字型"",
        "    <div className="music-credit" data-credit="font:Font Maker">",
        "      <p className="music-credit-by">",
        "        "名稱：Pixel Font"",
        "      <p className="music-credit-by">",
        "        "作者：Font Maker"",
        "      <p className="music-credit-tracks">",
        "        "來源："",
        "        <a href="https://example.org/font" rel="noopener noreferrer" target="_blank">",
        "          "Pixel Font"",
        "      <p className="music-credit-license">",
        "        "授權："",
        "        "ofl"",
        "      <p className="music-credit-changes">",
        "        "更動："",
        "  <button id="btn-about-back">",
      ]
    `);
  });

  it('英文：分區、合成一組、連結與授權', () => {
    expect(dump(render('en').about)).toMatchInlineSnapshot(`
      [
        "<section id="about">",
        "  <p>",
        "    "intro"",
        "  <div className="about-music" id="about-music">",
        "    <h3>",
        "      "Music and sound"",
        "    <p className="about-music-note">",
        "      "The music and sound effects are credited below with their licenses. If you want to reuse them, follow each one's license."",
        "    <h4>",
        "      "Music"",
        "    <div className="music-credit" data-credit="music:Composer A (from \\"Album One\\")">",
        "      <p className="music-credit-by">",
        "        "By: Composer A (from \\"Album One\\")"",
        "      <p className="music-credit-tracks">",
        "        "Source: "",
        "        <a href="https://example.org/a/hazy" rel="noopener noreferrer" target="_blank">",
        "          "Hazy Moon"",
        "        ", "",
        "        <a href="https://example.org/a/second" rel="noopener noreferrer" target="_blank">",
        "          "Second Song"",
        "      <p className="music-credit-license">",
        "        "License: "",
        "        <a href="https://creativecommons.org/licenses/by/4.0/" rel="noopener noreferrer" target="_blank">",
        "          "CC BY 4.0"",
        "      <p className="music-credit-changes">",
        "        "Changes: Trimmed silence"",
        "      <p className="music-credit-note">",
        "        "Same album. First one."",
        "      <p className="music-credit-note">",
        "        "Second one."",
        "    <div className="music-credit" data-credit="music:The Team">",
        "      <p className="music-credit-by">",
        "        "Name: Opening"",
        "      <p className="music-credit-by">",
        "        "Copyright: The Team"",
        "      <p className="music-credit-license">",
        "        "License: "",
        "        "All rights reserved"",
        "      <p className="music-credit-changes">",
        "        "Changes: none"",
        "    <div className="music-credit" data-credit="music:Composer B">",
        "      <p className="music-credit-by">",
        "        "By: Composer B"",
        "      <p className="music-credit-tracks">",
        "        "Source: "",
        "        <a href="https://example.org/b/left" rel="noopener noreferrer" target="_blank">",
        "          "Left"",
        "        ", "",
        "        <a href="https://example.org/b/right" rel="noopener noreferrer" target="_blank">",
        "          "Right"",
        "      <p className="music-credit-license">",
        "        "License: "",
        "        <a href="https://creativecommons.org/publicdomain/zero/1.0/" rel="noopener noreferrer" target="_blank">",
        "          "CC0 1.0"",
        "      <p className="music-credit-changes">",
        "        "Changes: none"",
        "    <h4>",
        "      "Sound effects"",
        "    <div className="music-credit" data-credit="sfx:Sound Maker">",
        "      <p className="music-credit-by">",
        "        "By: Sound Maker"",
        "      <p className="music-credit-tracks">",
        "        "Source: "",
        "        <a href="https://example.org/pack" rel="noopener noreferrer" target="_blank">",
        "          "UI Pack"",
        "      <p className="music-credit-license">",
        "        "License: "",
        "        <a href="https://creativecommons.org/publicdomain/zero/1.0/" rel="noopener noreferrer" target="_blank">",
        "          "CC0 1.0"",
        "      <p className="music-credit-changes">",
        "        "Changes: none"",
        "    <h3>",
        "      "Font"",
        "    <div className="music-credit" data-credit="font:Font Maker">",
        "      <p className="music-credit-by">",
        "        "Name: Pixel Font"",
        "      <p className="music-credit-by">",
        "        "By: Font Maker"",
        "      <p className="music-credit-tracks">",
        "        "Source: "",
        "        <a href="https://example.org/font" rel="noopener noreferrer" target="_blank">",
        "          "Pixel Font"",
        "      <p className="music-credit-license">",
        "        "License: "",
        "        "ofl"",
        "      <p className="music-credit-changes">",
        "        "Changes: "",
        "  <button id="btn-about-back">",
      ]
    `);
  });

  it('重畫時沿用同一個盒子；換語言整塊換掉', () => {
    const { doc, about, feature, ctx } = render('zh-TW');
    const box = doc.getElementById('about-music');
    const en = createI18n(dicts, 'en');
    feature.onRenderText({ ...ctx, t: en.t, i18n: en });
    expect(doc.getElementById('about-music')).toBe(box);
    expect(about.children.filter((/** @type {any} */ c) => c.id === 'about-music')).toHaveLength(1);
    expect(dump(about)).toEqual(dump(render('en').about));
  });

  it('真的素材清單：中英文的每一組都畫出來，每個連結都開新分頁', () => {
    for (const lang of ['zh-TW', 'en']) {
      const { doc } = render(lang, content.credits);
      const box = doc.getElementById('about-music');
      const lines = dump(box);
      const groups = lines.filter((l) => l.includes('className="music-credit"')).length;
      expect(groups, lang).toBeGreaterThan(5);
      expect(lines.filter((l) => l.trim().startsWith('<a ')).every((l) => /href="[^"]+"/.test(l) && l.includes('rel="noopener noreferrer"') && l.includes('target="_blank"')), lang).toBe(true);
    }
  });

  it('沒有「關於」頁或沒有素材清單時不畫', () => {
    const doc = fakeDocument();
    const feature = createMusicFeature(/** @type {any} */ ({ document: doc, location: { search: '?mute=1' } }));
    const ctx = musicCtx('zh-TW');
    feature.init(ctx);
    feature.onRenderText(ctx);
    expect(dump(doc.body)).toEqual(['<body>']);
    const { about, feature: other, ctx: noCredits } = render('zh-TW', null);
    other.onRenderText(noCredits);
    expect(about.children).toHaveLength(2);
  });
});

describe('設定面板：音量那一段', () => {
  const open = (lang = 'zh-TW') => {
    const doc = fakeDocument();
    const feature = createMusicFeature(/** @type {any} */ ({ document: doc, location: { search: '?mute=1' } }));
    const ctx = musicCtx(lang);
    feature.init(ctx);
    const panel = { sections: [], footer: /** @type {any[]} */ ([]), focus: null };
    feature.settings(ctx, panel);
    doc.body.append(panel.footer[0]); // 設定面板開著：音量段落在畫面上
    return { doc, feature, ctx, panel, root: panel.footer[0] };
  };
  /** @param {any} root @param {string} id */
  const byId = (root, id) => find({ children: [root] }, (n) => n.id === id);

  it('中文', () => {
    expect(dump(open('zh-TW').root)).toMatchInlineSnapshot(`
      [
        "<section className="music-settings" id="music-settings" [aria-labelledby]="music-settings-title">",
        "  <p className="music-heading" id="music-settings-title">",
        "    "音量"",
        "  <div className="music-row">",
        "    <label htmlFor="music-vol-music">",
        "      "音樂"",
        "    <input disabled=false id="music-vol-music" max="100" min="0" step="5" type="range" value="25" [aria-valuetext]="25%" onchange×1 oninput×1>",
        "    <output htmlFor="music-vol-music">",
        "      "25%"",
        "    <button className="plain-btn music-mute" type="button" [aria-label]="音樂：靜音" [aria-pressed]="false" onclick×1>",
        "      "靜音"",
        "  <div className="music-row">",
        "    <label htmlFor="music-vol-sfx">",
        "      "音效"",
        "    <input disabled=false id="music-vol-sfx" max="100" min="0" step="5" type="range" value="25" [aria-valuetext]="25%" onchange×1 oninput×1>",
        "    <output htmlFor="music-vol-sfx">",
        "      "25%"",
        "    <button className="plain-btn music-mute" type="button" [aria-label]="音效：靜音" [aria-pressed]="false" onclick×1>",
        "      "靜音"",
        "  <p className="music-hint">",
        "    "第一次點一下或按任一鍵之後才會有聲音。"",
      ]
    `);
  });

  it('英文', () => {
    expect(dump(open('en').root)).toMatchInlineSnapshot(`
      [
        "<section className="music-settings" id="music-settings" [aria-labelledby]="music-settings-title">",
        "  <p className="music-heading" id="music-settings-title">",
        "    "Volume"",
        "  <div className="music-row">",
        "    <label htmlFor="music-vol-music">",
        "      "Music"",
        "    <input disabled=false id="music-vol-music" max="100" min="0" step="5" type="range" value="25" [aria-valuetext]="25%" onchange×1 oninput×1>",
        "    <output htmlFor="music-vol-music">",
        "      "25%"",
        "    <button className="plain-btn music-mute" type="button" [aria-label]="Music: Mute" [aria-pressed]="false" onclick×1>",
        "      "Mute"",
        "  <div className="music-row">",
        "    <label htmlFor="music-vol-sfx">",
        "      "Sound effects"",
        "    <input disabled=false id="music-vol-sfx" max="100" min="0" step="5" type="range" value="25" [aria-valuetext]="25%" onchange×1 oninput×1>",
        "    <output htmlFor="music-vol-sfx">",
        "      "25%"",
        "    <button className="plain-btn music-mute" type="button" [aria-label]="Sound effects: Mute" [aria-pressed]="false" onclick×1>",
        "      "Mute"",
        "  <p className="music-hint">",
        "    "Sound starts after your first click or key press."",
      ]
    `);
  });

  it('拉滑桿、按靜音之後：數字、按鈕字、aria 跟著變，存檔與事件也記下', () => {
    const { root, ctx, feature } = open('zh-TW');
    const slider = byId(root, 'music-vol-music');
    slider.value = '40';
    slider.fire('input');
    const sfxSlider = byId(root, 'music-vol-sfx');
    sfxSlider.fire('change');
    const mutes = [];
    for (const n of root.children) if (typeof n !== 'string' && n.className === 'music-row') mutes.push(n.children[3]);
    mutes[1].fire('click');
    expect(ctx.store.ext.music).toEqual({ music: 0.4, sfx: 0.25, musicMuted: false, sfxMuted: true });
    expect(ctx.tracked).toEqual([['settings_changed', { setting: 'sfx_muted', value: true }]]);
    expect(dump(root)).toMatchInlineSnapshot(`
      [
        "<section className="music-settings" id="music-settings" [aria-labelledby]="music-settings-title">",
        "  <p className="music-heading" id="music-settings-title">",
        "    "音量"",
        "  <div className="music-row">",
        "    <label htmlFor="music-vol-music">",
        "      "音樂"",
        "    <input disabled=false id="music-vol-music" max="100" min="0" step="5" type="range" value="40" [aria-valuetext]="40%" onchange×1 oninput×1>",
        "    <output htmlFor="music-vol-music">",
        "      "40%"",
        "    <button className="plain-btn music-mute" type="button" [aria-label]="音樂：靜音" [aria-pressed]="false" onclick×1>",
        "      "靜音"",
        "  <div className="music-row">",
        "    <label htmlFor="music-vol-sfx">",
        "      "音效"",
        "    <input disabled=false id="music-vol-sfx" max="100" min="0" step="5" type="range" value="25" [aria-valuetext]="靜音" onchange×1 oninput×1>",
        "    <output htmlFor="music-vol-sfx">",
        "      "—"",
        "    <button className="plain-btn music-mute" type="button" [aria-label]="音效：取消靜音" [aria-pressed]="true" onclick×1>",
        "      "取消靜音"",
        "  <p className="music-hint">",
        "    "第一次點一下或按任一鍵之後才會有聲音。"",
      ]
    `);
    const en = createI18n(dicts, 'en');
    feature.onRenderText({ ...ctx, t: en.t, i18n: en });
    expect(dump(root)).toMatchInlineSnapshot(`
      [
        "<section className="music-settings" id="music-settings" [aria-labelledby]="music-settings-title">",
        "  <p className="music-heading" id="music-settings-title">",
        "    "Volume"",
        "  <div className="music-row">",
        "    <label htmlFor="music-vol-music">",
        "      "Music"",
        "    <input disabled=false id="music-vol-music" max="100" min="0" step="5" type="range" value="40" [aria-valuetext]="40%" onchange×1 oninput×1>",
        "    <output htmlFor="music-vol-music">",
        "      "40%"",
        "    <button className="plain-btn music-mute" type="button" [aria-label]="Music: Mute" [aria-pressed]="false" onclick×1>",
        "      "Mute"",
        "  <div className="music-row">",
        "    <label htmlFor="music-vol-sfx">",
        "      "Sound effects"",
        "    <input disabled=false id="music-vol-sfx" max="100" min="0" step="5" type="range" value="25" [aria-valuetext]="Mute" onchange×1 oninput×1>",
        "    <output htmlFor="music-vol-sfx">",
        "      "—"",
        "    <button className="plain-btn music-mute" type="button" [aria-label]="Sound effects: Unmute" [aria-pressed]="true" onclick×1>",
        "      "Unmute"",
        "  <p className="music-hint">",
        "    "Sound starts after your first click or key press."",
      ]
    `);
  });
});

describe('設定面板：音效試聽（已解鎖的假播放器）', () => {
  it('只有音效滑桿放開（change）送一次選單音；兩個滑桿拉動（input）都即時更新設定', async () => {
    const doc = fakeDocument();
    /** @type {Record<string, Function[]>} */
    const gestures = {};
    const fetched = /** @type {string[]} */ ([]);
    const param = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
    const node = () => ({ gain: param(), connect() {}, disconnect() {}, start() {}, stop() {} });
    class FakeContext {
      constructor() { this.state = 'suspended'; this.currentTime = 0; this.destination = {}; }
      addEventListener() {}
      resume() { this.state = 'running'; return Promise.resolve(); }
      createGain() { return node(); }
      createBufferSource() { return node(); }
      decodeAudioData() { return Promise.resolve({ length: 100, sampleRate: 100 }); }
    }
    const env = /** @type {any} */ ({
      document: Object.assign(doc, {
        addEventListener(/** @type {string} */ type, /** @type {Function} */ fn) { (gestures[type] ??= []).push(fn); },
        removeEventListener() {},
      }),
      location: { search: '' },
      AudioContext: FakeContext,
      performance: { now: () => 0 },
      fetch: async (/** @type {string} */ path) => { fetched.push(path); return { ok: true, status: 200, arrayBuffer: async () => path }; },
    });
    const feature = createMusicFeature(env);
    const ctx = musicCtx('zh-TW');
    feature.init(ctx);
    for (const fn of gestures.pointerup ?? []) fn({ type: 'pointerup' });
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    const panel = { sections: [], footer: /** @type {any[]} */ ([]), focus: null };
    feature.settings(ctx, panel);
    const root = panel.footer[0];
    const selectFile = content.audio.sfx.select;
    const plays = () => fetched.filter((f) => f === selectFile).length;
    const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

    const music = find({ children: [root] }, (n) => n.id === 'music-vol-music');
    const sfx = find({ children: [root] }, (n) => n.id === 'music-vol-sfx');
    music.value = '40';
    music.fire('input');
    sfx.value = '60';
    sfx.fire('input');
    await flush();
    expect(ctx.store.ext.music).toMatchObject({ music: 0.4, sfx: 0.6 });
    expect(plays()).toBe(0);

    music.fire('change');
    await flush();
    expect(plays()).toBe(0);
    sfx.fire('change');
    await flush();
    expect(plays()).toBe(1);
  });
});
