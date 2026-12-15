// @ts-check
// 疊在遊戲上的面板（ui/sheet.js）畫出來的 DOM：拿卡、彩蛋卡、一般面板、地圖、背包三種分頁、重播失敗。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import { createSheet } from '../../public/js/ui/sheet.js';
import { content, dicts } from '../helpers/content.js';
import { fakeDocument } from '../helpers/dom-tree.js';

/** @type {any} */
let doc;
/** @type {any} */
let saved;
beforeEach(() => {
  saved = globalThis.document;
  doc = fakeDocument();
  globalThis.document = doc;
  const root = doc.createElement('div');
  root.id = 'sheet';
  root.hidden = true;
  doc.body.append(root);
  for (const [tag, id] of [['h2', 'sheet-title'], ['button', 'sheet-close'], ['div', 'sheet-tabs'], ['div', 'sheet-body'], ['footer', 'sheet-foot']]) {
    const n = doc.createElement(tag);
    n.id = id;
    root.append(n);
  }
  const opener = doc.createElement('button');
  opener.id = 'opener';
  doc.body.append(opener);
  opener.focus();
});
afterEach(() => {
  vi.restoreAllMocks();
  globalThis.document = saved;
});

/** @param {string} id */
const byId = (id) => doc.getElementById(id);
const zh = createI18n(dicts, 'zh-TW').t;
const shownCard = () => byId('sheet-body').querySelector('article[data-card]').dataset.card;

const cardIds = Object.keys(content.cards);
const sheetOf = (lang = 'zh-TW') => createSheet(createI18n(dicts, lang), content);

describe('直接觸碰畫布開啟面板的保護', () => {
  it('前 300 ms 攔截觸控啟動及背景觸控，滑鼠和鍵盤可立即啟動', () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const sheet = sheetOf();
    const root = doc.getElementById('sheet');
    const preventDefault = vi.fn();
    const stopPropagation = vi.fn();
    const click = (/** @type {string} */ pointerType) => root.fire('click', { pointerType, preventDefault, stopPropagation });
    sheet.showPanel({ kind: 'demo', title: 'Demo', nodes: [] });
    sheet.guardOpeningTouch();

    click('mouse');
    click(''); // 鍵盤產生的 click 沒有 pointerType
    expect(preventDefault).not.toHaveBeenCalled();
    expect(stopPropagation).not.toHaveBeenCalled();

    clock.mockReturnValue(1299);
    root.fire('touchstart', { preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    click('touch');
    expect(preventDefault).toHaveBeenCalledTimes(2);
    expect(stopPropagation).toHaveBeenCalledOnce();
    root.fire('pointerdown', { pointerType: 'touch', preventDefault, stopPropagation });
    expect(preventDefault).toHaveBeenCalledTimes(3);
    expect(stopPropagation).toHaveBeenCalledTimes(2);
    expect(sheet.isOpen).toBe(true);

    clock.mockReturnValue(1300);
    root.fire('touchstart', { preventDefault });
    click('touch');
    expect(preventDefault).toHaveBeenCalledTimes(3);
    expect(stopPropagation).toHaveBeenCalledTimes(2);
    root.fire('pointerdown', { pointerType: 'touch' });
    expect(sheet.isOpen).toBe(false);
  });

  it('關著時啟用保護不會影響下次開啟，換面板也會重置', () => {
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    const sheet = sheetOf();
    const root = doc.getElementById('sheet');
    const preventDefault = vi.fn();
    const open = () => sheet.showPanel({ kind: 'demo', title: 'Demo', nodes: [] });
    sheet.guardOpeningTouch();
    open();
    root.fire('touchstart', { preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
    sheet.guardOpeningTouch();
    open();
    root.fire('touchstart', { preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
  });
});

describe('面板的 DOM', () => {
  it('底部連結加入 Tab 循環，預設動作與 Esc 仍是原本的按鈕', () => {
    const sheet = sheetOf();
    const foot = doc.getElementById('sheet-foot');
    const footLink = doc.createElement('a');
    footLink.href = 'https://example.org/';
    const back = vi.fn();
    const open = () => sheet.showPanel({ kind: 'demo', title: '', nodes: [], footLink, buttons: [{ label: '返回', onClick: back }] });
    open();
    const button = foot.querySelector('button');
    expect(foot.children).toEqual([footLink, button]);
    expect(doc.getElementById('sheet-close').hidden).toBe(true);
    expect(doc.activeElement).toBe(button);
    // 假 DOM 沒有瀏覽器內建的 tabIndex。
    button.tabIndex = footLink.tabIndex = 0;
    const tab = (/** @type {boolean} */ shiftKey) => doc.listeners.keydown[0]({ key: 'Tab', shiftKey, preventDefault() {} });
    tab(false);
    expect(doc.activeElement).toBe(footLink);
    tab(true);
    expect(doc.activeElement).toBe(button);
    sheet.dismiss();
    expect(back).toHaveBeenCalledOnce();
    open();
    expect(sheet.activateDefault()).toBe(true);
    expect(back).toHaveBeenCalledTimes(2);
  });

  it('底部只有連結時仍保留右上關閉鈕', () => {
    const sheet = sheetOf();
    const footLink = doc.createElement('a');
    footLink.href = 'https://example.org/';
    sheet.showPanel({ kind: 'demo', title: '', nodes: [], footLink });
    const close = doc.getElementById('sheet-close');
    expect(doc.getElementById('sheet-foot').hidden).toBe(false);
    expect(close.hidden).toBe(false);
    expect(doc.activeElement).toBe(close);
    expect(sheet.activateDefault()).toBe(false);
  });

  it('拿到兩張證據卡：一張一張看，收完執行 then', () => {
    const sheet = sheetOf();
    const then = vi.fn();
    sheet.showCards(cardIds.slice(0, 2), then);
    expect(shownCard()).toBe(cardIds[0]);
    expect(byId('sheet-title').textContent).toBe(zh('ui.newCard'));
    expect(byId('sheet-close').hidden).toBe(true);
    expect(byId('sheet-tabs').hidden).toBe(true);
    expect(doc.activeElement).toBe(byId('sheet-foot').querySelector('button'));
    expect(doc.activeElement.textContent).toBe(zh('ui.takeCard'));
    doc.getElementById('sheet-foot').children[0].click();
    expect(shownCard()).toBe(cardIds[1]);
    expect(then).not.toHaveBeenCalled();
    expect(doc.activeElement).toBe(byId('sheet-foot').querySelector('button'));
    doc.getElementById('sheet-foot').children[0].click();
    expect(then).toHaveBeenCalledTimes(1);
    expect(byId('sheet').hidden).toBe(true);
    expect(doc.activeElement).toBe(byId('opener'));
  });

  it('英文的證據卡（來源有英文版就用英文版）', () => {
    const sheet = sheetOf('en');
    const withEn = cardIds.find((id) => content.cards[id].sources.some((/** @type {string} */ k) => content.sources[k].en)) ?? cardIds[0];
    const article = /** @type {any} */ (sheet.cardElement(withEn));
    const en = createI18n(dicts, 'en').t;
    const card = content.cards[withEn];
    expect(article.dataset.card).toBe(withEn);
    expect(article.querySelector('h3').textContent).toBe(en(card.title));
    const sources = article.querySelector('.ev-sources');
    expect(sources.getAttribute('aria-label')).toBe('Sources');
    expect(sources.querySelectorAll('li')).toHaveLength(card.sources.length);
    for (const [index, key] of card.sources.entries()) {
      const source = content.sources[key].en ?? content.sources[key];
      const links = sources.children[index].querySelectorAll('a');
      expect(links.map((/** @type {any} */ a) => a.href)).toContain(source.url);
      for (const a of links) expect([a.target, a.rel]).toEqual(['_blank', 'noopener noreferrer']);
    }
  });

  it('彩蛋卡、一般面板（兩顆按鈕）、重播失敗', () => {
    const sheet = sheetOf();
    sheet.showEgg({ title: 'ui.eggTag', body: 'ui.mapNote' });
    expect(byId('sheet-body').querySelector('article.is-egg').textContent).toBe(zh('ui.eggTag') + zh('ui.mapNote'));
    expect(doc.activeElement.textContent).toBe(zh('ui.close'));
    const node = doc.createElement('p');
    node.textContent = 'panel body';
    sheet.showPanel({ kind: 'demo', title: 'Demo', nodes: [node], className: 'demo-body', buttons: [{ label: 'A' }, { label: 'B', primary: false, escape: true }] });
    expect(byId('sheet-body').querySelector('.demo-body').firstElementChild).toBe(node);
    const buttons = byId('sheet-foot').children;
    expect(buttons.map((/** @type {any} */ b) => [b.textContent, b.className])).toEqual([['A', 'px-btn'], ['B', 'plain-btn']]);
    expect(doc.activeElement).toBe(buttons[0]);
    sheet.showLost('reason text', { retry: vi.fn(), leave: vi.fn() });
    expect(byId('sheet-title').textContent).toBe(zh('ui.lostTitle'));
    expect(byId('sheet-body').querySelectorAll('.sheet-note').map((/** @type {any} */ n) => n.textContent)).toEqual(['reason text', zh('ui.lostBody')]);
    expect(byId('sheet-foot').children.map((/** @type {any} */ n) => n.textContent)).toEqual([zh('ui.leave'), zh('ui.retry')]);
    expect(doc.activeElement.textContent).toBe(zh('ui.retry'));
  });

  it('地圖：上鎖、解開、這裡、解完', () => {
    const sheet = sheetOf();
    sheet.showMap({
      groups: [
        { title: 'Chapter 1', rooms: [
          { id: 'r1', name: 'Room 1', unlocked: true, solved: true, here: false },
          { id: 'r2', name: 'Room 2', unlocked: true, solved: false, here: true },
        ] },
        { title: 'Chapter 2', rooms: [
          { id: 'r3', name: 'Room 3', unlocked: true, solved: false, here: false },
          { id: 'r4', name: 'Room 4', unlocked: false, solved: false, here: false },
        ] },
      ],
      onPick: vi.fn(),
    });
    const rooms = byId('sheet-body').querySelectorAll('.map-room');
    expect(rooms.map((/** @type {any} */ b) => [b.dataset.room, b.disabled, b.querySelector('.map-state').textContent])).toEqual([
      ['r1', false, zh('ui.solved')], ['r2', true, zh('ui.here')], ['r3', false, ''], ['r4', true, '還沒解開'],
    ]);
    expect(rooms[0].querySelector('.map-state.is-solved')).not.toBeNull();
    expect(rooms[1].classList.contains('is-here')).toBe(true);
    expect(doc.activeElement).toBe(byId('sheet-close'));
  });

  it('地圖：點可選的房間，先關面板、還焦點，再把房間 ID 交給 onPick', () => {
    const sheet = sheetOf();
    /** @type {{ room: string, hidden: boolean, focus: unknown }[]} */
    const seen = [];
    const onPick = vi.fn((/** @type {string} */ room) => seen.push({ room, hidden: doc.getElementById('sheet').hidden, focus: doc.activeElement }));
    sheet.showMap({ groups: [{ title: 'C', rooms: [
      { id: 'r1', name: 'Room 1', unlocked: true, solved: false, here: false },
      { id: 'r2', name: 'Room 2', unlocked: false, solved: false, here: false },
    ] }], onPick });
    const rooms = doc.getElementById('sheet-body').children.filter((/** @type {any} */ n) => n.dataset?.room);
    rooms.find((/** @type {any} */ n) => n.dataset.room === 'r2').click();
    expect(onPick).not.toHaveBeenCalled();
    rooms.find((/** @type {any} */ n) => n.dataset.room === 'r1').click();
    expect(seen).toEqual([{ room: 'r1', hidden: true, focus: doc.getElementById('opener') }]);
  });

  it('建好之後切語言：公開的 cardElement 用現在的語言取來源連結', () => {
    const i18n = createI18n(dicts, 'zh-TW');
    const sheet = createSheet(i18n, content);
    const withEn = cardIds.find((id) => content.cards[id].sources.some((/** @type {string} */ k) => content.sources[k].en)) ?? cardIds[0];
    const source = content.sources[content.cards[withEn].sources.find((/** @type {string} */ k) => content.sources[k].en)];
    const href = () => (/** @type {any} */ (sheet.cardElement(withEn))).querySelector('a').href;
    expect(href()).toBe(source.url);
    i18n.setLang('en');
    expect(href()).toBe(source.en.url);
    expect(source.en.url).not.toBe(source.url);
  });

  it('背包：證據、小龍、功能模組加的分頁', () => {
    const sheet = sheetOf();
    const render = vi.fn((/** @type {any} */ body) => body.append('custom page'));
    sheet.showBag({
      cards: [{ id: cardIds[0], have: true, room: 'Lobby' }, { id: cardIds[1], have: false, room: 'Cache' }],
      dragon: { card: { title: 'ui.eggTag', body: 'ui.mapNote' }, clues: [{ label: 'ui.here', body: 'ui.solved', found: true }, { label: 'ui.leave', body: 'ui.retry', found: false }] },
      pages: [{ id: 'extra', label: 'Extra', render }],
    });
    const selected = () => byId('sheet-tabs').querySelector('[role="tab"][aria-selected="true"]').dataset.page;
    expect(byId('sheet-tabs').querySelectorAll('[role="tab"]').map((/** @type {any} */ n) => n.dataset.page)).toEqual(['evidence', 'dragon', 'extra']);
    expect(selected()).toBe('evidence');
    expect(shownCard()).toBe(cardIds[0]);
    expect(byId('sheet-body').querySelector('article.is-missing').textContent).toContain('Cache');
    const tabs = doc.getElementById('sheet-tabs').children;
    tabs[1].click();
    expect(selected()).toBe('dragon');
    const clues = byId('sheet-body').querySelectorAll('article.is-egg');
    expect(clues).toHaveLength(3);
    expect(clues[1].textContent).toBe(zh('ui.here') + zh('ui.solved'));
    expect(clues[2].classList.contains('is-missing')).toBe(true);
    tabs[2].click();
    expect(selected()).toBe('extra');
    expect(byId('sheet-body').textContent).toBe('custom page');
    expect(render).toHaveBeenCalledOnce();
  });

  it('背包：沒有小龍分頁', () => {
    const sheet = sheetOf('en');
    sheet.showBag({ cards: [{ id: cardIds[2], have: false, room: 'Lobby' }], dragon: null });
    const tabs = byId('sheet-tabs').querySelectorAll('[role="tab"]');
    expect(tabs).toHaveLength(1);
    expect(tabs[0].dataset.page).toBe('evidence');
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(byId('sheet-body').querySelector('.ev-room').textContent).toContain('Lobby');
    expect(doc.activeElement).toBe(byId('sheet-close'));
  });
});
