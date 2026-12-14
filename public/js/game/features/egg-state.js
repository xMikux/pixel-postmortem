// @ts-check
// 彩蛋這一局的執行狀態：存檔的 ext.eggs（找到的、舉著的道具、稱號）與發現流程的暫存（通知過哪些、販賣機的罐子、
// 等對話框關掉才開的面板、小蟲）。發現流程（eggs.js）與圖鑑（egg-book.js）都從這裡讀寫，每次進遊戲由 resetEggState 重設。
/** @import { Ctx } from '../../../../types/ctx' */
import { DRAGON_KIND, playerKind } from '../progress.js';
import { persistWithUnlocks } from './achievements.js';
import { bookCount, DATA_ID, eggCounts, foundIds, loadState, wornItem } from '../eggs.js';

/** 模組的執行狀態（每次進遊戲重設）。 */
export const st = {
  state: loadState(undefined),
  /** @type {Set<string>} 已經通知過的（找到的）彩蛋，用來發現新找到的 ref */
  known: new Set(),
  inspectedSize: -1,
  /** 販賣機掉出來的罐子，舉到這個時間 */
  toyUntil: 0,
  /** @type {string | null} */
  toy: null,
  /** @type {(() => void)[]} 等對話框關掉再打開的面板 */
  pending: [],
  /** @type {{ x: number, y: number, right: boolean, sprite?: string } | null} */
  runner: null,
  /** @type {number | null} 進這個場景後的第一幀（小蟲的保護時間從這裡算） */
  enteredAt: null,
  /** @type {[number, number] | null} 玩家進場景的位置 */
  spawn: null,
};

/** @param {Ctx} ctx */
function collect(ctx) {
  const { content, game: { inspected } } = ctx;
  const have = foundIds(content, st.state, inspected);
  return { content, inspected, size: inspected.size, own: st.state.found, have, counts: eggCounts(content, have) };
}

/** @type {ReturnType<typeof collect> | undefined} */
let collected;
/** @type {{ from: ReturnType<typeof collect>, id: string, item: ReturnType<typeof wornItem> } | undefined} */
let hatCache;
/** @type {{ from: ReturnType<typeof collect>, dragon: boolean, count: ReturnType<typeof bookCount> } | undefined} */
let bookCache;

/** 進遊戲：讀存檔的 ext.eggs，其他暫存清空。 @param {unknown} raw */
export function resetEggState(raw) {
  st.state = loadState(raw);
  collected = hatCache = bookCache = undefined;
  st.known = new Set();
  st.inspectedSize = -1;
  st.toy = null;
  st.toyUntil = 0;
  st.pending = [];
  st.runner = null;
  st.enteredAt = null;
  st.spawn = null;
}

/** @param {Ctx} ctx */
function collection(ctx) {
  const { inspected } = ctx.game;
  if (!collected || collected.content !== ctx.content || collected.inspected !== inspected
    || collected.size !== inspected.size || collected.own !== st.state.found) collected = collect(ctx);
  return collected;
}

/** 現在找到的彩蛋 id。 @param {Ctx} ctx */
export function found(ctx) {
  return collection(ctx).have;
}

/** @param {Ctx} ctx */
export function counts(ctx) {
  return collection(ctx).counts;
}

/** @param {Ctx} ctx */
export function worn(ctx) {
  const id = st.state.hat;
  if (!id) return null;
  const from = collection(ctx);
  if (hatCache?.from !== from || hatCache.id !== id) hatCache = { from, id, item: wornItem(ctx.content, id, from.counts) };
  return hatCache.item;
}

/** 要寫進 ext.eggs 的資料。 */
const stateData = () => ({ found: st.state.found, hat: st.state.hat, ...(st.state.title ? { title: true } : {}) });

/**
 * 存檔：ext.eggs 跟遊戲進度一起寫一次（ctx.persist 帶 ext；攤位、謊言也是這個寫法，不先 setFeatureData 再 persist 寫兩次）。
 * unlocks：同一次要解開的成就（稱號、全部找到），也併進同一筆主存檔，寫成功之後才跳提示。
 * @param {Ctx} ctx @param {(string | undefined)[]} [unlocks]
 */
export function saveState(ctx, unlocks = []) {
  persistWithUnlocks(ctx, { [DATA_ID]: stateData() }, unlocks);
}

/** 現在是不是小龍。 @param {Ctx} ctx */
export function dragonNow(ctx) {
  return playerKind(ctx.getSave?.() ?? {}) === DRAGON_KIND;
}

/** 圖鑑上的 n / total（一般玩家 58、小龍 59）。 @param {Ctx} ctx */
export function countOf(ctx) {
  const from = collection(ctx);
  const dragon = dragonNow(ctx);
  if (bookCache?.from !== from || bookCache.dragon !== dragon) bookCache = { from, dragon, count: bookCount(ctx.content, from.have, dragon) };
  return bookCache.count;
}
