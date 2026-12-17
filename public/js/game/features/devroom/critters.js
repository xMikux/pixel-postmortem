// @ts-check
// 開發者小房間：房間裡會動的角色。走來走去的小龍（不是小龍的玩家才看得到）與第一次進門的導覽、四隻謊言小生物。
/** @import { Ctx, DrawView, SceneObject } from '../../../../../types/ctx' */
import { blitSprite, viewProjector } from '../../../engine/render-layout.js';
import { PIXEL_FONT_STACK } from '../../../engine/render-tags.js';
import { COLORS } from '../../../engine/palette.js';
import { unlock, unlockedOf } from '../achievements.js';
import { LIES_HINT_RADIUS, LIE_GAP, apartPoint, eatLie, fleeTarget, lieReaction, lieVars } from './rules/critters.js';
import { efinaStart } from './rules/efina.js';
import { LIES_HINT, SCENE } from '../../devroom/progress.js';
import { allEaten, liesLeft } from './rules/access.js';
import { bubble } from './draw.js';
import { ACH, BODY_INK, BUBBLE_MS, EAT_MS, GUIDE_MS, isDragon, lieDefs, room, S, SHAKE_MS, store, stored, TRUTH_MS, WANDER } from './state.js';
import { dragonSay } from './ui.js';

// 四隻謊言的定義搬到 state.js（開始遊戲時補發「吃飽了」在房間以外也要看），這裡照舊匯出。
export { lieDefs } from './state.js';

// ── 房間裡走來走去的小龍（不是小龍的玩家才看得到） ──

/** @param {Ctx} ctx */
export function spawnEfina(ctx) {
  const def = room(ctx).efina;
  if (!def || isDragon(ctx)) return null;
  const st = efinaStart(S.rng, ctx.reduced());
  return { id: 'devroom-efina', sprite: 'char-dragon', solid: false, label: def.label, lines: [def.label], efina: true, ...st };
}

/** 收藏家（collect-all）解開後，每次進房間第一次說話先說這句；不佔原本的順序。 */
export const COMPLETE_ACH = 'collect-all';

/** 這次說話要不要先說「收齊了」那句。 @param {Ctx} ctx */
function completeLineDue(ctx) {
  return !S.efinaComplete && typeof room(ctx).efina?.complete === 'string' && Boolean(unlockedOf(ctx)[COMPLETE_ACH]);
}

/**
 * 跟小龍說話：先碎念、再提木箱、再提草稿本、再說告示牌釘到最後一張，之後都是碎念。睡著時叫不醒。
 * 收藏家解開後，這次進房間第一次說話先說「收齊了」那句，下一次才照原本的順序。
 * @param {Ctx} ctx @param {SceneObject} obj
 */
export function talkEfina(ctx, obj) {
  const t = ctx.t;
  const def = room(ctx).efina;
  if (obj.mode === 'sleep') {
    ctx.say([t(def.sleep)], t(def.label));
    return;
  }
  let lines;
  if (completeLineDue(ctx)) {
    S.efinaComplete = true;
    lines = [t(/** @type {string} */ (def.complete))];
  } else {
    const murmur = def.murmurs[Math.min(def.murmurs.length - 1, Math.floor(S.rng() * def.murmurs.length))];
    const n = S.efinaTalks++;
    lines = n === 0 ? [t(murmur), t(def.talk[0])] : n <= def.talk.length - 1 ? [t(def.talk[n])] : [t(murmur)];
  }
  obj.talking = true;
  obj.right = ctx.game.player.pos[0] > obj.x;
  ctx.say(lines, t(def.label), () => {
    obj.talking = false;
    obj.wait = Math.max(obj.wait ?? 0, 1.2); // efinaStart 一定給了 wait
  });
}

// ── 走來走去的小龍 ──

/** 一個世界座標換成畫布座標的投影（viewProjector 的回傳值）。 @typedef {ReturnType<typeof viewProjector>} Projection */

/**
 * 睡在窩裡：壓扁、慢慢呼吸的圖，加上往上飄的 z。減少動態效果時不呼吸，z 停在半空。
 * @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {SceneObject} o
 * @param {Projection & { now: number, reduced: boolean }} at
 */
function drawSleeping(ctx, g, o, { s, x: wx, y: wy, now, reduced }) {
  const frame = ctx.sprites?.frame?.('char-dragon', 0);
  if (frame) {
    const breathe = reduced ? 0 : Math.sin(now / 700) * 0.04;
    const w = frame.sw * 1.15 * s;
    const h = frame.sh * (0.62 + breathe) * s;
    blitSprite(g, frame, null, wx(o.x), wy(o.y), w, h);
  }
  g.save();
  g.textAlign = 'left';
  g.textBaseline = 'bottom';
  g.fillStyle = COLORS.paper;
  g.strokeStyle = COLORS.ink;
  g.lineWidth = Math.max(2, s);
  const p = reduced ? 0.5 : (now / 1800) % 1;
  g.globalAlpha = reduced ? 1 : Math.sin(p * Math.PI);
  g.font = `${Math.round(Math.max((8 + p * 4) * s, 10))}px ${PIXEL_FONT_STACK}`;
  g.strokeText('z', wx(o.x + 8 + p * 8), wy(o.y - 18 - p * 14));
  g.fillText('z', wx(o.x + 8 + p * 8), wy(o.y - 18 - p * 14));
  g.restore();
  o.top = o.y - 22;
}

/** 頭上的焦點小箭頭（金色，外面一圈墨色）。 @param {CanvasRenderingContext2D} g @param {SceneObject} o @param {Projection & { u: number }} at */
function drawFocusArrow(g, o, { x: wx, y: wy, u }) {
  const ax = Math.round(wx(o.x));
  const y0 = Math.round(wy((o.top ?? o.y - 32) - 3)) - 6 * u;
  g.fillStyle = COLORS.ink;
  for (let row = 0; row < 4; row++) g.fillRect(ax - (5 - row) * u, y0 + row * u - u, (5 - row) * 2 * u, u * 2);
  g.fillStyle = COLORS.gold;
  for (let row = 0; row < 4; row++) g.fillRect(ax - (4 - row) * u, y0 + row * u, (4 - row) * 2 * u, u);
}

/** @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view */
export function drawEfina(ctx, g, view) {
  const o = S.efina;
  if (!o) return;
  const projection = viewProjector(g, view);
  const { s, x: wx, y: wy } = projection;
  const reduced = ctx.reduced();
  const u = Math.max(1, Math.round(s));
  g.save();
  g.globalAlpha = 0.28;
  g.fillStyle = COLORS.ink;
  g.beginPath();
  g.ellipse(wx(o.x), wy(o.y), 9 * s, 2.5 * s, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();
  if (o.mode === 'sleep') {
    drawSleeping(ctx, g, o, { ...projection, now: view.now, reduced });
  } else {
    const walking = o.mode === 'walk' && !o.talking && !reduced;
    const frame = ctx.sprites?.frame?.(walking ? 'char-dragon-walk' : 'char-dragon', view.now);
    if (frame) {
      const dx = Math.round(wx(o.x - frame.sw / 2));
      const dy = Math.round(wy(o.y - frame.sh));
      g.save();
      if (o.right) {
        g.translate(dx + Math.round(frame.sw * s), dy);
        g.scale(-1, 1);
        g.drawImage(frame.img, frame.sx, frame.sy, frame.sw, frame.sh, 0, 0, Math.round(frame.sw * s), Math.round(frame.sh * s));
      } else {
        g.drawImage(frame.img, frame.sx, frame.sy, frame.sw, frame.sh, dx, dy, Math.round(frame.sw * s), Math.round(frame.sh * s));
      }
      g.restore();
      o.top = o.y - frame.sh;
    }
  }
  if (S.efinaFocus === o) drawFocusArrow(g, o, { ...projection, u });
}

// ── 小龍的導覽 ──

/**
 * 第一次進門的導覽（三塊：左邊、後牆、右邊），以及一般玩家第一次走近謊言小生物時的說明（旗標記在存檔，只說一次）。
 * 一般玩家由走來走去的小龍說；小龍玩家沒有那隻 NPC，導覽由自己說，謊言的說明不用（自己吃得到）。
 * @param {Ctx} ctx @param {number} at @param {[number, number]} pos
 */
export function guideTick(ctx, at, pos) {
  if (ctx.dialog?.open || ctx.sheet?.isOpen || S.pre || S.crate || ctx.replaying?.()) return;
  const def = room(ctx).efina;
  if (!def) return;
  const t = ctx.t;
  const speaker = S.efina ? t(def.label) : t('kinds.dragon');
  if (S.guideAt !== null) {
    if (at - S.guideAt < GUIDE_MS) return;
    S.guideAt = null;
    ctx.say([t('devroom.efina.guide')], speaker);
    return;
  }
  if (!S.efina || isDragon(ctx) || ctx.game.inspected.has(LIES_HINT)) return;
  const near = (S.lies ?? []).some((/** @type {SceneObject} */ o) => Math.hypot(o.x - pos[0], o.y - pos[1]) <= LIES_HINT_RADIUS);
  if (!near) return;
  ctx.markInspected('lies-hint', SCENE);
  ctx.say([t('devroom.efina.liesHint')], speaker);
}

// ── 謊言小生物 ──

/** 這次進房間的謊言物件（沒被吃掉的），隨機放在地板上。 @param {Ctx} ctx */
export function spawnLies(ctx) {
  const eaten = stored(ctx).eaten;
  const defs = liesLeft(lieDefs(ctx), eaten);
  // 先放好每一隻的位置（彼此隔 LIE_GAP 以上），再挑目標（盡量也隔開）
  /** @type {[number, number][]} */
  const spots = [];
  for (let i = 0; i < defs.length; i++) spots.push(apartPoint(WANDER, S.rng, spots, LIE_GAP, 60));
  /** @type {[number, number][]} */
  const taken = [...spots];
  return defs.map((def, i) => {
    const [x, y] = spots[i];
    const [tx, ty] = apartPoint(WANDER, S.rng, taken);
    taken.push([tx, ty]);
    return {
      id: `lie-${def.id}`, sprite: def.sprite, x, y, tx, ty, wait: S.rng() * 2, fleeing: false,
      label: room(ctx).lies.label, lines: [room(ctx).lies.label], solid: false,
      lie: def.id, def, taps: 0, bubble: null, shakeUntil: 0, fleeAt: 0, phase: i * 1.7,
    };
  });
}

/** 點到一隻謊言。 @param {Ctx} ctx @param {SceneObject} obj @param {number} at */
export function touchLie(ctx, obj, at) {
  const t = ctx.t;
  const reaction = lieReaction({ dragon: isDragon(ctx), taps: obj.taps ?? 0 }); // spawnLies 一定給了 taps、lie
  const truth = t(obj.def.truth, lieVars(obj.def, ctx.content));
  if (reaction.action === 'eat') {
    const previous = stored(ctx).eaten;
    const eaten = eatLie(previous, /** @type {string} */ (obj.lie), lieDefs(ctx));
    store(ctx, { eaten });
    if (eaten !== previous) ctx.track?.('lie_eaten', { id: obj.lie });
    S.lies = (S.lies ?? []).filter((l) => l !== obj);
    S.eating.push({ def: obj.def, x: obj.x, y: obj.y, at });
    ctx.refreshObjects();
    dragonSay(ctx, [t(room(ctx).lies.eat), truth], () => {
      if (allEaten(lieDefs(ctx), eaten)) unlock(ctx, ACH.fed);
    });
    return;
  }
  obj.taps = (obj.taps ?? 0) + 1;
  obj.bubble = { at, until: at + (reaction.showTruth ? TRUTH_MS : BUBBLE_MS), truth: reaction.showTruth ? truth : null };
  obj.shakeUntil = at + SHAKE_MS;
  if (reaction.flee && !ctx.reduced()) {
    obj.fleeAt = at + SHAKE_MS * 0.6;
    [obj.tx, obj.ty] = fleeTarget([obj.x, obj.y], ctx.game.player.pos, 64, WANDER);
  }
}

/**
 * 一張圖上的亮點（白眼睛、眼淚）：眨眼時用身體的顏色蓋掉。
 * @param {string} key @param {any} frame @returns {[number, number][]}
 */
export function shinePixels(key, frame) {
  const cached = S.shine.get(key);
  if (cached) return cached;
  /** @type {[number, number][]} */
  const out = [];
  try {
    const c = document.createElement('canvas');
    c.width = frame.sw;
    c.height = frame.sh;
    const cg = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d', { willReadFrequently: true }));
    cg.drawImage(frame.img, frame.sx, frame.sy, frame.sw, frame.sh, 0, 0, frame.sw, frame.sh);
    const data = cg.getImageData(0, 0, frame.sw, frame.sh).data;
    for (let y = 0; y < frame.sh; y++) {
      for (let x = 0; x < frame.sw; x++) {
        const i = (y * frame.sw + x) * 4;
        if (data[i + 3] > 128 && data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11 > 110) out.push([x, y]);
      }
    }
  } catch { /* 讀不到像素就不眨眼 */ }
  S.shine.set(key, out);
  return out;
}

/** @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {any} obj @param {ReturnType<typeof viewProjector>} projection @param {number} t @param {boolean} reduced */
function drawLieBody(ctx, g, obj, projection, t, reduced) {
  const { s, x: wx, y: wy } = projection;
  const frame = ctx.sprites?.frame?.(obj.sprite, 0);
  if (!frame) return;
  const bob = reduced ? 0 : Math.sin(t / 520 + obj.phase) * 2 + 2;
  const shake = !reduced && t < obj.shakeUntil ? Math.sin(t / 22) * 1.4 : 0;
  const x = obj.x + shake;
  // 地上的影子：飄起來時變小
  g.save();
  g.globalAlpha = 0.28;
  g.fillStyle = COLORS.ink;
  g.beginPath();
  g.ellipse(wx(obj.x), wy(obj.y), (8 - bob * 0.6) * s, 2.5 * s, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();
  const bodyTop = obj.y - frame.sh - bob - 2;
  blitSprite(g, frame, projection, x, { top: bodyTop });
  // 眨眼：每隻錯開，每 3.4 秒一次、0.16 秒
  const blink = ((t + obj.phase * 900) % 3400) < 160;
  if (blink) {
    const left = Math.round(wx(x - frame.sw / 2));
    const top = Math.round(wy(bodyTop));
    g.fillStyle = BODY_INK;
    const u = s;
    for (const [px, py] of shinePixels(obj.sprite, frame)) g.fillRect(Math.floor(left + px * u), Math.floor(top + py * u), Math.ceil(u), Math.ceil(u));
  }
  obj.top = bodyTop;
  // 被點到：哭得更兇，兩邊各掉幾滴眼淚（減少動態效果時不畫）
  if (!reduced && t < obj.shakeUntil + 700) {
    const since = t - (obj.shakeUntil - SHAKE_MS);
    g.fillStyle = COLORS.cyan;
    for (let i = 0; i < 3; i++) {
      const p = ((since / 420) + i / 3) % 1;
      for (const side of [-1, 1]) {
        const dx = side * (6 + p * 5);
        const dy = 14 + p * 14;
        g.globalAlpha = 1 - p;
        g.fillRect(Math.round(wx(x + dx)), Math.round(wy(obj.top + dy)), Math.max(1, Math.round(s)), Math.max(1, Math.round(s * 2)));
      }
    }
    g.globalAlpha = 1;
  }
}

/** @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {ReturnType<typeof viewProjector>} projection @param {number} t @param {boolean} reduced */
function drawEatenLies(ctx, g, projection, t, reduced) {
  const { s, x: wx, y: wy } = projection;
  // 吃掉：縮成一顆發光小糖，再散成小星星；減少動態效果時直接淡出
  S.eating = S.eating.filter((e) => t - e.at < EAT_MS);
  for (const e of S.eating) {
    const p = (t - e.at) / EAT_MS;
    const frame = ctx.sprites?.frame?.(e.def.sprite, 0);
    const cx = wx(e.x);
    const cy = wy(e.y - 14);
    g.save();
    if (reduced) {
      if (frame) {
        g.globalAlpha = Math.max(0, 1 - p * 1.6);
        blitSprite(g, frame, projection, e.x, { top: e.y - 34 }, 32, 32);
      }
    } else if (p < 0.45) {
      const k = 1 - p / 0.45 * 0.85;
      if (frame) {
        g.globalAlpha = 1;
        const w = 32 * k * s;
        g.drawImage(frame.img, frame.sx, frame.sy, frame.sw, frame.sh, Math.round(cx - w / 2), Math.round(cy - w / 2), Math.round(w), Math.round(w));
      }
      g.globalAlpha = p / 0.45;
      g.fillStyle = COLORS.gold;
      g.beginPath();
      g.arc(cx, cy, (2 + p * 6) * s, 0, Math.PI * 2);
      g.fill();
    } else {
      const q = (p - 0.45) / 0.55;
      g.globalAlpha = 1 - q;
      g.fillStyle = COLORS.gold;
      g.beginPath();
      g.arc(cx, cy, (3.5 - q * 2) * s, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = COLORS.paper;
      g.fillRect(Math.round(cx - s), Math.round(cy - s), Math.round(s * 1.5), Math.round(s * 1.5));
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * 2 * i) / 8;
        const r = (4 + q * 14) * s;
        g.fillStyle = i % 2 ? COLORS.gold : COLORS.paper;
        g.fillRect(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r), Math.max(1, Math.round(s)), Math.max(1, Math.round(s)));
      }
    }
    g.restore();
  }
}

/** @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view */
export function drawLies(ctx, g, view) {
  const projection = viewProjector(g, view);
  const { s, x: wx, y: wy } = projection;
  const t = view.now;
  const reduced = ctx.reduced();
  const lies = S.lies ?? [];
  for (const obj of lies) drawLieBody(ctx, g, obj, projection, t, reduced);
  // 焦點：頭上一個小箭頭＋名字（核心的箭頭畫在腳邊，會蓋到身體）
  const focus = S.lieFocus;
  if (focus && lies.includes(focus)) {
    const u = Math.max(1, Math.round(s));
    const ax = Math.round(wx(focus.x));
    const y0 = Math.round(wy((focus.top ?? focus.y - 34) - 3)) - 6 * u;
    g.fillStyle = COLORS.ink;
    for (let row = 0; row < 4; row++) g.fillRect(ax - (5 - row) * u, y0 + row * u - u, (5 - row) * 2 * u, u * 2);
    g.fillStyle = COLORS.gold;
    for (let row = 0; row < 4; row++) g.fillRect(ax - (4 - row) * u, y0 + row * u, (4 - row) * 2 * u, u);
  }
  // 對話泡泡
  for (const obj of lies) {
    if (!obj.bubble || t > obj.bubble.until) continue;
    const lines = obj.bubble.truth
      ? [{ text: ctx.t(room(ctx).lies.sob) }, { text: obj.bubble.truth, small: true, color: COLORS.blue }]
      : [{ text: ctx.t(obj.def.lie) }];
    bubble(g, lines, wx(obj.x), wy((obj.top ?? obj.y - 34) - 2), s, { maxW: obj.bubble.truth ? 170 : 140 });
  }
  drawEatenLies(ctx, g, projection, t, reduced);
}
