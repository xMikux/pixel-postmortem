// @ts-check
// 功能模組：12 月 8 日那一場的紀錄。祭典廣場的繪馬架（場景物件帶 "record": "event1208"）→ 一個分頁的展示面板：
// 合照、數字卡、每人找到幾個彩蛋與匿名前 10 名、彩蛋排行、場景發現率、最多人點的東西與角色。
// 數字在 content/rooms/plaza/event1208.json（只有統計與匿名編號，沒有暱稱），字在 i18n 的 event1208 命名空間。
// 規則是純函式（上半部），掛鉤只做接線；測試在 test/event1208.test.js。
/** @import { Content, Ctx, SceneObject, Snapshot } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { el, stopKeys } from '../../engine/dom.js';
import { unlock } from './achievements.js';
import { eggList, eggText, foundIds, loadState } from './eggs.js';

export const EVENT_ID = 'event1208';
export const ACHIEVEMENT = 'record-1208';
/** 面板的分頁，照順序。 */
export const PAGES = /** @type {const} */ (['photo', 'numbers', 'players', 'eggs', 'scenes', 'crowd']);
/** 排行各列幾個。 */
export const RANK_ROWS = 10;
/** 紀念碑（Task FX17 起含計數石）：第一次說完話之後提示「紀錄在繪馬架上」。 */
/** @type {Set<string | undefined>} */
const HINT_FROM = new Set(['monument']); // Task FX17：計數石併進紀念碑
const SWIPE_PX = 56;

// ── 純函式 ──

/** 千分位逗號（兩種語言都用）。 @param {number} n */
export function formatCount(n) {
  return Math.floor(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 場景的彩蛋發現率：找到的人次 ÷（彩蛋數 × 紀錄筆數）。 @param {{ eggs: number, finds: number }} scene @param {number} records */
export function sceneRate(scene, records) {
  const slots = scene.eggs * records;
  return slots > 0 ? scene.finds / slots : 0;
}

/** 0.386 → "39%"；不到 10% 的留一位小數（0.059 → "5.9%"）。 @param {number} rate */
export function formatPercent(rate) {
  const pct = (Number.isFinite(rate) ? rate : 0) * 100;
  return `${pct < 10 ? Math.round(pct * 10) / 10 : Math.round(pct)}%`;
}

/** 分布的每一組：{ from, to, n }。 @param {{ size: number, counts: number[] }} bins */
export function binRows(bins) {
  return bins.counts.map((n, i) => ({ from: i * bins.size, to: (i + 1) * bins.size - 1, n }));
}

/** 42 位旅人平均找到幾個（全場合計扣掉主持人的）。 @param {any} event */
export function averageEggs(event) {
  return (event.eggsFound - (event.host?.eggs ?? 0)) / event.travelers;
}

/**
 * 彩蛋排行：最多人找到的前 n 個、最少人找到的前 n 個（從最少的開始）。同數照資料檔的順序。
 * @template {{ n: number }} T @param {T[]} eggs @param {number} [n]
 * @returns {{ most: T[], least: T[] }}
 */
export function rankEggs(eggs, n = RANK_ROWS) {
  const sorted = eggs.map((egg, i) => ({ egg, i })).sort((a, b) => b.egg.n - a.egg.n || a.i - b.i).map((x) => x.egg);
  return { most: sorted.slice(0, n), least: sorted.slice(-n).reverse() };
}

/**
 * 排行上一個彩蛋要怎麼寫：
 * - gone：公開版沒有的，寫那天的名字（event1208.gone.<id>）
 * - found：玩家找到了，寫彩蛋的名字
 * - hidden：還沒找到，不寫名字，只寫它現在在哪個場景（或哪一組，例如小龍）
 * @param {Content} content @param {{ id?: string, gone?: string }} entry @param {Set<string>} found
 * @returns {{ type: 'gone' | 'found' | 'hidden' | 'unknown', key: string }}
 */
export function eggLabel(content, entry, found) {
  if (entry.gone) return { type: 'gone', key: `${EVENT_ID}.gone.${entry.gone}` };
  const egg = eggList(content).find((e) => e.id === entry.id);
  if (!egg) return { type: 'unknown', key: 'eggs.unknown' };
  if (found.has(egg.id)) return { type: 'found', key: eggText(egg).title };
  if (egg.group) return { type: 'hidden', key: `eggs.group.${egg.group}` };
  return { type: 'hidden', key: content.scenes?.[egg.scene]?.name ?? `eggs.sceneName.${egg.scene}` };
}

/** 合照要試的檔名：目前語言的排前面，其他語言的當備用。 @param {{ files?: Record<string, string> }} photo @param {string} lang */
export function photoFiles(photo, lang) {
  const files = photo?.files ?? {};
  return [...new Set([files[lang], ...Object.values(files)].filter((f) => typeof f === 'string' && f !== ''))];
}

/** 翻頁：不超出頭尾。 @param {number} index @param {number} delta @param {number} [total] */
export function flip(index, delta, total = PAGES.length) {
  return Math.min(total - 1, Math.max(0, index + delta));
}

/** 存檔裡看過的分頁（只留認得的、照 PAGES 的順序）。 @param {unknown} raw @returns {string[]} */
export function cleanSeen(raw) {
  const list = Array.isArray(/** @type {any} */ (raw)?.seen) ? /** @type {any} */ (raw).seen : [];
  return PAGES.filter((id) => list.includes(id));
}

/** 再看一頁。 @param {string[]} seen @param {string} page */
export function addSeen(seen, page) {
  return PAGES.filter((id) => id === page || seen.includes(id));
}

/** 每一頁都看過了。 @param {string[]} seen */
export function allSeen(seen) {
  return PAGES.every((id) => seen.includes(id));
}

/** @param {any} event @param {string[]} problems */
function validateRanking(event, problems) {
  event.top.forEach((/** @type {any} */ row, /** @type {number} */ i) => {
    const prev = event.top[i - 1];
    if (prev && (row.eggs > prev.eggs || row.rank < prev.rank)) problems.push(`前 10 名第 ${i + 1} 列沒有排好`);
    if (row.rank !== 1 + event.top.filter((/** @type {any} */ r) => r.eggs > row.eggs).length) problems.push(`前 10 名第 ${i + 1} 列的名次不對`);
    if (!(row.no >= 1 && row.no <= event.travelers)) problems.push(`前 10 名第 ${i + 1} 列的編號超出範圍`);
  });
  if (new Set(event.top.map((/** @type {any} */ r) => r.no)).size !== event.top.length) problems.push('前 10 名的編號重複');
}

/** @param {any} event @param {string[]} problems */
function validateTotals(event, problems) {
  const sum = (/** @type {number[]} */ list) => list.reduce((a, b) => a + b, 0);
  if (event.records - event.host.records !== event.travelers) problems.push('紀錄筆數扣掉主持人不等於旅人數');
  if (sum(event.eggBins.counts) !== event.travelers) problems.push('分布加總不等於旅人數');
  if (sum(event.kinds.map((/** @type {any} */ k) => k.n)) !== event.travelers) problems.push('角色加總不等於旅人數');
  if (event.eggs.length !== event.eggKinds) problems.push('彩蛋種數不對');
  if (sum(event.eggs.map((/** @type {any} */ e) => e.n)) !== event.eggsFound) problems.push('各彩蛋人次加總不等於彩蛋總數');
  if (sum(event.scenes.map((/** @type {any} */ s) => s.finds)) !== event.eggsFound) problems.push('各場景人次加總不等於彩蛋總數');
  if (sum(event.scenes.map((/** @type {any} */ s) => s.eggs)) !== event.eggKinds) problems.push('各場景彩蛋數加總不等於種數');
  if (event.built.length !== event.walls.filter((/** @type {any} */ w) => w.built).length) problems.push('蓋好的防線數不一致');
  for (const w of event.walls) {
    if (w.built !== (w.hp >= w.max)) problems.push(`防線 ${w.id} 的進度與蓋好與否不一致`);
  }
}

/**
 * 資料檔自己對不對得起來（測試用；開遊戲時有問題也會印在 console）。回傳問題清單，空的＝沒問題。
 * @param {any} event @param {Content} content
 * @returns {string[]}
 */
export function checkEvent(event, content) {
  /** @type {string[]} */
  const problems = [];
  if (!event) return ['沒有 event1208'];
  validateTotals(event, problems);
  validateRanking(event, problems);
  const eggIds = new Set(eggList(content).map((e) => e.id));
  for (const e of event.eggs) {
    if (e.id ? !eggIds.has(e.id) : !e.gone) problems.push(`彩蛋 ${e.id ?? '?'} 不在公開版`);
  }
  const measures = new Set(content.plaza?.measures ?? content.defense?.measures ?? []);
  for (const id of [...event.built, ...event.walls.map((/** @type {any} */ w) => w.id)]) {
    if (!measures.has(id)) problems.push(`防線 ${id} 不在公開版`);
  }
  for (const s of [...event.scenes, ...event.objects]) {
    if (!content.scenes?.[s.scene ?? s.id]) problems.push(`場景 ${s.scene ?? s.id} 不在公開版`);
  }
  return problems;
}

// ── 畫面 ──

/** 素材的網址（manifest 裡的檔名；查不到就用 <名稱>.png）。 @param {Ctx} ctx @param {string} name */
function assetUrl(ctx, name) {
  const meta = ctx.sprites?.meta?.(name);
  const file = typeof meta === 'string' ? meta : meta?.file;
  return `/assets/${file ?? `${name}.png`}`;
}

/** 像素小圖。 @param {Ctx} ctx @param {string} name @param {string} [className] */
function icon(ctx, name, className = 'ev1208-icon') {
  const img = el('img', className);
  img.src = assetUrl(ctx, name);
  img.alt = '';
  img.loading = 'lazy';
  return img;
}

/** 一條一格一格的長條。 @param {number} ratio 0–1 @param {string} [tone] */
function bar(ratio, tone = 'cyan') {
  const track = el('span', `ev1208-bar is-${tone}`);
  const fill = el('span', 'ev1208-bar-fill');
  fill.style.width = `${Math.max(0, Math.min(1, ratio)) * 100}%`;
  track.append(fill);
  track.setAttribute('aria-hidden', 'true');
  return track;
}

/** 排行的一列：名字（可帶小圖）＋長條＋數字。 @param {(Node | string)[]} name @param {number} ratio @param {string} value @param {string} [tone] */
function row(name, ratio, value, tone) {
  const li = el('li', 'ev1208-row');
  const label = el('span', 'ev1208-row-name');
  label.append(...name);
  li.append(label, bar(ratio, tone), el('span', 'ev1208-row-value', value));
  return li;
}

/** @param {string} title @param {HTMLElement} list */
function block(title, list) {
  const box = el('section', 'ev1208-block');
  box.append(el('h4', 'ev1208-h', title), list);
  return box;
}

/** @param {Ctx} ctx */
const eventOf = (ctx) => ctx.content[EVENT_ID];
/** 面板各頁用：openRecord 確認過有 event1208.json 才會畫頁面。 @param {Ctx} ctx */
const pageEvent = (ctx) => /** @type {NonNullable<ReturnType<typeof eventOf>>} */ (eventOf(ctx));

/** 合照有沒有（一個分頁只試一次，免得每翻一次就再要一次檔案）。 @type {Map<string, string | null>} 語言 → 檔案網址或 null */
const photoCache = new Map();

/** 第一頁：合照（還沒放進來就顯示同比例的佔位框）＋一行說明。 @param {Ctx} ctx */
function pagePhoto(ctx) {
  const t = ctx.t;
  const event = pageEvent(ctx);
  const lang = ctx.i18n?.lang ?? 'zh-TW';
  const figure = el('figure', 'ev1208-photo');
  const frame = el('div', 'ev1208-photo-frame is-pending');
  frame.style.setProperty('--photo-ratio', `${event.photo.w} / ${event.photo.h}`);
  const pending = el('span', 'ev1208-photo-pending', t('event1208.photo.pending'));
  const img = el('img');
  img.alt = t('event1208.photo.alt');
  img.width = event.photo.w;
  img.height = event.photo.h;
  img.hidden = true;
  const open = el('a', 'ev1208-photo-open', t('event1208.photo.open'));
  open.target = '_blank';
  open.rel = 'noopener';
  open.hidden = true;
  frame.append(pending, img);
  const caption = el('figcaption', 'ev1208-caption');
  caption.append(
    el('span', '', t('event1208.photo.caption', { n: event.travelers, start: event.start, end: event.end })),
    open,
  );
  figure.append(frame, caption);

  const show = (/** @type {string} */ url) => {
    frame.classList.remove('is-pending');
    pending.hidden = true;
    img.hidden = false;
    open.href = url;
    open.hidden = false;
  };
  const cached = photoCache.get(lang);
  if (cached === null) return [figure];
  if (cached) {
    img.src = cached;
    show(cached);
    return [figure];
  }
  const urls = photoFiles(event.photo, lang).map((file) => `/assets/photos/${file}`); // 合照在 public/assets/photos/（Task RF9）
  let at = 0;
  img.addEventListener('load', () => {
    photoCache.set(lang, urls[at]);
    show(urls[at]);
  });
  img.addEventListener('error', () => {
    at += 1;
    if (at < urls.length) img.src = urls[at];
    else photoCache.set(lang, null);
  });
  if (urls.length) img.src = urls[0];
  else photoCache.set(lang, null);
  return [figure];
}

/** 數字卡＋六道防線的進度。 @param {Ctx} ctx */
function pageNumbers(ctx) {
  const t = ctx.t;
  const event = pageEvent(ctx);
  const base = 'event1208.numbers';
  const range = { start: event.start, end: event.end };
  /** @type {[string, string, Record<string, string | number>][]} */
  const cards = [
    ['travelers', formatCount(event.travelers), {}],
    ['taps', formatCount(event.taps), {}],
    ['cards', formatCount(event.cards), { eggs: formatCount(event.eggsFound), kinds: event.eggKinds }],
    ['flags', formatCount(event.flags), {}],
    ['walls', `${event.built.length} / ${event.walls.length}`, { n: event.built.length, total: event.walls.length }],
    ['time', t(`${base}.time.value`, { n: event.minutes }), range],
  ];
  const grid = el('ul', 'ev1208-stats');
  for (const [id, value, vars] of cards) {
    const card = el('li', 'ev1208-stat');
    card.dataset.stat = /** @type {string} */ (id);
    card.append(
      el('strong', '', /** @type {string} */ (value)),
      el('span', 'ev1208-stat-label', t(`${base}.${id}.label`)),
      el('span', 'ev1208-stat-sub', t(`${base}.${id}.sub`, vars)),
    );
    grid.append(card);
  }
  const walls = el('ul', 'ev1208-rows ev1208-walls');
  for (const wall of event.walls) {
    const name = [icon(ctx, `def-${wall.id}`), t(`plaza.measure.${wall.id}`)];
    const li = row(name, wall.hp / wall.max, `${wall.hp} / ${wall.max}`, wall.built ? 'lime' : 'steel');
    li.append(el('span', `ev1208-tag${wall.built ? ' is-built' : ''}`, t(`${base}.${wall.built ? 'built' : 'unbuilt'}`)));
    walls.append(li);
  }
  const wallBox = block(t(`${base}.wallsTitle`), walls);
  wallBox.append(el('p', 'sheet-note', t(`${base}.wallsNote`, { max: event.walls[0]?.max ?? 0, n: event.built.length })));
  return [grid, wallBox, el('p', 'sheet-note', t('event1208.foot', { host: event.host.records }))];
}

/** 每人找到幾個彩蛋的分布＋匿名前 10 名。 @param {Ctx} ctx */
function pagePlayers(ctx) {
  const t = ctx.t;
  const event = pageEvent(ctx);
  const rows = binRows(event.eggBins);
  const peak = Math.max(1, ...rows.map((r) => r.n));
  const hist = el('ol', 'ev1208-hist');
  hist.style.setProperty('--cols', String(rows.length));
  for (const r of rows) {
    const col = el('li', 'ev1208-hist-col');
    const stick = el('span', 'ev1208-hist-bar');
    stick.style.height = `${(r.n / peak) * 100}%`;
    const well = el('span', 'ev1208-hist-well');
    well.append(stick);
    col.append(el('span', 'ev1208-hist-n', t('event1208.players.people', { n: r.n })), well, el('span', 'ev1208-hist-x', `${r.from}–${r.to}`));
    hist.append(col);
  }
  const top = el('ol', 'ev1208-rows ev1208-top');
  for (const p of event.top) {
    const name = [
      el('span', 'ev1208-rank', String(p.rank)),
      icon(ctx, `char-${p.kind}`),
      t('event1208.players.traveler', { no: String(p.no).padStart(2, '0') }),
    ];
    const li = row(name, p.eggs / event.eggKinds, `${p.eggs} / ${event.eggKinds}`, 'gold');
    li.dataset.rank = String(p.rank);
    top.append(li);
  }
  const lead = t('event1208.players.lead', {
    n: event.travelers, avg: averageEggs(event).toFixed(1), zero: event.zeroEggs,
  });
  const last = event.top[event.top.length - 1];
  const notes = [t('event1208.players.anon')];
  if (event.topTied > 0 && last) notes.unshift(t('event1208.players.tied', { n: event.topTied, eggs: last.eggs }));
  const cols = el('div', 'ev1208-cols');
  cols.append(block(t('event1208.players.hist', { size: event.eggBins.size }), hist), block(t('event1208.players.top'), top));
  return [el('p', 'ev1208-lead', lead), cols, el('p', 'sheet-note', notes.join(' '))];
}

/** 玩家自己找到了哪些彩蛋（排行上沒找到的不寫名字）。 @param {Ctx} ctx @returns {Set<string>} */
function foundEggs(ctx) {
  try {
    return foundIds(ctx.content, loadState(ctx.featureData?.('eggs')), ctx.game?.inspected ?? new Set());
  } catch {
    return new Set();
  }
}

/**
 * 彩蛋排行：最多人找到、最少人找到。玩家還沒找到的先不寫名字（跟圖鑑一樣），可以按鈕打開。
 * @param {Ctx} ctx @param {{ reveal: boolean, toggleReveal: () => void }} ui
 */
function pageEggs(ctx, ui) {
  const t = ctx.t;
  const event = pageEvent(ctx);
  const mine = foundEggs(ctx);
  const found = ui.reveal ? new Set(eggList(ctx.content).map((e) => e.id)) : mine;
  const { most, least } = rankEggs(event.eggs);
  const peak = Math.max(1, ...event.eggs.map((/** @type {any} */ e) => e.n));
  const used = new Set();
  /** @param {any[]} list @param {string} tone */
  const listOf = (list, tone) => {
    const box = el('ol', 'ev1208-rows');
    for (const entry of list) {
      const label = eggLabel(ctx.content, entry, found);
      used.add(label.type);
      const text = label.type === 'gone' ? t('event1208.eggs.gone', { name: t(label.key) })
        : label.type === 'hidden' ? t('event1208.eggs.hidden', { where: t(label.key) })
          : t(label.key);
      const li = row([text], entry.n / peak, t('event1208.eggs.people', { n: entry.n }), tone);
      li.classList.add(`is-${label.type}`);
      if (entry.id && mine.has(entry.id)) li.classList.add('is-mine');
      li.dataset.egg = entry.id ?? `gone:${entry.gone}`;
      box.append(li);
    }
    return box;
  };
  const cols = el('div', 'ev1208-cols');
  cols.append(block(t('event1208.eggs.most'), listOf(most, 'lime')), block(t('event1208.eggs.least'), listOf(least, 'steel')));
  const notes = [];
  if (used.has('hidden')) notes.push(t('event1208.eggs.hiddenNote'));
  if (used.has('gone')) notes.push(t('event1208.eggs.goneNote'));
  const lead = el('div', 'ev1208-lead-row');
  lead.append(el('p', 'ev1208-lead', t('event1208.eggs.lead', { kinds: event.eggKinds, found: formatCount(event.eggsFound) })));
  if (used.has('hidden') || ui.reveal) {
    const toggle = el('button', 'plain-btn ev1208-reveal', t(`event1208.eggs.${ui.reveal ? 'hide' : 'show'}`));
    toggle.type = 'button';
    toggle.setAttribute('aria-pressed', String(ui.reveal));
    toggle.addEventListener('click', ui.toggleReveal);
    lead.append(toggle);
  }
  const nodes = [lead, cols];
  if (notes.length) nodes.push(el('p', 'sheet-note', notes.join(' ')));
  return nodes;
}

/** 各場景的彩蛋發現率。 @param {Ctx} ctx */
function pageScenes(ctx) {
  const t = ctx.t;
  const event = pageEvent(ctx);
  const rates = event.scenes.map((/** @type {any} */ s) => ({ ...s, rate: sceneRate(s, event.records) }))
    .sort((/** @type {any} */ a, /** @type {any} */ b) => b.rate - a.rate);
  const peak = Math.max(0.0001, ...rates.map((/** @type {any} */ s) => s.rate));
  const list = el('ol', 'ev1208-rows ev1208-scenes');
  for (const s of rates) {
    const name = t('event1208.scenes.row', { name: t(ctx.content.scenes[s.id]?.name ?? s.id), eggs: s.eggs });
    const li = row([name], s.rate / peak, formatPercent(s.rate));
    li.dataset.scene = s.id;
    li.append(el('span', 'ev1208-row-extra', t('event1208.scenes.finds', { n: s.finds })));
    list.append(li);
  }
  return [
    list,
    el('p', 'sheet-note', `${t('event1208.scenes.lead', { records: event.records, host: event.host.records })} ${t('event1208.scenes.note')}`),
  ];
}

/** 最多人點的東西＋大家選的角色。 @param {Ctx} ctx */
function pageCrowd(ctx) {
  const t = ctx.t;
  const event = pageEvent(ctx);
  const peak = Math.max(1, ...event.objects.map((/** @type {any} */ o) => o.n));
  const objects = el('ol', 'ev1208-rows');
  for (const o of event.objects) {
    const name = t(`event1208.crowd.object.${o.id}`, o.measure ? { name: t(`plaza.measure.${o.measure}`) } : undefined);
    const li = row([name], o.n / peak, t('event1208.crowd.people', { n: o.n }), 'lime');
    li.dataset.object = o.id;
    objects.append(li);
  }
  const objectBox = block(t('event1208.crowd.objects'), objects);
  objectBox.append(el('p', 'sheet-note', t('event1208.crowd.objectsNote')));
  const kinds = el('ul', 'ev1208-kinds');
  for (const k of event.kinds) {
    const li = el('li', 'ev1208-kind');
    li.dataset.kind = k.kind;
    li.append(icon(ctx, `char-${k.kind}`, 'ev1208-icon is-big'), el('span', '', t(`kinds.${k.kind}`)), el('strong', '', String(k.n)));
    kinds.append(li);
  }
  return [objectBox, block(t('event1208.crowd.kinds'), kinds)];
}

const RENDER = /** @type {Record<string, (ctx: any, ui: any) => Node[]>} */ ({
  photo: pagePhoto, numbers: pageNumbers, players: pagePlayers, eggs: pageEggs, scenes: pageScenes, crowd: pageCrowd,
});

// ── 模組狀態 ──

/** 面板開著時的狀態（給 snapshot 與鍵盤用）。 @type {{ index: number, go: (delta: number) => void } | null} */
let panel = null;
/** 紀念碑、計數石的對話：0＝沒事，1＝剛調查、等對話打開，2＝對話開著、等它關掉。 */
let hintStage = 0;
let hintTicks = 0;
/** 面板開著時掛在 window 的鍵盤監聽（拆掉用 stopKeys(keyboard)）。 @type {{ keys: ((event: KeyboardEvent) => void) | null }} */
const keyboard = { keys: null };

/** @param {Ctx} ctx */
const seenOf = (ctx) => cleanSeen(ctx.featureData?.(EVENT_ID));
/** @param {Ctx} ctx */
const viewed = (ctx) => allSeen(seenOf(ctx));

/** 打開展示面板。 @param {Ctx} ctx @param {number} [startAt] 從第幾頁開始 */
export function openRecord(ctx, startAt = 0) {
  const t = ctx.t;
  if (!eventOf(ctx)) return false;
  let index = flip(startAt, 0);
  const wrap = el('div', 'ev1208');
  wrap.dataset.page = PAGES[index];
  const head = el('h3', 'ev1208-title');
  const page = el('div', 'ev1208-page');
  const nav = el('nav', 'ev1208-nav');
  nav.setAttribute('aria-label', t('event1208.nav.label'));
  const prev = el('button', 'plain-btn ev1208-prev', t('event1208.nav.prev'));
  const next = el('button', 'px-btn ev1208-next');
  prev.type = 'button';
  next.type = 'button';
  const where = el('div', 'ev1208-where');
  const dots = el('span', 'ev1208-dots');
  dots.setAttribute('aria-hidden', 'true');
  for (const id of PAGES) {
    const dot = el('i');
    dot.dataset.page = id;
    dots.append(dot);
  }
  const count = el('span', 'ev1208-count');
  count.setAttribute('aria-live', 'polite');
  where.append(dots, count, el('span', 'ev1208-keys', t('event1208.nav.keys')));
  nav.append(prev, where, next);
  wrap.append(head, page, nav);

  const ui = {
    reveal: false,
    toggleReveal: () => {
      ui.reveal = !ui.reveal;
      page.replaceChildren(...RENDER[PAGES[index]](ctx, ui));
      /** @type {HTMLElement | null} */ (page.querySelector('.ev1208-reveal'))?.focus();
    },
  };
  const render = () => {
    const id = PAGES[index];
    wrap.dataset.page = id;
    head.textContent = t(`event1208.page.${id}`);
    page.replaceChildren(...RENDER[id](ctx, ui));
    prev.disabled = index === 0;
    next.textContent = t(index === PAGES.length - 1 ? 'event1208.nav.done' : 'event1208.nav.next');
    ctx.sheet.setBodyExit?.(index === PAGES.length - 1); // 最後一頁的「完成」就是出口，右上 ✕ 讓位（Task FX26）
    count.textContent = t('event1208.nav.pageOf', { n: index + 1, total: PAGES.length });
    [...dots.children].forEach((dot, i) => dot.classList.toggle('is-on', i === index));
    const scroller = wrap.closest('#sheet-body');
    if (scroller) scroller.scrollTop = 0;
    const seen = seenOf(ctx);
    if (!seen.includes(id)) ctx.setFeatureData?.(EVENT_ID, { ...ctx.featureData?.(EVENT_ID), seen: addSeen(seen, id) });
    if (panel) panel.index = index;
  };
  const go = (/** @type {number} */ delta) => {
    const to = flip(index, delta);
    if (to === index) return;
    index = to;
    render();
  };
  prev.addEventListener('click', () => go(-1));
  next.addEventListener('click', () => {
    if (index === PAGES.length - 1) ctx.sheet.dismiss();
    else go(1);
  });

  // 觸控：左右滑翻頁（直的捲動不算）
  /** @type {{ x: number, y: number } | null} */
  let touch = null;
  wrap.addEventListener('touchstart', (event) => {
    const p = event.touches.length === 1 ? event.touches[0] : null;
    touch = p ? { x: p.clientX, y: p.clientY } : null;
  }, { passive: true });
  wrap.addEventListener('touchend', (event) => {
    const p = event.changedTouches[0];
    if (!touch || !p) return;
    const dx = p.clientX - touch.x;
    const dy = p.clientY - touch.y;
    touch = null;
    if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 2) go(dx < 0 ? 1 : -1);
  }, { passive: true });

  const closed = () => {
    stopKeys(keyboard);
    panel = null;
    ctx.persist?.();
    if (viewed(ctx)) unlock(ctx, ACHIEVEMENT);
  };
  ctx.sheet.showPanel({ kind: EVENT_ID, title: t('event1208.title'), nodes: [wrap], className: 'ev1208-body', onClose: closed });
  panel = { index, go };
  render();
  next.focus();

  // 鍵盤：左右鍵（或 A／D、PageUp／PageDown、Home／End）翻頁；Esc 由核心關面板
  stopKeys(keyboard);
  keyboard.keys = (event) => {
    if (ctx.sheet.kind !== EVENT_ID) {
      stopKeys(keyboard);
      panel = null;
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const delta = { ArrowRight: 1, KeyD: 1, PageDown: 1, ArrowLeft: -1, KeyA: -1, PageUp: -1, Home: -PAGES.length, End: PAGES.length }[event.code];
    if (!delta) return;
    event.preventDefault();
    go(delta);
  };
  addEventListener('keydown', keyboard.keys);
  return true;
}

export default defineFeature({
  id: EVENT_ID,
  order: { before: ['plaza'] }, // 紀念碑與計數石它只看不接手（說完話提示紀錄在繪馬架）

  /** 資料檔對不起來就在 console 說一聲（不擋遊戲）。 @param {Ctx} ctx */
  init(ctx) {
    const problems = eventOf(ctx) ? checkEvent(eventOf(ctx), ctx.content) : [];
    if (problems.length) console.warn(`[${EVENT_ID}]`, problems.join('；'));
  },

  /** @param {Ctx} ctx */
  onStart(ctx) {
    hintStage = 0;
    panel = null;
    stopKeys(keyboard);
    if (viewed(ctx)) unlock(ctx, ACHIEVEMENT); // 每頁都看過但面板不是正常關掉的（例如直接回標題），這裡補上
  },

  /**
   * 繪馬架：打開展示面板。紀念碑不接手（廣場模組處理），第一次調查時記下來，等對話結束提示一句。
   * 這個模組排在 plaza 之前（order.before）才看得到那兩個物件。
   * @param {Ctx} ctx @param {SceneObject} obj
   */
  onInteract(ctx, obj) {
    if (ctx.replaying?.()) return false;
    if (obj?.record === EVENT_ID) {
      ctx.markInspected?.(obj.id);
      return openRecord(ctx);
    }
    // 只在第一次調查時提示（Task FX17，RV1 R17）：廣場模組在這之後才記下「調查過」
    if (HINT_FROM.has(obj?.plaza) && !seenOf(ctx).length && !ctx.game?.inspected?.has?.(`plaza/${obj.id}`)) {
      hintStage = 1;
      hintTicks = 0;
    }
    return false;
  },

  /** 紀念碑的對話關掉之後，提示一次紀錄在哪。 @param {Ctx} ctx */
  tick(ctx) {
    if (!hintStage) return;
    const open = Boolean(ctx.dialog?.open);
    if (hintStage === 1) {
      hintTicks += 1;
      if (open) hintStage = 2;
      else if (hintTicks > 3) hintStage = 0; // 沒有對話
      return;
    }
    if (open) return;
    hintStage = 0;
    if (!ctx.sheet?.isOpen && !ctx.busy) ctx.showToast?.(ctx.t('event1208.hint'));
  },

  /** 自動化測試用。 @param {Ctx} ctx @param {Snapshot} snap */
  snapshot(ctx, snap) {
    return {
      ...snap,
      [EVENT_ID]: { open: ctx.sheet?.kind === EVENT_ID && Boolean(panel), page: panel ? PAGES[panel.index] : null, seen: seenOf(ctx), viewed: viewed(ctx) },
    };
  },
});
