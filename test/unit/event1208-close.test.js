// @ts-check
// 12/8 紀錄面板：不管怎麼關，看過的分頁都存檔一次、每頁都看過就解開成就一次。
// 以前存檔與解鎖寫在 showPanel 的 onClose，只有 Esc、✕、按鈕會叫；sheet.close() 直接收掉（回標題、選單的按鈕、
// 柱子選卡）或被別的面板取代時都會跳過。現在寫在 onRemoved，sheet 保證任何方式離開都只叫一次。
// 用真的 sheet.js、真的 panels.js 選單、真的 event1208 模組，跑在 ui-page.js 的假頁面上。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import feature, { ACHIEVEMENT, EVENT_ID, PAGES } from '../../public/js/game/features/event1208.js';
import { resetToasts } from '../../public/js/game/features/achievements.js';
import { createSheet } from '../../public/js/ui/sheet.js';
import { createPanels } from '../../public/js/ui/panels.js';
import { content } from '../helpers/content.js';
import { $, add, fakeDoc, useFakePage, zh } from '../helpers/ui-page.js';

useFakePage();

const ACH_ID = 'achievements'; // 成就模組在存檔 ext 裡的鍵

/** 掛在 window 上的監聽（event1208 的翻頁鍵盤）：加了幾個、拆了幾個。 @type {Map<string, any[]>} */
let windowListeners;
beforeEach(() => {
  windowListeners = new Map();
  vi.stubGlobal('addEventListener', (/** @type {any} */ type, /** @type {any} */ fn) => {
    const list = windowListeners.get(type) ?? [];
    list.push(fn);
    windowListeners.set(type, list);
  });
  vi.stubGlobal('removeEventListener', (/** @type {any} */ type, /** @type {any} */ fn) => {
    windowListeners.set(type, (windowListeners.get(type) ?? []).filter((/** @type {any} */ f) => f !== fn));
  });
  resetToasts();
  add(fakeDoc.body, 'span', 'save-warning'); // panels.js 的存檔提示
});
afterEach(() => resetToasts());

const listenerCount = () => [...windowListeners.values()].reduce((n, list) => n + list.length, 0);

/** 遊戲的 ctx（這個模組與 panels.js 用到的部分）：數 persist 與「解開 record-1208」各發生幾次。 */
/** @param {{ seen?: string[] }} [options] */
function gameCtx({ seen = [...PAGES] } = {}) {
  const i18n = zh();
  const sheet = createSheet(i18n, content);
  /** @type {any} */
  let save = { lang: 'zh-TW', scene: 'plaza', inspected: [], cards: [], ext: { [EVENT_ID]: { seen } } };
  const counts = { persist: 0, unlock: 0 };
  /** @type {any} */
  const ctx = {
    content, i18n, t: i18n.t, sheet,
    keepStorage: null, // 本機那份不寫（測試不碰 localStorage）
    running: true, busy: false, held: new Set(),
    game: { sceneId: 'plaza', inspected: new Set(), cards: [] },
    dialog: { open: false },
    features: { pipe: (/** @type {any} */ _name, /** @type {any} */ value) => value },
    getSave: () => save,
    featureData: (/** @type {any} */ id) => save.ext?.[id],
    setFeatureData: (/** @type {any} */ id, /** @type {any} */ value) => {
      if (id === ACH_ID && value?.[ACHIEVEMENT] && !save.ext?.[ACH_ID]?.[ACHIEVEMENT]) counts.unlock += 1;
      save = { ...save, ext: { ...save.ext, [id]: value } };
    },
    persist: () => { counts.persist += 1; return true; },
    markInspected: () => {},
    replaying: () => false,
    showToast: () => {},
    quitToMenu: () => {},
  };
  return { ctx, sheet, counts };
}

/** @type {any} */
const EMA = { id: 'ema', record: EVENT_ID };

/** 找某個 class 的元素（面板內容）。 @param {any} node @param {string} cls @returns {any} */
function find(node, cls) {
  if (String(node.className).split(' ').includes(cls)) return node;
  for (const child of node.children ?? []) {
    const hit = find(child, cls);
    if (hit) return hit;
  }
  return null;
}

/** 面板開著（看得到第一頁）。 */
function open(/** @type {any} */ ctx) {
  expect(feature.onInteract(ctx, EMA)).toBe(true);
  expect(ctx.sheet.kind).toBe(EVENT_ID);
  expect(listenerCount()).toBe(1); // 翻頁鍵盤
}

/** 關掉後：存檔一次、解鎖一次、鍵盤監聽拆掉、snapshot 說面板沒開。 */
function expectClosedOnce(/** @type {any} */ ctx, /** @type {any} */ counts) {
  expect(counts).toEqual({ persist: 1, unlock: 1 });
  expect(listenerCount()).toBe(0);
  expect(feature.snapshot(ctx, {})[EVENT_ID].open).toBe(false);
}

describe('12/8 紀錄面板：每一種關法都存檔、解鎖剛好一次', () => {
  it('最後一頁的「完成」按鈕', () => {
    const { ctx, counts } = gameCtx();
    open(ctx);
    const next = find($('sheet-body'), 'ev1208-next');
    for (let i = 0; i < PAGES.length - 1; i += 1) next.click();
    expect(counts).toEqual({ persist: 0, unlock: 0 }); // 翻頁時還沒存
    next.click(); // 完成
    expect(ctx.sheet.isOpen).toBe(false);
    expectClosedOnce(ctx, counts);
  });

  it('右上角的 ✕', () => {
    const { ctx, counts } = gameCtx();
    open(ctx);
    $('sheet-close').click();
    expect(ctx.sheet.isOpen).toBe(false);
    expectClosedOnce(ctx, counts);
  });

  it('Esc（input.js 呼叫 sheet.dismiss）', () => {
    const { ctx, sheet, counts } = gameCtx();
    open(ctx);
    sheet.dismiss();
    expectClosedOnce(ctx, counts);
    sheet.dismiss(); // 已經關了：再按一次什麼都不做
    expect(counts).toEqual({ persist: 1, unlock: 1 });
  });

  it('遊戲迴圈停下時由面板接手 Esc', () => {
    const { ctx, sheet, counts } = gameCtx();
    open(ctx);
    const [keydown] = windowListeners.get('keydown') ?? [];
    keydown({ code: 'Escape' });
    expect(sheet.kind).toBe(EVENT_ID);
    ctx.running = false;
    keydown({ code: 'Escape', altKey: true });
    expect(sheet.kind).toBe(EVENT_ID);
    keydown({ code: 'Escape' });
    expect(sheet.isOpen).toBe(false);
    expectClosedOnce(ctx, counts);
  });

  it('回標題（game.js 的 quitToMenu：onStop、存檔、停迴圈，最後 sheet.close() 直接收掉）', () => {
    const { ctx, sheet, counts } = gameCtx();
    open(ctx);
    ctx.running = false;
    sheet.close();
    expect(sheet.isOpen).toBe(false);
    expectClosedOnce(ctx, counts);
    sheet.close();
    expect(counts).toEqual({ persist: 1, unlock: 1 });
  });

  it('被遊戲選單取代，再按選單裡的項目（panels.js 的 sheet.close()）', () => {
    const { ctx, sheet, counts } = gameCtx();
    open(ctx);
    const panels = createPanels(/** @type {any} */ (ctx));
    panels.openMenu();
    expect(sheet.kind).toBe('menu');
    expectClosedOnce(ctx, counts); // 被取代的那一刻
    const item = $('sheet-body').children[0].children[0].children[0]; // 選單的第一顆（設定）
    item.click(); // sheet.close() 再打開設定
    expect(sheet.kind).toBe('settings');
    expect(counts).toEqual({ persist: 1, unlock: 1 });
  });

  it('被柱子選卡這類面板取代，再由它自己 sheet.close()（causes.js）', () => {
    const { ctx, sheet, counts } = gameCtx();
    open(ctx);
    sheet.showPanel({ kind: 'causes-pick', title: 'pick', nodes: [], buttons: [] });
    expectClosedOnce(ctx, counts);
    sheet.close();
    expect(counts).toEqual({ persist: 1, unlock: 1 });
  });

  it('再打開一次紀錄面板（自己取代自己）：舊的收尾一次，新的照常', () => {
    const { ctx, sheet, counts } = gameCtx();
    open(ctx);
    expect(feature.onInteract(ctx, EMA)).toBe(true);
    expect(counts).toEqual({ persist: 1, unlock: 1 });
    expect(listenerCount()).toBe(1); // 只剩新的那一個
    sheet.close();
    expect(counts).toEqual({ persist: 2, unlock: 1 }); // 第二次只存檔，成就已經解開
    expect(listenerCount()).toBe(0);
  });

  it('還沒每頁都看過：存檔照樣一次，不解鎖', () => {
    const { ctx, sheet, counts } = gameCtx({ seen: [] });
    open(ctx);
    sheet.close();
    expect(counts).toEqual({ persist: 1, unlock: 0 });
    expect(ctx.featureData(EVENT_ID).seen).toEqual(['photo']); // 第一頁記下來了
  });

  it('翻完每一頁之後用 sheet.close() 收掉：一樣解開（以前這樣會漏掉）', () => {
    const { ctx, sheet, counts } = gameCtx({ seen: [] });
    open(ctx);
    const next = find($('sheet-body'), 'ev1208-next');
    for (let i = 0; i < PAGES.length - 1; i += 1) next.click();
    sheet.close();
    expect(ctx.featureData(EVENT_ID).seen).toEqual([...PAGES]);
    expect(counts).toEqual({ persist: 1, unlock: 1 });
  });
});

describe('12/8 紀錄面板：開關很多次，window 上的監聽不會變多', () => {
  it('用各種方式開關 30 次，最後一個監聽都不留', () => {
    const { ctx, sheet } = gameCtx();
    const closers = [
      () => sheet.dismiss(),
      () => $('sheet-close').click(),
      () => sheet.close(),
      () => sheet.showPanel({ kind: 'other', title: 'x', nodes: [] }),
    ];
    for (let i = 0; i < 30; i += 1) {
      open(ctx);
      closers[i % closers.length]();
      expect(listenerCount(), `第 ${i + 1} 次`).toBe(0);
    }
  });
});

it('鍵盤和橫向滑動翻頁，直向捲動留在原頁，彩蛋可展開再收起', () => {
  const { ctx, sheet } = gameCtx({ seen: [] });
  open(ctx);
  const wrap = $('sheet-body').querySelector('.ev1208');
  const page = () => feature.snapshot(ctx, {})[EVENT_ID].page;
  const key = (/** @type {any} */ code, options = {}) => {
    const preventDefault = vi.fn();
    windowListeners.get('keydown')?.[0]({ code, preventDefault, ...options });
    return preventDefault;
  };
  const swipe = (/** @type {any} */ x, /** @type {any} */ y) => {
    wrap.fire('touchstart', { touches: [{ clientX: 200, clientY: 200 }] });
    wrap.fire('touchend', { changedTouches: [{ clientX: x, clientY: y }] });
  };
  try {
    expect(wrap.querySelector('.ev1208-prev').disabled).toBe(true);
    expect(key('ArrowRight', { altKey: true })).not.toHaveBeenCalled();
    expect(page()).toBe('photo');
    expect(key('ArrowRight')).toHaveBeenCalledOnce();
    expect(page()).toBe('numbers');
    swipe(175, 100);
    expect(page()).toBe('numbers');
    swipe(100, 200);
    expect(page()).toBe('players');
    expect(key('PageDown')).toHaveBeenCalledOnce();
    expect(page()).toBe('eggs');
    const toggle = () => wrap.querySelector('.ev1208-reveal');
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    toggle().click();
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    expect(fakeDoc.activeElement).toBe(toggle());
    toggle().click();
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    key('End');
    expect(page()).toBe('crowd');
    expect($('sheet-close').hidden).toBe(true);
    key('Home');
    expect(page()).toBe('photo');
    expect($('sheet-close').hidden).toBe(false);
  } finally {
    sheet.close();
  }
});

describe('小圖沒有網址時不設 src', () => {
  it('sprites 還沒載好：img 沒有 src（空字串會讓瀏覽器再抓一次目前的頁面）', () => {
    const { ctx } = gameCtx();
    open(ctx);
    find($('sheet-body'), 'ev1208-next').click(); // 第二頁有防線的小圖
    /** @type {any[]} */
    const icons = [];
    const walk = (/** @type {any} */ node) => {
      if (String(node.className).split(' ').includes('ev1208-icon')) icons.push(node);
      for (const child of node.children ?? []) walk(child);
    };
    walk($('sheet-body'));
    expect(icons.length).toBeGreaterThan(0);
    for (const icon of icons) expect('src' in icon).toBe(false);
  });

  it('有網址就照常設', () => {
    const { ctx } = gameCtx();
    ctx.sprites = { imageUrl: (/** @type {any} */ name) => `/sprites/${name}.png` };
    open(ctx);
    find($('sheet-body'), 'ev1208-next').click();
    expect(find($('sheet-body'), 'ev1208-icon').src).toMatch(/^\/sprites\/def-/);
  });
});
