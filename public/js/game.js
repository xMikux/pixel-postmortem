// @ts-check
// 遊戲本體：建立共用的 ctx（狀態＋服務），把 HUD、動作、面板、換場景、輸入與功能模組接起來，跑遊戲迴圈。
// 每個掛鉤的呼叫方式在 `game/registry.js` 的 HOOKS，參數與呼叫時機在 `types/feature.d.ts` 的 Hooks。
/** @import { Content, Ctx, DrawView, Feature, Game, ReplayRun, SceneObject, Sprites, Translate } from '../../types/ctx' */
import { createMotionState } from './engine/motion.js';
import { createDialogBox } from './ui/dialog.js';
import { blockers } from './engine/world.js';
import { cameraFor, drawScene, layoutFor } from './engine/render.js';
import { doorOpen, entryPoint, entryScene, playerKind } from './game/progress.js';
import { $, reduced, stylesheetsPending } from './engine/dom.js';
import { createHud } from './ui/hud.js';
import { createActions } from './game/actions.js';
import { createUpdate } from './game/frame.js';
import { createPanels } from './ui/panels.js';
import { createTravel, forgetSpritePlans, loadSceneAssets, preloadDoorScenes, preloadNextRoom } from './game/travel.js';
import { bindInput } from './engine/input.js';
import { installBusyLock } from './game/busy.js';
import { createRegistry } from './game/registry.js';
import { createSceneChunks } from './game/scene-chunks.js';
import { playerName } from './ui/title.js';
import { textRevision } from './engine/i18n.js';

const POSITION_SAVE_MS = 1500;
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

/** 分頁在背景（看不到）嗎。沒有 document（單元測試的 node 環境）就當作看得到。 */
function pageHidden() {
  return globalThis.document?.visibilityState === 'hidden';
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
  /** @type {number | null} */
  let frameId = null;
  let lastFrame = 0;
  let lastSavedAt = 0;
  // positionDirty：走動過、位置還沒存。
  // retryWrite：上一次寫入（任何一種：persist、setFeatureData、合併寫入）沒有寫進去，要照 POSITION_SAVE_MS 的間隔重寫。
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

  /**
   * 功能模組與各個檔案共用的 ctx：狀態放在屬性上，服務是函式。完整清單見 types/ctx.d.ts。
   * 先放 createGame 自己的部分，對話框、hud、actions、panels、travel 下面再併進來，所以這裡用型別轉換。
   * busy（唯讀）與 acquireBusy 由 installBusyLock 裝上：過場、重播結算、點燈各拿一把鎖，全部放開 busy 才是 false。
   */
  const ctx = installBusyLock(/** @type {Ctx} */ ({
    content, i18n, t, sheet, canvas, world, game, features, chunks, reduced,
    sprites: /** @type {Sprites | null} */ (null),
    running: false,
    held: /** @type {Set<string>} */ (new Set()),
    focus: /** @type {SceneObject | null} */ (null),
    visible: /** @type {SceneObject[]} */ ([]), // 這個場景（與重播）看得到的物件
    layout: layoutFor(innerWidth, innerHeight, world),
    afterDialog: /** @type {(() => void) | null} */ (null),
    getSave: store.get,
    setSave,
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
  }));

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
  // renderSaveNotice 只給公開 API（標題畫面用），不併進 ctx
  const { renderSaveNotice, ...panels } = createPanels(ctx, changeLanguage);
  Object.assign(ctx, createHud(ctx), createActions(ctx), panels, createTravel(ctx));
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
   * 所以不標記要重存：不然每隔 POSITION_SAVE_MS 就白跑一次 persist 與所有模組的 onSave。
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
   * 所有寫入都經過這裡，所以寫不進去的重試也在這裡標記：遊戲迴圈隔 POSITION_SAVE_MS 用 persist 重寫一次
   * （記憶體裡已經是最新的，包含這一筆），使用者不再移動也會重寫。
   * @param {import('./game/save.js').SaveData} save
   */
  function setSave(save) {
    staged = false;
    const saved = store.set(save);
    retryWrite = !saved && canRetry();
    if (!saved) lastSavedAt = performance.now();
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
   * @param {string} id @param {unknown} value 要能轉成 JSON；undefined 表示刪掉
   */
  function setFeatureData(id, value) {
    const save = ctx.getSave();
    const next = { ...save, ext: withFeatureData(save.ext, { [id]: value }) };
    if (merging && store.stage) {
      staged = true; // 合併中：先只放進記憶體，由這個流程後面的 persist 一起寫
      return store.stage(next);
    }
    return ctx.setSave(next);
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
      lastFrame = performance.now();
      pausedMs = 0;
      scheduleFrame();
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
    if (frameId !== null) cancelAnimationFrame(frameId);
    frameId = null;
    sheet.close();
    ctx.held.clear();
    api.onMenu();
  }

  // ── 每一幀 ──
  /** 排下一幀：遊戲在跑、還沒排過，而且分頁看得到（在背景時不排，回到前景再排）。 */
  function scheduleFrame() {
    if (ctx.running && frameId === null && !pageHidden()) frameId = requestAnimationFrame(frame);
  }

  /** 這一次切到背景的時間。 */
  let hiddenAt = 0;
  /** 還沒交給 tick 的背景時間（毫秒）：下一幀交給功能模組（重播的倒數要扣掉它）。 */
  let pausedMs = 0;

  /**
   * 分頁切到背景就停掉迴圈，回到前景再排。回來時把 lastFrame 往後挪，第一幀的 dt 只扣掉在背景的那段時間
   * （切背景前那一幀之後、切背景之前的時間照樣算），所以背景時間不算進速通計時（以前靠 dt 夾在 0.05 秒）。
   * 在背景的時間也記下來，下一幀當成 tick 的 paused 交給功能模組（重播用絕對時間算倒數，要自己扣掉）。
   * 背景時的存檔照舊由 engine/input.js 的 visibilitychange／pagehide 負責。
   */
  function onVisibility() {
    if (pageHidden()) {
      hiddenAt = performance.now();
      if (frameId !== null) cancelAnimationFrame(frameId);
      frameId = null;
    } else if (ctx.running && frameId === null) {
      // 在背景時才開始的話（lastFrame 比 hiddenAt 晚），前面沒有要接著算的時間
      const now = performance.now();
      pausedMs += Math.max(0, now - Math.max(hiddenAt, lastFrame));
      lastFrame = now - Math.max(0, hiddenAt - lastFrame);
      scheduleFrame();
    }
  }
  globalThis.document?.addEventListener?.('visibilitychange', onVisibility);

  /** @param {number} now */
  function frame(now) {
    frameId = null;
    if (!ctx.running) return;
    if (runFrame?.(now)) scheduleFrame();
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
    const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
    lastFrame = now;
    const paused = pausedMs;
    pausedMs = 0;
    update(now, dt, paused);
    if ((positionDirty || retryWrite) && now - lastSavedAt > POSITION_SAVE_MS) persist();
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
