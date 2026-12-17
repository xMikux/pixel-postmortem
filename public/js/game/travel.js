// @ts-check
// 換場景（門、地圖）。過場動畫是掛鉤：有功能模組實作 transition 就交給它，沒有就用原本的淡出淡入。
// 圖是分批載的（engine/sprites.js）：哪個場景要哪些圖在這裡算，進場景前等它們到齊，閒置時先載主線的下一間。
// 只有某些場景用的樣式表也是進場景前才載（engine/dom.js 的 ensureStylesheets，時機寫在 index.html 的標記上）。
// 有些場景的程式與內容也是進去前才載（game/scene-chunks.js）：先等它，再等圖與樣式表；它沒載到就不換場景。
/** @import { Content, CtxCore, Sprites } from '../../../types/ctx' */
/** @import { SceneChunks } from './scene-chunks.js' */
/** @import { HudApi, TravelApi } from '../../../types/ui' */
/** @import { TransitionInfo } from '../../../types/feature' */
import { ensureStylesheets, must } from '../engine/dom.js';
import { prepareBackgroundEffectsSoon } from '../engine/background-effects.js';
import { inspectKey } from './save.js';

export const FADE_MS = 180;
/** 換完場景後多久內、角色還沒動過時不接受調查（連按兩下的第二下不該在新場景抽籤或進門）。 */
export const ARRIVAL_GUARD_MS = 1000;

/**
 * 剛到新場景、還沒移動過：不接受調查。
 * @param {{ at: number, pos: [number, number] } | null} arrival 最近一次換場景完成的時間與落腳點
 * @param {number} now @param {readonly number[]} pos 角色現在的位置
 */
export function arrivalGuarded(arrival, now, pos) {
  if (!arrival || now - arrival.at >= ARRIVAL_GUARD_MS) return false;
  return pos[0] === arrival.pos[0] && pos[1] === arrival.pos[1];
}

/** 等目的地的圖最多等多久。超過就先換過去（不能卡在過場），圖到了畫面自己會補上。 */
export const SPRITE_WAIT_MS = 12_000;
/** 等圖超過這麼久才顯示「載入中」（通常閒置時已經先載好，一閃而過的不顯示）。 */
export const LOADING_NOTE_MS = 400;

/** @param {number} ms */
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** 走訪一份內容裡所有的字串。 @param {unknown} node @param {(text: string) => void} visit */
function eachString(node, visit) {
  if (typeof node === 'string') visit(node);
  else if (Array.isArray(node)) for (const item of node) eachString(item, visit);
  else if (node && typeof node === 'object') for (const value of Object.values(node)) eachString(value, visit);
}

/**
 * 每個場景要等哪些圖，從內容檔算出來（每個來源只列一個鍵，sprites.load 會載整個來源）：
 * - 合圖：只有一個場景的內容提到它，就只有那個場景要（開發者房間的合圖）；其他的每個場景都要
 *   （道具、帽子、獎品等，程式與跨場景的資料會用到，場景檔看不出來）。
 * - 單張圖（房間背景）：提到它的場景才要。
 * 跟場景同名的資料（content.<場景 id>，例如 content.devroom）算那個場景的內容。
 * 沒有任何場景提到的單張圖不在這裡：被用到時 sprites 會自己補載。
 * @param {Content} content @param {Sprites} sprites
 * @returns {{ common: string[], scenes: Map<string, string[]> }}
 */
export function spritePlan(content, sprites) {
  /** @type {Map<string, { atlas: boolean, name: string, users: Set<string> }>} 來源 → 誰提到它（'' 是不屬於任何場景的資料） */
  const sources = new Map();
  /** @type {Map<string, string>} 鍵 → 來源 */
  const sourceOf = new Map();
  for (const name of sprites.names()) {
    const meta = sprites.meta(name);
    const id = meta?.atlas ?? meta?.file;
    if (!id) continue;
    sourceOf.set(name, id);
    if (!sources.has(id)) sources.set(id, { atlas: Boolean(meta?.atlas), name, users: new Set() });
  }
  /** @param {unknown} node @param {string} user */
  const scan = (node, user) => eachString(node, (text) => {
    const id = sourceOf.get(text);
    if (id) sources.get(id)?.users.add(user);
  });
  const sceneIds = Object.keys(content.scenes ?? {});
  for (const [key, value] of Object.entries(content)) {
    if (key !== 'scenes') scan(value, sceneIds.includes(key) ? key : '');
  }
  for (const id of sceneIds) scan(content.scenes[id], id);

  /** @type {string[]} */
  const common = [];
  /** @type {Map<string, string[]>} */
  const scenes = new Map(sceneIds.map((id) => [id, []]));
  for (const { atlas, name, users } of sources.values()) {
    const rooms = [...users].filter(Boolean);
    if (atlas && !(users.size === 1 && rooms.length === 1)) common.push(name);
    else for (const id of rooms) scenes.get(id)?.push(name);
  }
  return { common, scenes };
}

/** @type {WeakMap<object, ReturnType<typeof spritePlan>>} 一份 sprites 只算一次 */
let plans = new WeakMap();

/** 內容變了（晚載的那一包併進 content）：每個場景要哪些圖下次用到時重算。 */
export function forgetSpritePlans() {
  plans = new WeakMap();
}

/**
 * 某個場景要用的圖（鍵）。沒有圖庫、或圖庫不是分批載的（測試用的假圖庫）就是空的。
 * @param {Content} content @param {Sprites | null | undefined} sprites @param {string} sceneId
 * @returns {string[]}
 */
export function sceneSprites(content, sprites, sceneId) {
  if (!sprites?.names || !sprites.meta) return [];
  let plan = plans.get(sprites);
  if (!plan) {
    plan = spritePlan(content, sprites);
    plans.set(sprites, plan);
  }
  return [...plan.common, ...(plan.scenes.get(sceneId) ?? [])];
}

/**
 * 這個場景還沒載好的圖。都載好了（或沒有分批載的圖庫）回傳 null。
 * @param {Content} content @param {Sprites | null | undefined} sprites @param {string} sceneId
 * @returns {Promise<unknown> | null}
 */
function pendingSprites(content, sprites, sceneId) {
  const names = sceneSprites(content, sprites, sceneId);
  return !names.length || !sprites?.load || sprites.ready?.(names) ? null : sprites.load(names);
}

/**
 * 等東西載完，最多等 limit 毫秒；等超過 LOADING_NOTE_MS 時呼叫 onSlow。回傳的 Promise 不會 reject。
 * @param {Promise<unknown>} loading
 * @param {{ limit?: number, onSlow?: () => (() => void) }} [o] onSlow 回傳的函式在等完時呼叫
 * @param {() => boolean} [entered] 等完時問一次：可以進這個場景嗎（預設可以；圖與樣式表沒到齊照樣進去）
 * @returns {Promise<boolean>}
 */
function waitLoading(loading, { limit = SPRITE_WAIT_MS, onSlow } = {}, entered = () => true) {
  let done = false;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let limitTimer;
  /** @type {(() => void) | undefined} */
  let hideNote;
  const noteTimer = onSlow ? setTimeout(() => { if (!done) hideNote = onSlow(); }, LOADING_NOTE_MS) : undefined;
  const finish = () => {
    done = true;
    clearTimeout(noteTimer);
    clearTimeout(limitTimer);
    hideNote?.();
    return entered();
  };
  return Promise.race([
    loading,
    new Promise((resolve) => { limitTimer = setTimeout(resolve, limit); }),
  ]).then(finish, (error) => {
    console.error(error);
    return finish();
  });
}

/**
 * 等某個場景要用的圖載完。已經都載好（或沒有分批載的圖庫）就回傳 null，呼叫端不用等，時序跟圖一次載完時一樣。
 * 回傳的 Promise 不會 reject：載不到的由 sprites 合成一則警告，那些圖先不畫，
 * 之後每次被用到（每一幀）隔一段時間會再試，下次進這個場景也會再試。最多等 limit 毫秒。
 * @param {Content} content @param {Sprites | null | undefined} sprites @param {string} sceneId
 * @param {{ limit?: number, onSlow?: () => (() => void) }} [o] onSlow：等超過 LOADING_NOTE_MS 時呼叫，回傳的函式在等完時呼叫
 * @returns {Promise<unknown> | null}
 */
export function loadSceneSprites(content, sprites, sceneId, o) {
  const loading = pendingSprites(content, sprites, sceneId);
  return loading ? waitLoading(loading, o) : null;
}

/**
 * 這個場景的面板要用的樣式表：入口頁的標記（index.html 的 <meta name="stylesheet">）在 data-when 寫了 scene:<場景 id>，
 * 或寫了 extra 裡的時機（game：進遊戲前；travel：換場景前）。都載好了回傳 null；沒有 document（測試）也是 null。
 * 載不到的那張在主控台說一次，下次進場景再試（engine/dom.js 的 ensureStylesheet）。
 * @param {string} sceneId @param {readonly string[]} [extra]
 * @returns {Promise<void> | null}
 */
export function loadSceneStyles(sceneId, extra = []) {
  const doc = globalThis.document;
  if (typeof doc?.querySelectorAll !== 'function') return null;
  return ensureStylesheets([`scene:${sceneId}`, ...extra], doc);
}

/**
 * 進場景前要等的都在這裡：這個場景晚載的程式與內容（chunks，game/scene-chunks.js）、場景的圖（loadSceneSprites）
 * 與面板的樣式表（loadSceneStyles）。都已經載好就回傳 null，呼叫端不用等。回傳的 Promise 不會 reject，最多等 limit 毫秒。
 * 結果是「可以進這個場景嗎」：圖或樣式表沒到齊照樣是 true（進去之後再補上）；
 * 這個場景的程式或內容沒載到、或等到 limit 還沒到，是 false，不能進去（它還在載的話會繼續載，下次再試就快了）。
 * @param {Content} content @param {Sprites | null | undefined} sprites @param {string} sceneId
 * @param {{ styles?: readonly string[], chunks?: SceneChunks | null, limit?: number, onSlow?: () => (() => void) }} [o] styles：場景以外還要等的樣式時機
 * @returns {Promise<boolean> | null}
 */
export function loadSceneAssets(content, sprites, sceneId, { styles = [], chunks, ...o } = {}) {
  const chunk = chunks?.load(sceneId) ?? null;
  if (!chunk) {
    const loading = [pendingSprites(content, sprites, sceneId), loadSceneStyles(sceneId, styles)].filter(Boolean);
    return loading.length ? waitLoading(Promise.all(loading), o) : null;
  }
  // 樣式表不用等內容，跟那一包同時開始載；要哪些圖寫在內容檔裡，所以那一包到了才算得出來、才開始載
  const styled = loadSceneStyles(sceneId, styles);
  let loaded = false;
  const all = chunk.then((ok) => {
    loaded = ok;
    return ok ? Promise.all([pendingSprites(content, sprites, sceneId), styled]) : undefined;
  });
  return waitLoading(all, o, () => loaded);
}

/**
 * 主線的下一間（跟音樂預抓下一首同一個猜法）：章節順序的下一站，不在主線上就看這個場景往前走的門、其他的門。
 * @param {Content} content @param {string} sceneId
 * @returns {string | null}
 */
export function nextRoom(content, sceneId) {
  const flow = [content.start?.scene, ...(content.flow ?? []).map((step) => step.room)];
  const index = flow.indexOf(sceneId);
  const objects = content.scenes?.[sceneId]?.objects ?? [];
  const exits = objects.flatMap((obj) => (obj.door?.to ? [obj.door.to] : []));
  const forward = objects.find((obj) => obj.door?.requires === sceneId)?.door?.to;
  const rooms = [index >= 0 ? flow[index + 1] : undefined, forward, ...exits];
  return rooms.find((room) => room && room !== sceneId && content.scenes?.[room]) ?? null;
}

/**
 * 預設的過場：畫面淡出 → 換場景 → 淡入。
 * @param {CtxCore} ctx
 * @param {{ swap: () => void }} info
 */
export async function fadeTransition(ctx, { swap }) {
  const fade = must('fade');
  fade.classList.add('is-on');
  await wait(ctx.reduced() ? 0 : FADE_MS);
  swap();
  fade.classList.remove('is-on');
  await wait(ctx.reduced() ? 0 : FADE_MS);
}

/**
 * 過場一開始就在背景分批準備目的地的背景光效遮罩，進房首幀不必再讀像素。
 * 沒準備完也沒關係：畫的時候會在每幀的預算內補上。
 * @param {CtxCore} ctx @param {string} sceneId
 */
export function prepareArrival(ctx, sceneId) {
  const scene = ctx.content?.scenes?.[sceneId];
  if (!scene?.bgFx?.length || !scene.bg || ctx.reduced()) return;
  const bg = ctx.sprites?.frame?.(scene.bg, performance.now());
  prepareBackgroundEffectsSoon(scene.bgFx, bg, ctx.layout?.whole === false ? 'pulse' : 'whole');
}

/** 瀏覽器閒下來時做（沒有 requestIdleCallback 就等一下）。 @param {() => void} run */
function whenIdle(run) {
  if (globalThis.requestIdleCallback) globalThis.requestIdleCallback(run);
  else setTimeout(run, 750);
}

/**
 * 先載某個場景要用的東西（不等、不顯示載入中）：晚載的程式與內容、圖、樣式表。那一包沒載到就算了，真的要進去時會再試。
 * @param {CtxCore} ctx @param {Sprites} sprites @param {string} sceneId
 */
function preloadScene(ctx, sprites, sceneId) {
  const assets = () => {
    void sprites.load?.(sceneSprites(ctx.content, sprites, sceneId));
  };
  void loadSceneStyles(sceneId, ['travel']);
  const chunk = ctx.chunks?.load(sceneId) ?? null;
  if (chunk) void chunk.then((ok) => { if (ok) assets(); });
  else assets();
}

/** @type {WeakMap<object, string>} 每個遊戲（ctx）已經排過閒置預載的場景 */
const preloadFor = new WeakMap();

/**
 * 瀏覽器閒下來時先載主線下一間的圖與樣式表，走過去就不用等。到了新場景（開始遊戲、換完場景）呼叫一次。
 * @param {CtxCore} ctx
 */
export function preloadNextRoom(ctx) {
  const sprites = ctx.sprites;
  if (!sprites?.load) return;
  const from = ctx.game.sceneId;
  const next = nextRoom(ctx.content, from);
  if (!next || preloadFor.get(ctx) === from) return;
  preloadFor.set(ctx, from);
  whenIdle(() => {
    preloadFor.delete(ctx);
    if (ctx.game.sceneId !== from || ctx.sprites !== sprites || !ctx.running) return;
    preloadScene(ctx, sprites, next);
  });
}

/** @type {WeakMap<object, Set<string>>} 每個遊戲（ctx）已經排過「看到門就先載」的場景 */
const doorPreloads = new WeakMap();

/**
 * 場景裡看得到一扇門，通往程式與內容還沒載的場景（祭典廣場的後台門 → 開發者的小房間）：瀏覽器閒下來時先載，走進去就不用等。
 * 看得到的物件重算時呼叫（game.js 的 refreshObjects：進場景、門剛露出來）。那種場景都載好之後這裡什麼都不做。
 * @param {CtxCore} ctx
 */
export function preloadDoorScenes(ctx) {
  const chunks = ctx.chunks;
  if (!chunks?.anyWaiting()) return;
  for (const obj of ctx.visible) {
    const to = obj.door?.to;
    if (!to || !chunks.waiting(to)) continue;
    let queued = doorPreloads.get(ctx);
    if (!queued) doorPreloads.set(ctx, queued = new Set());
    if (queued.has(to)) continue;
    queued.add(to);
    const from = ctx.game.sceneId;
    whenIdle(() => {
      queued.delete(to);
      const sprites = ctx.sprites;
      if (ctx.game.sceneId !== from || !ctx.running || !sprites) return;
      preloadScene(ctx, sprites, to);
    });
  }
}

/** createGame 在 hud 之後建它。 @param {CtxCore & HudApi} ctx @returns {TravelApi} */
export function createTravel(ctx) {
  const { game } = ctx;
  /** @type {{ at: number, pos: [number, number] } | null} */
  let arrival = null;

  /** 等圖等得久：提示條顯示「載入中」，等完收掉（還是這一則才收）。 */
  function showLoading() {
    const text = ctx.t('ui.loading');
    const toast = globalThis.document?.getElementById('toast');
    const show = () => ctx.showToast(text);
    show();
    const again = setInterval(show, 2500); // 提示條自己會收起來，還在等就再顯示
    return () => {
      clearInterval(again);
      if (toast && toast.textContent === text) toast.hidden = true;
    };
  }

  /**
   * 走到另一個場景。過場期間拿著一把 busy 鎖（不能走、不能調查）。
   * 哪一步出錯都只印到主控台：一定換過去、放開 busy，回傳的 Promise 不會 reject（呼叫端不用 await 也不用 .catch）。
   * 唯一不換過去的情形：目的地是進去前才載程式與內容的場景，而且沒載到；這時留在原地、提示載入失敗，then 不會呼叫。
   * @param {string} sceneId @param {[number, number]} pos 抵達點 @param {() => void} [then] 過場完再做
   */
  async function travel(sceneId, pos, then) {
    if (ctx.busy) return;
    if (ctx.features.claim('leaveScene', { sceneId: game.sceneId, to: sceneId })) return; // 有模組不讓走：留在原地
    const release = ctx.acquireBusy('travel');
    const from = game.sceneId;
    let swapped = false;
    /** 目的地的程式或內容沒載到：不換過去，留在原地 */
    let stay = false;
    // 只換一次；換的途中出錯也算換過了（不再重試），錯誤印出來，不往外丟，過場的淡入照樣做完
    const swap = () => {
      if (swapped) return;
      swapped = true;
      try {
        ctx.features.emit('onLeaveScene', { sceneId: from, to: sceneId });
        ctx.setScene(sceneId, pos, 'travel');
        ctx.persist();
      } catch (error) {
        console.error(error);
      }
    };
    try {
      // 目的地的圖與樣式表還沒到齊就先等（閒置時通常已經載好）：角色留在原地，等到了才開始過場，不會走進半空的房間
      const assets = loadSceneAssets(ctx.content, ctx.sprites, sceneId, { styles: ['travel'], chunks: ctx.chunks, onSlow: showLoading });
      if (assets && !(await assets)) {
        // 進去前才載的程式或內容沒到（原因已經印過）：留在原地、說一聲，再走一次門會重新載
        stay = true;
        ctx.showToast(ctx.t('ui.loadFailed'));
        return;
      }
      prepareArrival(ctx, sceneId);
      /** @type {TransitionInfo} */
      const info = { from, to: sceneId, pos: [...pos], swap };
      await (ctx.features.takeover('transition', info) ?? fadeTransition(ctx, info));
    } catch (error) {
      console.error(error);
      document.getElementById('fade')?.classList.remove('is-on'); // 預設過場在淡出時出錯：別讓畫面停在全黑
    } finally {
      if (!stay) swap(); // 過場模組忘了呼叫（或出錯）時，照樣換過去
      release();
    }
    try {
      const at = game.player?.pos;
      arrival = at ? { at: performance.now(), pos: [at[0], at[1]] } : null;
      then?.();
      maybeEnterLines();
      preloadNextRoom(ctx);
    } catch (error) {
      console.error(error);
    }
  }

  /** 第一次走進有 enterLines 的場景（後巷）說一段話。 */
  function maybeEnterLines() {
    const { id, lines } = ctx.features.pipe('enterDialogue', { id: '__enter', lines: game.scene.enterLines ?? [] });
    const key = inspectKey(game.sceneId, id);
    if (!lines?.length || game.inspected.has(key) || ctx.dialog.open) return;
    game.inspected.add(key);
    ctx.persist();
    ctx.dialog.show({ speaker: ctx.t(game.scene.name), portrait: null, lines: lines.map((/** @type {string} */ k) => ctx.t(k)) }, performance.now());
  }

  return {
    travel,
    maybeEnterLines,
    arrivalGuarded: (now = performance.now()) => Boolean(game.player) && arrivalGuarded(arrival, now, game.player.pos),
  };
}
