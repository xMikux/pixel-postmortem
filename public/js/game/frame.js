// @ts-check
// 主迴圈每一幀的更新：凍結判斷、角色移動、到達後調查、發 tick、更新焦點。從 game.js 抽出來，才能不開瀏覽器測試。
/** @import { Ctx, SceneObject } from '../../../types/ctx' */
/** @import { Vec } from '../engine/geom.js' */
import { isInteractable, nearestInteractable, withinReach } from '../engine/world.js';
import { keyDirection } from '../engine/input.js';
import { advancePlayer } from './movement.js';

/**
 * 平常用距離平方找最近的物件。幾乎等距或剛好貼著 reach 時，沿用 Math.hypot 的浮點捨入與清單順序。
 * @param {Vec} pos @param {SceneObject[]} objects @param {number} reach
 */
function nearestFocus(pos, objects, reach) {
  if (reach < 0) return null;
  let best = null;
  let limit = reach * reach;
  if (!Number.isFinite(limit)) return nearestInteractable(pos, objects, reach);
  for (const obj of objects) {
    if (!isInteractable(obj)) continue;
    const dx = obj.x - pos[0];
    const dy = obj.y - pos[1];
    const distance = dx * dx + dy * dy;
    if (Math.abs(distance - limit) <= distance * Number.EPSILON * 8) {
      return nearestInteractable(pos, objects, reach);
    }
    if (distance < limit) {
      best = obj;
      limit = distance;
    }
  }
  return best;
}

/** @param {Ctx} ctx */
function createFocusUpdater(ctx) {
  /** @type {SceneObject[] | undefined} */
  let visible;
  /** @type {{ obj: SceneObject, x: number, y: number, interactable: boolean }[]} */
  let movingObjects = [];
  let lastX = NaN;
  let lastY = NaN;
  let lastReach = NaN;

  /** @param {Vec} pos */
  return (pos) => {
    let changed = visible !== ctx.visible;
    if (changed) {
      visible = ctx.visible;
      // 物件清單重算會換陣列。小房間的告示板、小龍和謊言也會直接改清單內的物件。
      movingObjects = visible.filter((obj) => obj.pins || obj.efina || obj.lie)
        .map((obj) => ({ obj, x: obj.x, y: obj.y, interactable: isInteractable(obj) }));
    }
    for (const entry of movingObjects) {
      const { obj } = entry;
      const interactable = isInteractable(obj);
      if (entry.x === obj.x && entry.y === obj.y && entry.interactable === interactable) continue;
      entry.x = obj.x;
      entry.y = obj.y;
      entry.interactable = interactable;
      changed = true;
    }
    const [x, y] = pos;
    const reach = ctx.world.reach;
    if (!changed && lastX === x && lastY === y && lastReach === reach) return;
    ctx.focus = nearestFocus(pos, ctx.visible, reach);
    lastX = x;
    lastY = y;
    lastReach = reach;
  };
}

/**
 * @param {{ ctx: Ctx, sheet: { isOpen: boolean },
 *   sampleJoystick: (frozen: boolean) => import('../engine/geom.js').Vec | null,
 *   markPositionDirty: () => void }} deps
 * @returns {(now: number, dt: number, paused?: number) => void} update(now, dt, paused)：dt 單位是秒；
 *   paused 是上一幀之後分頁在背景的毫秒（原樣交給 tick 掛鉤）
 */
export function createUpdate({ ctx, sheet, sampleJoystick, markPositionDirty }) {
  const { game, world, features } = ctx;
  const updateFocus = createFocusUpdater(ctx);
  return function update(now, dt, paused = 0) {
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
    features.emit('tick', { now, dt, frozen, distance, paused });
    updateFocus(player.pos);
  };
}
