// @ts-check
import { dist, inRectInclusive, clampToRect } from '../../engine/geom.js';
import { blockers, canStand, isInteractable, nearestInteractable, pickObject } from '../../engine/world.js';

/** @import { Rect, Scene, SceneObject, Vec } from '../../../../types/content' */
/** @typedef {(obj: SceneObject) => number} HeightOf */
/** @typedef {{ w: number, h: number, mask: Uint8Array, at?: Vec }} SpriteMask */

export const KEY_MIN = 0.7;
export const TAP_MIN = 0.9;

/** @param {SceneObject} obj @param {HeightOf} heightOf @returns {Vec} */
export function tapCenter(obj, heightOf) {
  return [obj.x, obj.y - heightOf(obj) / 2];
}

/** @param {Scene} scene @param {Rect} bounds @param {Rect[]} blocks @param {number} [step] */
export function* standingPoints(scene, [left, top, w, h], blocks, step = 2) {
  for (let x = left; x <= left + w; x += step) {
    for (let y = top; y <= top + h; y += step) {
      /** @type {Vec} */
      const pt = [x, y];
      if (canStand(pt, scene, blocks)) yield pt;
    }
  }
}

/**
 * AU1：站得住、在 reach 以內的格點裡，按鍵會選到這個物件的比例。
 * @param {SceneObject} obj @param {SceneObject[]} objects @param {number} reach
 * @param {Iterable<Vec>} stands @param {(pt: Vec) => void} [beforeSample] 模擬跟著玩家移動的物件
 */
export function keyboardShare(obj, objects, reach, stands, beforeSample) {
  let near = 0;
  let mine = 0;
  for (const pt of stands) {
    beforeSample?.(pt);
    if (dist(pt, [obj.x, obj.y]) > reach) continue;
    near++;
    if (nearestInteractable(pt, objects, reach) === obj) mine++;
  }
  return near ? mine / near : null;
}

/** @param {Scene} scene @param {SceneObject} obj @param {SceneObject[]} objects @param {number} reach @param {Rect[]} blocks @param {number} [step] */
export function keyboardShareAt(scene, obj, objects, reach, blocks, step) {
  const left = Math.floor(obj.x - reach);
  const top = Math.floor(obj.y - reach);
  const stands = standingPoints(scene, [left, top, obj.x + reach - left, obj.y + reach - top], blocks, step);
  return keyboardShare(obj, objects, reach, stands);
}

/** @param {SceneObject} obj @param {SceneObject[]} objects @param {number} radius @param {HeightOf} heightOf @param {number} [step] */
export function tapShare(obj, objects, radius, heightOf, step = 1) {
  const [cx, cy] = tapCenter(obj, heightOf);
  let near = 0;
  let mine = 0;
  for (let dx = -radius; dx <= radius; dx += step) {
    for (let dy = -radius; dy <= radius; dy += step) {
      if (Math.hypot(dx, dy) > radius) continue;
      near++;
      if (pickObject([cx + dx, cy + dy], objects, radius, heightOf) === obj) mine++;
    }
  }
  return mine / near;
}

/** @param {SceneObject} a @param {SceneObject} b @param {number} radius @param {HeightOf} heightOf */
export function tapAreasOverlap(a, b, radius, heightOf) {
  const ca = tapCenter(a, heightOf);
  const cb = tapCenter(b, heightOf);
  return dist(ca, cb) < 2 * radius
    || Boolean(a.hitRect && dist(cb, clampToRect(cb, a.hitRect)) <= radius)
    || Boolean(b.hitRect && dist(ca, clampToRect(ca, b.hitRect)) <= radius)
    || Boolean(a.hitRect && b.hitRect && rectContact(a.hitRect, b.hitRect));
}

/** @param {Rect} a @param {Rect} b */
function rectContact(a, b) {
  /** @type {Vec} */
  const corner = [Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  return inRectInclusive(corner, a) && inRectInclusive(corner, b);
}

/** 兩張圖不透明的像素重疊了幾格。 @param {SceneObject} a @param {SceneObject} b @param {(obj: SceneObject) => SpriteMask | null} imageOf */
export function imageOverlap(a, b, imageOf) {
  const ia = imageOf(a);
  const ib = imageOf(b);
  if (!ia || !ib) return 0;
  const [xA, yA] = ia.at ?? [a.x, a.y];
  const [xB, yB] = ib.at ?? [b.x, b.y];
  const ax = Math.round(xA - ia.w / 2);
  const ay = Math.round(yA - ia.h);
  const bx = Math.round(xB - ib.w / 2);
  const by = Math.round(yB - ib.h);
  const x1 = Math.min(ax + ia.w, bx + ib.w);
  const y1 = Math.min(ay + ia.h, by + ib.h);
  let n = 0;
  for (let y = Math.max(ay, by); y < y1; y++) {
    for (let x = Math.max(ax, bx); x < x1; x++) {
      if (ia.mask[(y - ay) * ia.w + x - ax] && ib.mask[(y - by) * ib.w + x - bx]) n++;
    }
  }
  return n;
}

/**
 * 擋路範圍含所有物件，間距與比例只檢查可互動物件。
 * @param {Scene} scene @param {SceneObject[]} objects @param {number} reach @param {number} radius @param {HeightOf} heightOf
 * @param {{ imageOf?: (obj: SceneObject) => SpriteMask | null, tapStep?: number }} [options]
 */
export function inspectSpacing(scene, objects, reach, radius, heightOf, { imageOf, tapStep } = {}) {
  const blocks = blockers({ objects });
  const targets = objects.filter(isInteractable);
  const heights = new Map(targets.map((obj) => [obj, heightOf(obj)]));
  /** @type {HeightOf} */
  const height = (obj) => heights.get(obj) ?? 0;
  return targets.map((obj) => {
    const neighbors = targets.filter((other) => other !== obj).map((other) => ({
      id: other.id,
      gap: dist(tapCenter(obj, height), tapCenter(other, height)),
      overlaps: tapAreasOverlap(obj, other, radius, height),
      pixels: imageOf ? imageOverlap(obj, other, imageOf) : 0,
    })).sort((a, b) => a.gap - b.gap);
    return {
      obj, neighbors,
      key: keyboardShareAt(scene, obj, targets, reach, blocks),
      tap: tapShare(obj, targets, radius, height, tapStep),
    };
  });
}
