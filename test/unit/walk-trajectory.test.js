// @ts-check
// 走路碰撞的回歸記錄：world.js 的熱路徑（segmentClear、stepWithCollision、canStand、moveToward）改寫前先把結果記下來，
// 改完之後要逐位元相同。每個真的場景、用它自己的擋路範圍，記下：
// - 點地面走路時每一幀的位置、arrived、stuck（不同的 dt，含 0 與奇怪的值；點的目標含走不到的、物件腳下的、家具後面的），
// - 每次點下去時 planRoute 選的路，
// - 隨機兩點之間 segmentClear 的結果、隨機位置與方向的 stepWithCollision、格子點上的 canStand／inWalk／clampToWalk，
// - 走到一半擋路範圍換掉（新的陣列）或原地改掉再 clearPathCache 的情況。
// 數字用 Float64Array 的位元算 SHA-256（-0 與 0 也分得出來），每個場景一個雜湊。
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  approachPoint, blockers, canStand, clampToWalk, clearPathCache, floorTarget, inWalk, isInteractable, moveToward, planRoute,
  segmentClear, spawnPoint, stepWithCollision, walkRects,
} from '../../public/js/engine/world.js';
import { advancePlayer } from '../../public/js/game/movement.js';
import { seededRng } from '../../public/js/engine/geom.js';
import { content } from '../helpers/content.js';

const SPEED = content.world.speed;
const STAND_OFF = content.world.standOff;
/** 每幀秒數：一般 60 Hz、0、奇怪的值、144 Hz、掉幀。 */
const DTS = [1 / 60, 0, 0.0173, 1 / 144, 0.05, 0.1234567];
const MAX_FRAMES = 2000;
/** 覆蓋情況（WALK_PRINT=1 時印出來）：走到、走不到、超過幀數上限、有轉折的路、總幀數。 */
const STATS = { reached: 0, unreached: 0, cap: 0, bends: 0, frames: 0 };

/** 把數字照位元收集起來，最後算雜湊。 */
class Recorder {
  constructor() {
    /** @type {number[]} */ this.nums = [];
  }

  /** @param {...number} xs */
  n(...xs) {
    for (const x of xs) this.nums.push(x);
  }

  /** @param {boolean} b */
  b(b) {
    this.nums.push(b ? 1 : 0);
  }

  /** @param {number[]} p */
  p(p) {
    this.nums.push(p.length, ...p);
  }

  /** @param {number} tag 段落分隔（負的整數，不會跟座標混在一起） */
  tag(tag) {
    this.nums.push(-1e9 - tag);
  }

  hash() {
    const bytes = new Float64Array(this.nums);
    return `${this.nums.length}:${createHash('sha256').update(new Uint8Array(bytes.buffer)).digest('hex').slice(0, 24)}`;
  }
}

/** 可走範圍的外框（往外多 margin）。 @param {any} scene @param {number} margin */
function bbox(scene, margin) {
  const rects = walkRects(scene);
  const left = Math.min(...rects.map((r) => r[0])) - margin;
  const top = Math.min(...rects.map((r) => r[1])) - margin;
  const right = Math.max(...rects.map((r) => r[0] + r[2])) + margin;
  const bottom = Math.max(...rects.map((r) => r[1] + r[3])) + margin;
  return { left, top, right, bottom };
}

/** @param {() => number} rng @param {{ left: number, top: number, right: number, bottom: number }} box @returns {[number, number]} */
function randomPoint(rng, box) {
  return [box.left + rng() * (box.right - box.left), box.top + rng() * (box.bottom - box.top)];
}

/** 物件腳下的中心（站不住的點）。 @param {any} obj @returns {[number, number] | null} */
function footCenter(obj) {
  const rect = blockers({ objects: [obj] })[0];
  if (!rect) return null;
  return [rect[0] + rect[2] / 2, rect[1] + rect[3] / 2];
}

/**
 * 點擊目標：夾回可走範圍的地板點、範圍外的原始點、物件前的站點（從出發點算）、物件腳下。
 * @param {any} scene @param {() => number} rng @param {[number, number]} from
 */
function clickTargets(scene, rng, from) {
  const box = bbox(scene, 40);
  const objs = scene.objects.filter(isInteractable);
  const solid = scene.objects.filter((/** @type {any} */ o) => blockers({ objects: [o] }).length);
  /** @type {[number, number][]} */
  const out = [];
  for (let i = 0; i < 4; i++) out.push(floorTarget(randomPoint(rng, box), scene));
  out.push(randomPoint(rng, box)); // 多半在範圍外：走不到
  for (let i = 0; i < Math.min(3, objs.length); i++) {
    const obj = objs[Math.floor(rng() * objs.length)];
    out.push(approachPoint(from, obj, STAND_OFF, scene));
  }
  for (let i = 0; i < Math.min(2, solid.length); i++) {
    const c = footCenter(solid[Math.floor(rng() * solid.length)]);
    if (c) out.push(c);
  }
  return out;
}

/**
 * 走路：從 start 依序點每個目標，每幀 moveToward，記位置與 arrived／stuck。
 * @param {Recorder} rec @param {any} scene @param {ReturnType<typeof blockers>} blocks
 * @param {[number, number]} start @param {[number, number][]} targets @param {number} step
 */
function recordWalk(rec, scene, blocks, start, targets, step) {
  let pos = /** @type {[number, number]} */ ([start[0], start[1]]);
  for (const target of targets) {
    rec.tag(10);
    rec.p(target);
    const route = planRoute(pos, target, scene, blocks);
    rec.b(route.reached);
    rec.n(route.points.length);
    for (const pt of route.points) rec.p(pt);
    let frames = 0;
    for (; frames < MAX_FRAMES; frames++) {
      const r = moveToward(pos, target, step, scene, blocks);
      rec.p(r.pos);
      rec.b(r.arrived);
      rec.b(r.stuck);
      pos = r.pos;
      if (r.arrived || r.stuck) break;
    }
    rec.n(frames);
    STATS[frames === MAX_FRAMES ? 'cap' : route.reached ? 'reached' : 'unreached'] += 1;
    if (route.points.length > 1) STATS.bends += 1;
    STATS.frames += frames;
  }
  return pos;
}

/** 一個場景的記錄狀態：場景、擋路範圍、記錄器、亂數、外框、物件腳下的中心。 @typedef {ReturnType<typeof sceneCtx>} Ctx */

/** @param {string} id */
function sceneCtx(id) {
  const scene = content.scenes[id];
  const blocks = blockers(scene);
  return {
    scene,
    blocks,
    rec: new Recorder(),
    rng: seededRng(0x5eed ^ id.length * 7919 ^ id.charCodeAt(0)),
    box: bbox(scene, 24),
    starts: blocks.map((r) => /** @type {[number, number]} */ ([r[0] + r[2] / 2, r[1] + r[3] / 2])),
  };
}

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [0.3, -0.7]];

/** 格子點：canStand、inWalk、clampToWalk（帶小數，貼邊也會碰到）；擋路範圍的邊與角（剛好在邊上、差一點點）。 @param {Ctx} c */
function recordStand({ scene, blocks, rec, box }) {
  rec.tag(1);
  for (let y = box.top; y <= box.bottom; y += 2.75) {
    for (let x = box.left; x <= box.right; x += 2.75) {
      rec.b(canStand([x, y], scene, blocks));
      rec.b(inWalk([x, y], scene));
      rec.p(clampToWalk([x, y], scene));
    }
  }
  rec.tag(2);
  for (const [l, t, w, h] of blocks) {
    for (const x of [l - 1e-9, l, l + w - 1e-9, l + w, l + w / 2]) {
      for (const y of [t - 1e-9, t, t + h - 1e-9, t + h, t + h / 2]) rec.b(canStand([x, y], scene, blocks));
    }
  }
}

/** 直線剛好停在擋路範圍的邊上、角上，或貼著邊擦過（長度不是整數，取樣點落在奇怪的小數上）。 @param {Ctx} c */
function recordEdgeSegments({ scene, blocks, rec }) {
  rec.tag(11);
  for (const [l, t, w, h] of blocks) {
    const mid = t + h / 2;
    const ends = [[l, mid], [l + w, mid], [l + w / 2, t], [l + w / 2, t + h], [l, t], [l + w, t + h], [l - 1e-9, mid], [l + w / 2, t + h - 1e-9]];
    for (const [ex, ey] of ends) {
      for (const [ox, oy] of [[-7.3, 0], [13.1, 0], [0, -5.7], [0, 9.9], [-6.1, -6.1], [11.3, 4.7], [-0.4, 0.3]]) {
        rec.b(segmentClear([ex + ox, ey + oy], [ex, ey], scene, blocks));
        rec.b(segmentClear([ex, ey], [ex + ox, ey + oy], scene, blocks));
      }
    }
    // 貼著上邊、下邊、左邊、右邊擦過
    for (const y of [t, t - 1e-9, t + h, t + h - 1e-9]) rec.b(segmentClear([l - 9.7, y], [l + w + 8.3, y], scene, blocks));
    for (const x of [l, l - 1e-9, l + w, l + w - 1e-9]) rec.b(segmentClear([x, t - 7.9], [x, t + h + 6.7], scene, blocks));
  }
}

/** 隨機兩點的直線檢查（起點可能在物件腳下）；鍵盤式的直接走：隨機位置、各個方向、幾種步長。 @param {Ctx} c */
function recordRandomChecks({ scene, blocks, rec, rng, box, starts }) {
  rec.tag(3);
  for (let i = 0; i < 300; i++) {
    const a = i % 10 === 0 && starts.length ? starts[i % starts.length] : randomPoint(rng, box);
    const b = randomPoint(rng, box);
    rec.b(segmentClear(a, b, scene, blocks));
    rec.b(segmentClear(a, a, scene, blocks));
  }
  rec.tag(4);
  for (let i = 0; i < 120; i++) {
    const pos = i % 8 === 0 && starts.length ? starts[i % starts.length] : randomPoint(rng, box);
    for (const [dx, dy] of DIRS) {
      for (const s of [0, 1.8666666666666667, 2.5, 7.3]) rec.p(stepWithCollision(pos, dx * s, dy * s, scene, blocks));
    }
  }
}

/** @param {any} scene */
function newPlayer(scene) {
  return { pos: spawnPoint(scene), heading: spawnPoint(scene), moving: false, target: null, targetObj: null, marker: null, actObj: null };
}

/** 鍵盤連續走：用 advancePlayer，記每一幀（撞牆滑行）。 @param {Ctx} c */
function recordKeyboardWalk({ scene, blocks, rec }) {
  rec.tag(5);
  const p = newPlayer(scene);
  for (let i = 0; i < 600; i++) {
    const dir = DIRS[Math.floor(i / 40) % DIRS.length];
    const r = advancePlayer(/** @type {any} */ (p), { dir: /** @type {any} */ (dir), analog: i % 80 >= 40, step: SPEED * DTS[i % DTS.length], scene, blocks });
    rec.p(p.pos);
    rec.b(p.moving);
    rec.n(r.distance);
  }
}

/** 點地面走路：每種 dt 一輪，從中央出發，依序點一串目標；再從物件腳下出發（舊存檔卡在物件裡）。 @param {Ctx} c */
function recordClickWalks({ scene, blocks, rec, rng, box, starts }) {
  for (const dt of DTS) {
    rec.tag(6);
    rec.n(dt);
    clearPathCache();
    const start = spawnPoint(scene);
    const targets = clickTargets(scene, rng, start);
    recordWalk(rec, scene, blocks, start, targets, SPEED * dt);
  }
  rec.tag(7);
  clearPathCache();
  for (const s of starts.slice(0, 4)) recordWalk(rec, scene, blocks, s, [floorTarget(randomPoint(rng, box), scene)], SPEED / 60);
}

/** 用 advancePlayer 點地面走（正式主迴圈的路），記 moving、distance、reached。 @param {Ctx} c */
function recordPlayerWalk({ scene, blocks, rec, rng }) {
  rec.tag(8);
  clearPathCache();
  const p = newPlayer(scene);
  for (const target of clickTargets(scene, rng, p.pos)) {
    p.target = /** @type {any} */ (target);
    p.targetObj = /** @type {any} */ ({ id: 'x' });
    for (let i = 0; i < MAX_FRAMES && p.target; i++) {
      const r = advancePlayer(/** @type {any} */ (p), { dir: [0, 0], analog: false, step: SPEED * 0.0173, scene, blocks });
      rec.p(p.pos);
      rec.b(p.moving);
      rec.n(r.distance);
      rec.b(r.reached !== null);
    }
  }
}

/**
 * 第 i 幀要用的擋路範圍：第 7 幀換成少一個物件的（新陣列），第 15 幀多一個擋在路上的物件，第 25 幀原地改掉並 clearPathCache。
 * @param {Ctx} c @param {number} i @param {any[]} current @param {any[]} fewer @param {number[]} pos @param {number[]} target
 */
function blocksAt({ scene }, i, current, fewer, pos, target) {
  if (i === 7) return fewer;
  if (i === 15) {
    return blockers({ objects: [...scene.objects, { id: 'new', sprite: 'w', x: (pos[0] + target[0]) / 2, y: (pos[1] + target[1]) / 2 + 6, foot: [14, 12] }] });
  }
  if (i === 25) {
    current[0] = [current[0][0] + 3, current[0][1], current[0][2], current[0][3]];
    clearPathCache();
  }
  return current;
}

/** 走到一半擋路範圍換了。 @param {Ctx} c */
function recordChangingBlocks(c) {
  const { scene, blocks, rec, rng } = c;
  rec.tag(9);
  clearPathCache();
  if (!scene.objects.length) return;
  let pos = spawnPoint(scene);
  const targets = clickTargets(scene, rng, pos);
  const fewer = blockers({ objects: scene.objects.slice(1) });
  let current = blocks;
  for (const target of targets) {
    for (let i = 0; i < MAX_FRAMES; i++) {
      current = blocksAt(c, i, current, fewer, pos, target);
      const r = moveToward(pos, target, SPEED / 60, scene, current);
      rec.p(r.pos);
      rec.b(r.arrived);
      rec.b(r.stuck);
      pos = r.pos;
      if (r.arrived || r.stuck) break;
    }
    current = blocks.slice();
  }
}

/** @param {string} id */
function recordScene(id) {
  const c = sceneCtx(id);
  recordStand(c);
  recordEdgeSegments(c);
  recordRandomChecks(c);
  recordKeyboardWalk(c);
  recordClickWalks(c);
  recordPlayerWalk(c);
  recordChangingBlocks(c);
  return c.rec.hash();
}

/** 改寫 world.js 之前記下的雜湊（commit 6ded616）。 */
/** @type {Record<string, string>} */
const EXPECTED = {
  lobby: '126570:92dfef72fae7e8c16f694fe6',
  services: '128775:4b549915cf1d8f6c9bd33c8e',
  cache: '150273:23cd74ed97938813f687a481',
  mgmt: '139384:dc7ca28122817f04dd4c42ac',
  cluster: '152682:6a85c4e9a549bbcb721c4324',
  proddb: '84595:397f0f79020f8fb12d082a6b',
  interlude: '150982:cfbe3deca9f30609a9107544',
  octgate: '120129:4d85d13457f874ed905f70ba',
  octcluster: '132517:45cf62633ca7fb5a7a639556',
  platformdb: '103984:31779725c457e2754813bded',
  causes: '134217:da75bfdcca67ab4e0200b4fb',
  defend: '161582:63db1850b3bd030c78f96b4b',
  plaza: '181546:34760c8e912d23383d3b91f9',
  sanctum: '115317:881c91a0677fd54e9887462a',
  devroom: '170086:3f0070349cdc1a91d5a51a3e',
};

describe('走路的結果跟改寫前逐位元相同', () => {
  for (const id of Object.keys(content.scenes)) {
    it(id, () => {
      const hash = recordScene(id);
      if (process.env.WALK_PRINT) console.log(`  ${id}: '${hash}',`, JSON.stringify(STATS));
      expect(hash).toBe(EXPECTED[id]);
    }, 60000);
  }
});
