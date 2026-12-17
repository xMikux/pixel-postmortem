// @ts-check
// 開發者小房間：標題「關於」裡的捷徑。
/** @import { Ctx } from '../../../../../types/ctx' */
import { $ } from '../../../engine/dom.js';
import { DOOR_FOUND, SCENE } from '../../devroom/progress.js';
import { aboutButton, enterFromAbout } from './rules/access.js';
import { ABOUT_BTN, finale } from './state.js';

/**
 * 「關於」裡的捷徑：謝幕之前一直看得到一顆停用的「???」，不透露房間名稱；
 * 到過祭典廣場的謝幕之後，就算沒找到石板也能按。
 * @param {Ctx} ctx
 */
export function renderAbout(ctx) {
  if (typeof document === 'undefined') return;
  const btn = /** @type {HTMLButtonElement | null} */ ($(ABOUT_BTN));
  if (!btn) return;
  const state = aboutButton(finale(ctx));
  btn.textContent = ctx.t(state.label);
  btn.hidden = false;
  btn.disabled = state.disabled;
  btn.setAttribute('aria-disabled', String(state.disabled));
  btn.dataset.state = state.disabled ? 'hidden' : 'open';
}

/**
 * 從標題直接進小房間：把存檔的位置改到房間門口、記下「找到後台門」（之後回祭典廣場，門自己就在，不用再找石板），然後按「繼續」。
 * 把入口存檔交給 persist，讓繼續遊戲時從指定的位置開始。
 * @param {Ctx & { persist: (ext?: Record<string, unknown>, entry?: ReturnType<Ctx['getSave']>) => boolean }} ctx
 */
export function enterFromTitle(ctx) {
  if (!finale(ctx)) return;
  const scene = ctx.content.scenes[SCENE];
  ctx.persist(undefined, enterFromAbout(ctx.getSave(), /** @type {[number, number]} */ (scene.entry))); // devroom.json 有寫 entry
  ctx.game?.inspected?.add?.(DOOR_FOUND);
  $('btn-about-back')?.click();
  $('btn-continue')?.click();
}
