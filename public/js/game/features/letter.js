// @ts-check
// 山頂神域的「給玩家的一封信」：謝幕後才出現在拜殿左前方，第一次出現時上方提示條說一次，調查時打開信紙面板。
// 不算成就、不算彩蛋、不送統計事件；只在存檔的 inspected 記 sanctum/letter（讀過）與 sanctum/letter-hint（提示過）。
/** @import { Ctx, SceneObject } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { el } from '../../engine/dom.js';
import { inspectKey } from '../save.js';
import { FINALE_FLAG, SANCTUM } from '../festival-state.js';
import { registerToastBlocker } from './achievements.js';

export const LETTER = 'letter';
export const HINT = 'letter-hint';
export const PARAGRAPHS = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'];
export const LETTER_DATE = '2026-12-11';
const READ_FLAG = inspectKey(SANCTUM, LETTER);
const HINT_FLAG = inspectKey(SANCTUM, HINT);
/** 跟提示條一樣在畫面上方的元素：顯示著就先不提示，免得蓋住。 */
const TOP_NODES = ['toast', 'egg-toast', 'banner', 'ach-toast'];

/** @param {ReadonlySet<string>} inspected */
export const letterShown = (inspected) => inspected.has(FINALE_FLAG);

/** @param {Ctx} ctx */
const hintPending = (ctx) => ctx.game.sceneId === SANCTUM && !ctx.replaying()
  && letterShown(ctx.game.inspected) && !ctx.game.inspected.has(HINT_FLAG);

/** @param {string} id */
function nodeShown(id) {
  if (typeof globalThis.document?.getElementById !== 'function') return false;
  const node = document.getElementById(id);
  return Boolean(node) && !node?.hidden;
}

/** 信紙：每段一個 <p>，最後是日期與署名（繁中同一行，英文各一行）。 @param {Ctx} ctx */
export function letterNodes(ctx) {
  const t = ctx.t;
  const paper = el('article', 'letter-paper');
  for (const key of PARAGRAPHS) paper.append(el('p', '', t(`${LETTER}.${key}`)));
  const sign = el('p', 'letter-sign');
  const date = el('time', '', t(`${LETTER}.date`));
  date.dateTime = LETTER_DATE;
  sign.append(date);
  if (ctx.i18n.lang === 'zh-TW') sign.append('　');
  else sign.append(el('br'));
  sign.append(t(`${LETTER}.sign`));
  paper.append(sign);
  return [paper];
}

/** @param {Ctx} ctx */
function openLetter(ctx) {
  ctx.sheet.showPanel({
    kind: LETTER, title: ctx.t(`${LETTER}.title`), nodes: letterNodes(ctx), className: 'letter-panel',
    buttons: [{ label: ctx.t(`${LETTER}.close`), onClick: () => {
      if (!ctx.game.inspected.has(READ_FLAG)) ctx.markInspected(LETTER, SANCTUM);
    } }],
  });
}

export default defineFeature({
  id: LETTER,
  scenes: { objects: [SANCTUM], onInteract: [SANCTUM], tick: [SANCTUM] },

  /** 提示條還沒出現前，成就提示先等，讓「多了一封信」先講。 */
  init() {
    registerToastBlocker(hintPending);
  },

  /** 謝幕前把信從場景拿掉（不畫、不擋路、不能調查）。 @param {Ctx} ctx @param {SceneObject[]} list */
  objects(ctx, list) {
    return letterShown(ctx.game.inspected) ? list : list.filter((obj) => obj.id !== LETTER);
  },

  /** @param {Ctx} ctx @param {SceneObject} obj */
  onInteract(ctx, obj) {
    if (obj.id !== LETTER || ctx.replaying() || !letterShown(ctx.game.inspected)) return false;
    openLetter(ctx);
    return true;
  },

  /** 信出現後第一次有空檔（沒有面板、對話框、過場，上方沒有別的提示）就提示一次。 @param {Ctx} ctx @param {{frozen: boolean}} info */
  tick(ctx, { frozen }) {
    if (frozen || !hintPending(ctx) || TOP_NODES.some(nodeShown)) return;
    ctx.markInspected(HINT, SANCTUM);
    ctx.showToast(ctx.t(`${LETTER}.appeared`));
  },

  /** 自動化測試用。 @param {Ctx} ctx @param {Record<string, any>} snap */
  snapshot(ctx, snap) {
    const inspected = ctx.game.inspected;
    return { ...snap, letter: { shown: letterShown(inspected), read: inspected.has(READ_FLAG), hinted: inspected.has(HINT_FLAG) } };
  },
});
