// @ts-check
import { dist, inRectInclusive } from '../../engine/geom.js';
import { COLORS } from '../../engine/palette.js';
import { grayImage, LABEL_OFFSET_Y, objectHeight, paintTag, tagBox } from '../../engine/render.js';
import { footprint, isInteractable, walkRects } from '../../engine/world.js';
import { tapCenter } from './spacing.js';

/** @import { Rect, Scene, SceneObject, Vec, WorldConfig } from '../../../../types/content' */
/** @import { Sprites, Translate } from '../../../../types/ui' */
/** @import { Handle } from './model.js' */
/** @import { SpriteMask } from './spacing.js' */

export const ink = { center: '#fff3ce', radius: '#73eff7', hit: '#d7a4ff', foot: '#ffae7e', walk: '#96e8a3', label: '#ffd782', fail: '#ff666f' };

/** @param {SceneObject} obj */
function spriteKey(obj) {
  return obj.sprite && obj.sprite !== 'none' ? obj.sprite : obj.markSprite;
}

/** @param {Sprites} sprites @param {number} scale */
export function spriteMasks(sprites, scale) {
  const canvas = document.createElement('canvas');
  const g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d', { willReadFrequently: true }));
  /** @type {Map<string, SpriteMask | null>} */
  const masks = new Map();
  return (/** @type {SceneObject} */ obj) => {
    const key = obj.prop?.sprite ?? spriteKey(obj);
    if (!key || key === 'egg-spot' || obj.hidden || obj.alpha === 0) return null;
    if (!masks.has(key)) {
      const frame = sprites.frame(key, 0);
      if (!frame) { masks.set(key, null); return null; }
      const w = Math.max(1, Math.round(frame.sw * scale));
      const h = Math.max(1, Math.round(frame.sh * scale));
      canvas.width = w;
      canvas.height = h;
      g.imageSmoothingEnabled = false;
      g.drawImage(frame.img, frame.sx, frame.sy, frame.sw, frame.sh, 0, 0, w, h);
      const rgba = g.getImageData(0, 0, w, h).data;
      const mask = Uint8Array.from({ length: w * h }, (_, i) => Number(rgba[i * 4 + 3] > 0));
      masks.set(key, { w, h, mask });
    }
    const mask = masks.get(key) ?? null;
    return mask && obj.prop ? { ...mask, at: obj.prop.at } : mask;
  };
}

/** @param {HTMLCanvasElement} canvas @param {WorldConfig} world @param {Sprites} sprites @param {Translate} t */
export function createStage(canvas, world, sprites, t) {
  canvas.width = world.w;
  canvas.height = world.h;
  const g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  const scale = world.spriteScale ?? 1;
  const fontSize = Math.max(8, world.labelPx ?? 8);
  const heightOf = (/** @type {SceneObject} */ obj) => objectHeight(obj, sprites, scale);
  const imageOf = spriteMasks(sprites, scale);
  /** @type {{ obj: SceneObject, rect: Rect }[]} */
  let labels = [];

  /** @param {string | undefined} key @param {number} x @param {number} y @param {SceneObject} [obj] */
  function drawSprite(key, x, y, obj) {
    const frame = key && sprites.frame(key, 0);
    if (!frame) return;
    const w = Math.round(frame.sw * scale);
    const h = Math.round(frame.sh * scale);
    g.globalAlpha = obj?.alpha ?? 1;
    g.drawImage(obj?.gray ? grayImage(frame.img) : frame.img, frame.sx, frame.sy, frame.sw, frame.sh,
      Math.round(x - w / 2), Math.round(y - h), w, h);
    g.globalAlpha = 1;
  }

  /** @param {Rect} rect @param {string} color @param {number[]} [dash] @param {string} [fill] */
  function outline(rect, color, dash = [], fill) {
    if (fill) { g.fillStyle = fill; g.fillRect(...rect); }
    g.strokeStyle = color;
    g.setLineDash(dash);
    g.strokeRect(...rect);
    g.setLineDash([]);
  }

  /** @param {SceneObject} obj @param {boolean} active @param {boolean} invalid */
  function geometry(obj, active, invalid) {
    const [cx, cy] = tapCenter(obj, heightOf);
    const emphasis = invalid ? ink.fail : active ? ink.label : null;
    g.lineWidth = active ? 1.5 : 1;
    if (isInteractable(obj)) {
      g.beginPath();
      g.arc(cx, cy, world.tapRadius, 0, Math.PI * 2);
      g.strokeStyle = emphasis ?? 'rgba(115,239,247,.65)';
      g.stroke();
    }
    if (obj.hitRect) outline(obj.hitRect, invalid ? ink.fail : ink.hit, [4, 2], 'rgba(215,164,255,.12)');
    const foot = footprint(obj);
    if (foot) outline(foot, ink.foot, [2, 2], 'rgba(255,174,126,.18)');
    g.fillStyle = COLORS.ink;
    g.fillRect(cx - 3, cy - 3, 6, 6);
    g.fillStyle = emphasis ?? ink.center;
    g.fillRect(cx - 2, cy - 2, 4, 4);
    if (active) {
      g.strokeStyle = ink.center;
      g.beginPath();
      g.moveTo(obj.x - 4, obj.y);
      g.lineTo(obj.x + 4, obj.y);
      g.stroke();
    }
    g.lineWidth = 1;
  }

  /** @param {Scene} scene @param {SceneObject[]} objects @param {SceneObject | null} selected @param {Handle} handle @param {Set<string>} invalid */
  function draw(scene, objects, selected, handle, invalid) {
    g.imageSmoothingEnabled = false;
    const bg = sprites.frame(scene.bg, 0);
    g.fillStyle = COLORS.slate;
    g.fillRect(0, 0, world.w, world.h);
    if (bg) g.drawImage(bg.img, bg.sx, bg.sy, bg.sw, bg.sh, 0, 0, world.w, world.h);
    for (const rect of walkRects(scene)) outline(rect, ink.walk, [4, 3], 'rgba(150,232,163,.12)');
    const sorted = [...objects].sort((a, b) => a.y - b.y);
    for (const obj of sorted) {
      if (obj.hidden) continue;
      drawSprite(spriteKey(obj), obj.x, obj.y, obj);
      if (obj.prop) drawSprite(obj.prop.sprite, ...obj.prop.at);
    }
    const inOrder = selected ? [...sorted.filter((obj) => obj !== selected), selected] : sorted;
    for (const obj of inOrder) geometry(obj, obj === selected, invalid.has(obj.id));
    labels = [];
    for (const obj of inOrder) {
      if (!obj.label) continue;
      const text = t(obj.label);
      const [dx, dy] = obj.labelOffset ?? [0, 0];
      const box = tagBox(g, text, obj.x + dx, obj.y + LABEL_OFFSET_Y + dy, fontSize, 1);
      const active = obj === selected && handle === 'label';
      paintTag(g, text, box, active ? { bg: ink.label, fg: COLORS.ink } : undefined);
      /** @type {Rect} */
      const rect = [box.x, box.y, box.w, box.h];
      outline(rect, invalid.has(obj.id) ? ink.fail : active ? ink.label : 'rgba(255,215,130,.7)');
      labels.push({ obj, rect });
    }
  }

  /** @param {Vec} pt @param {SceneObject[]} objects @returns {{ obj: SceneObject, handle: Handle } | null} */
  function hit(pt, objects) {
    const byDistance = objects.map((obj) => ({ obj, gap: dist(pt, tapCenter(obj, heightOf)) })).sort((a, b) => a.gap - b.gap);
    const center = byDistance[0];
    if (center && center.gap <= 4) return { obj: center.obj, handle: 'position' };
    const label = labels.findLast(({ rect }) => inRectInclusive(pt, rect));
    if (label) return { obj: label.obj, handle: 'label' };
    const target = byDistance.find(({ obj, gap }) => gap <= world.tapRadius || (obj.hitRect && inRectInclusive(pt, obj.hitRect)));
    return target ? { obj: target.obj, handle: 'position' } : null;
  }

  return { draw, hit, heightOf, imageOf };
}
