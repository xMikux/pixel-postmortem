// @ts-check
// 開發者小房間：畫圖的小工具（世界座標換成畫布座標、字牌），以及開面板前的法陣、打盹、擋住玩家的半透明物件。
/** @import { Ctx, DrawView, SceneObject } from '../../../../../types/ctx' */
import { blitSprite, paintBubbleBox, viewProjector, wrapBubbleLine } from '../../../engine/render-layout.js';
import { COLORS } from '../../../engine/palette.js';
import { PIXEL_FONT_STACK } from '../../../engine/render-tags.js';
import { DRESS_KIND } from './rules/access.js';
import { S } from './state.js';

/** @type {WeakMap<ReturnType<typeof viewProjector>, { s: number, wx: (x: number) => number, wy: (y: number) => number }>} */
const legacyProjections = new WeakMap();

/** @param {DrawView} view @param {CanvasRenderingContext2D} g */
export function viewport(view, g) {
  const p = viewProjector(g, view);
  let projection = legacyProjections.get(p);
  if (!projection) {
    projection = { s: p.s, wx: p.x, wy: p.y };
    legacyProjections.set(p, projection);
  }
  return projection;
}

/** 深色底的小字牌（自動換行）。回傳高度。 @param {CanvasRenderingContext2D} g @param {({ text: string, small?: boolean, color?: string } | null | undefined | false)[]} lines @param {number} cx @param {number} bottom @param {number} s @param {{ maxW?: number, tail?: boolean, color?: string, bg?: string }} [opts] */
export function bubble(g, lines, cx, bottom, s, { maxW = 150, tail = true, color = COLORS.ink, bg = COLORS.paper } = {}) {
  const px = Math.round(Math.max(9 * s, 11));
  const small = Math.round(Math.max(7.5 * s, 10));
  /** @type {{ text: string, size: number, font: string, color: string }[]} */
  const rows = [];
  let width = 0;
  for (const line of lines) {
    if (!line) continue;
    const size = line.small ? small : px;
    const font = `${size}px ${PIXEL_FONT_STACK}`;
    g.font = font;
    const layout = wrapBubbleLine(g, line.text, font, maxW * s);
    width = Math.max(width, layout.width);
    for (const text of layout.rows) rows.push({ text, size, font, color: line.color ?? color });
  }
  const pad = Math.round(5 * s);
  const gap = Math.round(2 * s);
  const height = rows.reduce((h, r) => h + r.size + gap, 0) - gap + pad * 2;
  const w = Math.ceil(width + pad * 2);
  const { left, top } = paintBubbleBox(g, cx, bottom, s, { w, h: height }, tail ? 5 : 0, bg);
  g.textAlign = 'center';
  g.textBaseline = 'top';
  let y = top + pad;
  for (const r of rows) {
    g.font = r.font;
    g.fillStyle = r.color;
    g.fillText(r.text, left + w / 2, y);
    y += r.size + gap;
  }
  return height;
}

/** 開面板前的小動畫：地上法陣的明暗。 @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view */
export function drawPre(ctx, g, view) {
  const pre = S.pre;
  if (!pre) return;
  const { s, wx, wy } = viewport(view, g);
  const elapsed = view.now - pre.at;
  if (pre.kind === 'stain') {
    const stain = ctx.visible.find((/** @type {SceneObject} */ o) => o.exhibit === 'stain');
    const [gx, gy] = stain?.glow ?? [460, 258];
    const frame = ctx.sprites?.frame?.('magic', view.now);
    const alpha = Math.max(0, Math.sin((elapsed / pre.ms) * Math.PI));
    g.save();
    g.globalAlpha = alpha * 0.85;
    if (frame) {
      const w = 96 * s;
      const h = (frame.sh / frame.sw) * w;
      g.drawImage(frame.img, frame.sx, frame.sy, frame.sw, frame.sh, Math.round(wx(gx) - w / 2), Math.round(wy(gy) - h / 2), Math.round(w), Math.round(h));
    } else {
      g.strokeStyle = COLORS.lime;
      g.lineWidth = 2 * s;
      g.beginPath();
      g.ellipse(wx(gx), wy(gy), 44 * s, 30 * s, 0, 0, Math.PI * 2);
      g.stroke();
    }
    g.restore();
  }
}

/** 小龍在窩裡打盹：身體扁扁地捲起來、頭上冒 zZ（減少動態時只有 zZ 字）。 @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view @param {string | undefined} zzKey */
export function drawNap(ctx, g, view, zzKey) {
  if (!S.nap.napping) return;
  const { s, wx, wy } = viewport(view, g);
  const [x, y] = ctx.game.player.pos;
  const reduced = ctx.reduced();
  const frame = ctx.sprites?.frame?.(view.kind === DRESS_KIND ? DRESS_KIND : 'char-dragon', 0);
  if (frame) {
    const breathe = reduced ? 0 : Math.sin(view.now / 700) * 0.04;
    const w = frame.sw * 1.15 * s;
    const h = frame.sh * (0.62 + breathe) * s;
    blitSprite(g, frame, null, wx(x), wy(y), w, h);
  }
  const zz = ctx.t(zzKey ?? 'devroom.corner.nest.zz');
  g.save();
  g.textAlign = 'left';
  g.textBaseline = 'bottom';
  g.fillStyle = COLORS.paper;
  g.strokeStyle = COLORS.ink;
  g.lineWidth = Math.max(2, s);
  if (reduced) {
    g.font = `${Math.round(Math.max(10 * s, 12))}px ${PIXEL_FONT_STACK}`;
    g.strokeText(zz, wx(x + 8), wy(y - 22));
    g.fillText(zz, wx(x + 8), wy(y - 22));
  } else {
    for (let i = 0; i < 3; i++) {
      const p = ((view.now - S.napAt) / 1800 + i / 3) % 1;
      g.globalAlpha = Math.sin(p * Math.PI);
      g.font = `${Math.round(Math.max((7 + p * 5) * s, 10))}px ${PIXEL_FONT_STACK}`;
      const tx = wx(x + 8 + p * 10);
      const ty = wy(y - 18 - p * 18);
      g.strokeText('z', tx, ty);
      g.fillText('z', tx, ty);
    }
  }
  g.restore();
}

/** 擋住玩家的前排物件畫成半透明（玩家看得到自己站在哪）。 @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view */
export function drawFaded(ctx, g, view) {
  if (!S.faded.length) return;
  const projection = viewProjector(g, view);
  g.save();
  g.globalAlpha = 0.5;
  for (const o of S.faded) {
    const fr = ctx.sprites?.frame?.(o.sprite, 0);
    if (fr) blitSprite(g, fr, projection, o.x, o.y);
  }
  g.restore();
}
