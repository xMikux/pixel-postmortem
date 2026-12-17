// @ts-check
// 彩蛋的規則（純函式，不碰畫面）：資料在 content/shared/data/eggs.json（content.eggs），存檔在 ext.eggs。
// - 場景要放哪些彩蛋物件（sceneEggObjects）；看不見的彩蛋在動作列只寫「好像有什麼」（HIDDEN_LABEL）。
// - 找到了哪些（foundIds）：自己記的＋調查過的 ref 物件＋旗標。
// - 數量（eggCounts）解鎖可以舉在頭上的道具（unlockedItems、newlyUnlocked、wornItem、toggleHat）；titleAt 種給稱號，找齊給成就。
// - 圖鑑的數字與分組（bookCount、bookGroups）：一般玩家不算只有小龍拿得到的那一格。
// 發現流程在 features/eggs.js，圖鑑的畫面在 features/egg-book.js；別的功能要讀彩蛋統計直接 import 這裡。
/** @import { Content } from '../../../types/ctx' */
import { isObject } from '../engine/util.js';
import { inspectKey } from './save.js';

/** 存檔 ext 裡的欄位名稱，也是功能模組的 id。 */
export const DATA_ID = 'eggs';
/** 自己放進場景的彩蛋物件 id 前綴。 */
export const OBJ_PREFIX = 'egg-';
/** 看不見的彩蛋在下方動作列的名字（不爆雷）。 */
export const HIDDEN_LABEL = 'eggs.spot.label';

/** eggs.json 的內容。呼叫端要確定已經載入（彩蛋的功能模組只在有 eggs.json 時才有事做）。 @param {Content} content */
export const eggsOf = (content) => /** @type {NonNullable<Content['eggs']>} */ (content.eggs);

/** @param {Content} content @returns {any[]} */
export function eggList(content) {
  return content.eggs?.list ?? [];
}

/** 彩蛋卡的標題與內文鍵。 @param {any} egg */
export function eggText(egg) {
  return { title: egg.title ?? `eggs.list.${egg.id}.title`, body: egg.body ?? `eggs.list.${egg.id}.body` };
}

/**
 * 某個場景要放進去的彩蛋物件（ref 與 runner 不用放：ref 是場景裡本來就有的物件）。
 * 沒有 sprite 的是看不見的點（透明的 egg-spot），不擋路、沒有標籤。
 * @param {Content} content @param {string} sceneId
 */
export function sceneEggObjects(content, sceneId) {
  if (!content.scenes?.[sceneId]) return [];
  const spot = content.eggs?.spot ?? 'egg-spot';
  return eggList(content)
    .filter((egg) => egg.scene === sceneId && !egg.ref && !egg.runner && !egg.flag)
    .map((egg) => ({
      id: `${OBJ_PREFIX}${egg.id}`,
      eggId: egg.id,
      sprite: egg.sprite ?? spot,
      x: egg.x,
      y: egg.y,
      label: egg.sprite ? (egg.label ?? '') : '',
      // 畫面上不畫標籤（會洩漏位置），下方動作列用這個名字
      focusLabel: egg.sprite ? (egg.label ?? HIDDEN_LABEL) : HIDDEN_LABEL,
      lines: [eggText(egg).body],
      hidden: !egg.sprite,
      hint: egg.hint ?? 'twinkle',
      solid: Boolean(egg.sprite),
      ...(egg.foot ? { foot: egg.foot } : {}),
    }));
}

/**
 * 存檔裡 ext.eggs 的資料：自己放的彩蛋找到了哪些（found）、舉著哪樣道具（hat）、拿過稱號沒（title）。
 * 型別不對的欄位用預設值，不丟掉整份。
 * @param {unknown} raw
 * @returns {{ found: string[], hat: string | null, title: boolean }}
 */
export function loadState(raw) {
  const data = isObject(raw) ? raw : {};
  return {
    found: Array.isArray(data.found) ? [...new Set(data.found.filter((/** @type {unknown} */ id) => typeof id === 'string'))] : [],
    hat: typeof data.hat === 'string' ? data.hat : null,
    title: data.title === true,
  };
}

/**
 * 找到的彩蛋 id：自己記的（found）＋調查過的 ref 物件＋旗標（例如小龍第一次來的 dragon/arrived）。
 * @param {Content} content @param {{ found: string[] }} state @param {Set<string>} inspected
 * @returns {Set<string>}
 */
export function foundIds(content, state, inspected) {
  const own = new Set(state.found);
  const found = new Set();
  for (const egg of eggList(content)) {
    if (egg.ref ? inspected.has(inspectKey(egg.scene, egg.ref)) : egg.flag ? inspected.has(egg.flag) : own.has(egg.id)) {
      found.add(egg.id);
    }
  }
  return found;
}

/**
 * 找到幾個彩蛋。
 * @param {Content} content @param {unknown} raw ext.eggs @param {Set<string>} inspected
 */
export function foundCount(content, raw, inspected) {
  return foundIds(content, loadState(raw), inspected).size;
}

/**
 * 數量：全部幾種（n），以及每個場景幾種（scenes，道具的「場景限定」用）。
 * @param {Content} content @param {Set<string>} found
 * @returns {{ n: number, scenes: Record<string, number> }}
 */
export function eggCounts(content, found) {
  const counts = { n: 0, scenes: /** @type {Record<string, number>} */ ({}) };
  for (const egg of eggList(content)) {
    if (!found.has(egg.id)) continue;
    counts.n += 1;
    if (egg.scene) counts.scenes[egg.scene] = (counts.scenes[egg.scene] ?? 0) + 1;
  }
  return counts;
}

/** 這樣道具還差幾個（0＝解鎖了）。 @param {{ at: number, scene?: string }} item @param {{ n: number, scenes: Record<string, number> }} counts */
export function itemMissing(item, counts) {
  const have = item.scene === undefined ? counts.n : counts.scenes[item.scene] ?? 0;
  return Math.max(0, item.at - have);
}

/** @param {Content} content @param {{ n: number, scenes: Record<string, number> }} counts */
export function unlockedItems(content, counts) {
  return (content.eggs?.items ?? []).filter((item) => itemMissing(item, counts) === 0);
}

/**
 * 從 before 變成 after 新解鎖的道具（內容順序）。
 * @param {Content} content @param {{ n: number, scenes: Record<string, number> }} before @param {{ n: number, scenes: Record<string, number> }} after
 */
export function newlyUnlocked(content, before, after) {
  const had = new Set(unlockedItems(content, before).map((item) => item.id));
  return unlockedItems(content, after).filter((item) => !had.has(item.id));
}

/** 新解鎖的道具裡要自動舉起來的那一樣：場景限定的優先，同類取最後一個。 @param {any[]} fresh */
export function pickNewHat(fresh) {
  const scene = fresh.filter((item) => item.scene !== undefined);
  return (scene.length ? scene : fresh).at(-1) ?? null;
}

/** 只有小龍拿得到的格子（第一次以小龍身分進來的 `dragon/arrived`）。成就 eggs-all 不算它們。 @param {Content} content */
export function dragonOnlyIds(content) {
  return new Set(eggList(content).filter((/** @type {any} */ egg) => egg.flag === 'dragon/arrived').map((/** @type {any} */ egg) => egg.id));
}

/**
 * 全部找到了沒（成就 eggs-all）。傳找到的 id（Set／陣列）：小龍專屬的格子不算，一般玩家找齊其他格就算。
 * 傳數字是舊的算法：圖鑑 total 格都有。
 * @param {Content} content @param {Iterable<string> | number} found
 */
export function foundAll(content, found) {
  const total = content.eggs?.total;
  if (typeof total !== 'number' || !Number.isFinite(total) || total <= 0) return false;
  if (typeof found === 'number') return found >= total;
  const only = dragonOnlyIds(content);
  let n = 0;
  for (const id of found) if (!only.has(id)) n += 1;
  return n >= total - only.size;
}

/**
 * 圖鑑上的數字：一般玩家不算只有小龍拿得到的格子（分母 58），小龍玩家全部都算（59）。
 * 分母從資料算（eggs.list 的格數），不看寫死的 eggs.total。
 * @param {Content} content @param {Iterable<string>} found @param {boolean} dragon
 * @returns {{ n: number, total: number }}
 */
export function bookCount(content, found, dragon) {
  const only = dragon ? new Set() : dragonOnlyIds(content);
  const ids = new Set(eggList(content).map((/** @type {any} */ egg) => egg.id));
  let n = 0;
  for (const id of new Set(found)) if (ids.has(id) && !only.has(id)) n += 1;
  return { n, total: ids.size - only.size };
}

/** 數量到了 titleAt（37）就有稱號。 @param {Content} content @param {number} n */
export function earnsTitle(content, n) {
  const at = content.eggs?.titleAt;
  return typeof at === 'number' && Number.isFinite(at) && n >= at;
}

/**
 * 舉在頭上的道具能不能舉：要是內容裡有、而且解鎖了的。不能就回傳 null。
 * @param {Content} content @param {string | null} hat @param {{ n: number, scenes: Record<string, number> }} counts
 */
export function wornItem(content, hat, counts) {
  if (!hat) return null;
  const item = (content.eggs?.items ?? []).find((it) => it.id === hat);
  return item && itemMissing(item, counts) === 0 ? item : null;
}

/**
 * 換道具：點已經舉著的＝收起來；點解鎖的＝舉起來；沒解鎖的不理。回傳新的 hat。
 * @param {Content} content @param {string | null} current @param {string} id @param {{ n: number, scenes: Record<string, number> }} counts
 */
export function toggleHat(content, current, id, counts) {
  if (current === id) return null;
  return wornItem(content, id, counts) ? id : current;
}

/**
 * 圖鑑的分組：照 eggs.scenes 的場景順序，再來是到處亂跑的、小龍的。每格有沒有找到、標題與內文鍵。
 * special：只有小龍拿得到的格子（一般玩家的圖鑑把它摺起來、不算進分母）。
 * @param {Content} content @param {Set<string>} found
 * @returns {{ id: string, scene: string | null, entries: { id: string, found: boolean, title: string, body: string, special: boolean }[] }[]}
 */
export function bookGroups(content, found) {
  const only = dragonOnlyIds(content);
  const order = [...(content.eggs?.scenes ?? [])];
  /** @type {Map<string, any[]>} */
  const groups = new Map();
  const groupOf = (/** @type {any} */ egg) => egg.group ?? egg.scene ?? 'other';
  for (const egg of eggList(content)) {
    const key = groupOf(egg);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)?.push(egg);
    if (!order.includes(key)) order.push(key);
  }
  return order.filter((key) => groups.has(key)).map((key) => ({
    id: key,
    scene: content.eggs?.scenes?.includes(key) ? key : null,
    entries: (groups.get(key) ?? []).map((egg) => ({ id: egg.id, found: found.has(egg.id), ...eggText(egg), special: only.has(egg.id) })),
  }));
}

/** 卡片標題去掉「彩蛋｜」這種前綴（小龍的卡有）。 @param {string} text */
export function bareTitle(text) {
  return text.replace(/^(彩蛋｜|Easter egg: )/, '');
}
