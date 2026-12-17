// @ts-check
// 手機直式的兩個小調整。
// 1. 直式手機上方資訊列放不下「點地板走路，點東西調查」（#tip 在窄螢幕藏起來）。
//    第一次進大廳、對話與面板都關掉之後，跳一次 toast（字沿用 core 的 ui.hintTouch，中英都有）。
//    跳過就記在存檔 ext.mobilehints.touchHint，之後不再跳；「從頭開始」清掉 ext，新的一輪會再跳一次。
// 2. 直式手機重播時，HUD 只留一行（標題＋倒數＋離開），目標搬到下方動作列（#dock-goal，取代面對的物件名稱）。
//    #app 加上 has-replay-hud，版面規則在 css/mobilehints.css（進遊戲前載好：index.html 的標記 data-when="game"）；寬螢幕（is-whole）與手機橫放（is-compact）不變。
// 「手機直式」＝觸控裝置（pointer: coarse）、縮放是鏡頭跟著角色（layout.whole 是 false）、不是橫放的併列（compact）。
/** @import { Ctx } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { $, coarse } from '../../engine/dom.js';
import { asObject } from '../../engine/util.js';

const ID = 'mobilehints';
export const HINT_KEY = 'ui.hintTouch';
export const HINT_SCENE = 'lobby';
export const REPLAY_CLASS = 'has-replay-hud';

/**
 * 是不是手機直式（純函式）。
 * @param {{ whole?: boolean, compact?: boolean } | null | undefined} layout @param {boolean} touch @param {number} w @param {number} h
 */
export function isPhonePortrait(layout, touch, w, h) {
  return Boolean(touch && layout && !layout.whole && !layout.compact && h > w);
}

/**
 * 這一幀要不要跳操作提示（純函式）。
 * @param {{ pending: boolean, shown: boolean, portrait: boolean, sceneId: string, blocked: boolean }} s
 */
export function shouldShowHint({ pending, shown, portrait, sceneId, blocked }) {
  return pending && !shown && portrait && sceneId === HINT_SCENE && !blocked;
}

let pending = false;
let lastGoal = '';
let replayHudOn = false;

function clearReplayHud() {
  if (!replayHudOn) return;
  $('app')?.classList.remove(REPLAY_CLASS);
  const goal = $('dock-goal');
  if (goal) goal.textContent = '';
  lastGoal = '';
  replayHudOn = false;
}

/** @param {Ctx} ctx */
function portrait(ctx) {
  return isPhonePortrait(ctx.layout, coarse(), globalThis.innerWidth ?? 0, globalThis.innerHeight ?? 0);
}

/** @param {Ctx} ctx */
function hintShown(ctx) {
  return Boolean(asObject(ctx.featureData?.(ID)).touchHint);
}

export default defineFeature({
  id: ID,
  scenes: { tick: [HINT_SCENE] },
  order: { after: ['replay'] }, // drawOverlay 抄 replay 剛寫好的目標

  init() {
    const doc = globalThis.document;
    if (!doc) return;
    const focus = doc.getElementById('dock-focus');
    if (focus && !doc.getElementById('dock-goal')) {
      const goal = doc.createElement('span');
      goal.id = 'dock-goal';
      goal.setAttribute('aria-hidden', 'true'); // 同一句在 #hud-goal 裡已經有了
      focus.after(goal);
    }
  },

  onStart() {
    pending = false;
    clearReplayHud();
  },

  onStop: clearReplayHud,

  onLeaveScene() {
    pending = false;
    clearReplayHud();
  },

  /** @param {Ctx} ctx @param {{ sceneId: string, reason: string }} info */
  onEnterScene(ctx, { sceneId, reason }) {
    if (reason === 'replay-end') clearReplayHud();
    if (sceneId === HINT_SCENE && (reason === 'start' || reason === 'travel') && !hintShown(ctx)) pending = true;
  },

  /** @param {Ctx} ctx */
  tick(ctx) {
    if (!pending) return;
    const blocked = Boolean(ctx.busy || ctx.dialog?.open || ctx.sheet?.isOpen || ctx.game?.replay);
    if (!shouldShowHint({ pending, shown: hintShown(ctx), portrait: portrait(ctx), sceneId: ctx.game?.sceneId ?? '', blocked })) return;
    pending = false;
    ctx.showToast?.(ctx.t(HINT_KEY));
    ctx.setFeatureData?.(ID, { ...asObject(ctx.featureData?.(ID)), touchHint: true });
  },

  /** 每一幀：重播 HUD 開著時，#app 加 has-replay-hud，目標抄到 #dock-goal（有變才改 DOM）。 @param {Ctx} ctx */
  drawOverlay(ctx) {
    if (!ctx.game?.replay) return;
    const hud = $('replay-hud');
    if (!hud) return;
    if (hud.hidden) return clearReplayHud();
    if (!replayHudOn) {
      $('app')?.classList.add(REPLAY_CLASS);
      replayHudOn = true;
    }
    const text = $('hud-goal')?.textContent ?? '';
    if (text !== lastGoal) {
      lastGoal = text;
      const goal = $('dock-goal');
      if (goal) goal.textContent = text;
    }
  },
});
