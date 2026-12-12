// @ts-check
// 主迴圈每一幀的角色移動：方向輸入（鍵盤、搖桿）直接走，沒有方向輸入就往點選的目的地走。純函式，只改傳進來的 player。
/** @import { Player, Scene, SceneObject } from '../../../types/ctx' */
import { moveToward, stepWithCollision } from '../engine/world.js';

/** @typedef {import('../engine/geom.js').Vec} Vec */
/** @typedef {import('../engine/geom.js').Rect} Rect */

/** 方向輸入時面向的點離角色多遠（方向向量乘上這個倍數）。 */
const HEADING_REACH = 10;

/**
 * 走一步：有方向輸入就照方向走（並取消點選的目的地），否則往目的地走。會改 player 的 pos、heading、moving，
 * 以及走到（或卡住）時清掉 target、targetObj、marker。
 * 鍵盤的斜走會正規化成長度 1；搖桿（analog）已經帶著推多遠，照原樣乘上步長。
 * @param {Player} player
 * @param {{ dir: Vec, analog: boolean, step: number, scene: Scene, blocks: Rect[] }} opts
 * @returns {{ distance: number, reached: SceneObject | null }} reached：這一步到了（或卡住了）而且原本要調查的物件
 */
export function advancePlayer(player, { dir, analog, step, scene, blocks }) {
  const [dx, dy] = dir;
  if (dx !== 0 || dy !== 0) {
    clearTarget(player);
    const len = analog ? 1 : Math.hypot(dx, dy);
    const next = stepWithCollision(player.pos, dx / len * step, dy / len * step, scene, blocks);
    player.heading = [player.pos[0] + dx * HEADING_REACH, player.pos[1] + dy * HEADING_REACH];
    return { distance: moveTo(player, next, true), reached: null };
  }
  if (!player.target) {
    player.moving = false;
    return { distance: 0, reached: null };
  }
  const result = moveToward(player.pos, player.target, step, scene, blocks);
  player.heading = [...player.target];
  const distance = moveTo(player, result.pos, !result.stuck);
  if (!result.arrived && !result.stuck) return { distance, reached: null };
  const reached = player.targetObj;
  clearTarget(player);
  return { distance, reached };
}

/** 把角色放到 next，設好 moving（位置有變而且 canMove），回傳走了多遠。 @param {Player} player @param {Vec} next @param {boolean} canMove */
function moveTo(player, next, canMove) {
  const [x, y] = player.pos;
  player.moving = canMove && (next[0] !== x || next[1] !== y);
  player.pos = next;
  return Math.hypot(next[0] - x, next[1] - y);
}

/** 取消點選的目的地、要調查的物件與地板記號。 @param {Player} player */
function clearTarget(player) {
  player.target = null;
  player.targetObj = null;
  player.marker = null;
}
