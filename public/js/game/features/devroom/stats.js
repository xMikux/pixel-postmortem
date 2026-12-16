// @ts-check
// 開發者小房間：即時統計看板（後牆下面那台舊螢幕）。打開面板才讀 Simple Analytics 的公開統計，開著時每分鐘重新讀取。
// 讀取、驗證與排程在 js/game/stats-board.js；這裡只管面板的畫面與什麼時候停。
// - 只讀公開的總數、不送遊玩事件，所以設定裡關掉匿名統計也照樣讀。
// - 面板關掉、被別的面板取代、sheet.close() 直接收掉（sheet 的 onRemoved）、離開房間、回標題：停計時與在途請求。
// - pagehide、分頁隱藏：暫停，回來照原本排定的時間繼續。
// - 被限流的冷卻時間記在模組裡，同一頁關掉再打開、按重試都要等冷卻結束。
// - 正式網站以外不連真的統計服務：有注入的讀取函式（e2e）就用它，沒有就用示範資料。
// 不算展示物件、不算收集，也不送 analytics 事件。回應的原始資料不寫進存檔或 snapshot。
/** @import { Ctx, SceneObject } from '../../../../../types/ctx' */
import { el } from '../../../engine/dom.js';
import { createCooldown, createStatsFeed, liveAllowed, loadStats, sampleStats } from '../../stats-board.js';
import { ID, S } from './state.js';
import { button, openPanel } from './ui.js';

/** e2e 注入讀取函式的全域名稱（只在正式網站以外才看）。 */
export const STATS_FETCH_HOOK = '__pixelPostmortemStatsFetch';

/** @typedef {import('../../stats-board.js').FeedState} FeedState */
/** @typedef {import('../../stats-board.js').StatsRow} StatsRow */

/** 這次打開的看板（同一時間只有一個）。 @type {{ stop: () => void, alive: () => boolean } | null} */
let current = null;
/** 被限流後的冷卻（同一頁的看板共用）。 */
const cooldown = createCooldown();

/** 停掉看板的讀取（關面板、離開房間、回標題時呼叫）。 */
export function stopStats() {
  const open = current;
  current = null;
  open?.stop();
}

/** 每一幀再檢查一次：面板已經不在了就停（平常 sheet 的 onRemoved 已經停了）。 */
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

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * 要等到的時間（本機時間）：跟現在同一天只寫 HH:MM；不同天加上日期（中文 12/13 14:05、英文 Dec 13, 14:05），不同年再加年份。
 * @param {number} at @param {number} now @param {string} lang
 */
export function untilText(at, now, lang) {
  const d = new Date(at);
  const today = new Date(now);
  const time = clock(at);
  if (d.toDateString() === today.toDateString()) return time;
  const year = d.getFullYear() !== today.getFullYear();
  if (lang === 'en') return `${MONTHS[d.getMonth()]} ${d.getDate()}${year ? `, ${d.getFullYear()}` : ''}, ${time}`;
  return `${year ? `${d.getFullYear()}/` : ''}${d.getMonth() + 1}/${d.getDate()} ${time}`;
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

/** 狀態那一行的字。 @param {Ctx} ctx @param {FeedState} state @param {number} now */
function statusText(ctx, state, now) {
  const t = ctx.t;
  const parts = [];
  // 剛被限流（rate）或冷卻中不送（wait）
  const waiting = state.reason === 'wait' || state.reason === 'rate';
  if (state.status === 'loading') parts.push(t('devroom.stats.loading'));
  else if (state.status === 'ready' && state.readAt !== null) {
    parts.push(t('devroom.stats.readAt', { time: clock(state.readAt) }), t('devroom.stats.auto'));
  } else if (state.status === 'error') {
    parts.push(t('devroom.stats.error'));
    if (state.stale && state.readAt !== null) parts.push(t('devroom.stats.stale', { time: clock(state.readAt) }));
    // 被限流時改寫要等到什麼時候，不寫「稍後會自動再試」
    if (state.halted) parts.push(t('devroom.stats.halted'));
    else if (!waiting) parts.push(t('devroom.stats.retrySoon'));
  }
  if (waiting) parts.push(t('devroom.stats.wait', { time: untilText(state.waitUntil, now, ctx.i18n.lang) }));
  return parts.join(ctx.i18n.lang === 'en' ? ' ' : '');
}

/**
 * 調查統計螢幕：打開看板。
 * @param {Ctx} ctx @param {SceneObject} obj
 * @param {() => number} [now] 現在的時間（毫秒）：讀取排程與狀態那一行的「幾點讀的、要等到幾點」都用它；測試傳假的時鐘
 */
export function openStats(ctx, obj, now = Date.now) {
  stopStats();
  ctx.markInspected(obj.id);
  const t = ctx.t;
  const known = Object.keys(ctx.content.analytics?.events ?? {});
  const { source, load } = statsLoader(known);

  const status = el('p', 'dr-stats-status', '');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const action = /** @type {HTMLButtonElement} */ (button('', () => { void feed.read(); }, 'px-btn dr-stats-action'));
  const actions = el('div', 'dr-stats-actions');
  actions.append(action);
  const data = el('div', 'dr-stats-data');
  const space = ctx.i18n.lang === 'en' ? ' ' : '';
  const nodes = [
    el('p', 'dr-intro', t('devroom.stats.intro')),
    ...(source === 'sample' ? [el('p', 'dr-tag', t('devroom.stats.sample'))] : []),
    status, actions, data,
    // 示範資料不連線：只寫資料來源，不寫「瀏覽器會連到 Simple Analytics」
    el('p', 'dr-source', source === 'sample' ? t('devroom.stats.source') : `${t('devroom.stats.source')}${space}${t('devroom.stats.connect')}`),
    el('p', 'dr-source', t('devroom.stats.caveat')),
  ];

  const panel = { kind: 'stats', exhibit: 'stats', source, status: 'loading', busy: false, stale: false, halted: false, shown: false };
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
    status.textContent = statusText(ctx, state, now());
    status.classList.toggle('is-error', state.status === 'error');
    action.textContent = t('devroom.stats.retry');
    action.hidden = state.status !== 'error';
    actions.classList.toggle('is-empty', action.hidden); // 沒有按鈕時整列收起來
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

  const hidden = () => document.visibilityState === 'hidden';
  const feed = createStatsFeed({ load, onChange: render, cooldown, isActive: alive, isHidden: hidden, onInactive: () => halt(), now });
  const onVisibility = () => {
    if (hidden()) feed.pause();
    else feed.resume();
  };
  const onPageHide = () => feed.pause();
  const onPageShow = () => { if (!hidden()) feed.resume(); };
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
    onRemoved: halt,
  });
  current = mine;
  document.addEventListener('visibilitychange', onVisibility);
  addEventListener('pagehide', onPageHide);
  addEventListener('pageshow', onPageShow);
  render(feed.state);
  feed.start(); // 分頁在背景時 feed 會先暫停，回來才讀
}
