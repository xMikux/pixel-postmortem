// @ts-check
// 畫布上的字牌：像素字型、量字牌大小、畫底色框與字。核心的標籤、名牌、浮字，和功能模組在場景上畫的字牌都用這裡的畫法。
import { COLORS } from './palette.js';
import { clampSpan } from './render-layout.js';
import { invalidateTextCaches, textRevision } from './i18n.js';

/** 畫布上的像素字（俐方體 11 號，載不到用等寬字）。 */
export const PIXEL_FONT_STACK = '"Cubic 11", ui-monospace, monospace';

/** 物件標籤的上緣預設在腳底（y）下方幾個世界 px（再加上各物件的 labelOffset；開發版擺位工具也用同一個錨點）。 */
export const LABEL_OFFSET_Y = 2;

/** 進遊戲前最多等俐方體幾毫秒；逾時就先用系統字畫，字型晚到時量字快取會清空重量。 */
export const PIXEL_FONT_WAIT_MS = 2000;

/** @type {Promise<void> | null} */
let pixelFontPromise = null;
let pixelFontWarned = false;

// 暱稱可能再載入第二段字型，不能只等第一次 fonts.load。字型在標題畫面出現之後才到，也是靠這個清空量字快取。
globalThis.document?.fonts?.addEventListener?.('loadingdone', invalidateTextCaches);

/** 字型載不到或等太久：整場只印一次（之後還是用系統字畫，不會卡住）。 @param {string} reason */
function warnPixelFont(reason) {
  if (pixelFontWarned) return;
  pixelFontWarned = true;
  console.warn(`[font] 俐方體${reason}，先用系統字畫，字型到了再換上`);
}

/**
 * canvas 第一次畫字前先載俐方體；載不到就用系統字，不會卡住（失敗印一次警告）。
 * 只載含空白的那一段（遊戲用得到的字，見 css/tokens.css），其他的字畫面上出現時瀏覽器才下載。
 */
export function ensurePixelFont() {
  if (!pixelFontPromise) {
    const fonts = globalThis.document?.fonts;
    pixelFontPromise = fonts && typeof fonts.load === 'function'
      ? fonts.load('12px "Cubic 11"').then(invalidateTextCaches, (error) => {
        warnPixelFont(`載不到（${error instanceof Error ? error.message : String(error)}）`);
        invalidateTextCaches();
      })
      : Promise.resolve();
  }
  return pixelFontPromise;
}

/**
 * 等俐方體，但最多等 ms 毫秒（不會 reject）。標題畫面不等字型；進遊戲時跟 sprite 一起等這個。
 * 逾時只是不再等，字型照樣在背景載，到了由 loadingdone 清空量字快取。
 * @param {number} [ms]
 * @returns {Promise<void>}
 */
export function waitPixelFont(ms = PIXEL_FONT_WAIT_MS) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => {
      warnPixelFont(` ${ms} ms 內沒有載完`);
      resolve(undefined);
    }, ms);
  });
  return Promise.race([ensurePixelFont(), timeout]).then(() => clearTimeout(timer));
}

/** @typedef {{ w: number, h: number, padX: number, padY: number, textW: number }} TagSize */
/** 同字級不同倍率仍可能有不同留白。換倍率就丟掉舊尺寸，暱稱與浮字也不無限累積。
 * @type {WeakMap<CanvasRenderingContext2D, { revision: number, scale: number, sizes: Map<number, Map<string, TagSize>> }>} */
const tagSizes = new WeakMap();

/**
 * 字牌的字型與尺寸（畫布像素）：設定 ctx.font（像素字、fontPx 大），回傳框的寬高、左右與上下的留白，以及字本身的寬（沒有取整）。
 * 核心的標籤、名牌、浮字，和功能模組在場景上畫的字牌都用這一份量法。
 * @param {CanvasRenderingContext2D} ctx @param {string} text @param {number} fontPx @param {number} s 每世界像素幾個畫布像素
 * @returns {Readonly<TagSize>}
 */
export function measureTag(ctx, text, fontPx, s) {
  ctx.font = `${fontPx}px ${PIXEL_FONT_STACK}`;
  let cache = tagSizes.get(ctx);
  if (!cache || cache.revision !== textRevision || cache.scale !== s) {
    cache = { revision: textRevision, scale: s, sizes: new Map() };
    tagSizes.set(ctx, cache);
  }
  let byText = cache.sizes.get(fontPx);
  if (!byText) {
    byText = new Map();
    cache.sizes.set(fontPx, byText);
  }
  const hit = byText.get(text);
  if (hit) return hit;
  const padX = Math.max(2, Math.round(2 * s));
  const padY = Math.max(1, Math.round(1.5 * s));
  const textW = ctx.measureText(text).width;
  const size = { w: Math.ceil(textW + padX * 2), h: Math.ceil(fontPx + padY * 2), padX, padY, textW };
  if (byText.size >= 256) byText.clear();
  byText.set(text, size);
  return size;
}

/**
 * 小字牌的框（畫布像素）：以 cx 置中、上緣在 topY。會設定 ctx.font。
 * @param {CanvasRenderingContext2D} ctx @param {string} text @param {number} cx @param {number} topY @param {number} fontPx @param {number} s
 * @returns {{ x: number, y: number, w: number, h: number, lifted?: boolean }} lifted 由 floatLift 標
 */
export function tagBox(ctx, text, cx, topY, fontPx, s) {
  const { w, h } = measureTag(ctx, text, fontPx, s);
  return { x: Math.round(cx - w / 2), y: Math.round(topY), w, h };
}

/**
 * 字牌的底色框與置中的字（ctx.font 要先設好）。字的位置由呼叫端給：各種字牌的取整方式不同，畫出來的像素要照舊。
 * @param {CanvasRenderingContext2D} ctx @param {string} text @param {{ x: number, y: number, w: number, h: number }} box
 * @param {number} textX @param {number} textY @param {string} bg @param {string} fg
 */
function fillTag(ctx, text, box, textX, textY, bg, fg) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = bg;
  ctx.fillRect(box.x, box.y, box.w, box.h);
  ctx.fillStyle = fg;
  ctx.fillText(text, textX, textY);
}

/**
 * 畫 tagBox 量好的字牌（ctx.font 要是同一個）。
 * @param {CanvasRenderingContext2D} ctx @param {string} text @param {{ x: number, y: number, w: number, h: number }} box
 * @param {{ bg?: string, fg?: string }} [style]
 */
export function paintTag(ctx, text, box, style = {}) {
  const { bg = 'rgba(26, 28, 44, 0.8)', fg = COLORS.paper } = style;
  fillTag(ctx, text, box, Math.round(box.x + box.w / 2), Math.round(box.y + box.h / 2), bg, fg);
}

/**
 * 以 (cx, cy) 為中心的小字牌（畫布像素），給功能模組在場景上畫編號、狀態章這類字牌。
 * 要靠邊的先用 measureTag 量寬、自己夾好 cx 再傳進來。
 * @param {CanvasRenderingContext2D} ctx @param {string} text @param {number} cx @param {number} cy
 * @param {number} fontPx 字的大小 @param {number} s 每世界像素幾個畫布像素 @param {{ bg: string, fg: string }} colors 底色與字色
 */
export function drawChip(ctx, text, cx, cy, fontPx, s, { bg, fg }) {
  const { w, h } = measureTag(ctx, text, fontPx, s);
  fillTag(ctx, text, { x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), w, h }, Math.round(cx), Math.round(cy), bg, fg);
}

/**
 * 名牌和碎念由下往上疊。保留未取整的上緣給泡泡與浮字避讓，字牌本身才取整並夾進畫面。
 * @param {CanvasRenderingContext2D} ctx @param {{ name?: string, murmur?: string }} view
 * @param {{ cx: number, top: number, feet: number, cw: number, s: number, bubble?: { sw: number, sh: number } | null }} o
 */
export function layoutHeadTags(ctx, view, { cx, top, feet, cw, s, bubble }) {
  const tagPx = Math.max(8, Math.round(7 * s));
  const name = view.name ? tagBox(ctx, view.name, cx, 0, tagPx, s) : null;
  const murmur = view.murmur ? tagBox(ctx, view.murmur, cx, 0, tagPx, s) : null;
  let tagTop = top;
  if (name) {
    tagTop -= name.h;
    name.y = Math.round(tagTop);
  }
  if (murmur) {
    tagTop -= murmur.h + Math.round(2 * s);
    murmur.y = Math.round(tagTop);
  }
  const w = Math.max(cw * s, name?.w ?? 0, murmur?.w ?? 0, bubble ? Math.round(bubble.sw * s) : 0);
  const y = tagTop - (bubble ? Math.round(bubble.sh * s) : 0);
  const bounds = { x: Math.round(cx - w / 2), y, w: Math.ceil(w), h: Math.max(0, feet - y) };
  return { name, murmur, tagTop, tagPx, bounds };
}

/** @param {CanvasRenderingContext2D} ctx @param {string} text @param {ReturnType<typeof tagBox>} box
 * @param {number} s @param {{ bg?: string, fg?: string }} style */
export function paintHeadTag(ctx, text, box, s, style) {
  const edge = Math.max(1, Math.round(s));
  box.x = clampSpan(box.x, box.w, edge, ctx.canvas.width - edge);
  paintTag(ctx, text, box, style);
}
