// @ts-check
// 拿到證據卡的面板：每出現一張就在面板四周冒星星，收下之後星星飛進背包。
// 星星畫在疊在面板上面的另一張畫布（#fx-top），第一次需要時才建立。狀態放在 fx.js 的 S（top、topDirty、card）。
/** @import { Ctx } from '../../../../types/ctx' */
/** @import { FxState } from './fx.js' */

const hasDom = () => typeof document !== 'undefined';

/** @type {WeakMap<Document, { body: HTMLElement, panel: Element }>} */
const cardSheet = new WeakMap();

/** 卡片換頁時只替換 #sheet-body 裡的第一個元素，面板和容器本身會保留。 */
function cardElements() {
  let elements = cardSheet.get(document);
  if (!elements) {
    const body = document.getElementById('sheet-body');
    const panel = document.querySelector('#sheet .sheet-panel');
    if (!body || !panel) return null;
    elements = { body, panel };
    cardSheet.set(document, elements);
  }
  return elements;
}

/** 上層畫布；沒有就建一張接在 body 最後。沒有 DOM 時是 null。 @param {FxState} S */
function ensureTop(S) {
  if (S.top || !hasDom()) return S.top;
  const canvas = document.createElement('canvas');
  canvas.id = 'fx-top';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  S.top = canvas;
  return canvas;
}

/**
 * 畫上層畫布：有星星就清掉重畫。星星剛放完時把畫布縮成 0×0：等於清空，也把全螢幕大小的畫布記憶體還回去；
 * 下次有星星時照視窗大小重新設回來。
 * @param {FxState} S @param {Ctx} ctx
 */
export function drawTop(S, ctx) {
  const engine = S.engine;
  if (!engine) return;
  const live = engine.state.tops.length > 0;
  if (!live && !S.topDirty) return;
  if (!live) {
    S.topDirty = false;
    if (S.top) {
      S.top.width = 0;
      S.top.height = 0;
    }
    return;
  }
  const canvas = ensureTop(S);
  const g = canvas?.getContext('2d');
  if (!canvas || !g) return;
  if (canvas.width !== innerWidth || canvas.height !== innerHeight) {
    canvas.width = innerWidth;
    canvas.height = innerHeight;
  }
  g.clearRect(0, 0, canvas.width, canvas.height);
  S.topDirty = true;
  engine.drawTop(g, 1, Math.max(2, Math.round(ctx.layout?.scale ?? 2)));
}

/** 拿到卡的面板：每出現一張就在四周冒星星；收下之後星星飛進背包。 @param {FxState} S @param {Ctx} ctx */
export function watchCard(S, ctx) {
  const engine = S.engine;
  if (!engine || !hasDom()) return;
  const open = ctx.sheet.kind === 'card';
  if (!open && S.card.shown === null) return;
  const unit = Math.max(2, Math.round(ctx.layout?.scale ?? 2));
  if (open) {
    const elements = cardElements();
    if (!elements) return;
    const id = /** @type {HTMLElement | null} */ (elements.body.firstElementChild)?.dataset.card ?? '';
    if (id === S.card.shown) return;
    if (S.card.shown !== null && S.card.rect) flyToBag(S, S.card.rect, unit);
    S.card.shown = id;
    S.card.rect = elements.panel.getBoundingClientRect();
    engine.cardShine(S.card.rect, unit);
    return;
  }
  if (S.card.rect) flyToBag(S, S.card.rect, unit);
  S.card.shown = null;
  S.card.rect = null;
}

/** @param {FxState} S @param {{ left: number, top: number, width: number, height: number }} rect @param {number} unit */
function flyToBag(S, rect, unit) {
  const bag = document.getElementById('bag-btn')?.getBoundingClientRect();
  if (!bag || !bag.width) return;
  S.engine?.cardFly([rect.left + rect.width / 2, rect.top + rect.height / 2],
    [bag.left + bag.width / 2, bag.top + bag.height / 2], unit);
}
