// @ts-check
// 存檔：目前場景、位置、語言、調查過的物件、選的角色與暱稱、收集到的證據卡，以及功能模組自己的資料（ext），存在 localStorage。
// 讀寫都包 try/catch：無痕視窗、被擋掉的儲存空間、壞掉的資料，一律當作沒有存檔，從頭開始。
// 存檔有版本號（`v`）：舊版本讀的時候照 MIGRATIONS 一步一步轉成最新版；比這個程式新的版本讀不懂，也不寫回去蓋掉它。
import { DEFAULT_LANG, isLang } from '../engine/i18n.js';
import { clampToWalk } from '../engine/world.js';
import { isObject } from '../engine/util.js';
import { cleanName, DEFAULT_KIND, isKind } from './progress.js';

/** @internal test */
export const SAVE_KEY = 'pixel-postmortem-save';
/** 現在的存檔版本（存在存檔的 `v` 欄位）。改存檔格式時加一，並在 MIGRATIONS 最後面加一個轉換步驟。
 * @internal test
 */
export const SAVE_VERSION = 4;

/** 每個功能模組在 ext 裡最多存多少字（JSON）。
 * @internal test
 */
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

/**
 * 「從頭開始」的第一筆存檔就要帶著裝置偏好（音量、特效等級、畫面縮放…），不能等開場播完。只帶偏好，不帶進度。
 * 哪些欄位算偏好由功能模組自己宣告（`preferences`：它在 `ext[id]` 裡的欄位名稱），新增設定的模組宣告了就會保留，這裡不用改。
 * @param {SaveData} save @param {readonly { id: string, preferences?: readonly string[] }[]} features 功能模組（registry 的 `list`）
 */
export function devicePreferences({ ext }, features) {
  /** @type {Record<string, unknown>} */
  const preferences = {};
  for (const { id, preferences: keys } of features) {
    const data = ext?.[id];
    if (!keys?.length || !isObject(data)) continue;
    const settings = Object.entries(data).filter(([key]) => keys.includes(key));
    if (settings.length) preferences[id] = Object.fromEntries(settings);
  }
  return preferences;
}

/** 調查過的物件用「場景/物件 id」記，不同場景的同名物件才不會混在一起。 @param {string} sceneId @param {string} objId */
export function inspectKey(sceneId, objId) {
  return `${sceneId}/${objId}`;
}

// ── 版本轉換 ──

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
 * 第 1 版 → 第 2 版：把之前各功能「讀的時候順便看舊資料」的相容做法，一次寫進存檔。
 * 字串都寫死在這裡（不 import 各模組的常數），以後模組改名，這一步轉出來的東西也不會跟著變。
 * - 地圖的尾聲：以前看 `<房間>/__enter`（看過進場對話）、`<房間>/entered` 判斷到過，改記 `visited/<房間>`。
 *   用轉換前的旗標算（下一點補上的 `devroom/entered` 不算），跟以前地圖看到的一樣。
 * - 小房間：`devroom/entered` 出現之前的存檔，房間裡有調查旗標（後台門的三個旗標不算），
 *   或 `ext.devroom` 有抽過的紙團、吃掉的謊言、找到的不同、木箱出來過的、換過衣服（`dressed`），補上 `devroom/entered`。
 * - 扭蛋、抽籤：以前用 toy.collect 記「抽到第幾句」（`ext.stalls.collected.<名稱>`）。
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

/** 柱子、結論碑和謝幕旗標以前在廣場，搬到神域。廣場的其他旗標與停留位置照舊。 @param {Record<string, any>} data */
function v2to3(data) {
  const pillars = ['pillar-verify', 'pillar-least', 'pillar-assume'];
  const moved = new Set([...pillars, 'conclusion-stone', 'finale']);
  const before = new Set(strings(data.inspected));
  const inspected = new Set([...before].map((key) => {
    const id = key.slice('plaza/'.length);
    return key.startsWith('plaza/') && moved.has(id) ? `sanctum/${id}` : key;
  }));
  // 柱子在廣場的那一版，集滿三柱就升碑。已升起的碑跨版本保留，即使這份舊存檔缺卡。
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
 * 再在 `test/fixtures/saves/` 放一份新版本的範例存檔（`test/unit/save-migrate.test.js` 會檢查每一版都有範例）。
 * 每一步拿到的是 JSON.parse 出來、還沒檢查過的物件，欄位可能缺、可能是壞的；只轉自己知道的，其他照原樣傳下去。
 * @type {readonly ((data: Record<string, any>, content: any) => Record<string, any>)[]}
 * @internal test
 */
export const MIGRATIONS = Object.freeze([v1to2, v2to3, v3to4]);

/**
 * 把 JSON.parse 出來的存檔轉成最新版本。
 * 回傳 `{ data }`（已經是最新版）、`{ newer: true }`（比這個程式新的版本：讀不懂，也不要蓋掉），或 null（不是存檔、版本號壞掉）。
 * @param {unknown} data @param {{ prizes?: Record<string, any> }} content
 * @returns {{ data: Record<string, any>, newer?: undefined } | { data?: undefined, newer: true } | null}
 * @internal test
 */
export function migrateSave(data, content) {
  if (!versionedSave(data)) return null;
  let out = data;
  if (out.v > SAVE_VERSION) return { newer: true };
  while (out.v < SAVE_VERSION) {
    const step = MIGRATIONS[out.v - 1];
    const next = step(out, content);
    if (next.v !== out.v + 1) throw new Error(`save migration ${out.v} did not produce v${out.v + 1}`);
    out = next;
  }
  return { data: out };
}

/** @param {unknown} data @returns {data is Record<string, any>} */
function versionedSave(data) {
  return isObject(data) && typeof data.v === 'number' && Number.isInteger(data.v) && data.v >= 1;
}

/** 存檔讀寫出錯時的主控台訊息（每種一則）。 */
const SAVE_WARNINGS = {
  write: '存檔寫不進去（儲存空間可能滿了），進度只留在這個分頁',
  read: '存檔讀不到，先從空白開始；重新讀到原本的存檔之前不會寫入，讀到之後也不會蓋掉原本的進度',
  parse: '存檔讀不懂，從頭開始（storage 裡的資料先不動，下一次存檔才蓋掉）',
  keep: '本機備份（成就、計數石）寫不進去',
};
/** @type {Set<string>} 已經警告過的種類 */
const warned = new Set();

/**
 * 存檔讀寫出錯時在主控台警告，附上原本的錯誤；同一種整場只印一次（存不下時每 1.5 秒重試一次，不洗版）。
 * 回傳值照舊由呼叫端決定（寫入失敗回傳 false、讀不懂當作沒有存檔），這裡只負責記錄。
 * 種類：'write' 主存檔寫不進去（多半是容量滿）、'read' 開機時讀不到主存檔（getItem 丟錯）、'parse' 主存檔讀不懂或轉換失敗、'keep' 本機備份寫不進去。
 * @param {keyof typeof SAVE_WARNINGS} kind @param {unknown} error
 */
export function warnSaveOnce(kind, error) {
  if (warned.has(kind)) return;
  warned.add(kind);
  console.warn(`[save] ${SAVE_WARNINGS[kind]}`, error);
}

/**
 * 把存檔字串解析成 SaveData，並說明讀到的是不是比這個程式新的版本。
 * 新版本的存檔：save 是 null、newer 是 true（呼叫的一方不能拿空的存檔蓋掉它，見 createSaveStore 的 readOnly）。
 * @param {string | null | undefined} raw
 * @param {{ scenes: Record<string, any>, cards?: Record<string, any>, prizes?: Record<string, any> }} content
 * @param {string} [fallbackLang] 存檔缺少有效語言時使用。
 * @returns {{ save: SaveData | null, newer: boolean }}
 * @internal test
 */
export function decodeSave(raw, content, fallbackLang = DEFAULT_LANG) {
  return decodeSaveData(parseSaveData(raw), content, fallbackLang);
}

/** @param {string | null | undefined} raw @returns {unknown} */
function parseSaveData(raw) {
  if (typeof raw !== 'string' || raw === '') return null;
  try {
    return JSON.parse(raw);
  } catch (error) {
    warnSaveOnce('parse', error);
    return null;
  }
}

/** @param {unknown} data @param {Parameters<typeof decodeSave>[1]} content @param {string} fallbackLang */
function decodeSaveData(data, content, fallbackLang) {
  let result;
  try {
    result = migrateSave(data, content);
  } catch (error) {
    warnSaveOnce('parse', error);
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
 * @internal test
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
 * @internal test
 */
export function cleanExt(raw) {
  return fitExt(raw, undefined).ext;
}

/**
 * 存檔 → 寫進 storage 的字串。ext 是已經整理過的（cleanExt 或 fitExt 的結果），這裡不再整理一次。
 * @param {SaveData} save @param {Record<string, any> | undefined} ext
 * @returns {string}
 */
function serializeWith(save, ext) {
  return JSON.stringify({
    v: SAVE_VERSION,
    lang: save.lang,
    scene: save.scene,
    pos: save.pos ? [Math.round(save.pos[0] * 10) / 10, Math.round(save.pos[1] * 10) / 10] : null,
    inspected: save.inspected,
    kind: save.kind,
    name: save.name,
    cards: save.cards,
    ext,
  });
}

/** @param {SaveData} save @returns {string}
 * @internal test
 */
export function serializeSave(save) {
  return serializeWith(save, cleanExt(save.ext));
}

/**
 * 讀 storage 裡的存檔：`{ save, newer }`，意思同 decodeSave。讀不到、丟錯都當作沒有存檔。
 * @param {Storage | null | undefined} storage
 * @param {{ scenes: Record<string, any> }} content
 * @param {string} [fallbackLang]
 * @returns {{ save: SaveData | null, newer: boolean }}
 */
export function readSave(storage, content, fallbackLang) {
  return readSaveSnapshot(storage).decode(content, fallbackLang);
}

/** 開機先讀存檔裡的語言以選內容檔。內容到齊後，用同一份存檔做版本轉換和欄位檢查。
 * status 分開三種「沒有進度可以讀」的情況，處理方式不一樣：
 * - 'none'：沒有存檔（或沒有 storage）。從頭開始，照常寫。
 * - 'failed'：getItem 丟錯，不知道裡面有沒有存檔。從空白開始，但 raw 是 undefined：
 *   createSaveStore 在重新讀到並解碼原檔之前不寫，讀到之後也保留原本的進度（見它的 synced）。
 * - 'corrupt'：讀得到但讀不懂（JSON 壞掉、不是存檔、版本號壞掉）。從頭開始，下一次存檔蓋掉。
 * 其他是 'ok'（包含比這個程式新的版本，由 decode 的 newer 處理）。
 * @param {Storage | null | undefined} storage
 */
export function readSaveSnapshot(storage) {
  /** @type {string | null | undefined} 讀到的字串；讀不到（getItem 丟錯）是 undefined */
  let raw;
  try {
    raw = storage ? storage.getItem(SAVE_KEY) : null;
  } catch (error) {
    warnSaveOnce('read', error);
  }
  const data = parseSaveData(raw);
  /** @type {'none' | 'failed' | 'corrupt' | 'ok'} */
  const status = raw === undefined ? 'failed' : raw === null || raw === '' ? 'none' : versionedSave(data) ? 'ok' : 'corrupt';
  return {
    /** 開機時 storage 裡的字串（createSaveStore 的 synced 用來分辨之後是不是別人寫的）。讀不到是 undefined。 */
    raw,
    status,
    lang: versionedSave(data) && data.v <= SAVE_VERSION && isLang(data.lang) ? data.lang : undefined,
    /** @param {Parameters<typeof decodeSave>[1]} content @param {string} [fallbackLang] */
    decode(content, fallbackLang = DEFAULT_LANG) {
      try {
        return decodeSaveData(data, content, fallbackLang);
      } catch {
        return { save: null, newer: false };
      }
    },
  };
}

/**
 * @param {Storage | null | undefined} storage
 * @param {{ scenes: Record<string, any> }} content
 * @returns {SaveData | null}
 * @internal test
 */
export function loadSave(storage, content) {
  return readSave(storage, content).save;
}

/**
 * @param {Storage | null | undefined} storage
 * @param {SaveData} save
 * @returns {boolean} 有沒有寫成功
 * @internal test
 */
export function writeSave(storage, save) {
  try {
    if (!storage) return false;
    storage.setItem(SAVE_KEY, serializeSave(save));
    return true;
  } catch (error) {
    warnSaveOnce('write', error);
    return false;
  }
}

/**
 * storage 裡現在的存檔是不是比這個程式新的版本（別的分頁用新版程式寫的）。讀不到、壞掉、版本號不對都算「不是」。
 * 只看版本號，不做轉換，寫入前呼叫也不貴。
 * @param {string | null | undefined} raw
 */
function isNewerRaw(raw) {
  if (typeof raw !== 'string' || raw === '') return false;
  try {
    const v = JSON.parse(raw)?.v;
    return Number.isInteger(v) && v > SAVE_VERSION;
  } catch {
    return false;
  }
}

/**
 * 即時版本守門：寫 storage 之前看一次主存檔現在的版本。
 * 主存檔（createSaveStore）與成就備份（achievements.js 的 writeKeep，pixel-postmortem-keep）都走這裡。
 * - 'ok'：可以寫（沒有存檔、同版或舊版、壞掉的資料）。
 * - 'newer'：別的分頁寫了比這個程式新的版本，不能寫。
 * - 'unknown'：這次讀不到（getItem 丟錯），先不寫、下次再看。
 * @param {Storage | null | undefined} storage
 * @param {string | null} [known] 上一次自己寫進去的字串；storage 裡還是它就不用解析（沒有別人寫過）
 * @returns {'ok' | 'newer' | 'unknown'}
 */
export function probeSave(storage, known = null) {
  return probeRaw(storage, known).state;
}

/**
 * probeSave 的本體，多回傳這次讀到的字串（raw；讀不到是 undefined）。
 * createSaveStore 拿它判斷「storage 裡還是不是自己上一次寫的那串」，不用為了這件事再讀一次。
 * @param {Storage | null | undefined} storage @param {string | null} known
 * @returns {{ state: 'ok' | 'newer' | 'unknown', raw: string | null | undefined }}
 */
function probeRaw(storage, known) {
  let raw;
  try {
    raw = storage ? storage.getItem(SAVE_KEY) : null;
  } catch {
    return { state: 'unknown', raw: undefined };
  }
  if (raw !== null && raw === known) return { state: 'ok', raw };
  return { state: isNewerRaw(raw) ? 'newer' : 'ok', raw };
}

/** @param {unknown} value @returns {string | undefined} */
function extText(value) {
  try {
    const text = JSON.stringify(value);
    return typeof text === 'string' ? text : undefined;
  } catch {
    return undefined;
  }
}

/** 這份功能模組資料存得進存檔嗎（轉得成 JSON、不超過 EXT_MAX_CHARS）。模組可以在改資料前先問。 @param {unknown} value */
export function fitsExt(value) {
  const text = extText(value);
  return text !== undefined && text.length <= EXT_MAX_CHARS;
}

/**
 * 寫入前整理 ext：跟 cleanExt 一樣只留 id 格式對的，但存不下的模組（超過 EXT_MAX_CHARS、轉不成 JSON）
 * 不是直接拿掉，而是改用 previous（上一次寫進 storage 的 ext）裡的值，讓 storage 至少保有上一次完整的資料。
 * over 是這次存不下的模組 id（previous 也沒有時就只能省略）；有的話這次寫入算失敗，呼叫的一方可以重試。
 * @param {unknown} ext @param {Record<string, any> | undefined} previous
 * @returns {{ ext: Record<string, any> | undefined, over: string[] }}
 * @internal test
 */
export function fitExt(ext, previous) {
  /** @type {Record<string, any>} */
  const out = {};
  /** @type {string[]} */
  const over = [];
  if (isObject(ext)) {
    for (const [id, value] of Object.entries(/** @type {Record<string, unknown>} */ (ext))) {
      if (!EXT_ID.test(id) || value === undefined) continue;
      const text = extText(value);
      if (text !== undefined && text.length <= EXT_MAX_CHARS) {
        out[id] = JSON.parse(text);
        continue;
      }
      over.push(id);
      if (previous && Object.hasOwn(previous, id)) out[id] = previous[id];
    }
  }
  return { ext: Object.keys(out).length ? out : undefined, over };
}

/** @typedef {readonly { id: string, preferences?: readonly string[] }[]} PreferenceOwners 宣告了偏好欄位的功能模組（registry 的 list） */

/**
 * 存檔裡的「設定」：語言、角色、暱稱，加上功能模組宣告的偏好欄位（devicePreferences）。鍵 → JSON 字串，方便逐欄比較。
 * @param {SaveData} save @param {PreferenceOwners} features @returns {Map<string, string | undefined>}
 */
function settingsOf(save, features) {
  /** @type {Map<string, string | undefined>} */
  const out = new Map([['lang', save.lang], ['kind', save.kind], ['name', save.name]].map(([k, v]) => [k, JSON.stringify(v)]));
  for (const { id, preferences: keys = [] } of features) {
    const data = save.ext?.[id];
    for (const key of keys) out.set(`ext.${id}.${key}`, isObject(data) ? extText(data[key]) : undefined);
  }
  return out;
}

/**
 * 存檔裡的「進度」（設定以外的全部），轉成一個字串比較：位置照寫進 storage 的精度，旗標與卡片不看順序。
 * @param {SaveData} save @param {PreferenceOwners} features
 */
function progressOf(save, features) {
  /** @type {Record<string, any>} */
  const ext = { ...cleanExt(save.ext) };
  for (const { id, preferences: keys = [] } of features) {
    if (!isObject(ext[id]) || !keys.length) continue;
    ext[id] = Object.fromEntries(Object.entries(ext[id]).filter(([key]) => !keys.includes(key)));
  }
  const pos = save.pos ? save.pos.map((n) => Math.round(n * 10) / 10) : null;
  return JSON.stringify([save.scene, pos, [...save.inspected].sort(), [...save.cards].sort(), ext]);
}

/**
 * 把設定（settingsOf 的格式）套到一份存檔上，回傳新的一份（不改原本的）。
 * @param {SaveData} save @param {Map<string, string | undefined>} settings @returns {SaveData}
 */
function withSettings(save, settings) {
  /** @type {Record<string, any>} */
  const ext = { ...save.ext };
  /** @type {Record<string, any>} */
  const out = { ...save };
  for (const [key, text] of settings) {
    const value = text === undefined ? undefined : JSON.parse(text);
    if (!key.startsWith('ext.')) {
      out[key] = value;
      continue;
    }
    const [, id, field] = /** @type {RegExpExecArray} */ (/^ext\.([^.]+)\.(.+)$/.exec(key));
    const data = isObject(ext[id]) ? { ...ext[id] } : {};
    if (value === undefined) delete data[field];
    else data[field] = value;
    if (Object.keys(data).length) ext[id] = data;
    else delete ext[id];
  }
  const fields = /** @type {SaveData} */ (out);
  if (Object.keys(ext).length) fields.ext = ext;
  else delete fields.ext;
  return fields;
}

/**
 * 目前的存檔放在記憶體，set 時同時寫進 storage。標題畫面與遊戲共用一個。
 * readOnly：storage 裡是比這個程式新的版本。這時只改記憶體、不寫回去，免得蓋掉新版的進度。
 * 開機時由 readSave 的 newer 決定；之後每次寫入前也用 probeSave 再看一次 storage：
 * 已經開著的舊分頁，在別的分頁把存檔升級之後，下一次寫入就轉成唯讀（之後不會再變回可寫），並呼叫 onReadOnly 讓畫面提示。
 * writable() 是同一個守門，給寫別的鍵（成就備份）之前問。
 * 寫入的結果（set 的回傳值）：
 * - 寫進去了 → true；唯讀（保留了比較新的存檔）→ true。
 * - 這次看不到 storage 的版本（getItem 丟錯）→ 不寫，false；下次 set 再看。
 * - 有模組的資料存不下（fitExt）→ 照樣寫，那個模組留著上一次寫進去的值，回傳 false。
 * - storage 寫不進去、沒有 storage → false。
 * 每一種情況記憶體都照樣更新，遊戲照常可以玩。
 * 內容沒變就不呼叫 setItem：要寫的字串跟上一次自己寫的一樣，而且守門剛讀到的 storage 裡也還是那一串
 * （別的分頁刪掉或蓋掉存檔之後，storage 裡不是那一串了，照樣寫回去）。回傳值照「寫進去了」算。
 *
 * 別的分頁寫過（有 content 才看）：synced 記著這一頁上一次跟 storage 對齊時的字串與存檔（開機讀到的，或自己寫進去的）。
 * 寫入前 storage 裡不是那一串，就解碼現在的存檔，跟 synced 比：
 * - 設定（語言、角色、暱稱、features 宣告的偏好）逐欄合併：這一頁改過的欄位用這一頁的，沒改的用 storage 裡的；
 *   記憶體也換成合併後的設定，之後再寫不會把別人的設定改回去。
 * - 進度（設定以外的全部）別人改過：這一頁轉成 stale（之後不會變回來），進度一律保留 storage 裡的，只寫合併後的設定，
 *   並呼叫 onWriteChange 讓畫面提示重新整理。記憶體裡的進度不動，遊戲照常能玩。set 回傳 true（跟唯讀一樣，不用重試）。
 * synced.raw 是 undefined（開機時讀不到）時，storage 裡第一次讀到的存檔一律當成別人寫的：有進度就保留，不會被空白的開機狀態蓋掉。
 * @param {Storage | null | undefined} storage
 * @param {SaveData} initial
 * @param {{ readOnly?: boolean, onReadOnly?: () => void, onWriteChange?: () => void,
 *   content?: Parameters<typeof decodeSave>[1], features?: PreferenceOwners,
 *   synced?: { raw: string | null | undefined, save: SaveData | null } }} [opts]
 */
export function createSaveStore(storage, initial, { readOnly = false, onReadOnly, onWriteChange, content, features = [], synced: start } = {}) {
  let save = initial;
  let locked = readOnly;
  let writeFailed = false;
  /**
   * 這一頁的進度不再寫進 storage：'tab' 別的分頁改了進度；'read' 開機時讀不到存檔，後來讀到的原檔有進度。
   * @type {false | 'tab' | 'read'}
   */
  let stale = false;
  /**
   * 上一次跟 storage 對齊時的字串與存檔。自己寫進去之後 save 先空著，要比較時才解碼那一串
   * （跟解碼別人寫的走同一條路，位置夾回、卡片過濾這些整理才會一樣，不會誤判成別人改過）。
   * @type {{ raw: string | null | undefined, save?: SaveData | null }}
   */
  let synced = start ?? { raw: undefined, save: initial };
  /** @type {string | null} 上一次自己寫進 storage 的字串 */
  let written = null;
  /**
   * storage 裡現在的 ext（開機讀進來的，或上一次寫進去的），整理過（cleanExt）：
   * 模組的資料存不下時拿它頂替，所以這裡面的值一定存得下，write 組字串時不用再整理一次。
   * @type {Record<string, any> | undefined}
   */
  let stored = cleanExt(initial.ext);
  /**
   * stage 之後、下一次寫入之前：照「每一次 stage 都寫進去了」算出來的 ext。存不下的資料要頂替成哪一份，
   * 跟一筆一筆寫的時候一樣（同一個模組先放了存得下的、再放存不下的 → 留前面那一份），合併之後的字串才會一模一樣。
   * 下一次寫入不論成敗都清掉：寫失敗的話 storage 裡沒有那些資料，不能再拿來頂替。
   * @type {{ ext: Record<string, any> | undefined } | null}
   */
  let pending = null;

  /**
   * 寫入前的守門：別的分頁寫了新版本就轉成唯讀。raw 是這次從 storage 讀到的字串（已經唯讀、讀不到時是 undefined）。
   * @returns {{ state: 'ok' | 'newer' | 'unknown', raw: string | null | undefined }}
   */
  function guard() {
    if (locked) return { state: 'newer', raw: undefined };
    const probe = probeRaw(storage, written);
    if (probe.state === 'newer') {
      locked = true;
      onReadOnly?.();
    }
    return probe;
  }

  return {
    /** 唯讀（storage 裡是比這個程式新的版本）。 */
    get readOnly() { return locked; },
    get writeFailed() { return writeFailed; },
    /** 別的分頁更新了進度（'tab'），或開機時讀不到的存檔後來讀到了（'read'）：這一頁只寫設定，要重新整理才會接著存進度。 */
    get stale() { return stale; },
    /** 有沒有 storage 可以寫。沒有的話（無痕、被擋掉）每一次 set 都是 false，重試也沒有用。 */
    get hasStorage() { return Boolean(storage); },
    get: () => save,
    /** 現在可以寫 storage 嗎（同一個版本守門；看到新版就轉唯讀）。寫成就備份之前問。 */
    writable: () => guard().state === 'ok',
    /**
     * 只換記憶體裡的存檔，這一次不寫 storage：給「同一個同步流程裡馬上還有一次 set」的呼叫端合併寫入用
     * （game.js 的 mergeWrites：開始遊戲、回標題時各模組的收尾）。呼叫端要保證之後一定會 set 一次，不然這份不會進 storage。
     * 回傳這份資料存不存得下（跟 set 的「有模組的資料存不下 → false」同一個判斷）；
     * storage 讀不到、寫不進去這類結果，由之後那一次 set 回報。
     * @param {SaveData} next @returns {boolean}
     */
    stage(next) {
      save = next;
      const fit = fitExt(save.ext, pending ? pending.ext : stored);
      pending = { ext: fit.ext };
      return fit.over.length === 0;
    },
    /** @param {SaveData} next @returns {boolean} 已完整寫入，或保留了較新的唯讀存檔 */
    set(next) {
      save = next;
      const ok = write();
      if (writeFailed !== !ok) {
        writeFailed = !ok;
        onWriteChange?.();
      }
      return ok;
    },
  };

  function write() {
    const base = pending ? pending.ext : stored;
    pending = null;
    const { state, raw } = guard();
    if (state === 'newer') return true;
    if (state === 'unknown' || !storage) return false;
    try {
      const target = content ? reconcile(raw) : save;
      const fit = fitExt(target.ext, base);
      const text = serializeWith(target, fit.ext);
      if (text !== written || raw !== written) {
        storage.setItem(SAVE_KEY, text);
        written = text;
      }
      synced = { raw: text };
      stored = fit.ext;
      if (fit.over.length) console.warn(`[save] 存不下，保留上一次的資料：${fit.over.join(', ')}`);
      return fit.over.length === 0;
    } catch (error) {
      warnSaveOnce('write', error);
      return false;
    }
  }

  /**
   * 寫入前跟 storage 現在的存檔對一次（見 createSaveStore 的說明）。回傳要寫進 storage 的那一份；記憶體（save）也在這裡換成合併後的設定。
   * @param {string | null | undefined} raw 守門剛讀到的字串
   * @returns {SaveData}
   */
  function reconcile(raw) {
    if (!stale && raw === synced.raw) return save;
    const decode = (/** @type {string | null | undefined} */ text) => decodeSave(text, /** @type {Parameters<typeof decodeSave>[1]} */ (content), save.lang).save;
    const base = synced.save === undefined ? (synced.save = decode(synced.raw)) : synced.save;
    const other = raw === synced.raw ? base : decode(raw);
    // storage 裡沒有存檔或讀不懂：沒有別人的進度要保留，照常寫（壞掉的資料本來就會在下一次存檔時蓋掉）
    if (!other) return save;
    const synchronized = base ?? emptySave(save.lang);
    const before = settingsOf(synchronized, features);
    const mine = settingsOf(save, features);
    const theirs = settingsOf(other, features);
    /** @type {Map<string, string | undefined>} */
    const merged = new Map();
    for (const key of new Set([...before.keys(), ...mine.keys(), ...theirs.keys()])) {
      merged.set(key, mine.get(key) !== before.get(key) ? mine.get(key) : theirs.get(key));
    }
    if (!stale && progressOf(other, features) !== progressOf(synchronized, features)) {
      stale = synced.raw === undefined ? 'read' : 'tab';
      onWriteChange?.();
    }
    save = withSettings(save, merged);
    return stale ? withSettings(other, merged) : save;
  }
}

/** 取得 localStorage；連存取都會丟錯的環境回傳 null。 @returns {Storage | null} */
export function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
