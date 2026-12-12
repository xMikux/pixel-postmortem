// @ts-check
// 開發者小房間：木箱（落選名冊）。抽一隻、房間裡跳出來的動畫、名冊面板；房間裡擺著的落選展品。
/** @import { Ctx, DrawView, SceneObject } from '../../../../../types/ctx' */
import { el } from '../../../engine/dom.js';
import { COLORS } from '../../../engine/palette.js';
import { unlock } from '../achievements.js';
import * as R from '../../devroom.js';
import { bubble, viewport } from './draw.js';
import { ACH, now, room, S, store, stored } from './state.js';
import { checkAll, fmtDate, imageUrl, img, kids, openPanel, quoteBlock, roomImage, sourceLine } from './ui.js';

/** 落選名冊的卡池（devroom.json 的 crate.pool 對到 rejects；含房間裡擺著的落選展品 crate.cut）。 @param {Ctx} ctx */
export function cratePool(ctx) {
  const byId = new Map(room(ctx).rejects.map((/** @type {any} */ r) => [r.id, r]));
  return /** @type {any[]} */ ((room(ctx).crate?.pool ?? []).map((/** @type {string} */ id) => byId.get(id)).filter(Boolean));
}

/** 一張落選卡的詳細內容。 @param {Ctx} ctx @param {any} reject */
export function rejectDetail(ctx, reject) {
  const t = ctx.t;
  const card = el('article', 'dr-reject');
  card.dataset.reject = reject.id;
  const pics = el('div', `dr-reject-pics${(reject.imgs?.length ?? 0) > 1 ? ' is-many' : ''}`);
  for (const key of reject.imgs ?? [reject.img].filter(Boolean)) {
    const size = room(ctx).images[key]?.size ?? [32, 32];
    pics.append(img(imageUrl(ctx, key), '', size[0] <= 64 ? 'dr-reject-img is-tiny' : 'dr-reject-img'));
  }
  card.append(pics, el('h3', 'dr-h', t(reject.name)), el('p', 'dr-label', t('devroom.room.reason')), el('p', 'dr-caption', t(reject.reason)),
    ...kids(quoteBlock(ctx, reject.quote)), el('p', 'dr-tag', fmtDate(ctx, reject.date)), ...kids(sourceLine(ctx, reject.source)));
  return card;
}

/** 擺在房間裡、不從箱子跳出來的落選展品（資料推車、無人機）。 @param {Ctx} ctx */
export const cutIds = (ctx) => /** @type {string[]} */ (room(ctx).crate?.cut ?? []);

/** @param {Ctx} ctx @param {any[]} pool @param {Set<string>} seen @param {string | null | undefined} freshId */
function crateGrid(ctx, pool, seen, freshId) {
  const t = ctx.t;
  const grid = el('div', 'dr-codex');
  grid.setAttribute('role', 'list');
  const detail = el('div', 'dr-codex-detail');
  detail.setAttribute('aria-live', 'polite');
  /** @param {any} reject */
  const showDetail = (reject) => {
    detail.replaceChildren(rejectDetail(ctx, reject));
    for (const cell of grid.children) cell.classList.toggle('is-on', /** @type {HTMLElement} */ (cell).dataset.reject === reject.id);
    if (S.panel) S.panel.detail = reject.id;
  };
  for (const reject of pool) {
    const open = seen.has(reject.id);
    const cell = el('button', `dr-cell${open ? '' : ' is-locked'}${freshId === reject.id ? ' is-fresh' : ''}`);
    cell.type = 'button';
    cell.dataset.reject = reject.id;
    cell.setAttribute('role', 'listitem');
    const key = reject.img ?? reject.imgs?.[0];
    if (key) cell.append(img(imageUrl(ctx, key), '', 'dr-cell-img'));
    if (open) {
      cell.setAttribute('aria-label', t(reject.name));
      cell.title = t(reject.name);
      cell.addEventListener('click', () => showDetail(reject));
    } else {
      cell.append(el('span', 'dr-cell-q', t('devroom.crate.unknown')));
      cell.setAttribute('aria-label', t('devroom.crate.locked'));
      cell.disabled = true;
    }
    grid.append(cell);
  }
  return { grid, detail, showDetail };
}

/** @param {Ctx} ctx */
function crateNotes(ctx) {
  const t = ctx.t;
  const notes = el('details', 'dr-codex-notes');
  const byId = new Map(room(ctx).rejects.map((/** @type {any} */ r) => [r.id, r]));
  const noteList = /** @type {any[]} */ ((room(ctx).crate?.notes ?? []).map((/** @type {string} */ id) => byId.get(id)).filter(Boolean));
  notes.append(el('summary', '', t('devroom.crate.notesCount', { n: noteList.length })), el('p', 'dr-caption', t('devroom.crate.notesIntro', { n: noteList.length })));
  for (const reject of noteList) notes.append(rejectDetail(ctx, reject));
  return notes;
}

/**
 * 木箱：落選名冊。出來過的格子是彩色的、點了看落選理由；還沒出來的是黑影加「？」。
 * 房間裡擺著的落選展品也在名冊裡，調查過才算「出來過」。
 * @param {Ctx} ctx @param {any} exhibit @param {{ id: string | null, fresh: boolean } | null} popped 剛剛跳出來的那隻
 */
export function openCrate(ctx, exhibit, popped) {
  const t = ctx.t;
  const pool = cratePool(ctx);
  const ids = pool.map((r) => r.id);
  const state = R.crateState(stored(ctx).crate, ids);
  const seen = new Set(state.seen);
  const left = R.crateLeft(state, ids);
  const cut = new Set(cutIds(ctx));
  const leftRoom = R.crateLeft(state, ids.filter((id) => cut.has(id)));
  const leftCrate = left - leftRoom;
  const { grid, detail, showDetail } = crateGrid(ctx, pool, seen, popped?.id);
  const status = el('p', 'dr-codex-status', left
    ? [t('devroom.crate.progress', { n: ids.length - left, total: ids.length }),
      leftCrate ? t('devroom.crate.left', { n: leftCrate }) : '',
      leftRoom ? t('devroom.crate.leftRoom', { n: leftRoom }) : ''].filter(Boolean).join(t('devroom.ui.sep'))
    : t('devroom.crate.done'));
  const notes = crateNotes(ctx);
  const nodes = kids(
    el('p', 'dr-intro', t(exhibit.intro)),
    popped && !popped.fresh ? el('p', 'dr-peek', t('devroom.crate.again')) : null,
    status,
    grid,
    el('p', 'dr-hint', t('devroom.crate.hint')),
    detail,
    notes,
  );
  openPanel(ctx, t('devroom.crate.title'), nodes, {
    className: 'dr-crate', panel: { kind: 'crate', exhibit: exhibit.id, popped: popped?.id ?? null, fresh: popped?.fresh ?? false, seen: seen.size, left, detail: null },
  });
  const fresh = pool.find((r) => r.id === popped?.id);
  if (fresh) {
    showDetail(fresh);
    grid.querySelector('.is-fresh')?.scrollIntoView?.({ block: 'nearest' });
  }
  if (!left && ids.length) unlock(ctx, room(ctx).crate?.achievement ?? ACH.crate);
}

/** 打開木箱：抽下一隻、存起來、在房間裡播跳出來的動畫，播完開圖鑑。 @param {Ctx} ctx @param {SceneObject} obj @param {any} exhibit @param {boolean} [fromCanvasTouch] */
export function popCrate(ctx, obj, exhibit, fromCanvasTouch = false) {
  const pool = cratePool(ctx);
  const ids = pool.map((r) => r.id);
  const cut = new Set(cutIds(ctx));
  const result = R.crateDraw(stored(ctx).crate, ids, S.rng, ids.filter((id) => !cut.has(id)));
  if (!result.id) return openCrate(ctx, exhibit, null);
  store(ctx, { crate: result.state });
  const reject = pool.find((r) => r.id === result.id);
  const key = R.popImage(reject, S.rng);
  S.crate = { at: now(), id: result.id, reject, img: key, fresh: result.fresh, obj, fromCanvasTouch };
  return undefined;
}

/**
 * 房間裡擺著的落選展品（資料推車、無人機）：點了只說一兩句為什麼被砍，不開面板；記成落選名冊裡「出來過」。
 * @param {Ctx} ctx @param {SceneObject} obj
 */
export function inspectCut(ctx, obj) {
  ctx.markInspected(obj.id);
  const t = ctx.t;
  const reject = room(ctx).rejects.find((/** @type {any} */ r) => r.id === obj.cut);
  if (!reject) return;
  const ids = cratePool(ctx).map((r) => r.id);
  const state = R.crateSee(stored(ctx).crate, ids, reject.id);
  store(ctx, { crate: state });
  ctx.say([t(reject.reason)], t(reject.name), () => {
    if (ids.length && !R.crateLeft(state, ids)) unlock(ctx, room(ctx).crate?.achievement ?? ACH.crate);
    checkAll(ctx);
  });
}

// ── 木箱：打開、一隻落選角色跳出來、說一句話、跳回去 ──

/** @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view */
export function drawCrate(ctx, g, view) {
  const pop = S.crate;
  if (!pop) return;
  const { s, wx, wy } = viewport(view, g);
  const reduced = ctx.reduced();
  const tl = R.crateTimeline(view.now - pop.at, reduced);
  if (tl.done) return;
  const [ax, ay] = pop.obj.prop.at;
  const frame = ctx.sprites?.frame?.(`dr-chest-${tl.frame}`, 0);
  if (!frame) return;
  const left = ax - frame.sw / 2;
  const top = ay - frame.sh;
  const LID = 19; // 開箱那一格：上面 19 列是蓋子
  const mouthY = top + LID;
  /** @param {number} sy @param {number} sh @param {number} dy */
  const part = (sy, sh, dy) => g.drawImage(frame.img, frame.sx, frame.sy + sy, frame.sw, sh,
    Math.round(wx(left)), Math.round(wy(top + sy + dy)), Math.round(frame.sw * s), Math.round(sh * s));
  // 角色（在箱子裡的時候只露出箱口上面那一段）
  const drawChar = () => {
    if (!tl.char) return;
    const c = tl.char;
    const x = ax + c.dx;
    const bob = c.walking && !reduced ? (Math.floor(view.now / 140) % 2) : 0;
    const feet = ay - 5 + c.dy - bob;
    const walkKey = pop.reject.walk && c.walking ? pop.reject.walk : null;
    const image = roomImage(imageUrl(ctx, walkKey ?? pop.img ?? ''));
    if (!image) return;
    const frames = walkKey ? (pop.reject.frames ?? 4) : 1;
    const fw = image.naturalWidth / frames;
    const fi = walkKey ? Math.floor(view.now / 140) % frames : 0;
    const size = 32;
    g.save();
    if (c.inside) {
      g.beginPath();
      g.rect(0, 0, g.canvas.width, Math.round(wy(mouthY)));
      g.clip();
    } else {
      g.globalAlpha = 0.28;
      g.fillStyle = COLORS.ink;
      g.beginPath();
      g.ellipse(wx(x), wy(ay - 5), 9 * s, 2.5 * s, 0, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 1;
    }
    const dx = Math.round(wx(x - size / 2));
    const dy = Math.round(wy(feet - size));
    if (c.back) {
      g.translate(dx + size * s, dy);
      g.scale(-1, 1);
      g.drawImage(image, fi * fw, 0, fw, image.naturalHeight, 0, 0, Math.round(size * s), Math.round(size * s));
    } else {
      g.drawImage(image, fi * fw, 0, fw, image.naturalHeight, dx, dy, Math.round(size * s), Math.round(size * s));
    }
    g.restore();
    if (tl.bubble && pop.reject.line) bubble(g, [{ text: ctx.t(pop.reject.line) }], wx(x), wy(feet - size - 1), s, { maxW: 130 });
  };
  g.save();
  // 箱口的光
  if (tl.glow > 0) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    const r = 22 * s;
    const grad = g.createRadialGradient(wx(ax), wy(mouthY), 0, wx(ax), wy(mouthY), r);
    grad.addColorStop(0, `rgba(255, 205, 117, ${0.7 * tl.glow})`);
    grad.addColorStop(1, 'rgba(255, 205, 117, 0)');
    g.fillStyle = grad;
    g.fillRect(wx(ax) - r, wy(mouthY) - r, r * 2, r * 2);
    g.restore();
  }
  if (tl.char?.inside) {
    // 蓋子 → 角色 → 箱子前板（角色從箱口探出來）
    part(0, LID, -tl.lift);
    if (tl.lift > 0) {
      g.fillStyle = COLORS.gold;
      g.globalAlpha = 0.85;
      g.fillRect(Math.round(wx(left + 8)), Math.round(wy(mouthY - tl.lift)), Math.round((frame.sw - 16) * s), Math.round(tl.lift * s));
      g.globalAlpha = 1;
    }
    drawChar();
    part(LID, frame.sh - LID, 0);
  } else {
    if (tl.lift > 0) {
      g.fillStyle = COLORS.gold;
      g.globalAlpha = 0.85;
      g.fillRect(Math.round(wx(left + 8)), Math.round(wy(mouthY - tl.lift)), Math.round((frame.sw - 16) * s), Math.round(tl.lift * s));
      g.globalAlpha = 1;
    }
    part(0, LID, -tl.lift);
    part(LID, frame.sh - LID, 0);
    drawChar();
  }
  g.restore();
}
