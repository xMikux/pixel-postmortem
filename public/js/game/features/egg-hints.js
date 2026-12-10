// @ts-check
// 尚未找到的彩蛋提示與跑動小蟲。
/** @import { Content, Ctx, DrawView, Scene, SceneObject } from '../../../../types/ctx' */
import { eggPulse, runnerAt, runnerLane } from '../../engine/motion.js';
import { dist } from '../../engine/geom.js';

/**
 * 沒找到的彩蛋這一幀要畫閃光的第幾毫秒（null＝不畫）。
 * 一般：沿用原版每 hintEveryMs 閃一下。減少動態效果：不閃、不動，只有玩家走到 reducedHintPx 以內才顯示靜止的第一格。
 * @param {Content} content @param {SceneObject} obj @param {number} now @param {boolean | undefined} reduced @param {number} distance 玩家到彩蛋的距離
 * @returns {number | null}
 */
export function hintFrame(content, obj, now, reduced, distance) {
  if (obj.hint === 'none') return null;
  if (!reduced) return eggPulse(content, obj, now, false);
  if (!content.eggs?.hintEveryMs) return null;
  return distance <= (content.eggs.reducedHintPx ?? 64) ? 0 : null;
}

/**
 * 亂跑的小蟲這一刻在哪（沿用原版 runnerAt）。出發的那一邊離玩家進場的位置（spawn）不到 runner.clearPx 時，
 * 整趟左右對調，從另一邊出發（兩邊都一樣近就不換）。
 * @param {Content} content @param {Scene} scene @param {string} sceneId @param {number} now @param {[number, number] | null} spawn
 * @returns {{ x: number, y: number, right: boolean, sprite?: string } | null}
 */
export function runnerFor(content, scene, sceneId, now, spawn) {
  const runner = runnerAt(content, scene, sceneId, now);
  const clearPx = content.eggs?.runner?.clearPx ?? 0;
  if (!runner || !spawn || !clearPx || !content.eggs?.runner?.everyMs) return runner;
  // 好幾個長方形的場景：用小蟲這一趟實際跑的那一條（motion.js 的 runnerLane，跟 runnerAt 同一個 key）
  const lane = runnerLane(scene.walk, `${sceneId}:${Math.floor(now / content.eggs.runner.everyMs)}`);
  if (!lane) return runner;
  const [left, , width] = lane;
  const from = /** @type {[number, number]} */ ([runner.right ? left : left + width, runner.y]);
  const other = /** @type {[number, number]} */ ([runner.right ? left + width : left, runner.y]);
  if (dist(from, spawn) >= clearPx || dist(other, spawn) <= dist(from, spawn)) return runner;
  return { ...runner, x: left + width - (runner.x - left), right: !runner.right };
}

/** 進場景後的保護時間過了沒（過了碰到小蟲才算抓到）。 @param {Content} content @param {number} now @param {number | null} enteredAt */
export function runnerArmed(content, now, enteredAt) {
  if (enteredAt === null) return false;
  return now - enteredAt >= (content.eggs?.runner?.graceMs ?? 0);
}

/** 點到或碰到亂跑的小蟲了沒。 @param {{ x: number, y: number } | null} runner @param {[number, number]} point @param {number} radius */
export function runnerHit(runner, point, radius) {
  if (!runner) return false;
  return Math.hypot(point[0] - runner.x, point[1] - runner.y) <= radius;
}

/** @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view
 * @param {Set<string>} have @param {ReturnType<typeof runnerFor>} runner */
export function drawEggHints(ctx, g, view, have, runner) {
  const { content, sprites } = ctx;
  if (!content.eggs) return;
  const s = g.canvas.width / view.viewW;
  const wx = (/** @type {number} */ x) => (x - view.camX) * s;
  const wy = (/** @type {number} */ y) => (y - view.camY) * s;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.imageSmoothingEnabled = false;
  const pos = ctx.game.player.pos;
  for (const obj of ctx.visible) {
    if (!obj.eggId || !obj.hidden || have.has(obj.eggId)) continue;
    const pulse = hintFrame(content, obj, view.now, view.reduced, dist(pos, [obj.x, obj.y]));
    const spark = pulse === null ? null : sprites?.frame?.(content.eggs.twinkle, pulse);
    if (!spark) continue;
    const size = Math.round(spark.sw * s);
    g.drawImage(spark.img, spark.sx, spark.sy, spark.sw, spark.sh, Math.round(wx(obj.x) - size / 2), Math.round(wy(obj.y) - size), size, size);
  }
  drawRunner(ctx, g, view, runner, { s, wx, wy });
}

/** @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view
 * @param {ReturnType<typeof runnerFor>} runner
 * @param {{ s: number, wx: (x: number) => number, wy: (y: number) => number }} projection */
function drawRunner(ctx, g, view, runner, { s, wx, wy }) {
  const { content, sprites } = ctx;
  if (!content.eggs) return;
  const fr = runner ? sprites?.frame?.(runner.sprite ?? content.eggs.runner.sprite, view.now) : null;
  if (runner && fr) {
    const w = Math.round(fr.sw * s);
    const h = Math.round(fr.sh * s);
    g.save();
    const faces = content.motion?.faces ?? 'left';
    const flip = (runner.right ? 'right' : 'left') !== faces;
    g.translate(Math.round(wx(runner.x)), Math.round(wy(runner.y) - h));
    if (flip) g.scale(-1, 1);
    g.drawImage(fr.img, fr.sx, fr.sy, fr.sw, fr.sh, Math.round(-w / 2), 0, w, h);
    g.restore();
  }
}
