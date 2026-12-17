// @ts-check
// 開發者小房間：調查展示物件、其他東西、小龍的角落時開哪個面板；紙簍、水晶球（製作紀錄）。
/** @import { Ctx, SceneObject } from '../../../../../types/ctx' */
import { el } from '../../../engine/dom.js';
import { boardSegment } from './rules/board.js';
import { basketEmpty, drawPaper } from './rules/exhibits.js';
import { popCrate } from './crate.js';
import { openFlip, openPages } from './pages.js';
import { isDragon, now, PRE_MS, room, S, store, stored } from './state.js';
import { boardMs, openTimeline } from './timeline.js';
import { button, checkAll, dragonSay, fmtDate, imageUrl, img, kids, openPanel, quoteBlock, sourceLine } from './ui.js';
import { openWardrobe } from './wardrobe.js';

/** 調查一件展示物件。 @param {Ctx} ctx @param {SceneObject} obj @param {any} exhibit @param {boolean} [fromCanvasTouch] */
export function openExhibit(ctx, obj, exhibit, fromCanvasTouch = false) {
  ctx.markInspected(obj.id);
  const reduced = ctx.reduced();
  switch (exhibit.panel) {
    case 'compare':
    case 'gallery':
      return openPages(ctx, exhibit);
    case 'card':
      if (exhibit.anim && !reduced) {
        S.pre = { kind: 'stain', at: now(), ms: PRE_MS.stain, then: () => {
          openPages(ctx, exhibit);
          if (fromCanvasTouch) ctx.sheet.guardOpeningTouch();
        } };
        return undefined;
      }
      return openPages(ctx, exhibit);
    case 'flip':
      return openFlip(ctx, exhibit);
    case 'crate':
      return popCrate(ctx, obj, exhibit, fromCanvasTouch);
    case 'timeline': {
      const pins = /** @type {NonNullable<SceneObject['pins']>} */ (obj.pins); // 時間軸的物件一定有 pins
      const n = boardMs(ctx).length;
      const pos = ctx.game.player.pos;
      const seg = boardSegment([Math.max(pins.x[0], Math.min(pins.x[1], pos[0])), pins.near], pins, n);
      return openTimeline(ctx, exhibit, seg);
    }
    case 'making':
      return openOrb(ctx, exhibit, fromCanvasTouch);
    case 'draw':
      return openBasket(ctx, exhibit);
    default:
      return openPages(ctx, exhibit);
  }
}

/** 房間裡的其他東西（草稿本、書、藍圖、衣櫃）。 @param {Ctx} ctx @param {SceneObject} obj @param {any} extra */
export function openExtra(ctx, obj, extra) {
  ctx.markInspected(obj.id);
  if (extra.panel === 'wardrobe') return openWardrobe(ctx, extra);
  return openPages(ctx, extra);
}

/** 紙簍：每點一次抽一張紙團，抽完顯示「紙簍空了。」 @param {Ctx} ctx @param {any} exhibit */
export function openBasket(ctx, exhibit) {
  const t = ctx.t;
  const papers = room(ctx).papers;
  const byId = new Map(papers.map((/** @type {any} */ p) => [p.id, p]));
  const body = el('div', 'dr-basket');
  const paperCard = (/** @type {any} */ paper, fresh = false) => {
    const card = el('article', `dr-paper${fresh ? ' is-fresh' : ''}`);
    card.dataset.paper = paper.id;
    card.append(el('p', 'dr-label', t(`devroom.paperKind.${paper.kind}`)), el('p', 'dr-caption', t(paper.text)),
      ...kids(paper.img ? img(imageUrl(ctx, paper.img)) : null, quoteBlock(ctx, paper.quote)),
      el('p', 'dr-tag', fmtDate(ctx, paper.date)), ...kids(sourceLine(ctx, paper.source)));
    return card;
  };
  const draw = () => {
    const drawn = stored(ctx).drawn;
    const paper = drawPaper(papers, drawn, S.rng);
    const nextDrawn = paper ? [...drawn, paper.id] : drawn;
    if (paper) store(ctx, { drawn: nextDrawn });
    const empty = basketEmpty(papers, nextDrawn);
    const history = el('details', 'dr-drawn');
    history.append(el('summary', '', t('devroom.room.drawnCount', { n: nextDrawn.length, total: papers.length })));
    for (const id of [...nextDrawn].reverse()) if (byId.get(id) && id !== paper?.id) history.append(paperCard(byId.get(id)));
    if (!paper) /** @type {HTMLDetailsElement} */ (history).open = true;
    body.replaceChildren(...kids(
      paper ? paperCard(paper, true) : null,
      empty ? el('p', 'dr-empty', t(exhibit.empty)) : button(t('devroom.room.drawAgain'), draw, 'px-btn dr-draw'),
      nextDrawn.length > (paper ? 1 : 0) ? history : null,
    ));
    if (S.panel) Object.assign(S.panel, { paper: paper?.id ?? null, drawn: nextDrawn.length, empty });
  };
  openPanel(ctx, t(exhibit.name), [el('p', 'dr-intro', t(exhibit.intro)), body], { className: 'dr-basket-panel', panel: { kind: 'draw', exhibit: exhibit.id } });
  draw();
}

/** 水晶球：製作紀錄面板；還沒交或載不到就先放「整理中」的卡。 @param {Ctx} ctx @param {any} exhibit @param {boolean} [fromCanvasTouch] */
export function openOrb(ctx, exhibit, fromCanvasTouch = false) {
  const fallback = () => openPanel(ctx, ctx.t(exhibit.name), [el('p', 'dr-intro', ctx.t(exhibit.intro)), el('p', 'dr-caption', ctx.t('devroom.room.pending'))], {
    className: 'dr-orb', panel: { kind: 'making', exhibit: exhibit.id, pending: true },
  });
  S.panel = { kind: 'making', exhibit: exhibit.id, loading: true };
  import('./devroom-making.js').then((mod) => {
    if (typeof mod.openMakingPanel !== 'function') return fallback();
    S.panel = { kind: 'making', exhibit: exhibit.id };
    const ok = mod.openMakingPanel(ctx, { onClose: () => { S.panel = null; checkAll(ctx); } });
    if (ok === false) fallback();
  }).catch((error) => {
    console.warn('devroom: 製作紀錄面板載不到', error);
    fallback();
  }).finally(() => {
    if (fromCanvasTouch) ctx.sheet.guardOpeningTouch();
  }).catch((error) => {
    // 退回的「整理中」卡或觸控防護本身出錯：記下來，不留下沒人接的 rejection
    console.error('devroom: 製作紀錄面板打不開', error);
  });
}

/** 小龍的角落：旁觀者的一句；小龍玩家再多一句自己的碎念。小龍在窩裡睡覺時，窩只說「她睡著了」。 @param {Ctx} ctx @param {SceneObject} obj @param {any} corner */
export function openCorner(ctx, obj, corner) {
  ctx.markInspected(obj.id);
  const t = ctx.t;
  if (corner.nap && S.efina?.mode === 'sleep' && room(ctx).efina?.nestSleeping) {
    ctx.say([t(room(ctx).efina.nestSleeping)], t(corner.name));
    return;
  }
  const then = isDragon(ctx) && corner.dragonLine ? () => dragonSay(ctx, [t(corner.dragonLine)]) : null;
  ctx.say([t(corner.intro)], t(corner.name), then);
}
