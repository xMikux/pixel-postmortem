// @ts-check
// 換場景（門、地圖）。過場動畫是掛鉤：有功能模組實作 transition 就交給它，沒有就用原本的淡出淡入。
/** @import { Ctx } from '../../../types/ctx' */
/** @import { TravelApi } from '../../../types/ui' */
/** @import { TransitionInfo } from '../../../types/feature' */
import { $ } from '../engine/dom.js';
import { prepareBackgroundEffectsSoon } from '../engine/background-effects.js';
import { inspectKey } from './save.js';

export const FADE_MS = 180;
/** 換完場景後多久內、角色還沒動過時不接受調查（連按兩下的第二下不該在新場景抽籤或進門）。 */
export const ARRIVAL_GUARD_MS = 1000;

/**
 * 剛到新場景、還沒移動過：不接受調查。
 * @param {{ at: number, pos: [number, number] } | null} arrival 最近一次換場景完成的時間與落腳點
 * @param {number} now @param {readonly number[]} pos 角色現在的位置
 */
export function arrivalGuarded(arrival, now, pos) {
  if (!arrival || now - arrival.at >= ARRIVAL_GUARD_MS) return false;
  return pos[0] === arrival.pos[0] && pos[1] === arrival.pos[1];
}

/** @param {number} ms */
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * 預設的過場：畫面淡出 → 換場景 → 淡入。
 * @param {Ctx} ctx
 * @param {{ swap: () => void }} info
 */
export async function fadeTransition(ctx, { swap }) {
  const fade = $('fade');
  fade.classList.add('is-on');
  await wait(ctx.reduced() ? 0 : FADE_MS);
  swap();
  fade.classList.remove('is-on');
  await wait(ctx.reduced() ? 0 : FADE_MS);
}

/**
 * 過場一開始就在背景分批準備目的地的背景光效遮罩，進房首幀不必再讀像素。
 * 沒準備完也沒關係：畫的時候會在每幀的預算內補上。
 * @param {Ctx} ctx @param {string} sceneId
 */
export function prepareArrival(ctx, sceneId) {
  const scene = ctx.content?.scenes?.[sceneId];
  if (!scene?.bgFx?.length || !scene.bg || ctx.reduced()) return;
  const bg = ctx.sprites?.frame?.(scene.bg, performance.now());
  prepareBackgroundEffectsSoon(scene.bgFx, bg, ctx.layout?.whole === false ? 'pulse' : 'whole');
}

/** @param {Ctx} ctx createGame 的 ctx @returns {TravelApi} */
export function createTravel(ctx) {
  const { game } = ctx;
  /** @type {{ at: number, pos: [number, number] } | null} */
  let arrival = null;

  /**
   * 走到另一個場景。過場期間 ctx.busy 為 true（不能走、不能調查）。
   * 哪一步出錯都只印到主控台：一定換過去、放開 busy，回傳的 Promise 不會 reject（呼叫端不用 await 也不用 .catch）。
   * @param {string} sceneId @param {[number, number]} pos 抵達點 @param {() => void} [then] 過場完再做
   */
  async function travel(sceneId, pos, then) {
    if (ctx.busy) return;
    if (ctx.features.claim('leaveScene', { sceneId: game.sceneId, to: sceneId })) return; // 有模組不讓走：留在原地
    ctx.busy = true;
    const from = game.sceneId;
    let swapped = false;
    // 只換一次；換的途中出錯也算換過了（不再重試），錯誤印出來，不往外丟，過場的淡入照樣做完
    const swap = () => {
      if (swapped) return;
      swapped = true;
      try {
        ctx.features.emit('onLeaveScene', { sceneId: from, to: sceneId });
        ctx.setScene(sceneId, pos, 'travel');
        ctx.persist();
      } catch (error) {
        console.error(error);
      }
    };
    try {
      prepareArrival(ctx, sceneId);
      /** @type {TransitionInfo} */
      const info = { from, to: sceneId, pos: [...pos], swap };
      await (ctx.features.takeover('transition', info) ?? fadeTransition(ctx, info));
    } catch (error) {
      console.error(error);
      document.getElementById('fade')?.classList.remove('is-on'); // 預設過場在淡出時出錯：別讓畫面停在全黑
    } finally {
      swap(); // 過場模組忘了呼叫（或出錯）時，照樣換過去
      ctx.busy = false;
    }
    try {
      const at = game.player?.pos;
      arrival = at ? { at: performance.now(), pos: [at[0], at[1]] } : null;
      then?.();
      maybeEnterLines();
    } catch (error) {
      console.error(error);
    }
  }

  /** 第一次走進有 enterLines 的場景（後巷）說一段話。 */
  function maybeEnterLines() {
    const { id, lines } = ctx.features.pipe('enterDialogue', { id: '__enter', lines: game.scene.enterLines ?? [] });
    const key = inspectKey(game.sceneId, id);
    if (!lines?.length || game.inspected.has(key) || ctx.dialog.open) return;
    game.inspected.add(key);
    ctx.persist();
    ctx.dialog.show({ speaker: ctx.t(game.scene.name), portrait: null, lines: lines.map((/** @type {string} */ k) => ctx.t(k)) }, performance.now());
  }

  return {
    travel,
    maybeEnterLines,
    arrivalGuarded: (now = performance.now()) => Boolean(game.player) && arrivalGuarded(arrival, now, game.player.pos),
  };
}
