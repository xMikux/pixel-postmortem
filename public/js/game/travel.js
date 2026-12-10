// @ts-check
// 換場景（門、地圖）。過場動畫是掛鉤：有功能模組實作 transition 就交給它，沒有就用原本的淡出淡入。
/** @import { Ctx } from '../../../types/ctx' */
/** @import { TravelApi } from '../../../types/ui' */
/** @import { TransitionInfo } from '../../../types/feature' */
import { $ } from '../engine/dom.js';
import { inspectKey } from './save.js';

export const FADE_MS = 180;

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

/** @param {Ctx} ctx createGame 的 ctx @returns {TravelApi} */
export function createTravel(ctx) {
  const { game } = ctx;

  /**
   * 走到另一個場景。過場期間 ctx.busy 為 true（不能走、不能調查）。
   * @param {string} sceneId @param {[number, number]} pos 抵達點 @param {() => void} [then] 過場完再做
   */
  async function travel(sceneId, pos, then) {
    if (ctx.busy) return;
    ctx.busy = true;
    const from = game.sceneId;
    let swapped = false;
    const swap = () => {
      if (swapped) return;
      swapped = true;
      ctx.features.emit('onLeaveScene', { sceneId: from, to: sceneId });
      ctx.setScene(sceneId, pos, 'travel');
      ctx.persist();
    };
    /** @type {TransitionInfo} */
    const info = { from, to: sceneId, pos: [...pos], swap };
    await (ctx.features.takeover('transition', info) ?? fadeTransition(ctx, info));
    swap(); // 過場模組忘了呼叫（或出錯）時，照樣換過去
    ctx.busy = false;
    then?.();
    maybeEnterLines();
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

  return { travel, maybeEnterLines };
}
