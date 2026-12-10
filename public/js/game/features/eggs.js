// @ts-check
// 功能模組：彩蛋與圖鑑。資料在 content/shared/data/eggs.json（content.eggs），文字在 i18n 的 eggs.*。
// - 進場景時把這個場景的彩蛋放進看得到的物件（objects 掛鉤）：大多是背景上看不見的點，每隔一陣子閃一下（twinkle）。
// - 有些彩蛋是別的場景檔裡已經有的物件（ref，例如後巷的郵筒、小龍的線索），調查過就算找到。
// - 到處亂跑的小蟲（runner）碰到或點到就抓到。
// - 找到的數量解鎖 23 樣可以舉在頭上的道具；找到 titleAt（37）種給稱號；全部找到（total 種）解開 achievementAll。
// - 看不見的彩蛋：畫面上不畫標籤，但走近時下方動作列顯示「好像有什麼」（focusLabel，hud.js 的動作列會用它）。
// - 減少動態效果時不閃：只有走到附近才顯示一個靜止的小星星（reducedHintPx）。
// - 小蟲：進場景後 graceMs 內碰到不算；出發的那一邊離玩家進場的位置太近就從另一邊出發。
// - 找到時的回饋（Task FX18，RV1 R2）：自己放的彩蛋說一句（對話框，說的就是圖鑑那一格的內文），右上角跳一個小提示「圖鑑 n / total」；
//   ref／旗標的彩蛋（郵筒、紙箱、小龍的線索）照它們自己的話，再跳同一個提示。只有拿到新道具或稱號時才開面板（三種都一樣）。
// - 圖鑑（Task FX18，RV1 R1、R4）：分頁「彩蛋」「道具」＋別的模組登記的分頁（registerBookPage，例如 collection.js 的「祭典獎品」），
//   最上面可以放登記的區塊（registerBookHeader，例如收集進度）。換道具只在這裡（背包不再有道具分頁）。
//   一般玩家的分母不算只有小龍拿得到的那一格（bookCount），那一格摺在「只有某位特別的旅人拿得到」裡；小龍玩家全部都算。
// 規則寫成純函式（下面 export 的），掛鉤只做接線；測試在 test/eggs.test.js、test/eggs-book.test.js。
/** @import { Content, Ctx, DrawView, Scene, SceneObject, Snapshot } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { el } from '../../engine/dom.js';
import { inspectKey } from '../save.js';
import { eggPulse, runnerAt, runnerLane } from '../../engine/motion.js';
import { dist } from '../../engine/geom.js';
import { toWorldPoint } from '../../engine/render.js';
import { roomUnlocked, DRAGON_KIND, playerKind } from '../progress.js';
import { unlock } from './achievements.js';

export const DATA_ID = 'eggs';
const OBJ_PREFIX = 'egg-';
const CSS_HREF = '/css/eggs.css';
/** 看不見的彩蛋在下方動作列的名字（不爆雷）。 */
export const HIDDEN_LABEL = 'eggs.spot.label';

// ── 純函式 ──

/** eggs.json 的內容。只在模組的掛鉤裡用（彩蛋模組在 eggs.json 載入時才有東西可做）。 @param {Content} content */
const eggsOf = (content) => /** @type {NonNullable<Content['eggs']>} */ (content.eggs);

/** @param {Content} content @returns {any[]} */
export function eggList(content) {
  return content.eggs?.list ?? [];
}

/** 彩蛋卡的標題與內文鍵。 @param {any} egg */
export function eggText(egg) {
  return { title: egg.title ?? `eggs.list.${egg.id}.title`, body: egg.body ?? `eggs.list.${egg.id}.body` };
}

/**
 * 某個場景要放進去的彩蛋物件（ref 與 runner 不用放：ref 是場景裡本來就有的物件）。
 * 沒有 sprite 的是看不見的點（透明的 egg-spot），不擋路、沒有標籤。
 * @param {Content} content @param {string} sceneId
 */
export function sceneEggObjects(content, sceneId) {
  if (!content.scenes?.[sceneId]) return [];
  const spot = content.eggs?.spot ?? 'egg-spot';
  return eggList(content)
    .filter((egg) => egg.scene === sceneId && !egg.ref && !egg.runner && !egg.flag)
    .map((egg) => ({
      id: `${OBJ_PREFIX}${egg.id}`,
      eggId: egg.id,
      sprite: egg.sprite ?? spot,
      x: egg.x,
      y: egg.y,
      label: egg.sprite ? (egg.label ?? '') : '',
      // 畫面上不畫標籤（會洩漏位置），下方動作列用這個名字
      focusLabel: egg.sprite ? (egg.label ?? HIDDEN_LABEL) : HIDDEN_LABEL,
      lines: [eggText(egg).body],
      hidden: !egg.sprite,
      hint: egg.hint ?? 'twinkle',
      solid: Boolean(egg.sprite),
      ...(egg.foot ? { foot: egg.foot } : {}),
    }));
}

/**
 * 存檔裡 ext.eggs 的資料：自己放的彩蛋找到了哪些（found）、舉著哪樣道具（hat）、拿過稱號沒（title）。
 * 型別不對的欄位用預設值，不丟掉整份。
 * @param {any} raw
 * @returns {{ found: string[], hat: string | null, title: boolean }}
 */
export function loadState(raw) {
  const data = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return {
    found: Array.isArray(data.found) ? [...new Set(data.found.filter((/** @type {unknown} */ id) => typeof id === 'string'))] : [],
    hat: typeof data.hat === 'string' ? data.hat : null,
    title: data.title === true,
  };
}

/**
 * 找到的彩蛋 id：自己記的（found）＋調查過的 ref 物件＋旗標（例如小龍第一次來的 dragon/arrived）。
 * @param {Content} content @param {{ found: string[] }} state @param {Set<string>} inspected
 * @returns {Set<string>}
 */
export function foundIds(content, state, inspected) {
  const own = new Set(state.found);
  const found = new Set();
  for (const egg of eggList(content)) {
    if (egg.ref ? inspected.has(inspectKey(egg.scene, egg.ref)) : egg.flag ? inspected.has(egg.flag) : own.has(egg.id)) {
      found.add(egg.id);
    }
  }
  return found;
}

/**
 * 數量：全部幾種（n），以及每個場景幾種（scenes，道具的「場景限定」用）。
 * @param {Content} content @param {Set<string>} found
 * @returns {{ n: number, scenes: Record<string, number> }}
 */
export function eggCounts(content, found) {
  const counts = { n: 0, scenes: /** @type {Record<string, number>} */ ({}) };
  for (const egg of eggList(content)) {
    if (!found.has(egg.id)) continue;
    counts.n += 1;
    if (egg.scene) counts.scenes[egg.scene] = (counts.scenes[egg.scene] ?? 0) + 1;
  }
  return counts;
}

/** 這樣道具還差幾個（0＝解鎖了）。 @param {{ at: number, scene?: string }} item @param {{ n: number, scenes: Record<string, number> }} counts */
export function itemMissing(item, counts) {
  const have = item.scene === undefined ? counts.n : counts.scenes[item.scene] ?? 0;
  return Math.max(0, item.at - have);
}

/** @param {Content} content @param {{ n: number, scenes: Record<string, number> }} counts */
export function unlockedItems(content, counts) {
  return (content.eggs?.items ?? []).filter((item) => itemMissing(item, counts) === 0);
}

/**
 * 從 before 變成 after 新解鎖的道具（內容順序）。
 * @param {Content} content @param {{ n: number, scenes: Record<string, number> }} before @param {{ n: number, scenes: Record<string, number> }} after
 */
export function newlyUnlocked(content, before, after) {
  const had = new Set(unlockedItems(content, before).map((item) => item.id));
  return unlockedItems(content, after).filter((item) => !had.has(item.id));
}

/** 新解鎖的道具裡要自動舉起來的那一樣：場景限定的優先，同類取最後一個。 @param {any[]} fresh */
export function pickNewHat(fresh) {
  const scene = fresh.filter((item) => item.scene !== undefined);
  return (scene.length ? scene : fresh).at(-1) ?? null;
}

/** 只有小龍拿得到的格子（第一次以小龍身分進來的 `dragon/arrived`）。成就 eggs-all 不算它們（Task FX9）。 @param {Content} content */
export function dragonOnlyIds(content) {
  return new Set(eggList(content).filter((/** @type {any} */ egg) => egg.flag === 'dragon/arrived').map((/** @type {any} */ egg) => egg.id));
}

/**
 * 全部找到了沒（成就 eggs-all）。傳找到的 id（Set／陣列）：小龍專屬的格子不算，一般玩家找齊其他格就算（Task FX9）。
 * 傳數字是舊的算法：圖鑑 total 格都有。
 * @param {Content} content @param {Iterable<string> | number} found
 */
export function foundAll(content, found) {
  const total = content.eggs?.total;
  if (typeof total !== 'number' || !Number.isFinite(total) || total <= 0) return false;
  if (typeof found === 'number') return found >= total;
  const only = dragonOnlyIds(content);
  let n = 0;
  for (const id of found) if (!only.has(id)) n += 1;
  return n >= total - only.size;
}

/**
 * 圖鑑上的數字（Task FX18，RV1 R1）：一般玩家不算只有小龍拿得到的格子（分母 58），小龍玩家全部都算（59）。
 * 分母從資料算（eggs.list 的格數），不看寫死的 eggs.total。
 * @param {Content} content @param {Iterable<string>} found @param {boolean} dragon
 * @returns {{ n: number, total: number }}
 */
export function bookCount(content, found, dragon) {
  const only = dragon ? new Set() : dragonOnlyIds(content);
  const ids = new Set(eggList(content).map((/** @type {any} */ egg) => egg.id));
  let n = 0;
  for (const id of new Set(found)) if (ids.has(id) && !only.has(id)) n += 1;
  return { n, total: ids.size - only.size };
}

/** 數量到了 titleAt（37）就有稱號。 @param {Content} content @param {number} n */
export function earnsTitle(content, n) {
  const at = content.eggs?.titleAt;
  return typeof at === 'number' && Number.isFinite(at) && n >= at;
}

/**
 * 舉在頭上的道具能不能舉：要是內容裡有、而且解鎖了的。不能就回傳 null。
 * @param {Content} content @param {string | null} hat @param {{ n: number, scenes: Record<string, number> }} counts
 */
export function wornItem(content, hat, counts) {
  if (!hat) return null;
  const item = (content.eggs?.items ?? []).find((it) => it.id === hat);
  return item && itemMissing(item, counts) === 0 ? item : null;
}

/**
 * 換道具：點已經舉著的＝收起來；點解鎖的＝舉起來；沒解鎖的不理。回傳新的 hat。
 * @param {Content} content @param {string | null} current @param {string} id @param {{ n: number, scenes: Record<string, number> }} counts
 */
export function toggleHat(content, current, id, counts) {
  if (current === id) return null;
  return wornItem(content, id, counts) ? id : current;
}

/**
 * 圖鑑的分組：照 eggs.scenes 的場景順序，再來是到處亂跑的、小龍的。每格有沒有找到、標題與內文鍵。
 * special：只有小龍拿得到的格子（一般玩家的圖鑑把它摺起來、不算進分母，Task FX18）。
 * @param {Content} content @param {Set<string>} found
 * @returns {{ id: string, scene: string | null, entries: { id: string, found: boolean, title: string, body: string, special: boolean }[] }[]}
 */
export function bookGroups(content, found) {
  const only = dragonOnlyIds(content);
  const order = [...(content.eggs?.scenes ?? [])];
  /** @type {Map<string, any[]>} */
  const groups = new Map();
  const groupOf = (/** @type {any} */ egg) => egg.group ?? egg.scene ?? 'other';
  for (const egg of eggList(content)) {
    const key = groupOf(egg);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)?.push(egg);
    if (!order.includes(key)) order.push(key);
  }
  return order.filter((key) => groups.has(key)).map((key) => ({
    id: key,
    scene: content.eggs?.scenes?.includes(key) ? key : null,
    entries: (groups.get(key) ?? []).map((egg) => ({ id: egg.id, found: found.has(egg.id), ...eggText(egg), special: only.has(egg.id) })),
  }));
}

/** 卡片標題去掉「彩蛋｜」這種前綴（小龍的卡有）。 @param {string} text */
export function bareTitle(text) {
  return text.replace(/^(彩蛋｜|Easter egg: )/, '');
}

/**
 * 沒找到的彩蛋這一幀要畫閃光的第幾毫秒（null＝不畫）。
 * 一般：沿用原版每 hintEveryMs 閃一下。減少動態效果：不閃、不動，只有玩家走到 reducedHintPx 以內才顯示靜止的第一格。
 * @param {Content} content @param {SceneObject} obj @param {number} now @param {boolean | undefined} reduced @param {number} distance 玩家到彩蛋的距離
 * @returns {number | null}
 */
export function hintFrame(content, obj, now, reduced, distance) {
  if (obj.hint === 'none') return null;
  if (!reduced) return eggPulse(content, obj, now, false);
  if (!content.eggs?.hintEveryMs) return null;
  return distance <= (content.eggs.reducedHintPx ?? 64) ? 0 : null;
}

/**
 * 亂跑的小蟲這一刻在哪（沿用原版 runnerAt）。出發的那一邊離玩家進場的位置（spawn）不到 runner.clearPx 時，
 * 整趟左右對調，從另一邊出發（兩邊都一樣近就不換）。
 * @param {Content} content @param {Scene} scene @param {string} sceneId @param {number} now @param {[number, number] | null} spawn
 * @returns {{ x: number, y: number, right: boolean, sprite?: string } | null}
 */
export function runnerFor(content, scene, sceneId, now, spawn) {
  const runner = runnerAt(content, scene, sceneId, now);
  const clearPx = content.eggs?.runner?.clearPx ?? 0;
  if (!runner || !spawn || !clearPx || !content.eggs?.runner?.everyMs) return runner;
  // 好幾個長方形的場景：用小蟲這一趟實際跑的那一條（motion.js 的 runnerLane，跟 runnerAt 同一個 key）
  const lane = runnerLane(scene.walk, `${sceneId}:${Math.floor(now / content.eggs.runner.everyMs)}`);
  if (!lane) return runner;
  const [left, , width] = lane;
  const from = /** @type {[number, number]} */ ([runner.right ? left : left + width, runner.y]);
  const other = /** @type {[number, number]} */ ([runner.right ? left + width : left, runner.y]);
  if (dist(from, spawn) >= clearPx || dist(other, spawn) <= dist(from, spawn)) return runner;
  return { ...runner, x: left + width - (runner.x - left), right: !runner.right };
}

/** 進場景後的保護時間過了沒（過了碰到小蟲才算抓到）。 @param {Content} content @param {number} now @param {number | null} enteredAt */
export function runnerArmed(content, now, enteredAt) {
  if (enteredAt === null) return false;
  return now - enteredAt >= (content.eggs?.runner?.graceMs ?? 0);
}

/** 點到或碰到亂跑的小蟲了沒。 @param {{ x: number, y: number } | null} runner @param {[number, number]} point @param {number} radius */
export function runnerHit(runner, point, radius) {
  if (!runner) return false;
  return Math.hypot(point[0] - runner.x, point[1] - runner.y) <= radius;
}

// ── 掛鉤 ──

/** 模組的執行狀態（每次進遊戲重設）。 */
const st = {
  state: loadState(undefined),
  /** @type {Set<string>} 已經通知過的（找到的）彩蛋，用來發現新找到的 ref */
  known: new Set(),
  inspectedSize: -1,
  /** 販賣機掉出來的罐子，舉到這個時間 */
  toyUntil: 0,
  /** @type {string | null} */
  toy: null,
  /** @type {(() => void)[]} 等對話框關掉再打開的面板 */
  pending: [],
  /** @type {{ x: number, y: number, right: boolean, sprite?: string } | null} */
  runner: null,
  /** @type {number | null} 進這個場景後的第一幀（小蟲的保護時間從這裡算） */
  enteredAt: null,
  /** @type {[number, number] | null} 玩家進場景的位置 */
  spawn: null,
};

/** @param {Ctx} ctx */
function found(ctx) {
  return foundIds(ctx.content, st.state, ctx.game.inspected);
}

/** @param {Ctx} ctx */
function saveState(ctx) {
  ctx.setFeatureData(DATA_ID, { found: st.state.found, hat: st.state.hat, ...(st.state.title ? { title: true } : {}) });
}

/**
 * 解開成就（achievements.js 的 unlock；成就清單裡還沒有這個 id 時什麼都不做，稱號照樣記在 ext.eggs.title）。
 * @param {Ctx} ctx @param {string | undefined} [id] 預設是 37 種的稱號成就（eggs.achievement）
 */
function unlockAchievement(ctx, id = ctx.content.eggs?.achievement) {
  if (!id) return;
  try {
    unlock(ctx, id);
  } catch (error) {
    console.error('[eggs] 成就解鎖失敗', error);
  }
}

/**
 * 找到彩蛋之後：存檔、解鎖道具（自動舉起最新的）、稱號。回傳要顯示的東西。
 * @param {Ctx} ctx @param {Set<string>} before 之前找到的
 */
function settle(ctx, before) {
  const { content } = ctx;
  const now = found(ctx);
  const countsBefore = eggCounts(content, before);
  const countsAfter = eggCounts(content, now);
  const fresh = newlyUnlocked(content, countsBefore, countsAfter);
  const hat = pickNewHat(fresh);
  if (hat) st.state.hat = hat.id;
  let title = false;
  if (!st.state.title && earnsTitle(content, countsAfter.n)) {
    st.state.title = true;
    title = true;
    unlockAchievement(ctx);
  }
  if (foundAll(content, now)) unlockAchievement(ctx, eggsOf(content).achievementAll);
  st.known = now;
  saveState(ctx);
  ctx.persist();
  if (ctx.track) {
    for (const id of now) if (!before.has(id)) ctx.track('egg_found', { id });
    if (hat) ctx.track('hat_raised', { id: hat.id });
  }
  return { counts: countsAfter, fresh, title };
}

/** 現在是不是小龍。 @param {Ctx} ctx */
function dragonNow(ctx) {
  return playerKind(ctx.getSave?.() ?? {}) === DRAGON_KIND;
}

/** 圖鑑上的 n / total（一般玩家 58、小龍 59）。 @param {Ctx} ctx @param {Set<string>} [have] */
function countOf(ctx, have = found(ctx)) {
  return bookCount(ctx.content, have, dragonNow(ctx));
}

/** 卡片標題（去掉「彩蛋｜」）。 @param {Ctx} ctx @param {any} egg */
function eggName(ctx, egg) {
  return bareTitle(ctx.t(eggText(egg).title));
}

const TOAST_ID = 'egg-toast';
const TOAST_MS = 3200;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let toastTimer;

/**
 * 右上角的小提示「找到彩蛋：○○（圖鑑 n / total）」（Task FX18）。跟核心中間上方的提示分開，不會互相蓋掉。
 * 沒有這個元素（測試、還沒 init）就用核心的 showToast。
 * @param {Ctx} ctx @param {string} text
 */
function eggToast(ctx, text) {
  const node = typeof document !== 'undefined' ? document.getElementById(TOAST_ID) : null;
  if (!node) {
    ctx.showToast?.(text);
    return;
  }
  node.textContent = text;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.hidden = true; }, TOAST_MS);
}

/** 找到的提示：名字用「、」接起來。 @param {Ctx} ctx @param {SceneObject[]} list 這次找到的彩蛋 @param {{ n: number, total: number }} count */
function foundText(ctx, list, count) {
  const { t } = ctx;
  return t('eggs.toastFound', { name: list.map((egg) => eggName(ctx, egg)).join(t('eggs.sep')), n: count.n, total: count.total });
}

/**
 * 拿到新道具或稱號時才開的面板（三種彩蛋都一樣）：哪個彩蛋（圖鑑 n / total）＋販賣機的罐子＋新道具列＋稱號。
 * @param {Ctx} ctx @param {SceneObject[]} list 這次找到的彩蛋 @param {{ count: { n: number, total: number }, fresh: any[], title: boolean, canFirst?: boolean }} info
 */
export function rewardNodes(ctx, list, { count, fresh, title, canFirst = false }) {
  const { t } = ctx;
  /** @type {Node[]} */
  const nodes = [el('p', 'sheet-note egg-new egg-found-line', t('eggs.newFound', {
    name: list.map((egg) => eggName(ctx, egg)).join(t('eggs.sep')), n: count.n, total: count.total,
  }))];
  nodes.push(...unlockNodes(ctx, fresh, title, canFirst));
  return nodes;
}

/** @param {Ctx} ctx @param {Node[]} nodes */
function showReward(ctx, nodes) {
  ctx.sheet.showPanel({ kind: 'egg', title: ctx.t('ui.eggTag'), nodes, className: 'egg-found', buttons: [{ label: ctx.t('ui.close') }] });
}

/**
 * 新道具與稱號的說明。
 * 新道具排成一個精簡的道具列（圖示＋名稱，自動舉起來的那一樣標「舉著」），只在最後說一次去哪裡換，
 * 不再每一樣都重複「拿到道具……已經舉在頭上了……」（試玩回饋第 12 項）。
 * @param {Ctx} ctx @param {any[]} fresh @param {boolean} title @param {boolean} [canFirst] 頭上先舉著販賣機的罐子
 */
function unlockNodes(ctx, fresh, title, canFirst = false) {
  const { t, content } = ctx;
  /** @type {Node[]} */
  const nodes = [];
  if (fresh.length) nodes.push(unlockList(ctx, fresh, pickNewHat(fresh)?.id ?? null, canFirst));
  if (title) {
    const box = el('article', 'ev-card egg-title');
    box.append(el('h3', undefined, t('eggs.title.name')), el('p', undefined, t('eggs.title.body', { n: eggsOf(content).titleAt })));
    nodes.push(box);
  }
  return nodes;
}

/**
 * 新道具列：標題（兩樣以上加數量）、每樣一格（圖示＋名稱）、最後一句怎麼換。
 * @param {Ctx} ctx @param {any[]} fresh @param {string | null} worn 自動舉起來的那一樣
 * @param {boolean} [canFirst] 頭上先舉著販賣機的罐子：那一樣標「罐子之後舉」而不是「舉著」
 */
export function unlockList(ctx, fresh, worn, canFirst = false) {
  const { t } = ctx;
  const box = el('section', 'egg-unlocks');
  box.append(el('h4', 'egg-unlocks-head', fresh.length > 1 ? t('eggs.unlock.headMany', { n: fresh.length }) : t('eggs.unlock.head')));
  const list = el('ul', 'egg-unlock-list');
  for (const item of fresh) {
    const li = el('li', `egg-unlock${item.id === worn ? ' is-worn' : ''}`);
    li.dataset.item = item.id;
    const img = el('img');
    img.src = spriteUrl(ctx, item.sprite);
    img.alt = '';
    li.append(img, el('span', 'egg-unlock-name', t(`eggs.item.${item.id}`)));
    if (item.id === worn) li.append(el('span', 'egg-unlock-tag', t(canFirst ? 'eggs.items.holdingNext' : 'eggs.items.holding')));
    list.append(li);
  }
  box.append(list, el('p', 'egg-unlocks-note', t('eggs.unlock.note')));
  return box;
}

/** 圖的網址（manifest 有就用它的檔名）。 @param {Ctx} ctx @param {string} sprite */
export function spriteUrl(ctx, sprite) {
  return `/assets/${ctx.sprites?.meta?.(sprite)?.file ?? `${sprite}.png`}`;
}

/**
 * 找到（或再看一次）一個自己放的彩蛋（Task FX18）：對話框說一句（圖鑑那一格的內文），新找到的右上角跳「圖鑑 n / total」；
 * 拿到新道具或稱號時，對話框關掉後才開面板。
 * @param {Ctx} ctx @param {string} id
 */
function discover(ctx, id) {
  const { t } = ctx;
  const egg = eggList(ctx.content).find((e) => e.id === id);
  if (!egg) return;
  const before = found(ctx);
  const isNew = !before.has(id);
  if (isNew) st.state.found.push(id);
  if (egg.toy) {
    const toy = eggsOf(ctx.content).toys?.[egg.toy];
    if (toy) {
      st.toy = egg.toy;
      st.toyUntil = performance.now() + toy.ms;
    }
  }
  const info = isNew ? settle(ctx, before) : { counts: eggCounts(ctx.content, before), fresh: [], title: false };
  const now = performance.now();
  ctx.game.visual.actions.set('player', { id: 'player', action: isNew ? 'egg' : 'look', at: now, object: `${OBJ_PREFIX}${id}` });
  const lines = [t(eggText(egg).body)];
  // 販賣機的罐子：頭上先舉一分鐘罐子；同時解開新道具時說清楚罐子之後才換成哪一樣（Task FX10 N6，機制不變）
  const canFirst = Boolean(egg.toy && st.toy);
  if (canFirst) {
    const next = pickNewHat(info.fresh);
    lines.push(next ? t('eggs.toy.dropThen', { item: t(`eggs.item.${next.id}`) }) : t('eggs.toy.drop'));
  }
  const count = countOf(ctx);
  const reward = isNew && (info.fresh.length > 0 || info.title)
    ? () => showReward(ctx, rewardNodes(ctx, [egg], { count, fresh: info.fresh, title: info.title, canFirst }))
    : null;
  if (isNew) eggToast(ctx, foundText(ctx, [egg], count));
  if (typeof ctx.say === 'function') ctx.say(lines, eggName(ctx, egg), reward);
  else reward?.();
}

/** ref 與旗標的彩蛋（別的模組或核心記下「調查過」）：發現新的就跳同一個提示；有新道具或稱號才開面板。 @param {Ctx} ctx */
function checkRefs(ctx) {
  const size = ctx.game.inspected.size;
  if (size === st.inspectedSize) return;
  st.inspectedSize = size;
  const now = found(ctx);
  const fresh = [...now].filter((id) => !st.known.has(id));
  if (!fresh.length) {
    st.known = now;
    return;
  }
  const info = settle(ctx, new Set([...now].filter((id) => !fresh.includes(id))));
  const list = fresh.map((id) => eggList(ctx.content).find((e) => e.id === id)).filter(Boolean);
  const count = countOf(ctx, now);
  eggToast(ctx, foundText(ctx, list, count));
  if (info.fresh.length || info.title) {
    st.pending.push(() => showReward(ctx, rewardNodes(ctx, list, { count, fresh: info.fresh, title: info.title })));
  }
}

/** 一格彩蛋：找到的可以點開看內文（原本面板上的說明，Task FX18）；沒找到的只有 ？？？。 @param {Ctx} ctx @param {any} entry */
function eggCell(ctx, entry) {
  const { t } = ctx;
  if (!entry.found) {
    const li = el('li', 'egg-cell');
    li.dataset.egg = entry.id;
    li.append(el('strong', undefined, t('eggs.unknown')));
    return li;
  }
  const li = el('li', 'egg-cell is-found');
  li.dataset.egg = entry.id;
  const box = el('details', 'egg-detail');
  const summary = el('summary');
  summary.append(el('strong', undefined, bareTitle(t(entry.title))));
  box.append(summary, el('span', 'egg-body', t(entry.body)));
  li.append(box);
  return li;
}

/** 圖鑑頁。 @param {Ctx} ctx @param {HTMLElement} body */
function renderBook(ctx, body) {
  const { t, content, game } = ctx;
  const have = found(ctx);
  const isDragon = dragonNow(ctx);
  const count = bookCount(content, have, isDragon);
  body.append(el('p', 'sheet-note egg-count', t('eggs.count', count)));
  if (st.state.title) body.append(el('p', 'sheet-note egg-new', t('eggs.title.have')));
  // 那天的種數（dayKinds）跟公開版的格數分開寫：公開版把快取、製作名單放回來，又在平台資料庫多藏了幾個。
  // 公開版的格數跟著上面的分母（一般玩家不算小龍那一格，Task FX18）
  body.append(el('p', 'sheet-note', t('eggs.note', { total: count.total, day: eggsOf(content).dayKinds ?? count.total, top: eggsOf(content).titleAt })));
  body.append(el('p', 'sheet-note egg-tap', t('eggs.tapHint')));
  /** @type {any[]} 一般玩家：只有小龍拿得到的格子，摺在最後 */
  const special = [];
  for (const group of bookGroups(content, have)) {
    const entries = isDragon ? group.entries : group.entries.filter((entry) => {
      if (entry.special) special.push(entry);
      return !entry.special;
    });
    if (!entries.length) continue;
    const anyFound = entries.some((entry) => entry.found);
    let name = t('eggs.unknown');
    if (group.scene) {
      const scene = content.scenes[group.scene];
      const known = scene && (anyFound || roomUnlocked(content, game.cards, group.scene));
      if (known) name = t(scene.name);
      else if (anyFound) name = t(`eggs.sceneName.${group.scene}`);
    } else if (group.id === 'roaming') name = t('eggs.group.roaming');
    else if (group.id === 'dragon' && (anyFound || isDragon)) name = t('eggs.group.dragon');
    const section = el('section', 'egg-group');
    section.dataset.group = group.id;
    section.append(el('h3', 'map-chapter', t('eggs.groupHead', { name, n: entries.filter((e) => e.found).length, total: entries.length })));
    const grid = el('ul', 'egg-grid');
    for (const entry of entries) grid.append(eggCell(ctx, entry));
    section.append(grid);
    body.append(section);
  }
  if (special.length) {
    // 跟成就面板一樣的做法：摺起來，沒找到的只有 ？？？（不給線索）
    const box = el('details', 'egg-special');
    box.dataset.group = 'special';
    box.append(el('summary', undefined, t('collection.dragon.title')));
    const grid = el('ul', 'egg-grid');
    for (const entry of special) grid.append(eggCell(ctx, entry));
    box.append(grid);
    body.append(box);
  }
}

/** 道具頁：通用與場景限定，點一下舉起來／收起來。 @param {Ctx} ctx @param {HTMLElement} body */
function renderItems(ctx, body) {
  const { t, content } = ctx;
  const counts = eggCounts(content, found(ctx));
  const worn = wornItem(content, st.state.hat, counts);
  body.replaceChildren();
  body.append(el('p', 'sheet-note', t('eggs.items.note')));
  const items = content.eggs?.items ?? [];
  for (const [key, list] of [['common', items.filter((/** @type {any} */ i) => i.scene === undefined)],
    ['scene', items.filter((/** @type {any} */ i) => i.scene !== undefined)]]) {
    body.append(el('h3', 'map-chapter', t(`eggs.items.${key}`)));
    const grid = el('div', 'egg-items');
    for (const item of /** @type {any[]} */ (list)) {
      const missing = itemMissing(item, counts);
      const btn = el('button', `egg-item${missing ? ' is-locked' : ''}${worn?.id === item.id ? ' is-worn' : ''}`);
      btn.type = 'button';
      btn.dataset.item = item.id;
      btn.disabled = missing > 0;
      btn.setAttribute('aria-pressed', String(worn?.id === item.id));
      const img = el('img');
      img.src = spriteUrl(ctx, item.sprite);
      img.alt = '';
      const room = item.scene ? content.scenes[item.scene]?.name : null;
      const state = missing === 0
        ? (worn?.id === item.id ? t('eggs.items.holding') : '')
        : item.scene
          ? t('eggs.items.lockedScene', { n: missing, room: room ? t(room) : t(`eggs.sceneName.${item.scene}`) })
          : t('eggs.items.locked', { n: missing });
      btn.append(img, el('strong', undefined, missing ? t('eggs.unknown') : t(`eggs.item.${item.id}`)), el('span', undefined, state));
      btn.addEventListener('click', () => {
        const previous = st.state.hat;
        st.state.hat = toggleHat(content, st.state.hat, item.id, counts);
        saveState(ctx);
        ctx.persist();
        if (st.state.hat && st.state.hat !== previous) ctx.track?.('hat_raised', { id: st.state.hat });
        renderItems(ctx, body);
        /** @type {HTMLElement | null} */ (body.querySelector(`[data-item="${item.id}"]`))?.focus();
      });
      grid.append(btn);
    }
    body.append(grid);
  }
}

// ── 圖鑑的分頁與最上面的區塊：別的模組登記（Task FX18） ──

/** @typedef {{ id: string, label: string, render: (ctx: any, body: HTMLElement) => void }} BookPage */
/** @type {BookPage[]} */
const extraPages = [];
/** @type {((ctx: any, opts: { open: boolean }) => Node | null | undefined)[]} */
const headers = [];

/**
 * 圖鑑多一個分頁（排在「彩蛋」「道具」後面；同一個 id 後登記的蓋過前面的）。label 是 i18n 的鍵。
 * @param {BookPage} page
 */
export function registerBookPage(page) {
  if (!page || typeof page.id !== 'string' || typeof page.render !== 'function') return;
  const at = extraPages.findIndex((p) => p.id === page.id);
  if (at >= 0) extraPages[at] = page;
  else extraPages.push(page);
}

/** 圖鑑最上面（分頁列之上）多一塊，例如收集進度。opts.open：一打開就展開。 @param {(ctx: any, opts: { open: boolean }) => Node | null | undefined} fn */
export function registerBookHeader(fn) {
  if (typeof fn === 'function' && !headers.includes(fn)) headers.push(fn);
}

/** 圖鑑全部的分頁 id（照順序）。 */
export function bookPageIds() {
  return ['book', 'items', ...extraPages.map((p) => p.id)];
}

/**
 * 打開圖鑑：分頁「彩蛋」「道具」＋登記的分頁（分頁列自己畫在面板裡），最上面是登記的區塊。
 * @param {Ctx} ctx @param {string} [page] @param {{ summary?: boolean }} [opts] summary：最上面的收集進度一打開就展開（從成就面板過來）
 */
export function openBook(ctx, page = 'book', opts = {}) {
  if (ctx.busy || ctx.dialog.open || ctx.sheet.isOpen) return;
  ctx.held.clear();
  const { t } = ctx;
  /** @type {Node[]} */
  const top = [];
  for (const fn of headers) {
    try {
      const node = fn(ctx, { open: Boolean(opts.summary) });
      if (node) top.push(node);
    } catch (err) {
      console.error('[eggs] book header', err);
    }
  }
  const tabs = el('div', 'egg-tabs');
  tabs.setAttribute('role', 'tablist');
  const pane = el('div', 'egg-pane');
  const pages = [
    { id: 'book', label: t('eggs.tab.book'), render: (/** @type {HTMLElement} */ body) => renderBook(ctx, body) },
    { id: 'items', label: t('eggs.tab.items'), render: (/** @type {HTMLElement} */ body) => renderItems(ctx, body) },
    ...extraPages.map((p) => ({ id: p.id, label: t(p.label), render: (/** @type {HTMLElement} */ body) => p.render(ctx, body) })),
  ];
  const show = (/** @type {string} */ id) => {
    pane.replaceChildren();
    pane.dataset.page = id;
    for (const btn of tabs.children) btn.setAttribute('aria-selected', String(/** @type {HTMLElement} */ (btn).dataset.page === id));
    pages.find((p) => p.id === id)?.render(pane);
  };
  for (const p of pages) {
    const btn = el('button', 'tab-btn', p.label);
    btn.type = 'button';
    btn.dataset.page = p.id;
    btn.setAttribute('role', 'tab');
    btn.addEventListener('click', () => show(p.id));
    tabs.append(btn);
  }
  show(pages.some((p) => p.id === page) ? page : 'book');
  ctx.sheet.showPanel({ kind: 'eggbook', title: t('eggs.bookTitle'), nodes: [...top, tabs, pane], className: 'egg-book' });
}

export default defineFeature({
  id: DATA_ID,
  order: { after: ['achievements'] }, // 成就模組先初始化，才拿得到 unlock

  /** 樣式、上方列的「圖鑑」按鈕、點小蟲。 @param {Ctx} ctx */
  init(ctx) {
    if (!document.querySelector(`link[href="${CSS_HREF}"]`)) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = CSS_HREF;
      document.head.append(link);
    }
    const menu = document.getElementById('menu-btn');
    if (menu && !document.getElementById('eggs-btn')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'eggs-btn';
      btn.className = 'plain-btn';
      btn.addEventListener('click', () => {
        openBook(ctx);
        btn.blur();
      });
      menu.before(btn);
    }
    // 找到彩蛋時右上角的小提示（Task FX18）：放在場景上，跟核心的 #toast 分開
    const stage = document.getElementById('stage');
    if (stage && !document.getElementById(TOAST_ID)) {
      const toast = document.createElement('div');
      toast.id = TOAST_ID;
      toast.setAttribute('aria-live', 'polite');
      toast.hidden = true;
      stage.append(toast);
    }
    ctx.canvas.addEventListener('pointerdown', (/** @type {PointerEvent} */ event) => {
      if (!ctx.running || ctx.busy || ctx.sheet.isOpen || ctx.dialog.open || !st.runner) return;
      const point = toWorldPoint(event.clientX, event.clientY, ctx.canvas.getBoundingClientRect(), ctx.view());
      const rules = eggsOf(ctx.content).runner;
      if (runnerHit({ x: st.runner.x, y: st.runner.y - 12 }, point, rules.tapRadius)) {
        st.runner = null;
        discover(ctx, rules.id);
      }
    });
  },

  /** @param {Ctx} ctx */
  onStart(ctx) {
    st.state = loadState(ctx.featureData(DATA_ID));
    st.known = new Set();
    st.inspectedSize = -1;
    st.toy = null;
    st.toyUntil = 0;
    st.pending = [];
    st.runner = null;
    st.enteredAt = null;
    st.spawn = null;
  },

  /** 進場景（含重播開始、結束）：重新算小蟲的保護時間，記下玩家進場的位置。 @param {Ctx} ctx */
  onEnterScene(ctx) {
    st.enteredAt = null;
    st.spawn = [ctx.game.player.pos[0], ctx.game.player.pos[1]];
  },

  /** @param {Ctx} ctx @param {SceneObject[]} list */
  objects(ctx, list) {
    if (ctx.replaying()) return list;
    return [...list, ...sceneEggObjects(ctx.content, ctx.game.sceneId)];
  },

  /** @param {Ctx} ctx @param {SceneObject} obj */
  onInteract(ctx, obj) {
    if (!obj?.eggId) return false;
    discover(ctx, obj.eggId);
    return true;
  },

  /** @param {Ctx} ctx */
  onRenderText(ctx) {
    const btn = document.getElementById('eggs-btn');
    if (btn) btn.textContent = ctx.t('eggs.button');
  },

  /** @param {Ctx} ctx @param {{ now: number, frozen: boolean }} info */
  tick(ctx, { now, frozen }) {
    if (st.inspectedSize === -1) {
      // 第一幀：存檔裡已經找到的不再通知
      st.known = found(ctx);
      st.inspectedSize = ctx.game.inspected.size;
      if (st.state.title) unlockAchievement(ctx); // 以前拿到稱號、那時成就清單還沒有這一項
      if (foundAll(ctx.content, st.known)) unlockAchievement(ctx, ctx.content.eggs?.achievementAll); // 同上：以前就全部找到了
    }
    checkRefs(ctx);
    if (st.pending.length && !frozen) st.pending.shift()?.();
    if (st.enteredAt === null) st.enteredAt = now;
    const rules = ctx.content.eggs?.runner;
    const caught = rules ? found(ctx).has(rules.id) : false;
    st.runner = rules && !caught && !ctx.replaying() ? runnerFor(ctx.content, ctx.game.scene, ctx.game.sceneId, now, st.spawn) : null;
    if (rules && st.runner && !frozen && runnerArmed(ctx.content, now, st.enteredAt) && runnerHit(st.runner, ctx.game.player.pos, rules.touch)) {
      st.runner = null;
      discover(ctx, rules.id);
    }
  },

  /** 頭上的道具：販賣機的罐子（暫時）優先，否則是選好的道具。 @param {Ctx} ctx @param {DrawView} opts */
  drawOptions(ctx, opts) {
    const eggs = ctx.content.eggs;
    if (!eggs) return opts;
    if (st.toy && st.toyUntil > opts.now) {
      const toy = eggs.toys?.[st.toy];
      if (toy) return { ...opts, hat: { sprite: toy.sprite, sink: toy.sink ?? 0, held: false } };
    }
    const item = wornItem(ctx.content, st.state.hat, eggCounts(ctx.content, found(ctx)));
    return item ? { ...opts, hat: { sprite: item.sprite, sink: item.sink ?? -1, held: true } } : opts;
  },

  /** 沒找到的彩蛋每隔一陣子閃一下；亂跑的小蟲。 @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view */
  draw(ctx, g, view) {
    const { content, sprites } = ctx;
    if (!content.eggs || ctx.replaying()) return;
    const s = g.canvas.width / view.viewW;
    const wx = (/** @type {number} */ x) => (x - view.camX) * s;
    const wy = (/** @type {number} */ y) => (y - view.camY) * s;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingEnabled = false;
    const have = found(ctx);
    const pos = ctx.game.player.pos;
    for (const obj of ctx.visible) {
      if (!obj.eggId || !obj.hidden || have.has(obj.eggId)) continue;
      const pulse = hintFrame(content, obj, view.now, view.reduced, dist(pos, [obj.x, obj.y]));
      const spark = pulse === null ? null : sprites?.frame?.(content.eggs.twinkle, pulse);
      if (!spark) continue;
      const size = Math.round(spark.sw * s);
      g.drawImage(spark.img, spark.sx, spark.sy, spark.sw, spark.sh, Math.round(wx(obj.x) - size / 2), Math.round(wy(obj.y) - size), size, size);
    }
    const runner = st.runner;
    const fr = runner ? sprites?.frame?.(runner.sprite ?? content.eggs.runner.sprite, view.now) : null;
    if (runner && fr) {
      const w = Math.round(fr.sw * s);
      const h = Math.round(fr.sh * s);
      g.save();
      const faces = content.motion?.faces ?? 'left';
      const flip = (runner.right ? 'right' : 'left') !== faces;
      g.translate(Math.round(wx(runner.x)), Math.round(wy(runner.y) - h));
      if (flip) g.scale(-1, 1);
      g.drawImage(fr.img, fr.sx, fr.sy, fr.sw, fr.sh, Math.round(-w / 2), 0, w, h);
      g.restore();
    }
  },

  /** @param {Ctx} ctx @param {Snapshot} snap */
  snapshot(ctx, snap) {
    if (!ctx.content.eggs) return snap;
    const have = found(ctx);
    return {
      ...snap,
      eggs: {
        found: [...have],
        n: have.size,
        total: ctx.content.eggs.total,
        book: countOf(ctx, have), // 圖鑑上顯示的 n / total（一般玩家不算小龍那一格，Task FX18）
        hat: wornItem(ctx.content, st.state.hat, eggCounts(ctx.content, have))?.id ?? null,
        toy: st.toy && st.toyUntil > performance.now() ? st.toy : null,
        title: st.state.title,
        runner: st.runner ? { x: st.runner.x, y: st.runner.y } : null,
        here: ctx.visible.filter((/** @type {SceneObject} */ obj) => obj.eggId).map((/** @type {SceneObject} */ obj) => ({ id: obj.eggId, x: obj.x, y: obj.y })),
      },
    };
  },
});
