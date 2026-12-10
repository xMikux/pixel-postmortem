// @ts-check
// 畫場景。從 zeabur-rpg 的 public/js/draw.js 與 phone.js 拆出單人用得到的部分：
// 背景 → 氣氛粒子（下層）→ 掃描區 → 目標框 → 物件、偵測器、管理員與角色依 y 排前後 → 氣氛粒子（上層）→ 灰塵星星
// → 血條 → 標籤 → 掃描倒數 → 提示箭頭 → 浮字 → 暱稱、碎念 → 表情泡泡。
// 拿掉了魔法陣、別的玩家、帽子。
// Task RF6b：drawScene 照上面的步驟拆成具名函式（drawBackground、collectObjects、heroFor、labelPainter…），重播專用的步驟在 render-replay.js。
/** @import { DrawView, Game, SceneObject, Sprites } from '../../../types/ctx' */
import { actorPose, drawAmbient, drawBurst, emoteFrame } from './motion.js';
import { dist } from './geom.js';
import { COLORS } from './palette.js';
import { drawDownloadZone, drawHintTwinkle, drawScanNumbers, drawScanZones, lookOf, pushReplayActors, scanning } from './render-replay.js';

// 重播專用的畫法搬到 render-replay.js（Task RF6b）；這三個名字照舊可以從 render.js 匯入
export { CHEST_LOOK, lookOf, scanning } from './render-replay.js';
export { LABEL_OFFSET_Y, paintTag, tagBox }; // 開發版擺位工具共用標籤的錨點、量測與畫法

const HP_BAR_W = 40;
const HP_BAR_H = 6;
export const FLOAT_MS = 1400;
/** 浮字往上飄的總距離（世界 px）。 */
export const FLOAT_RISE = 14;

/** 畫布上的像素字（俐方體 11 號，載不到用等寬字）。 */
export const PIXEL_FONT_STACK = '"Cubic 11", ui-monospace, monospace';
const NONE_ELLIPSE_OFFSET_Y = 11;
const NONE_ELLIPSE_W = 22;
const NONE_ELLIPSE_H = 12;
const LABEL_OFFSET_Y = 2;
// 門的標記（Task FX5）：`mark: "exit"` 背景本來就畫了門或出口，不畫東西，只在靠近時顯示名牌與小箭頭；
// `mark: "mat"` 背景沒有門，畫一塊發光的地墊＋箭頭（`dir` 指出口方向，`tint` 換顏色）。沒有 mark 的照舊畫金色圓圈。
const DOOR_MAT_W = 28;
const DOOR_MAT_H = 12;
const DOOR_HINT_RADIUS = 80;
const DOOR_TINTS = /** @type {Record<string, string>} */ ({ gold: '#ffcd75', cyan: '#73eff7', lime: '#a7f070', rose: '#ef7d57' });
/** 7×4 的箭頭（朝上），其他方向由它轉出來。 */
const ARROW_UP = ['...#...', '..###..', '.##.##.', '##...##'];

/** 上方提示列與下方工具列的高度（CSS px），跟美術規格的手機版一樣。 */
export const TIP_HEIGHT = 60;
export const DOCK_HEIGHT = 64;
/** 矮的橫向畫面（手機橫放 844×390 等，跟 game.css 同一個條件）：提示列併進工具列，只剩一條這麼高的列（Task FX1）。 */
export const SHORT_LANDSCAPE_MAX_H = 500;
export const COMPACT_BAR_HEIGHT = 44;
/** 標籤跟角色重疊時的不透明度（標籤調淡，看得到底下的角色；Task FX1）。 */
export const LABEL_BEHIND_ALPHA = 0.35;

/** 是不是矮的橫向畫面（兩條列併成一條）。 @param {number} width @param {number} height */
export function compactBars(width, height) {
  return height <= SHORT_LANDSCAPE_MAX_H && width > height;
}

/** @type {Promise<void> | null} */
let pixelFontPromise = null;

/** canvas 第一次畫字前先載俐方體；載不到就用系統字，不會卡住。 */
export function ensurePixelFont() {
  if (!pixelFontPromise) {
    const fonts = globalThis.document?.fonts;
    pixelFontPromise = fonts && typeof fonts.load === 'function'
      ? fonts.load('12px "Cubic 11"').then(() => {}, () => {})
      : Promise.resolve();
  }
  return pixelFontPromise;
}

/** 填滿模式的倍率捨到「每個場景像素佔幾個實體像素」的 1/4（Task FX14）：每 4 個場景像素剛好對齊實體像素，粗細的分布固定不飄。 */
export const FILL_STEP = 4;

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
 * 筆電（Task FX21）：非觸控、橫向、raw ≥ 這個值時，fit < 2 也整個場景（填滿模式的小數倍率）。
 * 1366×768、1280×800 的瀏覽器內容區約 1366×657、1280×650（raw ≈ 1.8 → 1.75 倍）；再小，疊在場景上的兩條列會蓋掉超過 1/4。
 */
export const LAPTOP_MIN_RAW = 1.5;

/**
 * 縮放與鏡頭：fit = floor(min(寬 / 640, 高 / 360))。
 * fit ≥ 2（筆電、桌機）整個場景置中、不用鏡頭，上下兩條資訊列半透明疊在場景上（原版大螢幕的做法）。
 *   預設「填滿」（Task FX14）：用小數倍率 fillScale(min(寬 / 640, 高 / 360), dpr)，保持 16:9 置中，1915×950 是 2.5 倍。
 *   `pixelPerfect: true`（設定面板的「像素完美」）：只用整數倍 fit，1920×1080 是 3 倍、1915×950 退回 2 倍。
 * fit < 2（手機）兩種模式一樣：scale = 2，資訊列各佔一條，鏡頭跟著角色。
 * 手機橫放這種矮的橫向畫面，兩條列併成一條 COMPACT_BAR_HEIGHT 高的列（compactBars）。
 * @param {number} width CSS px
 * @param {number} height CSS px
 * @param {{ w: number, h: number }} world
 * 筆電（Task FX21）：`touch: false`（非觸控）、橫向、raw ≥ LAPTOP_MIN_RAW 時，fit < 2 也整個場景，用 fillScale(raw, dpr, 1.5)；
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
 * 物件的圖高（世界像素），點選用。`sprite: "none"` 的視覺中心在 (x, y − 11)。
 * @param {SceneObject} obj @param {Sprites | null | undefined} sprites @param {number} [spriteScale]
 */
export function objectHeight(obj, sprites, spriteScale = 1) {
  if (obj.sprite === 'none') return obj.mark === 'mat' ? matSize(obj, sprites, spriteScale)[1] : NONE_ELLIPSE_OFFSET_Y * 2;
  const fr = sprites?.frame?.(/** @type {string} */ (obj.sprite), 0);
  return (fr ? fr.sh : 20) * spriteScale;
}

/**
 * 地墊的大小（世界像素）：有 `markSprite`（主控畫的門標記圖，Task FX9）就用圖的寬高，沒有就是程式畫的 28×12。
 * @param {SceneObject} obj @param {Sprites | null | undefined} sprites @param {number} [spriteScale] @returns {[number, number]}
 */
function matSize(obj, sprites, spriteScale = 1) {
  const fr = obj.markSprite ? sprites?.frame?.(obj.markSprite, 0) : null;
  return fr ? [fr.sw * spriteScale, fr.sh * spriteScale] : [DOOR_MAT_W, DOOR_MAT_H];
}

/**
 * 小字牌的框（畫布像素）：以 cx 置中、上緣在 topY。會設定 ctx.font。
 * @param {CanvasRenderingContext2D} ctx @param {string} text @param {number} cx @param {number} topY @param {number} fontPx @param {number} s
 * @returns {{ x: number, y: number, w: number, h: number, lifted?: boolean }} lifted 由 floatLift 標
 */
function tagBox(ctx, text, cx, topY, fontPx, s) {
  ctx.font = `${fontPx}px ${PIXEL_FONT_STACK}`;
  const padX = Math.max(2, Math.round(2 * s));
  const padY = Math.max(1, Math.round(1.5 * s));
  const w = Math.ceil(ctx.measureText(text).width + padX * 2);
  const h = Math.ceil(fontPx + padY * 2);
  return { x: Math.round(cx - w / 2), y: Math.round(topY), w, h };
}

/**
 * 畫 tagBox 量好的字牌（ctx.font 要是同一個）。
 * @param {CanvasRenderingContext2D} ctx @param {string} text @param {{ x: number, y: number, w: number, h: number }} box
 * @param {{ bg?: string, fg?: string }} [style]
 */
function paintTag(ctx, text, box, style = {}) {
  const { bg = 'rgba(26, 28, 44, 0.8)', fg = COLORS.paper } = style;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = bg;
  ctx.fillRect(box.x, box.y, box.w, box.h);
  ctx.fillStyle = fg;
  ctx.fillText(text, Math.round(box.x + box.w / 2), Math.round(box.y + box.h / 2));
}

/**
 * 深色半透明底的小字牌。
 * @param {CanvasRenderingContext2D} ctx @param {string} text @param {number} cx @param {number} topY @param {number} fontPx @param {number} s
 * @param {{ bg?: string, fg?: string }} [style]
 */
function drawTag(ctx, text, cx, topY, fontPx, s, style = {}) {
  const box = tagBox(ctx, text, cx, topY, fontPx, s);
  const edge = Math.max(1, Math.round(s));
  box.x = clampSpan(box.x, box.w, edge, ctx.canvas.width - edge); // 角色站在畫面邊緣時，頭上的名牌與碎念不被切掉（Task FX24）
  paintTag(ctx, text, box, style);
}

/** 浮字要在角色頭上那一疊（名牌、碎念、表情泡泡）上方多少（世界 px；2 倍時 12 px，Task FX21）。 */
export const FLOAT_HEAD_GAP = 6;

/** 浮字離頭上那一疊的間距（畫布像素）：`FLOAT_HEAD_GAP` 世界 px × 倍率，至少 12。 @param {number} s 倍率 */
export const floatGap = (s) => Math.max(12, Math.round(FLOAT_HEAD_GAP * s));

/**
 * 角色頭上那一疊的框（畫布像素，Task FX21）：上緣＝名牌、碎念、表情泡泡最上面，下緣＝腳底；寬＝其中最寬的。
 * 算法跟 drawScene 第 7、8 步畫名牌與泡泡的位置一樣。
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ name?: string, murmur?: string }} view
 * @param {{ cx: number, top: number, feet: number, cw: number, s: number, bubble?: { sw: number, sh: number } | null }} o
 */
export function headStackBox(ctx, view, { cx, top, feet, cw, s, bubble }) {
  const tagPx = Math.max(8, Math.round(7 * s));
  const tagH = tagPx + Math.max(1, Math.round(1.5 * s)) * 2;
  let y = top;
  let w = cw * s;
  if (view.name) { y -= tagH; w = Math.max(w, tagBox(ctx, view.name, cx, y, tagPx, s).w); }
  if (view.murmur) { y -= tagH + Math.round(2 * s); w = Math.max(w, tagBox(ctx, view.murmur, cx, y, tagPx, s).w); }
  if (bubble) { y -= Math.round(bubble.sh * s); w = Math.max(w, Math.round(bubble.sw * s)); }
  return { x: Math.round(cx - w / 2), y, w: Math.ceil(w), h: Math.max(0, feet - y) };
}

/**
 * 浮字要整組往上推多少（畫布像素，≥ 0；Task FX21）。boxes 是還沒往上飄時的框；
 * 跟 avoid 左右重疊、又不是整個在 avoid 下面的，標上 lifted，推到底邊比 avoid 上緣高 gap。同一組一起推，疊好的行距不變。
 * @param {{ x: number, y: number, w: number, h: number, lifted?: boolean }[]} boxes
 * @param {{ x: number, y: number, w: number, h: number }} avoid @param {number} gap
 */
export function floatLift(boxes, avoid, gap) {
  let dy = 0;
  for (const box of boxes) {
    box.lifted = box.x < avoid.x + avoid.w && box.x + box.w > avoid.x && box.y < avoid.y + avoid.h;
    if (box.lifted) dy = Math.max(dy, box.y + box.h - (avoid.y - gap));
  }
  return dy;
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

/**
 * 這一幀要畫哪些標籤（Task FX2）。寬螢幕全部畫；跟鏡頭時只畫離玩家 radius 以內的。
 * 場景設了 `labels: { radius, max }` 時，不管寬窄都只畫 radius 以內、最近的 max 個（面對的那個一定畫）。
 * @param {{ obj: SceneObject, label: string }[]} labels @param {import('./geom.js').Vec} pos 玩家位置
 * @param {{ whole: boolean, focusId?: string, radius: number, near?: { radius?: number, max?: number } }} opts
 */
export function labelsToDraw(labels, pos, { whole, focusId, radius, near }) {
  if (whole && !near) return labels;
  const r = near?.radius ?? radius;
  const close = labels.map((l) => ({ l, d: dist(pos, [l.obj.x, l.obj.y]) }))
    .filter(({ l, d }) => l.obj.id === focusId || d <= r);
  if (!near?.max) return close.map(({ l }) => l);
  close.sort((a, b) => Number(b.l.obj.id === focusId) - Number(a.l.obj.id === focusId) || a.d - b.d);
  const keep = new Set(close.slice(0, near.max).map(({ l }) => l));
  return labels.filter((l) => keep.has(l));
}

/** 兩個矩形（x、y、w、h）有沒有重疊。 @param {{ x: number, y: number, w: number, h: number }} a @param {{ x: number, y: number, w: number, h: number }} b */
export function rectsOverlap(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function prefersReducedMotion() {
  return Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
}

/** 物件 `gray: true` 用的灰階圖（Task FX22），每張圖只轉一次。 @type {WeakMap<object, any>} */
const grayCache = new WeakMap();

/**
 * 把圖轉成灰階（亮度 0.299 R + 0.587 G + 0.114 B，透明度不變）。不能讀像素時（沒有 DOM、跨來源）回傳原圖。
 * @param {any} img
 */
export function grayImage(img) {
  if (!img || typeof document === 'undefined') return img;
  const hit = grayCache.get(img);
  if (hit) return hit;
  let out;
  try {
    const c = document.createElement('canvas');
    c.width = img.naturalWidth || img.width;
    c.height = img.naturalHeight || img.height;
    const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    g.drawImage(img, 0, 0);
    const data = g.getImageData(0, 0, c.width, c.height);
    const px = data.data;
    for (let i = 0; i < px.length; i += 4) {
      const v = Math.round(px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114);
      px[i] = v;
      px[i + 1] = v;
      px[i + 2] = v;
    }
    g.putImageData(data, 0, 0);
    out = c;
  } catch {
    out = img;
  }
  grayCache.set(img, out);
  return out;
}

/**
 * 箭頭的像素（世界像素，相對於箭頭左上角）：dir 是 up／down／left／right。
 * @param {string} [dir] @returns {[number, number][]}
 */
export function arrowPixels(dir = 'up') {
  /** @type {[number, number][]} */
  const out = [];
  ARROW_UP.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch !== '#') return;
    if (dir === 'down') out.push([x, 3 - y]);
    else if (dir === 'left') out.push([y, x]);
    else if (dir === 'right') out.push([3 - y, x]);
    else out.push([x, y]);
  }));
  return out;
}

/** 門的名牌要不要畫：背景出口（mark: exit）只在靠近或面對時畫。 @param {SceneObject} obj @param {import('./geom.js').Vec} pos @param {string | undefined} focusId */
export function doorLabelShown(obj, pos, focusId) {
  if (!obj?.door || obj.mark !== 'exit') return true;
  return obj.id === focusId || dist(pos, [obj.x, obj.y]) <= DOOR_HINT_RADIUS;
}

/**
 * 以 (cx, cy) 為中心畫箭頭（畫布像素），u 是一個世界像素的大小。
 * @param {CanvasRenderingContext2D} ctx @param {string | undefined} dir @param {number} cx @param {number} cy @param {number} u
 * @param {string} color @param {string | null} [outline] 外框的顏色（沒有就不畫）
 */
function paintArrow(ctx, dir, cx, cy, u, color, outline) {
  const vertical = dir === 'up' || dir === 'down' || !dir;
  const aw = vertical ? 7 : 4;
  const ah = vertical ? 4 : 7;
  const x0 = Math.round(cx - aw * u / 2);
  const y0 = Math.round(cy - ah * u / 2);
  const pixels = arrowPixels(dir);
  if (outline) {
    ctx.fillStyle = outline;
    for (const [x, y] of pixels) ctx.fillRect(x0 + (x - 1) * u, y0 + (y - 1) * u, u * 3, u * 3);
  }
  ctx.fillStyle = color;
  for (const [x, y] of pixels) ctx.fillRect(x0 + x * u, y0 + y * u, u, u);
}

/**
 * 畫門的標記（Task FX5）。回傳 true＝畫了。
 * @param {CanvasRenderingContext2D} ctx @param {SceneObject} obj
 * @param {{ wx: (x: number) => number, wy: (y: number) => number, s: number, now: number, reduced: boolean,
 *   locked: boolean | undefined, near: boolean, sprites?: any, spriteScale?: number }} o
 */
function drawDoorMark(ctx, obj, { wx, wy, s, now, reduced, locked, near, sprites, spriteScale = 1 }) {
  const u = Math.max(1, Math.round(s));
  const tint = locked ? COLORS.steel : DOOR_TINTS[obj.tint ?? ''] ?? COLORS.gold;
  if (obj.mark === 'exit') {
    // 背景的出口：門出現後一直有一個小箭頭指出口的方向（主控 12/9 決定，免得找不到；名牌仍然靠近才顯示），
    // 慢慢上下晃（減少動態效果時不晃），遠一點時淡一點
    const bob = reduced ? 0 : Math.round(Math.sin(now / 260) * 1.5);
    const [dx, dy] = obj.dir === 'down' ? [0, bob] : obj.dir === 'left' ? [-bob, 0] : obj.dir === 'right' ? [bob, 0] : [0, -bob];
    ctx.save();
    ctx.globalAlpha = near ? 0.9 : 0.6;
    paintArrow(ctx, obj.dir, wx(obj.x + dx), wy(obj.y - 20 + dy), u, tint, COLORS.ink);
    ctx.restore();
    return true;
  }
  const pad = obj.mark === 'mat' && obj.markSprite ? sprites?.frame?.(obj.markSprite, 0) : null;
  if (pad) {
    // 主控畫的門標記圖（Task FX9，48×32）：底邊中心對門的座標，當地板畫；上面一個指出口方向的小箭頭
    const w = pad.sw * spriteScale;
    const h = pad.sh * spriteScale;
    ctx.save();
    ctx.globalAlpha = locked ? 0.6 : 1;
    ctx.drawImage(pad.img, pad.sx, pad.sy, pad.sw, pad.sh, Math.round(wx(obj.x - w / 2)), Math.round(wy(obj.y - h)), Math.round(w * s), Math.round(h * s));
    ctx.globalAlpha = locked ? 0.6 : 1;
    // 圖本身已經有顏色（青色的傳送台、黃黑的格柵…），箭頭用白色＋深色外框才看得清楚
    paintArrow(ctx, obj.dir, wx(obj.x), wy(obj.y - h / 2), u, locked ? COLORS.steel : COLORS.paper, COLORS.ink);
    ctx.restore();
    return true;
  }
  if (obj.mark === 'mat') {
    // 發光的地墊：深色底、亮框、裡面一層慢慢呼吸的光，中間一個箭頭
    const x0 = Math.round(wx(obj.x - DOOR_MAT_W / 2));
    const y0 = Math.round(wy(obj.y - DOOR_MAT_H));
    const w = Math.round(DOOR_MAT_W * s);
    const h = Math.round(DOOR_MAT_H * s);
    const pulse = reduced || locked ? 0.5 : 0.5 + 0.5 * Math.sin(now / 420);
    ctx.save();
    if (!locked) {
      // 地上一圈淡淡的光（地墊比背景亮一點，遠遠就看得到）
      const glow = ctx.createRadialGradient(x0 + w / 2, y0 + h / 2, 0, x0 + w / 2, y0 + h / 2, w * 0.8);
      glow.addColorStop(0, tint);
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.globalAlpha = 0.18 + 0.14 * pulse;
      ctx.fillStyle = glow;
      ctx.fillRect(x0 - w * 0.3, y0 - h * 0.6, w * 1.6, h * 2.2);
    }
    ctx.globalAlpha = locked ? 0.55 : 0.85;
    ctx.fillStyle = COLORS.ink;
    ctx.fillRect(x0, y0, w, h);
    ctx.globalAlpha = (locked ? 0.15 : 0.18 + 0.22 * pulse);
    ctx.fillStyle = tint;
    ctx.fillRect(x0 + u, y0 + u, w - 2 * u, h - 2 * u);
    ctx.globalAlpha = locked ? 0.6 : 1;
    ctx.strokeStyle = tint;
    ctx.lineWidth = u;
    ctx.strokeRect(x0 + u / 2, y0 + u / 2, w - u, h - u);
    // 四個角各一點亮的
    ctx.fillStyle = COLORS.paper;
    ctx.globalAlpha = locked ? 0.3 : 0.5 + 0.5 * pulse;
    for (const [cx, cy] of [[x0, y0], [x0 + w - u, y0], [x0, y0 + h - u], [x0 + w - u, y0 + h - u]]) ctx.fillRect(cx, cy, u, u);
    ctx.globalAlpha = locked ? 0.6 : 1;
    paintArrow(ctx, obj.dir, wx(obj.x), wy(obj.y - DOOR_MAT_H / 2), u, tint);
    ctx.restore();
    return true;
  }
  return false;
}

/**
 * 這一幀畫場景要用的東西（drawScene 開頭算好，傳給每一步；Task RF6b）。wx／wy 把世界座標換成畫布像素（s 是一個世界像素佔幾個畫布像素）。
 * ambient 記氣氛粒子這一幀畫了幾顆（下層、上層共用手機的額度）。
 * @typedef {{
 *   ctx: CanvasRenderingContext2D, game: Game, sprites: Sprites | null, view: DrawView,
 *   content: Game['content'], scene: Game['scene'], player: Game['player'], world: Game['content']['world'],
 *   spriteScale: number, now: number, s: number, camX: number, camY: number, viewW: number, viewH: number,
 *   reduced: boolean, objects: SceneObject[], replay: any, rdef: any, scanOn: boolean, motion: any,
 *   wx: (x: number) => number, wy: (y: number) => number,
 *   fxLayer: DrawView['fxLayer'] | null, ambient: { phone: boolean, budget: number, draws: number },
 * }} Frame
 */
/** 依 y 排前後畫的東西（同 y 時 tie 小的先畫）。 @typedef {{ y: number, tie: number, draw: () => void }} Entity */
/**
 * 自己的角色這一幀的位置與姿勢（標籤、浮字、名牌、表情泡泡都要用）。
 * @typedef {{ px: number, py: number, pose: any, cw: number, ch: number, charTop: number, headY: number, hatHeight: number }} Hero
 */

/**
 * 算出這一幀的 Frame。
 * @param {CanvasRenderingContext2D} ctx @param {Game} game @param {Sprites | null} sprites @param {DrawView} view
 * @returns {Frame}
 */
function frameFor(ctx, game, sprites, view) {
  const { content, scene, player } = game;
  const world = content.world;
  const { now, scale, camX, camY, viewW, viewH } = view;
  const dpr = ctx.canvas.width / (viewW * scale) || 1;
  const s = scale * dpr;
  const replay = view.replay ?? null;
  const motion = content.motion
    ? { ...content.motion, worldWidth: world.w, emoteDuration: content.emotes?.showMs ?? content.motion.breatheMs }
    : null;
  // 氣氛粒子：寬螢幕畫整個場景的顆數，手機只畫鏡頭裡的幾顆
  const phone = !view.whole;
  return {
    ctx, game, sprites, view, content, scene, player, world, now, s, camX, camY, viewW, viewH, replay, motion,
    spriteScale: world.spriteScale ?? 1,
    reduced: view.reduced ?? prefersReducedMotion(),
    objects: view.objects ?? scene.objects,
    rdef: replay?.def ?? null,
    scanOn: scanning(replay),
    wx: (x) => (x - camX) * s,
    wy: (y) => (y - camY) * s,
    // 特效模組（features/fx.js）給了 view.fxLayer，就由它畫氣氛粒子與灰塵，核心這兩段不畫
    fxLayer: typeof view.fxLayer === 'function' ? view.fxLayer : null,
    ambient: { phone, budget: phone ? motion?.ambient?.phoneDraws ?? 12 : Infinity, draws: 0 },
  };
}

/**
 * 畫場景（每一幀）。步驟的順序就是前後層次，拆成具名函式之前是一整段（Task RF6b）；重播專用的步驟在 render-replay.js。
 * @param {CanvasRenderingContext2D} ctx
 * @param {Game} game 執行中的遊戲狀態（game.js 的 game）
 * @param {Sprites | null} sprites 圖還沒載好或載不到時是 null
 * @param {DrawView} view 每一幀的選項（game.js 組好、經過 drawOptions 掛鉤；欄位見 types/ui.d.ts）
 */
export function drawScene(ctx, game, sprites, view) {
  const f = frameFor(ctx, game, sprites, view);
  drawBackground(f); //                              1. 背景
  drawAmbientPass(f, 'under'); //                       氣氛粒子（下層）
  const scanNumbers = drawScanZones(f); //            1b. 掃描區（重播）
  drawDownloadZone(f); //                             1c. 下載區（重播）
  drawMarker(f); //                                   2. 點地板的目標框
  const { entities, labels, tops, bars } = collectObjects(f); // 3. 物件、偵測器、管理員與角色依 y 排前後
  pushReplayActors(f, entities);
  const hero = heroFor(f);
  entities.push(hero.entity);
  entities.sort((a, b) => a.y - b.y || a.tie - b.tie);
  for (const entity of entities) entity.draw();
  drawAmbientPass(f, 'over'); //                        氣氛粒子（上層）與灰塵星星
  drawBars(f, bars); //                               4a. 血條與翻找進度
  const painter = labelPainter(f, hero, labels); //   4b. 標籤（labelOnTop 的留到第 9 步）
  for (const { obj, label } of painter.shown) if (!obj.labelOnTop) painter.paint(obj, label, false);
  drawScanNumbers(f, scanNumbers); //                 4c. 掃描倒數（重播）
  drawHintTwinkle(f, tops); //                        5. 重播的提示目標閃星星
  drawFocusArrow(f, tops); //                            走得到的那個東西頭上的箭頭
  drawFloats(f, hero); //                             6. 浮字
  const tagTop = drawHeadTags(f, hero); //            7. 暱稱與龍的碎念
  drawBubble(f, hero, tagTop); //                     8. 表情泡泡
  // 9. labelOnTop 的標籤（主線的東西，例如廣場的三根柱子）：畫在角色、名牌、舉著的道具之上，不調淡（Task FX17，T2 N10）
  for (const { obj, label } of painter.shown) if (obj.labelOnTop) painter.paint(obj, label, true);
}

/** 1. 清畫布、畫背景（沒有背景圖就畫一塊石板色）。 @param {Frame} f */
function drawBackground(f) {
  const { ctx, scene, sprites, now, world, wx, wy } = f;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = 1;
  ctx.fillStyle = COLORS.ink;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const bg = scene.bg ? sprites?.frame?.(scene.bg, now) : null;
  const bx0 = Math.round(wx(0));
  const by0 = Math.round(wy(0));
  const bw = Math.round(wx(world.w)) - bx0;
  const bh = Math.round(wy(world.h)) - by0;
  if (bg) {
    ctx.drawImage(bg.img, bg.sx, bg.sy, bg.sw, bg.sh, bx0, by0, bw, bh);
  } else {
    ctx.fillStyle = COLORS.slate;
    ctx.fillRect(bx0, by0, bw, bh);
  }
}

/**
 * 氣氛粒子：'under' 畫在物件與角色之下，'over' 畫在之上（再加互動的灰塵星星）。
 * 有 fxLayer 就交給特效模組；沒有時核心自己畫（減少動態效果時不畫），兩層共用手機的顆數額度。
 * @param {Frame} f @param {'under' | 'over'} pass
 */
function drawAmbientPass(f, pass) {
  const { ctx, view, motion, reduced, scene, game, now, world, wx, wy, s, camX, camY, viewW, viewH, ambient } = f;
  if (f.fxLayer) { f.fxLayer(pass, ctx, view); return; }
  if (!motion || reduced || (pass === 'under' && !scene.ambient)) return;
  ambient.draws += drawAmbient(ctx, scene.ambient, motion, game.sceneId, now, world, wx, wy, s, pass === 'over',
    ambient.phone, camX, camY, viewW, viewH, ambient.budget - ambient.draws);
  if (pass === 'over') drawBurst(ctx, game.visual, motion, now, wx, wy, s);
}

/** 2. 點地板的目標框（白色方框，走到就消失）。 @param {Frame} f */
function drawMarker(f) {
  const { ctx, player, s, wx, wy } = f;
  if (!player.marker) return;
  const [tx, ty] = player.marker;
  const size = Math.round(12 * s);
  ctx.save();
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = COLORS.paper;
  ctx.lineWidth = Math.max(1, Math.round(s));
  ctx.strokeRect(Math.round(wx(tx) - size / 2), Math.round(wy(ty) - size / 2), size, size);
  ctx.restore();
}

/**
 * 3. 場景物件：算出每件的圖、圖頂（tops，給箭頭與星星用）、要畫的標籤、血條，並排進 entities。
 * @param {Frame} f
 */
function collectObjects(f) {
  const { objects, sprites, spriteScale, now, player, view, rdef } = f;
  /** @type {Entity[]} */
  const entities = [];
  /** @type {{ obj: SceneObject, label: string }[]} */
  const labels = [];
  /** @type {Map<string, number>} */
  const tops = new Map();
  /** @type {{ x: number, topY: number, ratio: number, color: string }[]} */
  const bars = [];
  for (const obj of objects) {
    const look = /** @type {{ sprite: string, label: string, alpha: number, clock?: number }} */ (
      obj.act ? lookOf(obj, now, sprites?.meta) : { sprite: obj.sprite, label: obj.label, alpha: obj.alpha ?? 1 }); // alpha：物件的選填欄位（Task FX22）
    let fr = null;
    let [w, h] = obj.mark === 'mat' ? matSize(obj, sprites, spriteScale) : [NONE_ELLIPSE_W, NONE_ELLIPSE_OFFSET_Y + NONE_ELLIPSE_H / 2];
    if (look.sprite !== 'none') {
      fr = sprites?.frame?.(look.sprite, look.clock ?? now) ?? null;
      w = (fr ? fr.sw : 20) * spriteScale;
      h = (fr ? fr.sh : 20) * spriteScale;
    }
    const topY = obj.y - h;
    tops.set(obj.id, topY);
    if (look.label && !obj.hideLabel && doorLabelShown(obj, player.pos, view.focus?.id)) labels.push({ obj, label: look.label }); // hideLabel：模組暫時不畫這個標籤（Task FX17）
    if (obj.act && Number.isFinite(obj.maxHp) && !obj.cleared) {
      const ratio = /** @type {number} */ (obj.hp) / /** @type {number} */ (obj.maxHp); // 有 maxHp 的重播物件都有 hp
      bars.push({ x: obj.x, topY, ratio, color: ratio < 0.5 ? COLORS.gold : COLORS.lime });
    } else if (obj.act && obj.searched && !obj.done && !obj.cleared && rdef?.clicks) {
      bars.push({ x: obj.x, topY, ratio: obj.searched / rdef.clicks, color: COLORS.gold });
    }
    entities.push({
      y: obj.door && obj.mark === 'mat' ? -Infinity : obj.y, // 地墊是地板上的東西，畫在所有角色、物件底下
      tie: 1,
      draw: () => drawObject(f, obj, look, fr, w, h, topY),
    });
  }
  return { entities, labels, tops, bars };
}

/**
 * 畫一件物件：`sprite: "none"` 畫門的標記；有圖畫圖（alpha、gray）；圖還沒載好畫一塊鋼灰色。
 * @param {Frame} f @param {SceneObject} obj @param {{ sprite: string, alpha: number }} look @param {any} fr
 * @param {number} w @param {number} h @param {number} topY
 */
function drawObject(f, obj, look, fr, w, h, topY) {
  const { ctx, s, wx, wy } = f;
  if (look.sprite === 'none') {
    drawDoorRing(f, obj);
  } else if (fr) {
    ctx.save();
    ctx.globalAlpha = look.alpha;
    ctx.drawImage(obj.gray ? grayImage(fr.img) : fr.img, fr.sx, fr.sy, fr.sw, fr.sh, // gray：灰階（Task FX22）
      Math.round(wx(obj.x - w / 2)), Math.round(wy(topY)), Math.round(w * s), Math.round(h * s));
    ctx.restore();
  } else {
    ctx.fillStyle = COLORS.steel;
    ctx.fillRect(Math.round(wx(obj.x - w / 2)), Math.round(wy(topY)), Math.round(w * s), Math.round(h * s));
  }
}

/** `sprite: "none"` 的物件：門有 mark 就畫門的標記；沒有 mark 的畫金色橢圓環。 @param {Frame} f @param {SceneObject} obj */
function drawDoorRing(f, obj) {
  const { ctx, game, player, view, s, now, reduced, wx, wy, sprites, spriteScale } = f;
  const locked = obj.door && game.doorOpen && !game.doorOpen(obj);
  const near = obj.id === view.focus?.id || dist(player.pos, [obj.x, obj.y]) <= DOOR_HINT_RADIUS;
  if (obj.door && drawDoorMark(ctx, obj, { wx, wy, s, now, reduced, locked, near, sprites, spriteScale })) return;
  // 沒有 mark 的門：在 (x, y − 11) 畫金色橢圓環，每 600 ms 明暗交替；鎖著的門畫灰色
  const bright = reduced || Math.floor(now / 600) % 2 === 0;
  ctx.save();
  ctx.globalAlpha = locked ? 0.6 : bright ? 1 : 0.35;
  ctx.strokeStyle = locked ? COLORS.steel : COLORS.gold;
  ctx.lineWidth = Math.max(1, Math.round(s));
  ctx.beginPath();
  ctx.ellipse(Math.round(wx(obj.x)), Math.round(wy(obj.y - NONE_ELLIPSE_OFFSET_Y)),
    Math.round(NONE_ELLIPSE_W / 2 * s), Math.round(NONE_ELLIPSE_H / 2 * s), 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/**
 * 3. 自己的角色（重播時是半透明的攻擊者影子）：算姿勢、圖、頭頂與舉著的道具，回傳要排進 entities 的那一筆。
 * @param {Frame} f @returns {Hero & { entity: Entity }}
 */
function heroFor(f) {
  const { content, scene, player, game, view, motion, sprites, spriteScale, now, reduced, world } = f;
  const [px, py] = player.pos;
  const object = player.actObj ?? null;
  const actor = { id: 'player', from: player.pos, to: player.moving ? player.heading : player.pos, t0: now };
  const pose = motion
    ? actorPose(game.visual, motion, actor, player.pos, scene, null, object, now, reduced, world.speed)
    : { face: 'left', sx: 1, sy: 1, offsetX: 0, offsetY: 0, lift: 0, alpha: 1, bubble: '', bubbleAge: 0, flash: false, moving: player.moving };
  const kind = view.kind ?? content.player.kind;
  const charFr = sprites?.charFrame?.(kind, content.player.hue ?? 0, { moving: player.moving, now }) ?? null;
  const cw = (charFr ? charFr.sw : 32) * spriteScale;
  const ch = (charFr ? charFr.sh : 32) * spriteScale;
  const charTop = py + pose.offsetY - pose.lift - ch * pose.sy;
  const headY = charTop + (charFr?.headTop ?? 0) * spriteScale * pose.sy;
  // 舉在頭上的道具（features/eggs.js 的 drawOptions 給 view.hat）：sink 是底部壓進頭頂多少（負的＝浮在頭上）
  const hatFr = view.hat ? sprites?.frame?.(view.hat.sprite, now) ?? null : null;
  const hatHeight = hatFr ? (hatFr.sh - (view.hat?.sink ?? 0)) * spriteScale : 0;
  /** @type {Hero} */
  const hero = { px, py, pose, cw, ch, charTop, headY, hatHeight };
  const draw = () => {
    drawHeroSprite(f, hero, charFr);
    if (hatFr) drawHat(f, hero, hatFr);
  };
  return { ...hero, entity: { y: py, tie: 2, draw } };
}

/** 角色的影子與圖（朝向跟圖相反時左右翻）。 @param {Frame} f @param {Hero} hero @param {any} charFr */
function drawHeroSprite(f, { px, py, pose, cw, ch, charTop }, charFr) {
  const { ctx, view, motion, reduced, content, s, wx, wy } = f;
  const flipX = pose.face !== (content.motion?.faces ?? 'left');
  ctx.save();
  ctx.globalAlpha = pose.alpha * (view.playerAlpha ?? 1);
  if (motion && !reduced) {
    const shrink = 1 - Math.min(0.55, pose.lift / (motion.dropPx * 2));
    ctx.fillStyle = 'rgba(0, 0, 0, 0.27)';
    ctx.beginPath();
    ctx.ellipse(wx(px), wy(py), cw * s * 0.3 * shrink, cw * s * 0.08 * shrink, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const destW = Math.round(cw * pose.sx * s);
  const destH = Math.round(ch * pose.sy * s);
  const destY = Math.round(wy(charTop));
  if (charFr) {
    if (flipX) {
      ctx.translate(Math.round(wx(px + pose.offsetX)), 0);
      ctx.scale(-1, 1);
      ctx.drawImage(charFr.img, charFr.sx, charFr.sy, charFr.sw, charFr.sh, Math.round(-destW / 2), destY, destW, destH);
    } else {
      ctx.drawImage(charFr.img, charFr.sx, charFr.sy, charFr.sw, charFr.sh,
        Math.round(wx(px + pose.offsetX - cw * pose.sx / 2)), destY, destW, destH);
    }
  } else {
    ctx.fillStyle = COLORS.lime;
    ctx.fillRect(Math.round(wx(px - cw / 2)), destY, destW, destH);
  }
  ctx.restore();
}

/** 舉在頭上的道具（舉著時慢慢上下晃）。 @param {Frame} f @param {Hero} hero @param {any} hatFr */
function drawHat(f, { px, pose, headY, hatHeight }, hatFr) {
  const { ctx, view, reduced, now, spriteScale, s, wx, wy } = f;
  const w = hatFr.sw * spriteScale * s;
  const bob = view.hat?.held && !reduced ? Math.round(0.5 + 0.5 * Math.sin(now / 420)) : 0;
  ctx.save();
  ctx.globalAlpha = pose.alpha * (view.playerAlpha ?? 1);
  ctx.drawImage(hatFr.img, hatFr.sx, hatFr.sy, hatFr.sw, hatFr.sh, Math.round(wx(px + pose.offsetX) - w / 2),
    Math.round(wy(headY - hatHeight - bob)), Math.round(w), Math.round(hatFr.sh * spriteScale * s));
  ctx.restore();
}

/**
 * 4a. 血條與翻找進度（原版的血條：深色底、綠色，剩一半以下變金色）。
 * @param {Frame} f @param {{ x: number, topY: number, ratio: number, color: string }[]} bars
 */
function drawBars(f, bars) {
  const { ctx, s, wx, wy } = f;
  for (const bar of bars) {
    const bwPx = Math.round(HP_BAR_W * s);
    const bhPx = Math.round(HP_BAR_H * s);
    const border = Math.max(1, Math.round(s));
    const x0 = Math.round(wx(bar.x) - bwPx / 2);
    const y0 = Math.round(wy(bar.topY - (HP_BAR_H + 2)));
    ctx.fillStyle = COLORS.ink;
    ctx.fillRect(x0, y0, bwPx, bhPx);
    ctx.fillStyle = bar.color;
    ctx.fillRect(x0 + border, y0 + border, Math.round(Math.max(0, bwPx - border * 2) * Math.max(0, Math.min(1, bar.ratio))),
      Math.max(1, bhPx - border * 2));
  }
}

/**
 * 4b、9. 標籤：寬螢幕全部畫；跟鏡頭時只畫離自己 labelRadius 以內的（免得疊在一起）。場景設了 labels 時只畫靠近的（labelsToDraw，Task FX2）。
 * 標籤夾在看得到的範圍裡（寬螢幕時躲開疊在場景上下緣的兩條列），跟角色重疊時調淡（Task FX1）。
 * 回傳這一幀要畫的標籤（shown）與畫一個標籤的函式（paint）。
 * @param {Frame} f @param {Hero} hero @param {{ obj: SceneObject, label: string }[]} labels
 */
function labelPainter(f, { px, py, pose, cw, charTop }, labels) {
  const { ctx, content, view, player, scene, camY, viewH, s, wx, wy } = f;
  const labelFontPx = Math.max(8, Math.round((content.world.labelPx ?? 8) * s));
  const labelRadius = content.world.labelRadius ?? 80;
  const inset = overlayInsets(view);
  const edge = Math.max(1, Math.round(s));
  const labelMinY = Math.round(wy(camY + inset.top)) + edge;
  const labelMaxY = Math.round(wy(camY + viewH - inset.bottom)) - edge;
  const playerBox = { x: wx(px + pose.offsetX - cw / 2), y: wy(charTop), w: cw * s, h: (py - charTop) * s };
  const shown = labelsToDraw(labels, player.pos, { whole: view.whole, focusId: view.focus?.id, radius: labelRadius, near: scene.labels });
  const paint = (/** @type {SceneObject} */ obj, /** @type {string} */ label, /** @type {boolean} */ onTop) => {
    const focused = view.focus?.id === obj.id;
    const text = view.t(label);
    const [ldx, ldy] = Array.isArray(obj.labelOffset) ? obj.labelOffset : [0, 0]; // 場景可把標籤挪到背景裡那件東西身上（Task FX2）
    const box = tagBox(ctx, text, wx(obj.x + ldx), wy(obj.y + LABEL_OFFSET_Y + ldy), labelFontPx, s);
    box.x = clampSpan(box.x, box.w, edge, ctx.canvas.width - edge);
    box.y = clampSpan(box.y, box.h, labelMinY, labelMaxY);
    ctx.save();
    // labelOnTop 疊到角色身上時挪到腳下（不蓋住角色、也不調淡）；其他標籤照舊調淡（Task FX17）
    if (onTop && rectsOverlap(box, playerBox)) box.y = clampSpan(Math.round(playerBox.y + playerBox.h) + edge, box.h, labelMinY, labelMaxY);
    if (!onTop && rectsOverlap(box, playerBox)) ctx.globalAlpha = LABEL_BEHIND_ALPHA;
    paintTag(ctx, text, box, focused ? { bg: COLORS.gold, fg: COLORS.ink } : undefined);
    ctx.restore();
  };
  return { shown, paint };
}

/** 5. 走得到的那個東西：頭上一個上下跳的金色箭頭（深色外框）。 @param {Frame} f @param {Map<string, number>} tops */
function drawFocusArrow(f, tops) {
  const { ctx, view, reduced, now, s, wx, wy } = f;
  if (!view.focus) return;
  const top = tops.get(view.focus.id) ?? view.focus.y - 20;
  const bob = reduced ? 0 : Math.round(Math.sin(now / 180) * 1.5);
  const ax = Math.round(wx(view.focus.x));
  const u = Math.max(1, Math.round(s));
  const y0 = Math.round(wy(top - 4 + bob)) - 6 * u;
  ctx.fillStyle = COLORS.ink;
  ctx.fillRect(ax - 5 * u, y0 - u, 10 * u, u);
  for (let row = 0; row < 4; row++) ctx.fillRect(ax - (5 - row) * u, y0 + row * u, (5 - row) * 2 * u, u);
  ctx.fillRect(ax - u, y0 + 4 * u, 2 * u, u);
  ctx.fillStyle = COLORS.gold;
  for (let row = 0; row < 4; row++) ctx.fillRect(ax - (4 - row) * u, y0 + row * u, (4 - row) * 2 * u, u);
}

/** 角色頭上的表情泡泡圖（沒有就是 null）。 @param {Frame} f @param {Hero} hero */
function bubbleFrame(f, hero) {
  return hero.pose.bubble && f.motion ? emoteFrame(f.sprites, f.content, hero.pose.bubble) : null;
}

/**
 * 一個浮字的框，夾進畫面看得到的範圍（Task FX24）：長的台詞（例如系統管理員的「謝謝你整理經過，下次會更早發現」）站在畫面邊緣時
 * 不會被右邊或左邊切掉，寬螢幕時也不會鑽進上方的條列底下。
 * @param {Frame} f @param {{ x: number, y: number, text: string }} fl @param {number} floatPx
 */
export function floatBox(f, fl, floatPx) {
  const { ctx, view, s, wx, wy, camY } = f;
  const box = tagBox(ctx, fl.text, wx(fl.x), wy(fl.y - 46), floatPx, s);
  const edge = Math.max(1, Math.round(s));
  box.x = clampSpan(box.x, box.w, edge, ctx.canvas.width - edge);
  box.y = Math.max(box.y, Math.round(wy(camY + overlayInsets(view).top)) + edge + Math.round(FLOAT_RISE * s));
  return box;
}

/**
 * 6. 浮字：從物件上方往上飄，慢慢淡出。
 * Task FX21（R13）：跟角色（含頭上的名牌、碎念、表情泡泡）左右重疊的浮字，整組推到最上面那一個的上方 FLOAT_HEAD_GAP。
 * @param {Frame} f @param {Hero} hero
 */
function drawFloats(f, hero) {
  const { ctx, view, now, reduced, s, wx, wy } = f;
  const { px, py, cw, headY, hatHeight } = hero;
  const floatPx = Math.max(8, Math.round(8 * s));
  const floatBoxes = (view.floats ?? []).filter((fl) => now - fl.at >= 0 && now - fl.at <= FLOAT_MS)
    .map((fl) => ({ fl, box: floatBox(f, fl, floatPx) }));
  const floatDy = floatBoxes.length
    ? floatLift(floatBoxes.map((b) => b.box), headStackBox(ctx, view, { cx: wx(px), top: wy(headY - 3 - hatHeight), feet: wy(py), cw, s,
      bubble: bubbleFrame(f, hero) }), floatGap(s))
    : 0;
  for (const { fl, box } of floatBoxes) {
    const age = now - fl.at;
    const rise = reduced ? 0 : age / FLOAT_MS * FLOAT_RISE;
    ctx.font = `${floatPx}px ${PIXEL_FONT_STACK}`;
    ctx.save();
    ctx.globalAlpha = Math.min(1, (FLOAT_MS - age) / 400);
    paintTag(ctx, fl.text, { ...box, y: Math.round(box.y - (box.lifted ? floatDy : 0) - rise * s) },
      { bg: 'rgba(26, 28, 44, 0.88)', fg: fl.color ?? COLORS.paper });
    ctx.restore();
  }
}

/** 7. 暱稱（淺綠名牌）與龍的碎念（金色字），由下往上疊。回傳最上面的上緣（畫布 y，表情泡泡疊在它上面）。 @param {Frame} f @param {Hero} hero */
function drawHeadTags(f, { px, headY, hatHeight }) {
  const { ctx, view, s, wx, wy } = f;
  const tagPx = Math.max(8, Math.round(7 * s));
  let tagTop = wy(headY - 3 - hatHeight);
  if (view.name) {
    const tagH = tagPx + Math.max(1, Math.round(1.5 * s)) * 2;
    tagTop -= tagH;
    drawTag(ctx, view.name, wx(px), tagTop, tagPx, s, { bg: COLORS.lime, fg: COLORS.ink });
  }
  if (view.murmur) {
    const tagH = tagPx + Math.max(1, Math.round(1.5 * s)) * 2;
    tagTop -= tagH + Math.round(2 * s);
    drawTag(ctx, view.murmur, wx(px), tagTop, tagPx, s, { fg: COLORS.gold });
  }
  return tagTop;
}

/** 8. 表情泡泡（從小長大、快結束時淡出；zz 一直在）。 @param {Frame} f @param {Hero} hero @param {number} tagTop */
function drawBubble(f, hero, tagTop) {
  const { ctx, motion, reduced, s, wx } = f;
  const { px, pose } = hero;
  const bubble = bubbleFrame(f, hero);
  if (!bubble) return;
  const persistent = pose.bubble === 'zz';
  const fraction = persistent || reduced ? 1 : Math.min(1, 0.4 + pose.bubbleAge / motion.lungeMs);
  const w = Math.round(bubble.sw * s * fraction);
  const h = Math.round(bubble.sh * s * fraction);
  ctx.save();
  ctx.globalAlpha = persistent ? 1 : Math.min(1, Math.max(0, (motion.emoteDuration - pose.bubbleAge) / motion.shakeMs));
  ctx.drawImage(bubble.img, bubble.sx, bubble.sy, bubble.sw, bubble.sh,
    Math.round(wx(px) - w / 2), Math.round(tagTop - h), w, h);
  ctx.restore();
}

/**
 * 龍的碎念：靠近線索時「聞到謊言」，不然每 murmurEveryMs 說一句、說 murmurMs 那麼久。回傳鍵名或空字串。
 * @param {any} dragon content.dragon
 * @param {SceneObject[]} objects 這個場景看得到的物件
 * @param {[number, number]} pos
 * @param {number} now
 * @param {(id: string) => boolean} [found] 線索已經調查過了就不再聞
 */
export function dragonMurmur(dragon, objects, pos, now, found = () => false) {
  if (!dragon) return '';
  if (dragon.sniff && dragon.sniffRadius > 0) {
    for (const obj of objects) {
      if (obj.dragon && !found(obj.id) && dist(pos, [obj.x, obj.y]) <= dragon.sniffRadius) return dragon.sniff;
    }
  }
  const { murmurs, murmurEveryMs, murmurMs } = dragon;
  if (!murmurs?.length || !(murmurEveryMs > 0) || !(murmurMs > 0)) return '';
  const slot = Math.floor(now / murmurEveryMs);
  if (now % murmurEveryMs >= murmurMs) return '';
  return murmurs[slot % murmurs.length];
}
