// @ts-check
// 功能模組：祭典開始（Task FX17，RV1 R3）。
// 謝幕之前，祭典廣場只突顯主線：場景檔裡標了 `lateLabel: true` 的玩具、攤位不畫標籤（物件照樣在，走近仍可以調查、
// 焦點箭頭與下方動作列的名字照常）。神域謝幕時提示祭典開始，回廣場後就看得到全部標籤。
// 舊存檔已經謝幕的，一進廣場就是全亮。標籤藏起來用核心 render.js 的 `hideLabel`。字在 i18n 的 festival 命名空間。
/** @import { Ctx, SceneObject, Snapshot } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { registerToastBlocker } from './achievements.js';
import { FINALE_FLAG, PLAZA, SANCTUM } from './plaza.js';

export { FINALE_FLAG } from './plaza.js';

export const FESTIVAL = 'festival';

// ── 純函式 ──

/** 祭典開始了沒（謝幕過了）。 @param {Iterable<string> | null | undefined} inspected */
export function festivalStarted(inspected) {
  return new Set(inspected ?? []).has(FINALE_FLAG);
}

/**
 * 這一刻的物件清單：謝幕前把 `lateLabel` 的標籤藏起來（hideLabel），之後原樣。不改傳進來的物件。
 * @param {SceneObject[]} list @param {boolean} started
 */
export function withLateLabels(list, started) {
  if (started) return list;
  return list.map((obj) => (obj?.lateLabel && obj.label ? { ...obj, hideLabel: true } : obj));
}

/** 現在藏著標籤的物件 id。 @param {SceneObject[]} list */
export const hiddenLabels = (list) => list.filter((obj) => obj?.hideLabel).map((obj) => obj.id);

// ── 模組狀態 ──

/** 上一幀看到的「祭典開始了沒」；null＝還沒看過（剛進遊戲，不算「剛開始」）。 @type {boolean | null} */
let seen = null;

// 謝幕旗標剛記下、tick 還沒跳「祭典開始了！」的那一刻，成就提示（解開成就：謝幕）先等，免得蓋在這條提示條上（Task FX24）
/** @param {Ctx} ctx */
const inEpilogue = (ctx) => ctx.game.sceneId === PLAZA || ctx.game.sceneId === SANCTUM;
registerToastBlocker((ctx) => seen !== null && inEpilogue(ctx) && festivalStarted(ctx.game.inspected) !== seen);

export default defineFeature({
  id: FESTIVAL,
  order: { after: ['plaza', 'devroom'] }, // objects 看得到它們給的物件
  scenes: { objects: [PLAZA] },

  /** @param {Ctx} ctx */
  onStart(ctx) {
    seen = festivalStarted(ctx.getSave().inspected);
  },

  /** @param {Ctx} ctx @param {SceneObject[]} list */
  objects(ctx, list) {
    if (ctx.replaying?.()) return list;
    return withLateLabels(list, festivalStarted(ctx.game.inspected));
  },

  /** 謝幕剛記下來：重算物件（標籤亮起來）＋提示一句。 @param {Ctx} ctx */
  tick(ctx) {
    const now = festivalStarted(ctx.game.inspected);
    if (seen === null) seen = now;
    if (now === seen) return;
    seen = now;
    if (!now || !inEpilogue(ctx)) return;
    if (ctx.game.sceneId === PLAZA) ctx.refreshObjects();
    ctx.showToast?.(ctx.t('festival.start'));
  },

  /** 自動化測試用。 @param {Ctx} ctx @param {Snapshot} snap */
  snapshot(ctx, snap) {
    return {
      ...snap,
      [FESTIVAL]: { started: festivalStarted(ctx.game.inspected), hidden: ctx.game.sceneId === PLAZA ? hiddenLabels(ctx.visible ?? []) : [] },
    };
  },
});
