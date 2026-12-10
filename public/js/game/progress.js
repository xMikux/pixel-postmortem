// @ts-check
// 章節進度（純函式）：哪些房間解開了、哪扇門開著、證據卡收了幾張、暱稱有沒有觸發特別的角色。
// 房間的順序與每間要收的證據卡寫在 content.flow；「解完」＝那間房間的證據卡都收齊了。

/** @import { Content } from '../../../types/ctx' */
/** 選角色畫面的 12 種角色（原版的 kinds）。 */
export const KINDS = /** @type {const} */ ([
  'robot', 'bug', 'packet', 'ghost', 'cloud', 'key', 'lock', 'cookie', 'flame', 'bulb', 'shield', 'octopus',
]);
export const DEFAULT_KIND = 'robot';
/** 暱稱觸發的特別角色，不在 KINDS 裡。 */
export const DRAGON_KIND = 'dragon';
const DRAGON_NAME = 'efina';
export const NAME_MAX = 12;

/** @param {unknown} kind */
export function isKind(kind) {
  return typeof kind === 'string' && /** @type {readonly string[]} */ (KINDS).includes(kind);
}

/** 暱稱是不是 Efina（不分大小寫、去掉前後空白）。 @param {unknown} name */
export function isDragonName(name) {
  return typeof name === 'string' && name.trim().toLowerCase() === DRAGON_NAME;
}

/** 暱稱整理：去掉前後空白、控制字元，最多 NAME_MAX 個字。 @param {unknown} name */
export function cleanName(name) {
  if (typeof name !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return Array.from(name.replace(/[\u0000-\u001f\u007f]/g, '').trim()).slice(0, NAME_MAX).join('');
}

/**
 * 實際畫出來的角色：暱稱是 Efina 就是龍，否則是選的那一種（選的不認得就用預設）。
 * @param {{ kind?: string, name?: string }} save
 */
export function playerKind(save) {
  if (isDragonName(save?.name)) return DRAGON_KIND;
  return isKind(save?.kind) ? /** @type {string} */ (save.kind) : DEFAULT_KIND;
}

/** @param {Content} content @param {string} room */
export function flowEntry(content, room) {
  return (content.flow ?? []).find((/** @type {any} */ entry) => entry.room === room) ?? null;
}

/** @param {Content} content @param {string} room */
export function flowIndex(content, room) {
  return (content.flow ?? []).findIndex((/** @type {any} */ entry) => entry.room === room);
}

/**
 * 這間房間解完了沒：flow 裡列的證據卡都收齊。不在 flow 裡的房間（大廳）一律算解完。
 * @param {Content} content @param {Iterable<string>} cards @param {string} room
 */
export function roomSolved(content, cards, room) {
  const entry = flowEntry(content, room);
  if (!entry) return true;
  const have = new Set(cards);
  return entry.cards.every((/** @type {string} */ id) => have.has(id));
}

/**
 * 這間房間能不能進：大廳與 flow 第一間一律可以，其他要前一間解完。
 * @param {Content} content @param {Iterable<string>} cards @param {string} room
 */
export function roomUnlocked(content, cards, room) {
  const index = flowIndex(content, room);
  if (index <= 0) return Boolean(content.scenes?.[room]) || index === 0;
  return roomSolved(content, cards, content.flow[index - 1].room);
}

/**
 * 門開著沒：`door.requires` 指的房間解完才開；`door.soon` 是下一版才做的門，一律鎖著。
 * @param {Content} content @param {Iterable<string>} cards @param {any} door
 */
export function doorOpen(content, cards, door) {
  if (!door || door.soon) return false;
  if (door.requires) return roomSolved(content, cards, door.requires);
  return true;
}

/** 不在 flow 裡的房間能不能進：從可用的門倒查回主線，避免尾聲房間彼此解鎖。
 * @param {Content} content @param {Iterable<string>} cards @param {string} room */
export function offFlowUnlocked(content, cards, room) {
  const have = [...cards];
  const seen = new Set();
  /** @param {string} target @returns {boolean} */
  function hasRoute(target) {
    if (seen.has(target)) return false;
    seen.add(target);
    return Object.entries(content.scenes ?? {}).some(([id, scene]) =>
      (scene.objects ?? []).some((obj) => obj.door?.to === target && doorOpen(content, have, obj.door))
      && (id === content.start.scene || (flowEntry(content, id) ? roomUnlocked(content, have, id) : hasRoute(id))));
  }
  return hasRoute(room);
}

/** 所有證據卡依 flow 的順序（背包用）。 @param {Content} content @returns {string[]} */
export function cardOrder(content) {
  return (content.flow ?? []).flatMap((/** @type {any} */ entry) => entry.cards);
}

/**
 * 收一張卡：回傳新的陣列與是不是第一次拿到。不認得的卡不收。
 * @param {Content} content @param {string[]} cards @param {string} id
 */
export function addCard(content, cards, id) {
  if (!content.cards?.[id] || cards.includes(id)) return { cards, added: false };
  return { cards: [...cards, id], added: true };
}

/** 章節（地圖用）：依 flow 的 chapter 分組，保留順序。 @param {Content} content */
export function chapters(content) {
  /** @type {{ id: string, rooms: string[] }[]} */
  const groups = [];
  for (const entry of content.flow ?? []) {
    let group = groups.at(-1);
    if (!group || group.id !== entry.chapter) {
      group = { id: entry.chapter, rooms: [] };
      groups.push(group);
    }
    group.rooms.push(entry.room);
  }
  return groups;
}
