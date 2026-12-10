// 測試用：全場景可互動物件的間距檢查（Task FX9；使用者 12/9 的規則，AU1 的算法）。
// 規則：world.js 的 nearestInteractable（reach 48）、pickObject（tapRadius 26，含 hitRect）、canStand。
// 物件清單＝場景檔的物件 ＋ eggs.js 放的彩蛋 ＋（小龍玩家）lies.js 放的謊言與真相 ＋ 廣場的後台門（devroom.js），
// 門一律當作已經出現（最差的情況：藏著的門只會讓別人更好選）。
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { blockers } from '../../public/js/engine/world.js';
import { dist } from '../../public/js/engine/geom.js';
import {
  imageOverlap as countOverlap, inspectSpacing, keyboardShareAt,
  tapAreasOverlap as areasOverlap, tapCenter as centerOf, tapShare as sampleTap,
} from '../../public/js/tools/editor/spacing.js';
import { objectHeight } from '../../public/js/engine/render.js';
import { sceneEggObjects } from '../../public/js/game/features/eggs.js';
import { snackObject } from '../../public/js/game/lies.js';
import * as devroomRules from '../../public/js/game/devroom.js';
import { content, readJson } from './content.js';

export const REACH = content.world.reach;
export const TAP_R = content.world.tapRadius;
/** 兩個點選中心至少要隔這麼遠（2 × tapRadius）。 */
export const MIN_GAP = 2 * TAP_R;
const manifest = readJson('assets/manifest.json');

// ── 圖（讀 PNG：尺寸與不透明的像素） ──

/** @type {Map<string, { w: number, h: number, mask: Uint8Array } | null>} */
const images = new Map();

/** 解一張 RGBA／RGB／灰階＋α／調色盤 PNG，只留每格是否不透明。 @param {Buffer} buf */
function decodeMask(buf) {
  let pos = 8;
  let width = 0;
  let height = 0;
  let type = 6;
  /** @type {Buffer[]} */
  const idat = [];
  /** @type {Buffer | null} */
  let trns = null;
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const kind = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (kind === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      type = data[9];
      if (data[8] !== 8 || data[12] !== 0) return null;
    } else if (kind === 'IDAT') idat.push(data);
    else if (kind === 'tRNS') trns = data;
    pos += 12 + len;
  }
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  if (!channels) return null;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= channels ? out[y * stride + x - channels] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= channels && y > 0 ? out[(y - 1) * stride + x - channels] : 0;
      let pred = 0;
      if (filter === 1) pred = a;
      else if (filter === 2) pred = b;
      else if (filter === 3) pred = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[y * stride + x] = (v + pred) & 0xff;
    }
  }
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    if (type === 6) mask[i] = out[i * 4 + 3] > 0 ? 1 : 0;
    else if (type === 4) mask[i] = out[i * 2 + 1] > 0 ? 1 : 0;
    else if (type === 3) mask[i] = trns && out[i] < trns.length ? (trns[out[i]] > 0 ? 1 : 0) : 1;
    else mask[i] = 1;
  }
  return { width, height, mask };
}

/** 一張圖（第一格）：寬、高、不透明遮罩。不在 manifest 或讀不到就是 null。 @param {string} name */
export function spriteImage(name) {
  if (images.has(name)) return images.get(name) ?? null;
  const entry = manifest[name];
  let img = null;
  if (entry) {
    const file = typeof entry === 'string' ? entry : entry.file;
    const frames = typeof entry === 'object' && entry.frames > 1 ? Math.floor(entry.frames) : 1;
    try {
      const dec = decodeMask(readFileSync(new URL(`../../public/assets/${file}`, import.meta.url)));
      if (dec) {
        const w = Math.floor(dec.width / frames);
        const mask = new Uint8Array(w * dec.height);
        for (let y = 0; y < dec.height; y++) for (let x = 0; x < w; x++) mask[y * w + x] = dec.mask[y * dec.width + x];
        img = { w, h: dec.height, mask };
      }
    } catch { /* 讀不到就當沒有圖 */ }
  }
  images.set(name, img);
  return img;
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
  // 廣場的後台門是 devroom.js 在執行時加的（FX7a 的範圍，還在改）：用它自己的 plazaDoor，當作已經開著（最差的情況）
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

/** 點選：沿用 FX9 的 2 px 取樣。 @param {any} obj @param {any[]} objects */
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

/** 要掃的場景（開發者房間 FX7a 還在改，先略過）。 */
export function scannedScenes() {
  return Object.keys(content.scenes).filter((id) => id !== 'devroom');
}
