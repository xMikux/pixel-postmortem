// @ts-check
// 測試用：從 public/content/ 讀內容檔與字典（跟遊戲走同一套載入與合併）。
/** @import { Content, Scene, SceneObject } from '../../types/ctx' */
import { readFileSync } from 'node:fs';
import { assembleContent, dictionaryPaths, withoutSchema } from '../../public/js/game/content.js';
import { loadDicts } from '../../public/js/engine/i18n.js';
import { atlasCells, parseManifestEntry } from '../../public/js/engine/sprites.js';
import { inWalk, walkRects } from '../../public/js/engine/world.js';
import { clampToRect, dist } from '../../public/js/engine/geom.js';

const PUBLIC = new URL('../../public/', import.meta.url);

/** 把網址路徑（/content/...）換成 public/ 底下的檔案。 @param {string} url */
export async function diskFetch(url) {
  try {
    const text = readFileSync(new URL(`.${url}`, PUBLIC), 'utf8');
    return { ok: true, status: 200, json: async () => JSON.parse(text) };
  } catch {
    return { ok: false, status: 404, json: async () => null };
  }
}

/** 讀一個 JSON 檔；跟遊戲的載入器一樣拿掉第一行的 `$schema`。 @param {string} path public/ 底下的路徑 */
export function readJson(path) {
  return withoutSchema(JSON.parse(readFileSync(new URL(path, PUBLIC), 'utf8')));
}

const spriteManifest = readJson('assets/manifest.json');
const atlasFiles = new Map();
/** @type {Map<string, { width: number, height: number }>} */
const spriteSizes = new Map();

/** 尺寸與 sprites.frame() 的單格一致。 @param {string} key */
export function spriteSize(key) {
  const cached = spriteSizes.get(key);
  if (cached) return cached;
  const meta = parseManifestEntry(spriteManifest[key]);
  if (!meta) return null;
  let size;
  if (meta.atlas) {
    if (!atlasFiles.has(meta.atlas)) atlasFiles.set(meta.atlas, readJson(`assets/${meta.atlas}`));
    const cell = atlasCells(atlasFiles.get(meta.atlas), meta.frame ?? key, meta.frames)?.[0];
    if (!cell) throw new Error(`找不到合圖格：${key}`);
    size = { width: cell.sourceSize.w, height: cell.sourceSize.h };
  } else {
    const bytes = readFileSync(new URL(`assets/${meta.file}`, PUBLIC));
    size = { width: bytes.readUInt32BE(16) / meta.frames, height: bytes.readUInt32BE(20) };
  }
  spriteSizes.set(key, size);
  return size;
}

export const index = readJson('content/index.json');
const fetcher = /** @type {any} */ (diskFetch);

/** 整份內容（index ＋ 場景檔 ＋ data 檔）。 */
export const content = await assembleContent(index, '/content/', fetcher);

/** 合併好的字典：{ 'zh-TW': {...}, en: {...} } */
export const dicts = await loadDicts('/content/', fetcher, (lang) => dictionaryPaths(index, lang), () => {});

/** 值是 i18n 鍵名的欄位（字串，或字串陣列）。 */
const TEXT_FIELDS = new Set([
  'name', 'label', 'speaker', 'title', 'goal', 'goal2', 'body', 'clearedLabel', 'hintToast', 'connectToast', 'toast',
  'banner', 'sniff', 'lines', 'outro', 'enterLines', 'murmurs', 'reads',
  'immune', 'noexec', 'dead', 'alive', 'again', 'still', 'useless', 'locked', 'done', 'needs', 'busy', 'caught',
]);
/** 這些欄位底下的字串不是鍵名（網址、圖名、程式用的 id）。 */
const SKIP_FIELDS = new Set(['sources', 'url', 'archive', 'en', 'sprite', 'bg', 'ambient', 'motion', 'emotes', 'world',
  'start', 'player', 'ghost', 'flow', 'door', 'kind', 'id', 'card', 'clearedSprite']);

/**
 * 內容檔裡所有要翻譯的鍵（場景、物件、重播、證據卡、來源、龍）。
 * @param {Content} content
 * @returns {string[]}
 */
export function textKeys(content) {
  /** @type {Set<string>} */
  const keys = new Set();
  /** @param {any} node @param {string | null} field */
  function walk(node, field) {
    if (typeof node === 'string') {
      if (field && TEXT_FIELDS.has(field)) keys.add(node);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item, field);
      return;
    }
    if (node && typeof node === 'object') {
      for (const [key, value] of Object.entries(node)) {
        if (SKIP_FIELDS.has(key) && key !== 'card') continue;
        if (key === 'card' && typeof value === 'string') continue;
        walk(value, typeof value === 'object' && !Array.isArray(value) ? null : key);
      }
    }
  }
  walk({ scenes: content.scenes, cards: content.cards, dragon: content.dragon }, null);
  for (const source of Object.values(content.sources ?? {})) keys.add(/** @type {any} */ (source).name);
  return [...keys];
}

/** 物件離可走範圍多遠。 @param {Scene} scene @param {{ x: number, y: number }} obj */
function walkGap(scene, obj) {
  return walkRects(scene)
    .map((rect) => dist([obj.x, obj.y], clampToRect([obj.x, obj.y], rect)))
    .reduce((a, b) => Math.min(a, b), Infinity);
}

/** @param {Content} content @param {string} sceneId @param {SceneObject} obj @param {string[]} problems */
function validateDoor(content, sceneId, obj, problems) {
  if (obj.door && !obj.door.soon) {
    const target = content.scenes[obj.door.to];
    if (!target) problems.push(`${sceneId}/${obj.id}: 門通往不存在的場景 ${obj.door.to}`);
    else if (obj.door.at && !inWalk(obj.door.at, target)) problems.push(`${sceneId}/${obj.id}: 抵達點不在 ${obj.door.to} 的可走範圍內`);
    if (obj.door.requires && !content.scenes[obj.door.requires]) problems.push(`${sceneId}/${obj.id}: requires 的房間不存在`);
  }
}

/** @param {string} sceneId @param {Scene} scene @param {number} reach @param {string[]} problems */
function validateReplay(sceneId, scene, reach, problems) {
  const replay = scene.replay;
  if (replay) {
    if (!inWalk(replay.spawn, scene)) problems.push(`${sceneId}: 重播起點不在可走範圍內`);
    if (!(scene.objects ?? []).some((obj) => obj.fragment)) problems.push(`${sceneId}: 有重播但沒有紀錄碎片`);
    for (const obj of replay.objects ?? []) {
      const gap = walkGap(scene, obj);
      if (gap > reach - 10) problems.push(`${sceneId}/replay/${obj.id}: 離可走範圍太遠（${Math.round(gap)}）`);
    }
    if (replay.zone && !inWalk([replay.zone[0] + replay.zone[2] / 2, replay.zone[1] + replay.zone[3] / 2], scene)) {
      problems.push(`${sceneId}: 下載區不在可走範圍內`);
    }
  }
}

/** @param {Content} content @param {string} sceneId @param {Scene} scene @param {number} reach @param {string[]} problems */
function validateScene(content, sceneId, scene, reach, problems) {
  if (walkRects(scene).length === 0) problems.push(`${sceneId}: 沒有 walk`);
  if (scene.entry && !inWalk(scene.entry, scene)) problems.push(`${sceneId}: entry 不在可走範圍內`);
  const ids = new Set();
  for (const obj of scene.objects ?? []) {
    if (ids.has(obj.id)) problems.push(`${sceneId}/${obj.id}: id 重複`);
    ids.add(obj.id);
    const gap = walkGap(scene, obj);
    if (gap > reach - 10) problems.push(`${sceneId}/${obj.id}: 離可走範圍太遠（${Math.round(gap)}）`);
    validateDoor(content, sceneId, obj, problems);
    if (obj.card && !content.cards?.[obj.card]) problems.push(`${sceneId}/${obj.id}: 證據卡 ${obj.card} 不存在`);
  }
  validateReplay(sceneId, scene, reach, problems);
}

/** @param {Content} content @param {string[]} problems */
function validateCardLinks(content, problems) {
  for (const entry of content.flow ?? []) {
    if (!content.scenes?.[entry.room]) problems.push(`flow: 房間 ${entry.room} 不存在`);
    for (const id of entry.cards ?? []) if (!content.cards?.[id]) problems.push(`flow/${entry.room}: 證據卡 ${id} 不存在`);
  }
  for (const [id, card] of Object.entries(content.cards ?? {})) {
    if (!card.sources?.length) problems.push(`card ${id}: 沒有來源`);
    for (const source of card.sources ?? []) {
      const s = content.sources?.[source];
      if (!s) problems.push(`card ${id}: 來源 ${source} 不存在`);
      else if (!/^https:\/\//.test(s.url) || !/^https:\/\/web\.archive\.org\/web\/\d{14}\//.test(s.archive ?? '')) {
        problems.push(`source ${source}: 網址或 Wayback 備份格式不對`);
      }
    }
  }
}

/**
 * 檢查內容檔，回傳問題清單（空陣列表示沒問題）：門要通到存在的場景、抵達點要在可走範圍內、
 * 物件要在可走範圍 reach 以內（走得到才調查得到）、起點要在可走範圍內、物件 id 在場景內不重複；
 * 章節順序裡的房間與證據卡要存在，證據卡的來源要存在，重播的起點要在可走範圍內。
 * @param {Content} content
 * @returns {string[]}
 */
export function validateContent(content) {
  const problems = [];
  const reach = content.world?.reach ?? 48;
  const start = content.start;
  if (!content.scenes?.[start?.scene]) problems.push(`start.scene ${start?.scene} 不存在`);
  else if (!inWalk(start.at, content.scenes[start.scene])) problems.push('start.at 不在可走範圍內');

  for (const [sceneId, scene] of Object.entries(content.scenes ?? {})) {
    validateScene(content, sceneId, scene, reach, problems);
  }

  validateCardLinks(content, problems);
  return problems;
}
