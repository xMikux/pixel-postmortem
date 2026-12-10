// @ts-check
// 功能模組：影響與根因（場景 causes）。
// 兩塊告示寫著兩次事件的代價；五座展示台各代表一個根因，玩家從收集的證據卡裡挑一張放上去，放對的台才亮。
// 五座都亮 → 揭曉「兩個可以避免的錯誤」→ 拿到根因卡（flow 的卡），往「換你防守」的門就開了。
// 對應關係在 content/rooms/causes/causes.json（causes.cards：證據卡 → 它說的是第幾個根因）。
// 另外：物件有 openSprite 的門（例如平台資料庫往這裡的門），開著時換成打開的圖。
/** @import { Content, Ctx, DrawView, SceneObject, Snapshot } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { el } from '../../engine/dom.js';
import { burst } from '../../engine/motion.js';
import { cardOrder, roomSolved } from '../progress.js';

export const SCENE = 'causes';
const FLAG_REVEALED = 'causes/revealed';

// 展示台上的字牌位置（相對台子的腳底 y，世界像素；Task FX4）。
// 台座圖 48×48，看得到的部分在 y−41..y−8；正面（深紫的圓柱）在 y−24..y−12。
// 面對台子時 render.js 在圖的上緣（y−48）再往上 5..11 畫金色箭頭，也就是 y−59..y−53（上下晃 ±1.5）。
/** 編號：台座正面中間。 */
export const NUMBER_DY = -18;
/** 「可以避免」：箭頭再上面。 */
export const AVOID_DY = -67;
/** 面對台子時的箭頭佔的範圍（給測試對照）。 */
export const FOCUS_ARROW_SPAN = /** @type {const} */ ([-61, -51]);

// ── 規則（純函式，測試直接呼叫）──

/** @param {any} data content.causes @param {number} n */
export function causeOf(data, n) {
  return data.list.find((/** @type {any} */ c) => c.n === n) ?? null;
}

/** 這張證據卡說的是第 n 個根因嗎。 @param {any} data @param {string} cardId @param {number} n */
export function cardFits(data, cardId, n) {
  return (data.cards[cardId] ?? []).includes(n);
}

/**
 * 存檔裡的 placed 整理乾淨：根因存在、卡對得上、玩家有這張卡、同一張卡只放一座。
 * @param {any} data @param {any} raw @param {Iterable<string>} [owned] 有給就只留玩家手上的卡
 * @returns {Record<string, string>}
 */
export function cleanPlaced(data, raw, owned) {
  const have = owned ? new Set(owned) : null;
  /** @type {Record<string, string>} */
  const out = {};
  const used = new Set();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const cause of data.list) {
    const id = raw[String(cause.n)];
    if (typeof id !== 'string' || used.has(id) || !cardFits(data, id, cause.n)) continue;
    if (have && !have.has(id)) continue;
    out[String(cause.n)] = id;
    used.add(id);
  }
  return out;
}

/**
 * 把一張卡放到第 n 座台上。
 * - right：放對了，回傳新的 placed
 * - wrong：對不上；other 是這張卡比較像在說的根因（還沒亮的優先），沒有就是 null（例如 NextChat）
 * - used：這張卡已經放在別座（on）
 * - lit：這座已經亮了
 * 放錯不扣分，placed 不變。
 * @param {any} data @param {Record<string, string>} placed @param {number} n @param {string} cardId
 * @returns {{ result: 'right' | 'wrong' | 'used' | 'lit', placed: Record<string, string>, other?: number | null, on?: number }}
 */
export function placeCard(data, placed, n, cardId) {
  if (placed[String(n)]) return { result: 'lit', placed };
  const on = Object.entries(placed).find(([, id]) => id === cardId);
  if (on) return { result: 'used', placed, on: Number(on[0]) };
  if (!cardFits(data, cardId, n)) {
    const causes = data.cards[cardId] ?? [];
    const other = causes.find((/** @type {number} */ c) => !placed[String(c)]) ?? causes[0] ?? null;
    return { result: 'wrong', placed, other };
  }
  return { result: 'right', placed: { ...placed, [String(n)]: cardId } };
}

/** 亮了幾座。 @param {any} data @param {Record<string, string>} placed */
export function litCount(data, placed) {
  return data.list.filter((/** @type {any} */ c) => placed[String(c.n)] && cardFits(data, placed[String(c.n)], c.n)).length;
}

/** 五座都亮了沒。 @param {any} data @param {Record<string, string>} placed */
export function allLit(data, placed) {
  return litCount(data, placed) === data.list.length;
}

/**
 * 能拿來配對的卡（照背包的順序，只列玩家手上、而且在對應表裡的）。
 * @param {Content} content @param {Iterable<string>} owned
 */
export function pickableCards(content, owned) {
  const have = new Set(owned);
  return cardOrder(content).filter((id) => have.has(id) && id in /** @type {NonNullable<Content['causes']>} */ (content.causes).cards);
}

// ── 接上遊戲 ──

/** @param {Ctx} ctx */
function state(ctx) {
  return cleanPlaced(ctx.content.causes, ctx.featureData('causes')?.placed, ctx.game.cards);
}

/** @param {Ctx} ctx @param {Record<string, string>} placed */
function saveState(ctx, placed) {
  ctx.setFeatureData('causes', { placed, wrong: ctx.featureData('causes')?.wrong ?? 0 }); // wrong：放錯幾次（成就 causes-perfect，Task ACH2）
}

/** @param {Ctx} ctx @param {number} n */
const causeTitle = (ctx, n) => ctx.t(`scene.causes.cause${n}.title`);
/** @param {Ctx} ctx @param {string} id */
const cardTitle = (ctx, id) => ctx.t(ctx.content.cards[id].title);

/** 左邊告示的小字（`causes.impactBig.s<n>`）與右邊「官方沒公布的」（`causes.impactList.i<n>`）各幾條（Task FX22）。 */
export const IMPACT_SMALL = [1, 2, 3];
export const IMPACT_UNDISCLOSED = [1, 2, 3];

/** 告示：代價（三個大數字＋小字）或官方沒公布的。 @param {Ctx} ctx @param {'big' | 'list'} which */
function showImpact(ctx, which) {
  const t = ctx.t;
  /** @type {Node[]} */
  const nodes = [];
  if (which === 'big') {
    const big = el('div', 'rv-big');
    for (const i of [1, 2, 3]) {
      const item = el('div', 'rv-big-item');
      item.append(el('strong', 'rv-big-n', t(`causes.impactBig.n${i}`)), el('span', 'rv-big-label', t(`causes.impactBig.l${i}`)));
      big.append(item);
    }
    // Task FX22（R7）：左邊只放公布的大數字（小字是同一類的數字與個資法），右邊只放官方沒公布的；兩塊不重複
    const small = el('ul', 'rv-list');
    for (const i of IMPACT_SMALL) small.append(el('li', '', t(`causes.impactBig.s${i}`)));
    nodes.push(big, small);
  } else {
    const list = el('ul', 'rv-list');
    for (const i of IMPACT_UNDISCLOSED) list.append(el('li', '', t(`causes.impactList.i${i}`)));
    nodes.push(list);
  }
  ctx.sheet.showPanel({
    kind: 'causes-impact',
    title: t(which === 'big' ? 'causes.impactBig.title' : 'causes.impactList.title'),
    nodes,
    className: 'rv-panel',
    buttons: [{ label: t('ui.close') }],
  });
}

/** 展示台選卡的面板。 @param {Ctx} ctx @param {number} n */
function showPicker(ctx, n) {
  const { content, game } = ctx;
  const t = ctx.t;
  const data = content.causes;
  const placed = state(ctx);
  const ids = pickableCards(content, game.cards);
  /** @type {Node[]} */
  const nodes = [
    el('p', 'rv-cause', t('causes.pickNote', { n, title: causeTitle(ctx, n) })),
    el('p', 'sheet-note', t('causes.usedLabel', { used: t(`scene.causes.cause${n}.used`) })),
    el('p', 'sheet-note', t('causes.progress', { n: litCount(data, placed) })),
  ];
  if (!ids.length) nodes.push(el('p', 'sheet-note', t('causes.noCards')));
  const list = el('div', 'rv-picks');
  for (const id of ids) {
    const on = Object.entries(placed).find(([, cid]) => cid === id);
    const btn = el('button', 'rv-pick');
    btn.type = 'button';
    btn.dataset.card = id;
    btn.append(el('span', 'rv-pick-title', cardTitle(ctx, id)));
    if (on) {
      btn.disabled = true;
      btn.append(el('span', 'rv-pick-state', t('causes.placedOn', { n: on[0] })));
    }
    btn.addEventListener('click', () => {
      ctx.sheet.close();
      tryPlace(ctx, n, id);
    });
    list.append(btn);
  }
  nodes.push(list);
  ctx.sheet.showPanel({ kind: 'causes-pick', title: t('causes.pickTitle'), nodes, className: 'rv-panel', buttons: [] });
  /** @type {HTMLElement | null} */ (list.querySelector('button:not([disabled])'))?.focus();
}

/** 放卡（展示台面板選了一張之後）。 @param {Ctx} ctx @param {number} n @param {string} cardId */
export function tryPlace(ctx, n, cardId) {
  const { content, game } = ctx;
  const t = ctx.t;
  const data = content.causes;
  const before = state(ctx);
  const res = placeCard(data, before, n, cardId);
  const label = t(`scene.causes.cause${n}.label`);
  if (res.result === 'right') {
    saveState(ctx, res.placed);
    ctx.refreshObjects();
    const obj = ctx.visible.find((/** @type {SceneObject} */ o) => o.pedestal === n);
    if (obj) {
      if (content.motion) burst(game.visual, content.motion, ctx.reduced(), 'egg', obj.x, obj.y - 30, performance.now());
      ctx.addFloat(obj.x, obj.y, '✓', 'var(--lime)');
    }
    ctx.showToast(t('causes.right', { n }));
    if (allLit(data, res.placed)) finish(ctx);
    return;
  }
  if (res.result === 'used') {
    ctx.say([t('causes.placedOn', { n: /** @type {number} */ (res.on) })], label);
    return;
  }
  if (res.result === 'wrong') ctx.setFeatureData('causes', { placed: before, wrong: (ctx.featureData('causes')?.wrong ?? 0) + 1 }); // Task ACH2
  const lines = [t('causes.wrong', { card: cardTitle(ctx, cardId), title: causeTitle(ctx, n) })];
  if (res.other === null) lines.push(t('causes.wrongNone'));
  else lines.push(t('causes.otherHint', { title: causeTitle(ctx, /** @type {number} */ (res.other)) }));
  lines.push(`${t(`scene.causes.cause${n}.hint`)}${t('causes.noPenalty')}`);
  ctx.say(lines, label);
}

/** 五座都亮了：8c-1、8c-2 的話 → 根因卡 → 門開。看過一次就不再播（卡沒拿到的話補給）。 @param {Ctx} ctx */
function finish(ctx) {
  const { content, game } = ctx;
  const t = ctx.t;
  const ids = content.flow.find((/** @type {any} */ e) => e.room === SCENE)?.cards ?? [];
  const grant = () => ctx.grantCards(ids, (/** @type {string[]} */ fresh) => ctx.afterRoomCards(fresh));
  if (game.inspected.has(FLAG_REVEALED)) {
    if (!roomSolved(content, game.cards, SCENE)) grant();
    return;
  }
  game.inspected.add(FLAG_REVEALED);
  ctx.persist();
  ctx.say([t('causes.allLit1'), t('causes.allLit2')], t('scene.causes.name'), () => {
    ctx.refreshObjects();
    ctx.say([t('causes.avoid1'), t('causes.avoid2')], t('scene.causes.name'), grant);
  });
}

/** 世界座標換到畫布。 @param {CanvasRenderingContext2D} g @param {DrawView} view */
function projector(g, view) {
  const s = g.canvas.width / view.viewW;
  return { s, x: (/** @type {number} */ x) => (x - view.camX) * s, y: (/** @type {number} */ y) => (y - view.camY) * s };
}

/**
 * 小字牌。
 * @param {CanvasRenderingContext2D} g @param {string} text @param {number} cx @param {number} cy
 * @param {number} px 字的大小 @param {number} s 縮放 @param {string} bg @param {string} fg
 */
export function drawChip(g, text, cx, cy, px, s, bg, fg) {
  g.font = `${px}px "Cubic 11", ui-monospace, monospace`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const padX = Math.max(2, Math.round(2 * s));
  const padY = Math.max(1, Math.round(1.5 * s));
  const w = Math.ceil(g.measureText(text).width + padX * 2);
  const h = Math.ceil(px + padY * 2);
  g.fillStyle = bg;
  g.fillRect(Math.round(cx - w / 2), Math.round(cy - h / 2), w, h);
  g.fillStyle = fg;
  g.fillText(text, Math.round(cx), Math.round(cy));
}

export default defineFeature({
  id: 'causes',
  scenes: { onEnterScene: [SCENE], onInteract: [SCENE], draw: [SCENE] },

  /** 展示台亮不亮（act/done 讓沒亮的變暗）；有 openSprite 的門依開關換圖。 @param {Ctx} ctx @param {SceneObject[]} list */
  objects(ctx, list) {
    const { game } = ctx;
    const placed = game.sceneId === SCENE ? state(ctx) : {};
    return list.map((obj) => {
      if (obj.openSprite) return { ...obj, sprite: game.doorOpen(obj) ? obj.openSprite : obj.sprite, lockedSprite: obj.sprite };
      if (obj.pedestal) return { ...obj, act: true, done: !placed[String(obj.pedestal)], lit: Boolean(placed[String(obj.pedestal)]) };
      return obj;
    });
  },

  /** 門的圖每一幀跟著開關換（收卡之後不用重算物件）。 @param {Ctx} ctx */
  tick(ctx) {
    for (const obj of ctx.visible) {
      if (obj.openSprite && obj.lockedSprite) obj.sprite = ctx.game.doorOpen(obj) ? obj.openSprite : obj.lockedSprite;
    }
  },

  /** 進來時：五座都亮了但還沒拿到根因卡（例如看揭曉時關掉了），補上。 @param {Ctx} ctx */
  onEnterScene(ctx) {
    if (allLit(ctx.content.causes, state(ctx)) && !roomSolved(ctx.content, ctx.game.cards, SCENE) && ctx.game.inspected.has(FLAG_REVEALED)) {
      setTimeout(() => { if (ctx.game.sceneId === SCENE && !ctx.dialog.open && !ctx.sheet.isOpen) finish(ctx); }, 400);
    }
  },

  /** @param {Ctx} ctx @param {SceneObject} obj */
  onInteract(ctx, obj) {
    if (ctx.replaying()) return false;
    const t = ctx.t;
    const data = ctx.content.causes;
    if (obj.door && obj.door.requires === SCENE && !ctx.game.doorOpen(obj)) {
      ctx.say([t('causes.lockedDoor', { n: litCount(data, state(ctx)) })], t(/** @type {string} */ (obj.label)));
      return true;
    }
    if (obj.impact) {
      ctx.markInspected(obj.id);
      showImpact(ctx, obj.impact);
      return true;
    }
    if (obj.pedestal) {
      const n = obj.pedestal;
      const placed = state(ctx);
      ctx.markInspected(obj.id);
      if (placed[String(n)]) {
        const lines = [t('causes.litLine', { n, title: causeTitle(ctx, n), card: cardTitle(ctx, placed[String(n)]) })];
        if (ctx.game.inspected.has(FLAG_REVEALED) && causeOf(data, n)?.avoidable) lines.push(t('causes.avoidTag'));
        ctx.say(lines, t(/** @type {string} */ (obj.label)));
        if (allLit(data, placed)) finish(ctx);
      } else {
        showPicker(ctx, n);
      }
      return true;
    }
    return false;
  },

  /** 亮起的台：金色光暈與編號；揭曉後兩個可以避免的根因多一個標籤。 @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view */
  draw(ctx, g, view) {
    if (ctx.replaying()) return;
    const p = projector(g, view);
    const revealed = ctx.game.inspected.has(FLAG_REVEALED);
    const data = ctx.content.causes;
    g.setTransform(1, 0, 0, 1, 0, 0);
    for (const obj of ctx.visible) {
      if (!obj.pedestal) continue;
      const cx = p.x(obj.x);
      const top = obj.y - 48;
      const pulse = view.reduced ? 1 : 0.75 + 0.25 * Math.sin(view.now / 300 + obj.pedestal);
      if (obj.lit) {
        g.save();
        g.globalAlpha = 0.35 * pulse;
        g.fillStyle = '#ffcd75';
        g.beginPath();
        g.ellipse(cx, p.y(top + 6), 16 * p.s, 9 * p.s, 0, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
      const px = Math.max(8, Math.round(7 * p.s));
      // Task FX4：編號貼在台座正面（不放台子上方），面對台子時頭上的金色箭頭就不會跟編號疊在一起
      drawChip(g, String(obj.pedestal), cx, p.y(obj.y + NUMBER_DY), px, p.s, obj.lit ? '#ffcd75' : 'rgba(26, 28, 44, 0.8)', obj.lit ? '#1a1c2c' : '#94b0c2');
      if (revealed && causeOf(data, obj.pedestal)?.avoidable) {
        drawChip(g, ctx.t('causes.avoidTag'), cx, p.y(obj.y + AVOID_DY), px, p.s, '#b13e53', '#f4f4f4');
      }
    }
  },

  /** @param {Ctx} ctx @param {Snapshot} snap */
  snapshot(ctx, snap) {
    const placed = state(ctx);
    return { ...snap, causes: { placed, lit: litCount(ctx.content.causes, placed), revealed: ctx.game.inspected.has(FLAG_REVEALED) } };
  },
});
