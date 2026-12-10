// @ts-check
/** @import { Ctx } from '../../../types/ctx' */
import { $ } from './dom.js';

const DRAG_THRESHOLD = 10; // CSS px；超過才算拖曳
const FULL_SPEED_RADIUS = 36; // CSS px

/**
 * 左半畫布的觸控：放開才確認輕點，超過門檻後則持續輸出速度，直到原本的手指放開。
 * @param {Ctx} ctx
 * @param {(x: number, y: number) => void} tap
 */
export function bindJoystick(ctx, tap) {
  const { canvas } = ctx;
  const overlay = $('joystick');
  /** @type {{ id: number, x: number, y: number, dialog: boolean, dragged: boolean } | null} */
  let touch = null;
  /** @type {[number, number] | null} */
  let direction = null;
  let frozen = false;

  function reset() {
    const id = touch?.id;
    touch = null;
    direction = null;
    overlay.hidden = true;
    if (id !== undefined && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  }

  /** @param {PointerEvent} event */
  function start(event) {
    if (event.pointerType !== 'touch') return false;
    if (touch) return true; // 其他指頭可以按 HUD，但不能搶畫布輸入
    if (ctx.joystickEnabled === false) return false;
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    if (x >= rect.width / 2) return false;
    touch = { id: event.pointerId, x: event.clientX, y: event.clientY, dialog: ctx.dialog.open, dragged: false };
    canvas.setPointerCapture(touch.id);
    overlay.style.left = `${x}px`;
    overlay.style.top = `${event.clientY - rect.top}px`;
    return true;
  }

  function canContinue() {
    return ctx.running && !ctx.busy && !ctx.sheet.isOpen && ctx.joystickEnabled !== false
      && touch?.dialog === ctx.dialog.open;
  }

  /** @param {PointerEvent} event */
  function move(event) {
    if (!touch || touch.id !== event.pointerId) return;
    if (!canContinue()) { reset(); return; }
    const x = event.clientX - touch.x;
    const y = event.clientY - touch.y;
    const distance = Math.hypot(x, y);
    if (!touch.dragged && distance <= DRAG_THRESHOLD) return;
    touch.dragged = true;
    if (ctx.dialog.open || ctx.replaying() || frozen) return;
    if (!direction) {
      const player = ctx.game.player;
      player.target = null;
      player.targetObj = null;
      player.marker = null;
      overlay.hidden = false;
    }
    const scale = Math.max(distance, FULL_SPEED_RADIUS);
    direction = [x / scale, y / scale];
    overlay.style.setProperty('--stick-x', `${direction[0] * FULL_SPEED_RADIUS}px`);
    overlay.style.setProperty('--stick-y', `${direction[1] * FULL_SPEED_RADIUS}px`);
  }

  /** @param {PointerEvent} event */
  function end(event) {
    if (!touch || touch.id !== event.pointerId) return;
    const { x, y, dragged } = touch;
    const isTap = !dragged && Math.hypot(event.clientX - x, event.clientY - y) <= DRAG_THRESHOLD && canContinue();
    reset();
    if (isTap) tap(x, y);
  }

  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', end);
  for (const type of /** @type {const} */ (['pointercancel', 'lostpointercapture'])) {
    canvas.addEventListener(type, (event) => { if (touch?.id === event.pointerId) reset(); });
  }

  return {
    start, reset,
    /** @param {boolean} blocked 這一幀遊戲的移動是否暫停 */
    sample(blocked) {
      frozen = blocked;
      if (touch && (!canContinue() || (direction && (frozen || ctx.replaying())))) reset();
      return direction;
    },
  };
}
