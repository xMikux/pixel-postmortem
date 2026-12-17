// @ts-check
// 舊版本的存檔：測試裡直接拿第 1 版格式的資料（例如 ext.stalls.collected、只有 devroom/<物件> 的旗標）時，
// 先經過 save.js 的轉換步驟，跟遊戲讀檔時看到的一樣。舊格式的相容做法只在轉換步驟裡，各模組只認得最新版。
import { migrateSave } from '../../public/js/game/save.js';
import { content } from './content.js';

/**
 * 第 1 版的存檔資料（不用寫 v）→ 轉成最新版之後的資料（欄位還沒經過 parseSave 的型別檢查）。
 * @param {Record<string, any>} save
 * @returns {Record<string, any>}
 */
export function fromV1(save) {
  const out = migrateSave({ ...save, v: 1 }, content);
  if (!out?.data) throw new Error('fromV1: migration failed');
  return out.data;
}

/** 只要轉換後的 ext。 @param {Record<string, any>} ext */
export const extFromV1 = (ext) => fromV1({ ext }).ext ?? {};

/** 只要轉換後的調查旗標。 @param {string[]} inspected @param {Record<string, any>} [devroom] 舊存檔的 ext.devroom */
export const flagsFromV1 = (inspected, devroom) => fromV1({ inspected, ...(devroom ? { ext: { devroom } } : {}) }).inspected;
