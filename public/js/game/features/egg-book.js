// @ts-check
// 彩蛋圖鑑的畫面：分頁「彩蛋」「道具」＋別的模組宣告的分頁（defineFeature 的 book.pages，例如收集的「祭典獎品」），
// 最上面可以放宣告的區塊（book.headers，例如收集進度）。換道具只在這裡。
// - 彩蛋頁：照場景分組，沒找到的只有 ？？？；還沒去過的房間不寫名字。一般玩家把只有小龍拿得到的格子摺在最後、不算進分母。
// - 道具頁：通用與場景限定兩組，點一下舉起來／收起來（存進 ext.eggs.hat）。
// 規則在 ../eggs.js，這一局的狀態在 egg-state.js；發現彩蛋的流程在 eggs.js。
/** @import { Ctx } from '../../../../types/ctx' */
/** @import { BookDecl, BookPage, Feature } from '../../../../types/feature' */
import { bookCellContent } from '../../ui/panel-controls.js';
import { el } from '../../engine/dom.js';
import { roomUnlocked } from '../progress.js';
import { bareTitle, bookCount, bookGroups, eggCounts, eggsOf, itemMissing, toggleHat, wornItem } from '../eggs.js';
import { dragonNow, found, saveState, st } from './egg-state.js';

/** 合圖裁出的小圖網址。 @param {Ctx} ctx @param {string} sprite */
export function spriteUrl(ctx, sprite) {
  return ctx.sprites?.imageUrl?.(sprite) ?? '';
}

/** 一格彩蛋：找到的可以點開看內文（原本面板上的說明）；沒找到的只有 ？？？。 @param {Ctx} ctx @param {any} entry */
function eggCell(ctx, entry) {
  const { t } = ctx;
  const li = el('li', entry.found ? 'egg-cell is-found' : 'egg-cell');
  li.dataset.egg = entry.id;
  const name = entry.found ? bareTitle(t(entry.title)) : t('eggs.unknown');
  li.append(...bookCellContent(name, entry.found ? t(entry.body) : null));
  return li;
}

/** 圖鑑頁。 @param {Ctx} ctx @param {HTMLElement} body */
function renderBook(ctx, body) {
  const { t, content, game } = ctx;
  const have = found(ctx);
  const isDragon = dragonNow(ctx);
  const count = bookCount(content, have, isDragon);
  body.append(el('p', 'sheet-note egg-count', t('eggs.count', count)));
  if (st.state.title) body.append(el('p', 'sheet-note egg-new', t('eggs.title.have')));
  // 那天的種數（dayKinds）跟公開版的格數分開寫：公開版把快取、製作名單放回來，又在平台資料庫多藏了幾個。
  // 公開版的格數跟著上面的分母（一般玩家不算小龍那一格）
  body.append(el('p', 'sheet-note', t('eggs.note', { total: count.total, day: eggsOf(content).dayKinds ?? count.total, top: eggsOf(content).titleAt })));
  body.append(el('p', 'sheet-note egg-tap', t('eggs.tapHint')));
  /** @type {any[]} 一般玩家：只有小龍拿得到的格子，摺在最後 */
  const special = [];
  for (const group of bookGroups(content, have)) {
    const entries = isDragon ? group.entries : group.entries.filter((entry) => {
      if (entry.special) special.push(entry);
      return !entry.special;
    });
    if (!entries.length) continue;
    const anyFound = entries.some((entry) => entry.found);
    let name = t('eggs.unknown');
    if (group.scene) {
      const scene = content.scenes[group.scene];
      const known = scene && (anyFound || roomUnlocked(content, game.cards, group.scene));
      if (known) name = t(scene.name);
      else if (anyFound) name = t(`eggs.sceneName.${group.scene}`);
    } else if (group.id === 'roaming') name = t('eggs.group.roaming');
    else if (group.id === 'dragon' && (anyFound || isDragon)) name = t('eggs.group.dragon');
    const section = el('section', 'egg-group');
    section.dataset.group = group.id;
    section.append(el('h3', 'map-chapter', t('eggs.groupHead', { name, n: entries.filter((e) => e.found).length, total: entries.length })));
    const grid = el('ul', 'egg-grid');
    for (const entry of entries) grid.append(eggCell(ctx, entry));
    section.append(grid);
    body.append(section);
  }
  if (special.length) {
    // 跟成就面板一樣的做法：摺起來，沒找到的只有 ？？？（不給線索）
    const box = el('details', 'egg-special');
    box.dataset.group = 'special';
    box.append(el('summary', undefined, t('collection.dragon.title')));
    const grid = el('ul', 'egg-grid');
    for (const entry of special) grid.append(eggCell(ctx, entry));
    box.append(grid);
    body.append(box);
  }
}

/**
 * 道具的狀態字：舉著的寫「舉著」、能舉的不寫；還沒解開的寫還差幾個（場景限定的帶房間名，房間不在內容裡就用 sceneName 的字）。
 * @param {Ctx} ctx @param {any} item @param {number} missing @param {boolean} worn
 */
function itemStateText(ctx, item, missing, worn) {
  const { t, content } = ctx;
  if (missing === 0) return worn ? t('eggs.items.holding') : '';
  if (!item.scene) return t('eggs.items.locked', { n: missing });
  const room = content.scenes[item.scene]?.name;
  return t('eggs.items.lockedScene', { n: missing, room: room ? t(room) : t(`eggs.sceneName.${item.scene}`) });
}

/**
 * 一個道具按鈕：圖、名字（沒解開是 ？？？）、狀態。點一下舉起來／收起來，存檔後整頁重畫、焦點留在同一個道具。
 * @param {Ctx} ctx @param {HTMLElement} body @param {any} item
 * @param {ReturnType<typeof eggCounts>} counts @param {{ id: string } | null} worn
 */
function itemButton(ctx, body, item, counts, worn) {
  const { t, content } = ctx;
  const missing = itemMissing(item, counts);
  const isWorn = worn?.id === item.id;
  const btn = el('button', `egg-item${missing ? ' is-locked' : ''}${isWorn ? ' is-worn' : ''}`);
  btn.type = 'button';
  btn.dataset.item = item.id;
  btn.disabled = missing > 0;
  btn.setAttribute('aria-pressed', String(isWorn));
  const img = el('img');
  img.src = spriteUrl(ctx, item.sprite);
  img.alt = '';
  btn.append(img, el('strong', undefined, missing ? t('eggs.unknown') : t(`eggs.item.${item.id}`)), el('span', undefined, itemStateText(ctx, item, missing, isWorn)));
  btn.addEventListener('click', () => {
    const previous = st.state.hat;
    st.state.hat = toggleHat(content, st.state.hat, item.id, counts);
    saveState(ctx);
    if (st.state.hat && st.state.hat !== previous) ctx.track?.('hat_raised', { id: st.state.hat });
    renderItems(ctx, body);
    /** @type {HTMLElement | null} */ (body.querySelector(`[data-item="${item.id}"]`))?.focus();
  });
  return btn;
}

/** 道具頁：通用與場景限定，點一下舉起來／收起來。 @param {Ctx} ctx @param {HTMLElement} body */
function renderItems(ctx, body) {
  const { t, content } = ctx;
  const counts = eggCounts(content, found(ctx));
  const worn = wornItem(content, st.state.hat, counts);
  body.replaceChildren();
  body.append(el('p', 'sheet-note', t('eggs.items.note')));
  const items = content.eggs?.items ?? [];
  for (const [key, list] of [['common', items.filter((/** @type {any} */ i) => i.scene === undefined)],
    ['scene', items.filter((/** @type {any} */ i) => i.scene !== undefined)]]) {
    body.append(el('h3', 'map-chapter', t(`eggs.items.${key}`)));
    const grid = el('div', 'egg-items');
    for (const item of /** @type {any[]} */ (list)) grid.append(itemButton(ctx, body, item, counts, worn));
    body.append(grid);
  }
}

// ── 圖鑑的分頁與最上面的區塊：別的模組在 defineFeature 宣告（book） ──

/** @typedef {{ pages: BookPage[], headers: NonNullable<BookDecl['headers']>[number][] }} BookParts */
/** @type {BookParts} */
const NO_PARTS = Object.freeze({ pages: [], headers: [] });
/** @type {WeakMap<readonly Feature[], BookParts>} 每份模組清單收一次（晚載的模組換上時清單會換一個新的） */
const partsCache = new WeakMap();

/**
 * 所有模組的 book，照呼叫順序收在一起：分頁排在「彩蛋」「道具」後面，同一個 id 後面的蓋過前面的（位置不變）；
 * 最上面的區塊照順序排，同一個函式不重複。沒有模組清單（測試的假 ctx）就什麼都沒有。
 * @param {Ctx} ctx @returns {BookParts}
 */
function bookParts(ctx) {
  const list = ctx.features?.list;
  if (!list) return NO_PARTS;
  let parts = partsCache.get(list);
  if (parts) return parts;
  parts = { pages: [], headers: [] };
  for (const feature of list) {
    for (const page of feature.book?.pages ?? []) {
      const at = parts.pages.findIndex((p) => p.id === page.id);
      if (at >= 0) parts.pages[at] = page;
      else parts.pages.push(page);
    }
    for (const fn of feature.book?.headers ?? []) if (!parts.headers.includes(fn)) parts.headers.push(fn);
  }
  partsCache.set(list, parts);
  return parts;
}

/**
 * 打開圖鑑：分頁「彩蛋」「道具」＋宣告的分頁（分頁列自己畫在面板裡），最上面是宣告的區塊。
 * @param {Ctx} ctx @param {string} [page] @param {{ summary?: boolean }} [opts] summary：最上面的收集進度一打開就展開（從成就面板過來）
 */
export function openBook(ctx, page = 'book', opts = {}) {
  if (ctx.busy || ctx.dialog.open || ctx.sheet.isOpen) return;
  ctx.held.clear();
  const { t } = ctx;
  /** @type {Node[]} */
  const top = [];
  const { pages: extraPages, headers } = bookParts(ctx);
  for (const fn of headers) {
    try {
      const node = fn(ctx, { open: Boolean(opts.summary) });
      if (node) top.push(node);
    } catch (err) {
      console.error('[eggs] book header', err);
    }
  }
  const tabs = el('div', 'egg-tabs');
  tabs.setAttribute('role', 'tablist');
  const pane = el('div', 'egg-pane');
  const pages = [
    { id: 'book', label: t('eggs.tab.book'), render: (/** @type {HTMLElement} */ body) => renderBook(ctx, body) },
    { id: 'items', label: t('eggs.tab.items'), render: (/** @type {HTMLElement} */ body) => renderItems(ctx, body) },
    ...extraPages.map((p) => ({ id: p.id, label: t(p.label), render: (/** @type {HTMLElement} */ body) => p.render(ctx, body) })),
  ];
  const show = (/** @type {string} */ id) => {
    pane.replaceChildren();
    pane.dataset.page = id;
    for (const btn of tabs.children) btn.setAttribute('aria-selected', String(/** @type {HTMLElement} */ (btn).dataset.page === id));
    pages.find((p) => p.id === id)?.render(pane);
  };
  for (const p of pages) {
    const btn = el('button', 'tab-btn', p.label);
    btn.type = 'button';
    btn.dataset.page = p.id;
    btn.setAttribute('role', 'tab');
    btn.addEventListener('click', () => show(p.id));
    tabs.append(btn);
  }
  show(pages.some((p) => p.id === page) ? page : 'book');
  ctx.sheet.showPanel({ kind: 'eggbook', title: t('eggs.bookTitle'), nodes: [...top, tabs, pane], className: 'egg-book' });
}
