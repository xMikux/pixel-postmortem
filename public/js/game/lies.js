// @ts-check
// 小龍吃謊言的規則：純函式，不碰畫面。接線在 features/lies.js，內容在 content/shared/data/lies.json。
// - 謊言（kind: "lie"）：事件裡被證明是錯的說法或假設，吃起來甜。
// - 真相（kind: "truth"）：事件真正的教訓，吃起來苦，但會說出那個真相。
// 吃掉的記在存檔 ext.dragon.eaten（id 陣列）。
/** @import { Ctx, SceneObject } from '../../../types/ctx' */
import { isObject } from '../engine/util.js';

/** 存檔 ext 的鍵。跟功能 id（lies）不同，舊存檔用的就是這個，不能改。 */
const SAVE_ID = 'dragon';

/** @param {Ctx} ctx */
export const readDragonData = (ctx) => loadDragonData(ctx.featureData(SAVE_ID));

/**
 * 把新的 eaten 併進原本的資料寫回去，跟遊戲進度（位置、旗標）是同一筆存檔。
 * ctx 沒有 persist（測試的假 ctx）時只寫模組資料。
 * @param {Ctx} ctx @param {ReturnType<typeof loadDragonData>} data @param {string[]} eaten
 * @returns 寫入有沒有成功（同步回傳）
 */
export function writeEaten(ctx, data, eaten) {
  const next = { ...data, eaten };
  return typeof ctx.persist === 'function' ? ctx.persist({ [SAVE_ID]: next }) : ctx.setFeatureData(SAVE_ID, next);
}

/**
 * 存檔裡 ext.dragon 的資料。型別不對的欄位用預設值，不丟掉整份；其他欄位原樣保留。
 * @param {unknown} raw
 * @returns {{ eaten: string[] } & Record<string, unknown>}
 */
export function loadDragonData(raw) {
  const data = isObject(raw) ? raw : {};
  const eaten = Array.isArray(data.eaten) ? [...new Set(data.eaten.filter((/** @type {unknown} */ id) => typeof id === 'string'))] : [];
  return { ...data, eaten };
}

/**
 * 這個場景還沒被吃掉的謊言與真相。
 * @param {any[]} items @param {string} sceneId @param {string[]} eaten
 */
export function snacksIn(items, sceneId, eaten) {
  const done = new Set(eaten);
  return items.filter((item) => item.scene === sceneId && !done.has(item.id));
}

/**
 * 吃掉一個：回傳新的 eaten（照內容順序、不重複、只留認得的 id）。
 * @param {string[]} eaten @param {string} id @param {any[]} items
 */
export function eat(eaten, id, items) {
  const done = new Set([...eaten, id]);
  return items.filter((item) => done.has(item.id)).map((item) => item.id);
}

/** 全部（謊言＋真相）都吃完了沒。 @param {any[]} items @param {string[]} eaten */
export function allEaten(items, eaten) {
  const done = new Set(eaten);
  return items.length > 0 && items.every((item) => done.has(item.id));
}

/**
 * 吃下去的反應（甜或苦）：照「這一種已經吃過幾個」輪著用，同一個存檔每次一樣。
 * @param {any} data content.lies @param {'lie' | 'truth'} kind @param {number} n 這次之前吃過幾個同一種
 */
export function reactionKey(data, kind, n) {
  const list = kind === 'truth' ? data.bitter : data.sweet;
  if (!Array.isArray(list) || !list.length) return '';
  return list[((n % list.length) + list.length) % list.length];
}

/** 吃過的同一種有幾個。 @param {any[]} items @param {string[]} eaten @param {'lie' | 'truth'} kind */
export function eatenOfKind(items, eaten, kind) {
  const done = new Set(eaten);
  return items.filter((item) => item.kind === kind && done.has(item.id)).length;
}

/**
 * 吃一個時要說的話（i18n 鍵與變數，讓呼叫的人翻）。
 * 謊言：它哭著說的那句 → 甜的反應 → 後來被證明是錯的。真相：苦的反應 → 真相。
 * @param {any} data content.lies @param {any} item @param {number} n 這次之前吃過幾個同一種
 * @returns {{ key: string, vars?: Record<string, string> }[]}
 */
export function eatLines(data, item, n) {
  const base = `lies.item.${item.id}`;
  if (item.kind === 'truth') {
    return [{ key: reactionKey(data, 'truth', n) }, { key: 'lies.truthIs', vars: { fact: `${base}.fact` } }];
  }
  return [
    { key: 'lies.says', vars: { claim: `${base}.claim` } },
    { key: reactionKey(data, 'lie', n) },
    { key: 'lies.busted', vars: { fact: `${base}.fact` } },
  ];
}

/**
 * 放進場景的物件。不擋路；謊言帶 dragon: true（小龍靠近會聞到「好像有謊言的味道」）。
 * 圖由 features/lies.js 自己畫（飄浮、哭哭），核心不畫。sprite 只給點選算高度用：真相用 "none"（中心在 y − 11）。
 * @param {any} item
 * @returns {SceneObject}
 */
export function snackObject(item) {
  const label = `lies.label.${item.kind === 'truth' ? 'truth' : 'lie'}`;
  return {
    id: `snack-${item.id}`,
    x: item.x,
    y: item.y,
    sprite: item.kind === 'truth' ? (item.sprite ?? 'none') : item.sprite, // 真相：有圖（truth.png）就用圖，沒有就由 features/lies.js 程式畫
    label,
    lines: [label],
    solid: false,
    snack: item.id,
    snackKind: item.kind === 'truth' ? 'truth' : 'lie',
    ...(item.kind === 'truth' ? {} : { dragon: true }),
  };
}

/** 一個 id 算出固定的相位（每隻飄的節奏錯開）。 @param {string} id */
export function phaseOf(id) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 997;
  return (h / 997) * Math.PI * 2;
}

/**
 * 飄浮的高度（世界像素，0–4）。減少動態效果時不飄。
 * @param {number} now @param {number} phase @param {boolean} reduced
 */
export function bobOffset(now, phase, reduced) {
  if (reduced) return 0;
  return Math.sin(now / 520 + phase) * 2 + 2;
}

/**
 * 偶爾哭一下：每隻錯開，每 4.6 秒哭 1.2 秒。減少動態效果時不哭（不閃）。
 * @param {number} now @param {number} phase @param {boolean} reduced
 */
export function sobbing(now, phase, reduced) {
  if (reduced) return false;
  const period = 4600;
  const t = (now + phase * 1000) % period;
  return t < 1200;
}

/** 小龍到過有謊言的場景時記在 game.inspected 的旗標（地圖路線外的祭典廣場也記得到）。 @param {string} sceneId */
export const seenId = (sceneId) => `seen/${sceneId}`;
/** @param {string} sceneId */
export const seenFlag = (sceneId) => `lies/${seenId(sceneId)}`;

/**
 * 去過的場景（紀錄頁沒去過的場景寫「？？？」）：地圖上去過的站、自己的旗標、現在這一間、吃過的謊言所在的場景。
 * @param {any[]} items @param {{ visited?: Iterable<string>, inspected?: Iterable<string>, here?: string, eaten?: string[] }} state
 * @returns {Set<string>}
 */
export function knownScenes(items, { visited = [], inspected = [], here, eaten = [] } = {}) {
  const flags = new Set(inspected);
  const done = new Set(eaten);
  const out = new Set(visited);
  if (here) out.add(here);
  for (const item of items) {
    if (flags.has(seenFlag(item.scene)) || done.has(item.id)) out.add(item.scene);
  }
  return out;
}

/**
 * 紀錄頁的每一列：照內容順序，吃過的有內容，沒吃過的只說在哪個場景附近。
 * @param {any[]} items @param {string[]} eaten
 */
export function recordRows(items, eaten) {
  const done = new Set(eaten);
  return items.map((item) => ({ id: item.id, kind: item.kind === 'truth' ? 'truth' : 'lie', scene: item.scene, eaten: done.has(item.id) }));
}
