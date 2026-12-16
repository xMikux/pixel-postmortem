// @ts-check
// 開始遊戲時站的位置：每個房間在存檔位置是空值、舊地圖的座標、邊界外時，角色都落在可走範圍內，而且走得動。
// 以前位置遺失時一律套大廳的座標，在可走範圍比較小的房間（proddb）會站在走不到的地方，往上走一步還在原地。
import { describe, expect, it } from 'vitest';
import { entryPoint } from '../../public/js/game/progress.js';
import { decodeSave, emptySave, serializeSave } from '../../public/js/game/save.js';
import { blockers, inWalk, stepWithCollision, walkRects } from '../../public/js/engine/world.js';
import { content } from '../helpers/content.js';

const cards = Object.keys(content.cards ?? {});
const rooms = Object.keys(content.scenes);

/** 往四個方向各試一步，有一個方向走得動就算。 @param {[number, number]} pos @param {any} scene */
function canMove(pos, scene) {
  const blocks = blockers(scene);
  return [[4, 0], [-4, 0], [0, 4], [0, -4]].some(([dx, dy]) => {
    const next = stepWithCollision(pos, dx, dy, scene, blocks);
    return next[0] !== pos[0] || next[1] !== pos[1];
  });
}

/** @param {string} room @returns {[string, [number, number] | null][]} */
function cases(room) {
  const [x, y, w, h] = walkRects(content.scenes[room])[0];
  return [
    ['空值', null],
    ['舊地圖（大廳的開頭位置）', /** @type {[number, number]} */ ([...content.start.at])],
    ['舊地圖（很遠的座標）', [900, 700]],
    ['左上邊界外', [x - 40, y - 40]],
    ['右下邊界外', [x + w + 40, y + h + 40]],
    ['剛好在角落', [x + w, y + h]],
    ['原點', [0, 0]],
  ];
}

describe('每個房間的開始位置', () => {
  it.each(rooms)('%s：空值、舊地圖、邊界都站得住而且走得動', (room) => {
    const scene = content.scenes[room];
    for (const [label, pos] of cases(room)) {
      const save = { ...emptySave(), scene: room, pos, cards };
      const direct = entryPoint(content, save);
      expect(direct.sceneId, `${label}`).toBe(room);
      expect(inWalk(direct.pos, scene), `${label}：${direct.pos}`).toBe(true);
      expect(canMove(direct.pos, scene), `${label}：${direct.pos}`).toBe(true);
      // 經過存檔讀寫（位置會先在讀檔時夾一次）也一樣
      const decoded = /** @type {any} */ (decodeSave(serializeSave(save), content).save);
      const viaSave = entryPoint(content, decoded);
      expect(inWalk(viaSave.pos, scene), `${label}（讀檔後）：${viaSave.pos}`).toBe(true);
      expect(canMove(viaSave.pos, scene), `${label}（讀檔後）：${viaSave.pos}`).toBe(true);
    }
  });

  it('proddb 位置遺失時站在房間的入口', () => {
    expect(entryPoint(content, { ...emptySave(), scene: 'proddb', pos: null, cards }).pos).toEqual(content.scenes.proddb.entry);
  });
});
