// @ts-check
// 主迴圈每一幀的角色移動（advancePlayer）：方向輸入、點擊移動、牆、門、到達判定。
/** @import { Player, Scene, SceneObject } from '../../types/ctx' */
import { describe, expect, it } from 'vitest';
import { advancePlayer } from '../../public/js/game/movement.js';
import { blockers, canStand, withinReach } from '../../public/js/engine/world.js';
import { inRect } from '../../public/js/engine/geom.js';

/** @typedef {import('../../public/js/engine/geom.js').Vec} Vec */

/** 空地：walk x 0..200, y 0..100。 */
const open = /** @type {Scene} */ (/** @type {unknown} */ ({ walk: [0, 0, 200, 100], objects: [] }));

/** 牆擋在中間，上面留一個缺口：牆 x 96..104, y 20..100。 */
const wall = /** @type {SceneObject} */ (/** @type {unknown} */ ({ id: 'wall', sprite: 'w', x: 100, y: 100, foot: [8, 80] }));
const walled = /** @type {Scene} */ (/** @type {unknown} */ ({ walk: [0, 0, 200, 100], objects: [wall] }));

/** 門：腳下 x 90..110, y 12..20 擋路。 */
const door = /** @type {SceneObject} */ (/** @type {unknown} */ ({ id: 'door', sprite: 'door', x: 100, y: 20, door: { to: 'next', at: [10, 10] } }));
const doored = /** @type {Scene} */ (/** @type {unknown} */ ({ walk: [0, 0, 200, 100], objects: [door] }));

/** @param {Vec} pos @param {Partial<Player>} [extra] @returns {Player} */
function player(pos, extra = {}) {
  return { pos, heading: [...pos], moving: false, target: null, targetObj: null, marker: null, actObj: null, ...extra };
}

/** @param {Scene} scene @param {{ dir?: Vec, analog?: boolean, step?: number }} [opts] */
function opts(scene, { dir = [0, 0], analog = false, step = 2 } = {}) {
  return { dir, analog, step, scene, blocks: blockers(scene) };
}

/**
 * 沒有方向輸入、一直走到 reached 有東西或目的地被清掉為止；途中每一步都要站得住。
 * @param {Player} p @param {Scene} scene
 */
function walkToTarget(p, scene) {
  const blocks = blockers(scene);
  const stepOpts = opts(scene); // 移動選項建在迴圈外，像正式主迴圈一樣跨幀共用同一份 blocks
  for (let i = 0; i < 2000; i++) {
    const before = p.pos;
    const { reached } = advancePlayer(p, stepOpts);
    if (p.pos !== before) expect(canStand(p.pos, scene, blocks.filter((r) => !inRect(before, r)))).toBe(true);
    if (reached || !p.target) return { reached, steps: i + 1 };
  }
  throw new Error('走不完');
}

describe('方向輸入', () => {
  it('鍵盤往右：走 step 那麼遠、面向前方 10 的點、moving', () => {
    const p = player([50, 50]);
    const { distance, reached } = advancePlayer(p, opts(open, { dir: [1, 0], step: 2 }));
    expect(p.pos).toEqual([52, 50]);
    expect(p.heading).toEqual([60, 50]);
    expect(p.moving).toBe(true);
    expect(distance).toBeCloseTo(2);
    expect(reached).toBeNull();
  });

  it('鍵盤斜走會正規化：一步的長度還是 step', () => {
    const p = player([50, 50]);
    const { distance } = advancePlayer(p, opts(open, { dir: [1, 1], step: 2 }));
    expect(p.pos[0]).toBeCloseTo(50 + Math.SQRT2);
    expect(p.pos[1]).toBeCloseTo(50 + Math.SQRT2);
    expect(distance).toBeCloseTo(2);
    expect(p.heading).toEqual([60, 60]);
  });

  it('搖桿不正規化：推多遠就乘多少', () => {
    const half = player([50, 50]);
    advancePlayer(half, opts(open, { dir: [0.5, 0], analog: true, step: 2 }));
    expect(half.pos).toEqual([51, 50]);
    expect(half.heading).toEqual([55, 50]);

    const diagonal = player([50, 50]);
    const { distance } = advancePlayer(diagonal, opts(open, { dir: [1, 1], analog: true, step: 2 }));
    expect(diagonal.pos).toEqual([52, 52]);
    expect(distance).toBeCloseTo(2 * Math.SQRT2);
  });

  it('有方向輸入就取消點選的目的地、要調查的物件與地板記號', () => {
    const p = player([50, 50], { target: [150, 50], targetObj: door, marker: [150, 50] });
    const { reached } = advancePlayer(p, opts(open, { dir: [0, 1] }));
    expect(p.target).toBeNull();
    expect(p.targetObj).toBeNull();
    expect(p.marker).toBeNull();
    expect(reached).toBeNull();
    expect(p.pos).toEqual([50, 52]);
  });

  it('撞牆：停在原地、不算移動，但面向照輸入', () => {
    const p = player([95, 50]);
    const { distance } = advancePlayer(p, opts(walled, { dir: [1, 0], step: 2 }));
    expect(p.pos).toEqual([95, 50]);
    expect(p.moving).toBe(false);
    expect(distance).toBe(0);
    expect(p.heading).toEqual([105, 50]);
  });

  it('斜著撞牆：貼著牆滑（只走得動的那個方向）', () => {
    const p = player([95, 50]);
    const { distance } = advancePlayer(p, opts(walled, { dir: [1, 1], step: 2 }));
    expect(p.pos[0]).toBe(95);
    expect(p.pos[1]).toBeCloseTo(50 + Math.SQRT2);
    expect(p.moving).toBe(true);
    expect(distance).toBeCloseTo(Math.SQRT2);
  });

  it('走到可走範圍的邊上就停', () => {
    const p = player([1, 50]);
    advancePlayer(p, opts(open, { dir: [-1, 0], step: 2 }));
    expect(p.pos).toEqual([1, 50]);
    expect(p.moving).toBe(false);
  });
});

describe('點擊移動', () => {
  it('沒有輸入也沒有目的地：不動、距離 0、moving 清掉', () => {
    const p = player([50, 50], { moving: true });
    const { distance, reached } = advancePlayer(p, opts(open));
    expect(distance).toBe(0);
    expect(reached).toBeNull();
    expect(p.moving).toBe(false);
    expect(p.pos).toEqual([50, 50]);
  });

  it('往目的地走一步：面向目的地、目的地還在', () => {
    const p = player([50, 50], { target: [60, 50], targetObj: door, marker: [60, 50] });
    const { distance, reached } = advancePlayer(p, opts(open, { step: 2 }));
    expect(p.pos).toEqual([52, 50]);
    expect(p.heading).toEqual([60, 50]);
    expect(p.moving).toBe(true);
    expect(distance).toBeCloseTo(2);
    expect(reached).toBeNull();
    expect(p.target).toEqual([60, 50]);
    expect(p.marker).toEqual([60, 50]);
  });

  it('到了：回傳要調查的物件，目的地、物件、記號都清掉', () => {
    const p = player([50, 50], { target: [53, 50], targetObj: door, marker: [53, 50] });
    const stepOpts = opts(open, { step: 2 });
    expect(advancePlayer(p, stepOpts).reached).toBeNull();
    const { reached, distance } = advancePlayer(p, stepOpts);
    expect(reached).toBe(door);
    expect(distance).toBeCloseTo(1);
    expect(p.pos).toEqual([53, 50]);
    expect(p.target).toBeNull();
    expect(p.targetObj).toBeNull();
    expect(p.marker).toBeNull();
  });

  it('點地板（沒有要調查的物件）走到了：reached 是 null，目的地清掉', () => {
    const p = player([50, 50], { target: [51, 50], marker: [51, 50] });
    const { reached } = advancePlayer(p, opts(open, { step: 2 }));
    expect(reached).toBeNull();
    expect(p.target).toBeNull();
    expect(p.marker).toBeNull();
  });

  it('已經站在目的地上：這一步就算到了，不算移動', () => {
    const p = player([50, 50], { target: [50, 50], targetObj: door });
    const { reached, distance } = advancePlayer(p, opts(open));
    expect(reached).toBe(door);
    expect(distance).toBe(0);
    expect(p.moving).toBe(false);
  });

  it('牆後的目的地：繞過缺口走到', () => {
    const p = player([60, 80], { target: [140, 80] });
    walkToTarget(p, walled);
    expect(p.pos).toEqual([140, 80]);
    expect(p.target).toBeNull();
  });

  it('走向門：目的地在門腳下走不進去，卡住時也回傳門，而且在調查範圍內', () => {
    const p = player([100, 80], { target: [100, 16], targetObj: door, marker: [100, 16] });
    const { reached } = walkToTarget(p, doored);
    expect(reached).toBe(door);
    expect(p.target).toBeNull();
    expect(p.targetObj).toBeNull();
    expect(p.marker).toBeNull();
    expect(p.moving).toBe(false);
    expect(canStand(p.pos, doored)).toBe(true);
    expect(withinReach(p.pos, door, 10)).toBe(true);
  });

  it('卡住時太遠：回傳物件，由呼叫端用 withinReach 判斷不調查', () => {
    // 牆下半段完全封住：從左下往右下的目的地走不到，只能停在牆邊
    const sealed = /** @type {Scene} */ (/** @type {unknown} */ ({ walk: [0, 0, 200, 100], objects: [{ ...wall, foot: [8, 100] }] }));
    const far = /** @type {SceneObject} */ (/** @type {unknown} */ ({ id: 'far', sprite: 'none', x: 180, y: 80 }));
    const p = player([60, 80], { target: [180, 80], targetObj: far });
    const { reached } = walkToTarget(p, sealed);
    expect(reached).toBe(far);
    expect(p.pos[0]).toBeLessThan(100);
    expect(withinReach(p.pos, far, 30)).toBe(false);
  });
});
