// @ts-check
// 去過哪些房間（Task FX22，R21）：第一次進到一個場景就記旗標 `visited/<場景 id>`，地圖用它判斷
// 不在 flow 裡的房間（祭典廣場）要不要標「已解開」、藏起來的房間（開發者的小房間）要不要列出來。
// 只加旗標，不碰別的掛鉤；這個功能上線前的舊存檔，讀檔時由 save.js 的轉換步驟（v1 → v2）照其他旗標補上。

/** @import { Ctx } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
export const VISITED_PREFIX = 'visited/';

/** @param {string} room */
export const visitedKey = (room) => `${VISITED_PREFIX}${room}`;

export default defineFeature({
  id: 'visits',

  /** @param {Ctx} ctx @param {{ sceneId: string, replaying?: boolean }} info */
  onEnterScene(ctx, { sceneId }) {
    const inspected = ctx.game?.inspected;
    if (!sceneId || !inspected || inspected.has(visitedKey(sceneId))) return;
    inspected.add(visitedKey(sceneId));
    ctx.persist?.();
  },
});
