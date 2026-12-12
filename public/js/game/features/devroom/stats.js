// @ts-check
// 開發者小房間：即時統計看板（後牆下面那台舊螢幕）。打開面板才讀 Simple Analytics 的公開統計，開著時每分鐘重新讀取。
// 讀取、驗證與排程在 js/game/stats-board.js；這裡只管面板的畫面與什麼時候停。
// - 設定裡關掉匿名統計：不自動連線，面板內容裡有「讀取一次」，按了才讀，也不排下一次。
// - 面板關掉、被別的面板取代、sheet.close() 直接收掉、離開房間、回標題、pagehide、分頁隱藏：停計時與在途請求。
// - 正式網站以外不連真的統計服務：有注入的讀取函式（e2e）就用它，沒有就用示範資料。
// 不算展示物件、不算收集，也不送 analytics 事件。回應的原始資料不寫進存檔或 snapshot。
/** @import { Ctx, SceneObject } from '../../../../../types/ctx' */
import { el } from '../../../engine/dom.js';
import { analyticsOptedOut } from '../analytics.js';
import { createStatsFeed, liveAllowed, loadStats, sampleStats } from '../../stats-board.js';
import { ID, S } from './state.js';
import { button, openPanel } from './ui.js';

/** e2e 注入讀取函式的全域名稱（只在正式網站以外才看）。 */
export const STATS_FETCH_HOOK = '__pixelPostmortemStatsFetch';

/** @typedef {import('../../stats-board.js').FeedState} FeedState */
/** @typedef {import('../../stats-board.js').StatsRow} StatsRow */

/** 這次打開的看板（同一時間只有一個）。 @type {{ stop: () => void, alive: () => boolean } | null} */
let current = null;

/** 停掉看板的讀取（關面板、離開房間、回標題時呼叫）。 */
export function stopStats() {
  const open = current;
  current = null;
  open?.stop();
}

/** 每一幀檢查：面板已經不在了（被取代、被直接收掉）就停。 */
export function statsTick() {
  if (current && !current.alive()) stopStats();
}

/**
 * 要用哪一種讀取：正式網站用瀏覽器的 fetch；其他環境用注入的讀取函式，沒有就是示範資料。
 * @param {readonly string[]} known
 * @returns {{ source: 'live' | 'injected' | 'sample', load: (signal: AbortSignal) => Promise<import('../../stats-board.js').LoadResult> }}
 */
export function statsLoader(known) {
  const where = globalThis.location;
  const webdriver = Boolean(globalThis.navigator?.webdriver);
  if (where && typeof globalThis.fetch === 'function' && liveAllowed(where, webdriver)) {
    return { source: 'live', load: (signal) => loadStats((url, init) => globalThis.fetch(url, init), known, signal) };
  }
  const injected = /** @type {any} */ (globalThis)[STATS_FETCH_HOOK];
  if (typeof injected === 'function') return { source: 'injected', load: (signal) => loadStats(injected, known, signal) };
  return { source: 'sample', load: async () => ({ ok: true, data: sampleStats(known) }) };
}

/** 千分位。 @param {number} n */
const digits = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** HH:MM（本機時間）。 @param {number} at */
export function clock(at) {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** 一列：名字＋數字。 @param {string} name @param {string} value */
function row(name, value) {
  const item = el('li', 'dr-stats-row');
  item.append(el('span', 'dr-stats-name', name), el('span', 'dr-stats-value', value));
  return item;
}

/** 事件名稱：字典裡一定有（只顯示 allowlist 裡的事件）。 @param {Ctx} ctx @param {string} name */
const eventName = (ctx, name) => ctx.t(`devroom.stats.event.${name}`);

/** @param {Ctx} ctx @param {string} heading @param {StatsRow[]} rows */
function eventGroup(ctx, heading, rows) {
  const section = el('section', 'dr-stats-group');
  section.append(el('h3', 'dr-label', heading));
  if (!rows.length) {
    section.append(el('p', 'dr-caption', ctx.t('devroom.stats.none')));
    return section;
  }
  const list = el('ul', 'dr-stats-list');
  for (const { name, total } of rows) list.append(row(eventName(ctx, name), ctx.t('devroom.stats.times', { n: digits(total) })));
  section.append(list);
  return section;
}

/** 狀態那一行的字。 @param {Ctx} ctx @param {FeedState} state */
function statusText(ctx, state) {
  const t = ctx.t;
  const parts = [];
  if (state.status === 'consent') parts.push(t('devroom.stats.notYet'));
  else if (state.status === 'loading') parts.push(t('devroom.stats.loading'));
  else if (state.status === 'ready' && state.readAt !== null) {
    parts.push(t('devroom.stats.readAt', { time: clock(state.readAt) }), t(state.auto ? 'devroom.stats.auto' : 'devroom.stats.once'));
  } else if (state.status === 'error') {
    parts.push(t('devroom.stats.error'));
    if (state.stale && state.readAt !== null) parts.push(t('devroom.stats.stale', { time: clock(state.readAt) }));
    if (state.auto) parts.push(t(state.halted ? 'devroom.stats.halted' : 'devroom.stats.retrySoon'));
  }
  if (state.reason === 'wait') parts.push(t('devroom.stats.wait', { time: clock(state.waitUntil) }));
  return parts.join(ctx.i18n.lang === 'en' ? ' ' : '');
}

/** 調查統計螢幕：打開看板。 @param {Ctx} ctx @param {SceneObject} obj */
export function openStats(ctx, obj) {
  stopStats();
  ctx.markInspected(obj.id);
  const t = ctx.t;
  const known = Object.keys(ctx.content.analytics?.events ?? {});
  const auto = !analyticsOptedOut(ctx);
  const { source, load } = statsLoader(known);

  const status = el('p', 'dr-stats-status', '');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const action = /** @type {HTMLButtonElement} */ (button('', () => { void feed.read(); }, 'px-btn dr-stats-action'));
  const actions = el('div', 'dr-stats-actions');
  actions.append(action);
  const data = el('div', 'dr-stats-data');
  const nodes = [
    el('p', 'dr-intro', t('devroom.stats.intro')),
    ...(auto ? [] : [el('p', 'dr-stats-consent', t('devroom.stats.consent'))]),
    ...(source === 'sample' ? [el('p', 'dr-tag', t('devroom.stats.sample'))] : []),
    status, actions, data,
    el('p', 'dr-source', t('devroom.stats.source')),
    el('p', 'dr-source', t('devroom.stats.caveat')),
  ];

  const panel = { kind: 'stats', exhibit: 'stats', source, auto, status: auto ? 'loading' : 'consent', busy: false, stale: false, halted: false, shown: false };
  /** @type {HTMLElement | null} */
  let wrap = null;
  const alive = () => Boolean(wrap?.isConnected) && S.panel === panel && ctx.sheet.isOpen && ctx.sheet.kind === ID;

  /** @param {FeedState} state */
  function render(state) {
    if (!wrap) return;
    if (!alive()) {
      halt();
      return;
    }
    status.textContent = statusText(ctx, state);
    status.classList.toggle('is-error', state.status === 'error');
    const label = state.auto ? (state.status === 'error' ? t('devroom.stats.retry') : '') : t('devroom.stats.readOnce');
    action.textContent = label;
    action.hidden = !label;
    action.disabled = state.busy;
    data.classList.toggle('is-stale', state.stale);
    if (state.data) {
      const totals = el('ul', 'dr-stats-list dr-stats-totals');
      totals.append(
        row(t('devroom.stats.pageviews'), t('devroom.stats.views', { n: digits(state.data.pageviews) })),
        row(t('devroom.stats.visitors'), digits(state.data.visitors)),
      );
      data.replaceChildren(totals, eventGroup(ctx, t('devroom.stats.events'), state.data.events),
        eventGroup(ctx, t('devroom.stats.autoGroup'), state.data.auto));
    } else {
      data.replaceChildren();
    }
    Object.assign(panel, { status: state.status, busy: state.busy, stale: state.stale, halted: state.halted, shown: Boolean(state.data) });
  }

  const feed = createStatsFeed({ load, auto, onChange: render });
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') feed.pause();
    else feed.resume();
  };
  const onPageHide = () => feed.pause();
  const onPageShow = () => { if (document.visibilityState !== 'hidden') feed.resume(); };
  const mine = {
    alive,
    stop() {
      feed.stop();
      document.removeEventListener('visibilitychange', onVisibility);
      removeEventListener('pagehide', onPageHide);
      removeEventListener('pageshow', onPageShow);
    },
  };
  /** 停掉自己這一個（不會去停後來打開的看板）。 */
  function halt() {
    if (current === mine) current = null;
    mine.stop();
  }

  wrap = openPanel(ctx, t('devroom.stats.title'), nodes, {
    className: 'dr-stats',
    panel,
    onClose: halt,
  });
  current = mine;
  document.addEventListener('visibilitychange', onVisibility);
  addEventListener('pagehide', onPageHide);
  addEventListener('pageshow', onPageShow);
  render(feed.state);
  if (document.visibilityState === 'hidden') feed.pause(); // 分頁在背景：先不讀，回來才讀
  feed.start();
}
