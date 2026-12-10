// @ts-check
// 粒子引擎（不碰 DOM，亂數與時間從外面傳進來，測試可以直接跑）。
// 兩種粒子：
//   氣氛粒子：每個場景一組，照自己的路徑飄（往上、往下、冒煙、霧、螢火蟲……），另外有一個「被推開的位移」，
//             玩家走過會揚起、靠近會散開、調查時聚過去，之後慢慢回到原本的路徑。
//   特效粒子：走路揚塵、調查閃光、拿到卡這些一次性的，有速度、重力、壽命。
// 數值都在 content/shared/data/fx.json；等級（關、少、標準、多）決定顆數、光暈、拖尾、畫面閃光。
//
// （Task RF6c）這個檔只把各部分接成一個引擎物件，程式在 fx-engine/ 底下：
//   state.js       共享狀態（以前是閉包裡的變數），每個函式的第一個參數 fx
//   schedule.js    排程：換場景、換等級、每一幀走一步
//   pool.js        特效粒子池：放一顆、走一步、上限；落地的小水花
//   levels.js      強度等級：顆數換算、畫面閃光與震動只在等級允許時才有
//   ambient.js     氣氛粒子：設定、路徑、對玩家的反應、推開與聚過來
//   firework.js    煙火
//   steps.js       腳步揚塵、落地、水花
//   cards.js       拿到證據卡
//   effects.js     其他一次性特效：調查、門、重播、過關與失敗、打到東西、彩蛋
//   draw.js        畫氣氛粒子；draw-bursts.js 畫特效粒子、整個畫面的閃光、最上層的粒子

import { gather, push } from './fx-engine/ambient.js';
import { cardFly, cardGet, cardShine } from './fx-engine/cards.js';
import { drawScreen, drawTop } from './fx-engine/draw-bursts.js';
import { draw } from './fx-engine/draw.js';
import {
  doorLocked, doorOpen, doorUnlock, egg, hit, inspect, lost, pop, replayEnd, replayStart, won,
} from './fx-engine/effects.js';
import { flash, shake, shakeOffset } from './fx-engine/levels.js';
import { emit } from './fx-engine/pool.js';
import { setLevel, setScene, update } from './fx-engine/schedule.js';
import { createFxState } from './fx-engine/state.js';
import { arrive, step, water } from './fx-engine/steps.js';

export { ambientLayers, normalizeLayer } from './fx-engine/ambient.js';
export { layerCount } from './fx-engine/levels.js';

/**
 * @param {any} cfg content.fx
 * @param {{ rng?: () => number, motion?: any }} [options]
 */
export function createFxEngine(cfg, options = {}) {
  const fx = createFxState(cfg, options);
  const st = fx.st;

  return {
    state: st,
    /** @param {string | null | undefined} type @param {{ w: number, h: number }} world */
    setScene: (type, world) => setScene(fx, type, world),
    /** @param {string} level */
    setLevel: (level) => setLevel(fx, level),
    /** @param {number} dt @param {number} now @param {{ x: number, y: number, vx: number, vy: number, moving: boolean, stillMs: number } | null} actor */
    update: (dt, now, actor) => update(fx, dt, now, actor),
    /** @param {CanvasRenderingContext2D} g @param {'under' | 'over'} pass @param {{ camX: number, camY: number, viewW: number, viewH: number }} view */
    draw: (g, pass, view) => draw(fx, g, pass, view),
    /** @param {CanvasRenderingContext2D} g @param {number} now */
    drawScreen: (g, now) => drawScreen(fx, g, now),
    /** @param {CanvasRenderingContext2D} g @param {number} dpr @param {number} unit */
    drawTop: (g, dpr, unit) => drawTop(fx, g, dpr, unit),
    /** @param {number} now */
    shakeOffset: (now) => shakeOffset(fx, now),
    /** @param {any} o */
    emit: (o) => emit(fx, o),
    /** @param {number} x @param {number} y @param {number} [radius] @param {number} [strength] */
    push: (x, y, radius, strength) => push(fx, x, y, radius, strength),
    /** @param {number} x @param {number} y @param {number} [ms] @param {number} [radius] @param {number} [ring] */
    gather: (x, y, ms, radius, ring) => gather(fx, x, y, ms, radius, ring),
    /** @param {string} color @param {number} ms @param {number} alpha */
    flash: (color, ms, alpha) => flash(fx, color, ms, alpha),
    /** @param {number} px @param {number} ms */
    shake: (px, ms) => shake(fx, px, ms),
    /** @param {number} x @param {number} y @param {number} dirX @param {number} dirY @param {{ big?: boolean, style?: string }} [o] */
    step: (x, y, dirX, dirY, o) => step(fx, x, y, dirX, dirY, o),
    /** @param {number} x @param {number} y @param {boolean} [talk] */
    inspect: (x, y, talk) => inspect(fx, x, y, talk),
    /** @param {number} x @param {number} y */
    doorOpen: (x, y) => doorOpen(fx, x, y),
    /** @param {number} x @param {number} y */
    doorLocked: (x, y) => doorLocked(fx, x, y),
    /** @param {number} x @param {number} y */
    doorUnlock: (x, y) => doorUnlock(fx, x, y),
    /** @param {number} x @param {number} y */
    arrive: (x, y) => arrive(fx, x, y),
    /** @param {number} x @param {number} y */
    cardGet: (x, y) => cardGet(fx, x, y),
    /** @param {{ left: number, top: number, width: number, height: number }} rect @param {number} unit */
    cardShine: (rect, unit) => cardShine(fx, rect, unit),
    /** @param {[number, number]} from @param {[number, number]} to @param {number} unit */
    cardFly: (from, to, unit) => cardFly(fx, from, to, unit),
    /** @param {number} x @param {number} y */
    replayStart: (x, y) => replayStart(fx, x, y),
    /** @param {number} gx @param {number} gy @param {number} x @param {number} y */
    replayEnd: (gx, gy, x, y) => replayEnd(fx, gx, gy, x, y),
    /** @param {number} x @param {number} y @param {{ camX: number, camY: number, viewW: number }} view */
    won: (x, y, view) => won(fx, x, y, view),
    /** @param {number} x @param {number} y */
    lost: (x, y) => lost(fx, x, y),
    /** @param {number} x @param {number} y */
    hit: (x, y) => hit(fx, x, y),
    /** @param {number} x @param {number} y @param {boolean} [good] */
    pop: (x, y, good) => pop(fx, x, y, good),
    /** @param {number} x @param {number} y */
    egg: (x, y) => egg(fx, x, y),
    /** @param {number} x @param {number} y */
    water: (x, y) => water(fx, x, y),
    /** 現在有幾顆氣氛粒子、幾顆特效粒子。 */
    counts() {
      return {
        ambient: st.layers.reduce((sum, L) => sum + L.parts.length, 0),
        bursts: st.bursts.length,
        tops: st.tops.length,
      };
    },
  };
}
