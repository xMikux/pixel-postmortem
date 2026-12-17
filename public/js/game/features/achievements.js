// @ts-check
// 功能模組：成就（最小版）。清單在 content/shared/data/achievements.json，解開的記在存檔的 ext.achievements（{ 成就 id: 解開的時間 }）。
// 「從頭開始」會清掉 ext，所以另外抄一份到 localStorage 的 pixel-postmortem-keep（計數石的次數也放這裡），開始遊戲時再併回 ext。
// 別的模組要解開成就：import { unlock } from './achievements.js'; unlock(ctx, 'walls');
// 防守房間（defend）放在 ext.defend 的資料，這裡也會自己讀（用 game/defense-progress.js）：試過的組合（20 種都試過）、三道牆蓋完。
// 面板：最上面是別的模組宣告的區塊（defineFeature 的 achievementPanel.sections，收集進度）；成就照章節分組，沒 room 的放「跨關」；
// 沒解開的顯示 room 當線索、有宣告進度（achievementPanel.progress）的顯示進度條；dragon: true 的收進小龍區塊，一般玩家的總數不算它們。
/** @import { Content, Ctx, SceneObject } from '../../../../types/ctx' */
/** @import { Achievement, AchievementPanelDecl, AchievementProgress, Feature } from '../../../../types/feature' */
import { defineFeature } from '../registry.js';
import { $, el, whenStyled } from '../../engine/dom.js';
import { isObject } from '../../engine/util.js';
import { browserStorage, probeSave, warnSaveOnce } from '../save.js';
import { DRAGON_KIND, playerKind } from '../progress.js';
import { ensureToast, hideAchToast, iconNode, platinumDue, showAchToast } from './achicons.js';
import { defenseUnlocks, EXT_ID as DEFENSE_EXT } from '../defense-progress.js';

const ACH_ID = 'achievements';
export const KEEP_KEY = 'pixel-postmortem-keep';
/** 六選三的組合數（content.plaza.combos 沒寫時）。 */
const COMBO_COUNT = 20;
const AUTO_CHECK_MS = 1000;
const TOAST_GAP_MS = 2200;

// ── 本機的「留著」資料（不跟著從頭開始清掉） ──
// 解析過的那一份放在記憶體（keepCache）：每秒的成就、特技、收集檢查，後台門、管理員台詞、成就面板都要看它，
// 不用每次都 getItem 再 JSON.parse。它只有兩種時候會變，兩種都更新記憶體這一份：
// - 這個分頁自己寫（writeKeep）；
// - 別的分頁寫（window 的 storage 事件）。
// 要寫、要解開新成就的時候照樣先重新讀一次 storage（refreshKeep），不拿記憶體裡可能慢一步的那份去蓋別的分頁剛寫的。

/** @type {{ storage: Storage, value: Record<string, unknown> } | null} */
let keepCache = null;
/** 記憶體那一份每換一次就加一（輪詢用來判斷「本機那份有沒有變」）。 */
let keepRev = 0;
/** @type {EventTarget | null} 已經接了 storage 事件的對象（瀏覽器的 window） */
let keepWatched = null;

/** @param {string | null | undefined} raw @returns {Record<string, unknown>} */
function decodeKeep(raw) {
  try {
    const value = raw ? JSON.parse(raw) : {};
    return isObject(value) ? value : {};
  } catch {
    return {};
  }
}

/** @param {Storage} storage @param {Record<string, unknown>} value */
function cacheKeep(storage, value) {
  keepCache = { storage, value };
  keepRev += 1;
  watchKeep();
}

/**
 * 別的分頁改了本機那份（或清掉整個 storage）：重新讀進記憶體。
 * storage 事件只會在「別的」分頁寫的時候收到，自己寫的由 writeKeep 更新。
 */
function watchKeep() {
  const target = /** @type {EventTarget | undefined} */ (/** @type {unknown} */ (globalThis));
  if (keepWatched === target || typeof target?.addEventListener !== 'function') return;
  keepWatched = target;
  target.addEventListener('storage', (event) => {
    const e = /** @type {StorageEvent} */ (event);
    if (!keepCache || (e.key !== null && e.key !== KEEP_KEY)) return;
    if (e.storageArea && e.storageArea !== keepCache.storage) return;
    refreshKeep(keepCache.storage);
  });
}

/**
 * 從 storage 重新讀一次，換掉記憶體那一份。讀不到（getItem 丟錯）就當作空的，而且不記下來，下次再讀。
 * @param {Storage | null | undefined} storage @returns {Record<string, unknown>}
 */
function refreshKeep(storage) {
  if (!storage) return {};
  let raw;
  try {
    raw = storage.getItem(KEEP_KEY);
  } catch {
    if (keepCache?.storage === storage) keepCache = null;
    keepRev += 1;
    return {};
  }
  const value = decodeKeep(raw);
  cacheKeep(storage, value);
  return value;
}

/**
 * 本機那份（解析過的）。同一個 storage 第二次以後直接拿記憶體裡的，不碰 storage。回傳的物件是共用的，不要改它。
 * @param {Storage | null | undefined} storage @returns {Record<string, unknown>}
 */
export function readKeep(storage) {
  if (!storage) return {};
  return keepCache?.storage === storage ? keepCache.value : refreshKeep(storage);
}

/** 丟掉記憶體那一份，下次讀的時候重新從 storage 拿（測試直接改 storage 之後用）。 */
export function resetKeepCache() {
  keepCache = null;
  keepRev += 1;
}

/**
 * 併進去再寫回；寫不進去（無痕、被擋）回傳 false。
 * 寫之前走主存檔的即時版本守門（save.js 的 probeSave）：同一個 storage 的主存檔是比這個程式新的版本
 * （別的分頁用新版程式寫的），或這次讀不到版本，就不寫，免得舊分頁用它認得的那幾個成就蓋掉新版的備份。
 * 併的對象是這一刻重新從 storage 讀的（不是記憶體那一份）；寫成功之後記憶體那一份換成剛寫進去的。
 * @param {Storage | null | undefined} storage @param {Record<string, unknown>} patch
 */
export function writeKeep(storage, patch) {
  try {
    if (!storage || probeSave(storage) !== 'ok') return false;
    const text = JSON.stringify({ ...refreshKeep(storage), ...patch });
    storage.setItem(KEEP_KEY, text);
    cacheKeep(storage, decodeKeep(text));
    return true;
  } catch (error) {
    warnSaveOnce('keep', error);
    return false;
  }
}

/** @param {Ctx} ctx @returns {Storage | null} 測試可以在 ctx.keepStorage 放假的 */
export function keepStorage(ctx) {
  return ctx?.keepStorage !== undefined ? ctx.keepStorage : browserStorage();
}

/**
 * 遊戲裡寫本機那份（成就、計數石）一律走這裡：先問主存檔的 store（ctx.saveWritable，看到新版就轉唯讀並提示），
 * 再交給 writeKeep（它自己也看一次同一個 storage 的版本）。
 * @param {Ctx} ctx @param {Record<string, unknown>} patch
 */
export function keepWrite(ctx, patch) {
  if (typeof ctx?.saveWritable === 'function' && !ctx.saveWritable()) return false;
  return writeKeep(keepStorage(ctx), patch);
}

/**
 * 輪詢用的「有沒有變」。每秒的成就、特技、收集檢查都是只看存檔、調查旗標、證據卡與本機那份的計算：
 * 上一次看過之後這四樣都沒變，結果就一樣，不用重算，也不用把已經解開的再丟進 unlock 一次。
 * 怎麼知道沒變：
 * - 存檔：每次寫存檔都換一個新的存檔物件（setSave 的呼叫端都是展開一份新的），所以比物件是不是同一個；
 * - 調查旗標：還沒存檔的新旗標看數量（唯一會拿掉旗標的 festival.js 的 finish 緊接著就存檔）；
 * - 證據卡：換了陣列或變長；
 * - 本機那份：記憶體那一份每換一次，keepRev 就加一。
 * 第一次問、reset 之後第一次問，一律算有變。
 */
export function createSaveWatch() {
  /** @type {unknown[] | null} */
  let seen = null;
  return {
    /** @param {Ctx} ctx @returns {boolean} 有變；回傳 true 的同時記下現在的樣子 */
    changed(ctx) {
      const game = ctx.game;
      const now = [ctx.getSave?.(), game?.inspected, game?.inspected?.size, game?.cards, game?.cards?.length, keepRev];
      if (seen && now.every((value, i) => value === /** @type {unknown[]} */ (seen)[i])) return false;
      seen = now;
      return true;
    },
    reset() { seen = null; },
  };
}

// ── 解開的清單（純函式） ──

/**
 * 只留認得的成就 id 與正的時間。
 * @param {unknown} raw @param {Iterable<string>} [known] 不給就不檢查 id
 * @returns {Record<string, number>}
 */
export function cleanUnlocked(raw, known) {
  if (!isObject(raw)) return {};
  const ids = known ? new Set(known) : null;
  /** @type {Record<string, number>} */
  const out = {};
  for (const [id, at] of Object.entries(/** @type {Record<string, unknown>} */ (raw))) {
    if (ids && !ids.has(id)) continue;
    if (typeof at === 'number' && Number.isFinite(at) && at > 0) out[id] = at;
  }
  return out;
}

/** 兩份併起來，同一個成就留比較早的時間。 @param {Record<string, number>} a @param {Record<string, number>} b */
export function mergeUnlocked(a, b) {
  const out = { ...a };
  for (const [id, at] of Object.entries(b)) out[id] = id in out ? Math.min(out[id], at) : at;
  return out;
}

/**
 * 解開一個：不認得或已經解開就不變。
 * @param {Record<string, number>} unlocked @param {string} id @param {Iterable<string>} known @param {number} at
 */
export function addUnlock(unlocked, id, known, at) {
  if (!new Set(known).has(id) || id in unlocked) return { unlocked, added: false };
  return { unlocked: { ...unlocked, [id]: at }, added: true };
}

// ── 防守房間的資料（ext.defend）：怎麼讀（含舊欄位）在 game/defense-progress.js，防守房間、神域、收集頁也讀那裡 ──

/**
 * 看存檔就知道該解開的成就（防守房間的）。
 * @param {{ ext?: Record<string, unknown> }} save @param {Content['defense'] | undefined} defense 內容檔的 content.defense
 * @param {number} [combos] 要試過幾種組合才算全部
 * @returns {string[]}
 */
export function autoUnlocks(save, defense, combos = COMBO_COUNT) {
  return defenseUnlocks(defense, save?.ext?.[DEFENSE_EXT], combos);
}

// ── 給別的模組用 ──

/** @param {Ctx} ctx */
const knownIds = (ctx) => (ctx.content?.achievements ?? []).map((a) => a.id);

/** 目前解開的（存檔與本機那份併起來）。 @param {Ctx} ctx @returns {Record<string, number>} */
export function unlockedOf(ctx) {
  const known = knownIds(ctx);
  return mergeUnlocked(cleanUnlocked(ctx.featureData?.(ACH_ID), known), cleanUnlocked(readKeep(keepStorage(ctx)).achievements, known));
}

/** @type {{ text: string, def: Achievement | undefined }[]} */
const toastQueue = [];
let toastBusy = false;
/** @type {ReturnType<typeof setTimeout> | undefined} 提示被擋住時，下一次回頭看的計時 */
let toastRetry;
/** @type {ReturnType<typeof setTimeout> | undefined} 一個提示出來後，等多久再放下一個 */
let toastGap;
/** 被面板擋住（或遊戲沒在跑）：不用計時器輪詢，等 tick 看到面板關了再放（分頁在背景時迴圈停著，也就不會試）。 */
let toastWaiting = false;
/** 被面板以外的東西擋住時每隔多久回頭看一次（毫秒）：提示條、橫幅、過場都只有幾秒。 */
export const TOAST_RETRY_MS = 250;
/** 真的有畫面時，解開後先等一下再看有沒有擋著：同一個動作裡後面才跳的別的提示（找到彩蛋）要來得及先出現。 */
const TOAST_SETTLE_MS = 60;

// ── 別的模組在 defineFeature 宣告的 achievementPanel：進度、線索、藏起來的規則、面板上的區塊、擋提示的規則 ──

/**
 * @typedef {{
 *   progress: Map<string, NonNullable<AchievementPanelDecl['progress']>[string]>,
 *   clues: Map<string, NonNullable<AchievementPanelDecl['clues']>[string]>,
 *   hidden: NonNullable<AchievementPanelDecl['hidden']>[number][],
 *   sections: NonNullable<AchievementPanelDecl['sections']>[number][],
 *   toastBlockers: NonNullable<AchievementPanelDecl['toastBlockers']>[number][],
 * }} PanelParts
 */
/** @type {PanelParts} */
const NO_PARTS = Object.freeze({ progress: new Map(), clues: new Map(), hidden: [], sections: [], toastBlockers: [] });
/** @type {WeakMap<readonly Feature[], PanelParts>} 每份模組清單收一次（晚載的模組換上時清單會換一個新的） */
const partsCache = new WeakMap();

/**
 * 所有模組的 achievementPanel，照呼叫順序收在一起：進度與線索以成就 id 為鍵，排在後面的模組蓋過前面的；
 * 藏起來的規則、區塊、擋提示的規則照順序排，同一個函式不重複。沒有模組清單（測試的假 ctx）就什麼都沒有。
 * @param {Ctx} ctx @returns {PanelParts}
 */
function panelParts(ctx) {
  const list = ctx.features?.list;
  if (!list) return NO_PARTS;
  let parts = partsCache.get(list);
  if (parts) return parts;
  parts = { progress: new Map(), clues: new Map(), hidden: [], sections: [], toastBlockers: [] };
  for (const feature of list) {
    const decl = feature.achievementPanel;
    if (!decl) continue;
    for (const [id, fn] of Object.entries(decl.progress ?? {})) parts.progress.set(id, fn);
    for (const [id, fn] of Object.entries(decl.clues ?? {})) parts.clues.set(id, fn);
    for (const fn of decl.hidden ?? []) if (!parts.hidden.includes(fn)) parts.hidden.push(fn);
    for (const fn of decl.sections ?? []) if (!parts.sections.includes(fn)) parts.sections.push(fn);
    for (const fn of decl.toastBlockers ?? []) if (!parts.toastBlockers.includes(fn)) parts.toastBlockers.push(fn);
  }
  partsCache.set(list, parts);
  return parts;
}
/**
 * 畫面上這些元素顯示著，成就提示就先等：核心的上方提示條（#toast，例如「祭典開始了！」）、
 * 找到彩蛋的右上提示（#egg-toast）、大字橫幅（#banner）、開場動畫（#intro）、走地圖過場（#travelmap）。
 * 成就提示跟它們都在畫面上方，疊在一起會蓋住字，所以排在它們後面。
 */
const BLOCKING_NODES = ['toast', 'egg-toast', 'banner', 'intro', 'travelmap'];

/** @param {string} id */
function nodeShown(id) {
  if (typeof globalThis.document?.getElementById !== 'function') return false;
  const node = document.getElementById(id);
  return Boolean(node) && !node?.hidden;
}

/**
 * 現在有什麼擋著、成就提示該先排隊；沒有就是 null。
 * - `stopped`：遊戲沒在跑（回標題的收尾途中才解開的，例如被直接收掉的面板在離開時解開）。等下次進遊戲再出來。
 * - `sheet`：面板開著（卡片、背包、地圖、選單、設定、圖鑑、謝幕、開發者房間的告示板與小遊戲…全部走 `ctx.sheet`）。
 * - `busy`：換場景的過場中（淡出淡入、走地圖）。
 * - 上面 BLOCKING_NODES 的其中一個正顯示著，或模組宣告的規則（achievementPanel.toastBlockers）說先等，
 *   例如祭典廣場：謝幕旗標剛記下，「祭典開始了！」要等 tick 才出現。
 * 底部的對話框不算：提示在畫面上方，對話框在下方，量過各種尺寸都不重疊。
 * @param {Ctx} ctx @returns {string | null}
 */
export function toastBlocker(ctx) {
  if (ctx.running === false) return 'stopped';
  if (ctx.sheet?.isOpen) return 'sheet';
  if (ctx.busy) return 'busy';
  const node = BLOCKING_NODES.find(nodeShown);
  if (node) return node;
  const custom = panelParts(ctx).toastBlockers.findIndex((fn) => {
    try {
      return fn(ctx) === true;
    } catch (err) {
      console.error('[achievements] toast blocker', err);
      return false;
    }
  });
  return custom >= 0 ? `custom-${custom}` : null;
}

/** 還在排隊、沒顯示的提示有幾個（測試用）。 */
export const pendingToasts = () => toastQueue.length;

/** 清掉排隊與計時（回標題時；測試也用）。 */
export function resetToasts() {
  toastQueue.length = 0;
  toastBusy = false;
  toastWaiting = false;
  clearTimeout(toastRetry);
  toastRetry = undefined;
  clearTimeout(toastGap);
  toastGap = undefined;
}

/**
 * 把排隊的提示一個一個放出來。有東西擋著就不丟、只是晚點再看（解鎖與存檔的時間點不變，只延後「顯示」）：
 * 面板開著、遊戲沒在跑就等 tick 看到面板關了（resumeToasts）；其他短暫的東西每 TOAST_RETRY_MS 回頭看一次。
 * @param {Ctx} ctx
 */
function pump(ctx) {
  if (toastBusy || !toastQueue.length) return;
  const blocker = toastBlocker(ctx);
  if (blocker) {
    clearTimeout(toastRetry);
    toastRetry = undefined;
    if (blocker === 'sheet' || blocker === 'stopped') toastWaiting = true;
    else toastRetry = setTimeout(() => { toastRetry = undefined; pump(ctx); }, TOAST_RETRY_MS);
    return;
  }
  toastWaiting = false;
  const item = toastQueue.shift();
  if (!item) return;
  toastBusy = true;
  showAchToast(ctx, item.def, item.text);
  toastGap = setTimeout(() => {
    toastGap = undefined;
    toastBusy = false;
    pump(ctx);
  }, TOAST_GAP_MS);
}

/** 每一幀（tick）：等面板關掉的提示，面板一關就放出來。 @param {Ctx} ctx */
function resumeToasts(ctx) {
  if (!toastWaiting || ctx.sheet?.isOpen || ctx.running === false) return;
  toastWaiting = false;
  pump(ctx);
}

/**
 * 一次解開好幾個時，提示一個一個出來。提示帶方形成就圖（achicons.js 的 showAchToast）；
 * 沒有提示元素（測試）時退回核心的 showToast，只有字。面板開著等擋住畫面的東西（toastBlocker）還在時先排隊。
 * @param {Ctx} ctx @param {string} text @param {Achievement} [def] 成就條目
 */
function announce(ctx, text, def) {
  if (typeof ctx.showToast !== 'function') return;
  toastQueue.push({ text, def });
  if (typeof globalThis.document?.getElementById !== 'function') {
    pump(ctx);
    return;
  }
  if (!toastBusy && !toastWaiting && toastRetry === undefined) toastRetry = setTimeout(() => { toastRetry = undefined; pump(ctx); }, TOAST_SETTLE_MS);
}

/**
 * 白金：其他每一個成就（含小龍專屬）都解開了就解開。條件從清單算，之後新增的成就自動算進去；
 * 解開其他成就時、開始遊戲時、每秒的檢查都會看一次，所以舊存檔也會補發。
 * @param {Ctx} ctx
 */
export function checkPlatinum(ctx) {
  const list = ctx.content?.achievements ?? [];
  for (const id of platinumDue(list, unlockedOf(ctx))) unlock(ctx, id);
}

/** @typedef {{ added: string[], unlocked: Record<string, number> }} StagedUnlocks */

/**
 * 先算好要解開哪些（不寫存檔、不跳提示）：unlocked 是解開之後的整份清單，要寫進 ext.achievements。
 * 不認得或已經解開的不算。
 * @param {Ctx} ctx @param {(string | null | undefined)[]} ids @param {number} [at]
 * @returns {StagedUnlocks}
 */
function stageUnlocks(ctx, ids, at = Date.now()) {
  const known = knownIds(ctx);
  const stage = () => {
    let unlocked = unlockedOf(ctx);
    /** @type {string[]} */
    const added = [];
    for (const id of ids) {
      if (!id) continue;
      const res = addUnlock(unlocked, id, known, at);
      if (!res.added) continue;
      unlocked = res.unlocked;
      added.push(id);
    }
    return { added, unlocked };
  };
  // 先照記憶體那一份算：都已經解開（或不認得）就到此為止，不碰 storage（每秒的檢查幾乎都走這裡）。
  const staged = stage();
  if (!staged.added.length) return staged;
  // 有新的要解開：重新讀一次本機那份再算。別的分頁可能剛解開同一個，而 storage 事件還沒送到這個分頁。
  refreshKeep(keepStorage(ctx));
  return stage();
}

/**
 * 解開的已經寫進主存檔之後：抄到本機那份、記事件、跳提示，再看白金。
 * @param {Ctx} ctx @param {StagedUnlocks} staged
 */
function commitUnlocks(ctx, staged) {
  if (!staged.added.length) return;
  refreshKeep(keepStorage(ctx)); // 要寫本機那份了：拿 storage 裡現在的來併，不拿記憶體裡可能慢一步的
  const unlocked = mergeUnlocked(unlockedOf(ctx), staged.unlocked);
  keepWrite(ctx, { achievements: unlocked });
  const list = ctx.content?.achievements ?? [];
  let platinumOnly = true;
  for (const [i, id] of staged.added.entries()) {
    const def = list.find((a) => a.id === id); // 只有 achievements 裡有的 id 會加成功（knownIds）
    if (!def) continue;
    if (!def.platinum) platinumOnly = false;
    ctx.track?.('achievement_unlocked', { id, ach: Object.keys(unlocked).length - (staged.added.length - 1 - i) });
    announce(ctx, ctx.t('ach.toast', { name: ctx.t(def.title) }), def);
  }
  if (!platinumOnly) checkPlatinum(ctx);
}

/**
 * 解開一個成就：存進 ext.achievements 與本機那份，跳提示。不認得或已經解開回傳 false。
 * @param {Ctx} ctx @param {string} id @param {number} [at]
 */
export function unlock(ctx, id, at = Date.now()) {
  const staged = stageUnlocks(ctx, [id], at);
  if (!staged.added.length) return false;
  ctx.setFeatureData(ACH_ID, staged.unlocked);
  commitUnlocks(ctx, staged);
  return true;
}

/** @type {StagedUnlocks[]} 主存檔沒寫成功、還沒抄到本機與跳提示的解鎖（persistWithUnlocks） */
const deferred = [];

/**
 * 存檔（ctx.persist）時把同一個動作解開的成就一起寫進同一筆主存檔：
 * 例如找到第 37 個彩蛋，彩蛋、位置、旗標與稱號成就是同一次寫入，不會只存到成就、沒存到觸發它的彩蛋。
 * 主存檔寫成功之後才抄到本機那份與跳提示；沒寫成功就先記著，之後每秒的檢查（tick）再存一次，成功了才補上。
 * @param {Ctx} ctx @param {Record<string, unknown>} ext 這次動作改到的功能模組資料（同 ctx.persist）
 * @param {(string | null | undefined)[]} ids 這次要解開的成就
 * @returns {boolean} ctx.persist 的結果
 */
export function persistWithUnlocks(ctx, ext, ids) {
  /** @type {StagedUnlocks} */
  let staged = { added: [], unlocked: {} };
  try {
    staged = stageUnlocks(ctx, ids);
  } catch (error) {
    console.error('[achievements] 成就解鎖失敗', error);
  }
  const ok = ctx.persist(staged.added.length ? { ...ext, [ACH_ID]: staged.unlocked } : ext);
  if (staged.added.length) {
    if (ok) commitUnlocks(ctx, staged);
    else deferred.push(staged);
  }
  return ok;
}

/** 還沒補上的解鎖有幾批（測試用）。 */
export const deferredUnlocks = () => deferred.length;

/** 再存一次；成功了就把記著的解鎖抄到本機、跳提示。 @param {Ctx} ctx */
function retryDeferred(ctx) {
  if (!deferred.length || typeof ctx.persist !== 'function' || !ctx.persist()) return;
  for (const staged of deferred.splice(0)) commitUnlocks(ctx, staged);
}

// ── 進度與面板上的區塊：別的模組宣告（achievementPanel），面板打開時才算 ──

/** @typedef {AchievementProgress} Progress */

/**
 * 現在要顯示的成就（扣掉宣告為藏起來的；規則丟錯就當作不藏）。例如還沒進過開發者的小房間時，房間裡的成就整個藏起來。
 * @param {Ctx} ctx @param {Achievement[]} list
 */
export function visibleAchievements(ctx, list) {
  const hiders = panelParts(ctx).hidden;
  return list.filter((a) => !hiders.some((fn) => {
    try {
      return fn(ctx, a) === true;
    } catch (err) {
      console.error(`[achievements] hidden ${a?.id}`, err);
      return false;
    }
  }));
}

/** 宣告的線索；沒有或出錯就是 null。 @param {Ctx} ctx @param {string} id */
export function customClue(ctx, id) {
  const fn = panelParts(ctx).clues.get(id);
  if (!fn) return null;
  try {
    const text = fn(ctx);
    return typeof text === 'string' && text ? text : null;
  } catch (err) {
    console.error(`[achievements] clue ${id}`, err);
    return null;
  }
}

/** 某個成就現在的進度；沒宣告、算錯或不合理就是 null。 @param {Ctx} ctx @param {string} id @returns {Progress | null} */
export function progressOf(ctx, id) {
  const fn = panelParts(ctx).progress.get(id);
  if (!fn) return null;
  try {
    const p = fn(ctx);
    if (!p || !Number.isFinite(p.n) || !Number.isFinite(p.total) || p.total <= 0) return null;
    return { n: Math.max(0, Math.min(p.n, p.total)), total: p.total };
  } catch (err) {
    console.error(`[achievements] progress ${id}`, err);
    return null;
  }
}

/**
 * 一般與小龍專屬分開數：一般玩家的「n / total」不算 dragon: true 的。
 * @param {Pick<Achievement, 'id' | 'dragon' | 'platinum'>[]} list @param {Record<string, number>} unlocked
 */
export function achievementCounts(list, unlocked) {
  // 白金不算進一般的「n / total」：它要連小龍專屬一起解開，一般玩家拿不到，不該讓總數永遠差一個
  const general = list.filter((a) => !a.dragon && !a.platinum);
  const dragon = list.filter((a) => a.dragon);
  const got = (/** @type {typeof list} */ l) => l.filter((a) => a.id in unlocked).length;
  return { n: got(general), total: general.length, dragonN: got(dragon), dragonTotal: dragon.length };
}

/** 細長的進度條。 @param {number} n @param {number} total */
export function progressBar(n, total) {
  const bar = el('span', 'col-bar');
  bar.setAttribute('aria-hidden', 'true');
  const fill = el('span', 'col-bar-fill');
  fill.style.width = `${Math.round((100 * Math.min(n, total)) / Math.max(1, total))}%`;
  bar.append(fill);
  return bar;
}

/** 沒有 room 的成就（跨關）放的組。 */
export const CROSS = 'cross';

/**
 * 面板的分組：照地圖的章節（序章、第一章、間奏、第二章、事後、尾聲），沒有 room 的放「跨關」。組裡照清單順序。
 * @template {{ room?: string }} T
 * @param {Content} content @param {T[]} list
 * @returns {{ id: string, items: T[] }[]}
 */
export function achievementGroups(content, list) {
  /** @type {Map<string, string>} 場景 → 章節 */
  const chapterOf = new Map();
  const start = content.start?.scene;
  if (start) chapterOf.set(start, 'prologue');
  for (const e of content.flow ?? []) if (!chapterOf.has(e.room)) chapterOf.set(e.room, e.chapter);
  for (const id of Object.keys(content.scenes ?? {})) if (!chapterOf.has(id)) chapterOf.set(id, 'epilogue');
  const order = [...new Set(chapterOf.values()), CROSS];
  /** @type {Map<string, T[]>} */
  const groups = new Map();
  for (const a of list) {
    const id = (typeof a.room === 'string' && chapterOf.get(a.room)) || CROSS;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)?.push(a);
  }
  return order.filter((id) => groups.has(id)).map((id) => ({ id, items: groups.get(id) ?? [] }));
}

/** 現在是不是小龍（看暱稱）。 @param {Ctx} ctx */
function dragonPlayer(ctx) {
  return playerKind(ctx.getSave?.() ?? {}) === DRAGON_KIND;
}

/**
 * 解開後顯示的說明：`body` 可以用 `{n}`、`{total}`（例如幕後花絮的件數），由登記的進度帶入，不寫死在字典裡。
 * @param {Ctx} ctx @param {{ id: string, body: string }} a
 */
export function achBody(ctx, a) {
  return ctx.t(a.body, progressOf(ctx, a.id) ?? undefined);
}

/**
 * 一個成就的格子。左邊是方形成就圖（achicons.js）：解開的彩色，沒解開的灰階＋變暗，標題是 ？？？ 的用問號圖。
 * 沒解開的：標題 ？？？；有登記進度就顯示進度條，有 room 就顯示房間當線索（不說在哪個位置）。
 * hide：一般玩家看小龍區塊，沒解開的只給 ？？？。group：面板的分組 id（框的底色）。
 * @param {Ctx} ctx @param {import('../../../../types/content').AchievementsData['achievements'][number]} a
 * @param {boolean} got @param {boolean} [hide] @param {string} [group]
 */
function achItem(ctx, a, got, hide = false, group = undefined) {
  const t = ctx.t;
  const box = el('article', `ach-item has-icon${got ? '' : ' is-locked'}`);
  box.dataset.ach = a.id;
  // 白金沒解開時也看得到標題與條件：說明它為什麼大部分人拿不到
  const reveal = !got && !hide && Boolean(a.platinum);
  box.append(iconNode(ctx, a, { got, reveal, group }));
  const text = el('div', 'ach-text');
  box.append(text);
  if (got) {
    text.append(el('h3', '', t(a.title)), el('p', '', achBody(ctx, a)));
    return box;
  }
  text.append(el('h3', '', reveal ? t(a.title) : t('ach.locked')));
  const progress = hide ? null : progressOf(ctx, a.id);
  if (progress) {
    const row = el('p', 'ach-progress', t('collection.progress', progress));
    text.append(row, progressBar(progress.n, progress.total));
    box.dataset.progress = `${progress.n}/${progress.total}`;
  } else if (hide) {
    text.append(el('p', '', t('ach.locked')));
  }
  if (hide) return box;
  const clue = customClue(ctx, a.id);
  if (clue) {
    text.append(el('p', 'ach-clue', clue));
    box.dataset.room = '*';
  } else {
    const scene = typeof a.room === 'string' ? ctx.content?.scenes?.[a.room] : null;
    text.append(el('p', 'ach-clue', t('collection.clue', { room: scene ? t(scene.name) : t('collection.anyRoom') })));
    box.dataset.room = scene ? a.room ?? '*' : '*';
  }
  if (a.once) text.append(el('p', 'ach-once', t('ach.once')));
  return box;
}

/**
 * 成就面板：最上面是白金，再來登記的區塊（收集進度）、一般的成就，最後是小龍專屬的區塊。
 * 一般玩家：小龍區塊摺起來、沒解開的只有 ？？？，上面的「n / total」不算它們。小龍玩家：區塊打開，每一條都有進度。
 * @param {Ctx} ctx
 */
export function openAchievements(ctx) {
  // 標題畫面也開得了這個面板，那時遊戲畫面的樣式表可能還沒載：到了才顯示（已經到了就馬上顯示）
  whenStyled(['game'], () => showAchievements(ctx));
}

/** @param {Ctx} ctx */
function showAchievements(ctx) {
  const t = ctx.t;
  const all = ctx.content?.achievements ?? [];
  const list = visibleAchievements(ctx, all);
  const unlocked = unlockedOf(ctx);
  const dragon = dragonPlayer(ctx);
  const counts = achievementCounts(list, unlocked);
  /** @type {HTMLElement[]} */
  const nodes = [el('p', 'sheet-note', t('ach.count', { n: counts.n, total: counts.total }))];
  for (const a of list.filter((x) => x.platinum)) {
    const box = el('section', 'ach-platinum');
    box.append(achItem(ctx, a, a.id in unlocked));
    nodes.push(box);
  }
  for (const fn of panelParts(ctx).sections) {
    try {
      const node = fn(ctx, { dragon });
      if (node) nodes.push(/** @type {HTMLElement} */ (node));
    } catch (err) {
      console.error('[achievements] section', err);
    }
  }
  for (const group of achievementGroups(ctx.content, list.filter((a) => !a.dragon && !a.platinum))) {
    const box = el('section', 'ach-group');
    box.dataset.group = group.id;
    const got = group.items.filter((a) => a.id in unlocked).length;
    const head = el('h3', 'ach-group-title', group.id === CROSS ? t('collection.group.cross') : t(`ui.chapter.${group.id}`));
    head.append(el('span', 'ach-group-count', `${got} / ${group.items.length}`));
    box.append(head, ...group.items.map((a) => achItem(ctx, a, a.id in unlocked, false, group.id)));
    nodes.push(box);
  }
  const special = list.filter((a) => a.dragon);
  if (special.length) {
    const box = el('details', `ach-dragon${dragon ? ' is-dragon' : ''}`);
    box.open = dragon;
    const summary = el('summary', '', t('collection.dragon.title'));
    if (dragon) summary.append(el('span', 'ach-dragon-count', t('collection.dragon.count', { n: counts.dragonN, total: counts.dragonTotal })));
    box.append(summary);
    for (const a of special) box.append(achItem(ctx, a, a.id in unlocked, !dragon));
    nodes.push(box);
  }
  ctx.sheet.showPanel({ kind: 'achievements', title: t('ach.title'), nodes, className: 'ach-list', buttons: [{ label: t('ui.close') }] });
}

const BUTTON_ID = 'btn-achievements';
let lastCheck = 0;
const watch = createSaveWatch();

export default defineFeature({
  id: ACH_ID,

  achievementPanel: {
    clues: { platinum: (c) => c.t('ach.platinum.clue') },
  },

  /** 標題畫面（選單）多一個「成就」按鈕。 @param {Ctx} ctx */
  init(ctx) {
    ensureToast();
    const about = $('btn-about');
    if (!about || $(BUTTON_ID)) return;
    const btn = el('button', 'plain-btn');
    btn.type = 'button';
    btn.id = BUTTON_ID;
    btn.textContent = ctx.t('ach.title');
    btn.addEventListener('click', () => openAchievements(ctx));
    about.before(btn);
  },

  /**
   * 遊戲中選單（panels.js）的第一顆：成就。
   * @param {Ctx} ctx @param {import('../../../../types/feature').MenuItem[]} items
   */
  menu(ctx, items) {
    return [{ id: ACH_ID, label: ctx.t('ach.title'), onClick: () => openAchievements(ctx) }, ...items];
  },

  /** 換語言時按鈕的字跟著換。 @param {Ctx} ctx */
  onRenderText(ctx) {
    const btn = $(BUTTON_ID);
    if (btn) btn.textContent = ctx.t('ach.title');
  },

  /** 從頭開始時 ext 被清掉了：把本機那份併回來。 @param {Ctx} ctx */
  onStart(ctx) {
    const merged = unlockedOf(ctx);
    if (Object.keys(merged).length) ctx.setFeatureData(ACH_ID, merged);
    lastCheck = 0;
    watch.reset();
    checkPlatinum(ctx); // 舊存檔：其他都解開了就補發白金
  },

  /** 回標題：排隊的提示、計時器、提示本身與它的位置監看都收掉，標題畫面上不會再跳。 */
  onStop() {
    resetToasts();
    hideAchToast();
  },

  /**
   * 面板關了就放出等著的提示；每秒看一次存檔，防守房間的成就自己解開（不用防守模組來呼叫）。
   * @param {Ctx} ctx @param {{ now: number }} info
   */
  tick(ctx, { now }) {
    resumeToasts(ctx);
    if (now - lastCheck < AUTO_CHECK_MS) return;
    lastCheck = now;
    retryDeferred(ctx);
    if (!watch.changed(ctx)) return; // 存檔與本機那份都沒變：上一次已經檢查過了
    for (const id of autoUnlocks(ctx.getSave(), ctx.content?.defense, ctx.content?.plaza?.combos ?? COMBO_COUNT)) unlock(ctx, id);
    checkPlatinum(ctx);
  },
});
