// @ts-check
// 功能模組：重播。調查紀錄碎片 → 操作半透明的影子玩一段小遊戲 → 過關拿證據卡。
// 規則（純函式）在 ../replay.js；這裡只負責接上遊戲：換物件、凍結、HUD、勝負之後的對話與卡。
/** @import { Ctx, DrawView, ReplayState, SaveData, SceneObject, Snapshot } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { createReplay, replayAct, replayGoal, replayTick, timeLeft, zoneAt } from './replay/rules.js';
import { replayLayers } from './replay/draw.js';
import { burst } from '../../engine/motion.js';
import { flowEntry } from '../progress.js';
import { $, coarse, el } from '../../engine/dom.js';
import { textRevision } from '../../engine/i18n.js';
import { COLORS } from '../../engine/palette.js';

const WIN_PAUSE_MS = 900;
/** 重播裡兩則 toast 至少隔多久：畫面一次只顯示一則，同時來的兩則（例如共享叢集第 4 則教學和「查得夠多了」）排隊輪流出現。 */
export const TOAST_GAP_MS = 2600;

/** 重播 toast 的排隊狀態：下一則最早什麼時候能出現、還沒出現的計時器。 */
/** @type {{ freeAt: number, timers: ReturnType<typeof setTimeout>[] }} */
const toastQueue = { freeAt: 0, timers: [] };

function hudElements() {
  return {
    root: $('replay-hud'), title: $('hud-title'), goal: $('hud-goal'), time: $('hud-time'), map: $('hud-scan'),
    quit: /** @type {HTMLButtonElement} */ ($('hud-quit')),
  };
}

/** @type {ReturnType<typeof hudElements> | undefined} */
let hud;
/** @type {ReturnType<typeof replayGoal> | undefined} */
let lastGoal;
/** @type {number | null | undefined} */
let lastSeconds;
/** @type {Ctx['t'] | undefined} */
let lastTranslator;
let lastTextRevision = -1;

/** @param {HTMLElement} node @param {string} value */
function setText(node, value) {
  if (node.textContent !== value) node.textContent = value;
}

/**
 * 這一則 toast 要等多久才出現（純函式，測試用）：上一則出現後不到 gap 就排在它後面。
 * @param {number} now @param {number} freeAt @param {number} gap
 * @returns {{ wait: number, freeAt: number }}
 */
export function toastSlot(now, freeAt, gap = TOAST_GAP_MS) {
  const at = Math.max(now, freeAt);
  return { wait: at - now, freeAt: at + gap };
}

/** @param {Ctx} ctx @param {string} text */
function queueToast(ctx, text) {
  const rp = ctx.game.replay;
  const now = performance.now();
  const slot = toastSlot(now, toastQueue.freeAt, rp?.state.def.toastGapMs ?? TOAST_GAP_MS);
  toastQueue.freeAt = slot.freeAt;
  if (slot.wait <= 0) {
    ctx.showToast(text);
    return;
  }
  toastQueue.timers.push(setTimeout(() => {
    if (ctx.game.replay === rp) ctx.showToast(text); // 重播已經結束（或換了一場）就不出現
  }, slot.wait));
}

function clearToastQueue() {
  for (const timer of toastQueue.timers) clearTimeout(timer);
  toastQueue.timers = [];
  toastQueue.freeAt = 0;
}

/** 鏡頭與場地都用世界座標，縮放或轉向時跟著實際可見範圍判斷。
 * @param {ReplayState} state @param {Pick<DrawView, 'camX' | 'camY' | 'viewW' | 'viewH'>} view */
function needsScanMap(state, { camX, camY, viewW, viewH }) {
  return state.kind === 'scan' && state.status === 'playing' && state.def.zones?.some(({ rect: [x, y, w, h] }) =>
    x < camX || x + w > camX + viewW || y < camY || y + h > camY + viewH);
}

/** @param {ReplayState} state @param {[number, number]} pos @param {DrawView} view */
function updateScanMap(state, pos, view) {
  const { map, root } = hud ??= hudElements();
  const hidden = !needsScanMap(state, view);
  if (map.hidden !== hidden) {
    map.hidden = hidden;
    root.classList.toggle('has-scan', !hidden); // 樣式表用它讓提示條讓出縮圖的位置
  }
  const zones = state.def.zones;
  if (hidden || !zones) return;
  if (map.children.length !== zones.length) map.replaceChildren(...zones.map(() => el('span')));
  const here = zoneAt(state.def, pos);
  zones.forEach(({ id }, index) => {
    const red = state.scans.some((scan) => scan.zone === id && scan.fireAt > view.now);
    const cell = map.children[index];
    const classes = `${red ? 'is-red' : ''} ${here === id ? 'is-here' : ''}`.trim();
    if (cell.className !== classes) cell.className = classes;
  });
}

/** @param {Ctx} ctx @param {string} room @param {boolean} [retry] */
function startReplay(ctx, room, retry = false) {
  const { content, game } = ctx;
  const def = content.scenes[room]?.replay;
  if (!def || game.sceneId !== room) return;
  const now = performance.now();
  const returnPos = game.replay?.returnPos ?? [...game.player.pos];
  const props = game.scene.objects
    .filter((/** @type {SceneObject} */ obj) => !obj.door && !obj.fragment && !obj.dragon)
    .map((/** @type {SceneObject} */ obj) => ({ ...obj, lines: undefined, label: undefined, card: undefined }));
  game.replay = { room, state: createReplay(def, { now }), returnPos, props };
  clearToastQueue();
  ctx.clearFloats();
  ctx.placePlayer(def.spawn);
  ctx.refreshObjects();
  const ui = hud ??= hudElements();
  ui.root.hidden = false;
  setText(ui.title, ctx.t(def.title));
  if (!retry) ctx.showBanner(ctx.t('ui.replayStart'), true, 1800);
  if (def.kind === 'scan' && coarse() && needsScanMap(game.replay.state, ctx.view())) {
    ctx.showToast(ctx.t('replay.proddb.mapHint'));
  }
  ctx.notifyScene('replay-start');
}

function hideHud() {
  const ui = hud ??= hudElements();
  ui.root.hidden = true;
  ui.map.hidden = true;
  ui.root.classList.remove('has-scan');
  setText(ui.time, '');
  ui.quit.disabled = false;
  lastSeconds = undefined;
}

/** 結束重播：影子消失，調查員回到紀錄碎片旁邊（換場景時不用放回去）。 @param {Ctx} ctx @param {boolean} [placeBack] */
function endReplay(ctx, placeBack = true) {
  const rp = ctx.game.replay;
  if (!rp) return;
  if (rp.winTimer !== undefined) clearTimeout(rp.winTimer);
  rp.releaseBusy?.();
  ctx.game.replay = null;
  clearToastQueue();
  ctx.clearFloats();
  hideHud();
  if (placeBack) ctx.placePlayer(rp.returnPos);
  ctx.refreshObjects();
  if (placeBack) ctx.notifyScene('replay-end');
}

/** @param {Ctx} ctx @param {any[]} events replay.js 回傳的事件 */
function handleEvents(ctx, events) {
  const { content, game } = ctx;
  const rp = game.replay;
  if (!rp) return;
  const t = ctx.t;
  const now = performance.now();
  for (const ev of events) {
    switch (ev.type) {
      case 'float':
        ctx.addFloat(ev.at[0], ev.at[1], t(ev.key, ev.vars));
        break;
      case 'toast':
        queueToast(ctx, t(ev.key, ev.vars));
        break;
      case 'hit': {
        const obj = rp.state.objects.find((/** @type {SceneObject} */ o) => o.id === ev.id);
        if (obj && !Number.isFinite(obj.hitAt)) obj.hitAt = now; // 寶箱從這一刻開始播打開的動畫（replay/draw.js 的 chestLook）
        if (obj && content.motion) burst(game.visual, content.motion, ctx.reduced(), 'dust', obj.x, obj.y - 10, now);
        break;
      }
      case 'scanWarn':
        if (ev.banner) ctx.showBanner(t(ev.banner), true, 1800);
        break;
      case 'scanFire':
        if (ev.caught) ctx.addFloat(game.player.pos[0], game.player.pos[1], '!', COLORS.red);
        break;
      case 'respawn':
        ctx.placePlayer(ev.pos);
        break;
      case 'won':
        onWon(ctx);
        break;
      case 'lost':
        onLost(ctx, ev.reason);
        break;
      default:
        break;
    }
  }
}

/** @param {Ctx} ctx */
function onWon(ctx) {
  const { content, game } = ctx;
  const t = ctx.t;
  const replay = /** @type {NonNullable<typeof game.replay>} */ (game.replay); // 重播中才會過關
  const room = replay.room;
  const def = replay.state.def;
  replay.wonAt = performance.now();
  // 等結尾對話接手前，暫停離開按鈕和上方的選單、地圖等操作。
  replay.releaseBusy ??= ctx.acquireBusy('replay-won');
  (hud ??= hudElements()).quit.disabled = true;
  ctx.track?.('replay_won', { room });
  replay.winTimer = setTimeout(() => {
    if (game.replay !== replay) return;
    endReplay(ctx);
    const ids = flowEntry(content, room)?.cards ?? [];
    ctx.say(def.outro.map((/** @type {string} */ k) => t(k)), t(game.scene.name), () => {
      ctx.grantCards(ids, (/** @type {string[]} */ fresh) => {
        if (!fresh.length) ctx.showToast(t('ui.cardAgain'));
        ctx.afterRoomCards(fresh);
        if (fresh.length && room === 'platformdb') ctx.showBanner(t('ui.chapterEnd'), false, 2600);
      });
    });
  }, ctx.reduced() ? 0 : WIN_PAUSE_MS);
}

/** @param {Ctx} ctx @param {string} reason */
function onLost(ctx, reason) {
  const room = /** @type {NonNullable<Ctx['game']['replay']>} */ (ctx.game.replay).room; // 重播中才會輸
  ctx.track?.('replay_failed', { room, reason: reason === 'time' ? 'timeout' : reason });
  ctx.sheet.showLost(ctx.t(reason === 'caught' ? 'ui.lostCaught' : 'ui.lostTime'), {
    retry: () => startReplay(ctx, room, true),
    leave: () => endReplay(ctx),
  });
}

/**
 * 重播的時鐘整個往後推 ms 毫秒（暫停、分頁在背景的時間不算進重播）。
 * @param {ReplayState} state @param {number} ms
 */
function shiftClocks(state, ms) {
  state.lastTick += ms;
  if (state.deadline !== null) state.deadline += ms;
  state.startedAt += ms;
  state.phaseAt += ms;
  for (const scan of state.scans) scan.fireAt += ms;
}

export default defineFeature({
  id: 'replay',

  /** @param {Ctx} ctx */
  init(ctx) {
    hud = hudElements();
    lastGoal = lastSeconds = undefined;
    hud.quit.addEventListener('click', (event) => {
      endReplay(ctx);
      /** @type {HTMLElement} */ (event.currentTarget).blur();
    });
  },

  /** @param {Ctx} ctx */
  onStart(ctx) {
    if (ctx.game.replay) endReplay(ctx, false);
    else hideHud();
  },

  /** @param {Ctx} ctx */
  onStop(ctx) {
    endReplay(ctx);
  },

  /** @param {Ctx} ctx */
  onLeaveScene(ctx) {
    if (ctx.game.replay) endReplay(ctx, false);
  },

  /** @param {Ctx} ctx */
  onRenderText(ctx) {
    if (ctx.game.replay) setText((hud ??= hudElements()).title, ctx.t(ctx.game.replay.state.def.title));
  },

  /** 重播中：只有小遊戲的物件能動；不在重播：紀錄碎片開始重播。 @param {Ctx} ctx @param {SceneObject} obj @param {{ now: number }} info */
  onInteract(ctx, obj, { now }) {
    const rp = ctx.game.replay;
    if (rp) {
      if (obj.act) handleEvents(ctx, replayAct(rp.state, obj.id, now));
      return true;
    }
    if (!obj.fragment || obj.door) return false;
    ctx.markInspected(obj.id);
    const room = ctx.game.sceneId;
    ctx.say(/** @type {string[]} */ (obj.lines).map((k) => ctx.t(k)), ctx.t(/** @type {string} */ (obj.label)), () => startReplay(ctx, room));
    return true;
  },

  /** 過關或失敗之後、還沒收尾前，玩家停住。 @param {Ctx} ctx */
  freezes(ctx) {
    const rp = ctx.game.replay;
    return Boolean(rp && rp.state.status !== 'playing');
  },

  /**
   * 掃描、下載、時間限制。對話、面板開著的時候暫停，分頁在背景的時間（paused）也不算：都是把時間往後推，不讓倒數偷跑。
   * @param {Ctx} ctx @param {{ now: number, frozen: boolean, paused?: number }} info
   */
  tick(ctx, { now, frozen, paused = 0 }) {
    const rp = ctx.game.replay;
    if (!rp || rp.state.status !== 'playing') return;
    if (paused > 0) shiftClocks(rp.state, paused);
    if (!frozen) {
      handleEvents(ctx, replayTick(rp.state, now, ctx.game.player.pos, { speed: ctx.world.speed }));
      return;
    }
    shiftClocks(rp.state, now - rp.state.lastTick);
  },

  /** @param {Ctx} ctx @param {SceneObject[]} list */
  objects(ctx, list) {
    const rp = ctx.game.replay;
    return rp ? [...rp.props, ...rp.state.objects] : list;
  },

  /** 重播中存檔記的是調查員的位置（紀錄碎片旁），不是影子的。 @param {Ctx} ctx @param {SaveData} data */
  onSave(ctx, data) {
    const rp = ctx.game.replay;
    return rp ? { ...data, pos: [...rp.returnPos] } : data;
  },

  /** 重播中畫影子：換成影子的外觀、半透明、不顯示暱稱；掃描區、偵測器、寶箱這些重播專屬的畫法也在這裡交給 drawScene。 @param {Ctx} ctx @param {DrawView} opts */
  drawOptions(ctx, opts) {
    const rp = ctx.game.replay;
    if (!rp) return opts;
    const ghost = ctx.content.ghost;
    const { state } = rp;
    return {
      ...opts, replay: state, layers: replayLayers, pinTop: state.hint, searchClicks: state.def?.clicks,
      kind: ghost.kind, playerAlpha: ghost.alpha, name: '',
    };
  },

  /** 上方的重播 HUD：目標、倒數與掃描縮圖。 @param {Ctx} ctx @param {CanvasRenderingContext2D} _g @param {DrawView} view */
  drawOverlay(ctx, _g, view) {
    const rp = ctx.game.replay;
    if (!rp) return;
    const { now } = view;
    if (rp.state.kind === 'scan') updateScanMap(rp.state, ctx.game.player.pos, view);
    const ui = hud ??= hudElements();
    const changedLanguage = lastTranslator !== ctx.t || lastTextRevision !== textRevision;
    lastTranslator = ctx.t;
    lastTextRevision = textRevision;
    const goal = replayGoal(rp.state, now);
    if (changedLanguage || goal !== lastGoal) {
      setText(ui.goal, ctx.t(goal.key, goal.vars));
      lastGoal = goal;
    }
    const left = timeLeft(rp.state, now);
    if (changedLanguage || left !== lastSeconds) {
      setText(ui.time, left === null ? '' : ctx.t('ui.timeLeft', { s: left }));
      const low = left !== null && left <= 10;
      if (ui.time.classList.contains('is-low') !== low) ui.time.classList.toggle('is-low', low);
      lastSeconds = left;
    }
  },

  /** @param {Ctx} ctx @param {Snapshot} snap @param {number} now */
  snapshot(ctx, snap, now) {
    const rp = ctx.game.replay;
    if (!rp) return snap;
    return {
      ...snap,
      kind: ctx.content.ghost.kind,
      replay: {
        room: rp.room, kind: rp.state.kind, status: rp.state.status, phase: rp.state.phase, hint: rp.state.hint,
        progress: rp.state.progress, counter: rp.state.counter ?? null, timeLeft: timeLeft(rp.state, now),
        zones: rp.state.def.zones ?? null,
        scans: rp.state.scans.map((/** @type {any} */ scan) => ({ zone: scan.zone, in: scan.fireAt - now, final: scan.final })),
        zone: rp.state.def.zone ?? null,
      },
    };
  },
});
