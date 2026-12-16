// @ts-check
// 尚未找到的彩蛋提示與跑動小蟲。
/** @import { Content, Ctx, DrawView, Scene, SceneObject } from '../../../../types/ctx' */
import { hashMotion, unit } from '../../engine/motion.js';
import { dist } from '../../engine/geom.js';
import { viewProjector } from '../../engine/render-layout.js';

/**
 * 小蟲這一趟跑哪一塊可走矩形。只有一塊（[x, y, w, h]）就是它；
 * 多塊（[[x, y, w, h], …]）時，從寬度至少是最寬那塊一半的矩形裡，照這一趟的 key 挑一塊（同一趟永遠同一塊）。
 * @param {any} walk @param {string} key @returns {number[] | null}
 */
export function runnerLane(walk, key) {
  if (!Array.isArray(walk) || !walk.length) return null;
  if (!Array.isArray(walk[0])) return walk;
  const rects = walk.filter((r) => Array.isArray(r) && r.length >= 4 && r[2] > 0 && r[3] > 0);
  if (!rects.length) return null;
  const widest = Math.max(...rects.map((r) => r[2]));
  const lanes = rects.filter((r) => r[2] >= widest / 2);
  return lanes[Math.min(lanes.length - 1, Math.floor(unit(key + ':rect') * lanes.length))];
}

/** @param {Pick<Content, 'eggs'>} show @param {Pick<Scene, 'walk'>} scene @param {string} sceneId @param {number} now */
export function runnerAt(show, scene, sceneId, now) {
  const rules = show.eggs?.runner;
  if (!rules?.speed || !rules.everyMs || !scene.walk) return null;
  const key = sceneId + ':' + Math.floor(now / rules.everyMs);
  const lane = runnerLane(scene.walk, key);
  if (!lane) return null;
  const [left, top, width, height] = lane;
  const elapsed = now % rules.everyMs;
  const progress = elapsed * rules.speed / (1000 * width);
  if (progress > 1) return null;
  const right = unit(key + ':direction') < 0.5;
  return { x: left + width * (right ? progress : 1 - progress),
    y: top + height * unit(key + ':lane'), right, sprite: rules.sprite };
}

// 一次閃爍顯示的時間：twinkle 是 6 格、每秒 10 格，整段 600ms；閃爍間隔改短也照樣播完整段
const EGG_PULSE_MS = 600;

/** @param {Pick<Content, 'eggs'>} show @param {{ id: string }} obj @param {number} now @param {boolean} reduced */
export function eggPulse(show, obj, now, reduced) {
  const period = show.eggs?.hintEveryMs;
  if (!period) return null;
  if (reduced) return 0;
  const phase = (now + hashMotion(obj.id) % period) % period;
  return phase < Math.min(EGG_PULSE_MS, period) ? phase : null;
}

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
  // 好幾個長方形的場景：用小蟲這一趟實際跑的那一條（runnerLane，跟 runnerAt 同一個 key）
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
  const { s, x: wx, y: wy } = viewProjector(g, view);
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
