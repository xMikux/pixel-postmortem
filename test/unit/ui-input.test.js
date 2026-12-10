// 介面與輸入修正（試玩回饋第 1、2、4、12、27 項）。
// 測試環境是 node（沒有 DOM），這裡用一個很小的假 DOM 只模擬用得到的部分。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { content, dicts } from '../helpers/content.js';
import { createI18n } from '../../public/js/engine/i18n.js';
import { KINDS, DRAGON_KIND } from '../../public/js/game/progress.js';
import { bindInput } from '../../public/js/engine/input.js';
import { createDialogBox } from '../../public/js/ui/dialog.js';
import { createHud } from '../../public/js/ui/hud.js';
import joystickSettings from '../../public/js/game/features/joystick-settings.js';

// ── 假 DOM ──
class FakeElement {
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
    for (const n of nodes) {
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

const fakeDoc = {
  body: new FakeElement('body'),
  activeElement: null,
  addEventListener() {},
  createElement: (tag) => new FakeElement(tag),
  getElementById(id) {
    const walk = (n) => (n.id === id ? n : n.children.map(walk).find(Boolean) ?? null);
    return walk(fakeDoc.body);
  },
};

/** @param {string} tag @param {string} id @param {FakeElement} parent */
function add(parent, tag, id = '') {
  const node = new FakeElement(tag);
  node.id = id;
  parent.append(node);
  return node;
}

/** 搭出 index.html 裡用得到的骨架。 */
function buildPage() {
  fakeDoc.body = new FakeElement('body');
  fakeDoc.activeElement = fakeDoc.body;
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

const zh = () => createI18n(dicts, 'zh-TW');
const en = () => createI18n(dicts, 'en');
const $ = (id) => fakeDoc.getElementById(id);
const footLabels = () => $('sheet-foot').children.map((b) => b.textContent);

function mobileInput(lang = 'zh-TW') {
  const i18n = createI18n(dicts, lang);
  const canvas = $('game');
  const keys = new FakeElement();
  vi.stubGlobal('addEventListener', keys.addEventListener.bind(keys));
  const dialog = createDialogBox({
    root: $('dialogue'), speaker: $('speaker'), portrait: $('portrait'), text: $('dialogue-text'), next: $('dialogue-next'),
  }, { reduced: () => false, onClose: () => {} });
  const scene = content.scenes.lobby;
  const player = { pos: [320, 268], target: null, targetObj: null, marker: null };
  const ctx = {
    canvas, dialog, i18n, t: i18n.t, world: content.world, game: { scene, player },
    held: new Set(), sheet: { isOpen: false }, running: true, busy: false, focus: null, visible: [],
    replaying: () => false, view: () => ({ camX: 120, camY: 0, viewW: 400, viewH: 360 }),
    interact: vi.fn(), persist: vi.fn(),
  };
  const sample = bindInput(ctx);
  const point = (type, x, y, id = 1, pointerType = 'touch') => canvas.emit(type, {
    clientX: x, clientY: y, pointerId: id, pointerType, preventDefault() {},
  });
  const activateKey = (code) => keys.emit('keydown', { code, target: fakeDoc.body, preventDefault() {} });
  return { ctx, player, sample, point, activateKey, updateDock: createHud(ctx).updateDock };
}

describe('手機虛擬搖桿', () => {
  it('左半邊不在按下時點地板，10 px 內放開才點，右半邊照常直接點', () => {
    const { point, player, sample } = mobileInput();
    point('pointerdown', 160, 600);
    point('pointermove', 166, 608);
    expect(player.target).toBeNull();
    expect(sample(false)).toBeNull();
    expect($('joystick').hidden).toBe(true);
    point('pointerup', 166, 608);
    expect(player.target).toEqual([280, 270]);
    point('pointerdown', 250, 600);
    expect(player.target).toEqual([370, 270]);
    point('pointermove', 280, 600);
    expect($('joystick').hidden).toBe(true);
  });

  it('放開時才超過門檻也不會誤點地板，滑鼠與關閉搖桿的手指仍立即點地板', () => {
    const { ctx, point, player } = mobileInput();
    point('pointerdown', 160, 600);
    point('pointerup', 171, 600);
    expect(player.target).toBeNull();
    point('pointerdown', 160, 600, 1, 'mouse');
    expect(player.target).toEqual([280, 270]);
    Object.assign(ctx, { joystickEnabled: false });
    point('pointerdown', 165, 600);
    expect(player.target).toEqual([285, 270]);
    expect($('joystick').hidden).toBe(true);
  });

  it('超過 10 px 才拖曳，方向連續、速度至多 100%，回中心停下且放開不點地板', () => {
    const { point, player, sample } = mobileInput();
    point('pointerdown', 250, 600);
    expect(player.marker).not.toBeNull();
    point('pointerdown', 160, 600);
    point('pointermove', 171, 600);
    expect(player.target).toBeNull();
    expect(player.marker).toBeNull();
    expect($('joystick').hidden).toBe(false);
    expect(sample(false)).toEqual([11 / 36, 0]);
    point('pointermove', 172, 616);
    expect(sample(false)).toEqual([12 / 36, 16 / 36]);
    point('pointermove', 190, 640);
    expect(sample(false)).toEqual([0.6, 0.8]);
    point('pointermove', 160, 600);
    expect(sample(false)).toEqual([0, 0]);
    point('pointerup', 160, 600);
    expect(sample(false)).toBeNull();
    expect(player.target).toBeNull();
    expect($('joystick').hidden).toBe(true);
  });

  it('其他手指不會改變方向或結束搖桿，原先手指取消時收起', () => {
    const { point, sample } = mobileInput();
    point('pointerdown', 160, 600);
    point('pointermove', 178, 600);
    point('pointerdown', 175, 600, 2);
    point('pointermove', 140, 612, 2);
    point('pointerup', 140, 612, 2);
    expect(sample(false)).toEqual([0.5, 0]);
    point('pointercancel', 178, 600);
    expect(sample(false)).toBeNull();
    expect($('joystick').hidden).toBe(true);
  });

  it.each(['dialog', 'sheet', 'busy', 'disabled', 'freeze'])('%s 時拖曳不會顯示搖桿或送出方向', (blocked) => {
    const { ctx, point, sample } = mobileInput();
    const frozen = blocked === 'freeze';
    if (blocked === 'dialog') ctx.dialog.show({ speaker: '', portrait: null, lines: ['第一句', '第二句'] }, performance.now());
    if (blocked === 'sheet') ctx.sheet.isOpen = true;
    if (blocked === 'busy') ctx.busy = true;
    if (blocked === 'disabled') Object.assign(ctx, { joystickEnabled: false });
    sample(frozen);
    point('pointerdown', 160, 600);
    point('pointermove', 190, 600);
    expect(sample(frozen)).toBeNull();
    expect($('joystick').hidden).toBe(true);
  });

  it('重播進行中可用搖桿，也可輕點地板', () => {
    const { ctx, player, point, sample } = mobileInput();
    ctx.replaying = () => true;
    point('pointerdown', 160, 600);
    point('pointerup', 160, 600);
    expect(player.target).toEqual([280, 270]);
    point('pointerdown', 160, 600);
    point('pointermove', 178, 600);
    expect(sample(false)).toEqual([0.5, 0]);
    expect($('joystick').hidden).toBe(false);
    expect(player.target).toBeNull();
  });

  it.each(['結算', '面板'])('重播%s會收起搖桿並停止送出方向', (blocked) => {
    const { ctx, point, sample } = mobileInput();
    ctx.replaying = () => true;
    point('pointerdown', 160, 600);
    point('pointermove', 178, 600);
    expect(sample(false)).toEqual([0.5, 0]);
    ctx.sheet.isOpen = blocked === '面板';
    expect(sample(true)).toBeNull();
    expect($('joystick').hidden).toBe(true);
    point('pointerdown', 160, 600);
    point('pointermove', 195, 600);
    expect(sample(true)).toBeNull();
    expect($('joystick').hidden).toBe(true);
  });

  it('打開面板會中止已啟動的搖桿，即使在放開前關掉面板也不觸發輕點', () => {
    const { ctx, player, point, sample } = mobileInput();
    point('pointerdown', 160, 600);
    point('pointermove', 178, 600);
    ctx.sheet.isOpen = true;
    expect(sample(true)).toBeNull();
    expect($('joystick').hidden).toBe(true);
    ctx.sheet.isOpen = false;
    point('pointerup', 160, 600);
    expect(player.target).toBeNull();
  });

  it('開關只給觸控裝置，預設開並在清除進度後保留本機偏好', () => {
    const { ctx } = mobileInput();
    let ext;
    Object.assign(ctx, { featureData: () => ext, setFeatureData: (_id, value) => { ext = value; } });
    const panel = { sections: [], footer: [], focus: null };
    vi.stubGlobal('navigator', { maxTouchPoints: 0 });
    expect(joystickSettings.settings(ctx, panel)).toBe(panel);
    vi.stubGlobal('navigator', { maxTouchPoints: 2 });
    joystickSettings.init(ctx);
    const [box] = joystickSettings.settings(ctx, panel).sections;
    const [, button] = box.children;
    expect(button.attrs['aria-label']).toBe('虛擬搖桿');
    expect(button.attrs['aria-checked']).toBe('true');
    button.click();
    expect(button.attrs['aria-checked']).toBe('false');
    expect(ext).toEqual({ enabled: false });
    const reloaded = { ...ctx };
    joystickSettings.init(reloaded);
    expect(reloaded.joystickEnabled).toBe(false);
    ext = undefined;
    joystickSettings.onStart(ctx);
    expect(ext).toEqual({ enabled: false });
    button.click();
    expect(ext).toBeUndefined();
  });
});

describe('調查按鈕推進對話', () => {
  it.each([['zh-TW', '下一句', '關閉'], ['en', 'Next', 'Close']])('%s：補完字、用空白鍵換到最後一句、再關閉', (lang, next, close) => {
    const { ctx, updateDock, activateKey } = mobileInput(lang);
    const lines = ['The first line is still being typed.', 'The final line.'];
    const act = $('act-btn');
    vi.spyOn(performance, 'now').mockReturnValue(100);
    try {
      ctx.dialog.show({ speaker: '', portrait: null, lines }, 100);
      updateDock();
      expect(act.disabled).toBe(false);
      expect(act.textContent).toBe(next);
      act.click();
      expect($('dialogue-text').textContent).toBe(lines[0]);
      activateKey('Space');
      updateDock();
      expect(act.textContent).toBe(close);
      expect(ctx.dialog.lastLine).toBe(true);
      activateKey('Enter');
      expect($('dialogue-text').textContent).toBe(lines[1]);
      act.click();
      updateDock();
      expect(ctx.dialog.open).toBe(false);
      expect(act.disabled).toBe(true);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('對話時拖曳不換句，左半邊輕點才推進；面板開著時停用調查按鈕', () => {
    const { ctx, updateDock, point } = mobileInput();
    ctx.dialog.show({ speaker: '', portrait: null, lines: ['一', '二'] }, performance.now() - 1000);
    point('pointerdown', 160, 600);
    point('pointermove', 180, 600);
    point('pointerup', 180, 600);
    expect(ctx.dialog.lastLine).toBe(false);
    point('pointerdown', 160, 600);
    expect(ctx.dialog.lastLine).toBe(false);
    point('pointerup', 160, 600);
    expect(ctx.dialog.lastLine).toBe(true);
    updateDock();
    expect($('act-btn').disabled).toBe(false);
    ctx.sheet.isOpen = true;
    updateDock();
    expect($('act-btn').disabled).toBe(true);
  });
});

// ── 第 4 項：打字機不先露出上一段的全文 ──
describe('第 4 項：對話框一打開就從第一個字開始打', () => {
  const els = () => ({
    root: new FakeElement(), speaker: new FakeElement(), portrait: new FakeElement('img'),
    text: new FakeElement('p'), next: new FakeElement(),
  });

  it('第二次打開時，第一幀不會留著上一段的字', () => {
    const e = els();
    const box = createDialogBox(e, { reduced: () => false, onClose: () => {} });
    box.show({ speaker: 'A', portrait: null, lines: ['第一段對話的全文'] }, 0);
    box.render(10_000); // 打完
    expect(e.text.textContent).toBe('第一段對話的全文');
    box.close();
    expect(e.text.textContent).toBe('');
    box.show({ speaker: 'A', portrait: null, lines: ['第一段對話的全文'] }, 20_000);
    expect(e.root.hidden).toBe(false);
    expect(e.text.textContent).toBe(''); // 修之前這裡是整段全文
    box.render(20_000 + 100); // 0.1 秒＝3 個字
    expect(e.text.textContent).toBe('第一段');
  });

  it('還開著的時候換一段新的（afterDialog 接下一段）也從頭打', () => {
    const e = els();
    const box = createDialogBox(e, { reduced: () => false, onClose: () => {} });
    box.show({ speaker: '', portrait: null, lines: ['很長很長的一句'] }, 0);
    box.render(5_000);
    box.show({ speaker: '', portrait: null, lines: ['下一句'] }, 6_000);
    expect(e.text.textContent).toBe('');
  });

  it('減少動態效果時一打開就是全文', () => {
    const e = els();
    const box = createDialogBox(e, { reduced: () => true, onClose: () => {} });
    box.show({ speaker: '', portrait: null, lines: ['全文'] }, 0);
    expect(e.text.textContent).toBe('全文');
  });
});

// ── 第 1 項：一個面板只有一個關閉鈕；空白鍵／Esc／點擊都能關 ──
describe('第 1 項：彩蛋面板只有一個關閉鈕', async () => {
  const { createSheet } = await import('../../public/js/ui/sheet.js');

  it('底下有「關閉」時藏起右上角的關閉鈕，焦點在底下那顆', () => {
    const i18n = zh();
    const sheet = createSheet(i18n, content);
    sheet.showPanel({ kind: 'egg', title: '彩蛋', nodes: [], buttons: [{ label: i18n.t('ui.close') }] });
    expect($('sheet-close').hidden).toBe(true);
    expect(footLabels()).toEqual([i18n.t('ui.close')]);
    expect(fakeDoc.activeElement).toBe($('sheet-foot').children[0]);
  });

  it('龍的專屬卡（showEgg）也只有一個關閉', () => {
    const sheet = createSheet(zh(), content);
    sheet.showEgg(content.dragon?.card ?? { title: 'x', body: 'y' });
    expect($('sheet-close').hidden).toBe(true);
    expect($('sheet-foot').children).toHaveLength(1);
  });

  it('底下有按鈕（不管叫什麼，例如設定的「回選單」）右上角的關閉鈕就藏起來；只有右上關閉的面板（地圖）照舊有，換面板時也會再出現（FX26）', () => {
    const i18n = zh();
    const sheet = createSheet(i18n, content);
    sheet.showPanel({ kind: 'egg', title: '彩蛋', nodes: [], buttons: [{ label: i18n.t('ui.close') }] });
    sheet.close();
    sheet.showPanel({ kind: 'settings', title: '設定', nodes: [], buttons: [{ label: i18n.t('ui.backToMenu'), onClick: () => {} }] });
    expect($('sheet-close').hidden).toBe(true);
    sheet.close();
    sheet.showMap({ groups: [], onPick: () => {} });
    expect($('sheet-close').hidden).toBe(false);
  });

  it('點底下的關閉、Esc（dismiss）、空白鍵（沒有聚焦控制項時按預設按鈕）都會關', () => {
    const i18n = zh();
    const sheet = createSheet(i18n, content);
    const open = () => sheet.showPanel({ kind: 'egg', title: '彩蛋', nodes: [], buttons: [{ label: i18n.t('ui.close') }] });
    open();
    $('sheet-foot').children[0].click();
    expect(sheet.isOpen).toBe(false);
    open();
    sheet.dismiss();
    expect(sheet.isOpen).toBe(false);
    open();
    fakeDoc.activeElement = fakeDoc.body; // 點過卡片的字，焦點離開按鈕
    expect(sheet.activateDefault()).toBe(true);
    expect(sheet.isOpen).toBe(false);
  });

  it('只有右上關閉鈕的面板（地圖）沒有預設動作，空白鍵不會把它關掉', () => {
    const sheet = createSheet(zh(), content);
    sheet.showMap({ groups: [], onPick: () => {} });
    expect(sheet.activateDefault()).toBe(false);
    expect(sheet.isOpen).toBe(true);
  });
});

// ── 第 2 項：滑鼠點過的 HUD 按鈕不留焦點 ──
describe('第 2 項：面板關掉後焦點不還給滑鼠點過的 HUD 按鈕', async () => {
  const { createSheet } = await import('../../public/js/ui/sheet.js');
  const { keyBelongsToControl } = await import('../../public/js/engine/input.js');

  it('滑鼠點「地圖」→ 關掉：焦點不回到地圖按鈕', () => {
    const sheet = createSheet(zh(), content);
    const btn = $('map-btn');
    btn.focus();
    btn.focusVisible = false; // 滑鼠點的
    sheet.showMap({ groups: [], onPick: () => {} });
    sheet.dismiss();
    expect(fakeDoc.activeElement).not.toBe(btn);
  });

  it('用鍵盤 Tab 過去再按的：關掉後焦點照樣還回去', () => {
    const sheet = createSheet(zh(), content);
    const btn = $('map-btn');
    btn.focus();
    btn.focusVisible = true;
    sheet.showMap({ groups: [], onPick: () => {} });
    sheet.dismiss();
    expect(fakeDoc.activeElement).toBe(btn);
  });

  it('標題畫面上的按鈕（不在 #app 裡）照樣還焦點', () => {
    const sheet = createSheet(zh(), content);
    const btn = $('btn-settings');
    btn.focus();
    sheet.showPanel({ kind: 'settings', title: '設定', nodes: [] });
    sheet.dismiss();
    expect(fakeDoc.activeElement).toBe(btn);
  });

  it('空白鍵：滑鼠點過的 HUD 按鈕交給遊戲；用鍵盤移過去的、面板裡的按鈕、文字欄位交給元素自己', () => {
    const btn = $('map-btn');
    btn.focus();
    btn.focusVisible = false;
    expect(keyBelongsToControl(btn)).toBe(false);
    btn.focusVisible = true;
    expect(keyBelongsToControl(btn)).toBe(true);
    expect(keyBelongsToControl(add($('sheet-foot'), 'button'))).toBe(true);
    expect(keyBelongsToControl(add($('sheet-body'), 'input'))).toBe(true);
    expect(keyBelongsToControl(add($('app'), 'textarea'))).toBe(true);
    expect(keyBelongsToControl(fakeDoc.body)).toBe(false);
    expect(keyBelongsToControl(null)).toBe(false);
  });
});

// ── 第 12 項：新道具列 ──
describe('第 12 項：找到彩蛋時的新道具列', async () => {
  const { unlockList } = await import('../../public/js/game/features/eggs.js');
  const items = content.eggs.items;
  const pick = (...ids) => ids.map((id) => items.find((it) => it.id === id));
  const texts = (node) => [node._text, ...node.children.flatMap(texts)]; // 每個節點自己的字（不含子節點）

  for (const make of [zh, en]) {
    it(`兩樣：標題寫一次數量、每樣一格、只有自動舉起的那樣標「舉著」、說明只出現一次（${make().lang}）`, () => {
      const i18n = make();
      const ctx = { t: i18n.t, sprites: null };
      const box = unlockList(ctx, pick('candyapple', 'capsule'), 'capsule');
      const [head, list, note] = box.children;
      expect(head.textContent).toBe(i18n.t('eggs.unlock.headMany', { n: 2 }));
      expect(list.children.map((li) => li.dataset.item)).toEqual(['candyapple', 'capsule']);
      expect(list.children[0].children.map((c) => c.textContent)).toEqual(['', i18n.t('eggs.item.candyapple')]);
      expect(list.children[1].children.at(-1).textContent).toBe(i18n.t('eggs.items.holding'));
      expect(note.textContent).toBe(i18n.t('eggs.unlock.note'));
      const own = texts(box);
      expect(own.filter((x) => x === i18n.t('eggs.unlock.note'))).toHaveLength(1); // 說明只有一次
      expect(own.filter((x) => x === i18n.t('eggs.items.holding'))).toHaveLength(1); // 「舉著」只有一樣
    });

    it(`一樣：標題不寫數量（${make().lang}）`, () => {
      const i18n = make();
      const box = unlockList({ t: i18n.t, sprites: null }, pick('straw'), 'straw');
      expect(box.children[0].textContent).toBe(i18n.t('eggs.unlock.head'));
      expect(box.children[1].children).toHaveLength(1);
    });
  }

  it('舊的長句（每樣都重複「拿到道具……」）已經拿掉，新字串中英都有', () => {
    for (const lang of ['zh-TW', 'en']) {
      const i18n = createI18n(dicts, lang);
      expect(i18n.has('eggs.itemUnlocked')).toBe(false);
      for (const key of ['eggs.unlock.head', 'eggs.unlock.headMany', 'eggs.unlock.note']) expect(i18n.has(key)).toBe(true);
    }
  });
});

// ── 第 27 項：沒取名就用角色的預設名 ──
describe('第 27 項：沒取名時頭上名牌用角色的預設名', async () => {
  const { playerName } = await import('../../public/js/ui/title.js');

  it('每個可選角色（含小龍）中英文都有預設名，而且不重複、不超過暱稱長度', () => {
    for (const lang of ['zh-TW', 'en']) {
      const i18n = createI18n(dicts, lang);
      const names = [...KINDS, DRAGON_KIND].map((kind) => {
        expect(i18n.has(`title.defaultName.${kind}`)).toBe(true);
        return i18n.t(`title.defaultName.${kind}`);
      });
      expect(new Set(names).size).toBe(names.length);
      for (const n of names) expect(Array.from(n).length).toBeLessThanOrEqual(12);
    }
    expect(zh().t('title.defaultName.dragon')).toBe('Efina');
    expect(en().t('title.defaultName.dragon')).toBe('Efina');
  });

  it('沒填暱稱用角色的預設名；有填就用暱稱；空白不算有填', () => {
    const t = zh().t;
    expect(playerName({ kind: 'octopus', name: '' }, t)).toBe(t('title.defaultName.octopus'));
    expect(playerName({ kind: 'octopus', name: '   ' }, t)).toBe(t('title.defaultName.octopus'));
    expect(playerName({ kind: 'nope', name: '' }, t)).toBe(t('title.defaultName.robot'));
    expect(playerName({ kind: 'octopus', name: '小明' }, t)).toBe('小明');
    expect(playerName({ kind: 'cloud', name: 'efina' }, t)).toBe('efina');
    expect(playerName({ kind: 'cloud', name: '' }, en().t)).toBe('Puff');
  });

  it('標題畫面的暱稱欄提示有預設名', () => {
    expect(zh().t('title.nicknameDefault', { name: '葡萄' })).toContain('葡萄');
    expect(en().t('title.nicknameDefault', { name: 'Grape' })).toContain('Grape');
  });
});
