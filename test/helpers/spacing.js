// @ts-check
// 測試用：全場景可互動物件的間距檢查（試玩回饋定下的規則）。
// 規則：world.js 的 nearestInteractable（reach 48）、pickObject（tapRadius 26，含 hitRect）、canStand。
// 物件清單＝場景檔的物件 ＋ eggs.js 放的彩蛋 ＋（小龍玩家）lies.js 放的謊言與真相 ＋ 廣場的後台門（devroom.js），
// 門一律當作已經出現（最差的情況：藏著的門只會讓別人更好選）。
import { readFileSync } from 'node:fs';
import { decodePng } from './png.js';
import { atlasCells, parseManifestEntry } from '../../public/js/engine/sprites.js';
import { blockers } from '../../public/js/engine/world.js';
import { dist } from '../../public/js/engine/geom.js';
import {
  imageOverlap as countOverlap, inspectSpacing, keyboardShareAt,
  tapAreasOverlap as areasOverlap, tapCenter as centerOf, tapShare as sampleTap,
} from '../../public/js/tools/editor/spacing.js';
import { objectHeight } from '../../public/js/engine/render.js';
import { sceneEggObjects } from '../../public/js/game/eggs.js';
import { snackObject } from '../../public/js/game/lies.js';
import * as devroomRules from '../../public/js/game/features/devroom/rules/access.js';
import { content, readJson } from './content.js';

export const REACH = content.world.reach;
export const TAP_R = content.world.tapRadius;
/** 兩個點選中心至少要隔這麼遠（2 × tapRadius）。 */
export const MIN_GAP = 2 * TAP_R;
/**
 * 鍵盤比例的例外：只列不算數的小玩具，一個物件一個門檻（`場景/物件 id`）。
 * 祭典廣場地上的扳手畫在背景上，四周的太鼓、許願池、抽籤、回防守房間的門都隔約 60 px，
 * 扳手附近每一點都試過，鍵盤最多 54.9%；鄰居照原本的門檻。
 */
export const KEY_EXCEPTIONS = /** @type {Record<string, number>} */ ({ 'plaza/festival-wrench': 0.54 });
/** 這個物件的鍵盤比例至少要多少（沒列在例外的是 70%）。 @param {string} sceneId @param {string} id */
export const keyMin = (sceneId, id) => KEY_EXCEPTIONS[`${sceneId}/${id}`] ?? 0.7;
const manifest = readJson('assets/manifest.json');

// ── 圖（讀 PNG：尺寸與不透明的像素） ──

/** @type {Map<string, { w: number, h: number, mask: Uint8Array }>} */
const images = new Map();
const sheets = new Map();
const ASSETS = new URL('../../public/assets/', import.meta.url);

/** @param {string} path */
function png(path) {
  return decodePng(readFileSync(new URL(path, ASSETS)));
}

/** @param {string} path */
function sheet(path) {
  if (!sheets.has(path)) {
    const data = readJson(`assets/${path}`);
    const dir = path.slice(0, path.lastIndexOf('/') + 1);
    sheets.set(path, { data, png: png(dir + data.meta.image) });
  }
  return sheets.get(path);
}

/** 圖的像素：合圖那一張，或單張的 PNG；都沒有就是 null。 @param {ReturnType<typeof sheet> | null} atlas @param {string | undefined} file */
const sourceOf = (atlas, file) => atlas?.png ?? (file ? png(file) : null);

/** 頭一格的尺寸與不透明遮罩，取圖的位置與遊戲一致。 @param {string} name */
export function spriteImage(name) {
  const cached = images.get(name);
  if (cached) return cached;
  const meta = parseManifestEntry(manifest[name]);
  if (!meta) return null;
  const atlas = meta.atlas ? sheet(meta.atlas) : null;
  const source = sourceOf(atlas, meta.file);
  if (!source) return null;
  const cell = atlas && atlasCells(atlas.data, meta.frame ?? name, meta.frames)?.[0];
  if (atlas && !cell) return null;
  const { w, h } = cell?.sourceSize ?? { w: source.width / meta.frames, h: source.height };
  const { x, y, w: cw, h: ch } = cell?.frame ?? { x: 0, y: 0, w, h };
  const at = cell?.spriteSourceSize ?? { x: 0, y: 0 };
  const mask = new Uint8Array(w * h);
  for (let row = 0; row < ch; row++) {
    for (let col = 0; col < cw; col++) {
      mask[(row + at.y) * w + col + at.x] = Number(source.rgba[((row + y) * source.width + col + x) * 4 + 3] > 0);
    }
  }
  const image = { w, h, mask };
  images.set(name, image);
  return image;
}

/** 假的 sprites（給 render.js 的 objectHeight 用，跟遊戲裡同一套算法）。 */
const fakeSprites = {
  frame(/** @type {string} */ name) {
    const img = spriteImage(name);
    return img ? { sw: img.w, sh: img.h } : null;
  },
};

/** 物件的圖高（世界像素），跟遊戲點選用的一樣。 @param {any} obj */
export function heightOf(obj) {
  return objectHeight(obj, fakeSprites, content.world.spriteScale ?? 1);
}

/** 點選中心 (x, y − 圖高／2)。 @param {any} obj @returns {[number, number]} */
export function tapCenter(obj) {
  return centerOf(obj, heightOf);
}

export { dist as distance };

// ── 物件清單 ──

/**
 * 場景裡看得到的物件（門都已經出現）。含不能調查的擺設（擋路要算）；能調查的用 isInteractable 篩。
 * @param {string} sceneId
 * @param {{ dragon?: boolean, devroomDoor?: boolean }} [opts] dragon＝小龍玩家（多謊言與真相）
 */
export function sceneObjects(sceneId, { dragon = false, devroomDoor = true } = {}) {
  const scene = content.scenes[sceneId];
  /** @type {any[]} */
  const list = [...scene.objects];
  list.push(...sceneEggObjects(content, sceneId));
  if (dragon) list.push(...(content.lies?.items ?? []).filter((/** @type {any} */ it) => it.scene === sceneId).map(snackObject));
  // 廣場的後台門是 features/devroom/door.js 在執行時加的：用它自己的 plazaDoor，當作已經開著（最差的情況）
  const plazaDoor = /** @type {any} */ (devroomRules).plazaDoor;
  if (devroomDoor && sceneId === 'plaza' && content.scenes.devroom && typeof plazaDoor === 'function') {
    list.push(plazaDoor(true, content.scenes.devroom.entry ?? [320, 300]));
  }
  return list;
}

// ── 鍵盤、點選的比例 ──

/**
 * 鍵盤：站得到、在 reach 以內的每一格（2 px），空白鍵選到這個物件的比例。站不到任何一格時回傳 null。
 * @param {string} sceneId @param {any} obj @param {any[]} objects
 */
export function keyboardShare(sceneId, obj, objects, step = 2) {
  return keyboardShareAt(content.scenes[sceneId], obj, objects, REACH, blockers({ objects }), step);
}

/** 點選：沿用之前的 2 px 取樣。 @param {any} obj @param {any[]} objects */
export function tapShare(obj, objects, step = 2) {
  return sampleTap(obj, objects, TAP_R, heightOf, step);
}

/** @param {any} a @param {any} b */
export function tapAreasOverlap(a, b) {
  return areasOverlap(a, b, TAP_R, heightOf);
}

// ── 圖有沒有互相蓋住 ──

/** 畫在畫面上的圖（看不見的彩蛋點、背景出口、站在背景上的攤位點不算）。 @param {any} obj */
export function drawnImage(obj) {
  if (obj.hidden || !obj.sprite || obj.sprite === 'none' || obj.sprite === 'egg-spot') {
    if (obj.door && obj.markSprite) return spriteImage(obj.markSprite);
    return null;
  }
  return spriteImage(obj.sprite);
}

/** 兩張圖不透明的像素重疊了幾格（底邊中心對物件座標）。 @param {any} a @param {any} b */
export function imageOverlap(a, b) {
  return countOverlap(a, b, drawnImage);
}

// ── 整個場景的報表 ──

/**
 * 每個可互動物件：最近的鄰居（點選中心距離）、點選範圍重疊、圖重疊、鍵盤％、點選％。
 * @param {string} sceneId @param {{ dragon?: boolean, devroomDoor?: boolean }} [opts]
 */
export function sceneReport(sceneId, opts = {}) {
  return inspectSpacing(content.scenes[sceneId], sceneObjects(sceneId, opts), REACH, TAP_R, heightOf,
    { imageOf: drawnImage, tapStep: 2 }).map(({ obj, neighbors, key, tap }) => ({
    id: obj.id,
    x: obj.x,
    y: obj.y,
    nearest: neighbors[0]?.id ?? null,
    gap: Math.round(neighbors[0]?.gap ?? Infinity),
    close: neighbors.filter(({ gap, overlaps }) => gap < MIN_GAP && overlaps).map(({ id }) => id),
    overlaps: neighbors.filter(({ pixels }) => pixels > 0).map(({ id }) => id),
    key,
    tap,
  }));
}

/** 要掃的場景。開發者房間刻意排除：物件密集，靠逐一具名的例外與實際試玩確認選得到。 */
export function scannedScenes() {
  return Object.keys(content.scenes).filter((id) => id !== 'devroom');
}
