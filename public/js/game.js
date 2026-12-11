// @ts-check
// 遊戲本體：建立共用的 ctx（狀態＋服務），把 HUD、動作、面板、換場景、輸入與功能模組接起來，跑遊戲迴圈。
// 每個掛鉤的呼叫方式在 `game/registry.js` 的 HOOKS，參數與呼叫時機在 `types/feature.d.ts` 的 Hooks。
/** @import { Content, Ctx, Feature, Game, ReplayRun, SceneObject, Sprites } from '../../types/ctx' */
import { createMotionState } from './engine/motion.js';
import { createDialogBox } from './ui/dialog.js';
import { blockers, moveToward, nearestInteractable, stepWithCollision, withinReach } from './engine/world.js';
import { cameraFor, drawScene, layoutFor } from './engine/render.js';
import { doorOpen, playerKind, roomUnlocked } from './game/progress.js';
import { $, reduced } from './engine/dom.js';
import { createHud } from './ui/hud.js';
import { createActions } from './game/actions.js';
import { createPanels } from './ui/panels.js';
import { createTravel } from './game/travel.js';
import { bindInput, keyDirection } from './engine/input.js';
import { createRegistry } from './game/registry.js';
import { playerName } from './ui/title.js';

const POSITION_SAVE_MS = 1500;

/**
 * @param {{ content: Content, i18n: ReturnType<typeof import('./engine/i18n.js').createI18n>,
 *   sheet: ReturnType<typeof import('./ui/sheet.js').createSheet>,
 *   store: { get: () => import('./game/save.js').SaveData, set: (save: import('./game/save.js').SaveData) => boolean, writable?: () => boolean },
 *   features: Feature[] }} opts
 */
export function createGame({ content, i18n, sheet, store, features: featureList }) {
  const canvas = /** @type {HTMLCanvasElement} */ ($('game'));
  const g2d = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  const world = content.world;
  const t = i18n.t;
  const features = createRegistry(featureList);
  let lastFrame = 0;
  let lastSavedAt = 0;
  let positionDirty = false;

  /** @type {Game} 執行中的遊戲狀態（render.js 的 drawScene 也讀它）。 */
  const game = {
    content,
    sceneId: content.start.scene,
    scene: content.scenes[content.start.scene],
    visual: createMotionState(),
    blocks: /** @type {import('./engine/geom.js').Rect[]} */ ([]),
    inspected: /** @type {Set<string>} */ (new Set()),
    cards: /** @type {string[]} */ ([]),
    /** 重播中的狀態，由 features/replay.js 放；不在重播就是 null */
    replay: /** @type {ReplayRun | null} */ (null),
    player: {
      pos: /** @type {[number, number]} */ ([...content.start.at]),
      heading: /** @type {[number, number]} */ ([...content.start.at]),
      moving: false,
      target: /** @type {[number, number] | null} */ (null),
      targetObj: /** @type {SceneObject | null} */ (null),
      marker: /** @type {[number, number] | null} */ (null),
      actObj: /** @type {SceneObject | null} */ (null),
    },
    doorOpen: (/** @type {SceneObject} */ obj) => doorOpen(content, game.cards, obj.door),
  };

  /**
   * 功能模組與各個檔案共用的 ctx：狀態放在屬性上，服務是函式。完整清單見 types/ctx.d.ts。
   * 先放 createGame 自己的部分，對話框、hud、actions、panels、travel 下面再併進來，所以這裡用型別轉換。
   */
  const ctx = /** @type {Ctx} */ ({
    content, i18n, t, sheet, canvas, world, game, features, reduced,
    sprites: /** @type {Sprites | null} */ (null),
    running: false,
    busy: false, // 換場景的過場中
    held: /** @type {Set<string>} */ (new Set()),
    focus: /** @type {SceneObject | null} */ (null),
    visible: /** @type {SceneObject[]} */ ([]), // 這個場景（與重播）看得到的物件
    layout: layoutFor(innerWidth, innerHeight, world),
    afterDialog: /** @type {(() => void) | null} */ (null),
    getSave: store.get,
    setSave: store.set,
    saveWritable: () => store.writable?.() ?? true,
    replaying: () => Boolean(game.replay),
    setScene,
    placePlayer,
    refreshObjects,
    persist,
    notifyScene,
    quitToMenu,
    featureData,
    setFeatureData,
  });

  ctx.dialog = createDialogBox({
    root: $('dialogue'),
    speaker: $('speaker'),
    portrait: /** @type {HTMLImageElement} */ ($('portrait')),
    text: $('dialogue-text'),
    next: $('dialogue-next'),
  }, {
    reduced,
    onClose: () => {
      const next = ctx.afterDialog;
      ctx.afterDialog = null;
      next?.();
    },
  });
  Object.assign(ctx, createHud(ctx), createActions(ctx), createPanels(ctx), createTravel(ctx));
  features.setContext(ctx);

  /** 把玩家放到某一點，停下走路。 @param {[number, number]} pos */
  function placePlayer(pos) {
    Object.assign(game.player, { pos: [...pos], heading: [...pos], target: null, targetObj: null, marker: null });
  }

  /** 重算看得到的物件與擋路的範圍（換場景、開始或結束重播時）。 */
  function refreshObjects() {
    ctx.visible = features.pipe('objects', [...game.scene.objects]);
    game.blocks = blockers({ objects: ctx.visible });
  }

  /**
   * 通知功能模組「現在在哪個場景、是不是重播中」（音樂模組靠這個換曲）。
   * @param {'start' | 'travel' | 'replay-start' | 'replay-end'} reason @param {string} [from]
   */
  function notifyScene(reason, from = game.sceneId) {
    features.emit('onEnterScene', { sceneId: game.sceneId, from, replaying: ctx.replaying(), reason });
  }

  /** @param {string} sceneId @param {[number, number]} pos @param {'start' | 'travel'} reason */
  function setScene(sceneId, pos, reason) {
    const from = game.sceneId;
    game.sceneId = sceneId;
    game.scene = content.scenes[sceneId];
    game.visual = createMotionState();
    ctx.clearFloats();
    placePlayer(pos);
    Object.assign(game.player, { moving: false, actObj: null });
    refreshObjects();
    ctx.renderText();
    notifyScene(reason, from);
  }

  /**
   * 存檔：目前的場景、位置、旗標、證據卡，再讓功能模組補上（onSave），寫一次。
   * ext：同一個動作改到的功能模組資料（{ 模組 id: 值 }，undefined 表示刪掉），跟遊戲進度併成同一次寫入；
   * onSave 看到的已經是改好的資料。只改設定、不用存進度時用 setFeatureData。
   * @param {Record<string, unknown>} [ext]
   */
  function persist(ext) {
    const save = ctx.getSave();
    const saved = ctx.setSave(features.pipe('onSave', {
      ...save,
      ...(ext ? { ext: withFeatureData(save.ext, ext) } : {}),
      lang: i18n.lang,
      scene: game.sceneId,
      pos: [...game.player.pos],
      inspected: [...game.inspected],
      cards: [...game.cards],
    }));
    lastSavedAt = performance.now();
    positionDirty = false;
    return saved;
  }

  /** 功能模組自己的存檔資料（存在 save.ext[id]）。 @param {string} id */
  function featureData(id) {
    return ctx.getSave().ext?.[id];
  }

  /** 把功能模組的資料併進 ext。 @param {Record<string, any> | undefined} ext @param {Record<string, unknown>} patch undefined 表示刪掉 */
  function withFeatureData(ext, patch) {
    const next = { ...ext };
    for (const [id, value] of Object.entries(patch)) {
      if (value === undefined) delete next[id];
      else next[id] = value;
    }
    return next;
  }

  /**
   * 馬上寫進存檔（只寫 ext，不動遊戲進度）。回傳 store.set 的結果（false：這次沒有完整寫進去，例如資料存不下）。
   * @param {string} id @param {unknown} value 要能轉成 JSON；undefined 表示刪掉
   */
  function setFeatureData(id, value) {
    const save = ctx.getSave();
    return ctx.setSave({ ...save, ext: withFeatureData(save.ext, { [id]: value }) });
  }

  /** 標題畫面按下開始之後、進場景之前：有「開場動畫」模組就交給它。 @param {{ fresh: boolean, sprites: Sprites | null }} info */
  async function intro(info) {
    ctx.sprites = info.sprites;
    await features.takeover('intro', { fresh: info.fresh, save: ctx.getSave() });
  }

  /** @param {Sprites | null} loadedSprites 圖載不到時是 null（畫面照樣跑） @param {import('./game/save.js').SaveData} save */
  function start(loadedSprites, save) {
    ctx.sprites = loadedSprites;
    features.emit('onStart');
    game.inspected = new Set(save.inspected);
    game.cards = [...save.cards];
    let sceneId = save.scene && content.scenes[save.scene] ? save.scene : content.start.scene;
    if (!roomUnlocked(content, game.cards, sceneId)) sceneId = content.start.scene;
    const pos = save.scene === sceneId && save.pos ? save.pos : content.start.at;
    setScene(sceneId, pos, 'start');
    ctx.held.clear();
    persist();
    ctx.resize();
    if (!ctx.running) {
      ctx.running = true;
      lastFrame = performance.now();
      requestAnimationFrame(frame);
    }
    canvas.focus?.();
    // 功能模組有東西要先給玩家看（例如小龍的專屬卡），就不播場景的進場對話
    if (!features.emit('onReady')) ctx.maybeEnterLines();
  }

  /** 回標題：先讓功能模組收尾（例如結束重播），存檔，再停下遊戲迴圈。 */
  function quitToMenu() {
    features.emit('onStop');
    persist();
    ctx.running = false;
    ctx.dialog.close();
    sheet.close();
    ctx.held.clear();
    api.onMenu();
  }

  // ── 每一幀 ──
  /** @param {number} now */
  function frame(now) {
    if (!ctx.running) return;
    const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
    lastFrame = now;
    update(now, dt);
    if (positionDirty && now - lastSavedAt > POSITION_SAVE_MS) persist();
    const v = ctx.view();
    const save = ctx.getSave();
    const layout = ctx.layout;
    const view = features.pipe('drawOptions', {
      now, scale: layout.scale, camX: v.camX, camY: v.camY, viewW: layout.viewW, viewH: layout.viewH,
      whole: layout.whole, t: (/** @type {string} */ key, /** @type {Record<string, string | number> | undefined} */ vars) => t(key, vars),
      focus: ctx.dialog.open || sheet.isOpen ? null : ctx.focus,
      reduced: reduced(), objects: ctx.visible, replay: null, floats: ctx.floats,
      kind: playerKind(save), playerAlpha: 1, name: playerName(save, t), murmur: '',
    });
    drawScene(g2d, game, ctx.sprites, view);
    features.emit('draw', g2d, view);
    ctx.dialog.render(now);
    ctx.updateDock();
    features.emit('drawOverlay', g2d, view);
    requestAnimationFrame(frame);
  }

  /** @param {number} now @param {number} dt 秒 */
  function update(now, dt) {
    const player = game.player;
    const step = world.speed * dt;
    const beforeMove = player.pos;
    let distance = 0;
    player.moving = false;
    const frozen = ctx.busy || ctx.dialog.open || sheet.isOpen || features.emit('freezes');
    const stick = sampleJoystick(frozen);
    if (!frozen) {
      const [dx, dy] = stick ?? keyDirection(ctx.held);
      if (dx !== 0 || dy !== 0) {
        const len = stick ? 1 : Math.hypot(dx, dy);
        player.target = null;
        player.targetObj = null;
        player.marker = null;
        const next = stepWithCollision(player.pos, dx / len * step, dy / len * step, game.scene, game.blocks);
        player.moving = next[0] !== player.pos[0] || next[1] !== player.pos[1];
        player.heading = [player.pos[0] + dx * 10, player.pos[1] + dy * 10];
        player.pos = next;
        distance = Math.hypot(next[0] - beforeMove[0], next[1] - beforeMove[1]);
      } else if (player.target) {
        const result = moveToward(player.pos, player.target, step, game.scene, game.blocks);
        player.moving = !result.stuck && (result.pos[0] !== player.pos[0] || result.pos[1] !== player.pos[1]);
        player.heading = [...player.target];
        player.pos = result.pos;
        distance = Math.hypot(result.pos[0] - beforeMove[0], result.pos[1] - beforeMove[1]);
        if (result.arrived || result.stuck) {
          const obj = player.targetObj;
          player.target = null;
          player.targetObj = null;
          player.marker = null;
          if (obj && withinReach(player.pos, obj, world.reach)) ctx.interact(obj);
        }
      }
      if (player.moving && !ctx.replaying()) positionDirty = true;
    }
    features.emit('tick', { now, dt, frozen, distance });
    ctx.focus = nearestInteractable(player.pos, ctx.visible, world.reach);
  }

  /** 自動化測試與除錯用：唯讀地看目前狀態。 */
  function snapshot() {
    const now = performance.now();
    return features.pipe('snapshot', {
      running: ctx.running,
      scene: game.sceneId,
      pos: [...game.player.pos],
      focus: ctx.focus?.id ?? null,
      dialog: ctx.dialog.open,
      sheet: sheet.kind,
      busy: ctx.busy,
      floats: ctx.floats.map((f) => f.text),
      inspected: [...game.inspected],
      cards: [...game.cards],
      kind: playerKind(ctx.getSave()),
      lang: i18n.lang,
      layout: { ...ctx.layout },
      camera: cameraFor(ctx.cameraTarget ?? game.player.pos, ctx.layout, world),
      objects: ctx.visible.map((obj) => ({
        id: obj.id, x: obj.x, y: obj.y, door: obj.door ? { ...obj.door, open: game.doorOpen(obj) } : null,
        act: Boolean(obj.act), cleared: Boolean(obj.cleared), done: Boolean(obj.done), tested: Boolean(obj.tested),
        hp: obj.hp ?? null, target: Boolean(obj.target), fragment: Boolean(obj.fragment), node: Boolean(obj.node),
        busyUntil: obj.busyUntil ? obj.busyUntil - now : 0, searched: obj.searched ?? 0, interactable: Boolean(obj.lines || obj.act || obj.door),
      })),
      replay: null,
    }, now);
  }

  const sampleJoystick = bindInput(ctx);
  features.emit('init');

  const api = {
    ctx,
    start,
    intro,
    renderText: () => ctx.renderText(),
    snapshot,
    /** 回標題時呼叫（main.js 設定）。 */
    onMenu: () => {},
  };
  return api;
}
