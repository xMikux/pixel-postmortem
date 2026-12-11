// @ts-check
// 功能模組：發現彩蛋。資料在 content/shared/data/eggs.json（content.eggs），文字在 i18n 的 eggs.*。
// - 進場景時把這個場景的彩蛋放進看得到的物件（objects 掛鉤）：大多是背景上看不見的點，每隔一陣子閃一下（twinkle）。
// - 有些彩蛋是別的場景檔裡已經有的物件（ref，例如後巷的郵筒、小龍的線索），調查過就算找到。
// - 到處亂跑的小蟲（runner）碰到或點到就抓到。
// - 找到的數量解鎖 23 樣可以舉在頭上的道具；找到 titleAt（37）種給稱號；全部找到（total 種）解開 achievementAll。
// - 看不見的彩蛋：畫面上不畫標籤，但走近時下方動作列顯示「好像有什麼」（focusLabel，hud.js 的動作列會用它）。
// - 減少動態效果時不閃：只有走到附近才顯示一個靜止的小星星（reducedHintPx）。
// - 小蟲：進場景後 graceMs 內碰到不算；出發的那一邊離玩家進場的位置太近就從另一邊出發。
// - 找到時的回饋：自己放的彩蛋說一句（對話框，說的就是圖鑑那一格的內文），右上角跳一個小提示「圖鑑 n / total」；
//   ref／旗標的彩蛋（郵筒、紙箱、小龍的線索）照它們自己的話，再跳同一個提示。只有拿到新道具或稱號時才開面板（三種都一樣）。
// 規則（純函式）在 ../eggs.js，這一局的狀態在 egg-state.js，圖鑑的畫面與分頁登記在 egg-book.js；
// 測試在 test/unit/eggs.test.js、test/unit/eggs-book.test.js。
/** @import { Ctx, DrawView, SceneObject, Snapshot } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { el } from '../../engine/dom.js';
import { drawEggHints, runnerArmed, runnerFor, runnerHit } from './egg-hints.js';
import { toWorldPoint } from '../../engine/render.js';
import { unlock } from './achievements.js';
import { festivalLit, PLAZA } from '../festival-state.js';
import {
  bareTitle, DATA_ID, eggCounts, eggList, eggsOf, eggText, earnsTitle, foundAll, newlyUnlocked, OBJ_PREFIX, pickNewHat,
  sceneEggObjects, wornItem,
} from '../eggs.js';
import { countOf, found, resetEggState, saveState, st } from './egg-state.js';
import { openBook, spriteUrl } from './egg-book.js';

export { hintFrame, runnerArmed, runnerFor, runnerHit } from './egg-hints.js';

const CSS_HREF = '/css/eggs.css';

/** 準備中的廣場（還沒點燈）沒有開放，小蟲不出來。 @param {string} sceneId @param {Set<string>} inspected */
export function runnerPaused(sceneId, inspected) {
  return sceneId === PLAZA && !festivalLit(inspected);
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
  /** @type {(string | undefined)[]} */
  const unlocks = [];
  if (!st.state.title && earnsTitle(content, countsAfter.n)) {
    st.state.title = true;
    title = true;
    unlocks.push(content.eggs?.achievement);
  }
  if (foundAll(content, now)) unlocks.push(eggsOf(content).achievementAll);
  st.known = now;
  saveState(ctx, unlocks);
  if (ctx.track) {
    for (const id of now) if (!before.has(id)) ctx.track('egg_found', { id });
    if (hat) ctx.track('hat_raised', { id: hat.id });
  }
  return { counts: countsAfter, fresh, title };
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

/**
 * 進遊戲後的第一幀：存檔裡已經找到的記成「通知過」，不再跳提示。
 * 以前拿到稱號或全部找到、那時成就清單還沒有這一項的，這時補發成就。
 * @param {Ctx} ctx
 */
function loadFound(ctx) {
  st.known = found(ctx);
  st.inspectedSize = ctx.game.inspected.size;
  if (st.state.title) unlockAchievement(ctx);
  if (foundAll(ctx.content, st.known)) unlockAchievement(ctx, ctx.content.eggs?.achievementAll);
}

/**
 * 小蟲：還沒抓到、廣場已開放、不在重播時，照時間算這一刻的位置；過了保護時間、碰到玩家就算抓到。
 * @param {Ctx} ctx @param {number} now @param {boolean} frozen 對話框或面板開著（不算碰到）
 */
function moveRunner(ctx, now, frozen) {
  if (st.enteredAt === null) st.enteredAt = now;
  const rules = ctx.content.eggs?.runner;
  const caught = rules ? found(ctx).has(rules.id) : false;
  st.runner = rules && !caught && !runnerPaused(ctx.game.sceneId, ctx.game.inspected) && !ctx.replaying()
    ? runnerFor(ctx.content, ctx.game.scene, ctx.game.sceneId, now, st.spawn) : null;
  if (rules && st.runner && !frozen && runnerArmed(ctx.content, now, st.enteredAt) && runnerHit(st.runner, ctx.game.player.pos, rules.touch)) {
    st.runner = null;
    discover(ctx, rules.id);
  }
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
    resetEggState(ctx.featureData(DATA_ID));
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

  /**
   * 每幀的順序不能換：先確定哪些是存檔裡本來就有的、哪些是新找到的，再開等著的面板，最後才動小蟲、看有沒有碰到。
   * @param {Ctx} ctx @param {{ now: number, frozen: boolean }} info
   */
  tick(ctx, { now, frozen }) {
    if (st.inspectedSize === -1) loadFound(ctx);
    checkRefs(ctx);
    if (st.pending.length && !frozen) st.pending.shift()?.();
    moveRunner(ctx, now, frozen);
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
    if (!ctx.content.eggs || ctx.replaying()) return;
    drawEggHints(ctx, g, view, found(ctx), st.runner);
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
