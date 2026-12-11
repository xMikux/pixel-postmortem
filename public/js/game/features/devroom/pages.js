// @ts-check
// 開發者小房間：可以左右翻的圖頁面板（畫架、捲軸、地上的痕跡、羊皮紙、致敬牌）、找不同、相框翻面。
/** @import { Ctx } from '../../../../../types/ctx' */
import { el } from '../../../engine/dom.js';
import { unlock } from '../achievements.js';
import * as R from '../../devroom.js';
import { ACH, isDragon, room, S, store, stored } from './state.js';
import { button, decodedImage, fmtDate, imageUrl, img, kids, listenKeys, openPanel, quoteBlock, sourceLine } from './ui.js';

/**
 * 可以左右翻的圖頁（畫架、捲軸、地上的痕跡、羊皮紙、致敬牌、相框正面）。
 * @param {Ctx} ctx @param {any} exhibit
 * @param {{ sets: any[], set?: number, page?: number, dots?: boolean, hold?: boolean, extra?: (page: any) => Node[], onSpot?: (setIndex: number) => void }} opts
 */
export function pager(ctx, exhibit, opts) {
  const t = ctx.t;
  const { sets } = opts;
  let setIndex = R.clampIndex(opts.set ?? 0, sets.length);
  let pageIndex = opts.page ?? 0;
  let holding = false;

  const root = el('div', 'dr-pager');
  const dots = el('div', 'dr-dots');
  dots.setAttribute('role', 'tablist');
  dots.setAttribute('aria-label', t('devroom.room.rooms'));
  const setName = el('p', 'dr-set');
  const figure = el('figure', 'dr-figure');
  const picture = img('', '');
  const textPage = el('div', 'dr-textpage');
  figure.append(picture, textPage);
  const nav = el('div', 'dr-nav');
  const prev = button(`◀ ${t('devroom.ui.prev')}`, () => go(-1), 'plain-btn dr-prev');
  const next = button(`${t('devroom.ui.next')} ▶`, () => go(1), 'plain-btn dr-next');
  const count = el('span', 'dr-count');
  count.setAttribute('aria-live', 'polite');
  nav.append(prev, count, next);
  const meta = el('div', 'dr-meta');
  const hint = el('p', 'dr-hint');
  const holdBtn = button(t('devroom.room.holdBtn'), () => {}, 'plain-btn dr-hold');
  holdBtn.hidden = true;

  if (opts.dots && sets.length > 1) {
    sets.forEach((set, i) => {
      const dot = button('', () => { setIndex = i; pageIndex = 0; render(); }, 'dr-dot');
      dot.setAttribute('role', 'tab');
      dot.setAttribute('aria-label', set.label ? t(set.label) : String(i + 1));
      dot.title = set.label ? t(set.label) : '';
      dot.dataset.set = set.id;
      dots.append(dot);
    });
    root.append(setName, dots);
  }
  root.append(figure, nav, meta);
  const multi = sets.some((set) => set.pages.length > 1);
  if (opts.hold && multi) {
    const coarse = globalThis.matchMedia?.('(pointer: coarse)')?.matches;
    hint.textContent = coarse ? t('devroom.ui.swipe') : `${t('devroom.ui.hold')}${t('devroom.ui.sep')}${t('devroom.ui.swipe')}`;
    holdBtn.hidden = false;
    root.append(hint, holdBtn);
  } else if (multi) {
    hint.textContent = t('devroom.ui.swipe');
    root.append(hint);
  }

  const pages = () => sets[setIndex].pages;
  /** 最後一次要顯示的頁：圖還在解碼時又翻頁，舊的那張解完就不換上去。 */
  let wanted = /** @type {any} */ (null);
  let dim = /** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined);

  /** 目前這組的前後各一頁先下載、解碼好。 @param {number} index */
  function warm(index) {
    for (const near of [index - 1, index + 1]) {
      const key = pages()[near]?.img;
      if (key) void decodedImage(imageUrl(ctx, key));
    }
  }

  /** @param {any} page */
  function paint(page) {
    if (page?.img) {
      picture.hidden = false;
      textPage.hidden = true;
      const src = imageUrl(ctx, page.img);
      if (picture.getAttribute('src') !== src) picture.src = src;
      picture.alt = page.tag ? t(page.tag) : '';
      figure.classList.toggle('is-small', (room(ctx).images[page.img]?.size?.[0] ?? 640) < 120);
    } else {
      picture.hidden = true;
      textPage.hidden = false;
      textPage.textContent = page ? t(page.caption) : '';
    }
    clearTimeout(dim);
    figure.classList.remove('is-loading');
  }

  /** 換頁：新圖解碼完才換上去（舊圖留到那時候，不會閃一下空白）；第一張或文字頁直接換。 @param {number} index */
  function show(index) {
    const page = pages()[index];
    wanted = page;
    warm(index);
    const src = page?.img ? imageUrl(ctx, page.img) : '';
    if (!src || !picture.getAttribute('src') || picture.hidden || picture.getAttribute('src') === src) {
      paint(page);
      return;
    }
    clearTimeout(dim);
    dim = setTimeout(() => figure.classList.add('is-loading'), 200);
    void decodedImage(src).then(() => {
      if (wanted === page) paint(page);
    });
  }

  function render() {
    const set = sets[setIndex];
    pageIndex = R.clampIndex(pageIndex, set.pages.length);
    const page = set.pages[pageIndex];
    for (const dot of dots.children) dot.setAttribute('aria-selected', String(/** @type {HTMLElement} */ (dot).dataset.set === set.id));
    setName.replaceChildren(...kids(set.book ? img(imageUrl(ctx, set.book), '', 'dr-book') : null, document.createTextNode(set.label ? t(set.label) : '')));
    show(pageIndex);
    figure.classList.remove('is-holding');
    count.textContent = t('devroom.ui.page', { n: pageIndex + 1, total: set.pages.length });
    prev.disabled = pageIndex === 0;
    next.disabled = pageIndex === set.pages.length - 1;
    nav.hidden = set.pages.length <= 1;
    holdBtn.disabled = R.holdTarget(pageIndex) === null;
    const tag = el('p', 'dr-tag', [fmtDate(ctx, page.date, page.time), page.tag ? t(page.tag) : ''].filter(Boolean).join(t('devroom.ui.sep')));
    const caption = page.img ? el('p', 'dr-caption', t(page.caption)) : null;
    const spotBtn = page.spot && exhibit.spot && opts.onSpot
      ? button(t('devroom.room.spotStart'), () => opts.onSpot?.(setIndex), 'px-btn dr-spot-btn') : null;
    meta.replaceChildren(...kids(tag, caption, quoteBlock(ctx, page.quote), ...(opts.extra?.(page) ?? []), sourceLine(ctx, page.source), spotBtn));
    if (S.panel) Object.assign(S.panel, { set: set.id, page: page.id, index: pageIndex });
  }

  /** @param {number} delta */
  function go(delta) {
    const n = pages().length;
    const target = R.stepIndex(pageIndex, delta, n);
    if (target === pageIndex) return;
    pageIndex = target;
    render();
  }

  /** @param {boolean} on */
  function hold(on) {
    const back = R.holdTarget(pageIndex);
    if (on === holding || back === null) return;
    holding = on;
    show(on ? back : pageIndex);
    figure.classList.toggle('is-holding', on);
    if (S.panel) S.panel.holding = on;
  }

  // 手指左右滑
  let start = /** @type {[number, number] | null} */ (null);
  figure.addEventListener('pointerdown', (e) => { start = [e.clientX, e.clientY]; });
  figure.addEventListener('pointerup', (e) => {
    if (!start) return;
    const dir = R.swipeDir(e.clientX - start[0], e.clientY - start[1]);
    start = null;
    if (dir) go(dir);
  });
  figure.addEventListener('pointercancel', () => { start = null; });
  // 手機：按住按鈕看前一版
  holdBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); hold(true); });
  for (const type of ['pointerup', 'pointerleave', 'pointercancel']) holdBtn.addEventListener(type, () => hold(false));

  render();
  return {
    root,
    go,
    hold,
    /** @param {KeyboardEvent} event */
    key(event) {
      if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
        event.preventDefault();
        if (event.type === 'keydown') go(event.code === 'ArrowLeft' ? -1 : 1);
      } else if (event.code === 'Space' && opts.hold) {
        event.preventDefault();
        event.stopPropagation();
        if (event.type === 'keydown' && !event.repeat) hold(true);
        if (event.type === 'keyup') hold(false);
      }
    },
  };
}

/** 一般的圖頁面板（compare、gallery、card）。 @param {Ctx} ctx @param {any} exhibit @param {{ set?: number, page?: number }} [at] */
export function openPages(ctx, exhibit, at = {}) {
  const t = ctx.t;
  const compare = exhibit.panel === 'compare';
  const dragon = isDragon(ctx);
  const p = pager(ctx, exhibit, {
    sets: exhibit.sets,
    set: at.set,
    page: at.page,
    dots: compare || exhibit.sets.length > 1,
    hold: compare,
    onSpot: compare ? (setIndex) => openSpot(ctx, exhibit, setIndex) : undefined,
    extra: (page) => kids(
      page.note ? el('p', 'dr-note', t(page.note)) : null,
      page.more ? el('p', 'dr-caption', t(page.more)) : null,
      page.dragon && dragon ? el('p', 'dr-dragon', t(page.dragon)) : null,
      exhibit.dragonLine && dragon ? el('p', 'dr-dragon', t(exhibit.dragonLine)) : null,
    ),
  });
  const nodes = kids(
    exhibit.intro ? el('p', 'dr-intro', t(exhibit.intro)) : null,
    p.root,
    exhibit.footer ? el('p', 'dr-footer', t(exhibit.footer)) : null,
  );
  openPanel(ctx, t(exhibit.name), nodes, { className: `dr-${exhibit.panel}`, panel: { kind: exhibit.panel, exhibit: exhibit.id } });
  p.root.closest('.dr')?.setAttribute('data-exhibit', exhibit.id);
  listenKeys(ctx, (e) => p.key(e));
}

/** 找不同：第二版與第三版並排，點出兩處。 @param {Ctx} ctx @param {any} exhibit @param {number} setIndex */
export function openSpot(ctx, exhibit, setIndex) {
  const t = ctx.t;
  const spot = room(ctx).spot;
  const set = exhibit.sets[setIndex];
  const pageOf = (/** @type {string} */ key) => set.pages.find((/** @type {any} */ p) => p.img === key);
  let found = stored(ctx).spot.filter((id) => spot.spots.some((/** @type {any} */ s) => s.id === id));
  const status = el('p', 'dr-spot-status');
  status.setAttribute('aria-live', 'polite');
  const pair = el('div', 'dr-spot-pair');
  /** @type {HTMLElement[]} */
  const layers = [];
  for (const key of [spot.before, spot.after]) {
    const page = pageOf(key);
    const fig = el('figure', 'dr-spot-fig');
    const box = el('div', 'dr-spot-box');
    const picture = img(imageUrl(ctx, key), page?.tag ? t(page.tag) : '');
    const marks = el('div', 'dr-spot-marks');
    box.append(picture, marks);
    layers.push(marks);
    fig.append(box, el('figcaption', 'dr-tag', page?.tag ? t(page.tag) : ''));
    box.addEventListener('click', (event) => {
      const rect = picture.getBoundingClientRect();
      const pt = R.toImagePoint(event.clientX - rect.left, event.clientY - rect.top, rect.width, rect.height, spot.size);
      tap(R.spotHit(pt, spot));
    });
    pair.append(fig);
  }

  const drawMarks = () => {
    for (const marks of layers) {
      marks.replaceChildren();
      for (const s of spot.spots.filter((/** @type {any} */ s) => found.includes(s.id))) {
        const ring = el('span', 'dr-spot-ring');
        const [x, y, w, h] = s.rect;
        Object.assign(ring.style, {
          left: `${(x / spot.size[0]) * 100}%`, top: `${(y / spot.size[1]) * 100}%`,
          width: `${(w / spot.size[0]) * 100}%`, height: `${(h / spot.size[1]) * 100}%`,
        });
        ring.title = t(s.label);
        marks.append(ring);
      }
    }
  };
  const list = el('ul', 'dr-spot-list');
  const renderStatus = (/** @type {string} */ extra = '') => {
    const done = R.spotProgress(found, null, spot).done;
    status.textContent = done ? t(spot.done) : [t('devroom.room.spotFound', { n: found.length, total: spot.spots.length }), extra].filter(Boolean).join(t('devroom.ui.gap'));
    list.replaceChildren(...spot.spots.filter((/** @type {any} */ s) => found.includes(s.id)).map((/** @type {any} */ s) => el('li', '', t(s.label))));
    drawMarks();
    if (S.panel) S.panel.spotFound = [...found];
  };
  /** @param {string | null} hit */
  const tap = (hit) => {
    const result = R.spotProgress(found, hit, spot);
    found = result.found;
    store(ctx, { spot: found });
    if (result.done && !ctx.game.inspected.has(R.SPOT_FLAG)) {
      ctx.game.inspected.add(R.SPOT_FLAG);
      ctx.persist();
    }
    if (result.done) unlock(ctx, ACH.spot);
    renderStatus(!hit ? t(spot.miss) : '');
  };

  const back = button(t('devroom.room.spotBack'), () => openPages(ctx, exhibit, { set: setIndex, page: set.pages.length - 1 }), 'plain-btn dr-spot-back');
  openPanel(ctx, t(spot.title), [el('p', 'dr-intro', t(spot.prompt)), pair, status, list, back], {
    className: 'dr-spot', panel: { kind: 'spot', exhibit: exhibit.id, spotFound: [...found] },
  });
  renderStatus();
}

/** 相框：正面是第一張試畫，點一下翻面變成現在的 12 隻小生物。 @param {Ctx} ctx @param {any} exhibit */
export function openFlip(ctx, exhibit) {
  const t = ctx.t;
  const backData = exhibit.back;
  const card = el('div', 'dr-flip');
  const inner = el('div', 'dr-flip-inner');
  const front = el('div', 'dr-face dr-front');
  const backFace = el('div', 'dr-face dr-back');
  const p = pager(ctx, exhibit, { sets: exhibit.sets });
  front.append(p.root);
  const grid = el('div', 'dr-critters');
  for (const key of backData.sprites) grid.append(img(ctx.sprites?.imageUrl?.(key) ?? '', '', 'dr-critter'));
  backFace.append(
    el('h3', 'dr-h', t(backData.title)),
    grid,
    el('p', 'dr-tag', fmtDate(ctx, backData.date, backData.time)),
    el('p', 'dr-caption', t(backData.caption)),
    ...kids(quoteBlock(ctx, backData.quote), sourceLine(ctx, backData.source)),
  );
  inner.append(front, backFace);
  card.append(inner);
  const toggle = button(t('devroom.ui.flip'), () => flip(), 'px-btn dr-flip-btn');
  const flip = () => {
    const on = !card.classList.contains('is-flipped');
    card.classList.toggle('is-flipped', on);
    front.inert = on;
    backFace.inert = !on;
    toggle.textContent = on ? t('devroom.room.flipBack') : t('devroom.ui.flip');
    if (S.panel) S.panel.flipped = on;
  };
  backFace.inert = true;
  openPanel(ctx, t(exhibit.name), [el('p', 'dr-intro', t(exhibit.intro)), card, toggle], {
    className: 'dr-flip-panel', panel: { kind: 'flip', exhibit: exhibit.id, flipped: false },
  });
  listenKeys(ctx, (e) => p.key(e));
}
