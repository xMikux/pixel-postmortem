// @ts-check
// 特效引擎測試共用：場景大小、離得很遠的玩家、只數畫了幾次的假畫布、建引擎、逐幀跑。
import { createFxEngine } from '../../public/js/game/features/fx-engine.js';
import { seededRng } from '../../public/js/game/features/replay/rules.js';
import { content } from './content.js';
import { strictFakeCanvas } from './fake-canvas.js';

export const fx = content.fx;
export const WORLD = { w: content.world.w, h: content.world.h };
export const VIEW = { camX: 0, camY: 0, viewW: WORLD.w, viewH: WORLD.h };
export const FAR = { x: -999, y: -999, vx: 0, vy: 0, moving: false, stillMs: 0 };

/** 只數畫了幾次（fillRect、stroke）的嚴格假畫布：用到沒列出的方法會拋錯。 */
export const fakeCanvas = (width = 1280, height = 720) => strictFakeCanvas({ width, height, count: ['fillRect', 'stroke'] }).g;

export function engine(level = 'std', type = 'motes', seed = 7) {
  const e = createFxEngine(fx, { rng: seededRng(seed), motion: content.motion });
  e.setLevel(level);
  e.setScene(type, WORLD);
  return e;
}

/**
 * 跑 seconds 秒（預設每秒 60 幀）。actor 可以是固定的玩家，或依時間給玩家的函式。
 * @param {ReturnType<typeof engine>} e @param {number} seconds
 * @param {typeof FAR | ((now: number) => typeof FAR)} [actor] @param {number} [from] @param {number} [fps]
 */
export function run(e, seconds, actor = FAR, from = 0, fps = 60) {
  let now = from;
  for (let i = 0; i < Math.round(seconds * fps); i++) {
    now += 1000 / fps;
    e.update(1 / fps, now, typeof actor === 'function' ? actor(now) : actor);
  }
  return now;
}
