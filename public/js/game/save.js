// @ts-check
// 存檔：目前場景、位置、語言、調查過的物件、選的角色與暱稱、收集到的證據卡，以及功能模組自己的資料（ext），存在 localStorage。
// 讀寫都包 try/catch：無痕視窗、被擋掉的儲存空間、壞掉的資料，一律當作沒有存檔，從頭開始。
// 存檔有版本號（`v`）：舊版本讀的時候照 MIGRATIONS 一步一步轉成最新版；比這個程式新的版本讀不懂，也不寫回去蓋掉它（Task RF12）。
import { DEFAULT_LANG, isLang } from '../engine/i18n.js';
import { clampToWalk } from '../engine/world.js';
import { cleanName, DEFAULT_KIND, isKind } from './progress.js';

export const SAVE_KEY = 'pixel-postmortem-save';
/** 現在的存檔版本（存在存檔的 `v` 欄位）。改存檔格式時加一，並在 MIGRATIONS 最後面加一個轉換步驟。 */
export const SAVE_VERSION = 4;

/** 每個功能模組在 ext 裡最多存多少字（JSON）。 */
export const EXT_MAX_CHARS = 4000;
const EXT_ID = /^[a-z][a-z0-9-]{0,31}$/;

/**
 * ext：功能模組的資料，鍵是模組 id，值要能轉成 JSON。沒有任何模組存東西時整欄省略（舊存檔本來就沒有）。
 * @typedef {{ lang: string, scene: string | null, pos: [number, number] | null, inspected: string[],
 *   kind: string, name: string, cards: string[], ext?: Record<string, any> }} SaveData
 */

/**
 * 還沒有任何進度的存檔（只有語言與角色）。
 * @param {string} [lang] @param {{ kind?: string, name?: string }} [who] 從頭開始時保留選好的角色與暱稱
 * @returns {SaveData}
 */
export function emptySave(lang = DEFAULT_LANG, who = {}) {
  return {
    lang: isLang(lang) ? lang : DEFAULT_LANG, scene: null, pos: null, inspected: [],
    kind: isKind(who.kind) ? /** @type {string} */ (who.kind) : DEFAULT_KIND, name: cleanName(who.name), cards: [],
  };
}

/** 調查過的物件用「場景/物件 id」記，不同場景的同名物件才不會混在一起。 @param {string} sceneId @param {string} objId */
export function inspectKey(sceneId, objId) {
  return `${sceneId}/${objId}`;
}

// ── 版本轉換 ──

const isObject = (/** @type {unknown} */ v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const strings = (/** @type {unknown} */ v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);

/** @param {Record<string, any> | undefined} ext @param {{ prizes?: Record<string, any> }} content */
function migrateStallPrizes(ext, content) {
  const stalls = ext?.stalls;
  if (ext && isObject(stalls) && isObject(stalls.collected)) {
    const collected = { ...stalls.collected };
    const prizes = isObject(stalls.prizes) ? { ...stalls.prizes } : {};
    for (const [pool, def] of Object.entries(isObject(content?.prizes) ? /** @type {Record<string, any>} */ (content.prizes) : {})) {
      const name = /** @type {any} */ (def)?.legacy;
      if (typeof name !== 'string' || !Object.hasOwn(collected, name)) continue;
      const old = Array.isArray(collected[name]) ? collected[name] : [];
      delete collected[name];
      const items = Array.isArray(/** @type {any} */ (def).items) ? /** @type {any} */ (def).items : [];
      const ids = items.filter((/** @type {any} */ it) => Number.isInteger(it?.legacy) && old.includes(it.legacy)).map((/** @type {any} */ it) => it.id);
      if (!ids.length) continue;
      prizes[pool] = [...new Set([...strings(prizes[pool]), ...ids])];
    }
    ext.stalls = Object.keys(prizes).length ? { ...stalls, collected, prizes } : { ...stalls, collected };
  }
}

/**
 * 第 1 版 → 第 2 版（Task RF12）：把之前各功能「讀的時候順便看舊資料」的相容做法，一次寫進存檔。
 * 字串都寫死在這裡（不 import 各模組的常數），以後模組改名，這一步轉出來的東西也不會跟著變。
 * - Task FX22（地圖的尾聲）：以前看 `<房間>/__enter`（看過進場對話）、`<房間>/entered` 判斷到過，改記 `visited/<房間>`。
 *   用轉換前的旗標算（下一點補上的 `devroom/entered` 不算），跟以前地圖看到的一樣。
 * - Task FX10（小房間）：`devroom/entered` 出現之前的存檔，房間裡有調查旗標（後台門的三個旗標不算），
 *   或 `ext.devroom` 有抽過的紙團、吃掉的謊言、找到的不同、木箱出來過的、換過衣服（Task FX11 的 `dressed`），補上 `devroom/entered`。
 * - Task FX15（扭蛋、抽籤）：以前用 toy.collect 記「抽到第幾句」（`ext.stalls.collected.<名稱>`）。
 *   照 `prizes.json` 的獎池 `legacy`（舊名稱）與品項 `legacy`（舊的第幾句）換成 `ext.stalls.prizes.<獎池>`，舊的那組拿掉。
 * @param {Record<string, any>} data @param {{ prizes?: Record<string, any> }} content
 */
function v1to2(data, content) {
  const before = strings(data.inspected);
  const flags = new Set(before);
  /** @type {string[]} */
  const add = [];
  const flag = (/** @type {string} */ key) => {
    if (!flags.has(key)) { flags.add(key); add.push(key); }
  };
  for (const key of before) {
    const m = /^([a-z0-9-]+)\/(?:__enter|entered)$/.exec(key);
    if (m) flag(`visited/${m[1]}`);
  }

  const ext = isObject(data.ext) ? { ...data.ext } : undefined;
  const door = new Set(['devroom/door-open', 'devroom/door-found', 'devroom/door-hint']);
  const room = isObject(ext?.devroom) ? ext?.devroom : {};
  const crate = isObject(room.crate) ? room.crate : {};
  const inRoom = before.some((key) => key.startsWith('devroom/') && !door.has(key))
    || [room.drawn, room.eaten, room.spot, crate.seen].some((list) => strings(list).length > 0) || room.dressed === true;
  if (inRoom) flag('devroom/entered');

  migrateStallPrizes(ext, content);

  const inspected = Array.isArray(data.inspected) ? [...data.inspected, ...add] : add;
  return { ...data, v: 2, inspected, ...(ext ? { ext } : {}) };
}

/** 把 FIN2 的柱子、結論碑和謝幕旗標帶到神域。廣場的其他旗標與停留位置照舊。 @param {Record<string, any>} data */
function v2to3(data) {
  const pillars = ['pillar-verify', 'pillar-least', 'pillar-assume'];
  const moved = new Set([...pillars, 'conclusion-stone', 'finale']);
  const before = new Set(strings(data.inspected));
  const inspected = new Set([...before].map((key) => {
    const id = key.slice('plaza/'.length);
    return key.startsWith('plaza/') && moved.has(id) ? `sanctum/${id}` : key;
  }));
  // FIN2 集滿三柱就升碑。已升起的碑跨版本保留，即使這份舊存檔缺卡。
  if (pillars.every((id) => before.has(`plaza/${id}`))) inspected.add('sanctum/conclusion-stone');
  return { ...data, v: 3, inspected: [...inspected] };
}

/** 舊版已經看完謝幕的玩家直接保留開放的祭典。 @param {Record<string, any>} data */
function v3to4(data) {
  const inspected = new Set(strings(data.inspected));
  if (inspected.has('sanctum/finale')) inspected.add('plaza/festival-lit');
  return { ...data, v: 4, inspected: [...inspected] };
}

/**
 * 存檔格式的轉換步驟：`MIGRATIONS[n - 1]` 把第 n 版轉成第 n + 1 版。讀到舊版本就從它的版本依序轉到 SAVE_VERSION。
 * **改存檔格式時**：SAVE_VERSION 加一、在最後面加一個函式（舊的步驟不要改），
 * 再在 `test/fixtures/saves/` 放一份新版本的範例存檔（見 docs/architecture.md 的「存檔」）。
 * 每一步拿到的是 JSON.parse 出來、還沒檢查過的物件，欄位可能缺、可能是壞的；只轉自己知道的，其他照原樣傳下去。
 * @type {readonly ((data: Record<string, any>, content: any) => Record<string, any>)[]}
 */
export const MIGRATIONS = Object.freeze([v1to2, v2to3, v3to4]);

/**
 * 把 JSON.parse 出來的存檔轉成最新版本。
 * 回傳 `{ data }`（已經是最新版）、`{ newer: true }`（比這個程式新的版本：讀不懂，也不要蓋掉），或 null（不是存檔、版本號壞掉）。
 * @param {unknown} data @param {{ prizes?: Record<string, any> }} content
 * @returns {{ data: Record<string, any>, newer?: undefined } | { data?: undefined, newer: true } | null}
 */
export function migrateSave(data, content) {
  if (!isObject(data)) return null;
  let out = /** @type {Record<string, any>} */ (data);
  if (!Number.isInteger(out.v) || out.v < 1) return null;
  if (out.v > SAVE_VERSION) return { newer: true };
  while (out.v < SAVE_VERSION) {
    const step = MIGRATIONS[out.v - 1];
    const next = step(out, content);
    if (next.v !== out.v + 1) throw new Error(`save migration ${out.v} did not produce v${out.v + 1}`);
    out = next;
  }
  return { data: out };
}

/**
 * 把存檔字串解析成 SaveData，並說明讀到的是不是比這個程式新的版本。
 * 新版本的存檔：save 是 null、newer 是 true（呼叫的一方不能拿空的存檔蓋掉它，見 createSaveStore 的 readOnly）。
 * @param {string | null | undefined} raw
 * @param {{ scenes: Record<string, any>, cards?: Record<string, any>, prizes?: Record<string, any> }} content
 * @param {string} [fallbackLang] 存檔缺少有效語言時使用。
 * @returns {{ save: SaveData | null, newer: boolean }}
 */
export function decodeSave(raw, content, fallbackLang = DEFAULT_LANG) {
  if (typeof raw !== 'string' || raw === '') return { save: null, newer: false };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { save: null, newer: false };
  }
  let result;
  try {
    result = migrateSave(parsed, content);
  } catch {
    result = null;
  }
  if (!result) return { save: null, newer: false };
  if (result.newer) return { save: null, newer: true };
  return { save: cleanSave(result.data, content, fallbackLang), newer: false };
}

/**
 * 把存檔字串解析成 SaveData。任何一欄不對就丟掉那一欄；整份讀不懂（或是比這個程式新的版本）回傳 null。
 * 舊版本的存檔先照 MIGRATIONS 轉成最新版。
 * 場景不在內容檔裡（例如改版拿掉了）就當作沒有進度，位置夾回可走範圍。證據卡只留內容檔裡有的。
 * @param {string | null | undefined} raw
 * @param {{ scenes: Record<string, any>, cards?: Record<string, any>, prizes?: Record<string, any> }} content
 * @returns {SaveData | null}
 */
export function parseSave(raw, content) {
  return decodeSave(raw, content).save;
}

/**
 * 最新版本的存檔物件 → SaveData：每一欄檢查型別，不對就用預設值。
 * @param {Record<string, any>} data @param {{ scenes: Record<string, any>, cards?: Record<string, any> }} content @param {string} fallbackLang
 * @returns {SaveData}
 */
function cleanSave(data, content, fallbackLang) {
  const save = emptySave(isLang(data.lang) ? data.lang : fallbackLang, { kind: data.kind, name: data.name });
  const scene = typeof data.scene === 'string' && Object.hasOwn(content.scenes, data.scene) ? data.scene : null;
  if (scene) {
    save.scene = scene;
    const pos = Array.isArray(data.pos) && data.pos.length === 2 && data.pos.every(Number.isFinite)
      ? /** @type {[number, number]} */ (data.pos)
      : null;
    save.pos = pos ? clampToWalk(pos, content.scenes[scene]) : null;
  }
  if (Array.isArray(data.inspected)) {
    save.inspected = [...new Set(data.inspected.filter((id) => typeof id === 'string' && id.length <= 120))];
  }
  if (Array.isArray(data.cards)) {
    save.cards = [...new Set(data.cards.filter((id) => typeof id === 'string' && Object.hasOwn(content.cards ?? {}, id)))];
  }
  const ext = cleanExt(data.ext);
  if (ext) save.ext = ext;
  return save;
}

/**
 * 整理 ext：只留 id 格式對、轉得成 JSON、不超過 EXT_MAX_CHARS 的；一個都不剩回傳 undefined。
 * @param {unknown} raw
 * @returns {Record<string, any> | undefined}
 */
export function cleanExt(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  /** @type {Record<string, any>} */
  const ext = {};
  for (const [id, value] of Object.entries(raw)) {
    if (!EXT_ID.test(id) || value === undefined) continue;
    let text;
    try {
      text = JSON.stringify(value);
    } catch {
      continue;
    }
    if (typeof text === 'string' && text.length <= EXT_MAX_CHARS) ext[id] = JSON.parse(text);
  }
  return Object.keys(ext).length ? ext : undefined;
}

/** @param {SaveData} save @returns {string} */
export function serializeSave(save) {
  return JSON.stringify({
    v: SAVE_VERSION,
    lang: save.lang,
    scene: save.scene,
    pos: save.pos ? [Math.round(save.pos[0] * 10) / 10, Math.round(save.pos[1] * 10) / 10] : null,
    inspected: save.inspected,
    kind: save.kind,
    name: save.name,
    cards: save.cards,
    ext: cleanExt(save.ext),
  });
}

/**
 * 讀 storage 裡的存檔：`{ save, newer }`，意思同 decodeSave。讀不到、丟錯都當作沒有存檔。
 * @param {Storage | null | undefined} storage
 * @param {{ scenes: Record<string, any> }} content
 * @param {string} [fallbackLang]
 * @returns {{ save: SaveData | null, newer: boolean }}
 */
export function readSave(storage, content, fallbackLang) {
  try {
    return decodeSave(storage?.getItem(SAVE_KEY), content, fallbackLang);
  } catch {
    return { save: null, newer: false };
  }
}

/**
 * @param {Storage | null | undefined} storage
 * @param {{ scenes: Record<string, any> }} content
 * @returns {SaveData | null}
 */
export function loadSave(storage, content) {
  return readSave(storage, content).save;
}

/**
 * @param {Storage | null | undefined} storage
 * @param {SaveData} save
 * @returns {boolean} 有沒有寫成功
 */
export function writeSave(storage, save) {
  try {
    if (!storage) return false;
    storage.setItem(SAVE_KEY, serializeSave(save));
    return true;
  } catch {
    return false;
  }
}

/**
 * 目前的存檔放在記憶體，set 時同時寫進 storage。標題畫面與遊戲共用一個。
 * readOnly：storage 裡是比這個程式新的版本（readSave 的 newer）。這時只改記憶體、不寫回去，免得蓋掉新版的進度。
 * @param {Storage | null | undefined} storage
 * @param {SaveData} initial
 * @param {{ readOnly?: boolean }} [opts]
 */
export function createSaveStore(storage, initial, { readOnly = false } = {}) {
  let save = initial;
  return {
    readOnly,
    get: () => save,
    /** @param {SaveData} next @returns {boolean} 已寫入，或保留了較新的唯讀存檔 */
    set(next) {
      save = next;
      return readOnly || writeSave(storage, save);
    },
  };
}

/** 取得 localStorage；連存取都會丟錯的環境回傳 null。 @returns {Storage | null} */
export function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
