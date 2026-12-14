// @ts-check
/** @import { BackgroundEffect, BackgroundFlow, BackgroundPixelSelection } from '../../../types/content' */
/** @import { DrawView } from '../../../types/ui' */
/** @import { Rect } from './geom.js' */

/** @typedef {{ img: CanvasImageSource, sx: number, sy: number, sw: number, sh: number }} BackgroundFrame */
/** @typedef {{ canvas: HTMLCanvasElement, x: number, y: number }} Mask */
/** @typedef {{ mask: Mask, x: number, y: number, scaleX: number, scaleY: number }} Projection */
/** @typedef {'whole' | 'pulse'} PrepareMode 'whole'：全部效果；'pulse'：只要呼吸光（手機鏡頭與重播） */
/** @typedef {{ bg: BackgroundFrame, x: number, y: number, w: number, h: number, data: Uint8ClampedArray }} Pixels */

const disabled = new URLSearchParams(globalThis.location?.search).get('bgfx') === '0';
const BLINK_LEVELS = [0, 0, 1, 0, 0.35, 0.85, 0, 0, 0, 0.55, 0];
const FLOW_LEVELS = [0.3, 1, 0.3];
const REPLAY_ALPHA = 0.2;
/** 每一幀最多花多少毫秒準備遮罩；超過就先畫原圖，下一幀再補。 */
const FRAME_BUDGET_MS = 4;
/** 過場時在背景分批準備，每一批的毫秒數。 */
const SLICE_MS = 4;

/** @type {WeakMap<BackgroundEffect, { bg: BackgroundFrame, mask: Mask | null }>} */
const masks = new WeakMap();
/** 同一張背景畫格只讀回一次像素，所有遮罩共用；該畫格要的遮罩都做好就放掉。 @type {WeakMap<object, Pixels>} */
const shared = new WeakMap();
/** 遮罩以單一效果為鍵，換背景可能覆寫舊遮罩，所以只記最後完成的那一組。
 * @type {{ effects: BackgroundEffect[], count: number, bg: BackgroundFrame, mode: PrepareMode } | null} */
let prepared = null;
/** 最近一次有背景效果的場景是不是「不畫背景效果」（特效關閉、減少動態），過場時就不預先準備。 */
let lastSkipped = false;
/** @type {HTMLCanvasElement | undefined} */
let overlay;
/** overlay 的 2D context：第一次用到時拿一次，不在每一幀問（拿不到是 null，之後每幀直接跳過）。
 * @type {CanvasRenderingContext2D | null | undefined} */
let overlayG;
// 原圖座標，包含這次真的畫到的光帶或遮罩。下一幀也只清這一塊。
let left = Infinity, top = Infinity, right = 0, bottom = 0;

/** @param {BackgroundFrame} a @param {BackgroundFrame} b */
function sameFrame(a, b) {
  return a.img === b.img && a.sx === b.sx && a.sy === b.sy && a.sw === b.sw && a.sh === b.sh;
}

/** @param {number} r @param {number} g @param {number} b @param {number} hi @param {number} chroma */
function hueOf(r, g, b, hi, chroma) {
  if (chroma === 0) return 0;
  if (hi === r) return ((g - b) / chroma + 6) % 6 * 60;
  if (hi === g) return ((b - r) / chroma + 2) * 60;
  return ((r - g) / chroma + 4) * 60;
}

/** @param {number} r @param {number} g @param {number} b @param {BackgroundPixelSelection} select */
export function matchesBackgroundPixel(r, g, b, { hue: [from, to], minSaturation, minValue }) {
  const hi = Math.max(r, g, b);
  if (hi < minValue) return false;
  const chroma = hi - Math.min(r, g, b);
  if (chroma < hi * minSaturation) return false;
  const hue = hueOf(r, g, b, hi, chroma);
  return from <= to ? hue >= from && hue <= to : hue >= from || hue <= to;
}

/** @param {Pick<BackgroundEffect, 'periodMs' | 'phase'>} effect @param {number} now */
export function backgroundPhase({ periodMs, phase = 0 }, now) {
  const elapsedCycles = now / periodMs + phase;
  return elapsedCycles - Math.floor(elapsedCycles);
}

/** @param {'blink' | 'pulse'} kind @param {number} phase */
export function backgroundLevel(kind, phase) {
  if (kind === 'blink') return BLINK_LEVELS[Math.floor(phase * BLINK_LEVELS.length)];
  return (1 - Math.cos(phase * 2 * Math.PI)) / 2;
}

/** 效果區域裁到背景畫格內。 @param {BackgroundEffect} effect @param {BackgroundFrame} bg @returns {Rect} */
function clipped({ rect: [x, y, w, h] }, bg) {
  return [x, y, Math.min(w, bg.sw - x), Math.min(h, bg.sh - y)];
}

/** 共用像素有沒有涵蓋這一塊。 @param {Pixels} pixels @param {Rect} rect */
function covers({ x, y, w, h }, [rx, ry, rw, rh]) {
  return rx >= x && ry >= y && rx + rw <= x + w && ry + rh <= y + h;
}

/**
 * 把要準備的效果區域的外框一次畫到可讀的暫存畫布、讀回一次（以前每個效果各讀一次）。
 * @param {BackgroundEffect[]} effects @param {BackgroundFrame} bg @returns {Pixels | null}
 */
function readPixels(effects, bg) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const effect of effects) {
    const [x, y, w, h] = clipped(effect, bg);
    if (w <= 0 || h <= 0) continue;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h);
  }
  if (x1 <= x0 || y1 <= y0 || typeof document === 'undefined') return null;
  const w = x1 - x0;
  const h = y1 - y0;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  g.drawImage(bg.img, bg.sx + x0, bg.sy + y0, w, h, 0, 0, w, h);
  return { bg, x: x0, y: y0, w, h, data: g.getImageData(0, 0, w, h).data };
}

/** 從共用的像素挑出選中的顏色；一個都沒選中就不建畫布。 @param {BackgroundEffect} effect @param {Pixels} pixels @returns {Mask | null} */
function makeMask(effect, pixels) {
  const [x, y, width, height] = clipped(effect, pixels.bg);
  if (width <= 0 || height <= 0) return null;
  const out = new Uint8ClampedArray(width * height * 4);
  const src = pixels.data;
  let selected = false;
  for (let row = 0; row < height; row++) {
    let i = ((y - pixels.y + row) * pixels.w + (x - pixels.x)) * 4;
    let o = row * width * 4;
    for (let col = 0; col < width; col++, i += 4, o += 4) {
      out[o] = src[i];
      out[o + 1] = src[i + 1];
      out[o + 2] = src[i + 2];
      if (src[i + 3] && matchesBackgroundPixel(src[i], src[i + 1], src[i + 2], effect.select)) {
        out[o + 3] = src[i + 3];
        selected = true;
      }
    }
  }
  if (!selected) return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  if (!g) return null;
  const image = g.createImageData(width, height);
  image.data.set(out);
  g.putImageData(image, 0, 0);
  return { canvas, x, y };
}

/** 已經為這個畫格做好的遮罩（做好但沒有選中像素時是 null）；還沒做是 undefined。
 * @param {BackgroundEffect} effect @param {BackgroundFrame} bg @returns {Mask | null | undefined} */
function readyMask(effect, bg) {
  const cached = masks.get(effect);
  return cached && sameFrame(cached.bg, bg) ? cached.mask : undefined;
}

/**
 * 這張背景畫格共用的像素：沿用還涵蓋得到的，不然就讀一次（fresh）。讀不到（例如跨來源的背景）是 null。
 * @param {BackgroundEffect[]} pending @param {BackgroundFrame} bg @returns {(Pixels & { fresh?: boolean }) | null}
 */
function pixelsFor(pending, bg) {
  const key = /** @type {object} */ (bg.img);
  const kept = shared.get(key);
  if (kept && sameFrame(kept.bg, bg) && pending.every((effect) => covers(kept, clipped(effect, bg)))) return kept;
  let read = null;
  try {
    read = readPixels(pending, bg);
  } catch {
    // 讀不到像素時，仍可繼續畫原圖。
  }
  if (read) shared.set(key, read);
  return read && { ...read, fresh: true };
}

/**
 * 準備背景效果的遮罩，最多花 budgetMs 毫秒（至少做一步）；全部做好回傳 true。
 * 第一步是整張背景共用的像素讀回，之後每一步做一個遮罩。來源畫格（圖、裁切位置、大小）改了就重做。
 * @param {BackgroundEffect[] | undefined} effects @param {BackgroundFrame | null | undefined} bg
 * @param {PrepareMode} mode @param {number} [budgetMs]
 */
export function prepareBackgroundEffects(effects, bg, mode, budgetMs = Infinity) {
  if (!effects?.length || !bg || disabled) return true;
  if (prepared?.effects === effects && prepared.count === effects.length && sameFrame(prepared.bg, bg)
    && (prepared.mode === 'whole' || mode === 'pulse')) return true;
  prepared = null;
  if (!prepareMasks(effects, bg, mode, budgetMs)) return false;
  prepared = { effects, count: effects.length, bg, mode };
  return true;
}

/** @param {BackgroundEffect[]} effects @param {BackgroundFrame} bg @param {PrepareMode} mode @param {number} budgetMs */
function prepareMasks(effects, bg, mode, budgetMs) {
  const deadline = performance.now() + budgetMs;
  const pending = effects.filter((effect) => (mode === 'whole' || effect.kind === 'pulse') && readyMask(effect, bg) === undefined);
  const key = /** @type {object} */ (bg.img);
  if (!pending.length) {
    const pixels = shared.get(key);
    if (pixels && sameFrame(pixels.bg, bg)) shared.delete(key);
    return true;
  }
  const pixels = pixelsFor(pending, bg);
  if (!pixels) {
    for (const effect of pending) masks.set(effect, { bg, mask: null });
    return true;
  }
  if (pixels.fresh && performance.now() >= deadline) return false;
  for (let i = 0; i < pending.length; i++) {
    let mask = null;
    try {
      mask = makeMask(pending[i], pixels);
    } catch {
      // 建不出遮罩就只畫原圖。
    }
    masks.set(pending[i], { bg, mask });
    if (i < pending.length - 1 && performance.now() >= deadline) return false;
  }
  shared.delete(key);
  return true;
}

/** 分批準備的世代：每次換場景加一，舊場景排著的下一批看到世代變了就停。 */
let soonGeneration = 0;

/**
 * 進房過場時在背景分批準備（每批 SLICE_MS 毫秒，批與批之間讓出主執行緒），到了新場景首幀就不用再讀像素。
 * 特效關閉（`?bgfx=0`、最近一次看到的特效設定是關）時不做。
 * @param {BackgroundEffect[] | undefined} effects @param {BackgroundFrame | null | undefined} bg @param {PrepareMode} mode
 */
export function prepareBackgroundEffectsSoon(effects, bg, mode) {
  const mine = ++soonGeneration;
  if (!effects?.length || !bg || disabled || lastSkipped) return;
  const step = () => {
    if (mine !== soonGeneration) return; // 又換了場景：上一個場景還沒做完的分批工作就不做了
    if (!prepareBackgroundEffects(effects, bg, mode, SLICE_MS)) setTimeout(step, 0);
  };
  setTimeout(step, 0);
}

/** @param {CanvasRenderingContext2D} ctx @param {Projection} p @param {Rect} part @param {number} alpha */
function drawMask(ctx, { mask, x, y, scaleX, scaleY }, [sx, sy, sw, sh], alpha) {
  ctx.globalAlpha = alpha;
  if (ctx.canvas === overlay) {
    left = Math.min(left, x + sx);
    top = Math.min(top, y + sy);
    right = Math.max(right, x + sx + sw);
    bottom = Math.max(bottom, y + sy + sh);
  }
  ctx.drawImage(mask.canvas, sx, sy, sw, sh, x + sx * scaleX, y + sy * scaleY, sw * scaleX, sh * scaleY);
}

/** @param {CanvasRenderingContext2D} ctx @param {Projection} p @param {BackgroundFlow} flow @param {number} phase @param {number} alpha */
function drawFlow(ctx, p, { direction, span }, phase, alpha) {
  const { width, height } = p.mask.canvas;
  const vertical = direction === 'up' || direction === 'down';
  const reverse = direction === 'up' || direction === 'left';
  const length = vertical ? height : width;
  const band = span * FLOW_LEVELS.length;
  // 整段光帶先從區域外進來，再離場；循環點的畫面都是原圖。
  const travel = Math.floor(phase * (length + band));
  const start = reverse ? length - travel : travel - band;
  for (let i = 0; i < FLOW_LEVELS.length; i++) {
    const edge = start + i * span;
    const at = Math.max(0, edge);
    const size = Math.min(length, edge + span) - at;
    if (size <= 0) continue;
    drawMask(ctx, p, vertical ? [0, at, width, size] : [at, 0, size, height], alpha * FLOW_LEVELS[i]);
  }
}

/** @param {HTMLCanvasElement} canvas @param {number} x @param {number} y @param {number} w @param {number} h */
function onCanvas(canvas, x, y, w, h) {
  return x < canvas.width && y < canvas.height && x + w > 0 && y + h > 0;
}

/** @param {CanvasRenderingContext2D} ctx @param {BackgroundEffect[]} effects @param {BackgroundFrame} bg
 * @param {Rect} destination @param {number} now @param {boolean} pulseOnly @param {number} brightness */
function drawLayers(ctx, effects, bg, [bx, by, bw, bh], now, pulseOnly, brightness) {
  const scaleX = bw / bg.sw;
  const scaleY = bh / bg.sh;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const effect of effects) {
    if (pulseOnly && effect.kind !== 'pulse') continue;
    const mask = readyMask(effect, bg);
    if (!mask) continue;
    const { width, height } = mask.canvas;
    const x = bx + mask.x * scaleX;
    const y = by + mask.y * scaleY;
    if (!onCanvas(ctx.canvas, x, y, width * scaleX, height * scaleY)) continue;
    const p = { mask, x, y, scaleX, scaleY };
    const phase = backgroundPhase(effect, now);
    const alpha = effect.alpha * brightness;
    if (effect.kind === 'flow') {
      if (effect.flow) drawFlow(ctx, p, effect.flow, phase, alpha);
    } else {
      const level = backgroundLevel(effect.kind, phase);
      if (level > 0) drawMask(ctx, p, [0, 0, width, height], alpha * level);
    }
  }
  ctx.restore();
}

/** @param {CanvasRenderingContext2D} ctx @param {HTMLCanvasElement} layer @param {Rect} destination */
function clipOverlay(ctx, layer, [bx, by, bw, bh]) {
  // 直接裁 drawImage 或只用一個矩形 clip，Chrome 在 1.75 倍的像素交界會取到隔壁一格。
  // 把兩個對角的 1 px 一起納入，讓取樣範圍與背景對齊；效果範圍外的像素透明。
  const x = Math.floor(left * bw / layer.width);
  const y = Math.floor(top * bh / layer.height);
  const w = Math.ceil(right * bw / layer.width) - x;
  const h = Math.ceil(bottom * bh / layer.height) - y;
  ctx.beginPath();
  ctx.rect(bx + x, by + y, w, h);
  ctx.rect(bx, by, 1, 1);
  ctx.rect(bx + bw - 1, by + bh - 1, 1, 1);
  ctx.clip();
}

/**
 * 畫在原圖上、氣氛粒子和角色下面。手機鏡頭與重播只畫呼吸光。
 * @param {CanvasRenderingContext2D} ctx @param {BackgroundEffect[] | undefined} effects
 * @param {BackgroundFrame} bg @param {Rect} destination
 * @param {{ now: number, reduced: boolean, replay: unknown, view: Pick<DrawView, 'whole' | 'bgFxOff'> }} frame
 */
export function drawBackgroundEffects(ctx, effects, bg, destination, { now, reduced, replay, view }) {
  if (!effects?.length) return;
  lastSkipped = Boolean(reduced || view.bgFxOff);
  if (lastSkipped || disabled || globalThis.document?.hidden) return;
  const pulseOnly = !view.whole || Boolean(replay);
  // 遮罩還沒做好的效果這一幀先不加亮（只有原圖），下一幀再補。
  prepareBackgroundEffects(effects, bg, pulseOnly ? 'pulse' : 'whole', FRAME_BUDGET_MS);
  const brightness = replay ? REPLAY_ALPHA : 1;
  const [, , bw, bh] = destination;
  if (bw % bg.sw === 0 && bh % bg.sh === 0) {
    drawLayers(ctx, effects, bg, destination, now, pulseOnly, brightness);
    return;
  }
  // 小數倍率先在原圖尺寸合成，貼回時對齊背景的縮放格線。
  const g = overlayFor(bg);
  if (!g || !overlay) return;
  if (right > left && bottom > top) g.clearRect(left, top, right - left, bottom - top);
  left = top = Infinity;
  right = bottom = 0;
  drawLayers(g, effects, bg, [0, 0, bg.sw, bg.sh], now, pulseOnly, brightness);
  compositeOverlay(ctx, overlay, destination, Boolean(replay));
}

/** 合成用的離屏畫布，調成這張背景畫格的大小；沒有 document 或拿不到 context 時是 null。 @param {BackgroundFrame} bg */
function overlayFor(bg) {
  if (typeof document === 'undefined') return null;
  overlay ??= document.createElement('canvas');
  if (overlay.width !== bg.sw) overlay.width = bg.sw;
  if (overlay.height !== bg.sh) overlay.height = bg.sh;
  if (overlayG === undefined) overlayG = overlay.getContext('2d');
  return overlayG;
}

/** @param {CanvasRenderingContext2D} ctx @param {HTMLCanvasElement} layer @param {Rect} destination @param {boolean} replay */
function compositeOverlay(ctx, layer, destination, replay) {
  if (right <= left || bottom <= top) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  // 重播加裁切會改變後續粒子的反鋸齒像素，保留原合成方式。
  if (!replay) clipOverlay(ctx, layer, destination);
  ctx.drawImage(layer, 0, 0, layer.width, layer.height, ...destination);
  ctx.restore();
}
