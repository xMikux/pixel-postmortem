// @ts-check
// 開發者小房間：可以左右翻的圖頁面板（畫架、捲軸、地上的痕跡、羊皮紙、致敬牌）、找不同、相框翻面。
/** @import { Ctx } from '../../../../../types/ctx' */
import { el, stopKeys } from '../../../engine/dom.js';
import { persistWithUnlocks, unlock } from '../achievements.js';
import { spotHit, spotProgress, toImagePoint } from './rules/exhibits.js';
import { clampIndex, holdTarget, stepIndex, swipeDir } from './rules/pages.js';
import { SPOT_FLAG } from '../../devroom/progress.js';
import { ACH, ID, isDragon, room, S, store, stored } from './state.js';
import { button, decodedImage, fmtDate, forgetImage, imageUrl, img, kids, listenKeys, openPanel, quoteBlock, sourceLine } from './ui.js';

/** 等新圖超過這麼久才把舊圖調暗、超過這麼久就放棄（毫秒）。 */
const DIM_MS = 200;
const LOAD_LIMIT_MS = 8000;

/**
 * 翻頁器的畫面（只建 DOM、不管狀態）：組名與圓點、圖、翻頁列、載入失敗的提示、說明、操作提示與「按住看前一版」。
 * 按上一頁／下一頁呼叫 step(delta)，點圓點呼叫 pick(組的索引)。
 * @param {Ctx} ctx @param {{ sets: any[], dots?: boolean, hold?: boolean }} opts
 * @param {{ step: (delta: number) => void, pick: (setIndex: number) => void }} actions
 */
function buildPagerView(ctx, opts, { step, pick }) {
  const t = ctx.t;
  const { sets } = opts;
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
  const prev = button(`◀ ${t('devroom.ui.prev')}`, () => step(-1), 'plain-btn dr-prev');
  const next = button(`${t('devroom.ui.next')} ▶`, () => step(1), 'plain-btn dr-next');
  const count = el('span', 'dr-count');
  count.setAttribute('aria-live', 'polite');
  nav.append(prev, count, next);
  const meta = el('div', 'dr-meta');
  const hint = el('p', 'dr-hint');
  const holdBtn = button(t('devroom.room.holdBtn'), () => {}, 'plain-btn dr-hold');
  holdBtn.hidden = true;

  if (opts.dots && sets.length > 1) {
    sets.forEach((set, i) => {
      const dot = button('', () => pick(i), 'dr-dot');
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
  const note = el('p', 'dr-loadfail');
  note.setAttribute('role', 'status');
  note.hidden = true;
  nav.after(note);
  return { root, dots, setName, figure, picture, textPage, nav, prev, next, count, meta, holdBtn, note };
}

/**
 * 可以左右翻的圖頁（畫架、捲軸、地上的痕跡、羊皮紙、致敬牌、相框正面）。
 * @param {Ctx} ctx @param {any} exhibit
 * @param {{ sets: any[], set?: number, page?: number, dots?: boolean, hold?: boolean, extra?: (page: any) => Node[], onSpot?: (setIndex: number) => void }} opts
 */
export function pager(ctx, exhibit, opts) {
  const t = ctx.t;
  const { sets } = opts;
  let setIndex = clampIndex(opts.set ?? 0, sets.length);
  let pageIndex = opts.page ?? 0;
  let holding = false;
  const { root, dots, setName, figure, picture, textPage, nav, prev, next, count, meta, holdBtn, note } = buildPagerView(ctx, opts, {
    step: (delta) => go(delta),
    pick: (i) => {
      setIndex = i;
      pageIndex = 0;
      render();
    },
  });

  const pages = () => sets[setIndex].pages;
  // setIndex／pageIndex 是「想看的頁」；shownSet／shownPage 是畫面上實際顯示的頁。新圖解碼完才讓兩者對上。
  let shownSet = setIndex;
  let shownPage = clampIndex(pageIndex, sets[setIndex].pages.length);
  /** 換頁與「按住看上一版」各有一條請求：n 每次遞增，晚到的舊請求靠它丟掉。 */
  const makeChannel = () => ({ n: 0, dim: /** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined), limit: /** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined) });
  const flip = makeChannel();
  const peek = makeChannel();
  let disposed = false;
  /** 這個翻頁器所屬的面板（開好面板後由 bind() 綁定，之後不會換）。沒綁定前只寫自己的畫面。 */
  let owner = /** @type {any} */ (null);

  /** 面板還開著，而且沒被別的面板取代。 */
  function alive() {
    return !disposed && (!owner || S.panel === owner);
  }

  /** @param {{ dim?: ReturnType<typeof setTimeout>, limit?: ReturnType<typeof setTimeout> }} channel */
  function clearTimers(channel) {
    clearTimeout(channel.dim);
    clearTimeout(channel.limit);
  }

  function settle() {
    clearTimers(flip);
    figure.classList.remove('is-loading');
  }

  /** 目前這組的前後各一頁先下載、解碼好。 @param {number} index */
  function warm(index) {
    for (const near of [index - 1, index + 1]) {
      const key = pages()[near]?.img;
      if (key) void decodedImage(imageUrl(ctx, key));
    }
  }

  /** 只換圖（或文字頁）。 @param {any} page */
  function paintImage(page) {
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
  }

  /** 等不到新圖：留在原本顯示的頁，想看的頁退回去，玩家可以再按一次。 */
  function fail() {
    flip.n += 1;
    settle();
    setIndex = shownSet;
    pageIndex = shownPage;
    syncNav();
    note.textContent = t('devroom.ui.loadFail');
    note.hidden = false;
  }

  /**
   * 把圖換成這一頁的：新圖解碼完才換；第一張、文字頁、同一張圖直接換。
   * 只有這條請求的最後一次會執行 apply；解碼失敗或等太久就執行 giveUp。換頁的等待超過 0.2 秒會把舊圖變暗。
   * @param {ReturnType<typeof makeChannel>} channel @param {any} page @param {() => void} apply @param {() => void} giveUp
   */
  function load(channel, page, apply, giveUp) {
    const mine = ++channel.n;
    clearTimers(channel);
    if (channel === flip) figure.classList.remove('is-loading');
    const src = page?.img ? imageUrl(ctx, page.img) : '';
    if (!src || !picture.getAttribute('src') || picture.hidden || picture.getAttribute('src') === src) {
      apply();
      return;
    }
    if (channel === flip) channel.dim = setTimeout(() => figure.classList.add('is-loading'), DIM_MS);
    channel.limit = setTimeout(() => {
      if (mine !== channel.n || !alive()) return;
      forgetImage(src);
      giveUp();
    }, LOAD_LIMIT_MS);
    void decodedImage(src).then((ok) => {
      if (mine !== channel.n || !alive()) return;
      clearTimers(channel);
      if (!ok) giveUp();
      else {
        if (channel === flip) figure.classList.remove('is-loading');
        apply();
      }
    });
  }

  /** @param {any} page @param {() => void} apply */
  const show = (page, apply) => load(flip, page, apply, fail);

  /** 上一頁／下一頁以「想看的頁」為準，等圖的時候也能繼續按。 */
  function syncNav() {
    prev.disabled = pageIndex === 0;
    next.disabled = pageIndex === sets[setIndex].pages.length - 1;
  }

  /** 把這個「想看的頁」整個換上畫面：圖與所有說明同一幀。 @param {number} set @param {number} index */
  function commit(set, index) {
    const data = sets[set];
    const page = data.pages[index];
    endHold(false);
    shownSet = set;
    shownPage = index;
    note.hidden = true;
    for (const dot of dots.children) dot.setAttribute('aria-selected', String(/** @type {HTMLElement} */ (dot).dataset.set === data.id));
    setName.replaceChildren(...kids(data.book ? img(imageUrl(ctx, data.book), '', 'dr-book') : null, document.createTextNode(data.label ? t(data.label) : '')));
    paintImage(page);
    count.textContent = t('devroom.ui.page', { n: index + 1, total: data.pages.length });
    prev.disabled = index === 0;
    next.disabled = index === data.pages.length - 1;
    nav.hidden = data.pages.length <= 1;
    holdBtn.disabled = holdTarget(index) === null;
    const tag = el('p', 'dr-tag', [fmtDate(ctx, page.date, page.time), page.tag ? t(page.tag) : ''].filter(Boolean).join(t('devroom.ui.sep')));
    const caption = page.img ? el('p', 'dr-caption', t(page.caption)) : null;
    const spotBtn = page.spot && exhibit.spot && opts.onSpot
      ? button(t('devroom.room.spotStart'), () => opts.onSpot?.(set), 'px-btn dr-spot-btn') : null;
    meta.replaceChildren(...kids(tag, caption, quoteBlock(ctx, page.quote), ...(opts.extra?.(page) ?? []), sourceLine(ctx, page.source), spotBtn));
    snapshot();
  }

  /** 把目前顯示的頁寫進自己的面板。 */
  function snapshot() {
    if (!owner) return;
    const data = sets[shownSet];
    const page = data.pages[shownPage];
    Object.assign(owner, { set: data.id, page: page.id, index: shownPage, holding });
  }

  /** 想看的頁變了（或第一次畫）：安排預載，圖到了再整頁換上。 */
  function render() {
    const set = sets[setIndex];
    pageIndex = clampIndex(pageIndex, set.pages.length);
    const [target, index] = [setIndex, pageIndex];
    endHold(true);
    warm(index);
    syncNav();
    note.hidden = true;
    show(set.pages[index], () => commit(target, index));
  }

  /** @param {number} delta */
  function go(delta) {
    const target = stepIndex(pageIndex, delta, pages().length);
    if (target === pageIndex) return;
    pageIndex = target;
    render();
  }

  /** 結束按住：還原圖示與旗標，預覽請求作廢；restore 為真時把圖換回目前顯示的頁。 @param {boolean} restore */
  function endHold(restore) {
    if (!holding) return;
    holding = false;
    peek.n += 1;
    clearTimers(peek);
    figure.classList.remove('is-holding');
    if (owner) owner.holding = false;
    if (restore) paintImage(sets[shownSet].pages[shownPage]);
  }

  /** @param {boolean} on */
  function hold(on) {
    if (!on) {
      endHold(true);
      return;
    }
    const back = holdTarget(shownPage);
    if (holding || back === null) return;
    holding = true;
    figure.classList.add('is-holding');
    if (owner) owner.holding = true;
    const page = sets[shownSet].pages[back];
    load(peek, page, () => paintImage(page), () => endHold(false));
  }

  // 手指左右滑
  let start = /** @type {[number, number] | null} */ (null);
  figure.addEventListener('pointerdown', (e) => { start = [e.clientX, e.clientY]; });
  figure.addEventListener('pointerup', (e) => {
    if (!start) return;
    const dir = swipeDir(e.clientX - start[0], e.clientY - start[1]);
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
    /** 開好面板後綁定它：之後只寫這個面板，並補上目前頁的快照。 @param {any} panel */
    bind(panel) {
      owner = panel;
      snapshot();
    },
    /** 面板關掉或被取代：清掉計時器，還在等的請求作廢。 */
    dispose() {
      disposed = true;
      flip.n += 1;
      peek.n += 1;
      clearTimers(peek);
      settle();
    },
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

/**
 * 翻頁面板不管怎麼離開（Esc、✕、sheet.close() 直接收掉、被別的面板取代）：翻頁器的計時器清掉、還在等的請求作廢，
 * 這個面板還是目前的面板時也拆掉鍵盤監聽（被小房間的另一個面板取代時，openPanel 已經拆過，新的還沒掛）。
 * onClose 只有 Esc、✕ 與小房間自己換面板時會叫，sheet.close() 不會，所以另外掛在 onRemoved；dispose 叫兩次也沒關係。
 * @param {ReturnType<typeof pager>} p @param {any} panel 開面板時交給 openPanel 的 panel
 */
function leaving(p, panel) {
  return () => {
    p.dispose();
    if (S.panel === panel) stopKeys(S, true);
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
  const panel = { kind: exhibit.panel, exhibit: exhibit.id };
  openPanel(ctx, t(exhibit.name), nodes, { className: `dr-${exhibit.panel}`, panel, onClose: p.dispose, onRemoved: leaving(p, panel) });
  p.bind(S.panel);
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
      const pt = toImagePoint(event.clientX - rect.left, event.clientY - rect.top, rect.width, rect.height, spot.size);
      tap(spotHit(pt, spot));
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
    const done = spotProgress(found, null, spot).done;
    status.textContent = done ? t(spot.done) : [t('devroom.room.spotFound', { n: found.length, total: spot.spots.length }), extra].filter(Boolean).join(t('devroom.ui.gap'));
    list.replaceChildren(...spot.spots.filter((/** @type {any} */ s) => found.includes(s.id)).map((/** @type {any} */ s) => el('li', '', t(s.label))));
    drawMarks();
    if (S.panel) S.panel.spotFound = [...found];
  };
  /** @param {string | null} hit */
  const tap = (hit) => {
    const result = spotProgress(found, hit, spot);
    found = result.found;
    const newFlag = result.done && !ctx.game.inspected.has(SPOT_FLAG);
    if (newFlag) ctx.game.inspected.add(SPOT_FLAG);
    if (result.done && (result.fresh || newFlag)) {
      persistWithUnlocks(ctx, { [ID]: { ...stored(ctx), spot: found } }, [ACH.spot]);
    } else if (result.fresh) store(ctx, { spot: found });
    else if (result.done) unlock(ctx, ACH.spot); // 舊存檔可能只有旗標，還沒解開成就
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
  const panel = { kind: 'flip', exhibit: exhibit.id, flipped: false };
  openPanel(ctx, t(exhibit.name), [el('p', 'dr-intro', t(exhibit.intro)), card, toggle], {
    className: 'dr-flip-panel', panel, onClose: p.dispose, onRemoved: leaving(p, panel),
  });
  p.bind(S.panel);
  listenKeys(ctx, (e) => p.key(e));
}
