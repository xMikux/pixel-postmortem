// 面板只留一個出口。
// 規則（ui/sheet.js 集中處理）：底下有按鈕（或翻頁面板最後一頁自帶的「完成」）→ 右上 ✕ 藏起來；都沒有 → ✕ 是唯一出口。
// Esc＝最安全的那個出口：只有一顆按鈕時就是它；有好幾顆時是標了 escape 的那顆；沒有按鈕時就是 ✕。
// 測試環境是 node（沒有 DOM），用一個很小的假 DOM 跑真的 sheet.js，再把真的功能模組（柱子、結論、防線）開的面板丟進去。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import { createSheet } from '../../public/js/ui/sheet.js';
import plaza from '../../public/js/game/features/plaza.js';
import defense from '../../public/js/game/features/defense.js';
import { content, dicts } from '../helpers/content.js';

const zh = createI18n(dicts, 'zh-TW');

// ── 假 DOM ──
class El {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase(); this.id = ''; this.className = ''; this.hidden = false; this.disabled = false;
    this.children = []; this.parentNode = null; this.dataset = {}; this.listeners = {}; this._t = ''; this.scrollTop = 0;
  }
  get classList() {
    const names = () => this.className.split(/\s+/).filter(Boolean);
    return {
      add: (...list) => { this.className = [...new Set([...names(), ...list])].join(' '); },
      remove: (...list) => { this.className = names().filter((name) => !list.includes(name)).join(' '); },
    };
  }
  get textContent() { return this._t + this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this.children = []; this._t = String(v); }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === doc.body; }
  append(...nodes) { for (const n of nodes) { n.parentNode = this; this.children.push(n); } }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  setAttribute() {}
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  click() { if (!this.disabled) for (const fn of this.listeners.click ?? []) fn({ target: this, currentTarget: this }); }
  focus() { doc.activeElement = this; }
  blur() {}
  contains(node) { for (let n = node; n; n = n.parentNode) if (n === this) return true; return false; }
  closest() { return null; }
  matches() { return false; }
}
const doc = { body: new El('body'), activeElement: null, createElement: (tag) => new El(tag), getElementById(id) {
  const walk = (n) => (n.id === id ? n : n.children.map(walk).find(Boolean) ?? null);
  return walk(doc.body);
} };
const $ = (id) => doc.getElementById(id);

let saved;
beforeEach(() => {
  saved = globalThis.document;
  globalThis.document = doc;
  doc.body = new El('body');
  doc.activeElement = doc.body;
  const sheetEl = new El('div'); sheetEl.id = 'sheet'; sheetEl.hidden = true;
  doc.body.append(sheetEl);
  for (const [tag, id] of [['h2', 'sheet-title'], ['button', 'sheet-close'], ['div', 'sheet-tabs'], ['div', 'sheet-body'], ['footer', 'sheet-foot']]) {
    const n = new El(tag); n.id = id; sheetEl.append(n);
  }
});
afterEach(() => { globalThis.document = saved; });

/** 畫面上看得到的出口：右上 ✕（沒藏的話）加底下的按鈕。 */
const exits = () => [
  ...($('sheet-close').hidden ? [] : ['✕']),
  ...$('sheet-foot').children.map((b) => b.textContent),
];

/**
 * 「只有一個關閉出口」：✕ 跟底下的按鈕不會同時出現；兩邊都沒有的面板（沒有出口）不存在。
 * @param {ReturnType<typeof createSheet>} sheet @param {{ buttons?: boolean, bodyExit?: boolean }} [want]
 */
function oneExit(sheet, { bodyExit = false } = {}) {
  const list = exits();
  const foot = $('sheet-foot').children.length;
  if (foot) expect(list, '底下有按鈕時右上 ✕ 要藏起來').not.toContain('✕');
  else if (!bodyExit) expect(list, '底下沒有按鈕時右上 ✕ 是唯一出口').toEqual(['✕']);
  expect(list.length + (bodyExit ? 1 : 0), '至少有一個出口').toBeGreaterThan(0);
  expect(sheet.isOpen).toBe(true);
}

describe('sheet 內建各種面板，畫面上只有一個關閉出口', () => {
  it('證據卡（showCards）：只有「收進背包」；Esc＝按它，連續兩張都一樣', () => {
    const sheet = createSheet(zh, content);
    const ids = Object.keys(content.cards).slice(0, 2);
    let done = 0;
    sheet.showCards(ids, () => { done += 1; });
    expect(exits()).toEqual([zh.t('ui.takeCard')]);
    expect(doc.activeElement).toBe($('sheet-foot').children[0]);
    sheet.dismiss(); // Esc＝收下第一張，不是跳過
    expect(exits()).toEqual([zh.t('ui.takeCard')]);
    expect(done).toBe(0);
    $('sheet-foot').children[0].click(); // 按鈕＝收下第二張
    expect(sheet.isOpen).toBe(false);
    expect(done).toBe(1);
  });

  it('龍的專屬卡（showEgg）：只有「關閉」，Esc、按鈕都關掉', () => {
    const sheet = createSheet(zh, content);
    sheet.showEgg({ title: 'x', body: 'y' });
    expect(exits()).toEqual([zh.t('ui.close')]);
    sheet.dismiss();
    expect(sheet.isOpen).toBe(false);
  });

  it('沒有底下按鈕的面板（地圖、背包、選單、圖鑑、設定從標題打開）：✕ 是唯一出口，Esc＝✕', () => {
    const sheet = createSheet(zh, content);
    /** @type {[string, () => void][]} */
    const rows = [
      ['map', () => sheet.showMap({ groups: [], onPick: () => {} })],
      ['bag', () => sheet.showBag({ cards: [], dragon: null })],
      ['menu', () => sheet.showPanel({ kind: 'menu', title: '選單', nodes: [] })],
      ['eggbook', () => sheet.showPanel({ kind: 'eggbook', title: '圖鑑', nodes: [] })],
      ['settings', () => sheet.showPanel({ kind: 'settings', title: '設定', nodes: [], buttons: [] })],
      ['causes-pick', () => sheet.showPanel({ kind: 'causes-pick', title: '選卡', nodes: [], buttons: [] })],
    ];
    for (const [kind, open] of rows) {
      open();
      expect(sheet.kind, kind).toBe(kind);
      expect(exits(), kind).toEqual(['✕']);
      expect($('sheet-close').textContent, kind).toBe(zh.t('ui.close'));
      sheet.dismiss(); // Esc
      expect(sheet.isOpen, kind).toBe(false);
    }
  });

  it('設定（遊戲中）只有「回選單」：✕ 藏起來，Esc＝按它（回到選單）', () => {
    const sheet = createSheet(zh, content);
    let back = 0;
    sheet.showPanel({ kind: 'settings', title: '設定', nodes: [], buttons: [{ label: zh.t('ui.backToMenu'), onClick: () => { back += 1; }, primary: false }] });
    expect(exits()).toEqual([zh.t('ui.backToMenu')]);
    sheet.dismiss();
    expect(back).toBe(1);
    expect(sheet.isOpen).toBe(false);
  });

  it('「關閉」按鈕的面板（彩蛋獎勵、成就）：只有底下的「關閉」', () => {
    const sheet = createSheet(zh, content);
    for (const kind of ['egg', 'achievements', 'causes-impact']) {
      sheet.showPanel({ kind, title: kind, nodes: [], buttons: [{ label: zh.t('ui.close') }] });
      expect(exits(), kind).toEqual([zh.t('ui.close')]);
      sheet.dismiss();
      expect(sheet.isOpen, kind).toBe(false);
    }
  });

  it('重播失敗（showLost）：「離開」「重來」兩顆決定去向，✕ 藏起來；Esc＝離開（不懲罰、不重來）', () => {
    const sheet = createSheet(zh, content);
    const calls = [];
    sheet.showLost('被抓到了', { retry: () => calls.push('retry'), leave: () => calls.push('leave') });
    expect(exits()).toEqual([zh.t('ui.leave'), zh.t('ui.retry')]);
    sheet.dismiss();
    expect(calls).toEqual(['leave']);
    sheet.showLost('x', { retry: () => calls.push('retry'), leave: () => calls.push('leave') });
    $('sheet-foot').children[0].click();
    expect(calls).toEqual(['leave', 'leave']);
    sheet.showLost('x', { retry: () => calls.push('retry'), leave: () => calls.push('leave') });
    $('sheet-foot').children[1].click();
    expect(calls.at(-1)).toBe('retry');
  });

  it('有好幾顆按鈕的一般面板：標了 escape 的那顆是 Esc 的去向；沒標又沒 onClose 時只是關掉', () => {
    const sheet = createSheet(zh, content);
    const calls = [];
    sheet.showPanel({
      kind: 'x', title: 'x', nodes: [],
      buttons: [{ label: '蓋', onClick: () => calls.push('build') }, { label: '關閉', primary: false, escape: true, onClick: () => calls.push('close') }],
    });
    oneExit(sheet);
    expect(exits()).toEqual(['蓋', '關閉']);
    sheet.dismiss();
    expect(calls).toEqual(['close']); // Esc 不會誤蓋
    expect(sheet.isOpen).toBe(false);
  });

  it('翻頁面板（無底下按鈕）：前面幾頁 ✕ 是出口；最後一頁「完成」自帶出口，✕ 讓位；Esc 一直都關得掉', () => {
    const sheet = createSheet(zh, content);
    let closed = 0;
    sheet.showPanel({ kind: 'pager', title: 'p', nodes: [], onClose: () => { closed += 1; } });
    oneExit(sheet);
    expect(exits()).toEqual(['✕']);
    sheet.setBodyExit(true); // 翻到最後一頁
    expect(exits()).toEqual([]);
    oneExit(sheet, { bodyExit: true });
    sheet.setBodyExit(false); // 翻回去
    expect(exits()).toEqual(['✕']);
    sheet.setBodyExit(true);
    sheet.dismiss();
    expect(closed).toBe(1);
    // 下一個面板不會繼承上一個面板的「自帶出口」
    sheet.showMap({ groups: [], onPick: () => {} });
    expect(exits()).toEqual(['✕']);
  });

  it('換面板時 ✕ 會再出現：有按鈕的面板關掉後，沒按鈕的面板照樣有 ✕', () => {
    const sheet = createSheet(zh, content);
    sheet.showPanel({ kind: 'egg', title: 'e', nodes: [], buttons: [{ label: '關閉' }] });
    expect($('sheet-close').hidden).toBe(true);
    sheet.close();
    sheet.showBag({ cards: [], dragon: null });
    expect($('sheet-close').hidden).toBe(false);
  });
});

// ── 真的功能模組開的面板 ──

/** 把功能模組要開的面板丟進真的 sheet 的假 ctx。 */
function realCtx(extra = {}) {
  const sheet = createSheet(zh, content);
  const store = {};
  const ctx = {
    content, t: zh.t, sheet, replaying: () => false, persist() {},
    game: { inspected: new Set(), cards: Object.keys(content.cards), sceneId: 'sanctum' },
    markInspected: (id, scene = ctx.game.sceneId) => ctx.game.inspected.add(`${scene}/${id}`),
    featureData: (id) => store[id], setFeatureData: (id, v) => { store[id] = v; }, playTime: () => 0,
    getSave: () => ({ lang: 'zh-TW', inspected: [], cards: [], ext: store }),
    keepStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    showToast() {}, showBanner() {}, addFloat() {}, say(lines, speaker, then) { then?.(); },
    reduced: () => true, refreshObjects() {},
    ...extra,
  };
  return { ctx, sheet };
}

describe('真的功能模組開的面板', () => {
  it('柱子：只有「知道了」，Esc＝按它', () => {
    const { ctx, sheet } = realCtx();
    const pillar = content.scenes.sanctum.objects.find((o) => o.zt);
    expect(plaza.onInteract(ctx, pillar, { now: 0 })).toBe(true);
    expect(sheet.kind).toBe('pillar');
    expect(exits()).toEqual([zh.t('plaza.pillar.ok')]);
    sheet.dismiss();
    expect(sheet.isOpen).toBe(false);
  });

  it('結論 → 反思題 → 謝幕：每一頁都只有底下一顆按鈕；Esc＝那顆（不再從結論直接跳到謝幕）', () => {
    const { ctx, sheet } = realCtx();
    ctx.game.inspected = new Set(['sanctum/pillar-verify', 'sanctum/pillar-least']);
    plaza.onStart?.(ctx);
    plaza.onInteract(ctx, content.scenes.sanctum.objects.find((o) => o.id === 'pillar-assume'), { now: 0 });
    sheet.dismiss(); // 第三根柱子：Esc＝「知道了」，回到神域
    expect(sheet.isOpen).toBe(false);
    plaza.onInteract(ctx, content.scenes.sanctum.objects.find((o) => o.id === 'conclusion-stone'), { now: 0 });
    expect(sheet.kind).toBe('conclusion');
    expect(exits()).toEqual([zh.t('plaza.next')]);
    sheet.dismiss(); // Esc＝下一頁
    expect(sheet.kind).toBe('reflection');
    expect(exits()).toEqual([zh.t('plaza.next')]);
    sheet.dismiss();
    expect(sheet.kind).toBe('credits');
    expect(exits()).toEqual([zh.t('plaza.credits.back')]);
    sheet.dismiss();
    expect(sheet.isOpen).toBe(false);
  });

  it('防線說明：「蓋這道」跟「關閉」兩顆，✕ 藏起來；Esc＝關閉，不會誤蓋', () => {
    const { ctx, sheet } = realCtx({ content: { ...content } });
    const obj = content.scenes.defend.objects.find((o) => o.measure);
    expect(defense.onInteract(ctx, obj, { now: 0 })).toBe(true);
    expect(sheet.kind).toBe('defense-measure');
    expect(exits()).toHaveLength(2);
    expect($('sheet-foot').children.at(-1).textContent).toBe(zh.t('ui.close'));
    sheet.dismiss();
    expect(sheet.isOpen).toBe(false);
    expect(ctx.featureData('defend')?.built ?? []).toEqual([]);
  });
});

describe('面板離開時的 onRemoved', () => {
  it('Esc、底下按鈕、close() 直接收掉、被下一個面板取代：都叫一次，而且面板已經不在', () => {
    const sheet = createSheet(zh, content);
    /** @type {string[]} */
    const calls = [];
    const show = (name, buttons = []) => sheet.showPanel({
      kind: name, title: name, nodes: [], buttons, onRemoved: () => calls.push(`${name}:${sheet.kind === name ? 'still' : 'gone'}`),
    });
    show('esc');
    sheet.dismiss();
    show('button', [{ label: 'ok' }]);
    $('sheet-foot').children[0].click();
    show('close');
    sheet.close();
    show('replaced');
    sheet.showMap({ groups: [], onPick: () => {} });
    sheet.close();
    show('replaced-by-panel');
    show('last');
    sheet.close();
    sheet.close();
    expect(calls).toEqual(['esc:gone', 'button:gone', 'close:gone', 'replaced:gone', 'replaced-by-panel:gone', 'last:gone']);
  });
});

describe('面板有變時的 onChange（遊戲迴圈在面板開著時停著，靠它知道要再畫一幀）', () => {
  it('打開、換成另一個、關掉（Esc、按鈕、close()）各叫一次；沒開著時 close() 不叫', () => {
    const sheet = createSheet(zh, content);
    /** @type {(string | null)[]} */
    const seen = [];
    sheet.onChange = () => seen.push(sheet.kind);
    sheet.close();
    expect(seen).toEqual([]);
    sheet.showPanel({ kind: 'a', title: 'a', nodes: [], buttons: [{ label: 'ok' }] });
    sheet.showMap({ groups: [], onPick: () => {} });
    sheet.dismiss();
    sheet.showPanel({ kind: 'b', title: 'b', nodes: [], buttons: [{ label: 'ok', onClick: () => seen.push('clicked') }] });
    $('sheet-foot').children[0].click();
    sheet.showBag({ cards: [], dragon: null });
    sheet.close();
    sheet.close();
    // 按鈕：先關面板（叫 onChange）再做按鈕的事
    expect(seen).toEqual(['a', 'map', null, 'b', null, 'clicked', 'bag', null]);
  });

  it('證據卡一張接一張：每換一張叫一次，收完最後一張關掉再叫一次', () => {
    const sheet = createSheet(zh, content);
    /** @type {(string | null)[]} */
    const seen = [];
    sheet.onChange = () => seen.push(sheet.kind);
    const ids = Object.keys(content.cards).slice(0, 2);
    sheet.showCards(ids, () => seen.push('then'));
    sheet.dismiss();
    sheet.dismiss();
    expect(seen).toEqual(['card', 'card', null, 'then']);
  });
});
