// @ts-check
// 開發者小房間的入口規則：後台門、石板線索、標題「關於」的捷徑、小龍玩家、成就計數。
// 薄殼、門、「關於」和房間共用（人不在房間也要用，跟著主程式載）。純函式，不碰 DOM、不讀時鐘。
/** @import { SaveData } from '../../../../../../types/ctx' */
import { DRAGON_KIND, playerKind } from '../../../progress.js';
import { DOOR_FOUND, SCENE } from '../../../devroom/progress.js';

export const PLAZA = 'plaza';
/**
 * 祭典廣場神社右邊、兩座石燈籠之間的後台門（腳底的位置；`plaza` 的 walk 上緣是 185）。
 * x 420：點選中心跟繪馬架（472, 171）、鳥居彩蛋（362, 152）都隔 52 px 以上。
 */
export const PLAZA_DOOR = /** @type {const} */ ({ id: 'door-devroom', x: 420, y: 184, back: [420, 198] });
/**
 * 暗門的線索：兩座石燈籠中間、之後門會出現的那塊石板（透明的點選框，點選中心 (420, 160) 跟門一樣）。
 * 提示是左邊那座石燈籠（火光在 (400, 140)）偶爾晃一下。沒有畫面標籤（寬螢幕會洩漏位置），只有動作列的名字。
 * 位置跟門一樣，是因為燈籠旁邊還有鳥居彩蛋（362, 152）與「假設入侵」柱子：點選框放在燈籠底座時，
 * 鍵盤玩家對到鳥居彩蛋的比例會掉到 55%（間距檢查的算法），放在門的位置三個都在 70% 以上。
 */
export const LANTERN = /** @type {const} */ ({ id: 'devroom-lantern', x: 420, y: 184, sprite: 'dr-hit-48', flame: [400, 140] });
/** 小龍換上衣櫃的衣服之後，在這間房間裡走路用的圖（manifest 的 key；走路是 `-walk`）。沒換就是 `char-dragon`。 */
export const DRESS_KIND = 'dr-efina-dress';

// ── 解鎖、玩家 ──

/**
 * 後台門開了沒：解鎖條件的成就（預設 finale）已經解開。
 * @param {Record<string, number> | null | undefined} unlocked 成就 id → 解開時間
 * @param {{ achievement?: string } | null | undefined} [rule] devroom.json 的 unlock
 */
export function roomUnlocked(unlocked, rule) {
  const id = rule?.achievement ?? 'finale';
  return Boolean(unlocked && typeof unlocked[id] === 'number' && unlocked[id] > 0);
}

/**
 * 祭典廣場的後台門現在是什麼樣子：謝幕前什麼都沒有（hidden）；謝幕後還沒找到，只有燈籠的線索（clue）；找到了就是一扇門（open）。
 * @param {boolean} finale 謝幕的成就解開了沒 @param {boolean} found 找到門了沒（DOOR_FOUND）
 * @returns {'hidden' | 'clue' | 'open'}
 */
export function doorState(finale, found) {
  if (!finale) return 'hidden';
  return found ? 'open' : 'clue';
}

/** 石板的線索物件（謝幕後、還沒找到門時才放進祭典廣場）。 */
export function lanternObject() {
  return {
    id: LANTERN.id, x: LANTERN.x, y: LANTERN.y, sprite: LANTERN.sprite, solid: false,
    label: '', focusLabel: 'devroom.door.lantern', lines: ['devroom.door.loose'], devroomLantern: true,
  };
}

/** 是不是小龍玩家（暱稱 Efina，規則跟 features/dragon.js 一樣看 progress.js 的 playerKind）。 @param {SaveData} save */
export function isDragonSave(save) {
  return playerKind(save) === DRAGON_KIND;
}

/**
 * 祭典廣場的後台門物件。開著是一般的門（核心處理進門）；鎖著沒有 door，只有一句話（features/devroom.js 接手）。
 * @param {boolean} open @param {[number, number]} entry 小房間的進門點
 */
export function plazaDoor(open, entry) {
  const base = { id: PLAZA_DOOR.id, x: PLAZA_DOOR.x, y: PLAZA_DOOR.y, foot: [24, 6], label: 'devroom.door.name', devroomDoor: true };
  return open
    ? { ...base, sprite: 'door-open', verb: 'enter', door: { to: SCENE, at: [...entry] } }
    : { ...base, sprite: 'door-locked', lines: ['devroom.door.locked'] };
}

// ── 標題「關於」裡的捷徑 ──

/**
 * 「關於」裡那顆按鈕：謝幕之前是停用的「???」（不透露房間名稱）；謝幕之後就算沒找到石板也能按，直接進房間。
 * @param {boolean} finale 謝幕的成就解開了沒
 */
export function aboutButton(finale) {
  return finale ? { label: 'devroom.about.shortcut', disabled: false } : { label: 'devroom.about.hidden', disabled: true };
}

/**
 * 從「關於」直接進房間：存檔的位置改到房間門口，並記下「找到後台門」（之後回廣場，那扇門自己就在）。
 * @param {SaveData} save @param {[number, number]} entry 小房間的進門點
 * @returns {SaveData}
 */
export function enterFromAbout(save, entry) {
  const base = save && typeof save === 'object' ? save : /** @type {SaveData} */ ({}); // 壞掉的存檔也照樣處理
  const inspected = Array.isArray(base.inspected) ? base.inspected.filter((/** @type {unknown} */ f) => typeof f === 'string') : [];
  return { ...base, scene: SCENE, pos: [entry[0], entry[1]], inspected: inspected.includes(DOOR_FOUND) ? inspected : [...inspected, DOOR_FOUND] };
}

// ── 成就 ──

/** 幕後花絮：10 件都看過。 @param {Iterable<string>} inspected @param {string[]} flags */
export function seenAll(inspected, flags) {
  const have = new Set(inspected);
  return flags.length > 0 && flags.every((f) => have.has(f));
}

/** 看過幾件。 @param {Iterable<string>} inspected @param {string[]} flags */
export function seenCount(inspected, flags) {
  const have = new Set(inspected);
  return flags.filter((f) => have.has(f)).length;
}

// ── 謊言、木箱的計數 ──

/** 還沒被吃掉的謊言。 @param {{ id: string, [key: string]: any }[]} items @param {Iterable<string>} eaten */
export function liesLeft(items, eaten) {
  const gone = new Set(eaten);
  return items.filter((item) => !gone.has(item.id));
}

/** 四隻都吃掉了沒。 @param {{ id: string }[]} items @param {Iterable<string>} eaten */
export function allEaten(items, eaten) {
  return items.length > 0 && liesLeft(items, eaten).length === 0;
}

/** 還有幾隻在箱子裡。 @param {{ seen: string[] }} state @param {string[]} ids */
export function crateLeft(state, ids) {
  const seen = new Set(state.seen);
  return ids.filter((id) => !seen.has(id)).length;
}
