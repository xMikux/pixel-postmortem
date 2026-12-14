// @ts-check
// 開發者小房間（從 features/devroom.js 拆出來）：小房間這個場景的功能模組（id devroom），把各檔接到掛鉤上。
// 祭典廣場的後台門在 door.js（另一個模組）；面板、畫圖、謊言與小龍各在自己的檔（見 features/devroom.js 的說明）。
/** @import { Ctx, DrawView, SceneObject, Snapshot } from '../../../../../types/ctx' */
import { defineFeature } from '../../registry.js';
import { $, stopKeys } from '../../../engine/dom.js';
import { COLORS } from '../../../engine/palette.js';
import { unlock } from '../achievements.js';
import * as R from '../../devroom.js';
import { renderAbout, enterFromTitle } from './about.js';
import { cratePool, drawCrate, inspectCut, openCrate } from './crate.js';
import { drawEfina, drawLies, guideTick, lieDefs, spawnEfina, spawnLies, talkEfina, touchLie } from './critters.js';
import { drawFaded, drawNap, drawPre } from './draw.js';
import { openCorner, openExhibit, openExtra } from './exhibits.js';
import { openJukebox, stopJukebox } from './jukebox.js';
import { drawHighlights, propSprite, releaseHighlights } from './highlights.js';
import { openStats, statsTick, stopStats } from './stats.js';
import { prepareStatsArt } from './stats-art.js';
import {
  ABOUT_BTN, ACH, doorFound, doorState, ENTER_MURMUR_MS, finale, ID, isDragon, now, room, S, stored, WANDER,
} from './state.js';
import { boardMs, drawBoard, resetBoardMs } from './timeline.js';
import { allFlags, button, checkAll } from './ui.js';

/** @type {ReturnType<typeof collectRoomObjects> | undefined} */
let roomObjects;
/** @type {{ lies: NonNullable<typeof S.lies>, neighbors: NonNullable<typeof S.lies>[] } | undefined} */
let lieNeighbors;

/** @param {Ctx} ctx */
function collectRoomObjects(ctx) {
  const { content, visible } = ctx;
  return {
    content, visible,
    board: visible?.find((o) => o.exhibit === 'board'),
    nest: visible?.find((o) => o.corner === 'nest'),
    nap: room(ctx).corner?.find((c) => c.nap)?.nap,
    props: /** @type {Map<SceneObject, SceneObject>} */ (new Map()),
  };
}

/** @param {Ctx} ctx */
function cachedRoomObjects(ctx) {
  if (roomObjects?.content !== ctx.content || roomObjects.visible !== ctx.visible) roomObjects = collectRoomObjects(ctx);
  return roomObjects;
}

function clearRoomCaches() {
  roomObjects = lieNeighbors = undefined;
  resetBoardMs();
}

/**
 * 補發小房間的成就：四隻謊言已經吃完（吃飽了）、規則裡的東西都看過（幕後花絮），但當時的對話或面板沒有正常關掉
 * （例如吃完最後一隻、對話還開著就重新整理）。已經解開的 unlock 會略過，不會重複跳提示。
 * @param {Ctx} ctx @param {Iterable<string>} inspected
 */
export function catchUpUnlocks(ctx, inspected) {
  if (!room(ctx)) return;
  if (R.allEaten(lieDefs(ctx), stored(ctx).eaten)) unlock(ctx, ACH.fed);
  checkAll(ctx, inspected);
}

function resetRoom() {
  clearRoomCaches();
  releaseHighlights(); // 描邊的離屏畫布：離開房間就不用了，下次走近時再算
  stopJukebox(); // 離開房間、從頭開始：點唱機停
  stopStats(); // 統計看板也停止讀取
  S.guideAt = null;
  S.lies = null;
  S.eating = [];
  S.nap = { still: 0, napping: false };
  S.segment = -1;
  S.pre = null;
  S.lieFocus = null;
  S.crate = null;
  S.efina = null;
  S.efinaTalks = 0;
  S.efinaComplete = false;
  S.efinaFocus = null;
  S.wardrobeOpen = false;
  S.faded = [];
}

/** @param {Ctx} ctx @param {number} at */
function finishRoomAnimations(ctx, at) {
  if (S.pre && at - S.pre.at >= S.pre.ms) {
    const then = S.pre.then;
    S.pre = null;
    then();
  }
  if (S.crate && R.crateTimeline(at - S.crate.at, ctx.reduced()).done) {
    const pop = S.crate;
    S.crate = null;
    const exhibit = room(ctx).exhibits.find((/** @type {any} */ e) => e.id === pop.obj.exhibit);
    if (exhibit) {
      openCrate(ctx, exhibit, { id: pop.id, fresh: pop.fresh });
      if (pop.fromCanvasTouch) ctx.sheet.guardOpeningTouch();
    }
  }
}

/** @param {NonNullable<typeof S.lies>} lies @param {number} at @param {number} dt @param {boolean} frozen @param {boolean} reduced */
function moveLies(lies, at, dt, frozen, reduced) {
  if (lieNeighbors?.lies !== lies) lieNeighbors = { lies, neighbors: lies.map((obj) => lies.filter((other) => other !== obj)) };
  for (let i = 0; i < lies.length; i++) {
    const obj = lies[i];
    if (obj.fleeAt && at >= obj.fleeAt) {
      obj.fleeAt = 0;
      obj.fleeing = true;
      obj.wait = 0;
    }
    if (!frozen || obj.fleeing) R.wanderStep(obj, { dt, rng: S.rng, rects: WANDER, reduced, others: lieNeighbors.neighbors[i] });
  }
}

/** @param {Ctx} ctx @param {number} at @param {number} dt @param {boolean} frozen */
function moveCritters(ctx, at, dt, frozen) {
  // 謊言：飄來飄去；被點到的先抖一下再飄開
  if (S.lies?.length) moveLies(S.lies, at, dt, frozen, ctx.reduced());

  // 小龍：走來走去、偶爾回窩睡覺（睡著時不能調查）
  if (S.efina) {
    const o = S.efina;
    if (!frozen || !o.talking) R.efinaStep(o, { dt: frozen ? 0 : dt, rng: S.rng, reduced: ctx.reduced(), talking: Boolean(o.talking) });
    o.lines = [room(ctx).efina.label];
  }
}

/** @param {Ctx} ctx @param {DrawView} opts */
function placeProps(ctx, opts) {
  /** @type {SceneObject[]} */
  const objects = [];
  S.faded.length = 0;
  const [px, py] = ctx.game.player.pos;
  const { props } = cachedRoomObjects(ctx);
  for (const o of opts.objects ?? []) {
    if (o.lie || o.efina) continue;
    objects.push(o);
    if (!o.prop || (o.exhibit === 'crate' && S.crate)) continue;
    const sprite = propSprite(o);
    let clone = props.get(o);
    if (!clone || clone.sprite !== sprite) {
      clone = { id: `${o.id}~prop`, sprite, x: o.prop.at[0], y: o.prop.at[1], solid: false };
      props.set(o, clone);
    }
    // 前排的物件（腳底比玩家低）擋到玩家時，改成自己畫半透明的（核心照 y 排序本來就會把它畫在玩家前面）
    const frame = ctx.sprites?.frame?.(sprite, 0);
    if (frame && clone.y > py && Math.abs(px - clone.x) < frame.sw / 2 + 10 && py > clone.y - frame.sh) S.faded.push(clone);
    else objects.push(clone);
  }
  return objects;
}

export default defineFeature({
  id: ID,
  // 祭典廣場的後台門是另一個模組（door.js）。換裝（drawOptions）在每個場景都要；onLeaveScene、freezes 收的是小房間的狀態，離開就清掉
  scenes: { onEnterScene: [R.SCENE], objects: [R.SCENE], onInteract: [R.SCENE], tick: [R.SCENE], draw: [R.SCENE] },

  /** 標題「關於」裡加一顆捷徑（謝幕前是停用的「???」，謝幕後可以直接進房間）。測試與截圖可以用 ?seed= 固定亂數。 @param {Ctx} ctx */
  init(ctx) {
    const seed = Number(new URLSearchParams(globalThis.location?.search ?? '').get('seed'));
    if (Number.isFinite(seed) && seed > 0) S.rng = R.seededRng(seed);
    const body = $('about-body');
    if (body && !$(ABOUT_BTN)) {
      const btn = button('', () => enterFromTitle(ctx), 'plain-btn dr-about-btn');
      btn.id = ABOUT_BTN;
      btn.hidden = true;
      body.after(btn);
    }
    renderAbout(ctx);
  },

  /** @param {Ctx} ctx */
  onRenderText(ctx) {
    clearRoomCaches();
    renderAbout(ctx);
  },

  /** @param {Ctx} ctx */
  onStart(ctx) {
    resetRoom();
    S.door = null;
    S.revealAt = -Infinity;
    S.panel = null;
    stopKeys(S, true);
    renderAbout(ctx);
    // 讀檔、繼續：onStart 時 game.inspected 還是上一局的，看存檔的
    catchUpUnlocks(ctx, ctx.getSave()?.inspected ?? []);
  },

  /** @param {Ctx} ctx */
  onEnterScene(ctx) {
    clearRoomCaches();
    catchUpUnlocks(ctx, ctx.game.inspected);
    // 進過小房間：之後成就面板才提小房間
    if (ctx.game?.inspected && !ctx.game.inspected.has(R.ENTERED)) {
      ctx.game.inspected.add(R.ENTERED);
      ctx.persist?.();
      ctx.track?.('devroom_entered');
      // 第一次進門：小龍說一句導覽，告訴玩家房間的三塊
      S.guideAt = now();
    }
    if (isDragon(ctx)) S.enterAt = now();
  },

  onLeaveScene() {
    resetRoom();
  },

  /** 回標題：點唱機停、統計看板停止讀取、描邊的離屏畫布釋放。 */
  onStop() {
    clearRoomCaches();
    releaseHighlights();
    stopJukebox();
    stopStats();
  },

  /** 小房間多四隻謊言和走來走去的小龍。 @param {Ctx} ctx @param {SceneObject[]} list */
  objects(ctx, list) {
    if (!room(ctx)) return list;
    prepareStatsArt(ctx); // 統計螢幕的圖是程式畫的，第一次進房間時讓圖庫認得它
    if (!S.lies) S.lies = spawnLies(ctx);
    if (S.efina === null) S.efina = spawnEfina(ctx) ?? false;
    return [...list, ...S.lies, ...(S.efina ? [S.efina] : [])];
  },

  /** @param {Ctx} ctx @param {SceneObject} obj @param {{ now: number, fromCanvasTouch?: boolean }} info */
  onInteract(ctx, obj, { now: at, fromCanvasTouch }) {
    if (!room(ctx) || S.pre || S.crate) return false;
    // 回祭典廣場的門一律開著（requires 只是讓地圖照 defend 判斷廣場解開了沒）
    if (obj.door?.to === R.PLAZA) {
      ctx.travel(R.PLAZA, /** @type {[number, number]} */ (obj.door.at));
      return true;
    }
    if (obj.lie) {
      touchLie(ctx, obj, at);
      return true;
    }
    if (obj.efina) {
      talkEfina(ctx, obj);
      return true;
    }
    if (obj.exhibit) {
      const exhibit = room(ctx).exhibits.find((/** @type {any} */ e) => e.id === obj.exhibit);
      if (!exhibit) return false;
      openExhibit(ctx, obj, exhibit, fromCanvasTouch);
      return true;
    }
    if (obj.cut) {
      inspectCut(ctx, obj);
      return true;
    }
    if (obj.jukebox) {
      openJukebox(ctx, obj);
      return true;
    }
    if (obj.stats) {
      openStats(ctx, obj);
      return true;
    }
    if (obj.extra) {
      const extra = room(ctx).extras?.find((/** @type {any} */ x) => x.id === obj.extra);
      if (!extra) return false;
      openExtra(ctx, obj, extra);
      return true;
    }
    if (obj.corner) {
      const corner = room(ctx).corner?.find((/** @type {any} */ c) => c.id === obj.corner);
      if (!corner) return false;
      openCorner(ctx, obj, corner);
      return true;
    }
    return false;
  },

  /** 開面板前的小動畫、木箱的動畫播放中，玩家不能動。 */
  freezes() {
    return Boolean(S.pre || S.crate);
  },

  /** @param {Ctx} ctx @param {{ now: number, dt: number, frozen: boolean }} info */
  tick(ctx, { now: at, dt, frozen }) {
    if (!room(ctx)) return;
    statsTick(); // 統計看板的面板被取代或直接收掉時，停止讀取

    finishRoomAnimations(ctx, at);

    const player = ctx.game.player;
    guideTick(ctx, at, player.pos);
    // 告示板：標籤跟著玩家沿著牆走（follow 的範圍內，免得點選中心靠到旁邊的捲軸）；站在前面那一段的圖釘亮起
    const { board, nest, nap: napDef } = cachedRoomObjects(ctx);
    if (board?.pins) {
      board.homeX ??= board.x;
      const lo = board.pins.follow?.[0] ?? board.pins.x[0] + 6;
      const hi = board.pins.follow?.[1] ?? board.pins.x[1] - 6;
      S.segment = R.boardSegment(player.pos, board.pins, boardMs(ctx).length);
      board.x = S.segment >= 0 ? Math.max(lo, Math.min(hi, player.pos[0])) : board.homeX;
    }

    moveCritters(ctx, at, dt, frozen);

    // 小龍的窩：停 3 秒睡著，一動就醒
    if (nest?.zone && napDef) {
      const moving = player.moving || Boolean(player.target) || ctx.held.size > 0;
      const result = R.napStep(S.nap, {
        dragon: isDragon(ctx), inNest: R.inZone(player.pos, nest.zone), moving, busy: frozen && !S.nap.napping, dt, seconds: napDef.seconds,
      });
      S.nap = result.state;
      if (result.event === 'sleep') S.napAt = at;
      if (result.event === 'wake') {
        ctx.addFloat(player.pos[0], player.pos[1] - 40, ctx.t(napDef.wake), COLORS.gold);
        unlock(ctx, napDef.achievement ?? ACH.nap);
      }
    }
  },

  /**
   * 所有場景：小龍換裝後玩家角色用換裝圖。
   * 小房間：實體物件（prop）加進去給核心照 y 排序畫；謊言、小龍、播動畫中的木箱自己畫。小龍玩家進門的碎念、打盹時把角色藏起來。
   * （祭典廣場的門浮出來的那一下在 door.js。）換裝要跨場景，所以這個掛鉤沒有用 scenes 限定，小房間的部分自己看場景。
   * @param {Ctx} ctx @param {DrawView} opts
   */
  drawOptions(ctx, opts) {
    if (!room(ctx)) return opts;
    // 小龍換上衣櫃的衣服：不管在哪個場景，走路的角色都是 32 px 的換裝版（站立與走路），只有回衣櫃「換回來」才恢復。
    if (isDragon(ctx) && !ctx.replaying() && ctx.featureData(ID)?.dressed === true) opts = { ...opts, kind: R.DRESS_KIND };
    if (ctx.game.sceneId !== R.SCENE) return opts;
    const out = { ...opts };
    if (isDragon(ctx) && opts.now - S.enterAt < ENTER_MURMUR_MS && !ctx.replaying()) out.murmur = ctx.t('devroom.dragon.enter');
    if (S.nap.napping) {
      out.playerAlpha = 0;
      out.murmur = '';
    }
    out.objects = placeProps(ctx, opts);
    const focus = opts.focus;
    S.lieFocus = focus?.lie ? focus : null;
    S.efinaFocus = focus?.efina ? focus : null;
    if (S.lieFocus || S.efinaFocus) out.focus = null;
    return out;
  },

  /** @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view */
  draw(ctx, g, view) {
    if (!room(ctx)) return;
    const { board, nap } = cachedRoomObjects(ctx);
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    try {
      drawFaded(ctx, g, view);
      drawHighlights(ctx, g, view);
      drawBoard(ctx, g, view, board);
      drawPre(ctx, g, view);
      drawCrate(ctx, g, view);
      drawNap(ctx, g, view, nap?.zz);
      drawEfina(ctx, g, view);
      drawLies(ctx, g, view);
    } finally {
      g.restore();
    }
  },

  /** @param {Ctx} ctx @param {Snapshot} snap */
  snapshot(ctx, snap) {
    if (!room(ctx)) return snap;
    const data = stored(ctx);
    const flags = allFlags(ctx);
    const ids = cratePool(ctx).map((r) => r.id);
    const crate = R.crateState(data.crate, ids);
    const at = performance.now();
    return {
      ...snap,
      devroom: {
        unlocked: finale(ctx) && doorFound(ctx),
        about: R.aboutButton(finale(ctx)).disabled ? 'hidden' : 'open',
        guide: S.guideAt !== null,
        door: doorState(ctx),
        dragon: isDragon(ctx),
        panel: S.panel ? { ...S.panel } : null,
        pre: S.pre?.kind ?? null,
        crateAnim: S.crate ? { id: S.crate.id, img: S.crate.img, fresh: S.crate.fresh, phase: R.crateTimeline(at - S.crate.at, ctx.reduced()).phase } : null,
        crate: { seen: crate.seen.length, left: R.crateLeft(crate, ids), total: ids.length },
        dressed: data.dressed,
        efina: S.efina ? { x: Math.round(S.efina.x), y: Math.round(S.efina.y), mode: S.efina.mode } : null,
        segment: S.segment,
        seen: R.seenCount(ctx.game.inspected, flags),
        lies: (S.lies ?? []).map((l) => ({ id: l.lie, x: Math.round(l.x), y: Math.round(l.y), taps: l.taps, bubble: Boolean(l.bubble && at < l.bubble.until) })),
        eaten: data.eaten,
        drawn: data.drawn.length,
        spot: data.spot,
        napping: S.nap.napping,
      },
    };
  },
});
