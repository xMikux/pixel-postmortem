// 點擊移動的尋路：格子圖、A*、拉直、moveToward 繞路、快取。
import { describe, expect, it } from 'vitest';
import { buildGrid, cellOf, findPath, isOpen, smoothPath } from '../../public/js/engine/pathfind.js';
import {
  approachPoint, blockers, canStand, clearPathCache, isInteractable, moveToward, pathGrid, planRoute, segmentClear,
  spawnPoint, stepWithCollision, withinReach, clampToWalk,
} from '../../public/js/engine/world.js';
import { dist, inRect } from '../../public/js/engine/geom.js';
import { content } from '../helpers/content.js';

/** 一道牆擋在中間，上面留一個缺口：walk x 0..200, y 0..100；牆 x 96..104, y 20..100。 */
const wallScene = {
  walk: [0, 0, 200, 100],
  objects: [{ id: 'wall', sprite: 'w', x: 100, y: 100, foot: [8, 80] }],
};

/** 一直呼叫 moveToward 走到停下來；途中每一步都要站得住。 */
function walk(start, target, scene, blocks = blockers(scene), step = 1.9) {
  let pos = start;
  let result = { pos, arrived: false, stuck: false };
  for (let i = 0; i < 5000; i++) {
    result = moveToward(pos, target, step, scene, blocks);
    if (result.pos[0] !== pos[0] || result.pos[1] !== pos[1]) {
      expect(canStand(result.pos, scene, blocks.filter((r) => !inRect(pos, r)))).toBe(true);
    }
    pos = result.pos;
    if (result.arrived || result.stuck) break;
  }
  return result;
}

describe('格子圖', () => {
  it('可走範圍內、沒被物件腳下碰到的格子才能走', () => {
    const grid = buildGrid([[0, 0, 40, 20]], [[10, 0, 8, 8]], 4);
    expect(isOpen(grid, 0, 0)).toBe(true);
    expect(isOpen(grid, 2, 0)).toBe(false); // x 8..12 跟擋路的 10..18 重疊
    expect(isOpen(grid, 4, 1)).toBe(false);
    expect(isOpen(grid, 4, 2)).toBe(true); // y 8..12 不重疊（擋路的到 8 為止）
    expect(isOpen(grid, 99, 0)).toBe(false);
  });

  it('多個長方形的可走範圍：外面的格子不能走', () => {
    const grid = buildGrid([[0, 0, 20, 20], [40, 0, 20, 20]], [], 4);
    expect(isOpen(grid, ...cellOf(grid, [10, 10]))).toBe(true);
    expect(isOpen(grid, ...cellOf(grid, [30, 10]))).toBe(false);
    expect(isOpen(grid, ...cellOf(grid, [50, 10]))).toBe(true);
  });

  it('沒有可走範圍時是空的，找路回傳空路', () => {
    const grid = buildGrid([], []);
    expect(grid.cols).toBe(0);
    expect(findPath(grid, [0, 0], [10, 10])).toEqual({ cells: [], reached: false });
  });
});

describe('A*', () => {
  const grid = buildGrid([wallScene.walk], blockers(wallScene), 4);

  it('從缺口繞過牆，路上每一格都能走，斜走不切角', () => {
    const { cells, reached } = findPath(grid, [50, 80], [150, 80]);
    expect(reached).toBe(true);
    expect(cells.some(([, y]) => y < 20)).toBe(true);
    for (const c of cells) expect(isOpen(grid, ...cellOf(grid, c))).toBe(true);
    for (let i = 1; i < cells.length; i++) {
      const [ac, ar] = cellOf(grid, cells[i - 1]);
      const [bc, br] = cellOf(grid, cells[i]);
      expect(Math.max(Math.abs(ac - bc), Math.abs(ar - br))).toBe(1);
      if (ac !== bc && ar !== br) {
        expect(isOpen(grid, bc, ar)).toBe(true);
        expect(isOpen(grid, ac, br)).toBe(true);
      }
    }
  });

  it('終點被圍起來到不了時，走到離它最近、到得了的那一格', () => {
    const boxed = buildGrid([[0, 0, 100, 100]], [[40, 40, 20, 4], [40, 56, 20, 4], [40, 40, 4, 20], [56, 40, 4, 20]], 4);
    const { cells, reached } = findPath(boxed, [10, 10], [50, 50]);
    expect(reached).toBe(false);
    const end = cells.at(-1);
    expect(isOpen(boxed, ...cellOf(boxed, end))).toBe(true);
    expect(dist(end, [50, 50])).toBeLessThan(16);
  });

  it('起點那一格被擋住（站在物件邊上）時從最近能走的格子出發', () => {
    const { cells, reached } = findPath(grid, [98, 50], [20, 50]);
    expect(reached).toBe(true);
    expect(dist(cells[0], [98, 50])).toBeLessThan(8);
  });

  it('拉直：直線走得到的轉折都省掉', () => {
    const pts = [[0, 0], [1, 0], [2, 0], [3, 0], [3, 1], [3, 2]];
    expect(smoothPath(pts, () => true)).toEqual([[0, 0], [3, 2]]);
    const clear = (a, b) => a[0] === b[0] || a[1] === b[1];
    expect(smoothPath(pts, clear)).toEqual([[0, 0], [3, 0], [3, 2]]);
  });
});

describe('moveToward 繞路', () => {
  it('直線走得過去時照舊走直線（第一步就是直線方向）', () => {
    const r = moveToward([20, 50], [60, 50], 10, wallScene);
    expect(r.pos).toEqual([30, 50]);
  });

  it('牆擋在中間：繞過缺口走到目標', () => {
    expect(segmentClear([50, 80], [150, 80], wallScene)).toBe(false);
    const r = walk([50, 80], [150, 80], wallScene);
    expect(r.arrived).toBe(true);
    expect(r.pos).toEqual([150, 80]);
  });

  it('到不了的目標：走到最近的地方再回報 stuck，不會一直原地打轉', () => {
    const boxed = {
      walk: [0, 0, 100, 100],
      objects: [
        { id: 'n', sprite: 'w', x: 50, y: 44, foot: [24, 4] }, { id: 's', sprite: 'w', x: 50, y: 64, foot: [24, 4] },
        { id: 'w', sprite: 'w', x: 40, y: 64, foot: [4, 24] }, { id: 'e', sprite: 'w', x: 60, y: 64, foot: [4, 24] },
      ],
    };
    const r = walk([10, 10], [50, 52], boxed);
    expect(r.stuck).toBe(true);
    expect(dist(r.pos, [50, 52])).toBeLessThan(16);
  });

  it('已經是離目標最近的地方就不走（例如目標在可走範圍外）', () => {
    expect(planRoute([0, 50], [-40, 50], wallScene)).toEqual({ points: [], reached: false });
    expect(moveToward([0, 50], [-40, 50], 10, wallScene).stuck).toBe(true);
  });

  it('鍵盤直接走（stepWithCollision）不經過尋路，撞牆就貼著滑', () => {
    expect(stepWithCollision([90, 50], 10, 0, wallScene)).toEqual([90, 50]);
    expect(stepWithCollision([90, 50], 10, 5, wallScene)).toEqual([90, 55]);
  });
});

describe('格子圖的快取', () => {
  it('同一組擋路範圍與場景算一次；物件變了（新的 blocks 陣列）就重算；clearPathCache 全部清掉', () => {
    const blocks = blockers(wallScene);
    const a = pathGrid(wallScene, blocks);
    expect(pathGrid(wallScene, blocks)).toBe(a);
    const built = blockers({ objects: [...wallScene.objects, { id: 'gap', sprite: 'w', x: 100, y: 20, foot: [8, 20] }] });
    const b = pathGrid(wallScene, built);
    expect(b).not.toBe(a);
    // 缺口被堵起來之後走不過去
    expect(planRoute([50, 80], [150, 80], wallScene, built).reached).toBe(false);
    clearPathCache();
    expect(pathGrid(wallScene, blocks)).not.toBe(a);
  });

  it('走到一半物件變了：照新的擋路範圍重算', () => {
    clearPathCache();
    const open = blockers(wallScene);
    let pos = /** @type {[number, number]} */ ([50, 80]);
    for (let i = 0; i < 5; i++) pos = moveToward(pos, [150, 80], 1.9, wallScene, open).pos;
    const closed = blockers({ objects: [...wallScene.objects, { id: 'gap', sprite: 'w', x: 100, y: 20, foot: [8, 20] }] });
    const r = walk(pos, [150, 80], wallScene, closed);
    expect(r.arrived).toBe(false);
    expect(r.stuck).toBe(true);
  });
});

describe('真的場景', () => {
  const W = content.world;

  /** @param {any} scene @param {[number, number]} start @param {any} obj @param {ReturnType<typeof blockers>} blocks */
  function reaches(scene, start, obj, blocks) {
    const target = approachPoint(start, obj, W.standOff, scene);
    const r = walk(start, target, scene, blocks);
    return withinReach(r.pos, obj, W.reach);
  }

  it('防守房間：站在 m5 左邊點 m6，會繞過 m5 走到 m6 旁邊（之前回報過的卡住）', () => {
    const scene = content.scenes.defend;
    const blocks = blockers(scene);
    const m6 = scene.objects.find((o) => o.id === 'wall-m6');
    const start = /** @type {[number, number]} */ ([290, 297]);
    expect(canStand(start, scene, blocks)).toBe(true);
    expect(segmentClear(start, approachPoint(start, m6, W.standOff, scene), scene, blocks)).toBe(false);
    expect(reaches(scene, start, m6, blocks)).toBe(true);
  });

  it('每個場景：從中央與每扇門口，點每個能調查的東西都走得到旁邊', () => {
    for (const [id, scene] of Object.entries(content.scenes)) {
      const blocks = blockers(scene);
      const objs = scene.objects.filter(isInteractable);
      const starts = [spawnPoint(scene), ...objs.filter((o) => o.door).map((o) => clampToWalk([o.x, o.y + 10], scene))]
        .filter((p) => canStand(p, scene, blocks));
      for (const start of starts) {
        for (const obj of objs) expect(reaches(scene, start, obj, blocks), `${id}: ${start} → ${obj.id}`).toBe(true);
      }
    }
  }, 30000); // 單跑約 1 秒；高負載時會超過預設的 5 秒
});
