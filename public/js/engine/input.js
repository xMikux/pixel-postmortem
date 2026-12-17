// @ts-check
// 鍵盤、觸控、滑鼠與上下兩條列上的按鈕。走路的按鍵記在 ctx.held，遊戲迴圈每一幀讀。
/** @import { Ctx } from '../../../types/ctx' */
import { $, must } from './dom.js';
import { approachPoint, floorTarget, pickObject, withinReach } from './world.js';
import { objectHeight, toWorldPoint } from './render.js';
import { bindJoystick } from './joystick.js';

export const KEY_DIRS = /** @type {Record<string, [number, number]>} */ ({
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
  KeyW: [0, -1], KeyS: [0, 1], KeyA: [-1, 0], KeyD: [1, 0],
});

/** @param {Set<string>} held @returns {[number, number]} */
export function keyDirection(held) {
  let x = 0;
  let y = 0;
  for (const code of held) {
    const dir = KEY_DIRS[code];
    if (dir) { x += dir[0]; y += dir[1]; }
  }
  return [x, y];
}

const ACTIVATE_KEYS = new Set(['Space', 'Enter', 'NumpadEnter']);
const CONTROLS = 'button, a[href], input, textarea, select, summary, [contenteditable=""], [contenteditable="true"], [role="tab"], [role="radio"], [role="button"]';
const TEXT_FIELDS = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';

/** 事件目標是不是（或在）某種元素裡。 @param {EventTarget | null} target @param {string} selector */
function within(target, selector) {
  return target instanceof Element && Boolean(target.closest(selector));
}

/** 這顆按鈕是不是用鍵盤（Tab）移過去的；滑鼠點過留下的焦點不算。 @param {EventTarget | null} target */
function keyboardFocused(target) {
  if (!(target instanceof Element)) return false;
  try {
    return target.matches(':focus-visible');
  } catch {
    return true; // 不支援 :focus-visible 的瀏覽器：照舊交給按鈕
  }
}

/**
 * 空白鍵／Enter 要不要交給聚焦的元素自己處理（而不是在遊戲裡調查、翻對話）。
 * - 文字欄位（例如取名）一律交給欄位。
 * - 遊戲畫面上的按鈕（上方列、下方動作列）：用鍵盤移過去的才交給按鈕；滑鼠點過留下的焦點不算（試玩回饋）。
 * - 其他按鈕、連結照舊交給它們，免得按一次觸發兩次。
 * @param {EventTarget | null} target
 */
export function keyBelongsToControl(target) {
  if (within(target, TEXT_FIELDS)) return true;
  if (!within(target, CONTROLS)) return false;
  if (within(target, '#tipbar, #dock')) return keyboardFocused(target);
  return true;
}

/** @param {Ctx} ctx @param {(point: [number, number]) => unknown} objectAt */
function bindCanvasHover(ctx, objectAt) {
  const { canvas } = ctx;
  /** @type {DOMRect | null} */
  let rect = null;
  let layout = ctx.layout;
  /** @type {PointerEvent | null} */
  let pending = null;
  /** @type {number | null} */
  let frame = null;

  function invalidateRect() { rect = null; }
  // #board 置中畫布，自己縮放時即使畫布大小相同，畫布的位置也可能變。
  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(invalidateRect);
    observer.observe(canvas);
    const board = $('board');
    if (board) observer.observe(board);
  }
  addEventListener('resize', invalidateRect);
  addEventListener('orientationchange', invalidateRect);
  addEventListener('scroll', invalidateRect, { capture: true, passive: true });
  document.addEventListener('fullscreenchange', invalidateRect);
  // 手機位址列、縮放或平移可能只影響 visual viewport。
  globalThis.visualViewport?.addEventListener('resize', invalidateRect);
  globalThis.visualViewport?.addEventListener('scroll', invalidateRect);

  function hover() {
    frame = null;
    const event = pending;
    pending = null;
    if (!event || !ctx.running) return;
    // 遊戲設定會同步重排版，可能早於 ResizeObserver 的通知。
    if (layout !== ctx.layout) {
      layout = ctx.layout;
      invalidateRect();
    }
    rect ??= canvas.getBoundingClientRect();
    const point = toWorldPoint(event.clientX, event.clientY, rect, ctx.view());
    canvas.classList.toggle('is-pointer', Boolean(objectAt(point)));
  }

  canvas.addEventListener('pointermove', (event) => {
    if (!ctx.running || event.pointerType !== 'mouse') return;
    pending = event;
    if (frame === null) frame = requestAnimationFrame(hover);
  });
  canvas.addEventListener('pointerleave', (event) => {
    if (event.pointerType !== 'mouse') return;
    pending = null;
    canvas.classList.remove('is-pointer');
  });
}

/** @param {Ctx} ctx createGame 的 ctx */
export function bindInput(ctx) {
  const { canvas, game, sheet, world } = ctx;
  const held = ctx.held;

  /** @param {[number, number]} point */
  function objectAt(point) {
    return pickObject(point, ctx.visible, world.tapRadius, (obj) => objectHeight(obj, ctx.sprites, world.spriteScale));
  }

  /** @param {number} x @param {number} y @param {boolean} fromCanvasTouch */
  function tapCanvas(x, y, fromCanvasTouch) {
    if (!ctx.running || ctx.busy || sheet.isOpen) return;
    if (ctx.dialog.open) {
      ctx.dialog.advance(performance.now());
      return;
    }
    // 點擊用當下的座標與畫布位置，包含觀察器還沒通知的排版變動。
    const point = toWorldPoint(x, y, canvas.getBoundingClientRect(), ctx.view());
    const player = game.player;
    const obj = objectAt(point);
    if (obj) {
      if (withinReach(player.pos, obj, world.reach)) {
        ctx.interact(obj, fromCanvasTouch);
        return;
      }
      player.target = approachPoint(player.pos, obj, world.standOff, game.scene);
      player.targetObj = obj;
      player.targetFromCanvasTouch = fromCanvasTouch;
      player.marker = null;
    } else {
      player.target = floorTarget(point, game.scene);
      player.targetObj = null;
      player.marker = player.target;
    }
  }

  const joystick = bindJoystick(ctx, (x, y) => tapCanvas(x, y, true));
  canvas.addEventListener('pointerdown', (/** @type {PointerEvent} */ event) => {
    if (!ctx.running || ctx.busy || sheet.isOpen) return;
    event.preventDefault();
    if (!joystick.start(event)) tapCanvas(event.clientX, event.clientY, event.pointerType === 'touch');
  });

  // 取消瀏覽器合成的 click，免得同一次點擊按到剛開啟的面板按鈕。
  const dialogue = must('dialogue');
  for (const node of [canvas, dialogue]) {
    node.addEventListener('touchstart', (event) => event.preventDefault(), { passive: false });
  }

  bindCanvasHover(ctx, objectAt);

  dialogue.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    if (!sheet.isOpen) ctx.dialog.advance(performance.now());
  });

  function activate() {
    if (!ctx.running || sheet.isOpen) return;
    if (ctx.dialog.open) ctx.dialog.advance(performance.now());
    else ctx.interact(ctx.focus);
  }

  const act = /** @type {HTMLButtonElement} */ (must('act-btn'));
  const clickAct = () => {
    activate();
    act.blur(); // 之後的空白鍵交給對話框
  };
  act.addEventListener('click', clickAct);
  // 搖桿那根手指還按著時，瀏覽器不一定會替第二根手指發 click。
  act.addEventListener('touchstart', (event) => {
    if (event.touches.length > 1) event.preventDefault();
  }, { passive: false });
  act.addEventListener('pointerup', (event) => {
    if (event.pointerType !== 'touch' || event.isPrimary || act.disabled) return;
    // 觸控的隱含指標捕捉會把放開事件送回按鈕，滑出按鈕再放開時不執行。
    const hit = document.elementFromPoint(event.clientX, event.clientY);
    if (act.contains(hit)) clickAct();
  });
  must('menu-btn').addEventListener('click', (event) => {
    ctx.openMenu(); // 選單面板：成就、設定、回標題（panels.js）
    /** @type {HTMLElement} */ (event.currentTarget).blur();
  });
  must('map-btn').addEventListener('click', (event) => {
    ctx.openMap();
    /** @type {HTMLElement} */ (event.currentTarget).blur();
  });
  must('bag-btn').addEventListener('click', (event) => {
    ctx.openBag();
    /** @type {HTMLElement} */ (event.currentTarget).blur();
  });

  /** @param {KeyboardEvent} event */
  function sheetKeydown(event) {
    held.clear();
    if (event.code === 'Escape') sheet.dismiss();
    else if (ACTIVATE_KEYS.has(event.code) && !event.defaultPrevented
      && !(within(event.target, '#sheet') && within(event.target, CONTROLS))) {
      // 面板裡沒有聚焦控制項時，空白鍵／Enter 按預設按鈕。沒有預設按鈕的面板仍可用空白鍵捲動。
      if (!event.repeat && sheet.activateDefault?.()) event.preventDefault();
    }
  }

  addEventListener('keydown', (event) => {
    if (!ctx.running) return;
    if (sheet.isOpen) return sheetKeydown(event);
    if (ACTIVATE_KEYS.has(event.code)) {
      if (event.defaultPrevented || keyBelongsToControl(event.target)) return;
      // 遊戲層優先：滑鼠點過的 HUD 按鈕還留著焦點時，不讓它再被空白鍵按一次
      if (event.target instanceof HTMLElement && event.target !== document.body) event.target.blur();
      event.preventDefault();
      if (event.repeat) return;
      activate();
      return;
    }
    if (event.code === 'Escape' && ctx.dialog.open) {
      ctx.dialog.close();
      return;
    }
    if (event.code === 'KeyM' && !ctx.dialog.open) { ctx.openMap(); return; }
    if ((event.code === 'KeyB' || event.code === 'KeyI') && !ctx.dialog.open) { ctx.openBag(); return; }
    if (KEY_DIRS[event.code]) {
      event.preventDefault();
      held.add(event.code);
    }
  });
  addEventListener('keyup', (event) => held.delete(event.code));
  addEventListener('blur', () => { held.clear(); joystick.reset(); });
  addEventListener('resize', () => { joystick.reset(); ctx.resize(); });
  // 關閉分頁時兩個事件都可能到，先到的負責存檔。
  let savedOnHide = false;
  function hidePage() {
    joystick.reset();
    if (!ctx.running || savedOnHide) return;
    savedOnHide = true;
    ctx.persist();
  }
  addEventListener('pagehide', hidePage);
  addEventListener('pageshow', () => { savedOnHide = false; });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hidePage();
    else savedOnHide = false;
  });
  return joystick.sample;
}
