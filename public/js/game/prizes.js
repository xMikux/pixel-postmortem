// @ts-check
// 祭典攤位的獎品（Task FX12）：撈金魚撈到的東西、射擊攤打到的獎品。純函式，亂數從外面傳進來。
// 內容在 content/shared/data/prizes.json 的 prizes.<獎池>：
//   { "items": [ { "id", "sprite", "weight", "quip"?, "jackpot"? } … ] }
//   weight 是抽中的權重；quip: true 表示拿到時多說一句（i18n 的 prizes.<獎池>.<id>.quip）；
//   jackpot: true 的只在大獎那幾句（場景物件的 toy.jackpot）出現，大獎那幾句也只抽 jackpot 的。
// 場景物件用 toy.prize 指到獎池，toy.win 列出哪幾句才算拿到（features/stalls.js 接線）。
// 拿過的記在存檔 ext.stalls.prizes.<獎池>（id 的陣列）。收集區塊（features/collection.js）從 prizePools 算每一類。
// Task FX15（扭蛋、抽籤）多三件事：
//   - sprite 可以不寫：拿到時不飛到頭上，只出提示（抽籤）。
//   - 舊存檔：扭蛋、抽籤以前用 toy.collect 記「抽到第幾句」（ext.stalls.collected.<名稱>）。獎池寫 "legacy": "<collect 名稱>"、
//     品項寫 "legacy": <舊的第幾句>，讀檔時 save.js 的轉換步驟（v1 → v2，Task RF12）照這兩個欄位換成 ext.stalls.prizes。
//   - prizes.<獎池>.got 裡有 {quip} 的，那句話直接放進 got（抽籤：「大吉：……（1 / 10）」），不再另外接在後面。

/** @import { Content, Translate } from '../../../types/ctx' */
/** @typedef {{ id: string, sprite?: string, weight: number, quip?: boolean, jackpot?: boolean, legacy?: number }} Prize */
/** @typedef {{ key: string, scene: string, items: Prize[] }} PrizePool */

/** @param {any} v */
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** 整理一個獎池的品項：id 是字串、sprite 不寫或是字串，weight 是非負數（壞的丟掉、重複的 id 只留第一個）。 @param {any} def @returns {Prize[]} */
export function poolItems(def) {
  /** @type {Prize[]} */
  const out = [];
  for (const it of Array.isArray(def?.items) ? def.items : []) {
    if (!isObject(it) || typeof it.id !== 'string' || (it.sprite !== undefined && typeof it.sprite !== 'string')) continue;
    if (out.some((p) => p.id === it.id)) continue;
    const weight = Number.isFinite(it.weight) && it.weight >= 0 ? it.weight : 0;
    out.push({
      id: it.id, ...(typeof it.sprite === 'string' ? { sprite: it.sprite } : {}), weight,
      ...(it.quip ? { quip: true } : {}), ...(it.jackpot ? { jackpot: true } : {}),
      ...(Number.isInteger(it.legacy) && it.legacy >= 0 ? { legacy: it.legacy } : {}),
    });
  }
  return out;
}

/**
 * 場景裡用到的獎池（照場景順序；同一個獎池只列一次）：{ key, scene, items }。
 * @param {Content} content
 * @returns {PrizePool[]}
 */
export function prizePools(content) {
  /** @type {PrizePool[]} */
  const out = [];
  for (const [scene, def] of Object.entries(content?.scenes ?? {})) {
    for (const obj of /** @type {any} */ (def)?.objects ?? []) {
      const key = obj?.toy?.prize;
      if (typeof key !== 'string' || out.some((p) => p.key === key)) continue;
      const items = poolItems(content?.prizes?.[key]);
      if (items.length) out.push({ key, scene, items });
    }
  }
  return out;
}

/**
 * 照權重抽一個。全部權重是 0 就平均抽。
 * @template {{ weight: number }} T
 * @param {T[]} items @param {() => number} random 0 ≤ r < 1
 * @returns {T | null}
 */
export function pickWeighted(items, random = Math.random) {
  if (!items.length) return null;
  const total = items.reduce((s, it) => s + Math.max(0, it.weight), 0);
  const r = Math.min(Math.max(random(), 0), 0.999999999);
  if (total <= 0) return items[Math.floor(r * items.length)];
  let at = r * total;
  for (const it of items) {
    at -= Math.max(0, it.weight);
    if (at < 0) return it;
  }
  return items[items.length - 1];
}

/**
 * 這一次拿到什麼：大獎那幾句（toy.jackpot 有這一句）只抽 jackpot 的，其他句只抽不是 jackpot 的。
 * 大獎句沒有 jackpot 品項時照一般抽。
 * @param {Prize[]} items @param {number} index 這次說的是第幾句 @param {any} toy @param {() => number} [random]
 * @returns {Prize | null}
 */
export function drawPrize(items, index, toy, random = Math.random) {
  const big = Array.isArray(toy?.jackpot) && toy.jackpot.includes(index);
  const jackpots = items.filter((it) => it.jackpot);
  const pool = big && jackpots.length ? jackpots : items.filter((it) => !it.jackpot);
  return pickWeighted(pool.length ? pool : items, random);
}

/**
 * 把拿到的記進清單（照獎池的順序排、只留獎池裡有的）。
 * @param {string[] | undefined} list 已經拿過的 id @param {string} id 這次的 @param {Prize[]} items
 * @returns {{ list: string[], fresh: boolean, n: number, total: number, complete: boolean }} complete＝這一次剛好收齊
 */
export function recordPrize(list, id, items) {
  const known = items.map((it) => it.id);
  const have = new Set((Array.isArray(list) ? list : []).filter((x) => known.includes(x)));
  const fresh = known.includes(id) && !have.has(id);
  if (fresh) have.add(id);
  const next = known.filter((x) => have.has(x));
  return { list: next, fresh, n: next.length, total: known.length, complete: fresh && next.length === known.length };
}

/** 存檔裡的 ext.stalls.prizes：{ 獎池: id[] }，壞掉的欄位丟掉。 @param {any} raw @returns {Record<string, string[]>} */
export function cleanPrizes(raw) {
  /** @type {Record<string, string[]>} */
  const out = {};
  if (!isObject(raw)) return out;
  for (const [key, list] of Object.entries(raw)) {
    if (!Array.isArray(list)) continue;
    const ids = [...new Set(list.filter((x) => typeof x === 'string' && x.length > 0 && x.length < 40))];
    if (ids.length) out[key] = ids.slice(0, 50);
  }
  return out;
}

/**
 * 存檔裡拿過的獎品：{ 獎池: id[] }。舊存檔用 toy.collect 記的（Task FX15）讀檔時已經由 save.js 的轉換步驟（v1 → v2）換好了。
 * @param {any} _content 沒用到（留著讓呼叫的地方不用改） @param {any} raw 存檔的 ext.stalls（{ collected, prizes }）
 * @returns {Record<string, string[]>}
 */
export function savedPrizes(_content, raw) {
  return cleanPrizes(raw?.prizes);
}

/**
 * 拿到時的提示：「撈到了黑出目金！（2 / 9）」，怪東西再接一句。
 * got 裡有 {quip} 的獎池（抽籤）把那句話放進 got 裡。
 * @param {Translate} t @param {string} pool @param {Prize} item @param {{ n: number, total: number }} count
 */
export function prizeToast(t, pool, item, count) {
  const name = t(`prizes.${pool}.${item.id}.name`);
  const quip = item.quip ? t(`prizes.${pool}.${item.id}.quip`) : '';
  const vars = { name, n: count.n, total: count.total, quip };
  const got = t(`prizes.${pool}.got`, vars);
  if (!item.quip || t(`prizes.${pool}.got`).includes('{quip}')) return got;
  return t('prizes.withQuip', { got, quip });
}
