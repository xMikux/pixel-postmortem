// @ts-check
// 功能模組：收集進度（Task ACH3，提案 docs/achievements-proposal.md §3–§5）。
// - collectionProgress(content, save, { dragon })：純函式，從內容檔與存檔算出每一類收集的 { id, n, total, rooms }。
//   數字全部從資料算（證據卡＝flow 的卡、彩蛋＝圖鑑扣掉小龍格、道具、小玩具的 toy.collect、攤位獎品的 toy.prize、繪馬架頁數、木箱卡池、紙簍），不寫死。
// - 收藏家 collect-all：一般的每一類都收齊就解開（完全看存檔，可以事後補發）。
// - 龍龍愛好者 dragon-devotee：只看小龍專屬的五件事（小龍格的旗標＋四個小龍成就已解開），不包含收藏家（使用者 12/9 決定）。
// - 給成就面板登記進度（achievements.js 的 registerProgress）：自己的兩個、既有的幾個，以及 ACH2 feats.js 的 featProgress。
// - Task FX18（RV1 R4）：成就面板只放一行「收集 n / N」＋「打開圖鑑」；每一類的進度放在圖鑑最上面（祭典獎品四類合成一行），
//   圖鑑多一頁「祭典獎品」（扭蛋、撈金魚、射擊攤、抽籤四段）。收藏家的算法不變（collectedAll 照樣看每一類）。
// 字在 i18n 的 collection.*，樣式在 css/collection.css（init 時自己載入）。
/** @import { Content, Ctx, SaveData, SceneObject } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { el } from '../../engine/dom.js';
import { DRAGON_KIND, playerKind } from '../progress.js';
import {
  keepStorage, progressBar, readKeep, registerClue, registerHidden, registerProgress, registerSection, triedCombos, unlock, unlockedOf,
} from './achievements.js';
import {
  dragonOnlyIds, eggCounts, eggList, foundIds, loadState as loadEggs, openBook, registerBookHeader, registerBookPage, spriteUrl, unlockedItems,
} from './eggs.js';
import { loadStalls } from './stalls.js';
import { prizePools, savedPrizes } from '../prizes.js';
import { cleanSeen, PAGES } from './event1208.js';
import { loadDragonData } from '../lies.js';
import { cleanRoomData, crateState, roomVisited, SCENE as DEVROOM } from '../devroom.js';
import { featProgress, PROGRESS_IDS } from './feats.js';
import { festivalLit, PLAZA } from './plaza.js';

export const COLLECTION_ID = 'collection';
export const COLLECT_ALL = 'collect-all';
export const DEVOTEE = 'dragon-devotee';
const CSS_HREF = '/css/collection.css';
const CHECK_MS = 1000;
/** 不是房間的「在哪裡」（面板顯示 collection.where.*）。 */
export const WHERE = /** @type {const} */ ({ roaming: '*roaming', anywhere: '*anywhere' });

/** 小龍專屬的五件事：哪一類、用哪個成就（或旗標）判斷做完了。 */
export const DEVOTEE_STEPS = /** @type {const} */ ([
  { id: 'dragon-card', flag: 'dragon/arrived' },
  { id: 'dragon-snacks', ach: 'dragon-snacks' },
  { id: 'dragon-devroom', ach: 'devroom-fed' },
  { id: 'dragon-nap', ach: 'devroom-nap' },
  { id: 'dragon-dress', ach: 'devroom-dress' },
]);

// ── 純函式 ──

/** @param {any} v */
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** 房間照 content.scenes 的順序排、去掉重複（不是房間的 * 開頭排最後）。 @param {Content} content @param {Iterable<string | null | undefined>} list */
export function orderRooms(content, list) {
  const order = Object.keys(content.scenes ?? {});
  const set = new Set([...list].filter((r) => typeof r === 'string'));
  const rooms = order.filter((id) => set.has(id));
  const rest = [...set].filter((id) => !order.includes(id));
  return [...rooms, ...rest];
}

/**
 * 存檔整理成算進度要的樣子。
 * @param {{ inspected?: Iterable<string> | Set<string>, cards?: Iterable<string>, ext?: Record<string, any> }} save 存檔，或測試給的一部分（inspected 可以是 Set）
 */
function readSave(save) {
  const s = isObject(save) ? save : {};
  const inspected = s.inspected instanceof Set ? s.inspected : new Set(Array.isArray(s.inspected) ? s.inspected : []);
  const cards = new Set(Array.isArray(s.cards) ? s.cards : s.cards instanceof Set ? [...s.cards] : []);
  return { inspected, cards, ext: /** @type {Record<string, any>} */ (isObject(s.ext) ? s.ext : {}) };
}

/** 小玩具會收集的（toy.collect）：{ key, scene, total }，照場景順序。 @param {Content} content */
export function toyCollections(content) {
  /** @type {{ key: string, scene: string, total: number }[]} */
  const out = [];
  for (const [scene, def] of Object.entries(content.scenes ?? {})) {
    for (const obj of /** @type {any} */ (def)?.objects ?? []) {
      const key = obj?.toy?.collect;
      if (typeof key !== 'string' || out.some((c) => c.key === key)) continue;
      out.push({ key, scene, total: Array.isArray(obj.lines) ? obj.lines.length : 0 });
    }
  }
  return out;
}

/** 某個欄位標記的物件在哪個場景（例如繪馬架 record: "event1208"）。 @param {Content} content @param {string} field @param {string} value */
function sceneWith(content, field, value) {
  for (const [scene, def] of Object.entries(content.scenes ?? {})) {
    if ((/** @type {any} */ (def)?.objects ?? []).some((/** @type {Record<string, unknown>} */ o) => o?.[field] === value)) return scene;
  }
  return null;
}

/** 木箱的卡池（devroom.json 的 crate.pool 裡、rejects 真的有的）。 @param {Content} content */
export function cratePool(content) {
  const room = /** @type {Partial<NonNullable<Content['devroom']>>} */ (content.devroom ?? {});
  const known = new Set((room.rejects ?? []).map((r) => r.id));
  return /** @type {string[]} */ ((room.crate?.pool ?? []).filter((/** @type {string} */ id) => known.has(id)));
}

/** @typedef {(id: string, things: { have: boolean, room: string | null | undefined }[], dragon?: boolean) => void} AddProgress */

/** @param {Content} content @param {Set<string>} inspected @param {Record<string, any>} ext
 * @param {Set<string>} only @param {AddProgress} add */
function addEggProgress(content, inspected, ext, only, add) {
  // 彩蛋圖鑑：扣掉只有小龍拿得到的格子
  const found = foundIds(content, loadEggs(ext.eggs), inspected);
  add('eggs', eggList(content).filter((egg) => !only.has(egg.id)).map((egg) => ({
    have: found.has(egg.id), room: egg.scene ?? (egg.runner ? WHERE.roaming : WHERE.anywhere),
  })));

  // 道具：數量解鎖的（哪裡都行）與場景限定的
  const items = content.eggs?.items ?? [];
  const have = new Set(unlockedItems(content, eggCounts(content, found)).map((/** @type {any} */ i) => i.id));
  add('items', items.map((/** @type {any} */ i) => ({ have: have.has(i.id), room: i.scene ?? WHERE.anywhere })));
}

/** @param {Content} content @param {ReturnType<typeof cleanRoomData>} devroom @param {AddProgress} add */
function addRoomProgress(content, devroom, add) {
  if (content.devroom) {
    const pool = cratePool(content);
    const crate = new Set(crateState(devroom.crate, pool).seen);
    add('crate', pool.map((id) => ({ have: crate.has(id), room: 'devroom' })));
    const drawn = new Set(devroom.drawn);
    add('papers', (content.devroom.papers ?? []).map((/** @type {any} */ p) => ({ have: drawn.has(p.id), room: 'devroom' })));
  }
}

/** @param {Content} content @param {Set<string>} inspected @param {Record<string, any>} ext
 * @param {Set<string>} only @param {ReturnType<typeof cleanRoomData>} devroom @param {Record<string, number>} unlocked @param {AddProgress} add */
function addDragonProgress(content, inspected, ext, only, devroom, unlocked, add) {
  // ── 只有小龍拿得到的 ──
  const spawn = content.start?.scene ?? 'lobby';
  add('dragon-card', [...only].map(() => ({ have: inspected.has('dragon/arrived'), room: spawn })), true);
  const eaten = new Set(loadDragonData(ext.dragon).eaten);
  add('dragon-snacks', (content.lies?.items ?? []).map((/** @type {any} */ l) => ({ have: eaten.has(l.id), room: l.scene })), true);
  const roomEaten = new Set(devroom.eaten);
  add('dragon-devroom', (content.devroom?.lies?.items ?? []).map((/** @type {any} */ l) => ({ have: roomEaten.has(l.id), room: 'devroom' })), true);
  if (content.devroom) {
    add('dragon-nap', [{ have: 'devroom-nap' in unlocked, room: 'devroom' }], true);
    add('dragon-dress', [{ have: devroom.dressed || 'devroom-dress' in unlocked, room: 'devroom' }], true);
  }
}

/** @param {ReturnType<typeof collectionProgress>} out @param {Record<string, number>} unlocked */
function fillUnlockedRows(out, unlocked) {
  // 成就已經解開的，那一類當作滿的（不怕別的模組改內部欄位）
  for (const step of DEVOTEE_STEPS) {
    const row = out.find((r) => r.id === step.id);
    if (row && 'ach' in step && step.ach in unlocked) Object.assign(row, { n: row.total, rooms: [] });
  }
}

/**
 * 每一類收集的進度。一般玩家的類別都算進收藏家；opts.dragon 時另外加上小龍專屬的類別（dragon: true）。
 * rooms：還沒收齊的東西在哪些房間（場景 id，照場景順序；不是房間的用 WHERE 的 * 開頭字）。
 * secret：整類都在開發者的小房間裡（'devroom'）；玩家還沒進過房間時面板不顯示這一類（Task FX10 N1），收藏家照樣要收齊。
 * @param {Content} content
 * @param {{ inspected?: Iterable<string> | Set<string>, cards?: string[], ext?: Record<string, any> }} save
 * @param {{ dragon?: boolean, unlocked?: Record<string, number> }} [opts] unlocked 不給就讀 save.ext.achievements
 * @returns {{ id: string, n: number, total: number, rooms: string[], dragon?: boolean, secret?: string }[]}
 */
export function collectionProgress(content, save, opts = {}) {
  const { inspected, cards, ext } = readSave(save);
  const unlocked = opts.unlocked ?? (isObject(ext.achievements) ? ext.achievements : {});
  /** @type {{ id: string, n: number, total: number, rooms: string[], dragon?: boolean, secret?: string }[]} */
  const out = [];
  /** @type {AddProgress} */
  const add = (id, things, dragon = false) => {
    if (!things.length) return;
    const n = things.filter((x) => x.have).length;
    const rooms = orderRooms(content, things.filter((x) => !x.have).map((x) => x.room));
    const secret = things.every((x) => x.room === DEVROOM) ? { secret: DEVROOM } : {};
    out.push({ id, n, total: things.length, rooms, ...(dragon ? { dragon: true } : {}), ...secret });
  };

  // 證據卡：flow 裡每一間要收的卡
  add('cards', (content.flow ?? []).flatMap((/** @type {any} */ e) => (e.cards ?? []).map((/** @type {string} */ c) => ({ have: cards.has(c), room: e.room }))));

  const only = dragonOnlyIds(content);
  addEggProgress(content, inspected, ext, only, add);

  // 小玩具抽到的（扭蛋、抽籤…）
  const stalls = loadStalls(ext.stalls);
  for (const c of toyCollections(content)) {
    const got = new Set((stalls.collected[c.key] ?? []).filter((i) => i < c.total));
    add(c.key, Array.from({ length: c.total }, (_, i) => ({ have: got.has(i), room: c.scene })));
  }

  // 攤位的獎品（扭蛋、撈金魚、射擊攤、抽籤，Task FX12／FX15）：獎池裡每一種拿過沒有（舊存檔的 toy.collect 也算）
  const prizes = savedPrizes(content, ext.stalls);
  for (const pool of prizePools(content)) {
    const got = new Set(prizes[pool.key] ?? []);
    add(pool.key, pool.items.map((it) => ({ have: got.has(it.id), room: pool.scene })));
  }

  // 12 月 8 日的紀錄（繪馬架）
  if (content.event1208) {
    const seen = new Set(cleanSeen(ext.event1208));
    const room = sceneWith(content, 'record', 'event1208');
    add('record', PAGES.map((p) => ({ have: seen.has(p), room })));
  }

  // 開發者的小房間：木箱的落選角色、紙簍的草稿
  const devroom = cleanRoomData(ext.devroom);
  addRoomProgress(content, devroom, add);

  if (!opts.dragon) return out;

  addDragonProgress(content, inspected, ext, only, devroom, unlocked, add);
  fillUnlockedRows(out, unlocked);
  return out;
}

/**
 * 面板上要顯示的類別：還沒進過小房間時，整類都在小房間裡的（secret）不顯示，合計也不算它們（Task FX10 N1）。
 * 收藏家的判斷（collectedAll）不經過這裡，照樣要收齊。
 * @template {{ secret?: string }} T @param {T[]} rows @param {boolean} visited
 * @returns {T[]}
 */
export function visibleRows(rows, visited) {
  return visited ? rows : rows.filter((r) => r.secret !== DEVROOM);
}

/** 一般的每一類都收齊了沒（收藏家）。 @param {{ n: number, total: number, dragon?: boolean }[]} rows */
export function collectedAll(rows) {
  const general = rows.filter((r) => !r.dragon);
  return general.length > 0 && general.every((r) => r.total > 0 && r.n >= r.total);
}

/** 合計（收藏家的進度）。 @param {{ n: number, total: number, dragon?: boolean }[]} rows */
export function collectionTotal(rows) {
  const general = rows.filter((r) => !r.dragon);
  return { n: general.reduce((s, r) => s + Math.min(r.n, r.total), 0), total: general.reduce((s, r) => s + r.total, 0) };
}

/**
 * 龍龍愛好者的五件事：每件 { id, done }。小龍格看旗標，其他看成就已解開。
 * @param {Iterable<string>} inspected @param {Record<string, number>} unlocked
 */
export function devoteeSteps(inspected, unlocked) {
  const flags = new Set(inspected);
  return DEVOTEE_STEPS.map((step) => ({ id: step.id, done: 'flag' in step ? flags.has(step.flag) : step.ach in unlocked }));
}

/** @param {Iterable<string>} inspected @param {Record<string, number>} unlocked */
export function devoteeDone(inspected, unlocked) {
  return devoteeSteps(inspected, unlocked).every((s) => s.done);
}

/**
 * 看存檔就該解開的（收藏家、龍龍愛好者）。
 * @param {Content} content @param {Partial<SaveData>} save @param {Record<string, number>} unlocked
 */
export function collectionUnlocks(content, save, unlocked) {
  const { inspected } = readSave(save);
  /** @type {string[]} */
  const ids = [];
  if (collectedAll(collectionProgress(content, save, { unlocked }))) ids.push(COLLECT_ALL);
  if (devoteeDone(inspected, unlocked)) ids.push(DEVOTEE);
  return ids;
}

// ── 接線 ──

/** 面板與檢查用的存檔：遊戲在跑時用當下的調查旗標與卡（還沒存檔的也算）。 @param {Ctx} ctx @returns {Partial<SaveData>} */
export function liveSave(ctx) {
  /** @type {Partial<SaveData>} */
  const save = ctx.getSave?.() ?? {};
  if (!ctx.running || !ctx.game) return save;
  return { ...save, inspected: [...(ctx.game.inspected ?? save.inspected ?? [])], cards: [...(ctx.game.cards ?? save.cards ?? [])] };
}

/** 玩家進過開發者的小房間了沒（看當下的調查旗標）。 @param {Ctx} ctx */
export function devroomVisited(ctx) {
  return roomVisited(liveSave(ctx).inspected ?? []);
}

/** 現在是不是小龍。 @param {Ctx} ctx */
export const isDragon = (ctx) => playerKind(ctx.getSave?.() ?? {}) === DRAGON_KIND;

/** @param {Ctx} ctx */
function rowsOf(ctx, dragon = false) {
  return collectionProgress(ctx.content, liveSave(ctx), { dragon, unlocked: unlockedOf(ctx) });
}

/** @param {Ctx} ctx @param {string} id */
const rowProgress = (ctx, id) => {
  const row = rowsOf(ctx, true).find((r) => r.id === id);
  return row ? { n: row.n, total: row.total } : null;
};

/** 「還沒找到的在哪裡」的名字：房間用場景名，* 開頭的用 collection.where.*。 @param {Ctx} ctx @param {string} room */
function whereName(ctx, room) {
  if (room.startsWith('*')) return ctx.t(`collection.where.${room.slice(1)}`);
  const scene = ctx.content.scenes?.[room];
  return scene ? ctx.t(scene.name) : room;
}

/** 祭典獎品（扭蛋、撈金魚、射擊攤、抽籤）合成一類時的 id（Task FX18）。 */
export const PRIZES = 'prizes';

/**
 * 顯示用：攤位獎品的幾類（獎池）合成一行「祭典獎品」，放在第一個獎池的位置（Task FX18，RV1 第 3 節）。
 * 只是顯示：收藏家照樣看每一類（collectedAll 不經過這裡），合計不變。
 * @template {{ id: string, n: number, total: number, rooms: string[] }} T
 * @param {Content} content @param {T[]} rows @returns {(T | { id: string, n: number, total: number, rooms: string[] })[]}
 */
export function mergePrizeRows(content, rows) {
  const keys = new Set(prizePools(content).map((p) => p.key));
  const parts = rows.filter((r) => keys.has(r.id));
  if (parts.length < 2) return rows;
  const merged = {
    id: PRIZES,
    n: parts.reduce((s, r) => s + Math.min(r.n, r.total), 0),
    total: parts.reduce((s, r) => s + r.total, 0),
    rooms: orderRooms(content, parts.flatMap((r) => r.rooms)),
  };
  /** @type {any[]} */
  const out = [];
  for (const r of rows) {
    if (!keys.has(r.id)) out.push(r);
    else if (r === parts[0]) out.push(merged);
  }
  return out;
}

/** 每一類一行：名字・數字・細長進度條；沒滿的可以點開看還沒找到的在哪些房間（只列房間）。 @param {Ctx} ctx @param {any} row */
function collectionRow(ctx, row) {
  const t = ctx.t;
  const full = row.n >= row.total;
  const name = el('span', 'col-name', t(`collection.cat.${row.id}`));
  const count = el('span', 'col-count', full ? `✓ ${row.n} / ${row.total}` : `${row.n} / ${row.total}`);
  const bar = progressBar(row.n, row.total);
  const line = el(full ? 'div' : 'details', `col-row${full ? ' is-full' : ''}`);
  line.dataset.col = row.id;
  if (full) {
    line.append(name, count, bar);
  } else {
    const summary = el('summary');
    summary.append(name, count, bar);
    const where = row.rooms.map((/** @type {string} */ r) => whereName(ctx, r)).join(t('collection.sep'));
    line.append(summary, el('p', 'col-where', t('collection.missingIn', { rooms: where })));
  }
  return line;
}

/** 收集的合計（還沒進過小房間時不算小房間那兩類，跟以前的收集區塊一樣）。 @param {Ctx} ctx */
export function collectionSum(ctx) {
  return collectionTotal(visibleRows(rowsOf(ctx), devroomVisited(ctx)));
}

/**
 * 成就面板最上面的「收集」縮成一行（Task FX18，RV1 R4）：「收集 n / N」＋進度條＋「打開圖鑑」。
 * 每一類的進度搬到圖鑑最上面（collectionSummary）。遊戲沒在跑（標題畫面）時沒有按鈕。
 * @param {Ctx} ctx
 */
export function collectionSection(ctx) {
  const t = ctx.t;
  const rows = visibleRows(rowsOf(ctx), devroomVisited(ctx));
  if (!rows.length) return null;
  const sum = collectionTotal(rows);
  const box = el('section', 'col-block col-line');
  const text = el('p', 'col-line-text', t('collection.line', sum));
  box.append(text);
  if (ctx.running && ctx.sheet) {
    const btn = el('button', 'plain-btn col-open', t('collection.open'));
    btn.type = 'button';
    btn.addEventListener('click', () => {
      ctx.sheet.close?.();
      openBook(ctx, 'book', { summary: true });
    });
    box.append(btn);
  }
  box.append(progressBar(sum.n, sum.total));
  return box;
}

/**
 * 圖鑑最上面的收集進度（Task FX18）：摺起來的一行「收集進度 n / N」，打開是每一類（祭典獎品合成一行）。
 * 從成就面板的「打開圖鑑」過來時一打開就展開。
 * @param {Ctx} ctx @param {{ open?: boolean }} [opts]
 */
export function collectionSummary(ctx, opts = {}) {
  const t = ctx.t;
  const rows = visibleRows(rowsOf(ctx), devroomVisited(ctx));
  if (!rows.length) return null;
  const sum = collectionTotal(rows);
  const box = el('details', 'col-block col-summary');
  box.open = Boolean(opts.open);
  const head = el('summary', 'col-title');
  head.append(el('span', 'col-summary-name', t('collection.summary')), el('span', 'col-sum', t('collection.count', sum)));
  box.append(head, progressBar(sum.n, sum.total));
  if (rows.some((row) => row.rooms.includes(PLAZA)) && !festivalLit(new Set(liveSave(ctx).inspected))) {
    box.append(el('p', 'col-where', t('festival.collectLater')));
  }
  for (const row of mergePrizeRows(ctx.content, rows)) box.append(collectionRow(ctx, row));
  return box;
}

/**
 * 圖鑑的「祭典獎品」頁（Task FX18）：扭蛋、撈金魚、射擊攤、抽籤四段，照場景順序。
 * 拿過的：圖＋名字，點開看那一句；沒拿過的：剪影＋ ？？？。抽籤沒有圖，只有名字。
 * @param {Ctx} ctx @param {HTMLElement} body
 */
export function renderPrizes(ctx, body) {
  const t = ctx.t;
  const save = liveSave(ctx);
  const have = savedPrizes(ctx.content, save.ext?.stalls);
  body.append(el('p', 'sheet-note', t('collection.prizes.note')));
  const pools = prizePools(ctx.content);
  if (pools.some((pool) => pool.scene === PLAZA) && !festivalLit(new Set(save.inspected))) {
    body.append(el('p', 'sheet-note', t('festival.collectLater')));
  }
  for (const pool of pools) {
    const got = new Set(have[pool.key] ?? []);
    const n = pool.items.filter((it) => got.has(it.id)).length;
    const section = el('section', 'prize-group');
    section.dataset.pool = pool.key;
    const head = el('h3', 'map-chapter', t('eggs.groupHead', { name: t(`collection.cat.${pool.key}`), n, total: pool.items.length }));
    section.append(head, el('p', 'prize-where', t('collection.prizes.where', { room: whereName(ctx, pool.scene) })));
    const grid = el('ul', 'prize-grid');
    for (const item of pool.items) {
      const mine = got.has(item.id);
      const li = el('li', `prize-cell${mine ? ' is-found' : ''}${item.sprite ? '' : ' no-art'}`);
      li.dataset.prize = item.id;
      const img = () => {
        const node = el('img');
        node.src = spriteUrl(ctx, /** @type {string} */ (item.sprite));
        node.alt = '';
        return node;
      };
      const name = mine ? t(`prizes.${pool.key}.${item.id}.name`) : t('eggs.unknown');
      if (mine && item.quip) {
        const box = el('details', 'prize-detail');
        const summary = el('summary');
        if (item.sprite) summary.append(img());
        summary.append(el('strong', '', name));
        box.append(summary, el('span', 'prize-quip', t(`prizes.${pool.key}.${item.id}.quip`)));
        li.append(box);
      } else {
        if (item.sprite) li.append(img());
        li.append(el('strong', '', name));
      }
      grid.append(li);
    }
    section.append(grid);
    body.append(section);
  }
}

/** 登記成就的進度顯示（成就面板沒解開時顯示 n / total）、面板最上面的一行收集，以及圖鑑的收集進度與「祭典獎品」頁。 */
export function registerAll() {
  registerSection(collectionSection);
  registerBookHeader((c, o) => collectionSummary(c, o));
  registerBookPage({ id: PRIZES, label: 'collection.cat.prizes', render: renderPrizes });
  // 還沒進過小房間：房間裡的成就整個不顯示（不是 ？？？）；收藏家的線索不點名房間（Task FX10 N1）
  registerHidden((c, a) => a?.room === DEVROOM && !devroomVisited(c));
  registerClue(COLLECT_ALL, (c) => (devroomVisited(c) ? null : c.t('collection.ach.all.clue')));
  registerProgress(COLLECT_ALL, (c) => collectionTotal(rowsOf(c)));
  registerProgress(DEVOTEE, (c) => {
    const steps = devoteeSteps(liveSave(c).inspected ?? [], unlockedOf(c));
    return { n: steps.filter((s) => s.done).length, total: steps.length };
  });
  registerProgress('eggs-all', (c) => rowProgress(c, 'eggs'));
  registerProgress('eggs-37', (c) => {
    const at = c.content.eggs?.titleAt;
    if (!Number.isFinite(at)) return null;
    const save = readSave(liveSave(c));
    return { n: Math.min(at, foundIds(c.content, loadEggs(save.ext.eggs), save.inspected).size), total: at };
  });
  registerProgress('record-1208', (c) => rowProgress(c, 'record'));
  registerProgress('devroom-crate', (c) => rowProgress(c, 'crate'));
  registerProgress('dragon-snacks', (c) => rowProgress(c, 'dragon-snacks'));
  registerProgress('devroom-fed', (c) => rowProgress(c, 'dragon-devroom'));
  registerProgress('lobby-gacha', (c) => rowProgress(c, 'gacha'));
  registerProgress('plaza-omikuji', (c) => rowProgress(c, 'omikuji'));
  registerProgress('all-combos', (c) => ({ n: triedCombos(liveSave(c).ext?.defend).size, total: c.content.plaza?.combos ?? 20 }));
  registerProgress('stone-100', (c) => {
    const goal = c.content.plaza?.stoneGoal;
    const n = readKeep(keepStorage(c)).stone;
    return Number.isFinite(goal) ? { n: Math.min(goal, Number.isFinite(n) ? Math.floor(n) : 0), total: goal } : null;
  });
  registerProgress('devroom-all', (c) => {
    const rule = (c.content.devroom?.achievements ?? []).find((/** @type {any} */ a) => a.id === 'devroom-all')?.rule;
    if (!Array.isArray(rule?.flags)) return null;
    const inspected = new Set(liveSave(c).inspected ?? []);
    return { n: rule.flags.filter((/** @type {string} */ f) => inspected.has(f)).length, total: rule.flags.length };
  });
  // ACH2（feats.js）的：跟上台上的倒數、叢集導覽、每扇門都敲過
  for (const id of PROGRESS_IDS) registerProgress(id, (c) => featProgress(c.content, liveSave(c).ext?.feats, id));
}

let lastCheck = 0;

/** @param {Ctx} ctx */
function check(ctx) {
  for (const id of collectionUnlocks(ctx.content, liveSave(ctx), unlockedOf(ctx))) unlock(ctx, id);
}

export default defineFeature({
  id: COLLECTION_ID,

  init() {
    if (typeof document !== 'undefined' && !document.querySelector(`link[href="${CSS_HREF}"]`)) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = CSS_HREF;
      document.head.append(link);
    }
    registerAll();
  },

  /** 開始遊戲：下一幀馬上檢查一次（事後補發）。 */
  onStart() {
    lastCheck = 0;
  },

  /** 每秒看一次存檔。 @param {Ctx} ctx @param {{ now: number }} info */
  tick(ctx, { now }) {
    if (lastCheck && now - lastCheck < CHECK_MS) return;
    lastCheck = now || 1;
    check(ctx);
  },
});
