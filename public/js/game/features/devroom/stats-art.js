// @ts-check
// 開發者房間：統計看板的圖（小木桌上的舊螢幕，螢幕裡幾根綠色長條）。用程式一格一格畫，不在合圖裡：
// 第一次進房間時畫成離屏 canvas，再讓圖庫的 frame() 認得 STATS_SPRITE 這個名字（其他名字照舊）。
/** @import { Ctx } from '../../../../../types/ctx' */
import { COLORS } from '../../../engine/palette.js';

export const STATS_SPRITE = 'dr-stats-screen';

/** 每個字元是一格的顏色；「.」是透明。 */
const PALETTE = /** @type {Record<string, string>} */ ({
  k: '#2b1d14', // 外框
  c: '#c9bfa8', // 機殼亮面
  C: '#a39a86', // 機殼
  d: '#6e6758', // 機殼暗面、旋鈕
  s: '#162422', // 螢幕
  S: '#223832', // 螢幕上緣的反光
  g: '#7fd18b', // 長條
  G: '#4fa36a', // 長條的暗部
  y: COLORS.gold, // 螢幕裡的字、抽屜把手
  w: '#ece8dc', // 玻璃反光
  r: '#d66050', // 電源燈
  a: '#a8743f', // 木頭亮面
  b: '#8a5a2b', // 木頭
  B: '#6b4a2f', // 木頭暗面
  D: '#4a3020', // 木頭最暗
});

/** 28×42：上面 21 列是螢幕，下面是跟水晶球那張同一種的小木桌。 */
export const STATS_ART = Object.freeze([
  '....kkkkkkkkkkkkkkkkkkkk....',
  '...kccccccccccccccccccccck..',
  '..kcCCCCCCCCCCCCCCCCCCCCCdk.',
  '..kcCkkkkkkkkkkkkkkkkkkCCdk.',
  '..kcCksSSSSSSSSSSSSSSskCCdk.',
  '..kcCksswssssssssssssskCCdk.',
  '..kcCkswsssssssssgsssskCCdk.',
  '..kcCkssssssssgssgsssskCCdk.',
  '..kcCksssssgssgssgsysskdCdk.',
  '..kcCksssgsgssgssgsysskdCdk.',
  '..kcCksgsgsgsGgsGgsysskCCdk.',
  '..kcCksgsgsGsGgsGgsysskCCdk.',
  '..kcCksGsGsGsGGsGGsysskCCdk.',
  '..kcCksssssssssssssssskCCdk.',
  '..kcCksyysyyysyysyyysskdCdk.',
  '..kcCksssssssssssssssskdCdk.',
  '..kcCkkkkkkkkkkkkkkkkkkCCdk.',
  '..kcCCCCCCCCCCCCCCCdCdCCCdk.',
  '..kcCCCCCCCCCCCCCCrCdCdCCdk.',
  '..kddddddddddddddddddddddkk.',
  '...kkkkkkkkkkkkkkkkkkkkkkk..',
  '......kdddddddddddddddk.....',
  '.kkkkkkkkkkkkkkkkkkkkkkkkkk.',
  'kaaaaaaaaaaaaaaaaaaaaaaaaaak',
  'kbbbbbbbbbbbbbbbbbbbbbbbbbbk',
  'kBBBBBBBBBBBBBBBBBBBBBBBBBBk',
  '.kkkkkkkkkkkkkkkkkkkkkkkkkk.',
  '..kbBk..kbbbbbbbbbbbk..kbBk.',
  '..kbBk..kbBBBBBBBBBbk..kbBk.',
  '..kbBk..kbBkkkkkkBBbk..kbBk.',
  '..kbBk..kbBBByyBBBBbk..kbBk.',
  '..kbBk..kbBBBBBBBBBbk..kbBk.',
  '..kbBk..kDDDDDDDDDDDk..kbBk.',
  '..kbBk..kkkkkkkkkkkkk..kbBk.',
  '..kbBkkkkkkkkkkkkkkkkkkkbBk.',
  '..kbBbbbbbbbbbbbbbbbbbbbbBk.',
  '..kbBkkkkkkkkkkkkkkkkkkkbBk.',
  '..kbBk.................kbBk.',
  '..kbBk.................kbBk.',
  '..kbBk.................kbBk.',
  '..kDDk.................kDDk.',
  '..kkkk.................kkkk.',
]);

/** 圖的大小（測試與擺位用，不必畫出來）。 */
export const STATS_ART_SIZE = Object.freeze({ w: STATS_ART[0].length, h: STATS_ART.length });

/** 把 STATS_ART 一格一格畫到 2D context 上（左上角是 0, 0）。 @param {{ fillStyle: any, fillRect: (x: number, y: number, w: number, h: number) => void }} g */
export function paintStatsArt(g) {
  STATS_ART.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const color = PALETTE[row[x]];
      if (!color) continue;
      g.fillStyle = color;
      g.fillRect(x, y, 1, 1);
    }
  });
}

/** 已經認得看板圖的圖庫（換場景、重新開始都不重做）。 @type {WeakSet<object>} */
const patched = new WeakSet();

/**
 * 讓圖庫的 frame() 認得 STATS_SPRITE：第一次呼叫時畫好離屏 canvas，其他名字照舊交給原本的 frame()。
 * 沒有圖庫或沒有 document（測試）就什麼都不做。
 * @param {Ctx} ctx
 */
export function prepareStatsArt(ctx) {
  const sprites = ctx.sprites;
  if (!sprites?.frame || patched.has(sprites) || !globalThis.document?.createElement) return;
  const canvas = globalThis.document.createElement('canvas');
  canvas.width = STATS_ART_SIZE.w;
  canvas.height = STATS_ART_SIZE.h;
  const g = canvas.getContext('2d');
  if (!g) return;
  paintStatsArt(g);
  const frame = sprites.frame;
  sprites.frame = (/** @type {string} */ name, now = 0) => (name === STATS_SPRITE
    ? { img: canvas, sx: 0, sy: 0, sw: canvas.width, sh: canvas.height, frame: 0, frames: 1 }
    : frame.call(sprites, name, now));
  patched.add(sprites);
}
