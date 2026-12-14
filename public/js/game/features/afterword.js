// @ts-check
// 彩蛋全找齊（成就 eggs-all）之後，點燈後的祭典廣場裡，系統管理員頭上冒的那句換成 afterword.admin。
// 只換台詞，不改物件 id、座標與 toy，所以小玩具成就、圖鑑、收集總數都不受影響。
// 廣場點燈前的物件清單由 festival 的 objects 掛鉤換掉，所以這裡排在它後面、而且只在點燈後動手。
// 在廣場裡剛好找到最後一格時，每秒看一次要不要換，換了就重算物件；已經換過就不再看。
/** @import { Ctx, SceneObject } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { festivalLit, PLAZA } from '../festival-state.js';
import { unlockedOf } from './achievements.js';

export const ADMIN = 'festival-admin';
export const ADMIN_LINE = 'afterword.admin';
export const EGGS_ALL = 'eggs-all';
const CHECK_MS = 1000;

/** 上一次物件清單裡的管理員有沒有換台詞（null：還沒算過）。 @type {boolean | null} */
let applied = null;
let checkedAt = -Infinity;

/** 這個存檔現在該不該換台詞。 @param {Ctx} ctx */
export function wantsAfterword(ctx) {
  return festivalLit(ctx.game.inspected) && Boolean(unlockedOf(ctx)[EGGS_ALL]);
}

/** 把清單裡的管理員換成收齊之後的台詞；其他物件原樣回傳。 @param {SceneObject[]} list */
export function withAfterword(list) {
  return list.map((obj) => (obj.id === ADMIN ? { ...obj, lines: [ADMIN_LINE] } : obj));
}

export default defineFeature({
  id: 'afterword',
  order: { after: ['festival', 'achievements'] },
  scenes: { objects: [PLAZA], tick: [PLAZA] },

  onStart() { applied = null; checkedAt = -Infinity; },

  /** @param {Ctx} ctx @param {SceneObject[]} list */
  objects(ctx, list) {
    applied = wantsAfterword(ctx);
    return applied ? withAfterword(list) : list;
  },

  /** @param {Ctx} ctx @param {{ now: number }} info */
  tick(ctx, { now }) {
    if (now - checkedAt < CHECK_MS) return;
    checkedAt = now;
    // 已經換過台詞就不用再看：旗標與成就只會增加，下次重算物件（objects）時 applied 會重新算
    if (applied === false && wantsAfterword(ctx)) ctx.refreshObjects();
  },
});
