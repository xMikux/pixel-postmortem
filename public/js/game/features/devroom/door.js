// @ts-check
// 開發者小房間（從 features/devroom.js 拆出來）：祭典廣場的後台門，一個獨立的功能模組（id devroom-door）。
// 謝幕（成就 finale）之前什麼都沒有；謝幕之後，左邊那座石燈籠的火光會偶爾晃一下；調查兩座燈籠中間那塊鬆掉的石板，
// 才會露出門（記在 game.inspected 的 devroom/door-found）。所有掛鉤都只在祭典廣場（scenes 宣告），小房間的事在 room.js。
/** @import { Ctx, DrawView, SceneObject } from '../../../../../types/ctx' */
import { defineFeature } from '../../registry.js';
import { COLORS } from '../../../engine/palette.js';
import { festivalLit } from '../../festival-state.js';
import * as R from '../../devroom.js';
import { renderAbout } from './about.js';
import { viewport } from './draw.js';
import { dist, doorState, HINT_MS, HL_RADIUS, LANTERN_FLICKER_MS, now, REVEAL_MS, room, S, UNLOCK_CHECK_MS } from './state.js';

/** 調查燈籠旁的石板：石板是鬆的，一踩，旁邊的木板滑開露出門。 @param {Ctx} ctx @param {SceneObject} obj */
export function pushLantern(ctx, obj) {
  const t = ctx.t;
  ctx.say([t('devroom.door.loose'), t('devroom.door.push')], t(/** @type {string} */ (obj.focusLabel)), () => {
    if (!ctx.game.inspected.has(R.DOOR_FOUND)) {
      ctx.game.inspected.add(R.DOOR_FOUND);
      ctx.persist();
    }
    S.revealAt = now();
    S.door = doorState(ctx);
    ctx.refreshObjects();
    ctx.showToast(t('devroom.door.found'));
    renderAbout(ctx);
  });
}

/** 祭典廣場：謝幕之後還沒找到門，左邊那座石燈籠的火光偶爾晃一下（減少動態效果時一直微微亮著）；找到的那一刻門慢慢浮出來、揚起一點灰。 @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view */
export function drawPlazaDoor(ctx, g, view) {
  const { s, wx, wy } = viewport(view, g);
  const reduced = ctx.reduced();
  if (S.door === 'clue') {
    const [fx, fy] = R.LANTERN.flame;
    const near = view.focus?.id === R.LANTERN.id || dist(ctx.game.player.pos, [R.LANTERN.x, R.LANTERN.y]) <= HL_RADIUS;
    const phase = (view.now % LANTERN_FLICKER_MS) / LANTERN_FLICKER_MS;
    const flare = reduced ? 0.35 : phase < 0.14 ? Math.sin((phase / 0.14) * Math.PI) : 0;
    const a = Math.min(1, flare + (near ? 0.45 : 0));
    if (a > 0.01) {
      g.save();
      g.globalCompositeOperation = 'lighter';
      const r = (10 + 6 * flare) * s;
      const grad = g.createRadialGradient(wx(fx), wy(fy), 0, wx(fx), wy(fy), r);
      grad.addColorStop(0, `rgba(255, 205, 117, ${0.9 * a})`);
      grad.addColorStop(1, 'rgba(255, 205, 117, 0)');
      g.fillStyle = grad;
      g.fillRect(wx(fx) - r, wy(fy) - r, r * 2, r * 2);
      g.restore();
    }
    return;
  }
  const since = view.now - S.revealAt;
  if (S.door !== 'open' || since >= REVEAL_MS || reduced) return;
  const p = since / REVEAL_MS;
  const frame = ctx.sprites?.frame?.('door-open', 0);
  const { x, y } = R.PLAZA_DOOR;
  if (frame) {
    g.save();
    g.globalAlpha = p;
    g.drawImage(frame.img, frame.sx, frame.sy, frame.sw, frame.sh, Math.round(wx(x - frame.sw / 2)), Math.round(wy(y - frame.sh)), Math.round(frame.sw * s), Math.round(frame.sh * s));
    g.restore();
  }
  g.save();
  g.fillStyle = COLORS.mist;
  for (let i = 0; i < 10; i++) {
    const side = i % 2 ? 1 : -1;
    const k = (i >> 1) / 5;
    g.globalAlpha = (1 - p) * 0.8;
    g.fillRect(Math.round(wx(x + side * (8 + p * 18 + k * 10))), Math.round(wy(y - 2 - k * 8 - p * 6)), Math.max(1, Math.round(s * 2)), Math.max(1, Math.round(s * 2)));
  }
  g.restore();
}

export default defineFeature({
  id: 'devroom-door',
  scenes: [R.PLAZA],
  order: { before: ['festival'] }, // festival 的 objects 要看得到這裡加的石板與門（features/festival.js 的 order.after）

  onEnterScene(ctx) {
    S.plazaAt = festivalLit(ctx.game.inspected) ? now() : Infinity;
  },

  /** 離開廣場：燈籠提示的計時歸零（進廣場時重新算）。 */
  onLeaveScene() {
    S.plazaAt = Infinity;
  },

  /** 謝幕後多一塊能調查的石板（燈籠旁），找到之後多一扇後台門。 @param {Ctx} ctx @param {SceneObject[]} list */
  objects(ctx, list) {
    if (!room(ctx) || !ctx.content.scenes[R.SCENE] || ctx.replaying()) return list;
    const was = S.door;
    S.door = doorState(ctx);
    if (was === 'hidden' && S.door !== 'hidden') S.plazaAt = now() + 1000; // 剛謝幕：燈籠提示等「祭典開始」的提示（features/festival.js）播完
    if (S.door === 'clue') return /** @type {SceneObject[]} */ ([...list, R.lanternObject()]);
    if (S.door === 'open') return /** @type {SceneObject[]} */ ([...list, R.plazaDoor(true, /** @type {[number, number]} */ (ctx.content.scenes[R.SCENE].entry))]);
    return list;
  },

  /** 石燈籠旁的石板。開著的後台門是一般的門，交給核心。 @param {Ctx} ctx @param {SceneObject} obj */
  onInteract(ctx, obj) {
    if (obj?.devroomLantern) {
      pushLantern(ctx, obj);
      return true;
    }
    return false;
  },

  /** 謝幕了沒（門要不要換樣子）；謝幕之後第一次在廣場：一句提示（只說一次）。 @param {Ctx} ctx @param {{ now: number }} info */
  tick(ctx, { now: at }) {
    // 門已經開了就沒有要看的：謝幕的成就與「找到門」的旗標只會增加，進廣場重算物件（objects）時 S.door 會重新算
    if (S.door === 'open') return;
    if (!room(ctx) || !festivalLit(ctx.game.inspected) || at - S.lastUnlockCheck <= UNLOCK_CHECK_MS) return;
    S.lastUnlockCheck = at;
    if (S.plazaAt === Infinity) S.plazaAt = at;
    const state = doorState(ctx);
    if (S.door !== null && state !== S.door) ctx.refreshObjects();
    if (state === 'clue' && !ctx.game.inspected.has(R.DOOR_HINT) && !ctx.dialog.open && !ctx.sheet.isOpen && at - S.plazaAt > HINT_MS) {
      ctx.game.inspected.add(R.DOOR_HINT);
      ctx.persist();
      ctx.showToast(ctx.t('devroom.door.hint'));
    }
  },

  /** 門浮出來的那一下自己畫（核心先不畫門）。 @param {Ctx} ctx @param {DrawView} opts */
  drawOptions(ctx, opts) {
    if (!room(ctx)) return opts;
    if (S.door === 'open' && opts.now - S.revealAt < REVEAL_MS && !ctx.reduced()) {
      return { ...opts, objects: (opts.objects ?? []).filter((/** @type {SceneObject} */ o) => o.id !== R.PLAZA_DOOR.id) };
    }
    return opts;
  },

  /** @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view */
  draw(ctx, g, view) {
    if (!room(ctx) || !festivalLit(ctx.game.inspected)) return;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    try {
      drawPlazaDoor(ctx, g, view);
    } finally {
      g.restore();
    }
  },
});
