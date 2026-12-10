import { describe, expect, it } from 'vitest';
import {
  approachPoint, blockers, canStand, clampToWalk, enterDoor, footprint, inWalk, moveToward, nearestInteractable,
  pickObject, spawnPoint, stepWithCollision, walkRects,
} from '../../public/js/engine/world.js';

const scene = {
  walk: [100, 200, 200, 100], // x 100..300, y 200..300
  objects: [
    { id: 'npc', sprite: 'bot', x: 200, y: 250, lines: ['a'] }, // 腳下擋住 x 190..210, y 242..250
    { id: 'door', sprite: 'none', x: 200, y: 190, door: { to: 'other', at: [50, 50] } },
    { id: 'deco', sprite: 'plant', x: 120, y: 290 }, // 沒有對話，不能調查，但會擋路
  ],
};

describe('可走範圍', () => {
  it('單一長方形與多個長方形都能用', () => {
    expect(walkRects(scene)).toEqual([[100, 200, 200, 100]]);
    const multi = { walk: [[0, 0, 10, 10], [20, 0, 10, 10]] };
    expect(walkRects(multi)).toHaveLength(2);
    expect(inWalk([25, 5], multi)).toBe(true);
    expect(inWalk([15, 5], multi)).toBe(false);
  });

  it('邊界上的點算在裡面，外面的點夾回最近的邊', () => {
    expect(inWalk([100, 200], scene)).toBe(true);
    expect(inWalk([300, 300], scene)).toBe(true);
    expect(inWalk([99, 250], scene)).toBe(false);
    expect(clampToWalk([50, 250], scene)).toEqual([100, 250]);
    expect(clampToWalk([400, 400], scene)).toEqual([300, 300]);
    expect(clampToWalk([150, 250], scene)).toEqual([150, 250]);
  });

  it('多個長方形時夾到最近的那一個', () => {
    const multi = { walk: [[0, 0, 10, 10], [100, 0, 10, 10]] };
    expect(clampToWalk([90, 5], multi)).toEqual([100, 5]);
    expect(clampToWalk([20, 5], multi)).toEqual([10, 5]);
  });

  it('沒有 walk 的場景不會壞掉', () => {
    expect(walkRects({})).toEqual([]);
    expect(clampToWalk([1, 2], {})).toEqual([1, 2]);
  });
});

describe('物件的碰撞', () => {
  it('有圖的物件擋住腳下，背景裡的門與 solid:false 不擋', () => {
    expect(footprint(scene.objects[0])).toEqual([190, 242, 20, 8]);
    expect(footprint(scene.objects[1])).toBeNull();
    expect(footprint({ sprite: 'bot', x: 0, y: 0, solid: false })).toBeNull();
    expect(footprint({ sprite: 'bot', x: 100, y: 50, foot: [30, 10] })).toEqual([85, 40, 30, 10]);
    expect(blockers(scene)).toHaveLength(2);
  });

  it('不能站在物件腳下，也不能站在可走範圍外', () => {
    expect(canStand([200, 245], scene)).toBe(false);
    expect(canStand([200, 260], scene)).toBe(true);
    expect(canStand([50, 260], scene)).toBe(false);
  });

  it('撞到物件時貼著滑過去，完全走不動就停在原地', () => {
    // 從正上方斜著往下走，直的會撞到 NPC，只剩橫的能走
    expect(stepWithCollision([195, 238], 2, 6, scene)).toEqual([197, 238]);
    // 往牆外走：橫的走不出去，直的可以
    expect(stepWithCollision([100, 250], -5, 5, scene)).toEqual([100, 255]);
    // 卡在角落往外推：不動
    expect(stepWithCollision([100, 200], -5, -5, scene)).toEqual([100, 200]);
  });

  it('已經卡在物件腳下（例如舊存檔）時走得出來', () => {
    expect(stepWithCollision([200, 246], 0, 6, scene)).toEqual([200, 252]);
  });

  it('往目標走：不超過目標，到了回報 arrived，被擋住回報 stuck', () => {
    const near = moveToward([150, 280], [160, 280], 50, scene);
    expect(near).toEqual({ pos: [160, 280], arrived: true, stuck: false });
    const far = moveToward([150, 280], [250, 280], 10, scene);
    expect(far.pos).toEqual([160, 280]);
    expect(far.arrived).toBe(false);
    const wall = moveToward([100, 280], [0, 280], 10, scene);
    expect(wall.stuck).toBe(true);
  });
});

describe('點選與調查', () => {
  const heightOf = (obj) => (obj.sprite === 'none' ? 22 : 38);

  it('點到物件的視覺中心附近才算點到，取最近的；不能調查的不算', () => {
    expect(pickObject([200, 231], scene.objects, 26, heightOf)?.id).toBe('npc');
    expect(pickObject([200, 179], scene.objects, 26, heightOf)?.id).toBe('door');
    expect(pickObject([120, 271], scene.objects, 26, heightOf)).toBeNull();
    expect(pickObject([260, 280], scene.objects, 26, heightOf)).toBeNull();
  });

  it('走向物件時停在 standOff 外並夾回可走範圍', () => {
    expect(approachPoint([200, 300], scene.objects[0], 30, scene)).toEqual([200, 280]);
    expect(approachPoint([205, 255], scene.objects[0], 30, scene)).toEqual([205, 255]);
    // 門在可走範圍外，停的點會被夾回範圍內
    const stop = approachPoint([200, 290], scene.objects[1], 30, scene);
    expect(inWalk(stop, scene)).toBe(true);
  });

  it('空白鍵找 reach 以內最近、可以調查的東西', () => {
    expect(nearestInteractable([200, 270], scene.objects, 48)?.id).toBe('npc');
    expect(nearestInteractable([200, 205], scene.objects, 48)?.id).toBe('door');
    expect(nearestInteractable([130, 295], scene.objects, 48)).toBeNull();
  });
});

describe('門', () => {
  const content = {
    scenes: {
      here: scene,
      other: { walk: [40, 40, 100, 100], objects: [] },
    },
  };

  it('通到目標場景，抵達點夾回目標場景的可走範圍', () => {
    expect(enterDoor(scene.objects[1], content)).toEqual({ scene: 'other', pos: [50, 50] });
    const outside = { door: { to: 'other', at: [0, 0] } };
    expect(enterDoor(outside, content)).toEqual({ scene: 'other', pos: [40, 40] });
  });

  it('沒寫抵達點就站在可走範圍中央', () => {
    expect(enterDoor({ door: { to: 'other' } }, content)).toEqual({ scene: 'other', pos: [90, 90] });
    expect(spawnPoint(content.scenes.other)).toEqual([90, 90]);
  });

  it('目標場景不存在、或不是門，回傳 null', () => {
    expect(enterDoor({ door: { to: 'nowhere', at: [1, 1] } }, content)).toBeNull();
    expect(enterDoor({ id: 'x' }, content)).toBeNull();
    expect(enterDoor(null, content)).toBeNull();
  });
});
