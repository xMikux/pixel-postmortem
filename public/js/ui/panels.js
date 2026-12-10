// @ts-check
// 地圖、背包、遊戲中的選單（設定、回標題，功能模組可以加按鈕）：把目前的進度整理成 sheet.js 要的資料再打開面板。
// 核心不 import 功能模組（Task RF7）：選單的按鈕走 `menu` 掛鉤（成就由 features/achievements.js 加），
// 設定面板的各段走 `settings` 掛鉤（特效由 features/fx.js、畫面縮放由 features/display.js 加）。
/** @import { Content, Ctx, SceneObject } from '../../../types/ctx' */
/** @import { PanelsApi } from '../../../types/ui' */
/** @import { MenuItem, SettingsPanel } from '../../../types/feature' */
import { $, el } from '../engine/dom.js';
import { spawnPoint } from '../engine/world.js';
import { cardOrder, chapters, doorOpen, flowEntry, roomSolved, roomUnlocked } from '../game/progress.js';

/** 不在 flow 裡的房間（例如祭典廣場）放在最後這一組。 */
export const EPILOGUE = 'epilogue';

/**
 * 不在 flow 裡的房間能不能進：有一扇通往它的門開著，而且那扇門所在的房間也進得去。
 * @param {Content} content @param {Iterable<string>} cards @param {string} room
 */
export function offFlowUnlocked(content, cards, room) {
  const have = [...cards];
  const seen = new Set();
  // 從入口倒查到主線，避免兩個尾聲房間互相解鎖。
  /** @param {string} target @returns {boolean} */
  function hasRoute(target) {
    if (seen.has(target)) return false;
    seen.add(target);
    return Object.entries(content.scenes ?? {}).some(([id, scene]) =>
      (scene.objects ?? []).some((obj) => obj.door?.to === target && doorOpen(content, have, obj.door))
      && (id === content.start.scene || (flowEntry(content, id) ? roomUnlocked(content, have, id) : hasRoute(id))));
  }
  return hasRoute(room);
}

/**
 * 地圖要列的房間：序章（起點）＋ flow 的各章＋最後一組（不在 flow 裡、但有門通往的房間）。
 * 沒解開的照樣列出來，由 sheet.js 畫成鎖住的樣子。
 * @param {Content} content @param {Iterable<string>} cards @param {string} here 目前的場景
 * @param {Iterable<string>} [inspected] 調查旗標（看 `visited/<房間>`）
 * @returns {{ id: string, rooms: { id: string, unlocked: boolean, solved: boolean, here: boolean }[] }[]}
 */
export function mapGroups(content, cards, here, inspected = []) {
  const have = [...cards];
  const flags = [...inspected];
  const start = content.start.scene;
  const groups = [{ id: 'prologue', rooms: [start] }, ...chapters(content)];
  const listed = new Set(groups.flatMap((group) => group.rooms));
  const reachable = new Set(Object.values(content.scenes ?? {}).flatMap((scene) => (scene.objects ?? []).map((/** @type {SceneObject} */ obj) => obj.door?.to)));
  const extra = Object.keys(content.scenes ?? {}).filter((id) => !listed.has(id) && reachable.has(id));
  // Task FX22（R21）：沒有門通往的房間（開發者的小房間）進過才列在尾聲，沒進過不顯示（不爆雷）
  const hidden = Object.keys(content.scenes ?? {}).filter((id) => !listed.has(id) && !reachable.has(id) && roomVisited(flags, id, here));
  extra.push(...hidden);
  if (extra.length) groups.push({ id: EPILOGUE, rooms: extra });
  return groups.map((group) => ({
    id: group.id,
    rooms: group.rooms.map((room) => ({
      id: room,
      unlocked: flowEntry(content, room) || room === start ? roomUnlocked(content, have, room)
        : hidden.includes(room) || offFlowUnlocked(content, have, room),
      // 不在 flow 裡的房間（祭典廣場、小房間）沒有證據卡可收：到過就算「已解開」（Task FX22）
      solved: flowEntry(content, room) ? roomSolved(content, have, room) : room !== start && roomVisited(flags, room),
      here: room === here,
    })),
  }));
}

/**
 * 到過這間房間了沒（Task FX22）：`features/visits.js` 記的 `visited/<房間>`，或現在就在這一間。
 * 這個旗標出現之前的存檔（`<房間>/__enter`、`<房間>/entered`）讀檔時由 save.js 的轉換步驟（v1 → v2，Task RF12）補上。
 * @param {Iterable<string>} inspected @param {string} room @param {string} [here]
 */
export function roomVisited(inspected, room, here) {
  return room === here || new Set(inspected).has(`visited/${room}`);
}

/** @param {Ctx} ctx createGame 的 ctx @returns {PanelsApi} */
export function createPanels(ctx) {
  const { content, game, sheet } = ctx;
  const t = ctx.t;

  function openMap() {
    if (ctx.busy || ctx.dialog.open) return;
    ctx.held.clear();
    sheet.showMap({
      groups: mapGroups(content, game.cards, game.sceneId, game.inspected).map((group) => ({
        title: t(`ui.chapter.${group.id}`),
        rooms: group.rooms.map((room) => ({ ...room, name: t(content.scenes[room.id].name) })),
      })),
      onPick: (/** @type {string} */ room) => {
        const scene = content.scenes[room];
        ctx.travel(room, scene.entry ?? spawnPoint(scene));
      },
    });
  }

  function openBag() {
    if (ctx.busy || ctx.dialog.open) return;
    ctx.held.clear();
    $('bag-btn').classList.remove('has-new');
    const order = cardOrder(content);
    const roomOf = (/** @type {string} */ id) => (content.flow.find((/** @type {any} */ entry) => entry.cards.includes(id))?.room);
    // 功能模組可以在背包加東西（例如龍的分頁），見 features 的 bag 掛鉤
    sheet.showBag(ctx.features.pipe('bag', {
      cards: order.map((id) => ({
        id,
        have: game.cards.includes(id),
        room: t(content.scenes[roomOf(id) ?? '']?.name ?? ''),
      })),
      dragon: null,
    }));
  }

  // ── 遊戲中的選單：設定、回標題（`menu` 掛鉤讓功能模組加按鈕，例如成就） ──

  /** @param {MenuItem} item */
  function menuButton(item) {
    const btn = el('button', 'plain-btn menu-item', item.label);
    btn.type = 'button';
    btn.dataset.item = item.id;
    btn.addEventListener('click', () => {
      sheet.close();
      item.onClick();
    });
    return btn;
  }

  function openMenu() {
    if (!ctx.running || ctx.busy) return;
    ctx.held.clear();
    /** @type {MenuItem[]} */
    const base = [
      { id: 'settings', label: t('ui.settings'), onClick: () => openSettings() },
      { id: 'toTitle', label: t('ui.toTitle'), onClick: () => ctx.quitToMenu() },
    ];
    const items = ctx.features.pipe('menu', base).map(menuButton);
    const list = el('div', 'menu-list');
    list.append(...items);
    sheet.showPanel({ kind: 'menu', title: t('ui.menu'), nodes: [list, el('p', 'sheet-note', t('ui.menuSaved'))], className: 'menu-panel' });
    items[0].focus();
  }

  /** @param {{ fromTitle?: boolean }} [opts] fromTitle：從標題畫面打開（遊戲還沒在跑），底下沒有「回選單」，右上的 ✕ 是唯一出口 */
  function openSettings({ fromTitle = false } = {}) {
    if (!ctx.running && !fromTitle) return;
    ctx.held.clear();
    /** @type {SettingsPanel} */
    const panel = ctx.features.pipe('settings', { sections: [], footer: [], focus: null });
    const nodes = [...panel.sections, ...panel.footer];
    sheet.showPanel({
      kind: 'settings',
      title: t('ui.settings'),
      nodes,
      className: 'settings-panel',
      buttons: fromTitle ? [] : [{ label: t('ui.backToMenu'), onClick: openMenu, primary: false }],
    });
    panel.focus?.focus();
  }

  return { openMap, openBag, openMenu, openSettings };
}
