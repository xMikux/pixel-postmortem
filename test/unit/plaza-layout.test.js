// @ts-check
// 祭典廣場的擺位驗收（原本是 scripts/plz1-compare.mjs --final 的檢查，只留跟實際場景檔有關、不用開瀏覽器的部分）。
// 一般角色與小龍都看：中央通道與上神社的台階不能被擋；每個可互動物件不重疊、鍵盤 ≥ 70%（地上的扳手見 helpers/spacing.js 的例外）、點選 ≥ 90%，
// 從入口點下去走得到調查範圍，也找得到一個能走到、會選中它的站位。
import { describe, expect, it } from 'vitest';
import {
  approachPoint, blockers, moveToward, nearestInteractable, pathGrid, pickObject, planRoute, segmentClear, withinReach,
} from '../../public/js/engine/world.js';
import { cellCenter } from '../../public/js/engine/pathfind.js';
import { inspectSpacing } from '../../public/js/tools/editor/spacing.js';
import { content } from '../helpers/content.js';
import { REACH, TAP_R, drawnImage, heightOf, keyMin, sceneObjects, tapCenter } from '../helpers/spacing.js';

const scene = content.scenes.plaza;
const entry = /** @type {[number, number]} */ (scene.entry);

/**
 * 從入口點選 obj：一步一步走過去，停下來時要在調查範圍內。
 * @param {import('../../types/content').SceneObject} obj @param {import('../../types/content').Rect[]} blocks
 */
function tapCanReach(obj, blocks) {
  const stepSize = 2;
  const { w, h, standOff } = content.world;
  const target = approachPoint(entry, obj, standOff, scene);
  let pos = entry;
  for (let step = 0; step < Math.ceil((w + h) / stepSize); step++) {
    const next = moveToward(pos, target, stepSize, scene, blocks);
    pos = next.pos;
    if (next.arrived || next.stuck) return withinReach(pos, obj, REACH);
  }
  return false;
}

describe.each([false, true])('祭典廣場擺位（小龍 %s）', (dragon) => {
  const objects = sceneObjects('plaza', { dragon });
  const blocks = blockers({ objects });
  const grid = pathGrid(scene, blocks);
  const rows = inspectSpacing(scene, objects, REACH, TAP_R, heightOf, { imageOf: drawnImage, tapStep: 2 });

  it('中央通道（x 290–350）與神社台階沒有被擋', () => {
    for (let x = 290; x <= 350; x++) expect(segmentClear([x, entry[1]], [x, 185], scene, blocks), `x ${x}`).toBe(true);
    expect(segmentClear(entry, [320, 128], scene, blocks)).toBe(true);
  });

  it('每個可互動物件：不重疊、鍵盤 ≥ 70%、點選 ≥ 90%', () => {
    expect(rows.length).toBeGreaterThan(0);
    for (const { obj, neighbors, key, tap } of rows) {
      expect(neighbors.every(({ overlaps, pixels }) => !overlaps && !pixels), `${obj.id} 與其他物件的點選區或圖片重疊`).toBe(true);
      expect(key ?? 0, `${obj.id} 鍵盤`).toBeGreaterThanOrEqual(keyMin('plaza', obj.id));
      expect(tap, `${obj.id} 點選`).toBeGreaterThanOrEqual(0.9);
    }
  });

  it('每個可互動物件從入口都走得到', () => {
    for (const { obj } of rows) {
      expect(pickObject(tapCenter(obj), objects, TAP_R, heightOf), `${obj.id} 點中心選得到`).toBe(obj);
      expect(tapCanReach(obj, blocks), `${obj.id} 點選後走得到調查範圍`).toBe(true);
      const stand = grid.open.some((open, i) => {
        if (!open) return false;
        const pt = cellCenter(grid, i % grid.cols, Math.floor(i / grid.cols));
        return nearestInteractable(pt, objects, REACH)?.id === obj.id && planRoute(entry, pt, scene, blocks).reached;
      });
      expect(stand, `${obj.id} 從入口找得到可調查的位置`).toBe(true);
    }
  });
});
