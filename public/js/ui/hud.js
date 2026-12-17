// @ts-check
// 畫面上的字與 HUD：上方提示列、下方動作列、提示、大字、浮字、畫布大小。
/** @import { CtxCore, SceneObject } from '../../../types/ctx' */
/** @import { HudApi, Layout } from '../../../types/ui' */
import { coarse, must } from '../engine/dom.js';
import { cameraFor, fitCanvas, FLOAT_MS, FLOAT_RISE, layoutFor } from '../engine/render.js';

const TOAST_MS = 3200;

/** 調查按鈕上的動詞。 @param {SceneObject | null} obj */
function verbOf(obj) {
  if (obj?.door) return 'ui.enter';
  if (obj?.fragment) return 'ui.replay';
  if (obj?.verb === 'talk') return 'ui.talk';
  return 'ui.inspect';
}

/** 動作列上的名字。看不見的彩蛋沒有 label（畫面上不標），用 focusLabel。 @param {SceneObject} obj */
export function labelOf(obj) {
  if (obj.act && obj.cleared && obj.clearedLabel) return obj.clearedLabel;
  return obj.focusLabel ?? obj.label;
}

/** 同一個位置連續冒浮字時，新的一行要比還在飄的那一行高多少（世界 px，約一行字高＋空隙）。 */
export const FLOAT_GAP = 13;

/**
 * 新浮字的 y：同一個點（±24 px）還有沒消失的浮字，就疊在最上面那一行的上方，不糊在一起。
 * 舊浮字現在的位置＝y − 已經飄的距離；之後兩行一起往上飄，間距不變。
 * @param {{ x: number, y: number, at: number }[]} floats @param {number} x @param {number} y @param {number} now
 */
export function stackFloatY(floats, x, y, now) {
  let top = y;
  for (const f of floats) {
    const age = now - f.at;
    if (age < 0 || age > FLOAT_MS || Math.abs(f.x - x) > 24 || f.y > y + 4 || f.y < y - 4 * FLOAT_GAP) continue;
    const current = f.y - (age / FLOAT_MS) * FLOAT_RISE;
    top = Math.min(top, current - FLOAT_GAP);
  }
  return Math.max(top, y - 3 * FLOAT_GAP);
}

/** @type {(() => void) | null} 目前這一份 HUD 的「收起提示條與橫幅」 */
let hideMessages = null;

/** 回到標題：遊戲畫面上的提示條（#toast）與橫幅（#banner）收起來，還沒到的收起計時器清掉（title.js 呼叫）。 */
export function clearHudMessages() {
  hideMessages?.();
}

/**
 * createGame 最先建它：ctx 這時只有核心的部分（cameraTarget 由功能模組之後才設）。
 * @param {CtxCore & Partial<Pick<HudApi, 'cameraTarget'>>} ctx @returns {HudApi}
 */
export function createHud(ctx) {
  const t = ctx.t;
  /** @type {{ x: number, y: number, text: string, at: number, color?: string }[]} */
  const floats = [];
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let toastTimer;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let bannerTimer;
  /** @type {{ lang: string, focusId: string, cleared: boolean | undefined, open: boolean, verb: string, sheetOpen: boolean } | null} */
  let dock = null;

  /** 依目前的語言與場景重填畫面上的字（換語言、換場景時）。 */
  function renderText() {
    must('scene-name').textContent = t(ctx.game.scene.name);
    must('tip').textContent = coarse() ? t('ui.hintTouch') : t('ui.hintKeys');
    must('menu-btn').textContent = t('ui.menu');
    must('map-btn').textContent = t('ui.map');
    must('bag-btn').textContent = t('ui.bag');
    must('dialogue-next').textContent = t('ui.dialogNext');
    must('hud-tag').textContent = t('ui.replayTag');
    must('hud-quit').textContent = t('ui.quit');
    ctx.canvas.setAttribute('aria-label', t('ui.canvasLabel'));
    ctx.features.emit('onRenderText');
    dock = null;
    updateDock();
  }

  /** 下方動作列：目前面對的東西與按鈕上的動詞（有變才改 DOM）。 */
  function updateDock() {
    const focus = ctx.focus;
    const { open, lastLine } = ctx.dialog;
    const sheetOpen = ctx.sheet.isOpen;
    const verb = open ? (lastLine ? 'ui.close' : 'ui.dialogNextLabel') : verbOf(focus);
    const { lang } = ctx.i18n;
    const focusId = focus?.id ?? '';
    const cleared = focus?.cleared;
    if (dock && dock.lang === lang && dock.focusId === focusId && dock.cleared === cleared
      && dock.open === open && dock.verb === verb && dock.sheetOpen === sheetOpen) return;
    dock = { lang, focusId, cleared, open, verb, sheetOpen };
    const btn = /** @type {HTMLButtonElement} */ (must('act-btn'));
    btn.textContent = t(verb);
    btn.disabled = sheetOpen || (!open && !focus);
    must('dock-focus').textContent = focus ? t(/** @type {string} */ (labelOf(focus))) : t('ui.nothing');
    must('dock-focus').style.color = focus ? 'var(--gold)' : 'var(--mist)';
  }

  function resize() {
    // 設定面板的「像素完美」（features/display.js 設 ctx.pixelPerfect）：只用整數倍；預設填滿視窗
    // 非觸控的筆電（1366×657 這類）也整個場景、小數倍率
    const layout = layoutFor(innerWidth, innerHeight, ctx.world, { pixelPerfect: Boolean(ctx.pixelPerfect), touch: coarse() });
    ctx.layout = layout;
    fitCanvas(ctx.canvas, layout.viewW, layout.viewH, layout.scale);
    const app = must('app');
    app.style.setProperty('--bar-w', layout.whole ? `${layout.width}px` : '100%');
    app.style.setProperty('--stage-w', `${Math.round(layout.viewW * layout.scale)}px`);
    app.style.setProperty('--stage-h', `${Math.round(layout.viewH * layout.scale)}px`);
    app.style.setProperty('--k', layout.whole ? String(layout.scale / 2) : '1');
    app.classList.toggle('is-whole', layout.whole);
    app.classList.toggle('is-compact', Boolean(layout.compact)); // 手機橫放：兩條列併成一條（game.css）
    ctx.redraw?.(); // 面板開著、迴圈停著時：照新的大小再畫一幀
  }

  /**
   * 縮放＋鏡頭位置。鏡頭平常跟著玩家；功能模組把 ctx.cameraTarget 設成一個世界座標時改跟著那一點（例如防守重跑時跟著影子）。
   * @returns {Layout & { camX: number, camY: number }}
   */
  function view() {
    return { ...ctx.layout, ...cameraFor(ctx.cameraTarget ?? ctx.game.player.pos, ctx.layout, ctx.world) };
  }

  /** @param {string} text */
  function showToast(text) {
    const el = must('toast');
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, TOAST_MS);
  }

  /** @param {string} text @param {boolean} [red] @param {number} [ms] */
  function showBanner(text, red = false, ms = 1600) {
    const el = must('banner');
    el.textContent = text;
    el.classList.toggle('is-red', red);
    el.hidden = false;
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => { el.hidden = true; }, ms);
  }

  hideMessages = () => {
    clearTimeout(toastTimer);
    clearTimeout(bannerTimer);
    toastTimer = bannerTimer = undefined;
    must('toast').hidden = true;
    must('banner').hidden = true;
  };

  /** 場景上的浮字（世界座標）。 @param {number} x @param {number} y @param {string} text @param {string} [color] */
  function addFloat(x, y, text, color) {
    const at = performance.now();
    floats.push({ x, y: stackFloatY(floats, x, y, at), text, at, color });
    if (floats.length > 12) floats.shift();
  }

  function clearFloats() {
    floats.length = 0;
  }

  return {
    floats, renderText, updateDock, resize, view, showToast, showBanner, addFloat, clearFloats,
    /** @type {[number, number] | null} 鏡頭要跟的點；null＝跟著玩家 */
    cameraTarget: null,
  };
}
