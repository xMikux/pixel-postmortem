// @ts-check
// 開發者小房間留在主程式的薄殼（id devroom）。小房間的程式（room.js 與它用到的面板、畫圖、謊言、小龍）進房間前才載
// （features/index.js 的 lazyFeatures）；載到之前，清單裡 devroom 的位置先放這個薄殼，載到之後整個換成 room.js 的模組
// （registry.js 的 replace）。薄殼只做「人不在小房間也要做」的那幾件事，做法跟 room.js 同一份函式：
// - init：標題「關於」裡的捷徑、?seed= 固定亂數。
// - onRenderText：換語言時重寫捷徑的字。
// - onStart：後台門的狀態歸零、補發小房間的成就（吃飽了、幕後花絮）。
// - drawOptions：小龍換上衣櫃的衣服之後，在每個場景都用換裝圖。
// - snapshot：pixelRpg.state 的 devroom 欄位（自動化測試在別的場景也會看）。
// 其他掛鉤（onEnterScene、objects、onInteract、tick、draw、freezes、onLeaveScene、onStop）管的都是小房間裡的狀態，
// 程式還沒載就表示這次沒進過小房間，沒有東西要收，所以薄殼不用有。
// 這個檔與 state.js、about.js、door.js 不能 import 小房間其他的檔（test/unit/lazy-features.test.js 會檢查），不然又會被打包進主程式。
/** @import { Ctx, DrawView, Snapshot } from '../../../../../types/ctx' */
import { defineFeature } from '../../registry.js';
import { $, el, stopKeys } from '../../../engine/dom.js';
import { unlock } from '../achievements.js';
import { seededRng } from '../../../engine/geom.js';
import { asObject } from '../../../engine/util.js';
import { crateTimeline } from './rules/crate.js';
import { crateState } from '../../devroom/progress.js';
import { DRESS_KIND, aboutButton, allEaten, crateLeft, seenCount } from './rules/access.js';
import { enterFromTitle, renderAbout } from './about.js';
import { ABOUT_BTN, ACH, allFlags, checkAll, cratePool, doorFound, doorState, finale, ID, isDragon, lieDefs, room, S, stored } from './state.js';

/**
 * 標題「關於」裡加一顆捷徑（謝幕前是停用的「???」，謝幕後可以直接進房間）。測試與截圖可以用 ?seed= 固定亂數。
 * @param {Ctx} ctx
 */
export function aboutShortcut(ctx) {
  const seed = Number(new URLSearchParams(globalThis.location?.search ?? '').get('seed'));
  if (Number.isFinite(seed) && seed > 0) S.rng = seededRng(seed);
  const body = $('about-body');
  if (body && !$(ABOUT_BTN)) {
    const btn = el('button', 'plain-btn dr-about-btn', '');
    btn.type = 'button';
    btn.addEventListener('click', () => enterFromTitle(ctx));
    btn.id = ABOUT_BTN;
    btn.hidden = true;
    body.after(btn);
  }
  renderAbout(ctx);
}

/**
 * 補發小房間的成就：四隻謊言已經吃完（吃飽了）、規則裡的東西都看過（幕後花絮），但當時的對話或面板沒有正常關掉
 * （例如吃完最後一隻、對話還開著就重新整理）。已經解開的 unlock 會略過，不會重複跳提示。
 * @param {Ctx} ctx @param {Iterable<string>} inspected
 */
export function catchUpUnlocks(ctx, inspected) {
  if (!room(ctx)) return;
  if (allEaten(lieDefs(ctx), stored(ctx).eaten)) unlock(ctx, ACH.fed);
  checkAll(ctx, inspected);
}

/**
 * 開始遊戲（讀檔、繼續、從頭開始）時房間以外的部分：後台門與面板的狀態歸零、重寫「關於」的捷徑、補發成就。
 * 讀檔、繼續：onStart 時 game.inspected 還是上一局的，看存檔的。
 * @param {Ctx} ctx
 */
export function startOutside(ctx) {
  S.door = null;
  S.revealAt = -Infinity;
  S.panel = null;
  stopKeys(S, true);
  renderAbout(ctx);
  catchUpUnlocks(ctx, ctx.getSave()?.inspected ?? []);
}

/**
 * 小龍換上衣櫃的衣服：不管在哪個場景，走路的角色都是 32 px 的換裝版（站立與走路），只有回衣櫃「換回來」才恢復。
 * @param {Ctx} ctx @param {DrawView} opts
 */
export function wearDress(ctx, opts) {
  return isDragon(ctx) && !ctx.replaying() && asObject(ctx.featureData(ID)).dressed === true ? { ...opts, kind: DRESS_KIND } : opts;
}

/** pixelRpg.state 的 devroom 欄位（每個場景都有；房間裡的狀態沒進過房間時是初始值）。 @param {Ctx} ctx @param {Snapshot} snap */
export function roomSnapshot(ctx, snap) {
  if (!room(ctx)) return snap;
  const data = stored(ctx);
  const flags = allFlags(ctx);
  const ids = cratePool(ctx).map((r) => r.id);
  const crate = crateState(data.crate, ids);
  const at = performance.now();
  return {
    ...snap,
    devroom: {
      unlocked: finale(ctx) && doorFound(ctx),
      about: aboutButton(finale(ctx)).disabled ? 'hidden' : 'open',
      guide: S.guideAt !== null,
      door: doorState(ctx),
      dragon: isDragon(ctx),
      panel: S.panel ? { ...S.panel } : null,
      pre: S.pre?.kind ?? null,
      crateAnim: S.crate ? { id: S.crate.id, img: S.crate.img, fresh: S.crate.fresh, phase: crateTimeline(at - S.crate.at, ctx.reduced()).phase } : null,
      crate: { seen: crate.seen.length, left: crateLeft(crate, ids), total: ids.length },
      dressed: data.dressed,
      efina: S.efina ? { x: Math.round(S.efina.x), y: Math.round(S.efina.y), mode: S.efina.mode } : null,
      segment: S.segment,
      seen: seenCount(ctx.game.inspected, flags),
      lies: (S.lies ?? []).map((l) => ({ id: l.lie, x: Math.round(l.x), y: Math.round(l.y), taps: l.taps, bubble: Boolean(l.bubble && at < l.bubble.until) })),
      eaten: data.eaten,
      drawn: data.drawn.length,
      spot: data.spot,
      napping: S.nap.napping,
    },
  };
}

export default defineFeature({
  id: ID,

  /** @param {Ctx} ctx */
  init(ctx) {
    aboutShortcut(ctx);
  },

  /** @param {Ctx} ctx */
  onRenderText(ctx) {
    renderAbout(ctx);
  },

  /** @param {Ctx} ctx */
  onStart(ctx) {
    startOutside(ctx);
  },

  /** @param {Ctx} ctx @param {DrawView} opts */
  drawOptions(ctx, opts) {
    return room(ctx) ? wearDress(ctx, opts) : opts;
  },

  snapshot: roomSnapshot,
});
