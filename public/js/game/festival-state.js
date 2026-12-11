// @ts-check
// 祭典的進度判斷（Task CQ-D1，CQ1-16）：場景 id、謝幕與點燈旗標、「廣場點燈了沒」。
// 只依賴存檔的 inspectKey，不碰畫面；廣場、祭典、特效、彩蛋、圖鑑等功能都從這裡讀，不必 import 廣場的 UI 模組。
// 字面值與 save.js 的 v3→v4 遷移（'sanctum/finale' → 'plaza/festival-lit'）一致，不要改。
import { inspectKey } from './save.js';

export const PLAZA = 'plaza';
export const SANCTUM = 'sanctum';
export const FINALE = 'finale';
export const FINALE_FLAG = inspectKey(SANCTUM, FINALE);
export const FESTIVAL_LIT = 'festival-lit';
export const FESTIVAL_LIT_FLAG = inspectKey(PLAZA, FESTIVAL_LIT);

/**
 * 廣場點燈了沒：看完謝幕、而且下山點過燈。
 * @param {ReadonlySet<string>} inspected
 */
export const festivalLit = (inspected) => inspected.has(FINALE_FLAG) && inspected.has(FESTIVAL_LIT_FLAG);
