// @ts-check
// 小玩具（原版 show.json 的 toy）：點了頭上冒一句字＋表情＋小特效，不開對話框，同一個東西 1.5 秒內再點不理。
// 規則是純函式（時間、亂數從外面傳進來），actions.js 的 playToy 與 features/stalls.js 用。
//
// 場景檔的寫法：物件有 lines，再加 `toy`（物件）或舊的 `cycle: true`。
//   toy.emote  頭上的表情（content.emotes.order 裡的名字），預設 note
//   toy.fx     小特效（motion.js 的 burst：stars、splash），預設沒有
//   toy.order  'cycle'＝照順序說；預設隨機、不連續說同一句（原版是隨機）。舊的 `cycle: true` 一律照順序
//   其他欄位（item、hat、anim、collect…）給 features/stalls.js 用

/** @import { SceneObject } from '../../../types/ctx' */
export const TOY_COOLDOWN_MS = 1500;

const DEFAULT_TOY = Object.freeze({ emote: 'note' });

/** 是不是小玩具：有話可說，而且標了 toy 或 cycle。 @param {SceneObject} obj */
export function isToy(obj) {
  return Boolean(obj && Array.isArray(obj.lines) && obj.lines.length > 0 && (obj.toy || obj.cycle));
}

/** 補上預設值的 toy 設定（舊的 cycle 物件沒有 toy，也有表情）。 @param {SceneObject} obj */
export function toySpec(obj) {
  return { ...DEFAULT_TOY, ...(obj?.toy && typeof obj.toy === 'object' ? obj.toy : {}) };
}

/** 冷卻過了沒。 @param {number} lastAt 上次玩的時間（沒玩過傳 -Infinity） @param {number} now @param {number} [cooldown] */
export function toyReady(lastAt, now, cooldown = TOY_COOLDOWN_MS) {
  return !(now - lastAt < cooldown);
}

/** 這次照順序說，還是隨機說。 @param {SceneObject} obj */
export function toyRandom(obj) {
  return Boolean(obj?.toy) && toySpec(obj).order !== 'cycle';
}

/**
 * 下一句是第幾句。照順序：prev 的下一句（沒說過從 0 開始）。隨機：不跟上一句一樣。
 * @param {number} count 幾句
 * @param {number} prev 上一句（沒說過傳 -1）
 * @param {{ random?: boolean, rand?: () => number }} [opts]
 */
export function nextToyLine(count, prev, { random = false, rand = Math.random } = {}) {
  if (!(count > 1)) return 0;
  const last = Number.isInteger(prev) && prev >= 0 && prev < count ? prev : -1;
  if (!random) return (last + 1) % count;
  if (last < 0) return Math.min(count - 1, Math.floor(rand() * count));
  const pick = Math.min(count - 2, Math.floor(rand() * (count - 1)));
  return pick >= last ? pick + 1 : pick;
}
