// @ts-check
// 換你防守的進度（存檔 ext.defend）：防守房間、成就、祭典廣場（神域的柱子與反思）、收集頁共用同一套解讀。
// 合法的防線、名額、20 種組合與牆的上限都從內容檔（content.defense，defend/defense.json）來。
//
// 遊戲寫進存檔的只有四欄（defense.js 從第一版起都一樣）：
//   built：目前蓋好的防線（0～limit 道，照 measures 的順序）、tried：試過的組合鍵（"m1+m4+m5"，照 measures 排、用 + 連）、
//   walls：三道沒蓋完的牆各蓋到幾塊（{ "wall-98": 115, … }）、achievement：20 種都試過了。
//
// 舊欄位（別名）只在 readDefense 這一個地方處理。它們來自早期的成就模組：在 defense.js 還沒寫好之前，先寬鬆接受幾種可能的欄位名稱與格式；
// 之後 defense.js 只寫上面四欄，
// 範例存檔與各版程式都找不到寫過別名的證據。為了不改變成就、神域與收集頁原本讀得到的東西，別名照當時的寬鬆規則讀進來，
// 但一律排在正式欄位後面：正式欄位在（例如 built 是陣列）就用正式欄位。
// 寫回去時（writeDefense）只換掉四個正式欄位，其他欄位（別名、看不懂的欄位、walls 裡不是牆 id 的鍵）原封不動地留著。
import { isObject } from '../engine/util.js';

/** 存檔 ext 裡的鍵。 */
export const EXT_ID = 'defend';

/** 舊的「試過的組合」欄位：陣列（組合字串或 id 陣列），或以組合為鍵的物件。和正式的 tried 合併、不重複。 */
const TRIED_ALIASES = Object.freeze(['combos', 'triedCombos', 'history', 'seen']);
/** 舊的「最後蓋的那組」欄位：完整一組（limit 道）的陣列或字串。正式的 built 不是陣列時，依序取第一個讀得懂的。 */
const BUILT_ALIASES = Object.freeze(['last', 'lastCombo', 'chosen', 'picked', 'combo', 'current', 'selected']);
/** 舊的「牆都蓋完了」旗標：ext.defend.wallsDone === true，或 ext.defend.walls.done === true。 */
const WALLS_DONE_ALIAS = 'wallsDone';

/**
 * @typedef {{ measures: string[], limit: number, walls: { id: string, start: number, total: number }[] }} DefenseRules
 * content.defense 裡這裡會用到的部分。
 * @typedef {{ built: string[], tried: string[], walls: Record<string, number>, achievement: boolean }} DefenseProgress
 */


/** 組合的鍵：照 measures 的順序排好、用 + 連起來。 @param {DefenseRules} data @param {string[]} ids */
export function comboKey(data, ids) {
  return data.measures.filter((m) => ids.includes(m)).join('+');
}

/** 所有「measures 選 limit 道」的組合（照順序）。 @param {DefenseRules} data @returns {string[][]} */
export function allCombos(data) {
  /** @type {string[][]} */
  const out = [];
  const ms = data.measures;
  const pick = (/** @type {number} */ from, /** @type {string[]} */ acc) => {
    if (acc.length === data.limit) {
      out.push(acc);
      return;
    }
    for (let i = from; i < ms.length; i++) pick(i + 1, [...acc, ms[i]]);
  };
  pick(0, []);
  return out;
}

/** 一組 id：不重複的剛好 limit 道、每道都認得才算，回傳照 measures 排好的；否則 null。 @param {DefenseRules} data @param {unknown[]} parts */
function pickCombo(data, parts) {
  const ids = [...new Set(parts.filter((id) => typeof id === 'string' && id !== ''))].map(String);
  if (ids.length !== data.limit || !ids.every((id) => data.measures.includes(id))) return null;
  return data.measures.filter((m) => ids.includes(m));
}

/**
 * 讀一組防線：陣列（["m4", "m1", "m5"]）或字串。回傳照 measures 排好的 id，否則 null。
 * 字串先當正式的組合鍵讀（comboKey 寫的：措施 id 用 + 連），措施 id 裡有連字號（"wall-a+wall-b+wall-c"）也讀得回來；
 * 不是的話才用舊的寬鬆規則（"m1,m4,m5"、"m1 m4 m5"：任何非英數字元都當分隔）。
 * @param {DefenseRules} data @param {unknown} value @returns {string[] | null}
 */
export function parseCombo(data, value) {
  if (Array.isArray(value)) return pickCombo(data, value);
  if (typeof value !== 'string') return null;
  return pickCombo(data, value.split('+')) ?? pickCombo(data, value.split(/[^a-z0-9]+/i));
}

/** 一個欄位裡的組合：陣列的每一項，或物件的每一個鍵。 @param {unknown} value @returns {unknown[]} */
const comboItems = (value) => (Array.isArray(value) ? value : isObject(value) ? Object.keys(value) : []);

/** @param {DefenseRules} data @param {Record<string, any>} r */
function readBuilt(data, r) {
  if (Array.isArray(r.built)) return data.measures.filter((m) => r.built.includes(m)).slice(0, data.limit);
  for (const field of ['built', ...BUILT_ALIASES]) {
    const ids = parseCombo(data, r[field]);
    if (ids) return ids;
  }
  return [];
}

/** @param {DefenseRules} data @param {Record<string, any>} r */
function readTried(data, r) {
  /** @type {Set<string>} */
  const keys = new Set();
  for (const field of ['tried', ...TRIED_ALIASES]) {
    for (const item of comboItems(r[field])) {
      const ids = parseCombo(data, item);
      if (ids) keys.add(comboKey(data, ids));
    }
  }
  return [...keys];
}

/**
 * 舊格式說「牆都蓋完了」（舊的規則）：旗標；walls 是陣列，至少有牆數那麼多項、每項都是到了上限的數字；
 * 或 walls 是物件，裡面的數字至少有牆數那麼多個、全都到了上限（不看鍵名）。
 * @param {DefenseRules} data @param {Record<string, any>} r
 */
function wallsDoneAlias(data, r) {
  if (r[WALLS_DONE_ALIAS] === true) return true;
  const walls = r.walls;
  if (isObject(walls) && walls.done === true) return true;
  if (!data.walls.length) return false;
  const top = Math.max(...data.walls.map((w) => w.total));
  const full = (/** @type {unknown} */ v) => typeof v === 'number' && v >= top;
  if (Array.isArray(walls)) return walls.length >= data.walls.length && walls.every(full);
  const numbers = isObject(walls) ? Object.values(walls).filter((v) => typeof v === 'number') : [];
  return numbers.length >= data.walls.length && numbers.every(full);
}

/** @param {DefenseRules} data @param {Record<string, any>} r */
function readWalls(data, r) {
  const done = wallsDoneAlias(data, r);
  /** @type {Record<string, number>} */
  const walls = {};
  for (const wall of data.walls) {
    const v = isObject(r.walls) ? r.walls[wall.id] : undefined;
    walls[wall.id] = done ? wall.total : typeof v === 'number' && Number.isFinite(v) ? Math.max(wall.start, Math.min(wall.total, Math.floor(v))) : wall.start;
  }
  return walls;
}

/**
 * 正規化入口：存檔裡的 ext.defend（可能缺、可能壞、可能是舊欄位）→ 防守進度。壞掉的欄位用預設值，不丟掉整份。
 * 防守房間、成就、神域與收集頁都從這裡讀。
 * @param {DefenseRules | null | undefined} data content.defense；沒有防守房間時一律是空的進度
 * @param {unknown} raw ext.defend
 * @returns {DefenseProgress}
 */
export function readDefense(data, raw) {
  if (!data) return { built: [], tried: [], walls: {}, achievement: false };
  const r = isObject(raw) ? raw : {};
  return { built: readBuilt(data, r), tried: readTried(data, r), walls: readWalls(data, r), achievement: r.achievement === true };
}

/**
 * 要寫回 ext.defend 的物件：四個正式欄位換成 next，其他欄位照原樣保留（舊欄位、看不懂的欄位，以及 walls 裡不是牆 id 的鍵）。
 * 例外：walls 是舊式的陣列（[200, 200, 200, …]）時，第一次寫回就整欄換成正式的牆 id 物件，
 * 陣列裡的元素（包括看不懂的）不保留——陣列沒有可以穩定放回原值的位置。讀到的進度（readWalls）照樣算進新的物件。
 * 合併後可能超過 save.js 的 EXT_MAX_CHARS：寫之前用 fitsExt 檢查（defense.js 的 save）。
 * @param {unknown} raw 原本的 ext.defend @param {DefenseProgress} next
 */
export function writeDefense(raw, next) {
  const r = isObject(raw) ? raw : {};
  const walls = isObject(r.walls) ? { ...r.walls, ...next.walls } : { ...next.walls };
  return { ...r, built: [...next.built], tried: [...next.tried], walls, achievement: next.achievement };
}

/** 玩家最後蓋好的完整一組（神域的反思、柱子上的「你蓋了」），沒蓋滿就是 null。 @param {DefenseRules | null | undefined} data @param {unknown} raw */
export function lastBuilt(data, raw) {
  const { built } = readDefense(data, raw);
  return data && built.length === data.limit ? built : null;
}

/** 三道沒蓋完的牆都蓋完了沒。 @param {DefenseRules | null | undefined} data @param {unknown} raw */
export function wallsDone(data, raw) {
  if (!data?.walls.length) return false;
  return wallsFull(data, readDefense(data, raw).walls);
}

/** @param {DefenseRules} data @param {Record<string, number>} walls readDefense 讀出來的 */
function wallsFull(data, walls) {
  return data.walls.length > 0 && data.walls.every((w) => walls[w.id] >= w.total);
}

/**
 * 看防守進度就知道該解開的成就。
 * @param {DefenseRules | null | undefined} data @param {unknown} raw @param {number} combos 「全部組合」要試幾種（content.plaza.combos，預設 20）
 * @returns {string[]}
 */
export function defenseUnlocks(data, raw, combos) {
  /** @type {string[]} */
  const ids = [];
  if (!data) return ids;
  const progress = readDefense(data, raw); // 讀一次，兩個成就都看它
  if (progress.tried.length >= combos) ids.push('all-combos');
  if (wallsFull(data, progress.walls)) ids.push('walls');
  return ids;
}
