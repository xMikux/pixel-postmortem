// @ts-check
// 廣場先準備中，謝幕後從神域的台階下山才點燈；點燈完成的那一刻，廣場說一次歡迎的話。
/** @import { Ctx, SceneObject } from '../../../../types/ctx' */
/** @import { EnterDialogue, EnterSceneInfo } from '../../../../types/feature' */
/** @import { DrawView } from '../../../../types/ui' */
import { defineFeature } from '../registry.js';
import { inspectKey } from '../save.js';
import { continueKey } from '../travelmap.js';
import { FESTIVAL_LIT, festivalLit, FINALE_FLAG, PLAZA, SANCTUM } from '../festival-state.js';
import {
  drawFestivalNight, fastFrame, LIGHTUP_MS, LIGHTUP_REDUCED_MS, lightupFrame, objectAlpha, SKIP_ARM_MS, SKIP_FAST_MS,
} from './festival-light.js';

const ADMIN = 'festival-admin';
const DURING_LIGHTUP = 'festival-arrival';
const ARRIVAL_FLAG = inspectKey(PLAZA, DURING_LIGHTUP);
// 廣場的進場對話只在點燈完成時說；記在跟其他場景進場對話同一個旗標。
const WELCOME = '__enter';
const PREP_OBJECTS = new Set([ADMIN, 'door-defend', 'door-sanctum']);

let tookShrineDoor = false;
// 點燈完成、還沒說歡迎的話：等剛到廣場的保護時間過了才說，連按的第二下才不會把它關掉
let welcomePending = false;
/** @type {number | null} */
let lightAt = null;
/** @type {(() => void) | null} 點燈期間拿著的 busy 鎖 */
let releaseBusy = null;
// 開始點燈時是不是減少動態；中途切換設定不改這一次的播法
let lightReduced = false;
/** @type {number | null} 開始快轉的時間 */
let fastAt = null;
// 開始快轉時已經播到哪（毫秒）
let fastFrom = 0;
/** @type {AbortController | null} */
let skipInput = null;
/** 給音效看的：這一次（或上一次）點燈的播法。 */
const status = { lighting: false, reduced: false, fast: false, startedAt: 0 };

/** 點燈中、還有最近一次點燈是怎麼播的（減少動態、有沒有快轉）。 */
export function lightupStatus() {
  return status;
}

function reset() {
  releaseBusy?.();
  releaseBusy = null;
  skipInput?.abort();
  skipInput = null;
  lightAt = null;
  fastAt = null;
  fastFrom = 0;
  lightReduced = false;
  status.lighting = false;
  tookShrineDoor = false;
}

/** 點燈開始後播到哪（毫秒）；快轉時剩下的在 SKIP_FAST_MS 內走完。 @param {number} now */
function elapsedAt(now) {
  if (lightAt === null) return -1;
  if (fastAt === null) return now - lightAt;
  const total = lightReduced ? LIGHTUP_REDUCED_MS : LIGHTUP_MS;
  return Math.min(total, fastFrom + (now - fastAt) * (total - fastFrom) / SKIP_FAST_MS);
}

/** 這一刻要畫的點燈畫面。 @param {number} now */
function frameAt(now) {
  if (fastAt === null) return lightupFrame(elapsedAt(now), lightReduced);
  return fastFrame(fastFrom, (now - fastAt) / SKIP_FAST_MS, lightReduced);
}

/** @param {Ctx} ctx */
function finish(ctx) {
  reset();
  ctx.game.inspected.delete(ARRIVAL_FLAG);
  ctx.markInspected(FESTIVAL_LIT);
  ctx.refreshObjects();
  welcomePending = true;
  welcome(ctx);
}

/** 點燈完成後說一次歡迎的話（名牌是場景名），提示條跟著出現。 @param {Ctx} ctx */
function welcome(ctx) {
  if (!welcomePending || ctx.arrivalGuarded?.()) return;
  welcomePending = false;
  ctx.markInspected(WELCOME);
  ctx.say([ctx.t('festival.welcome')], ctx.t(ctx.game.scene.name));
  ctx.showToast(ctx.t('festival.start'));
}

/** @param {Ctx} ctx @param {number} now */
function begin(ctx, now) {
  lightAt = now;
  lightReduced = ctx.reduced();
  Object.assign(status, { lighting: true, reduced: lightReduced, fast: false, startedAt: now });
  releaseBusy ??= ctx.acquireBusy('lightup');
  ctx.held.clear();
  skipInput = new AbortController();
  const options = { capture: true, signal: skipInput.signal };
  // 跳過的那一下一律攔下，不能同時抽籤或關掉對話。開頭一小段只吃掉；之後第一下快轉，快轉中（或減少動態）再一下立刻結束。
  /** @param {Event} event @param {boolean} counts */
  const skip = (event, counts) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    const at = performance.now();
    if (!counts || lightAt === null || at - lightAt < SKIP_ARM_MS) return;
    if (fastAt !== null || lightReduced) { finish(ctx); return; }
    fastFrom = elapsedAt(at);
    fastAt = at;
    status.fast = true;
  };
  globalThis.addEventListener('keydown', (event) => {
    // 按住不放的重複按鍵也吃掉，但不算一下
    if (continueKey(event)) skip(event, true);
    else if (event.repeat && continueKey({ key: event.key })) skip(event, false);
  }, options);
  ctx.canvas.addEventListener('pointerdown', (event) => skip(event, true), options);
}

/** @param {SceneObject[]} list */
export function preparingObjects(list) {
  return list.filter((obj) => PREP_OBJECTS.has(obj.id)).map((obj) => obj.id === ADMIN
    ? { ...obj, verb: 'talk', toy: undefined, lines: ['festival.admin'] }
    : obj);
}

/** @param {Ctx} ctx */
function hasArrived(ctx) {
  return ctx.game.inspected.has(ARRIVAL_FLAG) && ctx.game.inspected.has(FINALE_FLAG);
}

export default defineFeature({
  id: 'festival',
  order: { after: ['plaza', 'eggs', 'devroom', 'devroom-door', 'lies'], before: ['doors'] },
  scenes: {
    onEnterScene: [PLAZA, SANCTUM], onInteract: [PLAZA, SANCTUM],
    objects: [PLAZA], enterDialogue: [PLAZA], tick: [PLAZA], drawOptions: [PLAZA],
  },

  onStart() { reset(); welcomePending = false; },
  onStop() { reset(); welcomePending = false; },

  /** @param {Ctx} ctx @param {SceneObject} obj */
  onInteract(ctx, obj) {
    if (ctx.game.sceneId === SANCTUM && obj.door?.to === PLAZA) {
      tookShrineDoor = true;
    }
    if (ctx.game.sceneId !== PLAZA || festivalLit(ctx.game.inspected) || obj.id !== ADMIN) return false;
    const line = ctx.game.inspected.has(FINALE_FLAG) ? 'festival.returnBySteps' : 'festival.admin';
    ctx.say([ctx.t(line)], ctx.t('stalls.admin.label'));
    return true;
  },

  /** @param {Ctx} ctx @param {EnterSceneInfo} info */
  onEnterScene(ctx, { from, reason }) {
    if (ctx.game.sceneId === PLAZA && reason === 'travel' && from === SANCTUM && tookShrineDoor
      && ctx.game.inspected.has(FINALE_FLAG) && !festivalLit(ctx.game.inspected)) {
      ctx.markInspected(DURING_LIGHTUP);
    }
    tookShrineDoor = false;
  },

  /** @param {Ctx} ctx @param {SceneObject[]} list */
  objects(ctx, list) {
    return festivalLit(ctx.game.inspected) ? list : preparingObjects(list);
  },

  /** 點燈後不再有進場對話（歡迎的話由點燈完成時說，舊存檔不補說）。 @param {Ctx} ctx @param {EnterDialogue} dialogue */
  enterDialogue(ctx, dialogue) {
    if (festivalLit(ctx.game.inspected) || hasArrived(ctx)) return { ...dialogue, lines: [] };
    if (ctx.game.inspected.has(FINALE_FLAG)) return { id: '__enter-festival-ready', lines: ['festival.returnBySteps'] };
    return { id: '__enter-preparing', lines: ['festival.preparing'] };
  },

  /** @param {Ctx} ctx @param {{now: number, frozen: boolean}} info */
  tick(ctx, { now, frozen }) {
    welcome(ctx);
    if (lightAt !== null) {
      if (frameAt(now).done) finish(ctx);
      return;
    }
    if (!frozen && hasArrived(ctx) && !festivalLit(ctx.game.inspected)) begin(ctx, now);
  },

  /** @param {Ctx} ctx @param {DrawView} view */
  drawOptions(ctx, view) {
    if (festivalLit(ctx.game.inspected)) return view;
    const frame = frameAt(view.now);
    // 先只畫淡入的攤位（光圈碰到才浮現），直到點燈結束才把物件加回互動清單和碰撞。
    const objects = [...(view.objects ?? ctx.visible)];
    for (const obj of ctx.game.scene.objects) {
      if (PREP_OBJECTS.has(obj.id)) continue;
      const alpha = objectAlpha(frame, obj);
      if (alpha > 0) objects.push({ ...obj, alpha, hideLabel: true });
    }
    return {
      ...view, objects, bgFxOff: true, focus: lightAt === null ? view.focus : null,
      backgroundLayer: (g, bg, area) => drawFestivalNight(g, bg, area, frame),
    };
  },

  /** @param {Ctx} ctx @param {Record<string, any>} snap */
  snapshot(ctx, snap) {
    const total = lightReduced ? LIGHTUP_REDUCED_MS : LIGHTUP_MS;
    return { ...snap, festival: {
      started: ctx.game.inspected.has(FINALE_FLAG),
      phase: festivalLit(ctx.game.inspected) ? 'lit' : lightAt === null ? 'preparing' : 'lighting',
      // 給自動化測試對時間用（不是存檔）：點燈播到哪（0～1）、是不是在快轉
      progress: lightAt === null ? null : Math.min(1, Math.max(0, elapsedAt(performance.now()) / total)),
      fast: fastAt !== null,
      reduced: lightAt === null ? null : lightReduced,
    } };
  },
});
