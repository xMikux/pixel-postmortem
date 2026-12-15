// @ts-check
// 版面計算：上下兩條列的高度、縮放倍率、鏡頭、螢幕座標換世界座標、畫布大小，以及排字牌用的框的小工具。
import { textRevision } from './i18n.js';
import { COLORS } from './palette.js';

/** 上方提示列與下方工具列的高度（CSS px），跟美術規格的手機版一樣。 */
const TIP_HEIGHT = 60;
const DOCK_HEIGHT = 64;

/** 矮的橫向畫面（手機橫放 844×390 等，跟 game.css 同一個條件）：提示列併進工具列，只剩一條這麼高的列。 */
const SHORT_LANDSCAPE_MAX_H = 500;
const COMPACT_BAR_HEIGHT = 44;

/** 是不是矮的橫向畫面（兩條列併成一條）。 @param {number} width @param {number} height */
export function compactBars(width, height) {
  return height <= SHORT_LANDSCAPE_MAX_H && width > height;
}

/** 填滿模式的倍率捨到「每個場景像素佔幾個實體像素」的 1/4：每 4 個場景像素剛好對齊實體像素，粗細的分布固定不飄。 */
const FILL_STEP = 4;

/**
 * 填滿模式的倍率：raw = min(寬 / 640, 高 / 360)，再把 raw × dpr（每個場景像素佔幾個實體像素）往下捨到 1/FILL_STEP。
 * 不小於 2（fit ≥ 2 才會用到這裡）。
 * @param {number} raw @param {number} dpr
 */
export function fillScale(raw, dpr = 1, min = 2) {
  const d = dpr > 0 && Number.isFinite(dpr) ? dpr : 1;
  return Math.max(min, Math.floor(raw * d * FILL_STEP + 1e-9) / (d * FILL_STEP));
}

/**
 * 筆電：非觸控、橫向、raw ≥ 這個值時，fit < 2 也整個場景（填滿模式的小數倍率）。
 * 1366×768、1280×800 的瀏覽器內容區約 1366×657、1280×650（raw ≈ 1.8 → 1.75 倍）；再小，疊在場景上的兩條列會蓋掉超過 1/4。
 */
export const LAPTOP_MIN_RAW = 1.5;

/**
 * 縮放與鏡頭：fit = floor(min(寬 / 640, 高 / 360))。
 * fit ≥ 2（筆電、桌機）整個場景置中、不用鏡頭，上下兩條資訊列半透明疊在場景上（原版大螢幕的做法）。
 *   預設「填滿」：用小數倍率 fillScale(min(寬 / 640, 高 / 360), dpr)，保持 16:9 置中，1915×950 是 2.5 倍。
 *   `pixelPerfect: true`（設定面板的「像素完美」）：只用整數倍 fit，1920×1080 是 3 倍、1915×950 退回 2 倍。
 * fit < 2（手機）兩種模式一樣：scale = 2，資訊列各佔一條，鏡頭跟著角色。
 * 手機橫放這種矮的橫向畫面，兩條列併成一條 COMPACT_BAR_HEIGHT 高的列（compactBars）。
 * @param {number} width CSS px
 * @param {number} height CSS px
 * @param {{ w: number, h: number }} world
 * 筆電：`touch: false`（非觸控）、橫向、raw ≥ LAPTOP_MIN_RAW 時，fit < 2 也整個場景，用 fillScale(raw, dpr, 1.5)；
 *   像素完美開著時照舊（scale 2、鏡頭跟著角色）。觸控裝置（預設 `touch: true`）不變。
 * @param {{ pixelPerfect?: boolean, dpr?: number, touch?: boolean }} [opts] dpr 預設 devicePixelRatio
 */
export function layoutFor(width, height, world, { pixelPerfect = false, dpr = globalThis.devicePixelRatio || 1, touch = true } = {}) {
  const raw = Math.min(width / world.w, height / world.h);
  const fit = Math.floor(raw);
  const laptop = fit < 2 && !touch && !pixelPerfect && width > height && raw >= LAPTOP_MIN_RAW;
  const whole = fit >= 2 || laptop;
  const scale = !whole ? 2 : laptop ? fillScale(raw, dpr, LAPTOP_MIN_RAW) : pixelPerfect ? fit : fillScale(raw, dpr);
  const compact = !whole && compactBars(width, height);
  const boardHeight = whole ? height : Math.max(0, height - (compact ? COMPACT_BAR_HEIGHT : TIP_HEIGHT + DOCK_HEIGHT));
  return {
    scale,
    whole,
    compact,
    width: whole ? world.w * scale : width,
    height: whole ? world.h * scale : boardHeight,
    viewW: Math.min(world.w, width / scale),
    viewH: Math.min(world.h, boardHeight / scale),
  };
}

/**
 * 鏡頭左上角：跟著角色，夾在場景範圍內。
 * @param {[number, number] | null} position
 * @param {{ whole: boolean, viewW: number, viewH: number }} layout
 * @param {{ w: number, h: number }} world
 */
export function cameraFor(position, layout, world) {
  if (layout.whole) return { camX: 0, camY: 0 };
  const [x, y] = position ?? [world.w / 2, world.h / 2];
  return {
    camX: Math.max(0, Math.min(x - layout.viewW / 2, world.w - layout.viewW)),
    camY: Math.max(0, Math.min(y - layout.viewH / 2, world.h - layout.viewH)),
  };
}

/**
 * 螢幕座標換成世界座標。
 * @param {number} clientX @param {number} clientY @param {{ left: number, top: number, width: number, height: number }} rect 畫布的 getBoundingClientRect
 * @param {{ camX: number, camY: number, viewW: number, viewH: number }} view
 * @returns {[number, number]}
 */
export function toWorldPoint(clientX, clientY, rect, view) {
  return [
    view.camX + (clientX - rect.left) / rect.width * view.viewW,
    view.camY + (clientY - rect.top) / rect.height * view.viewH,
  ];
}

/**
 * 依 (scale, dpr) 調整 canvas 的大小，scale 可以不是整數。
 * @param {HTMLCanvasElement} canvas @param {number} viewW @param {number} viewH @param {number} scale @param {number} [dpr]
 */
export function fitCanvas(canvas, viewW, viewH, scale, dpr = globalThis.devicePixelRatio || 1) {
  const cssW = Math.round(viewW * scale);
  const cssH = Math.round(viewH * scale);
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  const physW = Math.round(cssW * dpr);
  const physH = Math.round(cssH * dpr);
  if (canvas.width !== physW) canvas.width = physW;
  if (canvas.height !== physH) canvas.height = physH;
}

/**
 * 寬螢幕時上下兩條列半透明疊在場景上，蓋住多少世界像素（標籤要躲開）；手機的兩條列不疊在場景上，是 0。
 * @param {{ whole: boolean, scale: number }} view
 */
export function overlayInsets(view) {
  return view.whole ? { top: TIP_HEIGHT / view.scale, bottom: DOCK_HEIGHT / view.scale } : { top: 0, bottom: 0 };
}

/** 把一段 [start, start + size) 夾進 [lo, hi]；放不下時靠 lo。 @param {number} start @param {number} size @param {number} lo @param {number} hi */
export function clampSpan(start, size, lo, hi) {
  return Math.max(lo, Math.min(start, hi - size));
}

/** 兩個矩形（x、y、w、h）有沒有重疊。 @param {{ x: number, y: number, w: number, h: number }} a @param {{ x: number, y: number, w: number, h: number }} b */
export function rectsOverlap(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** @typedef {{ s: number, x: (x: number) => number, y: (y: number) => number }} Projection */
/** @type {WeakMap<CanvasRenderingContext2D, { camX: number, camY: number, projection: Projection }>} */
const projections = new WeakMap();

/**
 * 功能模組的 draw 掛鉤用：世界座標換到這張畫布（s 是每世界像素幾個畫布像素）。
 * @param {CanvasRenderingContext2D} g @param {{ viewW: number, camX: number, camY: number }} view
 * @param {number} [s] @returns {Projection}
 */
export function viewProjector(g, { viewW, camX, camY }, s = g.canvas.width / viewW) {
  const cached = projections.get(g);
  if (cached?.projection.s === s && cached.camX === camX && cached.camY === camY) return cached.projection;
  /** @type {Projection} */
  const projection = { s, x: (x) => (x - camX) * s, y: (y) => (y - camY) * s };
  projections.set(g, { camX, camY, projection });
  return projection;
}

/**
 * 以 (x, y) 為腳底畫一格。p 為 null 時，座標與尺寸已是畫布像素。
 * @param {CanvasRenderingContext2D} g
 * @param {{ img: CanvasImageSource, sx: number, sy: number, sw: number, sh: number }} fr
 * @param {Projection | null} p @param {number} x @param {number | { top: number }} y 腳底或已算好的圖頂座標
 * @param {number} [w] @param {number} [h]
 */
export function blitSprite(g, fr, p, x, y, w = fr.sw, h = fr.sh) {
  const left = x - w / 2;
  const top = typeof y === 'number' ? y - h : y.top;
  const s = p?.s ?? 1;
  g.drawImage(fr.img, fr.sx, fr.sy, fr.sw, fr.sh,
    Math.round(p ? p.x(left) : left), Math.round(p ? p.y(top) : top), Math.round(w * s), Math.round(h * s));
}

/** @type {WeakMap<CanvasRenderingContext2D, { revision: number, layouts: Map<string, { rows: string[], width: number }> }>} */
const bubbleMeasures = new WeakMap();

/** 按畫布與字型快取泡泡的換行與寬度。
 * @param {CanvasRenderingContext2D} g @param {string} text @param {string} font @param {number} maxW */
export function wrapBubbleLine(g, text, font, maxW) {
  let cache = bubbleMeasures.get(g);
  if (cache?.revision !== textRevision) {
    cache = { revision: textRevision, layouts: new Map() };
    bubbleMeasures.set(g, cache);
  }
  const key = `${font}|${maxW}|${text}`;
  const hit = cache.layouts.get(key);
  if (hit) return hit;
  const words = /[\u3000-鿿]/.test(text) ? [...text] : text.split(/(?<=\s)/);
  /** @type {string[]} */
  const rows = [];
  let row = '';
  for (const word of words) {
    if (row && g.measureText(row + word).width > maxW) {
      rows.push(row.trimEnd());
      row = word.trimStart();
    } else row += word;
  }
  if (row) rows.push(row.trimEnd());
  let width = 0;
  for (const line of rows) width = Math.max(width, g.measureText(line).width);
  const layout = { rows, width };
  if (cache.layouts.size >= 256) cache.layouts.clear();
  cache.layouts.set(key, layout);
  return layout;
}

/** 畫泡泡的底、外框與尖角，回傳取整後的左上角。
 * @param {CanvasRenderingContext2D} g @param {number} cx @param {number} bottom @param {number} s
 * @param {{ w: number, h: number }} size @param {number} tail 尖角占用的世界像素高度 @param {string} bg */
export function paintBubbleBox(g, cx, bottom, s, { w, h }, tail, bg) {
  const left = Math.round(clampSpan(cx - w / 2, w, 2, g.canvas.width - 2));
  const top = Math.round(bottom - h - tail * s);
  const u = Math.max(1, Math.round(s));
  g.fillStyle = COLORS.ink;
  g.fillRect(left - u, top - u, w + u * 2, h + u * 2);
  g.fillStyle = bg;
  g.fillRect(left, top, w, h);
  if (tail) {
    g.fillStyle = COLORS.ink;
    for (let i = 0; i < 4; i++) g.fillRect(Math.round(cx - (4 - i) * u), top + h + i * u, (4 - i) * 2 * u, u);
    g.fillStyle = bg;
    for (let i = 0; i < 3; i++) g.fillRect(Math.round(cx - (3 - i) * u), top + h + i * u, (3 - i) * 2 * u, u);
  }
  return { left, top };
}
