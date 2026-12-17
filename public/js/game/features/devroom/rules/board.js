// @ts-check
// 開發者小房間的房內規則：告示板的時間軸（純函式，時間與亂數從外面傳進來，不碰 DOM、不讀時鐘）。
import { clampIndex } from './pages.js';

/** @import { Vec } from './critters.js' */
/**
 * 時間軸的一段。id 是里程碑的 id；沒有對應里程碑的節點放在最後一段，那一段的 id 是 null。
 * @template N
 * @typedef {{ id: string | null, labelKey: string | null, start: string | null, end: string | null,
 *   phase: string | null, activeHours: number | null, nodes: N[] }} TimelineGroup
 */

/**
 * 時間軸節點依里程碑分組，照 making.json 的里程碑順序；沒有對應里程碑的節點放最後一組（id: null）。
 * @template {{ milestone: string }} N
 * @param {N[]} nodes
 * @param {{ id: string, labelKey?: string, start?: string, end?: string, phase?: string, activeHours?: unknown }[]} milestones
 * @returns {TimelineGroup<N>[]}
 */
export function timelineGroups(nodes, milestones) {
  const known = new Set(milestones.map((m) => m.id));
  /** @type {TimelineGroup<N>[]} */
  const groups = milestones
    .map((m) => ({
      id: m.id, labelKey: m.labelKey ?? null, start: m.start ?? null, end: m.end ?? null,
      phase: m.phase ?? null,
      activeHours: typeof m.activeHours === 'number' ? m.activeHours : null,
      nodes: nodes.filter((n) => n.milestone === m.id),
    }));
  const rest = nodes.filter((n) => !known.has(n.milestone));
  if (rest.length) groups.push({ id: null, labelKey: null, start: null, end: null, phase: null, activeHours: null, nodes: rest });
  return groups;
}

/**
 * 告示板的分段：making.json 的里程碑，後面接上 devroom.json 自己的段落（boardSegments，例如 12/9 試玩之後的改版）。
 * making.json 之後重跑產生器、自己就有同一個 id 的里程碑時，用 making.json 的，不重複。
 * @param {any[]} milestones @param {any[] | null | undefined} [extra]
 */
export function boardMilestones(milestones, extra) {
  const list = Array.isArray(milestones) ? milestones : [];
  const known = new Set(list.map((m) => m?.id));
  return [...list, ...(Array.isArray(extra) ? extra : []).filter((m) => m && typeof m.id === 'string' && !known.has(m.id))];
}

/**
 * 時間軸分兩面（上台版、公開版），一面放不下就不會擠在同一面牆。依 making.json 的 phases 順序；
 * 沒有 phase 的段落放第一面。回傳每一面的 id 與裡面的段落索引。
 * @param {{ phase?: string | null }[]} groups @param {{ id: string }[]} phases
 */
export function timelineFaces(groups, phases) {
  const ids = (Array.isArray(phases) ? phases : []).map((p) => p.id).filter(Boolean);
  if (!ids.length) return [{ id: null, groups: groups.map((_, i) => i) }];
  const faces = ids.map((id) => ({ id: /** @type {string | null} */ (id), groups: /** @type {number[]} */ ([]) }));
  groups.forEach((g, i) => {
    const at = ids.indexOf(String(g.phase));
    faces[at >= 0 ? at : 0].groups.push(i);
  });
  return faces.filter((f) => f.groups.length);
}

/**
 * 告示板上第 i 根圖釘的 x（板子左右兩端平分成 n 段，圖釘在每段中間）。
 * @param {number} i @param {number} n @param {[number, number]} span 板子的左右 x
 */
export function pinX(i, n, span) {
  const [left, right] = span;
  return left + ((right - left) / n) * (i + 0.5);
}

/**
 * 玩家站在告示板前的哪一段：x 在板子範圍內、y 不超過 near（貼著後牆）才算，否則 -1。
 * @param {Vec} pos @param {{ x: [number, number], near: number }} pins @param {number} n 段數
 */
export function boardSegment(pos, pins, n) {
  const [left, right] = pins.x;
  const [x, y] = pos;
  if (n <= 0 || y > pins.near || x < left || x > right) return -1;
  return clampIndex(Math.floor(((x - left) / (right - left)) * n), n);
}
