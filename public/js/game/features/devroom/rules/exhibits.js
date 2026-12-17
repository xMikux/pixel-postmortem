// @ts-check
// 開發者小房間的房內規則：紙簍、木箱探頭、畫架找不同（純函式，時間與亂數從外面傳進來，不碰 DOM、不讀時鐘）。
import { inRectInclusive } from '../../../../engine/geom.js';

/** @import { Rect, Vec } from './critters.js' */
// ── 紙簍：抽紙團 ──

/**
 * 從還沒抽過的紙團裡隨機抽一張；全部抽過回傳 null。
 * @param {{ id: string }[]} papers @param {Iterable<string>} drawn 抽過的 id @param {() => number} rng 0..1
 */
export function drawPaper(papers, drawn, rng) {
  const seen = new Set(drawn);
  const left = papers.filter((p) => !seen.has(p.id));
  if (!left.length) return null;
  return left[Math.min(left.length - 1, Math.floor(rng() * left.length))];
}

/** 紙簍空了沒。 @param {{ id: string }[]} papers @param {Iterable<string>} drawn */
export function basketEmpty(papers, drawn) {
  const seen = new Set(drawn);
  return papers.every((p) => seen.has(p.id));
}

// ── 木箱：探頭 ──

/** 隨機一隻會探頭的落選角色（peek: true 而且有走路圖）；沒有就 null。 @param {any[]} rejects @param {() => number} rng */
export function pickPeek(rejects, rng) {
  const list = rejects.filter((r) => r.peek && r.walk);
  if (!list.length) return null;
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))];
}

/**
 * 探頭的動畫：從箱口走出去 dist、停一下、走回來，總長 ms。回傳這一刻離箱口多遠（0..1）與要不要顯示。
 * @param {number} t 從開始算的毫秒 @param {number} [ms]
 */
export function peekOffset(t, ms = 1800) {
  if (t < 0 || t >= ms) return { show: false, out: 0 };
  const half = ms * 0.35;
  if (t < half) return { show: true, out: t / half };
  if (t < ms - half) return { show: true, out: 1 };
  return { show: true, out: (ms - t) / half };
}

// ── 畫架：找不同 ──

/**
 * 點在圖上的哪裡（圖的像素座標）：找到的熱點 id、中性的小差異（'neutral'），或什麼都沒有（null）。
 * @param {Vec} pt @param {{ spots: { id: string, rect: Rect }[], neutral?: Rect[] }} spot
 */
export function spotHit(pt, spot) {
  for (const s of spot.spots) if (inRectInclusive(pt, s.rect)) return s.id;
  for (const rect of spot.neutral ?? []) if (inRectInclusive(pt, rect)) return 'neutral';
  return null;
}

/**
 * 點一下之後的進度：找到新的就加進去，兩處都找到 done = true。點錯沒有懲罰。
 * @param {string[]} found @param {string | null} hit @param {{ spots: { id: string }[] }} spot
 */
export function spotProgress(found, hit, spot) {
  const ids = spot.spots.map((s) => s.id);
  const next = hit && ids.includes(hit) && !found.includes(hit) ? [...found, hit] : [...found];
  return { found: next, fresh: next.length > found.length, done: ids.every((id) => next.includes(id)) };
}

/**
 * 畫面上點的位置換成圖的像素座標（圖用 object-fit: contain 縮放）。
 * @param {number} cx @param {number} cy 相對於圖片元素左上角的 CSS px @param {number} boxW @param {number} boxH 元素大小 @param {[number, number]} size 圖的原尺寸
 */
export function toImagePoint(cx, cy, boxW, boxH, size) {
  const [w, h] = size;
  const scale = Math.min(boxW / w, boxH / h);
  const ox = (boxW - w * scale) / 2;
  const oy = (boxH - h * scale) / 2;
  return /** @type {Vec} */ ([(cx - ox) / scale, (cy - oy) / scale]);
}
