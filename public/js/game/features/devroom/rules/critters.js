// @ts-check
// 開發者小房間的房內規則：謊言小生物（純函式，時間與亂數從外面傳進來，不碰 DOM、不讀時鐘）。
/** @import { Content } from '../../../../../../types/ctx' */
import { inRectInclusive } from '../../../../engine/geom.js';
import { clampToWalk } from '../../../../engine/world.js';

/** @typedef {[number, number]} Vec */
/** @typedef {[number, number, number, number]} Rect */
/** 走到謊言多近，小龍才說明（世界像素）。 */
export const LIES_HINT_RADIUS = 64;

/**
 * 照路徑讀值：路徑是鍵的陣列（["making", "counts", "workers"]），陣列的 length 也讀得到。讀不到回傳 undefined。
 * @param {any} root @param {string[]} path
 */
export function readPath(root, path) {
  let node = root;
  for (const key of path) {
    if (node === null || node === undefined) return undefined;
    node = node[key];
  }
  return node;
}

/** 數字照語言加千分位；小數最多一位，整數不帶 .0。 @param {unknown} value */
export function formatNumber(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '?';
  const rounded = Math.round(value * 10) / 10;
  const [int, frac] = String(Math.abs(rounded)).split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${rounded < 0 ? '-' : ''}${grouped}${frac ? `.${frac}` : ''}`;
}

/**
 * 一隻謊言的「真相」要填的數字：照 vars 從 content 讀（making.json、devroom.json），不寫死。
 * vars 的值是路徑陣列，或 { path, add }（讀到的數字再加 add，例如其他 AI 的數量 + Claude）。
 * @param {{ vars?: Record<string, string[] | { path: string[], add?: number }> }} lie @param {Content} content
 * @returns {Record<string, string>}
 */
export function lieVars(lie, content) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const [name, spec] of Object.entries(lie.vars ?? {})) {
    const path = Array.isArray(spec) ? spec : spec.path;
    const add = Array.isArray(spec) ? 0 : spec.add ?? 0;
    const value = readPath(content, path);
    out[name] = formatNumber(typeof value === 'number' ? value + add : value);
  }
  return out;
}


/** 吃掉一隻：回傳新的清單（不重複、只收認得的）。 @param {string[]} eaten @param {string} id @param {{ id: string }[]} items */
export function eatLie(eaten, id, items) {
  if (eaten.includes(id) || !items.some((item) => item.id === id)) return eaten;
  return [...eaten, id];
}


/**
 * 點一隻謊言會發生什麼：小龍吃掉；一般玩家第一次看到謊話、牠嚇一跳跑開；第二次以後（牠跑累了）謊話下面多一行真相、不跑。
 * @param {{ dragon: boolean, taps: number }} who taps 是這次之前點過幾次
 * @returns {{ action: 'eat' | 'flee' | 'truth', showTruth: boolean, flee: boolean }}
 */
export function lieReaction({ dragon, taps }) {
  if (dragon) return { action: 'eat', showTruth: true, flee: false };
  if (taps <= 0) return { action: 'flee', showTruth: false, flee: true };
  return { action: 'truth', showTruth: true, flee: false };
}

/** 隨機一個在某個長方形裡的點（長方形依面積挑）。 @param {Rect[]} rects @param {() => number} rng @returns {Vec} */
export function randomPoint(rects, rng) {
  const total = rects.reduce((sum, r) => sum + r[2] * r[3], 0);
  let pick = rng() * total;
  for (const [x, y, w, h] of rects) {
    const area = w * h;
    if (pick <= area) return [x + rng() * w, y + rng() * h];
    pick -= area;
  }
  const [x, y, w, h] = rects[rects.length - 1];
  return [x + w / 2, y + h / 2];
}

/** 點在不在任何一個長方形裡（含邊）。 @param {Vec} pt @param {Rect[]} rects */
export function inAny(pt, rects) {
  return rects.some((r) => inRectInclusive(pt, r));
}

/**
 * 朝目標走一步（不超過 maxStep）。
 * @param {Vec} pos @param {Vec} target @param {number} maxStep @returns {{ pos: Vec, arrived: boolean }}
 */
export function stepTo(pos, target, maxStep) {
  const dx = target[0] - pos[0];
  const dy = target[1] - pos[1];
  const d = Math.hypot(dx, dy);
  if (d <= maxStep || d === 0) return { pos: [target[0], target[1]], arrived: true };
  return { pos: [pos[0] + (dx / d) * maxStep, pos[1] + (dy / d) * maxStep], arrived: false };
}

/**
 * 嚇一跳要跑去哪：離玩家的反方向 dist 遠，夾回能晃的範圍。玩家剛好疊在牠身上就往右跑。
 * @param {Vec} pos @param {Vec} from 玩家 @param {number} dist @param {Rect[]} rects @returns {Vec}
 */
export function fleeTarget(pos, from, dist, rects) {
  let dx = pos[0] - from[0];
  let dy = pos[1] - from[1];
  const d = Math.hypot(dx, dy);
  if (d < 0.5) { dx = 1; dy = 0; } else { dx /= d; dy /= d; }
  return clampToWalk([pos[0] + dx * dist, pos[1] + dy * dist], { walk: rects });
}

/**
 * 謊言彼此要隔多遠（腳底的距離，px）。四張圖都是 32×32，點選中心的距離一樣；
 * 規則是點選中心 ≥ 52（2 × tapRadius 26），多留 4 px。
 */
export const LIE_GAP = 56;

/** 點到一堆點的最近距離。 @param {Vec} p @param {Vec[]} pts */
function nearest(p, pts) {
  let best = Infinity;
  for (const q of pts) best = Math.min(best, Math.hypot(p[0] - q[0], p[1] - q[1]));
  return best;
}

/**
 * 在能晃的範圍裡挑一個離 others 都至少 gap 遠的點；試 tries 次都不夠遠就挑最遠的那個。
 * @param {Rect[]} rects @param {() => number} rng @param {Vec[]} others @param {number} [gap] @param {number} [tries]
 * @returns {Vec}
 */
export function apartPoint(rects, rng, others, gap = LIE_GAP, tries = 24) {
  let best = randomPoint(rects, rng);
  let bestD = nearest(best, others);
  for (let i = 1; i < tries && bestD < gap; i++) {
    const p = randomPoint(rects, rng);
    const d = nearest(p, others);
    if (d > bestD) {
      best = p;
      bestD = d;
    }
  }
  return best;
}

/** 別的謊言現在的位置與要去的點（挑新目標時都要避開）。 @param {{ x: number, y: number, tx?: number, ty?: number }[]} others */
function spotsOf(others) {
  /** @type {Vec[]} */
  const out = [];
  for (const o of others) {
    out.push([o.x, o.y]);
    if (Number.isFinite(o.tx) && Number.isFinite(o.ty)) out.push([/** @type {number} */ (o.tx), /** @type {number} */ (o.ty)]);
  }
  return out;
}

/**
 * 一隻謊言這一幀怎麼動：嚇到就快跑到 flee 點；不然慢慢晃到目標，到了停一下再挑下一個。
 * reduced（減少動態效果）時不動。state 會被改掉並回傳。
 * others（別的謊言）：新目標離牠們現在的位置與目標都 ≥ gap；這一步會讓兩隻靠到 gap 以內就不走、改挑一個目標，
 * 所以只要一開始隔得夠遠，之後就一直隔得夠遠。
 * @param {{ x: number, y: number, tx: number, ty: number, wait: number, fleeing: boolean }} s
 * @param {{ dt: number, rng: () => number, rects: Rect[], reduced: boolean, speed?: number, fleeSpeed?: number,
 *   others?: { x: number, y: number, tx?: number, ty?: number }[], gap?: number }} opts
 */
export function wanderStep(s, { dt, rng, rects, reduced, speed = 14, fleeSpeed = 90, others = [], gap = LIE_GAP }) {
  if (reduced) {
    s.fleeing = false;
    return s;
  }
  const pick = () => (others.length ? apartPoint(rects, rng, spotsOf(others), gap) : randomPoint(rects, rng));
  const crowded = others.length > 0 && nearest([s.x, s.y], others.map((o) => /** @type {Vec} */ ([o.x, o.y]))) < gap;
  if (!s.fleeing && s.wait > 0) {
    if (!crowded) {
      s.wait = Math.max(0, s.wait - dt);
      return s;
    }
    s.wait = 0; // 跟別隻靠太近（例如剛被嚇跑過來）：不等了，馬上走開
    [s.tx, s.ty] = pick();
  }
  const step = stepTo([s.x, s.y], [s.tx, s.ty], (s.fleeing ? fleeSpeed : speed) * dt);
  if (others.length) {
    const closer = others.some((o) => {
      const now = Math.hypot(s.x - o.x, s.y - o.y);
      const next = Math.hypot(step.pos[0] - o.x, step.pos[1] - o.y);
      return next < gap && next < now;
    });
    if (closer) {
      s.fleeing = false;
      s.wait = 0.2 + rng() * 0.6;
      [s.tx, s.ty] = pick();
      return s;
    }
  }
  [s.x, s.y] = step.pos;
  if (step.arrived) {
    s.fleeing = false;
    s.wait = 1 + rng() * 2.5;
    [s.tx, s.ty] = pick();
  }
  return s;
}
