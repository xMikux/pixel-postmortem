// @ts-check
// 開發者小房間：告示板。時間軸面板，以及牆上的圖釘（站在前面那一段亮起來）。
/** @import { Ctx, DrawView, SceneObject } from '../../../../../types/ctx' */
import { el } from '../../../engine/dom.js';
import { COLORS } from '../../../engine/palette.js';
import { boardMilestones, pinX, timelineFaces, timelineGroups } from './rules/board.js';
import { formatNumber } from './rules/critters.js';
import { bubble, viewport } from './draw.js';
import { room, S } from './state.js';
import { button, fmtDate, kids, openPanel, quoteBlock, sourceLine } from './ui.js';

/** 告示板的分段：making.json 的里程碑＋devroom.json 的 boardSegments。 @param {Ctx} ctx */
const makeBoardMs = (ctx) => boardMilestones(ctx.content.making?.milestones ?? [], room(ctx)?.boardSegments);

/** @type {{ content: Ctx['content'], values: ReturnType<typeof makeBoardMs> } | undefined} */
let boardCache;

export function resetBoardMs() {
  boardCache = undefined;
}

/** @param {Ctx} ctx */
export function boardMs(ctx) {
  if (boardCache?.content !== ctx.content) boardCache = { content: ctx.content, values: makeBoardMs(ctx) };
  return boardCache.values;
}

/**
 * 告示板：時間軸面板，依里程碑分組，開在玩家站的那一段。分兩面（上台版、公開版），用上面的分頁切換，
 * 一面最多二十幾個節點，不擠在同一面牆。每一段標出經過時間（原本在水晶球第二頁）。
 * @param {Ctx} ctx @param {any} exhibit @param {number} segment
 */
export function openTimeline(ctx, exhibit, segment) {
  const t = ctx.t;
  const nodes = room(ctx).timeline;
  const groups = timelineGroups(nodes, boardMs(ctx));
  const faces = timelineFaces(groups, ctx.content.making?.phases ?? []);
  const related = new Map([...room(ctx).exhibits, ...(room(ctx).extras ?? [])].map((/** @type {any} */ e) => [e.id, e]));
  const list = el('div', 'dr-timeline');
  const tabs = el('div', 'dr-tl-faces');
  tabs.setAttribute('role', 'tablist');
  let face = Math.max(0, faces.findIndex((f) => f.groups.includes(segment)));
  const phaseLabel = (/** @type {string | null} */ id) => {
    const phase = (ctx.content.making?.phases ?? []).find((/** @type {any} */ p) => p.id === id);
    return phase ? t(phase.labelKey ?? `making.phase.${id}`) : '';
  };
  const sections = groups.map((group, i) => {
    const section = el('section', 'dr-tl-group');
    section.dataset.milestone = group.id ?? '';
    if (i === segment) section.classList.add('is-here');
    const range = group.start ? `${fmtDate(ctx, group.start)}${group.end && group.end.slice(0, 10) !== group.start.slice(0, 10) ? ` – ${fmtDate(ctx, group.end)}` : ''}` : '';
    const hours = group.activeHours !== null ? t('devroom.room.segHours', { n: formatNumber(group.activeHours) }) : '';
    section.append(el('h3', 'dr-tl-h', group.labelKey ? t(group.labelKey) : ''), el('p', 'dr-tag', [range, hours].filter(Boolean).join(t('devroom.ui.sep'))));
    for (const node of group.nodes) {
      const item = el('article', 'dr-tl-node');
      item.dataset.node = node.id;
      const [date, time] = String(node.at).split(' ');
      item.append(el('p', 'dr-tag', fmtDate(ctx, date, node.showTime ? time : null)), el('h4', 'dr-h', t(node.title)), el('p', 'dr-caption', t(node.body)),
        ...kids(quoteBlock(ctx, node.quote), sourceLine(ctx, node.source)));
      const rel = node.exhibit ? related.get(node.exhibit) : null;
      if (rel) item.append(el('p', 'dr-related', t('devroom.room.related', { name: t(rel.name) })));
      section.append(item);
    }
    if (!group.nodes.length) section.classList.add('is-empty');
    return section;
  });
  const show = (/** @type {number} */ f, scroll = false) => {
    face = f;
    const keep = new Set(faces[f]?.groups ?? []);
    list.replaceChildren(...sections.filter((_, i) => keep.has(i)));
    [...tabs.children].forEach((b, i) => {
      b.classList.toggle('is-on', i === f);
      b.setAttribute('aria-selected', String(i === f));
    });
    list.dataset.face = faces[f]?.id ?? '';
    if (S.panel) S.panel.face = faces[f]?.id ?? null;
    if (scroll) {
      list.scrollTop = 0;
      tabs.scrollIntoView?.({ block: 'start' }); // 換一面：回到這一面的開頭
    }
  };
  faces.forEach((f, i) => {
    const n = f.groups.reduce((sum, gi) => sum + groups[gi].nodes.length, 0);
    const btn = button(`${phaseLabel(f.id)}${t('devroom.ui.sep')}${t('devroom.room.faceCount', { n })}`, () => show(i, true), 'plain-btn dr-tl-face');
    btn.setAttribute('role', 'tab');
    btn.dataset.face = f.id ?? '';
    tabs.append(btn);
  });
  openPanel(ctx, t(exhibit.name), kids(el('p', 'dr-intro', t(exhibit.intro, { n: nodes.length })), el('p', 'dr-hint', t('devroom.room.boardHint')),
    faces.length > 1 ? tabs : null, list), {
    className: 'dr-board', panel: { kind: 'timeline', exhibit: exhibit.id, segment, milestone: groups[segment]?.id ?? null, face: faces[face]?.id ?? null },
  });
  show(face);
  list.querySelector('.is-here')?.scrollIntoView?.({ block: 'start' });
}

/** 告示板上的圖釘（每一段一根）；站在前面那一段亮起來，下面浮出那一段的名稱與日期。 @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view @param {SceneObject | undefined} board */
export function drawBoard(ctx, g, view, board) {
  if (!board?.pins) return;
  const milestones = boardMs(ctx);
  if (!milestones.length) return;
  const { s, wx, wy } = viewport(view, g);
  const n = milestones.length;
  const u = Math.max(1, Math.round(s));
  for (let i = 0; i < n; i++) {
    const x = Math.round(wx(pinX(i, n, board.pins.x)));
    const y = Math.round(wy(board.pins.y));
    const on = i === S.segment;
    if (on) {
      g.save();
      g.globalAlpha = ctx.reduced() ? 0.55 : 0.4 + 0.25 * Math.sin(view.now / 260);
      g.fillStyle = COLORS.gold;
      g.beginPath();
      g.arc(x, y, 5 * s, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    g.fillStyle = COLORS.ink;
    g.fillRect(x - 2 * u, y - 2 * u, 4 * u, 4 * u);
    g.fillStyle = on ? COLORS.gold : COLORS.red;
    g.fillRect(x - u, y - u, 2 * u, 2 * u);
  }
  if (S.segment >= 0) {
    const m = milestones[S.segment];
    const date = fmtDate(ctx, m.start?.slice(0, 10) ?? '');
    const text = ctx.t('devroom.room.enterSegment', { name: ctx.t(m.labelKey), date });
    const cx = wx(Math.max(board.pins.x[0] + 30, Math.min(board.pins.x[1] - 30, pinX(S.segment, n, board.pins.x))));
    bubble(g, [{ text, color: COLORS.ink }], cx, wy(board.pins.y + 23), s, { maxW: 220, tail: false, bg: COLORS.gold });
  }
}
