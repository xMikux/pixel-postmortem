// @ts-check
// 粒子引擎的共享狀態（Task RF6c 從 fx-engine.js 的閉包拆出來）。
// 引擎的每個函式都收第一個參數 fx：設定、亂數、這一份引擎的狀態 st 都在裡面，不再靠閉包共用。

/**
 * 一顆特效粒子（emit 放的）。
 * @typedef {{ shape: string, x: number, y: number, vx: number, vy: number, g: number, drag: number, life: number, age: number,
 *   delay: number, size: number, size1: number | null, color: string, alpha: number, add: boolean, over: boolean, flat: number,
 *   spin: number, path: any, [key: string]: any }} Burst
 */

/**
 * 引擎的狀態（engine.state 就是這個物件，fx.js 與測試會直接讀）。
 * @typedef {{
 *   level: string, lv: any, type: string | null, world: { w: number, h: number },
 *   layers: any[], bursts: Burst[], tops: Burst[], gathers: any[], impulses: any[], flashes: any[],
 *   shake: { at: number, ms: number, px: number } | null,
 *   rewind: { at: number, ms: number } | null,
 *   shadow: string | null,
 *   cam: { x: number, y: number, w: number, h: number } | null,
 *   now: number,
 *   actor: { x: number, y: number, vx: number, vy: number, moving: boolean, stillMs: number },
 * }} FxSt
 */

/**
 * 傳給每個函式的引擎本體。
 * @typedef {{ cfg: any, rng: () => number, motion: any, R: any, colors: any, st: FxSt }} Fx
 */

/**
 * @param {any} cfg content.fx
 * @param {{ rng?: () => number, motion?: any }} [options]
 * @returns {Fx}
 */
export function createFxState(cfg, options = {}) {
  /** @type {FxSt} */
  const st = {
    level: 'std',
    lv: cfg.levels.std,
    type: null,
    world: { w: 640, h: 360 },
    layers: [],
    bursts: [],
    /** 畫在整個視窗最上層（面板之上）的粒子，座標是 CSS px */
    tops: [],
    gathers: [],
    impulses: [],
    flashes: [],
    shake: null,
    rewind: null,
    /** 這個場景的地板很亮時，特效粒子要加的影子顏色 */
    shadow: null,
    /** 最後一次畫的鏡頭範圍（世界座標），只在這裡面才生額外的小粒子 */
    cam: null,
    now: 0,
    actor: { x: -999, y: -999, vx: 0, vy: 0, moving: false, stillMs: 0 },
  };
  return {
    cfg,
    rng: options.rng ?? Math.random,
    motion: options.motion ?? null,
    R: cfg.react,
    colors: cfg.colors,
    st,
  };
}
