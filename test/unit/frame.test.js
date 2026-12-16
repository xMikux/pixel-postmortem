// @ts-check
// 主迴圈每一幀的更新（createUpdate）：freezes 掛鉤在步長與起點取好之後才跑，只有進入範圍才調查。
/** @import { Ctx, Scene, SceneObject } from '../../types/ctx' */
import { describe, expect, it } from 'vitest';
import { createUpdate } from '../../public/js/game/frame.js';
import { createRegistry } from '../../public/js/game/registry.js';
import { blockers } from '../../public/js/engine/world.js';

/** @typedef {import('../../public/js/engine/geom.js').Vec} Vec */

const open = /** @type {Scene} */ (/** @type {unknown} */ ({ walk: [0, 0, 200, 100], objects: [] }));

/**
 * 搭一個最小的 ctx（真的 registry、真的 world 規則），回傳 update、ctx 與記錄下來的 interact 與 tick。
 * @param {{ pos?: Vec, held?: string[], freezes?: (ctx: Ctx) => boolean | void, target?: Vec, targetObj?: SceneObject, reach?: number }} [o]
 */
function setup({ pos = [50, 50], held = ['ArrowRight'], freezes, target, targetObj, reach } = {}) {
  const world = { speed: 100, reach: reach ?? 10 };
  const game = {
    scene: open, blocks: blockers(open),
    player: { pos, heading: [...pos], moving: false, target: target ?? null, targetObj: targetObj ?? null, marker: null, actObj: null },
  };
  /** @type {SceneObject[]} */ const interacted = [];
  /** @type {{ distance: number, frozen: boolean }[]} */ const ticks = [];
  const features = createRegistry([{
    id: 'probe',
    ...(freezes ? { freezes } : {}),
    tick: (_ctx, tick) => { ticks.push({ distance: tick.distance ?? 0, frozen: tick.frozen }); },
  }]);
  const ctx = /** @type {Ctx} */ (/** @type {unknown} */ ({
    world, game, features, busy: false, dialog: { open: false }, held: new Set(held), visible: [], focus: null,
    interact: (/** @type {SceneObject} */ obj) => { interacted.push(obj); },
    replaying: () => false,
    placePlayer: (/** @type {Vec} */ at) => { Object.assign(game.player, { pos: [...at], heading: [...at], target: null, targetObj: null, marker: null }); },
  }));
  features.setContext(ctx);
  let dirty = 0;
  const update = createUpdate({ ctx, sheet: { isOpen: false }, sampleJoystick: () => null, markPositionDirty: () => { dirty++; } });
  return { update, ctx, game, world, interacted, ticks, dirtyCount: () => dirty };
}

describe('update 的 freezes 掛鉤時序', () => {
  it('沒有掛鉤：向右走一步，距離等於步長', () => {
    const s = setup();
    s.update(0, 0.05);
    expect(s.game.player.pos).toEqual([55, 50]);
    expect(s.ticks).toEqual([{ distance: 5, frozen: false }]);
    expect(s.dirtyCount()).toBe(1);
  });

  it('掛鉤把玩家搬到 [60, 50]：位置從搬後起算，距離仍從幀初的 [50, 50] 算', () => {
    const s = setup({ freezes: (ctx) => { ctx.placePlayer([60, 50]); return false; } });
    s.update(0, 0.05);
    expect(s.game.player.pos).toEqual([65, 50]);
    expect(s.ticks).toEqual([{ distance: 15, frozen: false }]);
  });

  it('掛鉤把速度改成 200：這一幀仍用原本的步長', () => {
    const s = setup({ freezes: (ctx) => { ctx.world.speed = 200; return false; } });
    s.update(0, 0.05);
    expect(s.game.player.pos).toEqual([55, 50]);
    expect(s.ticks).toEqual([{ distance: 5, frozen: false }]);
  });

  it('掛鉤回傳 true 就凍結：不動、距離 0、moving 清掉', () => {
    const s = setup({ freezes: () => true });
    s.game.player.moving = true;
    s.update(0, 0.05);
    expect(s.game.player.pos).toEqual([50, 50]);
    expect(s.game.player.moving).toBe(false);
    expect(s.ticks).toEqual([{ distance: 0, frozen: true }]);
    expect(s.dirtyCount()).toBe(0);
  });
});

describe('update 的到達與調查', () => {
  /** @param {number} x @returns {SceneObject} */
  const thing = (x) => /** @type {SceneObject} */ (/** @type {unknown} */ ({ id: `t${x}`, sprite: 'none', x, y: 50 }));

  it('走到目的地且物件在範圍內：調查', () => {
    const near = thing(53);
    const s = setup({ held: [], target: [53, 50], targetObj: near });
    s.update(0, 0.05);
    expect(s.interacted).toEqual([near]);
    expect(s.game.player.target).toBeNull();
  });

  it('走到目的地但物件太遠：不調查，目的地還是清掉', () => {
    const far = thing(150);
    const s = setup({ held: [], target: [53, 50], targetObj: far });
    s.update(0, 0.05);
    expect(s.interacted).toEqual([]);
    expect(s.game.player.target).toBeNull();
    expect(s.game.player.targetObj).toBeNull();
  });
});


describe('update 的最近調查物件', () => {
  it('等距選清單第一個，位置不變時沿用，換位置、清單或 reach 時重算', () => {
    const { ctx, update } = setup({ held: [] });
    let reads = 0;
    /** @type {SceneObject} */
    const first = { id: 'first', sprite: 'none', get x() { reads++; return 47; }, y: 54, lines: ['first'] };
    /** @type {SceneObject} */
    const second = { id: 'second', sprite: 'none', x: 55, y: 50, lines: ['second'] };
    ctx.visible = [first, second];
    update(0, 0.016);
    expect(ctx.focus).toBe(first);
    const initialReads = reads;
    Object.assign(ctx, { busy: true }); // 假 ctx 的 busy 是普通欄位（真的是唯讀的計數鎖）
    update(16, 0.016);
    expect(reads).toBe(initialReads);
    ctx.game.player.pos[0] = 53;
    update(32, 0.016);
    expect(ctx.focus).toBe(second);
    ctx.visible = [first];
    update(48, 0.016);
    expect(ctx.focus).toBe(first);
    ctx.world.reach = 1;
    update(64, 0.016);
    expect(ctx.focus).toBeNull();
  });

  it('距離平方略有不同、Math.hypot 捨入為同距時，仍選清單第一個', () => {
    const { ctx, update } = setup({ pos: [0, 0], held: [] });
    /** @type {SceneObject} */
    const first = { id: 'first', sprite: 'none', x: 1 + Number.EPSILON, y: 1, lines: ['first'] };
    /** @type {SceneObject} */
    const second = { id: 'second', sprite: 'none', x: 1, y: 1, lines: ['second'] };
    ctx.visible = [first, second];
    update(0, 0.016);
    expect(ctx.focus).toBe(first);
  });

  it('玩家站著時，原地更新的小房間謊言仍能進入或離開調查範圍', () => {
    const { ctx, update } = setup({ held: [] });
    /** @type {SceneObject} */
    const lie = { id: 'lie', sprite: 'none', x: 70, y: 50, lie: 'oops', lines: ['lie'] };
    ctx.visible = [lie];
    update(0, 0.016);
    expect(ctx.focus).toBeNull();
    lie.x = 60;
    update(16, 0.016);
    expect(ctx.focus).toBe(lie);
    lie.x = 61;
    update(32, 0.016);
    expect(ctx.focus).toBeNull();
  });
});
