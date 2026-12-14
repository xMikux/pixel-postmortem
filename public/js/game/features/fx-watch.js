// @ts-check
// 特效模組從核心接事件的那幾個函式：收走核心丟出來的灰塵、看重播的物件與結果、看門剛解鎖的那一下。
// 核心沒有這些事件的掛鉤，所以用每幀比對狀態，不改核心與重播模組。狀態放在 fx.js 的 S。
/** @import { Ctx, SceneObject } from '../../../../types/ctx' */
/** @import { FxState } from './fx.js' */
/** @import { createFxEngine } from './fx-engine.js' */
import { objectHeight } from '../../engine/render.js';

const DOOR_CHECK_MS = 300;

/** 物件看起來的中心（世界座標）。 @param {Ctx} ctx @param {SceneObject} obj @returns {[number, number]} */
export function centerOf(ctx, obj) {
  const h = objectHeight(obj, ctx.sprites, ctx.world.spriteScale ?? 1);
  return [obj.x, obj.y - Math.min(h * 0.55, 24)];
}

/** @param {FxState} S @param {Ctx} ctx @param {ReturnType<typeof createFxEngine>} engine @param {{ x: number, y: number }} p */
function drawStepDust(S, ctx, engine, p) {
  const a = S.actor;
  const speed = Math.hypot(a.vx, a.vy);
  const style = ctx.replaying() ? 'ghost' : undefined;
  if (performance.now() - S.sceneAt < 700 && !a.moving) engine.arrive(p.x, p.y);
  else if (a.moving && speed > 1) engine.step(p.x, p.y, a.vx / speed, a.vy / speed, { style });
  else engine.step(p.x, p.y, 0, 0, { style });
}

/**
 * 核心（motion.js）在走路、落地、打到東西時會把灰塵丟進 game.visual.particles；這裡把它們收走，換成自己的特效。
 * @param {FxState} S @param {Ctx} ctx
 */
export function drainCore(S, ctx) {
  const list = ctx.game.visual?.particles;
  if (!list?.length) return;
  const engine = S.engine;
  const [px, py] = ctx.game.player.pos;
  let lastKey = '';
  for (const p of list) {
    const key = `${p.kind}|${p.x}|${p.y}|${p.at}`;
    if (key === lastKey) continue;
    lastKey = key;
    if (!engine) continue;
    const near = Math.abs(p.x - px) < 10 && Math.abs(p.y - py) < 10;
    if (p.kind === 'dust' && near) {
      drawStepDust(S, ctx, engine, p);
    } else if (p.kind === 'dust' || p.kind === 'impact') {
      if (!near && Math.abs(p.y - (py - 8)) > 4) engine.hit(p.x, p.y);
    } else if (p.kind === 'egg') {
      engine.egg(p.x, p.y);
    } else if (p.kind === 'splash') {
      engine.water(p.x, p.y);
    }
  }
  list.length = 0;
}

const REPLAY_FLAGS = ['false|false|', 'false|true|', 'true|false|', 'true|true|'];

/** 重播的物件被打開、試完、翻完時放特效（看狀態有沒有變，不改重播模組）。 @param {FxState} S @param {Ctx} ctx */
export function watchReplay(S, ctx) {
  const engine = S.engine;
  const rp = ctx.game.replay;
  if (!engine) return;
  if (!rp) {
    S.replayStatus = null;
    return;
  }
  const state = rp.state;
  const [px, py] = ctx.game.player.pos;
  S.ghost = [px, py];
  for (const obj of state.objects) {
    const flags = REPLAY_FLAGS[(obj.cleared ? 2 : 0) + (obj.done ? 1 : 0)];
    const result = obj.result ?? '';
    const before = S.replayObjects.get(obj.id);
    if (before?.length === flags.length + result.length && before.startsWith(flags) && before.endsWith(result)) continue;
    S.replayObjects.set(obj.id, flags + result);
    if (before === undefined) continue;
    const [x, y] = centerOf(ctx, obj);
    engine.pop(x, y, obj.result !== 'dead');
  }
  if (S.replayStatus === 'playing' && state.status === 'won') engine.won(px, py, ctx.view());
  if (S.replayStatus === 'playing' && state.status === 'lost') engine.lost(px, py);
  S.replayStatus = state.status;
}

/** 門剛解鎖的那一下（面板與對話都關掉之後才放，免得被擋住）。 @param {FxState} S @param {Ctx} ctx @param {number} now */
export function watchDoors(S, ctx, now) {
  if (now - S.doorAt < DOOR_CHECK_MS || ctx.sheet.isOpen || ctx.dialog.open || ctx.replaying()) return;
  S.doorAt = now;
  for (const obj of ctx.visible) {
    if (!obj.door || obj.door.soon) continue;
    const key = `${ctx.game.sceneId}/${obj.id}`;
    const open = Boolean(ctx.game.doorOpen(obj));
    const before = S.doors.get(key);
    S.doors.set(key, open);
    if (before === false && open) S.engine?.doorUnlock(obj.x, obj.y - 11);
  }
}
