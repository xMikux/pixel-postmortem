// @ts-check
import { clampToRect } from '../../engine/geom.js';
import { LABEL_OFFSET_Y } from '../../engine/render.js';

/** @import { Scene, SceneObject, Vec, WorldConfig } from '../../../../types/content' */
/** @typedef {'objects' | 'replay'} Layer */
/** @typedef {'position' | 'label'} Handle */
/** @typedef {{ id: string, x?: number, y?: number, labelOffset?: Vec }} ObjectPatch */

/** @param {string} room */
export const roomFile = (room) => `content/rooms/${room}/scene.json`;

/** @param {Scene} scene @param {Layer} layer */
export const objectsIn = (scene, layer) => layer === 'replay' ? scene.replay?.objects ?? [] : scene.objects;

/** @param {SceneObject} obj @param {Handle} handle @returns {Vec} */
export function handlePosition(obj, handle) {
  const [dx, dy] = obj.labelOffset ?? [0, 0];
  return handle === 'label' ? [dx, dy] : [obj.x, obj.y];
}

/** @param {SceneObject} obj @param {Handle} handle @param {Vec} start @param {Vec} delta @param {Pick<WorldConfig, 'w' | 'h'>} world */
export function moveHandle(obj, handle, [x, y], [dx, dy], world) {
  /** @type {Vec} */
  const next = [x + Math.round(dx), y + Math.round(dy)];
  if (handle === 'position') {
    [obj.x, obj.y] = clampToRect(next, [0, 0, world.w - 1, world.h - 1]);
  } else {
    obj.labelOffset = clampToRect(next, [-obj.x, -obj.y - LABEL_OFFSET_Y, world.w - 1, world.h - 1]);
  }
}

/** @param {Scene} original @param {Scene} current */
export function changesBetween(original, current) {
  return layers.flatMap((layer) => {
    const before = new Map(objectsIn(original, layer).map((obj) => [obj.id, obj]));
    return objectsIn(current, layer).flatMap((obj) => {
      const from = before.get(obj.id);
      if (!from) return [];
      /** @type {ObjectPatch} */
      const patch = { id: obj.id };
      if (obj.x !== from.x) patch.x = obj.x;
      if (obj.y !== from.y) patch.y = obj.y;
      const offset = obj.labelOffset ?? /** @type {Vec} */ ([0, 0]);
      const previous = from.labelOffset ?? [0, 0];
      if (offset[0] !== previous[0] || offset[1] !== previous[1]) patch.labelOffset = offset;
      return Object.keys(patch).length > 1 ? [{ layer, from, patch }] : [];
    });
  });
}

const layers = /** @type {const} */ (['objects', 'replay']);

/** @param {ReturnType<typeof changesBetween>} changes */
export function patchJson(changes) {
  const objects = changes.filter(({ layer }) => layer === 'objects').map(({ patch }) => patch);
  const replayObjects = changes.filter(({ layer }) => layer === 'replay').map(({ patch }) => patch);
  return JSON.stringify({ ...(objects.length && { objects }), ...(replayObjects.length && { replay: { objects: replayObjects } }) }, null, 2);
}

/** 以原本資料為底套用實際差異，避免「挪回起點」後多寫預設欄位。 @param {Scene} original @param {ReturnType<typeof changesBetween>} changes */
export function sceneJson(original, changes) {
  const result = structuredClone(original);
  for (const { layer, patch: { id, ...fields } } of changes) {
    const obj = objectsIn(result, layer).find((item) => item.id === id);
    if (obj) Object.assign(obj, fields);
  }
  return `${JSON.stringify(result, null, 2)}\n`;
}
