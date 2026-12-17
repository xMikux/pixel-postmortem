// @ts-check
/** @import { Ctx } from '../../../types/ctx' */
import { el, stopKeys } from '../engine/dom.js';
import { asObject } from '../engine/util.js';

const SWIPE_PX = 56;

/** @param {number} index @param {number} total */
export function slideIndex(index, total) {
  return Math.min(total - 1, Math.max(0, index));
}

/**
 * @param {Ctx} ctx
 * @param {{
 *   kind: string, className: string, pageKey: string, prefix: string, titleKey?: string,
 *   pages: readonly string[], start: number, keyboard: { keys: ((event: KeyboardEvent) => void) | null },
 *   still?: boolean, footer?: HTMLElement, renderPage: (id: string, body: HTMLElement) => Node[],
 *   onPage: (id: string, index: number) => void, onDetached: () => void,
 *   onClose?: () => void, onRemoved?: () => void,
 * }} options
 */
export function openSlidePanel(ctx, options) {
  const { sheet, t } = ctx;
  const { kind, className, pageKey, prefix, pages, keyboard, renderPage } = options;
  const last = pages.length - 1;
  let index = slideIndex(options.start, pages.length);
  const wrap = el('div', className);
  if (options.still) wrap.classList.add('is-still');
  wrap.dataset[pageKey] = pages[index];
  const head = el('h3', 'slide-title');
  const body = el('div', 'slide-page');
  const nav = el('nav', 'slide-nav');
  nav.setAttribute('aria-label', t(`${prefix}.nav.label`));
  const prev = el('button', `plain-btn ${className}-prev`, t(`${prefix}.nav.prev`));
  const next = el('button', `px-btn ${className}-next`);
  prev.type = 'button';
  next.type = 'button';
  const where = el('div', 'slide-where');
  const dots = el('span', 'slide-dots');
  dots.setAttribute('aria-hidden', 'true');
  for (const id of pages) {
    const dot = el('i');
    dot.dataset[pageKey] = id;
    dots.append(dot);
  }
  const count = el('span', 'slide-count');
  count.setAttribute('aria-live', 'polite');
  where.append(dots, count, el('span', 'slide-keys', t(`${prefix}.nav.keys`)));
  nav.append(prev, where, next);
  if (options.footer) nav.append(options.footer);
  wrap.append(head, body, nav);

  function render() {
    const id = pages[index];
    wrap.dataset[pageKey] = id;
    head.textContent = t(`${prefix}.${pageKey}.${id}`);
    body.replaceChildren(...renderPage(id, body));
    prev.disabled = index === 0;
    next.textContent = t(`${prefix}.nav.${index === last ? 'done' : 'next'}`);
    sheet.setBodyExit?.(index === last);
    count.textContent = t(`${prefix}.nav.pageOf`, { n: index + 1, total: pages.length });
    [...dots.children].forEach((dot, i) => dot.classList.toggle('is-on', i === index));
    const scroller = wrap.closest('#sheet-body');
    if (scroller) scroller.scrollTop = 0;
    options.onPage(id, index);
  }

  /** @param {number} delta */
  function go(delta) {
    const to = slideIndex(index + delta, pages.length);
    if (to === index) return;
    index = to;
    render();
  }

  prev.addEventListener('click', () => go(-1));
  next.addEventListener('click', () => {
    if (index === last) sheet.dismiss();
    else go(1);
  });

  /** @type {{ x: number, y: number } | null} */
  let touch = null;
  wrap.addEventListener('touchstart', (event) => {
    const point = event.touches.length === 1 ? event.touches[0] : null;
    touch = point ? { x: point.clientX, y: point.clientY } : null;
  }, { passive: true });
  wrap.addEventListener('touchend', (event) => {
    const point = event.changedTouches[0];
    if (!touch || !point) return;
    const dx = point.clientX - touch.x;
    const dy = point.clientY - touch.y;
    touch = null;
    if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 2) go(dx < 0 ? 1 : -1);
  }, { passive: true });

  const detach = () => {
    stopKeys(keyboard);
    options.onDetached();
  };
  sheet.showPanel({
    kind, title: t(options.titleKey ?? `${prefix}.title`), nodes: [wrap], className: `${className}-body`,
    onClose: options.onClose,
    onRemoved: () => { detach(); options.onRemoved?.(); },
  });
  render();
  next.focus();

  stopKeys(keyboard);
  keyboard.keys = (event) => {
    if (sheet.kind !== kind) {
      detach();
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.code === 'Escape') {
      // 核心只在遊戲迴圈運行時處理 Escape。
      if (!ctx.running) sheet.dismiss();
      return;
    }
    const delta = { ArrowRight: 1, KeyD: 1, PageDown: 1, ArrowLeft: -1, KeyA: -1, PageUp: -1, Home: -pages.length, End: pages.length }[event.code];
    if (!delta) return;
    event.preventDefault();
    go(delta);
  };
  addEventListener('keydown', keyboard.keys);
}

/**
 * @param {Ctx} ctx
 * @param {{
 *   label: string, enabled: () => boolean, setEnabled: (on: boolean) => void,
 *   note: (on: boolean) => string, noteId?: string,
 *   displayName?: string,
 * }} options
 */
export function switchSection(ctx, options) {
  const { label, enabled, setEnabled, noteId, displayName } = options;
  const section = el('section', displayName ? 'menu-section menu-display' : 'menu-section');
  const heading = el('p', 'menu-heading', ctx.t(label));
  const button = el('button', displayName ? 'fx-btn display-switch' : 'fx-btn');
  button.type = 'button';
  button.setAttribute('role', 'switch');
  const note = el('p', 'menu-note');
  /** @type {HTMLElement} */
  let state = button;
  if (displayName) {
    heading.id = 'menu-display-label';
    const name = el('span', undefined, ctx.t(displayName));
    name.id = 'display-switch-name';
    state = el('span');
    state.setAttribute('aria-hidden', 'true');
    button.setAttribute('aria-labelledby', `${heading.id} ${name.id}`);
    button.append(name, state);
    note.setAttribute('aria-live', 'polite');
  } else {
    button.setAttribute('aria-label', heading.textContent ?? '');
    if (noteId) {
      note.id = noteId;
      button.setAttribute('aria-describedby', noteId);
    }
  }

  function render() {
    const on = enabled();
    button.setAttribute('aria-checked', String(on));
    state.textContent = ctx.t(on ? 'display.on' : 'display.off');
    note.textContent = options.note(on);
  }

  button.addEventListener('click', () => {
    setEnabled(!enabled());
    render();
  });
  section.append(heading, button, note);
  render();
  return section;
}

/** @param {Ctx} ctx @param {string} id @param {boolean} disabled */
export function saveDisabledSwitch(ctx, id, disabled) {
  if ((asObject(ctx.featureData(id)).enabled === false) !== disabled) {
    ctx.setFeatureData(id, disabled ? { enabled: false } : undefined);
  }
}

/** @param {string} name @param {string | null} description @param {HTMLImageElement | null} [image] */
export function bookCellContent(name, description, image = null) {
  const title = el('strong', undefined, name);
  const nodes = image ? [image, title] : [title];
  if (description === null) return nodes;
  const summary = el('summary');
  summary.append(...nodes);
  const details = el('details', 'book-detail');
  details.append(summary, el('span', 'book-detail-text', description));
  // 展開的格子橫跨整列：樣式表用 :has() 選，不支援的瀏覽器靠這個 class
  details.addEventListener('toggle', () => { details.parentElement?.classList.toggle('is-open', details.open); });
  return [details];
}
