// @ts-check
// 功能模組：走地圖過場。換場景時蓋上一張路線圖，玩家的角色從上一站走到下一站，下面的名牌寫要去哪、去做什麼。
// 什麼時候播、播多久、版面怎麼排都在 ../travelmap.js（純函式）；這裡只做接線、畫圖與輸入。
// 寬螢幕看得到整張蛇行的地圖；直式手機把路線排成直的，鏡頭跟著角色。點一下、按空白鍵／Enter／Esc 可以跳過。
// 使用者要減少動態效果時，同一張地圖改成不會動的地圖卡：起點與終點標出來、這次走的路畫成實線，
// 鏡頭不移、角色不跑，停一下自己收掉，點一下或按任意鍵也可以繼續。
/** @import { Ctx, Snapshot, Sprites } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { $, el, coarse } from '../../engine/dom.js';
import { COLORS } from '../../engine/palette.js';
import { fadeTransition } from '../travel.js';
import { playerKind } from '../progress.js';
import { musicCues } from './music.js';
import { festivalNight } from './festival-light.js';
import { festivalLit, PLAZA } from '../festival-state.js';
import {
  continueKey, createRun, mapCamera, mapScale, routeLayout, routeOf, routeTrack, seenKey, stationNote, stationStates,
  stillFocus, stillTimeline, travelConfig, travelPlan, travelTimeline, visitedStations, walkerAt,
} from '../travelmap.js';

const SKIP_KEYS = new Set(['Space', 'Enter', 'NumpadEnter', 'Escape']);
const DOT_GAP = 8;
/** 靜止的地圖卡：這次走的那一段點得比較密，看起來是一條實線。 */
const STILL_DOT_GAP = 3;
/** 靜止的地圖卡：箭頭畫在每一段路的哪裡（0 是出發那一端，1 是抵達那一端）。 */
const CHEVRON_AT = 0.38;
const GRID = 16;
const THUMB = { w: 64, h: 36 };
/** 鏡頭看的點：角色往目的地偏一點，還沒走到就看得到要去哪。 */
const LOOK_AHEAD = 0.35;
/** 角色離目的地這麼近（地圖像素）就把箭頭收起來，免得疊在角色身上。 */
const ARROW_HIDE = 40;

/** @type {ReturnType<typeof build> | null} 第一次播的時候才建 DOM */
let ui = null;
/** @type {{ mode: string, still: boolean, from: string, to: string, skip: () => boolean, skipped: () => boolean } | null} 正在播的過場 */
let active = null;

function build() {
  const root = el('div');
  root.id = 'travelmap';
  root.hidden = true;
  const canvas = el('canvas', 'tm-canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const labels = el('div', 'tm-labels');
  labels.setAttribute('aria-hidden', 'true');

  const head = el('div', 'tm-head');
  const chapter = el('span', 'px-pill tm-chapter');
  const skip = el('button', 'plain-btn tm-skip');
  skip.type = 'button';
  head.append(chapter, skip);

  const plate = el('div', 'tm-plate px-frame');
  plate.setAttribute('role', 'status');
  const thumb = el('canvas', 'tm-thumb');
  thumb.width = THUMB.w;
  thumb.height = THUMB.h;
  thumb.setAttribute('aria-hidden', 'true');
  const text = el('div', 'tm-plate-text');
  const plateHead = el('div', 'tm-plate-head');
  const station = el('span', 'px-pill tm-station');
  const go = el('span', 'tm-go');
  plateHead.append(station, go);
  const title = el('h2', 'tm-title');
  // 靜止的地圖卡才有：從哪一站出發、怎麼繼續
  const from = el('p', 'tm-from');
  const line = el('p', 'tm-line');
  const bar = el('span', 'tm-bar');
  bar.setAttribute('aria-hidden', 'true');
  const fill = el('i');
  bar.append(fill);
  const hint = el('p', 'tm-hint');
  text.append(plateHead, title, from, line, bar, hint);
  plate.append(thumb, text);

  root.append(canvas, labels, head, plate);
  $('app').append(root);
  return { root, canvas, labels, head, chapter, skip, plate, thumb, station, go, title, from, line, bar, fill, hint };
}

/** @param {KeyboardEvent} event */
const pickKey = (event) => ({ key: event.key, ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey });

/** 把房間背景縮成名牌上的小圖。 @param {HTMLCanvasElement} thumb @param {Sprites | null} sprites @param {string | undefined} bg @param {boolean} night */
function paintThumb(thumb, sprites, bg, night) {
  const frame = bg && night ? sprites?.frame(bg) : null;
  const img = frame ? festivalNight(frame)?.night : bg ? sprites?.image?.(bg) : null;
  const g = img ? thumb.getContext('2d') : null;
  thumb.hidden = !g;
  if (!img || !g) return;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.clearRect(0, 0, thumb.width, thumb.height);
  g.drawImage(img, 0, 0, thumb.width, thumb.height);
}

/** @param {CanvasRenderingContext2D} g @param {[number, number]} point @param {boolean} lit @param {boolean} open */
function drawNode(g, [x, y], lit, open) {
  g.fillStyle = COLORS.ink;
  g.fillRect(x - 7, y - 7, 14, 14);
  if (open && !lit) {
    g.fillStyle = COLORS.steel;
    g.fillRect(x - 6, y - 6, 12, 12);
  }
  g.fillStyle = lit ? COLORS.gold : COLORS.slate;
  g.fillRect(x - 5, y - 5, 10, 10);
  g.fillStyle = lit ? COLORS.paper : open ? COLORS.steel : COLORS.ink;
  g.fillRect(x - 5, y - 5, 4, 2);
  g.fillRect(x - 5, y - 3, 2, 2);
  if (lit) {
    g.fillStyle = COLORS.goldDark;
    g.fillRect(x - 3, y + 3, 8, 2);
  }
}

/** 抵達時從那一站往外擴的方框。 @param {CanvasRenderingContext2D} g @param {[number, number]} point @param {number} since @param {number} pulseMs */
function drawPulse(g, [x, y], since, pulseMs) {
  if (since < 0 || since >= pulseMs) return;
  const r = 8 + Math.floor(since / pulseMs * 14);
  g.globalAlpha = since < pulseMs * 0.6 ? 1 : 0.5;
  g.fillStyle = COLORS.gold;
  g.fillRect(x - r, y - r, r * 2, 2);
  g.fillRect(x - r, y + r - 2, r * 2, 2);
  g.fillRect(x - r, y - r, 2, r * 2);
  g.fillRect(x + r - 2, y - r, 2, r * 2);
  g.globalAlpha = 1;
}

/** 靜止的地圖卡：圈住起點或終點的方框（不會動）。 @param {CanvasRenderingContext2D} g @param {[number, number]} point @param {number} r @param {string} color */
function drawRing(g, [x, y], r, color) {
  g.fillStyle = COLORS.ink;
  g.fillRect(x - r - 1, y - r - 1, r * 2 + 2, r * 2 + 2);
  g.fillStyle = color;
  g.fillRect(x - r, y - r, r * 2, r * 2);
  g.fillStyle = COLORS.ink;
  g.fillRect(x - r + 2, y - r + 2, r * 2 - 4, r * 2 - 4);
}

/**
 * 靜止的地圖卡：路線上的箭頭，指出往哪邊走（只有上下左右四個方向，像素才整齊）。
 * @param {CanvasRenderingContext2D} g @param {[number, number]} point @param {number} dx @param {number} dy 行進方向
 */
function drawChevron(g, [px, py], dx, dy) {
  const x = Math.round(px);
  const y = Math.round(py);
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const sign = (horizontal ? dx : dy) >= 0 ? 1 : -1;
  /** 三角形：底在後、尖在前，一排一排畫。 @param {number} grow 往外多畫幾個像素（描邊用） @param {string} color */
  const paint = (grow, color) => {
    g.fillStyle = color;
    for (let k = 0; k < 5; k++) {
      const half = 4 - k;
      const along = sign * (k - 2);
      if (horizontal) g.fillRect(x + along - grow, y - half - grow, 1 + grow * 2, half * 2 + 1 + grow * 2);
      else g.fillRect(x - half - grow, y + along - grow, half * 2 + 1 + grow * 2, 1 + grow * 2);
    }
  };
  paint(1, COLORS.ink);
  paint(0, COLORS.paper);
}

/** 還沒走到時，目的地頭上一個上下跳的箭頭。 @param {CanvasRenderingContext2D} g @param {[number, number]} point @param {number} now */
function drawArrow(g, [x, y], now) {
  const top = y - 22 + (Math.floor(now / 350) % 2 ? 2 : 0);
  g.fillStyle = COLORS.ink;
  g.fillRect(x - 5, top - 1, 11, 4);
  g.fillRect(x - 3, top + 3, 7, 2);
  g.fillRect(x - 1, top + 5, 3, 2);
  g.fillStyle = COLORS.gold;
  g.fillRect(x - 4, top, 9, 2);
  g.fillRect(x - 2, top + 2, 5, 2);
  g.fillRect(x, top + 4, 1, 2);
}

/**
 * @param {CanvasRenderingContext2D} g @param {Ctx} ctx @param {[number, number]} point 腳下的點
 * @param {{ moving: boolean, right: boolean, now: number, unit: number }} opts unit：一個地圖像素是幾個畫布像素
 */
function drawWalker(g, ctx, [x, y], { moving, right, now, unit }) {
  const motion = /** @type {Partial<NonNullable<Ctx['content']['motion']>>} */ (ctx.content.motion ?? {});
  const kind = playerKind(ctx.getSave());
  const frame = ctx.sprites?.charFrame?.(kind, ctx.content.player?.hue ?? 0, { moving, now }) ?? null;
  const lift = moving ? Math.round(Math.abs(Math.sin(now / 85)) * (motion.hopPx ?? 3)) : 0;
  // 對齊到畫布的像素，走起來不會糊
  const fx = Math.round(x * unit) / unit;
  const fy = Math.round((y - 5) * unit) / unit;
  g.fillStyle = 'rgba(0, 0, 0, 0.3)';
  g.fillRect(fx - 9, fy - 2, 18, 3);
  g.fillRect(fx - 6, fy - 3, 12, 5);
  if (!frame) {
    g.fillStyle = COLORS.gold;
    g.fillRect(fx - 5, fy - 16 - lift, 10, 16);
    return;
  }
  g.save();
  g.translate(fx, fy - lift);
  // 圖本來面向 motion.faces（左）；往另一邊走就左右翻
  if (right !== ((motion.faces ?? 'left') === 'right')) g.scale(-1, 1);
  g.drawImage(frame.img, frame.sx, frame.sy, frame.sw, frame.sh, -Math.round(frame.sw / 2), -frame.sh, frame.sw, frame.sh);
  g.restore();
}

/** 過場音樂（content/shared/data/audio.json 的 cues；自己合成的「偵探步伐」，見 scripts/chiptune.mjs）。 */
export const TRAVEL_CUES = /** @type {const} */ ({ loop: 'travelLoop', arrive: 'travelArrive' });
/** 走到了：循環段用這麼短的淡出收掉，接著放抵達的收尾。 */
export const LOOP_FADE_MS = 60;

/**
 * 過場的音樂。長度都照遊戲當下算出的時間表，不寫死：
 * 地圖出現就把場景的背景音樂淡掉（timeline.fadeMs）；walkFrom 起循環 travel-loop（AudioBufferSourceNode.loop，整段原樣、不剪靜音），
 * arriveAt 用 60ms 收掉循環、放一次 travel-arrive；跳過就兩個都在 fadeMs 內淡出；地圖收掉（end）才放開，新場景的曲子照 fadeMs 淡入。
 * 靜止的地圖卡（減少動態效果）沒有「走」：地圖卡淡入時只放一次 travel-arrive。
 * @param {{ still: boolean, fadeMs: number, walkFrom: number, arriveAt: number }} timeline
 * @param {number} started performance.now() @param {Pick<typeof musicCues, 'play' | 'hold' | 'release'>} [cues] 測試時換成假的
 */
export function createTravelMusic(timeline, started, cues = musicCues) {
  cues.hold('travelmap', timeline.fadeMs);
  /** @type {ReturnType<typeof musicCues.play> | null} */ let loop = null;
  /** @type {ReturnType<typeof musicCues.play> | null} */ let arrive = null;
  let skipped = false;
  let ended = false;
  if (timeline.still) arrive = cues.play(TRAVEL_CUES.arrive, { since: started });
  return {
    /** 每一幀呼叫。 @param {number} elapsed 從過場開始算的 ms */
    update(elapsed) {
      if (skipped || ended || timeline.still) return;
      if (!loop && !arrive && elapsed >= timeline.walkFrom && elapsed < timeline.arriveAt) {
        loop = cues.play(TRAVEL_CUES.loop, { since: started + timeline.walkFrom, loop: true });
      }
      if (!arrive && elapsed >= timeline.arriveAt) {
        loop?.stop(LOOP_FADE_MS);
        arrive = cues.play(TRAVEL_CUES.arrive, { since: started + timeline.arriveAt });
      }
    },
    /** 玩家跳過：循環段與收尾在地圖收掉的時間內淡出。 */
    skip() {
      if (skipped || ended) return;
      skipped = true;
      loop?.stop(timeline.fadeMs);
      arrive?.stop(timeline.fadeMs);
    },
    /** 地圖收掉了：還在響的短淡出收掉，放開背景音樂。 */
    end() {
      if (ended) return;
      ended = true;
      loop?.stop(LOOP_FADE_MS);
      arrive?.stop(LOOP_FADE_MS);
      cues.release('travelmap');
    },
  };
}

/**
 * 一場過場不會變的東西：畫在哪、這次的路線與時間表。
 * @typedef {{
 *   ctx: Ctx, view: ReturnType<typeof build>, g: CanvasRenderingContext2D, plan: ReturnType<typeof travelPlan>,
 *   states: ReturnType<typeof stationStates>, still: boolean, config: ReturnType<typeof travelConfig>, route: string[],
 *   timeline: ReturnType<typeof travelTimeline> | ReturnType<typeof stillTimeline>,
 * }} MapScene
 */
/**
 * 一場過場播的時候會變的東西。geo：跟視窗大小有關的東西，視窗變了就重算。
 * @typedef {{ geo: any, labelNodes: HTMLElement[], facingRight: boolean, arrivedShown: boolean }} MapStage
 */

/**
 * 名牌與標題的字。
 * @param {MapScene} scene @param {{ from: string, to: string }} info
 */
function fillView({ ctx, view, plan, states, still, config }, info) {
  const { content, t } = ctx;
  const target = content.scenes[info.to];
  const chapterKey = `ui.chapter.${states[plan.toIndex].chapter}`;
  view.chapter.textContent = ctx.i18n.has(chapterKey) ? t(chapterKey) : '';
  view.chapter.hidden = !view.chapter.textContent;
  const skipHint = still ? t(coarse() ? 'travelmap.continueHintTouch' : 'travelmap.continueHint') : t('travelmap.skipHint');
  view.skip.textContent = `${t(still ? 'travelmap.continue' : 'travelmap.skip')} ▸`;
  view.skip.title = skipHint;
  view.skip.setAttribute('aria-label', skipHint);
  view.station.textContent = plan.toIndex === 0 ? t('travelmap.start') : t('travelmap.station', { n: plan.toIndex });
  view.go.textContent = t('travelmap.go');
  view.title.textContent = t(target.name);
  const lineKey = config.lines?.[info.to];
  view.line.textContent = lineKey ? t(lineKey) : '';
  view.line.hidden = !lineKey;
  view.plate.classList.remove('is-found', 'is-arrived');
  view.root.classList.toggle('is-still', still);
  // 靜止的地圖卡：名牌多寫「從哪裡出發」與「怎麼繼續」，進度條（會動）收起來
  view.from.textContent = still ? t('travelmap.from', { room: t(content.scenes[info.from].name) }) : '';
  view.from.hidden = !still;
  view.hint.textContent = still ? skipHint : '';
  view.hint.hidden = !still;
  view.bar.hidden = still;
  paintThumb(view.thumb, ctx.sprites, target.bg, info.to === PLAZA && !festivalLit(ctx.game.inspected));
}

/**
 * 照視窗大小排版：畫布大小、每一站的站名，以及鏡頭要用的東西（寫進 stage.geo）。
 * @param {MapScene} scene @param {MapStage} stage
 */
function mountMap({ ctx, view, plan, states, still, config, route }, stage) {
  const t = ctx.t;
  const cssW = innerWidth;
  const cssH = innerHeight;
  const scale = mapScale(cssW, cssH, ctx.world);
  const dpr = globalThis.devicePixelRatio || 1;
  const layout = routeLayout(route.length, cssW / scale);
  view.root.style.setProperty('--u', `${scale}px`);
  view.root.style.setProperty('--n', String(scale));
  view.root.classList.toggle('is-column', layout.mode === 'column');
  view.root.classList.toggle('is-rows', layout.mode === 'rows');
  view.canvas.style.width = `${cssW}px`;
  view.canvas.style.height = `${cssH}px`;
  view.canvas.width = Math.round(cssW * dpr);
  view.canvas.height = Math.round(cssH * dpr);

  view.labels.replaceChildren();
  stage.labelNodes = states.map((state, i) => {
    const [x, y] = layout.points[i];
    const label = el('div', `tm-label${state.open ? ' is-open' : ''}${state.visited ? ' is-lit' : ''}${state.target ? ' is-target' : ''}`);
    label.style.left = `${(x + layout.label.dx + layout.shifts[i]) * scale}px`;
    label.style.top = `${(y + layout.label.dy) * scale}px`;
    label.style.width = `${layout.label.w * scale}px`;
    const tags = el('span', 'tm-tags');
    const chapKey = `ui.chapter.${state.chapter}`;
    if (state.chapterStart && ctx.i18n.has(chapKey)) tags.append(el('span', 'tm-chap', t(chapKey)));
    // 靜止的地圖卡：起點與終點各掛一個小牌子
    if (still && i === plan.fromIndex) tags.append(el('span', 'tm-mark is-from', t('travelmap.markFrom')));
    if (still && i === plan.toIndex) tags.append(el('span', 'tm-mark is-to', t('travelmap.markTo')));
    if (tags.childElementCount) label.append(tags);
    label.append(el('span', 'tm-name', t(ctx.content.scenes[state.room].name)));
    const noteKey = stationNote(config, state.room, ctx.game.cards);
    if (noteKey && state.open) label.append(el('small', 'tm-note', t(noteKey)));
    view.labels.append(label);
    return label;
  });
  if (stage.arrivedShown) stage.labelNodes[plan.toIndex]?.classList.add('is-arrived');

  // 上面的標題列與下面的名牌蓋住多少，鏡頭要避開
  const top = view.head.getBoundingClientRect().bottom / scale;
  const bottom = (cssH - view.plate.getBoundingClientRect().top) / scale;
  const mapView = { w: cssW / scale, h: cssH / scale, top, bottom };
  stage.geo = {
    scale, dpr, cssW, cssH, layout, track: routeTrack(layout), view: mapView,
    // 靜止的地圖卡：鏡頭看的點只在這裡算一次，之後不動
    stillFocus: still ? stillFocus(layout.points[plan.fromIndex], layout.points[plan.toIndex], mapView) : null,
  };
}

/**
 * 路線：去過的兩站之間與這次走過的那一段是金色。
 * @param {MapScene} scene @param {any} geo @param {(i: number) => boolean} lit @param {ReturnType<typeof walkerAt>} walker @param {number} dir
 */
function drawRoute({ g, states, still }, geo, lit, walker, dir) {
  const { track } = geo;
  const walkedLo = Math.min(walker.from, walker.s);
  const walkedHi = Math.max(walker.from, walker.s);
  for (let i = 0; i + 1 < states.length; i++) {
    const base = lit(i) && lit(i + 1) ? COLORS.gold : states[i + 1].open ? COLORS.steel : COLORS.slate;
    // 靜止的地圖卡：這次走的那一段點得比較密（實線），跟以前走過的金色虛線分得出來
    const trip = still && track.nodeAt[i] >= walkedLo && track.nodeAt[i + 1] <= walkedHi;
    const gap = trip ? STILL_DOT_GAP : DOT_GAP;
    for (let s = Math.ceil(track.nodeAt[i] / gap) * gap; s <= track.nodeAt[i + 1]; s += gap) {
      const [x, y] = track.at(s);
      g.fillStyle = s >= walkedLo && s <= walkedHi ? COLORS.gold : base;
      g.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 3);
    }
    if (trip) {
      // 每一段一個箭頭，指出往哪邊走；放在靠出發那一側，才不會被站在終點的角色擋到
      const [near, far] = dir > 0 ? [track.nodeAt[i], track.nodeAt[i + 1]] : [track.nodeAt[i + 1], track.nodeAt[i]];
      const mid = near + (far - near) * CHEVRON_AT;
      const [ax, ay] = track.at(mid - dir * 2);
      const [bx, by] = track.at(mid + dir * 2);
      drawChevron(g, track.at(mid), bx - ax, by - ay);
    }
  }
}

/**
 * 畫一幀：底、路線、各站、角色，並把站名、透明度、進度條跟著這一幀更新。
 * @param {MapScene} scene @param {MapStage} stage
 * @param {ReturnType<ReturnType<typeof createRun>['frame']>} frame @param {number} now
 */
function drawMap(scene, stage, frame, now) {
  const { ctx, view, g, plan, states, still, timeline } = scene;
  const { geo } = stage;
  const { scale, dpr, layout, track } = geo;
  const unit = scale * dpr;
  const walker = walkerAt(track, plan.fromIndex, plan.toIndex, frame.p);
  const goal = layout.points[plan.toIndex];
  /** @type {[number, number]} */
  const focus = geo.stillFocus ?? [
    walker.point[0] + (goal[0] - walker.point[0]) * LOOK_AHEAD,
    walker.point[1] + (goal[1] - walker.point[1]) * LOOK_AHEAD,
  ];
  const cam = mapCamera(focus, layout, geo.view);
  const offX = -Math.round(cam.camX * unit);
  const offY = -Math.round(cam.camY * unit);

  g.setTransform(1, 0, 0, 1, 0, 0);
  g.imageSmoothingEnabled = false;
  g.globalAlpha = 1;
  g.fillStyle = COLORS.ink;
  g.fillRect(0, 0, view.canvas.width, view.canvas.height);
  g.setTransform(unit, 0, 0, unit, offX, offY);

  // 底：一格一格的小點，鏡頭移動時看得出在動
  g.fillStyle = COLORS.slate;
  g.globalAlpha = 0.55;
  const x0 = Math.floor(cam.camX / GRID) * GRID;
  const y0 = Math.floor(cam.camY / GRID) * GRID;
  for (let gy = y0; gy < cam.camY + geo.view.h + GRID; gy += GRID) {
    for (let gx = x0 + (Math.round(gy / GRID) % 2 ? GRID / 2 : 0); gx < cam.camX + geo.view.w + GRID; gx += GRID) g.fillRect(gx, gy, 1, 1);
  }
  g.globalAlpha = 1;

  const lit = (/** @type {number} */ i) => states[i].visited || (i === plan.toIndex && frame.arrived);
  const dir = Math.sign(walker.to - walker.from);
  drawRoute(scene, geo, lit, walker, dir);
  if (still) {
    drawRing(g, layout.points[plan.fromIndex], 10, COLORS.paper);
    drawRing(g, goal, 11, COLORS.gold);
  }
  states.forEach((state, i) => drawNode(g, layout.points[i], lit(i), state.open));
  if (still) {
    // 角色站在目的地，不跳、不換格；面向走過來的方向
    const before = track.at(walker.to - dir * 6);
    if (Math.abs(goal[0] - before[0]) > 0.3) stage.facingRight = goal[0] > before[0];
    drawWalker(g, ctx, goal, { moving: false, right: stage.facingRight, now: 0, unit });
  } else {
    drawPulse(g, goal, frame.since, timeline.pulseMs);
    if (!frame.arrived && Math.hypot(goal[0] - walker.point[0], goal[1] - walker.point[1]) > ARROW_HIDE) drawArrow(g, goal, now);

    const ahead = track.at(walker.s + dir * 3);
    if (Math.abs(ahead[0] - walker.point[0]) > 0.3) stage.facingRight = ahead[0] > walker.point[0];
    drawWalker(g, ctx, walker.point, { moving: frame.p > 0 && frame.p < 1, right: stage.facingRight, now, unit });
  }

  view.labels.style.transform = `translate(${offX / dpr}px, ${offY / dpr}px)`;
  view.root.style.opacity = String(frame.alpha);
  if (!still) view.fill.style.transform = `scaleX(${frame.progress})`;
  // 靜止的地圖卡一出現就是「抵達」的樣子（小圖彩色、站名金色），中途不換樣子
  if ((frame.arrived || still) && !stage.arrivedShown) {
    stage.arrivedShown = true;
    stage.labelNodes[plan.toIndex]?.classList.add('is-arrived');
    view.plate.classList.add('is-found', 'is-arrived');
    view.go.textContent = ctx.t('travelmap.arrived');
  }
}

/**
 * 播一次走地圖過場；播完（或被跳過）才 resolve。出錯時馬上結束，核心會補做換場景。
 * @param {Ctx} ctx @param {{ from: string, to: string }} info @param {ReturnType<typeof travelPlan>} plan
 * @param {Set<string>} visited @param {() => void} swap
 * @returns {Promise<void>}
 */
function play(ctx, info, plan, visited, swap) {
  return new Promise((resolve) => {
    const { content } = ctx;
    const config = travelConfig(content);
    const still = plan.still;
    const playMode = /** @type {'quick' | 'full'} */ (plan.mode);
    const timeline = still ? stillTimeline(playMode, config) : travelTimeline(playMode, plan.hops, config);
    const run = createRun(timeline, swap);
    const route = routeOf(content);
    const states = stationStates(content, { visited, cards: ctx.game.cards, to: info.to });
    const view = (ui ??= build());
    const g = view.canvas.getContext('2d');
    // 拿不到畫布：不播地圖，馬上結束（核心會補做換場景）
    if (!g) {
      resolve();
      return;
    }
    /** @type {MapScene} */
    const scene = { ctx, view, g, plan, states, still, config, route, timeline };
    /** @type {MapStage} */
    const stage = { geo: null, labelNodes: [], facingRight: plan.toIndex > plan.fromIndex, arrivedShown: false };
    let raf = 0;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let watchdog;
    let finished = false;
    fillView(scene, info);

    function finish() {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(raf);
      clearTimeout(watchdog);
      removeEventListener('keydown', onKey, true);
      removeEventListener('resize', onResize);
      view.root.removeEventListener('pointerdown', onPointer);
      view.skip.removeEventListener('click', onSkipClick);
      view.root.hidden = true;
      // 全螢幕的地圖畫布（Retina 上約 2880×1800，約 20 MB）藏起來就釋放；下次播時 mountMap 重新設大小
      view.canvas.width = 0;
      view.canvas.height = 0;
      active = null;
      music?.end();
      resolve();
    }

    const started = performance.now();
    /** @type {ReturnType<typeof createTravelMusic> | null} */
    let music = null;
    const skip = () => {
      const done = run.skip(performance.now() - started);
      if (done) {
        music?.skip();
        ctx.track?.('travel_skipped');
      }
      return done;
    };
    /** @param {KeyboardEvent} event */
    function onKey(event) {
      // 靜止的地圖卡：按任意鍵繼續（修飾鍵、Tab、瀏覽器快速鍵不算，也不攔）
      const ours = still ? continueKey({ ...pickKey(event), repeat: false }) : SKIP_KEYS.has(event.code);
      if (!ours) return;
      // 過場中這幾個鍵只用來跳過，不交給遊戲（免得同一下又去調查東西）
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) skip();
    }
    /** @param {Event} event */
    function onPointer(event) {
      event.preventDefault();
      skip();
    }
    function onSkipClick() { skip(); }
    function onResize() {
      try { mountMap(scene, stage); } catch (error) { console.error('travelmap', error); finish(); }
    }

    /** @param {number} now */
    function tick(now) {
      if (finished) return;
      try {
        const frame = run.frame(now - started);
        music?.update(now - started);
        drawMap(scene, stage, frame, now);
        if (frame.done) {
          finish();
          return;
        }
      } catch (error) {
        console.error('travelmap', error);
        finish();
        return;
      }
      raf = requestAnimationFrame(tick);
    }

    try {
      view.root.style.opacity = '0';
      view.root.hidden = false;
      mountMap(scene, stage);
      music = createTravelMusic(timeline, started);
      active = { mode: plan.mode, still, from: info.from, to: info.to, skip, skipped: () => run.skipped };
      addEventListener('keydown', onKey, true);
      addEventListener('resize', onResize);
      view.root.addEventListener('pointerdown', onPointer);
      view.skip.addEventListener('click', onSkipClick);
      // 分頁被藏起來時 requestAnimationFrame 會停；時間到了照樣收掉，不讓遊戲卡在過場
      watchdog = setTimeout(finish, timeline.total + 1500);
      raf = requestAnimationFrame(tick);
    } catch (error) {
      console.error('travelmap', error);
      finish();
    }
  });
}

export default defineFeature({
  id: 'travelmap',

  /**
   * 換場景的過場：照 travelPlan 的規則播完整的、很短的，或交回核心的淡出淡入。
   * 使用者要減少動態效果時，完整的與很短的都改成靜止的地圖卡（plan.still）。
   * @param {Ctx} ctx @param {{ from: string, to: string, pos: [number, number], swap: () => void }} info
   */
  async transition(ctx, info) {
    const { content, game } = ctx;
    const visited = visitedStations(content, { inspected: game.inspected, cards: game.cards, here: info.from });
    const plan = travelPlan(content, info.from, info.to, { reduced: ctx.reduced(), visited });
    const swap = () => {
      // 記下「去過這一站」（跟著 swap 裡的存檔一起寫進去），下次同一段路就播短的
      if (plan.toIndex >= 0) game.inspected.add(seenKey(info.to));
      info.swap();
    };
    if (plan.mode === 'fade') {
      await fadeTransition(ctx, { ...info, swap });
      return;
    }
    try {
      await play(ctx, info, plan, visited, swap);
    } catch (error) {
      // 畫面建不起來也不能卡住遊戲：核心會在這之後補做換場景
      console.error('travelmap', error);
    }
  },

  /** 自動化測試看得到過場是不是在播。 @param {Ctx} ctx @param {Snapshot} snap */
  snapshot(ctx, snap) {
    return {
      ...snap,
      travelmap: active ? { mode: active.mode, still: active.still, from: active.from, to: active.to, skipped: active.skipped() } : null,
    };
  },
});
