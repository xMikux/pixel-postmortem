// @ts-check
// 遊戲本體：建立共用的 ctx（狀態＋服務），把 HUD、動作、面板、換場景、輸入與功能模組接起來，跑遊戲迴圈。
// 每個掛鉤的呼叫方式在 `game/registry.js` 的 HOOKS，參數與呼叫時機在 `types/feature.d.ts` 的 Hooks。
/** @import { Content, Ctx, CtxCore, DrawView, Feature, Game, ReplayRun, SceneObject, Sprites, Translate } from '../../types/ctx' */
import { createMotionState } from './engine/motion.js';
import { createDialogBox } from './ui/dialog.js';
import { blockers } from './engine/world.js';
import { cameraFor, drawScene, layoutFor } from './engine/render.js';
import { doorOpen, entryPoint, entryScene, playerKind } from './game/progress.js';
import { $, reduced, stylesheetsPending } from './engine/dom.js';
import { createHud } from './ui/hud.js';
import { createActions } from './game/actions.js';
import { createUpdate } from './game/frame.js';
import { createFrameLoop } from './game/loop.js';
import { createPanels } from './ui/panels.js';
import { createTravel, forgetSpritePlans, loadSceneAssets, preloadDoorScenes, preloadNextRoom } from './game/travel.js';
import { bindInput } from './engine/input.js';
import { installBusyLock } from './game/busy.js';
import { createRegistry } from './game/registry.js';
import { createSceneChunks } from './game/scene-chunks.js';
import { playerName } from './ui/title.js';
import { textRevision } from './engine/i18n.js';

/**
 * 走動之後隔多久存一次位置。每個動作（調查、拿卡、換場景、開面板）、分頁切到背景或關掉時本來就會存，
 * 這個間隔只決定前景當機時最多掉幾秒走過的路。
 */
const POSITION_SAVE_MS = 5000;
/** 存檔寫不進去之後隔多久重寫一次。 */
const RETRY_SAVE_MS = 1500;
/**
 * 面板開著時，存檔寫入之後至少再跑這麼久才把迴圈停下來：每秒看一次存檔的檢查（成就、收集、特技，最長 1 秒）都輪得到一次，
 * 面板裡做的事（蓋防線、換道具）解開的成就照樣在面板還開著時解開。
 */
export const PANEL_SETTLE_MS = 1200;
/** 遊戲迴圈連續出錯幾次就停下來（偶發的錯照樣排下一幀，畫面不會因為一次出錯就永久凍結）。 */
export const MAX_FRAME_ERRORS = 3;

/**
 * 把每一幀包一層：丟錯就印到主控台、照樣排下一幀；連續丟錯 maxErrors 次才停下，交給 onFatal（顯示錯誤）。
 * 中間有一幀成功就重新數；停下之後再跑（回標題再繼續）也從 0 數。
 * @param {(now: number) => void} step 一幀要做的事
 * @param {(error: unknown) => void} onFatal 停下來時呼叫一次，收到最後一次的錯誤；它自己丟錯也只印出來
 * @param {number} [maxErrors]
 * @returns {(now: number) => boolean} 跑一幀；回傳要不要排下一幀
 */
export function guardFrame(step, onFatal, maxErrors = MAX_FRAME_ERRORS) {
  let errors = 0;
  return (now) => {
    try {
      step(now);
      errors = 0;
      return true;
    } catch (error) {
      console.error(error);
      errors += 1;
      if (errors < maxErrors) return true;
      errors = 0;
      try {
        onFatal(error);
      } catch (fatalError) {
        console.error(fatalError);
      }
      return false;
    }
  };
}

/**
 * 頭上名牌的名字與角色：每一幀都要，但只有存檔的暱稱、角色或語言（與字典）變了才會不一樣，所以記住上一次的結果。
 * 改名、換角色之後下一幀就會重算（比對的是存檔裡的欄位，不是存檔物件本身）。
 * @param {Translate} t @param {() => string} lang 目前的語言
 */
export function createPlayerLabel(t, lang) {
  /** @type {unknown} */
  let name;
  /** @type {unknown} */
  let kind;
  /** @type {string | null} */
  let langNow = null;
  let revision = -1;
  const label = { name: '', kind: '' };
  /** @param {{ kind?: string, name?: string }} save @returns {Readonly<{ name: string, kind: string }>} */
  return (save) => {
    const lng = lang();
    if (save.name !== name || save.kind !== kind || lng !== langNow || textRevision !== revision) {
      name = save.name;
      kind = save.kind;
      langNow = lng;
      revision = textRevision;
      label.kind = playerKind(save);
      label.name = playerName(save, t);
    }
    return label;
  };
}

/**
 * 把 hud、travel、actions、panels 依相依的順序併進 ctx：每個工廠只收建它的當下已經有的那一部分。
 * renderSaveNotice 只給公開 API（標題畫面用），不併進 ctx。
 * @param {CtxCore} core @param {Parameters<typeof createPanels>[1]} changeLanguage
 * @returns {{ ctx: Ctx, renderSaveNotice: (key: string) => void }}
 */
function assembleCtx(core, changeLanguage) {
  const withHud = Object.assign(core, createHud(core));
  const withTravel = Object.assign(withHud, createTravel(withHud));
  const withActions = Object.assign(withTravel, createActions(withTravel));
  const { renderSaveNotice, ...panels } = createPanels(withActions, changeLanguage);
  return { ctx: Object.assign(withActions, panels), renderSaveNotice };
}

/**
 * @param {{ content: Content, i18n: ReturnType<typeof import('./engine/i18n.js').createI18n>,
 *   sheet: ReturnType<typeof import('./ui/sheet.js').createSheet>,
 *   store: { get: () => import('./game/save.js').SaveData, set: (save: import('./game/save.js').SaveData) => boolean, writable?: () => boolean,
 *     hasStorage?: boolean, stage?: (save: import('./game/save.js').SaveData) => boolean },
 *   features: Feature[], changeLanguage?: Parameters<typeof createPanels>[1],
 *   lazy?: { features: readonly import('./game/scene-chunks.js').LazyFeature[], loadContent: (id: string, signal?: AbortSignal) => Promise<unknown> } }} opts
 *   lazy：進特定場景前才載的程式（features/index.js 的 lazyFeatures）與載它那一包內容的函式（載到就併進 content 與字典；signal 中止時放棄）
 */
export function createGame({ content, i18n, sheet, store, features: featureList, lazy, changeLanguage }) {
  const canvas = /** @type {HTMLCanvasElement} */ ($('game'));
  const g2d = canvas.getContext('2d');
  const world = content.world;
  const t = i18n.t;
  const features = createRegistry(featureList);
  // 進場景前才載的程式與內容：內容併進來之後「每個場景要哪些圖」要重算；程式到了換掉清單裡的薄殼
  const chunks = createSceneChunks(lazy?.features ?? [], {
    loadContent: async (id, signal) => {
      await lazy?.loadContent(id, signal);
      forgetSpritePlans();
    },
    register: (feature) => features.replace(feature),
  });
  const playerLabel = createPlayerLabel(t, () => i18n.lang);
  // 排下一幀、分頁在背景或面板開著時停下來、停了多久：game/loop.js
  const loop = createFrameLoop({ running: () => ctx.running, frame: (now) => Boolean(runFrame?.(now)), idle: panelIdle });
  let lastSavedAt = 0;
  /** 上一次有東西寫存檔的時間（面板開著時，迴圈停下來之前要等 PANEL_SETTLE_MS）。迴圈自己定時存的不算。 */
  let changedAt = -Infinity;
  // positionDirty：走動過、位置還沒存。
  // retryWrite：上一次寫入（任何一種：persist、setFeatureData、合併寫入）沒有寫進去，要照 RETRY_SAVE_MS 的間隔重寫。
  let positionDirty = false, retryWrite = false;
  /** 正在合併寫入（mergeWrites）的層數。 */
  let merging = 0;
  /** 合併中有只改了記憶體、還沒寫進 storage 的資料。 */
  let staged = false;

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

  const dialog = createDialogBox({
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

  /**
   * 功能模組與各個檔案共用的 ctx：狀態放在屬性上，服務是函式。完整清單見 types/ctx.d.ts。
   * 先是 createGame 自己的部分（CtxCore），再由 assembleCtx 依序併進 hud、travel、actions、panels；順序排錯 tsc 會報。
   * busy（唯讀）與 acquireBusy 由 installBusyLock 裝上：過場、重播結算、點燈各拿一把鎖，全部放開 busy 才是 false。
   * @type {Omit<CtxCore, 'busy' | 'acquireBusy'>}
   */
  const base = {
    content, i18n, t, sheet, canvas, world, game, features, chunks, reduced, dialog,
    sprites: null,
    running: false,
    held: new Set(),
    focus: null,
    visible: [], // 這個場景（與重播）看得到的物件
    layout: layoutFor(innerWidth, innerHeight, world),
    afterDialog: null,
    getSave: store.get,
    setSave,
    playTime: () => loop.playTime(),
    redraw: () => loop.wake(),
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
  };
  const { ctx, renderSaveNotice } = assembleCtx(installBusyLock(base), changeLanguage);
  sheet.onChange = loop.wake; // 面板開著時迴圈停著：面板換一個、關掉就再畫（畫面大小變了由 hud.js 的 resize 叫 ctx.redraw）
  features.setContext(ctx);

  /** 把玩家放到某一點，停下走路。 @param {[number, number]} pos */
  function placePlayer(pos) {
    Object.assign(game.player, { pos: [...pos], heading: [...pos], target: null, targetObj: null, marker: null });
  }

  /** 重算看得到的物件與擋路的範圍（換場景、開始或結束重播時）。 */
  function refreshObjects() {
    ctx.visible = features.pipe('objects', [...game.scene.objects]);
    game.blocks = blockers({ objects: ctx.visible });
    preloadDoorScenes(ctx); // 看得到的門通往程式還沒載的場景：閒置時先載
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
   * entry：標題捷徑準備好的存檔，寫入指定的場景與位置，不採用上一局的執行狀態。
   * @param {Record<string, unknown>} [ext]
   * @param {import('./game/save.js').SaveData} [entry]
   */
  function persist(ext, entry) {
    if (entry) return setSave(entry);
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
    positionDirty = false; // 位置跟著這一筆寫了；寫不進去由 setSave 標記重試
    return saved;
  }

  /**
   * 存檔失敗之後重試有沒有用。根本沒有 storage（無痕、被擋掉，store.hasStorage 是 false）時每一次都會失敗，
   * 所以不標記要重存：不然每隔 RETRY_SAVE_MS 就白跑一次 persist 與所有模組的 onSave。
   * 記憶體裡的存檔照樣在每個動作（調查、拿卡、換場景、回標題）更新。
   */
  function canRetry() {
    return store.hasStorage !== false;
  }

  /** 功能模組自己的存檔資料（存在 save.ext[id]）。 @param {string} id */
  function featureData(id) {
    return ctx.getSave().ext?.[id];
  }

  /**
   * 寫整份存檔（記憶體與 storage）。合併中先放在記憶體的資料也跟著這一筆寫進去。
   * 所有寫入都經過這裡，所以寫不進去的重試也在這裡標記：遊戲迴圈隔 RETRY_SAVE_MS 用 persist 重寫一次
   * （記憶體裡已經是最新的，包含這一筆），使用者不再移動也會重寫。
   * @param {import('./game/save.js').SaveData} save
   */
  function setSave(save) {
    staged = false;
    const saved = store.set(save);
    retryWrite = !saved && canRetry();
    changedAt = performance.now();
    if (!saved) lastSavedAt = changedAt;
    loop.wake();
    return saved;
  }

  /**
   * 合併寫入：fn 裡各模組用 setFeatureData 寫的資料先只放進記憶體（時間點與順序照舊，所以存檔內容不變），
   * 由 fn 裡後面的 persist 一次寫進 storage，不用每個模組各寫一次。開始遊戲與回標題用：這兩個流程最後一定會 persist。
   * 全程同步，沒有延後：fn 結束時（包含丟錯）記憶體裡還有沒寫的，就在這裡補寫一次。
   * @param {() => void} fn
   */
  function mergeWrites(fn) {
    merging += 1;
    try {
      fn();
    } finally {
      merging -= 1;
      if (!merging && staged) setSave(ctx.getSave());
    }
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
   * 例外：開始遊戲與回標題的流程裡（mergeWrites）先只放進記憶體，跟流程最後的 persist 合成一筆；這時回傳的是資料存不存得下。
   * routine：定時存的那一筆（主線計時），沒有新的事發生，面板開著時迴圈不用為它再跑一段 PANEL_SETTLE_MS。
   * @param {string} id @param {unknown} value 要能轉成 JSON；undefined 表示刪掉 @param {boolean} [routine]
   */
  function setFeatureData(id, value, routine = false) {
    const save = ctx.getSave();
    const next = { ...save, ext: withFeatureData(save.ext, { [id]: value }) };
    if (merging && store.stage) {
      staged = true; // 合併中：先只放進記憶體，由這個流程後面的 persist 一起寫
      return store.stage(next);
    }
    const at = changedAt;
    const saved = ctx.setSave(next);
    if (routine) changedAt = at;
    return saved;
  }

  /**
   * 進遊戲前等開場與第一個場景要用的圖、遊戲畫面的樣式表（其他房間的進場景時才載）。載不到的圖先不畫，不算失敗。
   * 存檔停在進去前才載程式與內容的場景（開發者的小房間）時也在這裡等；那一包沒載到就 reject（原因已經印過），
   * 呼叫端不能進遊戲（標題畫面顯示載入失敗，再按一次會重新載）。
   * @param {Sprites | null} loadedSprites @param {import('./game/save.js').SaveData} save
   */
  async function ready(loadedSprites, save) {
    ctx.sprites = loadedSprites;
    const sceneId = entryScene(content, save);
    const entered = await loadSceneAssets(content, loadedSprites, sceneId, { styles: ['game'], chunks });
    if (entered === false) throw new Error(`scene ${sceneId}: 程式或內容還沒載到`);
  }

  /**
   * 標題畫面按下開始之後、進場景之前：有「開場動畫」模組就交給它。
   * save：要開始的那一份（從頭開始時是還沒寫進 store 的新局）；沒給就用目前的存檔。
   * @param {{ fresh: boolean, sprites: Sprites | null, save?: import('./game/save.js').SaveData }} info
   */
  async function intro(info) {
    ctx.sprites = info.sprites;
    await features.takeover('intro', { fresh: info.fresh, save: info.save ?? ctx.getSave() });
  }

  /** @param {Sprites | null} loadedSprites 圖載不到時是 null（畫面照樣跑） @param {import('./game/save.js').SaveData} save */
  function start(loadedSprites, save) {
    if (!g2d) {
      const error = new Error('[game] Canvas 2D context unavailable');
      console.error(error);
      api.onFatal(error);
      return;
    }
    ctx.sprites = loadedSprites;
    // 各模組開始時寫的資料（成就併回、音量、計時）跟最後這一次存檔合成一筆
    mergeWrites(() => {
      features.emit('onStart');
      game.inspected = new Set(save.inspected);
      game.cards = [...save.cards];
      const { sceneId, pos } = entryPoint(content, save);
      setScene(sceneId, pos, 'start');
      ctx.held.clear();
      persist();
    });
    ctx.resize();
    if (!ctx.running) {
      ctx.running = true;
      loop.start();
    }
    if (!sheet.isOpen) canvas.focus({ preventScroll: true });
    // 功能模組有東西要先給玩家看（例如小龍的專屬卡），就不播場景的進場對話
    if (!features.emit('onReady')) ctx.maybeEnterLines();
    preloadNextRoom(ctx);
  }

  /** 回標題是取消對話。先丟掉看完才該做的動作，再收尾與存檔。 */
  function quitToMenu() {
    ctx.afterDialog = null;
    ctx.dialog.close();
    mergeWrites(() => {
      features.emit('onStop');
      persist();
    });
    ctx.running = false;
    loop.stop();
    sheet.close();
    ctx.held.clear();
    api.onMenu();
  }

  // ── 每一幀 ──
  /**
   * 這一幀畫完可以停了嗎：面板開著，沒有寫不進去、等著重試的存檔，上一次寫存檔之後過了 PANEL_SETTLE_MS，
   * 也沒有模組說還有東西在動（animates：證據卡面板與面板上面的星星）。
   * 要停下來時，走過還沒存的位置趁現在存；沒寫進去就照常跑，隔 RETRY_SAVE_MS 重試。
   * @param {number} now
   */
  function panelIdle(now) {
    if (!sheet.isOpen || retryWrite || now - changedAt <= PANEL_SETTLE_MS || features.emit('animates')) return false;
    return !positionDirty || savePosition() || !retryWrite;
  }

  /**
   * 迴圈自己存的那一筆（走過的位置，或重試上一次沒寫進去的）：存的是早就有的狀態，
   * 不算「有東西變了」，面板開著時不用為它再跑一段 PANEL_SETTLE_MS。
   */
  function savePosition() {
    const at = changedAt;
    const saved = persist();
    changedAt = at;
    return saved;
  }

  /**
   * 連續出錯停下來：盡量照回標題的流程收尾（存檔、通知模組、顯示標題），再交給 main.js 顯示錯誤。
   * 收尾本身也可能是出錯的那一步，所以出錯也一定把迴圈停掉。
   * @param {unknown} error
   */
  function stopOnError(error) {
    try {
      quitToMenu();
    } catch (quitError) {
      console.error(quitError);
      ctx.running = false;
    }
    api.onFatal(error);
  }

  /** 地板：drawScene 畫完背景、還沒畫粒子與物件時，輪到功能模組的 drawFloor 掛鉤。 @param {CanvasRenderingContext2D} g @param {DrawView} view */
  function drawFloor(g, view) {
    features.emit('drawFloor', g, view);
  }

  /** 一幀：更新、存位置、畫畫面、對話框、底下的按鈕。功能模組的掛鉤各自有 registry.js 的防護，這裡包的是核心的步驟。 @param {CanvasRenderingContext2D} g @param {number} now */
  function drawFrame(g, now) {
    const dt = loop.advance(now);
    update(now, dt, loop.paused);
    if ((positionDirty || retryWrite) && now - lastSavedAt > (retryWrite ? RETRY_SAVE_MS : POSITION_SAVE_MS)) savePosition();
    const layout = ctx.layout;
    // 跟 ctx.view() 同一個鏡頭，只是不另外展開成一個 layout 的副本
    const cam = cameraFor(ctx.cameraTarget ?? game.player.pos, layout, ctx.world);
    const label = playerLabel(ctx.getSave());
    const view = features.pipe('drawOptions', {
      now, scale: layout.scale, camX: cam.camX, camY: cam.camY, viewW: layout.viewW, viewH: layout.viewH,
      whole: layout.whole, t, floorLayer: drawFloor,
      focus: ctx.dialog.open || sheet.isOpen ? null : ctx.focus,
      reduced: reduced(), objects: ctx.visible, replay: null, floats: ctx.floats,
      kind: label.kind, playerAlpha: 1, name: label.name, murmur: '',
    });
    drawScene(g, game, ctx.sprites, view);
    features.emit('draw', g, view);
    ctx.dialog.render(now);
    ctx.updateDock();
    features.emit('drawOverlay', g, view);
  }
  const runFrame = g2d && guardFrame((now) => drawFrame(g2d, now), stopOnError);

  const sampleJoystick = bindInput(ctx);
  const update = createUpdate({ ctx, sheet, sampleJoystick, markPositionDirty: () => { positionDirty = canRetry(); } });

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
      // 有圖、樣式表，或進場景前才載的程式與內容正在載（截圖與量測等它變 false 才繼續）
      loading: Boolean(ctx.sprites?.pending?.()) || (typeof document !== 'undefined' && stylesheetsPending(document)) || chunks.loading(),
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

  features.emit('init');

  const api = {
    ctx,
    start,
    ready,
    intro,
    renderText: () => ctx.renderText(),
    renderSaveNotice,
    snapshot,
    /** 回標題時呼叫（main.js 設定）。 */
    onMenu: () => {},
    /** 遊戲迴圈連續出錯、停下來之後呼叫（main.js 設定：顯示錯誤）。 @param {unknown} _error 最後一次的錯誤 */
    onFatal: (_error) => {},
  };
  return api;
}
