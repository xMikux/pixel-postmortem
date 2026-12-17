// @ts-check
// 開發者小房間：走近時描邊／發光（取代圓圈熱點）。
/** @import { Ctx, DrawView, SceneObject } from '../../../../../types/ctx' */
import { COLORS } from '../../../engine/palette.js';
import { SCENE } from '../../devroom/progress.js';
import { viewport } from './draw.js';
import { dist, HL_RADIUS, S } from './state.js';
import { drawGlow, glowSprite } from '../../../engine/glow-sprite.js';

/** 柔光的中心濃度是 0.38、七成半徑處是 0.16（一起照 pulse 縮放）。 */
const HL_MID = `rgba(255, 205, 117, ${0.16 / 0.38})`;

/** S.hl 裡背景像素的鍵。 */
const BG_KEY = '§bg';

/** 背景圖的像素（算描邊用，算過就快取；描邊都算好後釋放）。 @param {Ctx} ctx */
export function bgPixels(ctx) {
  const key = BG_KEY;
  if (S.hl.has(key)) return S.hl.get(key);
  const scene = ctx.content.scenes[SCENE];
  const frame = ctx.sprites?.frame?.(scene?.bg, 0);
  if (!(frame?.img?.naturalWidth || frame?.img?.width)) return null; // 合圖切出來的是 canvas
  /** @type {HTMLCanvasElement | null} */
  let c;
  try {
    c = document.createElement('canvas');
    c.width = frame.sw;
    c.height = frame.sh;
    /** @type {CanvasRenderingContext2D} */ (c.getContext('2d', { willReadFrequently: true })).drawImage(frame.img, frame.sx, frame.sy, frame.sw, frame.sh, 0, 0, frame.sw, frame.sh);
  } catch { c = null; }
  S.hl.set(key, c);
  return c;
}

/** 離屏畫布縮成 0×0（把像素記憶體還回去）。 @param {HTMLCanvasElement | null | undefined} canvas */
function shrink(canvas) {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

/**
 * 背景裡每一件 edge 描邊都算好了：整張背景的像素（willReadFrequently，留在 CPU 記憶體）不會再用到，釋放掉。
 * 之後又要算新的描邊時，bgPixels 會重新讀一次，讀出來的一樣。
 * @param {Ctx} ctx
 */
function releaseBgWhenDone(ctx) {
  if (!S.hl.has(BG_KEY)) return;
  const objects = ctx.content.scenes[SCENE]?.objects ?? [];
  if (!objects.every((o) => o.hl?.mode !== 'edge' || S.hl.has(`edge:${o.id}`))) return;
  shrink(S.hl.get(BG_KEY));
  S.hl.delete(BG_KEY);
}

/** 離開房間、回標題：描邊用的離屏畫布（背景像素、每件東西的描邊）都釋放；下次走近時再算，算出來的一樣。 */
export function releaseHighlights() {
  for (const canvas of S.hl.values()) shrink(canvas);
  S.hl.clear();
}

/** 背景裡某一塊的描邊：深色的線條（亮度 < 55）變成金色。 @param {Ctx} ctx @param {SceneObject} obj */
export function edgeMask(ctx, obj) {
  const key = `edge:${obj.id}`;
  if (S.hl.has(key)) return S.hl.get(key);
  const bg = bgPixels(ctx);
  if (!bg) return null;
  const [x, y, w, h] = /** @type {NonNullable<SceneObject['hl']>} */ (obj.hl).rect; // 只有 hl.mode 是 edge 的物件會來
  /** @type {HTMLCanvasElement | null} */
  let c;
  try {
    const src = /** @type {CanvasRenderingContext2D} */ (bg.getContext('2d', { willReadFrequently: true })).getImageData(x, y, w, h);
    c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const cg = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    const out = cg.createImageData(w, h);
    for (let i = 0; i < src.data.length; i += 4) {
      const lum = src.data[i] * 0.3 + src.data[i + 1] * 0.59 + src.data[i + 2] * 0.11;
      if (src.data[i + 3] > 128 && lum < 55) {
        out.data[i] = 255; out.data[i + 1] = 205; out.data[i + 2] = 117; out.data[i + 3] = 255;
      }
    }
    cg.putImageData(out, 0, 0);
  } catch { c = null; }
  S.hl.set(key, c);
  releaseBgWhenDone(ctx);
  return c;
}

/** 一件物件（devroom/props 的圖）外面一圈金邊。 @param {Ctx} ctx @param {string} sprite */
export function outlineMask(ctx, sprite) {
  const key = `outline:${sprite}`;
  if (S.hl.has(key)) return S.hl.get(key);
  const frame = ctx.sprites?.frame?.(sprite, 0);
  if (!(frame?.img?.naturalWidth || frame?.img?.width)) return null; // 合圖切出來的是 canvas
  /** @type {HTMLCanvasElement | null} */
  let c;
  try {
    const w = frame.sw;
    const h = frame.sh;
    const tmp = document.createElement('canvas');
    tmp.width = w;
    tmp.height = h;
    const tg = /** @type {CanvasRenderingContext2D} */ (tmp.getContext('2d', { willReadFrequently: true }));
    tg.drawImage(frame.img, frame.sx, frame.sy, w, h, 0, 0, w, h);
    const a = tg.getImageData(0, 0, w, h).data;
    const solid = (/** @type {number} */ px, /** @type {number} */ py) => px >= 0 && py >= 0 && px < w && py < h && a[(py * w + px) * 4 + 3] > 128;
    // 兩圈：貼著圖的一圈實心金色，外面再一圈半透明（淺色地板上也看得出來）
    c = document.createElement('canvas');
    c.width = w + 4;
    c.height = h + 4;
    const cg = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    const out = cg.createImageData(w + 4, h + 4);
    const near = (/** @type {number} */ px, /** @type {number} */ py, /** @type {number} */ r) => {
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (Math.abs(dx) + Math.abs(dy) <= r && solid(px + dx, py + dy)) return true;
      return false;
    };
    for (let py = -2; py <= h + 1; py++) {
      for (let px = -2; px <= w + 1; px++) {
        if (solid(px, py)) continue;
        const ring = near(px, py, 1) ? 255 : near(px, py, 2) ? 120 : 0;
        if (!ring) continue;
        const i = ((py + 2) * (w + 4) + (px + 2)) * 4;
        out.data[i] = 255; out.data[i + 1] = 205; out.data[i + 2] = 117; out.data[i + 3] = ring;
      }
    }
    cg.putImageData(out, 0, 0);
  } catch { c = null; }
  S.hl.set(key, c);
  return c;
}

/** 這件物件現在畫的是哪一張圖（衣櫃開著換打開的；木箱播動畫時是開箱的那一格）。 @param {SceneObject} obj */
export function propSprite(obj) {
  const prop = /** @type {NonNullable<SceneObject['prop']>} */ (obj.prop); // 只有實體物件（prop）會來
  if (prop.open && S.wardrobeOpen && obj.extra === 'wardrobe') return prop.open;
  return prop.sprite;
}

/** @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {SceneObject} obj
 * @param {ReturnType<typeof viewport>} projection @param {number} now */
function drawUnseenSpark(ctx, g, obj, { s, wx, wy }, now) {
  // 還沒看過的：每 4 秒在東西上面閃一下
  const hl = /** @type {NonNullable<SceneObject['hl']>} */ (obj.hl);
  const phase = ((now + (obj.x * 37 + obj.y * 11)) % 4000) / 4000;
  if (phase < 0.12) {
    const [sx, sy] = obj.prop ? [obj.prop.at[0] + 6, obj.prop.at[1] - (ctx.sprites?.frame?.(propSprite(obj), 0)?.sh ?? 24) + 4] : [hl.rect[0] + hl.rect[2] * 0.7, hl.rect[1] + 4];
    const k = Math.sin((phase / 0.12) * Math.PI);
    const u = Math.max(1, Math.round(s));
    g.save();
    g.globalAlpha = k;
    g.fillStyle = COLORS.paper;
    const cx = Math.round(wx(sx));
    const cy = Math.round(wy(sy));
    g.fillRect(cx - u, cy - 3 * u, 2 * u, 6 * u);
    g.fillRect(cx - 3 * u, cy - u, 6 * u, 2 * u);
    g.restore();
  }
}

/** @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {SceneObject} obj
 * @param {ReturnType<typeof viewport>} projection @param {number} pulse */
function drawNearHighlight(ctx, g, obj, { s, wx, wy }, pulse) {
  const hl = /** @type {NonNullable<SceneObject['hl']>} */ (obj.hl);
  g.globalAlpha = pulse;
  if (obj.prop) {
    const sprite = propSprite(obj);
    const mask = outlineMask(ctx, sprite);
    const frame = ctx.sprites?.frame?.(sprite, 0);
    if (mask && frame && !(obj.exhibit === 'crate' && S.crate)) {
      const [ax, ay] = obj.prop.at;
      g.drawImage(mask, Math.round(wx(ax - frame.sw / 2 - 2)), Math.round(wy(ay - frame.sh - 2)), Math.round(mask.width * s), Math.round(mask.height * s));
    }
  } else if (hl.mode === 'edge') {
    const mask = edgeMask(ctx, obj);
    const [x, y, w, h] = hl.rect;
    if (mask) g.drawImage(mask, Math.round(wx(x)), Math.round(wy(y)), Math.round(w * s), Math.round(h * s));
  } else {
    const [x, y, w, h] = hl.rect;
    const cx = wx(x + w / 2);
    const cy = wy(y + h / 2);
    const r = (Math.max(w, h) / 2 + 4) * s;
    g.globalCompositeOperation = 'lighter';
    g.translate(cx, cy);
    g.scale(1, h / Math.max(w, h) || 1);
    const sprite = glowSprite('rgb(255, 205, 117)', 'rgba(255, 205, 117, 0)', HL_MID);
    drawGlow(g, sprite, 0, 0, r, 0.38 * pulse);
  }
}

/**
 * 走近（HL_RADIUS 以內）或選到的東西描邊／發光；還沒看過的偶爾閃一顆小星星。
 * 背景裡的東西（hl）：edge 把深色線條描成金色、glow 是一團柔光；實體物件（prop）：圖的外面一圈金邊。
 * 角色站在背景那件東西前面時，角色身上不描（挖掉角色的範圍）。減少動態效果：不閃、不呼吸。
 * @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view
 */
export function drawHighlights(ctx, g, view) {
  const { s, wx, wy } = viewport(view, g);
  const reduced = ctx.reduced();
  const [px, py] = ctx.game.player.pos;
  const focusId = view.focus?.id;
  const pulse = reduced ? 0.85 : 0.6 + 0.3 * Math.sin(view.now / 320);
  for (const obj of ctx.visible) {
    if (!obj.hl && !obj.prop) continue;
    if (!obj.lines?.length && !obj.door) continue;
    const near = obj.id === focusId || dist([px, py], [obj.x, obj.y]) <= HL_RADIUS;
    const unseen = !ctx.game.inspected.has(`${SCENE}/${obj.id}`);
    if (!near && (!unseen || reduced)) continue;
    if (near) {
      g.save();
      // 角色身上不描
      const behind = obj.prop ? py > obj.prop.at[1] : true;
      if (behind) {
        g.beginPath();
        g.rect(0, 0, g.canvas.width, g.canvas.height);
        g.rect(wx(px - 11), wy(py - 31), 22 * s, 32 * s);
        g.clip('evenodd');
      }
      drawNearHighlight(ctx, g, obj, { s, wx, wy }, pulse);
      g.restore();
    }
    if (unseen && !reduced) drawUnseenSpark(ctx, g, obj, { s, wx, wy }, view.now);
  }
}
