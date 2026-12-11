// @ts-check
// 廣場先準備中，謝幕後從神域的台階下山才點燈。
/** @import { Ctx, SceneObject } from '../../../../types/ctx' */
/** @import { EnterDialogue, EnterSceneInfo } from '../../../../types/feature' */
/** @import { DrawView } from '../../../../types/ui' */
import { defineFeature } from '../registry.js';
import { inspectKey } from '../save.js';
import { continueKey } from '../travelmap.js';
import { FESTIVAL_LIT, festivalLit, FINALE_FLAG, PLAZA, SANCTUM } from '../festival-state.js';
import { drawFestivalNight, LIGHTUP_MS, stallBrightness } from './festival-light.js';

const ADMIN = 'festival-admin';
const DURING_LIGHTUP = 'festival-arrival';
const ARRIVAL_FLAG = inspectKey(PLAZA, DURING_LIGHTUP);
const PREP_OBJECTS = new Set([ADMIN, 'door-defend', 'door-sanctum']);

let tookShrineDoor = false;
/** @type {number | null} */
let lightAt = null;
/** @type {AbortController | null} */
let skipInput = null;

/** @param {Ctx} ctx */
function reset(ctx) {
  if (lightAt !== null) ctx.busy = false;
  skipInput?.abort();
  skipInput = null;
  lightAt = null;
  tookShrineDoor = false;
}

/** @param {Ctx} ctx */
function finish(ctx) {
  reset(ctx);
  ctx.game.inspected.delete(ARRIVAL_FLAG);
  ctx.markInspected(FESTIVAL_LIT);
  ctx.refreshObjects();
  ctx.showToast(ctx.t('festival.start'));
}

/** @param {Ctx} ctx @param {number} now */
function begin(ctx, now) {
  if (ctx.reduced()) { finish(ctx); return; }
  lightAt = now;
  ctx.busy = true;
  ctx.held.clear();
  skipInput = new AbortController();
  const options = { capture: true, signal: skipInput.signal };
  /** @param {Event} event */
  const skip = (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    finish(ctx);
  };
  globalThis.addEventListener('keydown', (event) => {
    if (continueKey(event)) skip(event);
  }, options);
  ctx.canvas.addEventListener('pointerdown', skip, options);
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

  onStart: reset,
  onStop: reset,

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

  /** @param {Ctx} ctx @param {EnterDialogue} dialogue */
  enterDialogue(ctx, dialogue) {
    if (festivalLit(ctx.game.inspected)) return dialogue;
    if (hasArrived(ctx)) return { ...dialogue, lines: [] };
    if (ctx.game.inspected.has(FINALE_FLAG)) return { id: '__enter-festival-ready', lines: ['festival.returnBySteps'] };
    return { id: '__enter-preparing', lines: ['festival.preparing'] };
  },

  /** @param {Ctx} ctx @param {{now: number, frozen: boolean}} info */
  tick(ctx, { now, frozen }) {
    if (lightAt !== null) {
      if (now - lightAt >= LIGHTUP_MS || ctx.reduced()) finish(ctx);
      return;
    }
    if (!frozen && hasArrived(ctx) && !festivalLit(ctx.game.inspected)) begin(ctx, now);
  },

  /** @param {Ctx} ctx @param {DrawView} view */
  drawOptions(ctx, view) {
    if (festivalLit(ctx.game.inspected)) return view;
    const elapsed = lightAt === null ? -1 : view.now - lightAt;
    const alpha = stallBrightness(elapsed);
    // 先只畫淡入的攤位，直到點燈結束才把物件加回互動清單和碰撞。
    const objects = [...(view.objects ?? ctx.visible)];
    if (alpha > 0) {
      objects.push(...ctx.game.scene.objects.filter((obj) => !PREP_OBJECTS.has(obj.id))
        .map((obj) => ({ ...obj, alpha, hideLabel: true })));
    }
    return {
      ...view, objects, bgFxOff: true, focus: lightAt === null ? view.focus : null,
      backgroundLayer: (g, bg, area) => drawFestivalNight(g, bg, area, elapsed),
    };
  },

  /** @param {Ctx} ctx @param {Record<string, any>} snap */
  snapshot(ctx, snap) {
    return { ...snap, festival: {
      started: ctx.game.inspected.has(FINALE_FLAG),
      phase: festivalLit(ctx.game.inspected) ? 'lit' : lightAt === null ? 'preparing' : 'lighting',
    } };
  },
});
