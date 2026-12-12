// @ts-check
// 讀內容檔（content/index.json ＋ rooms/ 的場景與資料 ＋ shared/ 的共用資料），合併成一份 content，
// 並提供檢查內容檔用的函式（測試也用它找漏掉的字與壞掉的門）。檔案結構見 DEVELOPMENT.md 的「檔案在哪裡」與「改內容」。
/** @import { Content, Scene, SceneObject } from '../../../types/ctx' */
import { inWalk, walkRects } from '../engine/world.js';
import { dist, clampToRect } from '../engine/geom.js';
import { LANGS, lookup } from '../engine/i18n.js';

/** index.json 裡只給載入器看、不併進 content 的欄位。`$schema` 是給編輯器與測試看的。 */
const INDEX_ONLY = new Set(['data', 'rooms', 'i18n', 'credits', '$schema']);

/**
 * 拿掉內容檔第一行的 `"$schema"`（指向 content/schema/ 的 JSON Schema，只給編輯器與 `test/schema.test.js` 看）。
 * @template T @param {T} file @returns {T}
 */
export function withoutSchema(file) {
  if (!isPlainObject(file) || !Object.hasOwn(/** @type {object} */ (file), '$schema')) return file;
  const { $schema, ...rest } = /** @type {any} */ (file);
  return /** @type {T} */ (rest);
}

/** @param {any} value */
function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * 把 index、場景檔、data 檔合併成一份 content（純函式，測試直接用）。
 * - 場景照 index.rooms 的順序放進 content.scenes；同一個 id 出現兩次算衝突。
 * - data 檔的每個頂層欄位併進 content：沒有的直接放；兩邊都是物件（例如 cards、sources）就把裡面的鍵併起來，
 *   同一個鍵出現兩次算衝突；其他情況（陣列、數字、和 index 撞名）都算衝突。
 * @param {any} index content/index.json
 * @param {{ id: string, scene: any }[]} scenes
 * @param {{ path: string, data: any }[]} parts 資料檔，照 index.data 的順序
 * @returns {{ content: any, conflicts: string[] }}
 */
export function mergeContent(index, scenes, parts) {
  /** @type {string[]} */
  const conflicts = [];
  /** @type {any} */
  const content = {};
  for (const [key, value] of Object.entries(index ?? {})) if (!INDEX_ONLY.has(key)) content[key] = value;
  for (const part of parts) mergePart(content, index, part, conflicts);
  content.scenes = {};
  for (const { id, scene } of scenes) {
    if (Object.hasOwn(content.scenes, id)) conflicts.push(`rooms/${id}/scene.json: 場景重複`);
    else content.scenes[id] = withoutSchema(scene);
  }
  return { content, conflicts };
}

/**
 * 把一個 data 檔的頂層欄位併進 content（規則見 mergeContent），衝突記進 conflicts。
 * @param {any} content 合併到一半的 content（會被改） @param {any} index content/index.json
 * @param {{ path: string, data: any }} part @param {string[]} conflicts
 */
function mergePart(content, index, { path, data }, conflicts) {
  for (const [key, value] of Object.entries(withoutSchema(data) ?? {})) {
    if (!(key in content)) {
      content[key] = isPlainObject(value) ? { ...value } : value;
    } else if (isPlainObject(content[key]) && isPlainObject(value) && !(key in index)) {
      for (const [id, item] of Object.entries(value)) {
        if (Object.hasOwn(content[key], id)) conflicts.push(`${path}: ${key}.${id} 重複`);
        else content[key][id] = item;
      }
    } else {
      conflicts.push(`${path}: ${key} 重複`);
    }
  }
}

/** 讀一個 JSON 檔；狀態碼不是 2xx 就丟錯。 @param {string} url @param {typeof fetch} [fetcher] */
export async function fetchJson(url, fetcher = fetch) {
  const res = await fetcher(url);
  if (!res.ok) throw new Error(`content ${url}: ${res.status}`);
  return res.json();
}

/**
 * 同一個語言的字典路徑，供瀏覽器及建置共用。先讀共用字串，再照場景順序讀各房間。
 * @param {Pick<import('../../../types/content').ContentIndex, 'rooms' | 'i18n'>} index
 * @param {string} lang
 */
export function dictionaryPaths(index, lang) {
  return [
    ...index.i18n.map((ns) => `shared/i18n/${lang}/${ns}.json`),
    ...index.rooms.map((room) => `rooms/${room}/${lang}.json`),
  ];
}

/**
 * 標題畫面一定要有的字（都在 shared/i18n/<語言>/core.json）。少了這些，畫面只會剩鍵名。
 * 只挑開機到標題畫面會用到的幾個當代表：core.json 載不到時這些一起不見。
 */
export const CORE_KEYS = /** @type {const} */ (['meta.htmlLang', 'game.title', 'ui.loading', 'title.start', 'title.continue', 'title.newGame']);

/**
 * 核心的字齊全、能拿來開機的語言（照 LANGS 的順序，繁中在前）。core.json 兩個語言都載不到就是空陣列，開機要停下來。
 * @param {Record<string, any>} dicts loadDicts 的結果
 * @returns {(typeof LANGS[number])[]}
 */
export function coreLangs(dicts) {
  return LANGS.filter((lang) => CORE_KEYS.every((key) => lookup(dicts[lang], key) !== undefined));
}

/**
 * 依 index 載入場景檔與 data 檔，合併成 content。任何一個檔載不到、或有衝突，就丟錯（標題畫面顯示 ⚠）。
 * @param {any} index
 * @param {string} [base] content 資料夾的網址，結尾要有 /
 * @param {typeof fetch} [fetcher]
 */
export async function assembleContent(index, base = '/content/', fetcher = fetch) {
  const [scenes, parts] = await Promise.all([
    Promise.all((index.rooms ?? []).map(async (/** @type {string} */ id) =>
      ({ id, scene: await fetchJson(`${base}rooms/${id}/scene.json`, fetcher) }))),
    Promise.all((index.data ?? []).map(async (/** @type {string} */ path) =>
      ({ path, data: await fetchJson(`${base}${path}`, fetcher) }))),
  ]);
  const { content, conflicts } = mergeContent(index, scenes, parts);
  if (conflicts.length) throw new Error(`content 衝突：${conflicts.join('；')}`);
  // 素材的作者與授權（「關於」頁用）：index.credits 是相對於 content/ 的路徑（不含 .json）。
  if (index.credits) content.credits = withoutSchema(await fetchJson(`${base}${index.credits}.json`, fetcher));
  return content;
}

/**
 * 讀 index.json 再組出整份 content。
 * @param {string} [url] index.json 的網址；場景檔與 data 檔從同一個資料夾找
 * @param {typeof fetch} [fetcher]
 */
export async function loadContent(url = '/content/index.json', fetcher = fetch) {
  const index = await fetchJson(url, fetcher);
  return assembleContent(index, url.slice(0, url.lastIndexOf('/') + 1), fetcher);
}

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
