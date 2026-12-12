// @ts-check
// 主迴圈每一幀的更新：凍結判斷、角色移動、到達後調查、發 tick、更新焦點。從 game.js 抽出來，才能不開瀏覽器測試。
/** @import { Ctx } from '../../../types/ctx' */
import { nearestInteractable, withinReach } from '../engine/world.js';
import { keyDirection } from '../engine/input.js';
import { advancePlayer } from './movement.js';

/**
 * @param {{ ctx: Ctx, sheet: { isOpen: boolean },
 *   sampleJoystick: (frozen: boolean) => import('../engine/geom.js').Vec | null,
 *   markPositionDirty: () => void }} deps
 * @returns {(now: number, dt: number) => void} update(now, dt)：dt 單位是秒
 */
export function createUpdate({ ctx, sheet, sampleJoystick, markPositionDirty }) {
  const { game, world, features } = ctx;
  return function update(now, dt) {
    const player = game.player;
    // 步長與起點要在 freezes 掛鉤之前取好：掛鉤可能改速度或把玩家放到別處，這一幀仍照原本的算
    const step = world.speed * dt;
    const from = player.pos;
    let distance = 0;
    player.moving = false;
    const frozen = ctx.busy || ctx.dialog.open || sheet.isOpen || features.emit('freezes');
    const stick = sampleJoystick(frozen);
    if (!frozen) {
      const dir = stick ?? keyDirection(ctx.held);
      const fromCanvasTouch = player.targetFromCanvasTouch;
      const moved = advancePlayer(player, { dir, analog: Boolean(stick), step, from, scene: game.scene, blocks: game.blocks });
      distance = moved.distance;
      if (moved.reached && withinReach(player.pos, moved.reached, world.reach)) ctx.interact(moved.reached, fromCanvasTouch);
      if (player.moving && !ctx.replaying()) markPositionDirty();
    }
    features.emit('tick', { now, dt, frozen, distance });
    ctx.focus = nearestInteractable(player.pos, ctx.visible, world.reach);
  };
}
