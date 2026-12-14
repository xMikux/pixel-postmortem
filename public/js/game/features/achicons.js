// @ts-check
// 成就圖示：每個成就一張 32×32 的方形圖，像 Steam 那樣。建議者：Luz。
// 圖在 public/assets/ach/<icon>.png（製作者用 PixelLab 畫的，原圖在 art/raw3/ach-icons/）；傳說級另有 <icon>-64.png。
// 方形框由 CSS 畫（css/achicons.css，init 時自己載入）：深色底＋細金邊，底色照章節／分組；困難級多一道偶爾掃過的光澤，
// 傳說級是彩虹流動的框。減少動態效果時光澤與彩虹都不動（tokens.css 全域關動畫，彩虹留著靜態漸層）。
// 這個檔只放規則與 DOM 小工具，不是功能模組（不在 features/index.js）；achievements.js 用它。

/** @import { Ctx, SceneObject } from '../../../../types/ctx' */
import { assetUrl } from '../../engine/assets.js';
import { ensureStylesheet } from '../../engine/dom.js';
/** 圖檔的資料夾（網址）。 */
const ICON_DIR = '/assets/ach';
/** 沒有自己的圖、或還是 ？？？ 的成就用的問號圖。 */
export const LOCKED_ICON = 'locked';
const CSS_HREF = '/css/achicons.css';

/** 等級；不認得的當一般。 @param {any} a */
export function tierOf(a) {
  return a?.tier === 'hard' || a?.tier === 'legendary' ? a.tier : 'normal';
}

/** 圖的名字：條目的 icon，沒寫就是 locked（之後新增、還沒畫圖的成就不會壞）。 @param {any} a */
export function iconName(a) {
  return typeof a?.icon === 'string' && /^[a-z0-9-]+$/.test(a.icon) ? a.icon : LOCKED_ICON;
}

/** @param {string} name */
export const iconUrl = (name) => assetUrl(`${ICON_DIR}/${name}.png`);

/**
 * 框的底色主題：小龍專屬 → dragon；收集進度類 → collect；其他照面板的分組（prologue、ch1、interlude、ch2、review、epilogue、cross）。
 * @param {any} a @param {string} [group]
 */
export function iconTheme(a, group) {
  if (a?.dragon) return 'dragon';
  if (a?.progress === 'collection') return 'collect';
  if (a?.platinum) return 'platinum';
  return group || 'cross';
}

/**
 * 一個成就的方形圖要怎麼畫（純函式，測試用）。
 * - 解開的：自己的圖、彩色，傳說級用 64×64 的精緻版（big 時；面板裡的小框用 32 版比較清楚）。
 * - 沒解開的：灰階＋變暗（class is-locked）；標題是 ？？？ 的用問號圖（reveal＝標題照樣顯示的，例如白金，用自己的圖）。
 * @param {any} a 條目
 * @param {{ got: boolean, reveal?: boolean, group?: string, big?: boolean }} opts
 * @returns {{ src: string, fallback: string, tier: string, theme: string, classes: string[] }}
 */
export function iconSpec(a, { got, reveal = false, group, big = false }) {
  const tier = tierOf(a);
  const own = got || reveal;
  const name = own ? iconName(a) : LOCKED_ICON;
  const useBig = big && own && tier === 'legendary' && name !== LOCKED_ICON;
  const theme = iconTheme(a, group);
  const classes = ['ach-icon', `tier-${tier}`, `theme-${theme}`];
  if (!got) classes.push('is-locked');
  if (big) classes.push('is-big');
  return { src: iconUrl(useBig ? `${name}-64` : name), fallback: iconUrl(useBig ? name : LOCKED_ICON), tier, theme, classes };
}

/**
 * 方形框＋圖（DOM）。圖讀不到（還沒畫、檔名打錯）就換成備用的圖，再不行換問號圖，不會出現破圖示。
 * @param {Ctx} ctx @param {any} a @param {{ got: boolean, reveal?: boolean, group?: string, big?: boolean }} opts
 */
export function iconNode(ctx, a, opts) {
  const spec = iconSpec(a, opts);
  const box = document.createElement('span');
  box.className = spec.classes.join(' ');
  box.dataset.tier = spec.tier;
  if (spec.tier !== 'normal' && typeof ctx?.t === 'function') box.title = ctx.t(`ach.tier.${spec.tier}`);
  box.setAttribute('aria-hidden', 'true');
  const img = document.createElement('img');
  img.alt = '';
  img.decoding = 'async';
  const tries = [spec.src, spec.fallback, iconUrl(LOCKED_ICON)].filter((src, i, all) => all.indexOf(src) === i);
  let at = 0;
  img.addEventListener('error', () => {
    at += 1;
    if (at < tries.length) img.src = tries[at];
  });
  img.src = tries[0];
  box.append(img);
  return box;
}

/** 樣式表載入一次。 */
export function ensureIconStyles() {
  const doc = globalThis.document;
  if (typeof doc?.querySelector !== 'function' || !doc.head) return;
  ensureStylesheet(CSS_HREF, doc);
}

// ── 白金：解開其他全部的成就（含小龍專屬）。條件從清單算，之後新增的成就自動算進去 ──

/**
 * 該解開的白金成就（條目有 platinum: true）：其他每一個都解開了、自己還沒解開。
 * @param {any[]} list 全部的成就 @param {Record<string, number>} unlocked
 * @returns {string[]}
 */
export function platinumDue(list, unlocked) {
  const plat = list.filter((a) => a?.platinum);
  const others = list.filter((a) => a && !a.platinum);
  if (!plat.length || !others.length || !others.every((a) => a.id in unlocked)) return [];
  return plat.filter((a) => !(a.id in unlocked)).map((a) => a.id);
}

/** 白金之外還差幾個（給面板的進度）。 @param {any[]} list @param {Record<string, number>} unlocked */
export function platinumProgress(list, unlocked) {
  const others = list.filter((a) => a && !a.platinum);
  return { n: others.filter((a) => a.id in unlocked).length, total: others.length };
}

// ── 解鎖的提示（帶方形圖） ──

export const TOAST_ID = 'ach-toast';
const TOAST_MS = 3400;
/** 白金的慶祝（彩紙）只放這麼久。 */
const CELEBRATE_MS = 1800;
const CONFETTI = 18;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let hideTimer;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let partyTimer;

/**
 * 讓提示往下挪多少（純函式）：自己（框）跟任何一個別的框在水平與垂直上重疊，就挪到那個框的下面（留 gap）。
 * 一個一個照由上到下的順序檢查，所以疊了兩層也挪得開。
 * @typedef {{ left: number, top: number, right: number, bottom: number }} Box
 * @param {Box} self @param {Box[]} others @param {number} [gap]
 */
export function shiftBelow(self, others, gap = 8) {
  let shift = 0;
  const sorted = others.filter((o) => o.right > o.left && o.bottom > o.top).sort((a, b) => a.top - b.top);
  for (const o of sorted) {
    const apart = o.right <= self.left || o.left >= self.right || o.bottom + gap <= self.top + shift || o.top >= self.bottom + shift + gap;
    if (!apart) shift = o.bottom + gap - self.top;
  }
  return Math.max(0, Math.round(shift));
}

/** 提示出現時，畫面上方其他會顯示文字的東西（上方提示條、彩蛋提示、橫幅、重播的 HUD）：疊到了就往它們下面挪。 */
const AVOID_IDS = ['toast', 'egg-toast', 'banner', 'replay-hud'];
/** @type {MutationObserver | undefined} */
let overlapWatch;

/** 把提示挪到不蓋住別人的位置（用 margin-top，不跟彈出動畫的 transform 打架）。 @param {HTMLElement} node */
function avoidOverlap(node) {
  node.style.marginTop = '';
  if (node.hidden) return;
  const mine = node.getBoundingClientRect(); // 彈出動畫放大縮小的是中心，量出來的中心不變；寬高用沒縮放的
  const cx = mine.left + mine.width / 2;
  const top = mine.top + (node.offsetHeight - mine.height) / 2;
  const self = { left: cx - node.offsetWidth / 2, top, right: cx + node.offsetWidth / 2, bottom: top + node.offsetHeight };
  /** @type {Box[]} */
  const others = [];
  for (const id of AVOID_IDS) {
    const other = document.getElementById(id);
    if (!other || other.hidden || other === node) continue;
    const r = other.getBoundingClientRect();
    others.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
  }
  const shift = shiftBelow(self, others);
  if (shift) node.style.marginTop = `${shift}px`;
}

/** 提示顯示期間盯著那幾個元素：它們晚一步出現、換字、收起來，都重新算位置。 @param {HTMLElement} node */
function watchOverlap(node) {
  overlapWatch?.disconnect();
  if (typeof globalThis.MutationObserver !== 'function') return;
  overlapWatch = new MutationObserver(() => avoidOverlap(node));
  for (const id of AVOID_IDS) {
    const other = document.getElementById(id);
    if (other) overlapWatch.observe(other, { attributes: true, attributeFilter: ['hidden', 'class'], childList: true, characterData: true, subtree: true });
  }
  avoidOverlap(node);
}

/** 提示的元素（init 時放進 #stage）。 */
export function ensureToast() {
  if (typeof globalThis.document?.getElementById !== 'function') return null;
  let node = document.getElementById(TOAST_ID);
  if (node) return node;
  const stage = document.getElementById('stage');
  if (!stage) return null;
  node = document.createElement('div');
  node.id = TOAST_ID;
  node.setAttribute('role', 'status');
  node.setAttribute('aria-live', 'polite');
  node.hidden = true;
  stage.append(node);
  return node;
}

/**
 * 跳一個解鎖提示：左邊大一點的方形圖、右邊照舊的「解開成就：○○」。困難級有金色光、傳說級有彩虹框，白金另外撒一次彩紙。
 * 沒有提示元素（測試、還沒 init）就用核心的 showToast，只有字。
 * @param {Ctx} ctx @param {any} a 條目 @param {string} text
 */
export function showAchToast(ctx, a, text) {
  const node = typeof globalThis.document?.getElementById === 'function' ? document.getElementById(TOAST_ID) : null;
  if (!node) {
    ctx.showToast?.(text);
    return;
  }
  const tier = tierOf(a);
  node.replaceChildren();
  node.className = `tier-${tier}${a?.platinum ? ' is-platinum' : ''}`;
  const body = document.createElement('span');
  body.className = 'ach-toast-text';
  body.textContent = text;
  node.append(iconNode(ctx, a, { got: true, big: true }), body);
  if (a?.platinum && !ctx.reduced?.()) node.append(confetti());
  node.hidden = false;
  // 重新觸發彈出的動畫（減少動態效果時 CSS 不動）
  node.classList.remove('is-in');
  void node.offsetWidth;
  node.classList.add('is-in');
  watchOverlap(node);
  clearTimeout(hideTimer);
  clearTimeout(partyTimer);
  hideTimer = setTimeout(() => {
    node.hidden = true;
    node.style.marginTop = '';
    overlapWatch?.disconnect();
  }, TOAST_MS);
  partyTimer = setTimeout(() => node.querySelector('.ach-confetti')?.remove(), CELEBRATE_MS);
}

/** 回標題：收起提示，停掉收起與彩紙的計時、位置監看（MutationObserver）。 */
export function hideAchToast() {
  clearTimeout(hideTimer);
  clearTimeout(partyTimer);
  hideTimer = partyTimer = undefined;
  overlapWatch?.disconnect();
  overlapWatch = undefined;
  const node = typeof globalThis.document?.getElementById === 'function' ? document.getElementById(TOAST_ID) : null;
  if (!node) return;
  node.hidden = true;
  node.style.marginTop = '';
  node.querySelector('.ach-confetti')?.remove();
}

/** 彩紙：幾片小方塊往外噴，CSS 動畫 1.6 秒內結束。 */
function confetti() {
  const box = document.createElement('span');
  box.className = 'ach-confetti';
  box.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < CONFETTI; i += 1) {
    const bit = document.createElement('i');
    const angle = (i / CONFETTI) * Math.PI * 2;
    const dist = 60 + (i % 3) * 22;
    bit.style.setProperty('--dx', `${Math.round(Math.cos(angle) * dist * 1.6)}px`);
    bit.style.setProperty('--dy', `${Math.round(Math.sin(angle) * dist)}px`);
    bit.style.setProperty('--d', `${(i % 4) * 60}ms`);
    bit.dataset.c = String(i % 6);
    box.append(bit);
  }
  return box;
}
