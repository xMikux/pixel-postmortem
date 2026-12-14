// 往下一間的門流程完成前藏起來、出現時閃一下；門的標記照場景（背景出口／地墊）；門不擋彩蛋。
import { describe, expect, it, vi } from 'vitest';
import { content } from '../helpers/content.js';
import doorsFeature, { concealed, hideLockedDoors, revealFrame, REVEAL_MS } from '../../public/js/game/features/doors.js';
import { arrowPixels, doorLabelShown, objectHeight } from '../../public/js/engine/render.js';
import { doorOpen } from '../../public/js/game/progress.js';
import { blockers, canStand, nearestInteractable } from '../../public/js/engine/world.js';
import { sceneEggObjects } from '../../public/js/game/eggs.js';

const ORDER = content.flow.map((/** @type {any} */ e) => e.room);
/** 前 n 間房間的證據卡 */
const cardsThrough = (/** @type {number} */ n) => content.flow.slice(0, n).flatMap((/** @type {any} */ e) => e.cards);
const SCENES = Object.keys(content.scenes).filter((id) => id !== 'devroom');

/** 只有 doors 模組的假 ctx：objects 掛鉤算看得到的物件。 */
function fakeCtx(sceneId, cards = []) {
  const game = {
    sceneId, scene: content.scenes[sceneId], cards: [...cards],
    doorOpen: (/** @type {any} */ obj) => doorOpen(content, game.cards, obj.door),
  };
  const ctx = /** @type {any} */ ({
    content, game, visible: [], refreshes: 0, reducedMotion: false,
    replaying: () => false,
    reduced: () => ctx.reducedMotion,
    refreshObjects() {
      ctx.refreshes += 1;
      ctx.visible = doorsFeature.objects(ctx, [...game.scene.objects]);
    },
  });
  doorsFeature.onStart();
  ctx.refreshObjects();
  return ctx;
}

describe('往下一間的門：流程完成前不出現', () => {
  it('每一間：沒拿到卡時往前的門不在看得到的物件裡，回頭的門一直在', () => {
    for (const [i, room] of ORDER.entries()) {
      const ctx = fakeCtx(room, cardsThrough(i));
      const forward = content.scenes[room].objects.find((/** @type {any} */ o) => o.door?.requires === room);
      const back = content.scenes[room].objects.find((/** @type {any} */ o) => o.door && !o.door.requires);
      if (forward) expect(ctx.visible.some((/** @type {any} */ o) => o.id === forward.id), `${room} 往前的門`).toBe(false);
      expect(ctx.visible.some((/** @type {any} */ o) => o.id === back.id), `${room} 回頭的門`).toBe(true);
      const solved = fakeCtx(room, cardsThrough(i + 1));
      if (forward) expect(solved.visible.some((/** @type {any} */ o) => o.id === forward.id), `${room} 解完`).toBe(true);
    }
  });

  it('藏起來的門空白鍵、點選都選不到', () => {
    const ctx = fakeCtx('services');
    const door = content.scenes.services.objects.find((/** @type {any} */ o) => o.id === 'door-cache');
    expect(nearestInteractable([door.x, door.y + 4], ctx.visible, 48)?.id).not.toBe('door-cache');
  });

  it('concealed：沒有 requires 的門、後台門不藏', () => {
    expect(concealed({ door: { to: 'x' } }, () => false)).toBe(false);
    expect(concealed({ door: { to: 'x', requires: 'a' }, devroomDoor: true }, () => false)).toBe(false);
    expect(concealed({ door: { to: 'x', requires: 'a' } }, () => false)).toBe(true);
    expect(concealed({ door: { to: 'x', requires: 'a' } }, () => true)).toBe(false);
    expect(hideLockedDoors([{ id: 'a', door: { requires: 'r' } }, { id: 'b' }], () => false)).toEqual({ list: [{ id: 'b' }], hidden: ['a'] });
  });

  it('拿到卡：下一幀門出現（重算物件），對話、面板關掉後閃一下，閃完就結束', () => {
    const ctx = fakeCtx('services');
    expect(doorsFeature.snapshot(ctx, {}).doors.hidden).toEqual(['door-cache']);
    const doorOpen = vi.spyOn(ctx.game, 'doorOpen');
    doorsFeature.tick(ctx, { now: 0, frozen: false });
    expect(ctx.refreshes).toBe(1);
    expect(doorOpen).not.toHaveBeenCalled();
    ctx.game.cards = cardsThrough(1);
    doorsFeature.tick(ctx, { now: 10, frozen: true });
    expect(ctx.refreshes).toBe(2);
    expect(doorOpen).toHaveBeenCalled();
    expect(ctx.visible.some((/** @type {any} */ o) => o.id === 'door-cache')).toBe(true);
    expect(doorsFeature.snapshot(ctx, {}).doors.reveal).toEqual({ id: 'door-cache', playing: false });
    doorsFeature.tick(ctx, { now: 500, frozen: false });
    expect(doorsFeature.snapshot(ctx, {}).doors.reveal).toEqual({ id: 'door-cache', playing: true });
    doorsFeature.tick(ctx, { now: 500 + REVEAL_MS, frozen: false });
    expect(doorsFeature.snapshot(ctx, {}).doors.reveal).toBeNull();
  });

  it('減少動態效果：門照樣出現，但不閃', () => {
    const ctx = fakeCtx('cache', cardsThrough(1));
    ctx.reducedMotion = true;
    ctx.game.cards = cardsThrough(2);
    doorsFeature.tick(ctx, { now: 0, frozen: false });
    expect(ctx.visible.some((/** @type {any} */ o) => o.id === 'door-mgmt')).toBe(true);
    doorsFeature.tick(ctx, { now: 1, frozen: false });
    expect(doorsFeature.snapshot(ctx, {}).doors.reveal).toBeNull();
  });

  it('換場景時不閃（只有同一個場景裡從藏著變出現才閃）', () => {
    const ctx = fakeCtx('services');
    ctx.game.sceneId = 'cache';
    ctx.game.scene = content.scenes.cache;
    ctx.game.cards = cardsThrough(2);
    ctx.refreshObjects();
    expect(doorsFeature.snapshot(ctx, {}).doors.reveal).toBeNull();
  });

  it('重播中不動物件清單；重播完重算時才閃', () => {
    const ctx = fakeCtx('services');
    ctx.replaying = () => true;
    expect(doorsFeature.objects(ctx, [{ id: 'p' }])).toEqual([{ id: 'p' }]);
    ctx.game.cards = cardsThrough(1);
    doorsFeature.tick(ctx, { now: 0, frozen: false });
    expect(ctx.refreshes).toBe(1);
    ctx.replaying = () => false;
    ctx.refreshObjects();
    expect(doorsFeature.snapshot(ctx, {}).doors.reveal?.id).toBe('door-cache');
  });

  it('閃光：兩圈往外擴，時間到就沒有', () => {
    expect(revealFrame(-1)).toBeNull();
    expect(revealFrame(REVEAL_MS)).toBeNull();
    const mid = revealFrame(400);
    expect(mid?.rings[0].r).toBeGreaterThan(6);
    expect(mid?.rings[1].r).toBeLessThan(mid?.rings[0].r ?? 0);
  });
});

describe('門的標記照場景', () => {
  it('每個場景的門都有 mark（exit＝用背景的出口、mat＝程式畫的地墊）與方向', () => {
    for (const id of SCENES) {
      for (const obj of content.scenes[id].objects.filter((/** @type {any} */ o) => o.door)) {
        expect(['exit', 'mat'], `${id}/${obj.id}`).toContain(obj.mark);
        expect(['up', 'down', 'left', 'right'], `${id}/${obj.id}`).toContain(obj.dir);
        expect(obj.sprite, `${id}/${obj.id}`).toBe('none');
        if (obj.tint) expect(['gold', 'cyan', 'lime', 'rose']).toContain(obj.tint);
      }
    }
  });

  it('箭頭四個方向都是同一個形狀轉過去', () => {
    const up = arrowPixels('up');
    expect(arrowPixels()).toBe(up);
    expect(arrowPixels('unknown')).toBe(up);
    for (const dir of ['up', 'down', 'left', 'right']) expect(arrowPixels(dir)).toBe(arrowPixels(dir));
    expect(up).toHaveLength(12);
    for (const dir of ['down', 'left', 'right']) expect(arrowPixels(dir)).toHaveLength(12);
    expect(arrowPixels('up')).toContainEqual([3, 0]); // 尖端在上
    expect(arrowPixels('down')).toContainEqual([3, 3]);
    expect(arrowPixels('left')).toContainEqual([0, 3]);
    expect(arrowPixels('right')).toContainEqual([3, 3]);
  });

  it('背景出口的名牌只在靠近或面對時畫；地墊與一般物件照舊', () => {
    const exit = { id: 'd', door: { to: 'x' }, mark: 'exit', x: 100, y: 100 };
    expect(doorLabelShown(exit, [100, 300], undefined)).toBe(false);
    expect(doorLabelShown(exit, [100, 150], undefined)).toBe(true);
    expect(doorLabelShown(exit, [100, 300], 'd')).toBe(true);
    expect(doorLabelShown({ ...exit, mark: 'mat' }, [100, 300], undefined)).toBe(true);
    expect(doorLabelShown({ id: 'o', x: 0, y: 0 }, [600, 300], undefined)).toBe(true);
  });

  it('地墊點選的中心在地墊上（圖高 12）', () => {
    expect(objectHeight({ sprite: 'none', mark: 'mat' }, null)).toBe(12);
    expect(objectHeight({ sprite: 'none', mark: 'exit' }, null)).toBe(22);
  });
});

/**
 * 彩蛋周圍 48 px 內站得到的位置（每 2 px 取一點）有幾個，其中按空白鍵會先選到門的有幾個。
 * @param {any} egg @param {any} scene @param {any[]} objs @param {any} blocks
 */
function doorShare(egg, scene, objs, blocks) {
  let total = 0;
  let door = 0;
  for (let x = egg.x - 48; x <= egg.x + 48; x += 2) {
    for (let y = egg.y - 48; y <= egg.y + 48; y += 2) {
      if (Math.hypot(x - egg.x, y - egg.y) > 48 || !canStand([x, y], scene, blocks)) continue;
      total += 1;
      if (nearestInteractable([x, y], objs, 48)?.door) door += 1;
    }
  }
  return { total, door };
}

describe('門不擋彩蛋（間距檢查的算法：reach 48）', () => {
  // 路由快取的彩蛋會放回來（還沒放回時用這些座標代替）
  const PLANNED = { cache: [['graffiti', 256, 109], ['rack', 150, 125], ['conn', 490, 109], ['or7', 320, 124]] };

  it('每個彩蛋：站在 48 px 內的位置，按空白鍵被門搶走的不到 10%', () => {
    for (const id of SCENES) {
      const scene = content.scenes[id];
      let objs = [...scene.objects.filter((/** @type {any} */ o) => !o.dragon), ...sceneEggObjects(content, id)];
      for (const [egg, x, y] of /** @type {any} */ (PLANNED)[id] ?? []) {
        objs = objs.filter((o) => o.eggId !== egg);
        objs.push({ id: `egg:${egg}`, eggId: egg, x, y, lines: ['x'], sprite: 'egg-spot', solid: false });
      }
      const blocks = blockers({ objects: objs });
      for (const egg of objs.filter((o) => o.eggId)) {
        const { total, door } = doorShare(egg, scene, objs, blocks);
        if (total) expect(door / total, `${id}/${egg.eggId}`).toBeLessThan(0.1);
      }
    }
  });
});
