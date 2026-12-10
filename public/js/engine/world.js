// @ts-check
// 單人版的場景規則：可走範圍、物件的碰撞、移動、點選物件、門。都是純函式，測試直接呼叫。
/** @import { Scene, SceneObject } from '../../../types/ctx' */
import { clampToRect, dist, inRect, inRectInclusive } from './geom.js';
import { buildGrid, findPath, smoothPath } from './pathfind.js';

/** @typedef {import('./geom.js').Vec} Vec */
/** @typedef {import('./geom.js').Rect} Rect */

/** 物件腳下預設擋住的範圍（世界像素）：寬 20、高 8，貼在物件的底部中心。 */
export const DEFAULT_FOOT = /** @type {const} */ ([20, 8]);

/**
 * 場景的可走範圍。`walk` 可以是一個長方形，也可以是好幾個長方形（合起來算）。
 * @param {{ walk: Rect | Rect[] }} scene
 * @returns {Rect[]}
 */
export function walkRects(scene) {
  const walk = scene?.walk;
  if (!Array.isArray(walk) || walk.length === 0) return [];
  return Array.isArray(walk[0]) ? /** @type {Rect[]} */ (walk) : [/** @type {Rect} */ (walk)];
}

/** @param {Vec} pt @param {{ walk: Rect | Rect[] }} scene */
export function inWalk(pt, scene) {
  return walkRects(scene).some((rect) => inRectInclusive(pt, rect));
}

/**
 * 把點夾回可走範圍：已經在裡面就不動，否則取最近的那個長方形上的點。
 * @param {Vec} pt
 * @param {{ walk: Rect | Rect[] }} scene
 * @returns {Vec}
 */
export function clampToWalk(pt, scene) {
  const rects = walkRects(scene);
  if (rects.length === 0) return [pt[0], pt[1]];
  if (inWalk(pt, scene)) return [pt[0], pt[1]];
  let best = clampToRect(pt, rects[0]);
  for (const rect of rects.slice(1)) {
    const candidate = clampToRect(pt, rect);
    if (dist(pt, candidate) < dist(pt, best)) best = candidate;
  }
  return best;
}

/**
 * 會擋路的物件：有圖的物件預設擋住腳下 20×8；`sprite: "none"`（背景裡的門）與 `solid: false` 不擋。
 * 物件可以用 `foot: [寬, 高]` 自訂範圍。
 * @param {SceneObject} obj
 * @returns {Rect | null}
 */
export function footprint(obj) {
  if (obj.solid === false || (obj.solid !== true && (obj.sprite === 'none' || !obj.sprite))) return null;
  const [w, h] = Array.isArray(obj.foot) ? obj.foot : DEFAULT_FOOT;
  return [obj.x - w / 2, obj.y - h, w, h];
}

/** @param {{ objects?: any[] }} scene @returns {Rect[]} */
export function blockers(scene) {
  return (scene.objects ?? []).map(footprint).filter((rect) => rect !== null);
}

/**
 * 角色能不能站在這一點：在可走範圍內，而且不在任何物件腳下。
 * @param {Vec} pt
 * @param {Scene} scene
 * @param {Rect[]} [blocks]
 */
export function canStand(pt, scene, blocks = blockers(scene)) {
  return inWalk(pt, scene) && !blocks.some((rect) => inRect(pt, rect));
}

/**
 * 從 pos 往 (dx, dy) 走一步。整步走不過去就試著只走橫的或只走直的（貼著牆滑），都不行就停在原地。
 * @param {Vec} pos
 * @param {number} dx
 * @param {number} dy
 * @param {Scene} scene
 * @param {Rect[]} [blocks]
 * @returns {Vec}
 */
export function stepWithCollision(pos, dx, dy, scene, blocks = blockers(scene)) {
  const [x, y] = pos;
  // 已經卡在某個物件腳下（例如舊存檔）時，那個物件不擋，讓角色走得出來。
  blocks = blocks.filter((rect) => !inRect(pos, rect));
  /** @type {Vec[]} */
  const tries = [[x + dx, y + dy], [x + dx, y], [x, y + dy]];
  for (const candidate of tries) {
    if ((candidate[0] !== x || candidate[1] !== y) && canStand(candidate, scene, blocks)) return candidate;
  }
  return [x, y];
}

/**
 * 往目標點走 maxStep 那麼遠（不會超過目標）。回傳新的位置與是否已經到了。
 * 直線走得過去就走直線；中間被物件或牆擋住時，沿著格子尋路找到的路走（pathfind.js），
 * 到不了的目標就走到離它最近、走得到的地方，再也走不動時回報 stuck。
 * @param {Vec} pos
 * @param {Vec} target
 * @param {number} maxStep
 * @param {Scene} scene
 * @param {Rect[]} [blocks]
 * @returns {{ pos: Vec, arrived: boolean, stuck: boolean }}
 */
export function moveToward(pos, target, maxStep, scene, blocks = blockers(scene)) {
  const remaining = dist(pos, target);
  if (remaining <= 0.01) return { pos: [pos[0], pos[1]], arrived: true, stuck: false };
  const aim = segmentClear(pos, target, scene, blocks) ? target : routeAim(pos, target, scene, blocks);
  let next = stepTo(pos, aim, maxStep, scene, blocks);
  if (next[0] === pos[0] && next[1] === pos[1] && aim !== target) {
    // 沿路走不動（物件剛好變了）：丟掉這條路，直接往目標試一次
    route = null;
    next = stepTo(pos, target, maxStep, scene, blocks);
  }
  const stuck = next[0] === pos[0] && next[1] === pos[1];
  return { pos: next, arrived: dist(next, target) <= 0.01, stuck };
}

/** 往 aim 直走一步（最多 maxStep，不超過 aim）。 @param {Vec} pos @param {Vec} aim @param {number} maxStep @param {Scene} scene @param {Rect[]} blocks @returns {Vec} */
function stepTo(pos, aim, maxStep, scene, blocks) {
  const d = dist(pos, aim);
  if (d <= 0.01) return [pos[0], pos[1]];
  const stepLen = Math.min(maxStep, d);
  return stepWithCollision(pos, (aim[0] - pos[0]) / d * stepLen, (aim[1] - pos[1]) / d * stepLen, scene, blocks);
}

// ── 尋路（點擊移動用；鍵盤、搖桿直接走不經過這裡） ──

/** 直線檢查的取樣間距（世界像素）。 */
const SEGMENT_STEP = 1;

/**
 * 兩點之間能不能直線走過去：沿線每 1px 取樣都要站得住。起點已經在某個物件腳下時，那個物件不算（跟 stepWithCollision 一致）。
 * @param {Vec} a @param {Vec} b @param {Scene} scene @param {Rect[]} [blocks]
 */
export function segmentClear(a, b, scene, blocks = blockers(scene)) {
  const own = blocks.filter((rect) => !inRect(a, rect));
  const d = dist(a, b);
  const n = Math.ceil(d / SEGMENT_STEP);
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    if (!canStand([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], scene, own)) return false;
  }
  return true;
}

/** 格子圖的快取：擋路清單（陣列本身）→ 場景 → 格子。game.js 物件一變就重算 blocks（新陣列），快取自然換掉。 */
let gridCache = new WeakMap();

/**
 * 這個場景、這組擋路範圍的格子圖（算一次就快取）。
 * @param {Scene} scene @param {Rect[]} blocks
 * @returns {import('./pathfind.js').Grid}
 */
export function pathGrid(scene, blocks) {
  let byScene = gridCache.get(blocks);
  if (!byScene) {
    byScene = new WeakMap();
    gridCache.set(blocks, byScene);
  }
  let grid = byScene.get(scene);
  if (!grid) {
    grid = buildGrid(walkRects(scene), blocks);
    byScene.set(scene, grid);
  }
  return grid;
}

/** 物件在原地被改掉（沒有換新的 blocks 陣列）時呼叫，讓格子圖與正在走的路重算。 */
export function clearPathCache() {
  gridCache = new WeakMap();
  route = null;
}

/**
 * 從 from 走到 target 要經過的轉折點（不含 from）。走得到就以 target 結尾；
 * 走不到就停在離 target 最近、走得到的地方（已經是最近的就回傳空陣列）。
 * @param {Vec} from @param {Vec} target @param {Scene} scene @param {Rect[]} [blocks]
 * @returns {{ points: Vec[], reached: boolean }}
 */
export function planRoute(from, target, scene, blocks = blockers(scene)) {
  const grid = pathGrid(scene, blocks);
  const { cells, reached: cellReached } = findPath(grid, from, target);
  const reached = cellReached && canStand(target, scene, blocks);
  if (!cells.length) return { points: [], reached: false };
  if (!reached && dist(/** @type {Vec} */ (cells.at(-1)), target) >= dist(from, target) - 0.5) return { points: [], reached: false };
  const clear = (/** @type {Vec} */ a, /** @type {Vec} */ b) => segmentClear(a, b, scene, blocks);
  const points = smoothPath([[from[0], from[1]], ...cells, ...(reached ? [target] : [])], clear).slice(1);
  return { points, reached };
}

/** 目前在走的路（點一下算一次；目標、場景或擋路範圍變了就重算）。 */
let route = /** @type {{ scene: any, blocks: Rect[], tx: number, ty: number, points: Vec[], i: number } | null} */ (null);

/**
 * 這一幀要朝哪一點走：路上的下一個轉折點；路走完了（或沒有路）就是 target。
 * @param {Vec} pos @param {Vec} target @param {Scene} scene @param {Rect[]} blocks @returns {Vec}
 */
function routeAim(pos, target, scene, blocks) {
  if (!route || route.scene !== scene || route.blocks !== blocks || route.tx !== target[0] || route.ty !== target[1]) {
    route = { scene, blocks, tx: target[0], ty: target[1], points: planRoute(pos, target, scene, blocks).points, i: 0 };
  }
  const { points } = route;
  while (route.i < points.length && dist(pos, points[route.i]) <= 0.5) route.i += 1;
  while (route.i + 1 < points.length && segmentClear(pos, points[route.i + 1], scene, blocks)) route.i += 1;
  return points[route.i] ?? target;
}

/**
 * 點地板：目標夾回可走範圍。
 * @param {Vec} pt @param {Scene} scene @returns {Vec}
 */
export function floorTarget(pt, scene) {
  return clampToWalk(pt, scene);
}

/**
 * 走向物件時停下的點：沿著角色到物件的直線，離物件 standOff 的地方（已經夠近就原地不動），再夾回可走範圍。
 * @param {Vec} from
 * @param {{ x: number, y: number }} obj
 * @param {number} standOff
 * @param {Scene} scene
 * @returns {Vec}
 */
export function approachPoint(from, obj, standOff, scene) {
  const d = dist(from, [obj.x, obj.y]);
  if (d <= standOff || d === 0) return [from[0], from[1]];
  const ratio = standOff / d;
  return clampToWalk([obj.x + (from[0] - obj.x) * ratio, obj.y + (from[1] - obj.y) * ratio], scene);
}

/**
 * 點選：點到的位置離物件的視覺中心 (x, y − 圖高 / 2) 在 tapRadius 以內就算點到，取最近的。
 * `sprite: "none"` 的門，中心是 (x, y − 11)。物件有 `hitRect` 時，點在那個框裡也算點到。
 * @param {Vec} pt
 * @param {SceneObject[]} objects
 * @param {number} tapRadius
 * @param {(obj: any) => number} heightOf 物件的圖高（世界像素）
 */
export function pickObject(pt, objects, tapRadius, heightOf) {
  let best = null;
  let bestDist = Infinity;
  for (const obj of objects) {
    if (!isInteractable(obj)) continue;
    const h = heightOf(obj);
    // 選填的 hitRect [x, y, 寬, 高]：背景上畫好的東西（例如廣場的金魚盆），點在框裡就算點到（距離當 0，Task FX8）
    const d = Array.isArray(obj.hitRect) && inRectInclusive(pt, obj.hitRect) ? 0 : dist(pt, [obj.x, obj.y - h / 2]);
    if (d <= tapRadius && d < bestDist) {
      best = obj;
      bestDist = d;
    }
  }
  return best;
}

/**
 * 能調查的物件：有對話（lines）、是門，或是重播裡能打、能試、能翻的東西（act）。
 * @param {SceneObject | null | undefined} obj @returns {boolean}
 */
export function isInteractable(obj) {
  return Boolean(obj && (obj.act || obj.door || (Array.isArray(obj.lines) && obj.lines.length > 0)));
}

/**
 * 離角色最近、在 reach 以內、可以調查的物件（空白鍵、Enter、調查按鈕用）。
 * @param {Vec} pos
 * @param {SceneObject[]} objects
 * @param {number} reach
 */
export function nearestInteractable(pos, objects, reach) {
  let best = null;
  let bestDist = Infinity;
  for (const obj of objects) {
    if (!isInteractable(obj)) continue;
    const d = dist(pos, [obj.x, obj.y]);
    if (d <= reach && d < bestDist) {
      best = obj;
      bestDist = d;
    }
  }
  return best;
}

/** @param {Vec} pos @param {{ x: number, y: number }} obj @param {number} reach */
export function withinReach(pos, obj, reach) {
  return dist(pos, [obj.x, obj.y]) <= reach;
}

/**
 * 走進門：回傳新的場景與位置；門的目標場景不存在時回傳 null（停在原地，不壞掉）。
 * 抵達點夾回新場景的可走範圍。
 * @param {SceneObject} obj 門（有 door: { to, at }）
 * @param {{ scenes: Record<string, any> }} content
 * @returns {{ scene: string, pos: Vec } | null}
 */
export function enterDoor(obj, content) {
  const door = obj?.door;
  if (!door || typeof door.to !== 'string') return null;
  const target = content.scenes?.[door.to];
  if (!target) return null;
  const at = Array.isArray(door.at) && door.at.length === 2 && door.at.every(Number.isFinite)
    ? /** @type {Vec} */ (door.at)
    : spawnPoint(target);
  return { scene: door.to, pos: clampToWalk(at, target) };
}

/** 場景沒有指定抵達點時，站在可走範圍的正中央。 @param {Scene} scene @returns {Vec} */
export function spawnPoint(scene) {
  const [left, top, width, height] = walkRects(scene)[0] ?? [0, 0, 0, 0];
  return [left + width / 2, top + height / 2];
}
