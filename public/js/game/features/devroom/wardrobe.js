// @ts-check
// 開發者小房間：衣櫃（製作者自己做的 128 px 造型，小龍玩家可以換上）。
/** @import { Ctx } from '../../../../../types/ctx' */
import { el } from '../../../engine/dom.js';
import { persistWithUnlocks } from '../achievements.js';
import { rejectDetail } from './crate.js';
import { ACH, ID, isDragon, room, S, store, stored } from './state.js';
import { button, fmtDate, imageUrl, img, kids, openPanel, sourceLine } from './ui.js';

/** 衣櫃：製作者自己在 PixelLab 做的造型，轉一圈＋跑步；小龍玩家可以換上。 @param {Ctx} ctx @param {any} extra */
export function openWardrobe(ctx, extra) {
  const t = ctx.t;
  const reduced = ctx.reduced();
  const dragon = isDragon(ctx);
  const turn = el('figure', 'dr-ward-turn');
  const dirs = /** @type {string[]} */ (extra.dirs);
  /** @type {ReturnType<typeof setInterval> | undefined} 轉一圈的換圖（分頁在背景時停掉） */
  let turnTimer;
  const stopTurn = () => {
    clearInterval(turnTimer);
    turnTimer = undefined;
  };
  /** @type {(() => void) | null} */
  let onVisibility = null;
  if (reduced) {
    const row = el('div', 'dr-ward-dirs');
    dirs.forEach((key, i) => {
      const cell = el('figure', 'dr-ward-dir');
      cell.append(img(imageUrl(ctx, key), t(extra.dirNames[i]), 'dr-ward-img'), el('figcaption', 'dr-tag', t(extra.dirNames[i])));
      row.append(cell);
    });
    turn.append(row);
  } else {
    const big = img(imageUrl(ctx, dirs[0]), t(extra.dirNames[0]), 'dr-ward-img is-big');
    const cap = el('figcaption', 'dr-tag', t(extra.turn));
    turn.append(big, cap);
    let i = 0;
    const startTurn = () => {
      if (turnTimer !== undefined) return;
      turnTimer = setInterval(() => {
        i = (i + 1) % dirs.length;
        big.src = imageUrl(ctx, dirs[i]);
        big.alt = t(extra.dirNames[i]);
        if (S.panel) S.panel.dir = i;
      }, 700);
    };
    // 分頁在背景時看不到，不用換圖；回到前景從目前的方向接著轉
    onVisibility = () => (document.visibilityState === 'hidden' ? stopTurn() : startTurn());
    document.addEventListener?.('visibilitychange', onVisibility);
    onVisibility();
  }
  const run = el('figure', 'dr-ward-run');
  const strip = el('div', `dr-run-strip${reduced ? ' is-still' : ''}`);
  strip.style.setProperty('--run', `url("${imageUrl(ctx, extra.run)}")`);
  strip.style.setProperty('--frames', String(extra.runFrames));
  strip.setAttribute('role', 'img');
  strip.setAttribute('aria-label', t(extra.running));
  run.append(strip, el('figcaption', 'dr-tag', t(extra.running)));
  const hats = room(ctx).rejects.find((/** @type {any} */ r) => r.id === extra.hats);
  const shelf = hats ? el('details', 'dr-ward-hats') : null;
  if (shelf && hats) shelf.append(el('summary', '', t(extra.hatsTitle)), rejectDetail(ctx, hats));
  const line = el('p', 'dr-dragon', t(dragon ? extra.dragonLine : extra.plainLine));
  const status = el('p', 'dr-ward-status');
  status.setAttribute('aria-live', 'polite');
  let wear = null;
  if (dragon) {
    wear = button('', () => {
      const on = !stored(ctx).dressed;
      if (on) persistWithUnlocks(ctx, { [ID]: { ...stored(ctx), dressed: true } }, [extra.achievement ?? ACH.dress]);
      else store(ctx, { dressed: false });
      ctx.track?.('outfit_changed', { id: on ? extra.id : 'default' });
      status.textContent = t(on ? extra.worn : extra.unworn);
      paint();
    }, 'px-btn dr-ward-wear');
  }
  const paint = () => {
    const on = stored(ctx).dressed;
    if (wear) {
      wear.textContent = t(on ? extra.unwear : extra.wear);
      wear.setAttribute('aria-pressed', String(on));
    }
    if (S.panel) S.panel.dressed = on;
  };
  const nodes = kids(
    el('p', 'dr-intro', t(extra.intro)),
    el('div', 'dr-ward-stage', ''),
    el('p', 'dr-caption', t(extra.caption)),
    el('p', 'dr-note', t(extra.note)),
    el('p', 'dr-tag', fmtDate(ctx, extra.date)),
    sourceLine(ctx, extra.source),
    line,
    wear,
    status,
    shelf,
  );
  /** @type {HTMLElement} */ (nodes[1]).append(turn, run);
  openPanel(ctx, t(extra.name), nodes, {
    className: 'dr-wardrobe', panel: { kind: 'wardrobe', extra: extra.id, dir: 0, reduced, dressed: stored(ctx).dressed },
    onRemoved: () => {
      stopTurn();
      if (onVisibility) document.removeEventListener?.('visibilitychange', onVisibility);
      S.wardrobeOpen = false;
    },
  });
  S.wardrobeOpen = true;
  paint();
}
