// @ts-check
// 點擊移動用的簡單尋路：把可走範圍切成小格子，物件腳下碰到的格子不能走，跑 A*（八個方向、不切角）。
// 都是純函式，不碰畫面；world.js 的 moveToward 用它繞過擋路的物件。測試在 test/pathfind.test.js。
import { inRectInclusive } from './geom.js';

/** @typedef {import('./geom.js').Vec} Vec */
/** @typedef {import('./geom.js').Rect} Rect */

/** 格子邊長（世界像素）。4px：兩個物件中間留 8px 以上的縫就一定找得到路。 */
export const CELL = 4;

/**
 * @typedef {object} Grid
 * @property {number} cell 格子邊長
 * @property {number} ox 左上角 x
 * @property {number} oy 左上角 y
 * @property {number} cols
 * @property {number} rows
 * @property {Uint8Array} open 1＝能走（索引 r * cols + c）
 */

/**
 * 建格子：格子中心在可走範圍裡、而且沒有任何擋路的長方形跟這一格重疊，才算能走。
 * （擋路的用「重疊」判斷、比角色實際的碰撞保守，所以相鄰兩格的中心連線一定走得過去。）
 * @param {Rect[]} walk 可走範圍（一個或多個長方形）
 * @param {Rect[]} blocks 擋路的長方形
 * @param {number} [cell]
 * @returns {Grid}
 */
export function buildGrid(walk, blocks, cell = CELL) {
  if (!walk.length) return { cell, ox: 0, oy: 0, cols: 0, rows: 0, open: new Uint8Array(0) };
  const ox = Math.min(...walk.map((r) => r[0]));
  const oy = Math.min(...walk.map((r) => r[1]));
  const right = Math.max(...walk.map((r) => r[0] + r[2]));
  const bottom = Math.max(...walk.map((r) => r[1] + r[3]));
  const cols = Math.max(1, Math.ceil((right - ox) / cell) + 1);
  const rows = Math.max(1, Math.ceil((bottom - oy) / cell) + 1);
  const open = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    const cy = oy + (r + 0.5) * cell;
    for (let c = 0; c < cols; c++) {
      const cx = ox + (c + 0.5) * cell;
      if (walk.some((rect) => inRectInclusive([cx, cy], rect))) open[r * cols + c] = 1;
    }
  }
  for (const [bx, by, bw, bh] of blocks) {
    if (!(bw > 0 && bh > 0)) continue;
    const c0 = Math.max(0, Math.floor((bx - ox) / cell));
    const c1 = Math.min(cols - 1, Math.ceil((bx + bw - ox) / cell) - 1);
    const r0 = Math.max(0, Math.floor((by - oy) / cell));
    const r1 = Math.min(rows - 1, Math.ceil((by + bh - oy) / cell) - 1);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) open[r * cols + c] = 0;
    }
  }
  return { cell, ox, oy, cols, rows, open };
}

/** 點落在哪一格（夾在格子範圍內）。 @param {Grid} grid @param {Vec} pt @returns {[number, number]} [c, r] */
export function cellOf(grid, [x, y]) {
  const c = Math.min(grid.cols - 1, Math.max(0, Math.floor((x - grid.ox) / grid.cell)));
  const r = Math.min(grid.rows - 1, Math.max(0, Math.floor((y - grid.oy) / grid.cell)));
  return [c, r];
}

/** 格子中心。 @param {Grid} grid @param {number} c @param {number} r @returns {Vec} */
export function cellCenter(grid, c, r) {
  return [grid.ox + (c + 0.5) * grid.cell, grid.oy + (r + 0.5) * grid.cell];
}

/** @param {Grid} grid @param {number} c @param {number} r */
export function isOpen(grid, c, r) {
  return c >= 0 && r >= 0 && c < grid.cols && r < grid.rows && grid.open[r * grid.cols + c] === 1;
}

/** 離某一點最近的能走的格子（沒有就 null）。 @param {Grid} grid @param {Vec} pt @returns {number | null} 格子索引 */
export function nearestOpen(grid, pt) {
  let best = null;
  let bestD = Infinity;
  for (let i = 0; i < grid.open.length; i++) {
    if (!grid.open[i]) continue;
    const [x, y] = cellCenter(grid, i % grid.cols, Math.floor(i / grid.cols));
    const d = (x - pt[0]) ** 2 + (y - pt[1]) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

const SQRT2 = Math.SQRT2;
const DIRS = /** @type {const} */ ([[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, SQRT2], [1, -1, SQRT2], [-1, 1, SQRT2], [-1, -1, SQRT2]]);

/** 小小的二元堆積（f 值最小的先出來）。 */
class Heap {
  constructor() {
    /** @type {number[]} */ this.ids = [];
    /** @type {number[]} */ this.keys = [];
  }

  get size() { return this.ids.length; }

  /** @param {number} id @param {number} key */
  push(id, key) {
    const { ids, keys } = this;
    let i = ids.length;
    ids.push(id);
    keys.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      ids[i] = ids[p];
      keys[i] = keys[p];
      i = p;
    }
    ids[i] = id;
    keys[i] = key;
  }

  pop() {
    const { ids, keys } = this;
    const top = ids[0];
    const lastId = /** @type {number} */ (ids.pop());
    const lastKey = /** @type {number} */ (keys.pop());
    if (ids.length) {
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        if (l >= ids.length) break;
        const m = l + 1 < ids.length && keys[l + 1] < keys[l] ? l + 1 : l;
        if (keys[m] >= lastKey) break;
        ids[i] = ids[m];
        keys[i] = keys[m];
        i = m;
      }
      ids[i] = lastId;
      keys[i] = lastKey;
    }
    return top;
  }
}

/** 斜走前確認兩側相鄰的格子都可走。 @param {Grid} grid @param {number} c @param {number} r @param {number} dx @param {number} dy */
function diagonalIsClear(grid, c, r, dx, dy) {
  return isOpen(grid, c + dx, r) && isOpen(grid, c, r + dy);
}

/** 能不能從 (c, r) 走到相鄰的 (c + dx, r + dy)：那一格要能走，斜走時兩側也要能走。 @param {Grid} grid @param {number} c @param {number} r @param {number} dx @param {number} dy @param {boolean} diagonal */
function canStep(grid, c, r, dx, dy, diagonal) {
  return isOpen(grid, c + dx, r + dy) && (!diagonal || diagonalIsClear(grid, c, r, dx, dy));
}

/**
 * 在格子上找路（A*，八個方向，斜走時兩邊都要能走才行，不切角）。
 * 起點那一格不能走（例如站在物件邊上）時從最近能走的格子出發。
 * 終點到不了時，走到「到得了的格子裡離終點最近」的那一格。
 * @param {Grid} grid
 * @param {Vec} from
 * @param {Vec} to
 * @returns {{ cells: Vec[], reached: boolean }} cells：沿路的格子中心（從起點那格到終點那格）；reached：到得了終點那一格
 */
export function findPath(grid, from, to) {
  const { cols, rows } = grid;
  if (!cols || !rows) return { cells: [], reached: false };
  const start = startCell(grid, from);
  if (start === null) return { cells: [], reached: false };
  const [gc, gr] = cellOf(grid, to);
  const goal = gr * cols + gc;
  const goalOpen = grid.open[goal] === 1;
  const h = (/** @type {number} */ i) => {
    const dx = Math.abs((i % cols) - gc);
    const dy = Math.abs(Math.floor(i / cols) - gr);
    return Math.max(dx, dy) + (SQRT2 - 1) * Math.min(dx, dy);
  };
  const g = new Float64Array(cols * rows).fill(Infinity);
  const came = new Int32Array(cols * rows).fill(-1);
  const closed = new Uint8Array(cols * rows);
  const heap = new Heap();
  g[start] = 0;
  heap.push(start, h(start));
  // 到不了終點時用：離終點最近（同樣近就走比較少的）的格子
  let best = start;
  let bestD = Infinity;
  let bestG = 0;
  while (heap.size) {
    const cur = heap.pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (cur === goal) {
      best = cur;
      break;
    }
    const cc = cur % cols;
    const cr = Math.floor(cur / cols);
    const [x, y] = cellCenter(grid, cc, cr);
    const d = (x - to[0]) ** 2 + (y - to[1]) ** 2;
    if (closerThanBest(d, g[cur], bestD, bestG)) {
      best = cur;
      bestD = d;
      bestG = g[cur];
    }
    for (const [dx, dy, cost] of DIRS) {
      const nc = cc + dx;
      const nr = cr + dy;
      if (!canStep(grid, cc, cr, dx, dy, cost === SQRT2)) continue;
      const n = nr * cols + nc;
      if (closed[n]) continue;
      const ng = g[cur] + cost;
      if (ng < g[n]) {
        g[n] = ng;
        came[n] = cur;
        heap.push(n, ng + h(n));
      }
    }
  }
  return { cells: tracePath(grid, came, best), reached: goalOpen && best === goal };
}

/** 這一格比目前最好的更接近終點嗎：距離平方 d 比較小，或一樣近（差在 1e-9 內）但走的 cost 比較少。 @param {number} d @param {number} cost @param {number} bestD @param {number} bestCost */
function closerThanBest(d, cost, bestD, bestCost) {
  return d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && cost < bestCost);
}

/** 出發的格子：from 那一格能走就用它，不能走（例如站在物件邊上）就用最近能走的格子；都沒有就 null。 @param {Grid} grid @param {Vec} from @returns {number | null} */
function startCell(grid, from) {
  const [sc, sr] = cellOf(grid, from);
  const start = sr * grid.cols + sc;
  return grid.open[start] ? start : nearestOpen(grid, from);
}

/** 從 end 沿著 came 往回走到起點，回傳從起點到 end 的格子中心。 @param {Grid} grid @param {Int32Array} came @param {number} end @returns {Vec[]} */
function tracePath(grid, came, end) {
  const { cols } = grid;
  /** @type {Vec[]} */
  const cells = [];
  for (let i = end; i !== -1; i = came[i]) cells.push(cellCenter(grid, i % cols, Math.floor(i / cols)));
  return cells.reverse();
}

/**
 * 拉直路徑：從目前這一點往前一格一格看，直線還走得到就跳過中間的轉折（貪心，呼叫 clear 的次數跟點數同級）。
 * @param {Vec[]} points 起點在最前面
 * @param {(a: Vec, b: Vec) => boolean} clear 兩點之間直線走得過去嗎
 * @returns {Vec[]} 拉直後的點（含起點與終點）
 */
export function smoothPath(points, clear) {
  if (points.length <= 2) return points.map((p) => [p[0], p[1]]);
  /** @type {Vec[]} */
  const out = [[points[0][0], points[0][1]]];
  let i = 0;
  while (i < points.length - 1) {
    let j = i + 1;
    while (j + 1 < points.length && clear(points[i], points[j + 1])) j++;
    out.push([points[j][0], points[j][1]]);
    i = j;
  }
  return out;
}
