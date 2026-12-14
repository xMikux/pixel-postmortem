// @ts-check
// 功能模組：小龍吃謊言（試玩回饋）。
// - 只有小龍玩家（暱稱 Efina）看得到：一路上的幾個場景冒出謊言小生物（lie-*.png，飄浮、偶爾哭哭）和幾顆發亮的真相。
// - 謊言＝事件裡被證明是錯的說法或假設；吃下去甜甜的，再說出後來被推翻的事實。真相吃下去很苦，但會說出那個真相。
// - 吃掉的存在 ext.dragon.eaten；背包多一頁「吃過的謊言」；全部吃完解開成就 dragon-snacks。
// 規則（純函式）在 js/lies.js，內容在 content/shared/data/lies.json，字在 i18n 的 lies 命名空間。位置由這裡注入，不改場景檔。
/** @import { BagData, Ctx, DrawView, SceneObject, Snapshot } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { el } from '../../engine/dom.js';
import { textRevision } from '../../engine/i18n.js';
import { COLORS } from '../../engine/palette.js';
import { PIXEL_FONT_STACK } from '../../engine/render-tags.js';
import { DRAGON_KIND, playerKind } from '../progress.js';
import { emoteFrame } from '../../engine/motion.js';
import { unlock } from './achievements.js';
import * as L from '../lies.js';
import { visitedStations } from '../travelmap.js';

const SAVE_ID = 'dragon';
const EAT_MS = 620;

// ── 執行中的狀態（不存檔） ──
const S = {
  /** @type {any} */ focus: null,
  /** @type {{ item: any, x: number, y: number, at: number }[]} */ eating: [],
  frozen: false,
};

/** @param {Ctx} ctx */
const isDragon = (ctx) => playerKind(ctx.getSave()) === DRAGON_KIND;

/** @param {Ctx} ctx */
const items = (ctx) => ctx.content.lies?.items ?? [];

/** @param {Ctx} ctx */
const stored = (ctx) => L.loadDragonData(ctx.featureData(SAVE_ID));

/** @param {Ctx} ctx */
const itemOf = (ctx, /** @type {string | undefined} */ id) => items(ctx).find((item) => item.id === id);

/** 吃掉一個：記進存檔、從場景拿掉、播吃掉的樣子、說話；全部吃完解開成就。 @param {Ctx} ctx @param {SceneObject} obj @param {number} at */
function eatSnack(ctx, obj, at) {
  const item = itemOf(ctx, obj.snack);
  if (!item) return;
  const data = stored(ctx);
  const before = L.eatenOfKind(items(ctx), data.eaten, /** @type {'lie' | 'truth'} */ (item.kind));
  const eaten = L.eat(data.eaten, item.id, items(ctx));
  // 吃掉的清單跟遊戲進度（位置、旗標）寫成同一筆存檔；ctx 沒有 persist（測試的假 ctx）時只寫模組資料
  if (typeof ctx.persist === 'function') ctx.persist({ [SAVE_ID]: { ...data, eaten } });
  else ctx.setFeatureData(SAVE_ID, { ...data, eaten });
  if (item.kind === 'lie' && !data.eaten.includes(item.id)) ctx.track?.('lie_eaten', { id: item.id });
  S.eating.push({ item, x: obj.x, y: obj.y, at });
  if (S.focus === obj) S.focus = null;
  ctx.refreshObjects();
  const t = ctx.t;
  const lines = L.eatLines(ctx.content.lies, item, before).map(({ key, vars }) =>
    t(key, vars ? Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, t(v)])) : undefined));
  ctx.say(lines, t('kinds.dragon'), () => {
    if (L.allEaten(items(ctx), eaten)) unlock(ctx, /** @type {NonNullable<Ctx['content']['lies']>} */ (ctx.content.lies).achievement); // 有東西吃就有 lies.json
  });
}

/**
 * 補發「謊言美食家」：存檔裡已經全部吃完，但最後那段對話沒有正常關掉（例如對話還開著就重新整理）。
 * 已經解開的 unlock 會略過，不會重複跳提示。
 * @param {Ctx} ctx
 */
function catchUpUnlock(ctx) {
  const data = ctx.content.lies;
  if (data?.achievement && L.allEaten(items(ctx), stored(ctx).eaten)) unlock(ctx, data.achievement);
}

// ── 畫圖 ──

/** @param {DrawView} view @param {CanvasRenderingContext2D} g */
function viewport(view, g) {
  const s = g.canvas.width / view.viewW;
  return { s, wx: (/** @type {number} */ x) => (x - view.camX) * s, wy: (/** @type {number} */ y) => (y - view.camY) * s };
}

/**
 * 一格一格畫的圓（世界像素的格子，半徑 r）。
 * @param {CanvasRenderingContext2D} g @param {number} cx @param {number} cy @param {number} r @param {number} u 一格幾個畫布像素
 */
function pixelDisc(g, cx, cy, r, u) {
  for (let dy = -r; dy <= r; dy++) {
    const half = Math.floor(Math.sqrt(r * r - dy * dy + r * 0.6));
    g.fillRect(Math.round(cx - half * u), Math.round(cy + dy * u), (half * 2 + 1) * u, u);
  }
}

/**
 * 一顆真相：沒有臉的白色小球，外面一圈淡淡的光。減少動態效果時光不閃、不轉。
 * scale：吃掉時縮小；img：truth.png 的一格（沒有就程式畫）。
 * @param {CanvasRenderingContext2D} g @param {number} cx @param {number} cy @param {number} u
 * @param {{ now: number, phase: number, reduced: boolean, scale?: number,
 *   img?: { img: CanvasImageSource, sx: number, sy: number, sw: number, sh: number } | null }} look
 */
function drawTruth(g, cx, cy, u, { now, phase, reduced, scale = 1, img = null }) {
  const r = Math.max(1, Math.round(6 * scale));
  g.save();
  g.globalAlpha = reduced ? 0.22 : 0.16 + 0.1 * (Math.sin(now / 600 + phase) + 1) / 2;
  g.fillStyle = COLORS.white;
  pixelDisc(g, cx, cy, img ? r + 8 : r + 4, u); // 圖的小球半徑約 10，光圈跟著放大
  g.restore();
  if (img) {
    // 有圖（truth.png）：以 (cx, cy) 為中心畫圖，吃掉時跟著縮小
    const w = Math.round(img.sw * u * scale);
    const h = Math.round(img.sh * u * scale);
    g.drawImage(img.img, img.sx, img.sy, img.sw, img.sh, Math.round(cx - w / 2), Math.round(cy - h / 2), w, h);
  } else {
    drawTruthBall(g, cx, cy, u, r, scale);
  }
  if (!reduced && scale === 1) {
    // 四顆小亮點繞著轉
    g.fillStyle = COLORS.white;
    for (let i = 0; i < 4; i++) {
      const a = now / 900 + phase + (i * Math.PI) / 2;
      const d = (img ? r + 10 : r + 6) * u;
      g.fillRect(Math.round(cx + Math.cos(a) * d), Math.round(cy + Math.sin(a) * d * 0.6), u, u);
    }
  }
}

/**
 * 沒有圖時程式畫的白色小球（原本的畫法）。
 * @param {CanvasRenderingContext2D} g @param {number} cx @param {number} cy @param {number} u @param {number} r @param {number} scale
 */
function drawTruthBall(g, cx, cy, u, r, scale) {
  g.fillStyle = COLORS.ink;
  pixelDisc(g, cx, cy, r + 1, u);
  g.fillStyle = COLORS.mist;
  pixelDisc(g, cx, cy, r, u);
  g.fillStyle = COLORS.paper;
  pixelDisc(g, cx - u, cy - u, r - 1, u);
  g.fillStyle = COLORS.white;
  g.fillRect(Math.round(cx - 3 * u * scale), Math.round(cy - 3 * u * scale), 2 * u, 2 * u);
}

/** @type {WeakMap<CanvasRenderingContext2D, { revision: number, layouts: Map<string, { rows: string[], width: number }> }>} */
const bubbleMeasures = new WeakMap();

/** @param {CanvasRenderingContext2D} g @param {string} text @param {string} font @param {number} maxW */
function measureBubble(g, text, font, maxW) {
  let cache = bubbleMeasures.get(g);
  if (cache?.revision !== textRevision) {
    cache = { revision: textRevision, layouts: new Map() };
    bubbleMeasures.set(g, cache);
  }
  const key = `${font}|${maxW}|${text}`;
  const hit = cache.layouts.get(key);
  if (hit) return hit;
  const words = /[\u3000-鿿]/.test(text) ? [...text] : text.split(/(?<=\s)/);
  /** @type {string[]} */
  const rows = [];
  let row = '';
  for (const w of words) {
    if (row && g.measureText(row + w).width > maxW) {
      rows.push(row.trimEnd());
      row = w.trimStart();
    } else row += w;
  }
  if (row) rows.push(row.trimEnd());
  const layout = { rows, width: Math.max(...rows.map((r) => g.measureText(r).width)) };
  if (cache.layouts.size >= 256) cache.layouts.clear();
  cache.layouts.set(key, layout);
  return layout;
}

/** 小字牌（自動換行）。tail＝下面有小尖角。 @param {CanvasRenderingContext2D} g @param {string} text @param {number} cx @param {number} bottom @param {number} s @param {{ maxW?: number, tail?: boolean, bg?: string, fg?: string, px?: number }} [opts] */
function bubble(g, text, cx, bottom, s, { maxW = 150, tail = true, bg = COLORS.paper, fg = COLORS.ink, px = 9 } = {}) {
  const size = Math.round(Math.max(px * s, 10));
  const font = `${size}px ${PIXEL_FONT_STACK}`;
  g.font = font;
  const { rows, width } = measureBubble(g, text, font, maxW * s);
  const pad = Math.round(4 * s);
  const gap = Math.round(2 * s);
  const height = rows.length * (size + gap) - gap + pad * 2;
  const w = Math.ceil(width + pad * 2);
  const left = Math.round(Math.max(2, Math.min(g.canvas.width - w - 2, cx - w / 2)));
  const top = Math.round(bottom - height - (tail ? 4 * s : 0));
  const u = Math.max(1, Math.round(s));
  g.fillStyle = COLORS.ink;
  g.fillRect(left - u, top - u, w + u * 2, height + u * 2);
  g.fillStyle = bg;
  g.fillRect(left, top, w, height);
  if (tail) {
    g.fillStyle = COLORS.ink;
    for (let i = 0; i < 4; i++) g.fillRect(Math.round(cx - (4 - i) * u), top + height + i * u, (4 - i) * 2 * u, u);
    g.fillStyle = bg;
    for (let i = 0; i < 3; i++) g.fillRect(Math.round(cx - (3 - i) * u), top + height + i * u, (3 - i) * 2 * u, u);
  }
  g.textAlign = 'center';
  g.textBaseline = 'top';
  g.fillStyle = fg;
  let y = top + pad;
  for (const r of rows) {
    g.fillText(r, left + w / 2, y);
    y += size + gap;
  }
  return top;
}

/** @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {SceneObject} obj
 * @param {{wx: (x: number) => number, wy: (y: number) => number, u: number}} projection
 * @param {{ now: number, phase: number, reduced: boolean, bob: number }} motion bob：往上飄的高度 */
function drawTruthSnack(ctx, g, obj, { wx, wy, u }, { now, phase, reduced, bob }) {
  const img = obj.sprite && obj.sprite !== 'none' ? ctx.sprites?.frame?.(obj.sprite, 0) : null;
  if (img) {
    // 真相的圖（truth.png）：底邊離地 2 px 上下飄，外面一圈淡淡的光、四顆小亮點照舊
    drawTruth(g, Math.round(wx(obj.x)), Math.round(wy(obj.y - img.sh / 2 - bob - 2)), u, { now, phase, reduced, img });
    obj.top = obj.y - img.sh - bob - 2;
  } else {
    drawTruth(g, Math.round(wx(obj.x)), Math.round(wy(obj.y - 14 - bob)), u, { now, phase, reduced });
    obj.top = obj.y - 26 - bob;
  }
}

/** @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {SceneObject} obj @param {ReturnType<typeof viewport> & { u: number }} projection @param {number} now @param {boolean} reduced */
function drawSnack(ctx, g, obj, { s, wx, wy, u }, now, reduced) {
  const phase = L.phaseOf(obj.id);
  const bob = L.bobOffset(now, phase, reduced);
  // 地上的影子：飄起來時變小
  g.save();
  g.globalAlpha = 0.28;
  g.fillStyle = COLORS.ink;
  g.beginPath();
  g.ellipse(wx(obj.x), wy(obj.y), (7 - bob * 0.6) * s, 2.2 * s, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();
  if (obj.snackKind === 'truth') {
    drawTruthSnack(ctx, g, obj, { wx, wy, u }, { now, phase, reduced, bob });
    return;
  }
  const frame = ctx.sprites?.frame?.(/** @type {string} */ (obj.sprite), 0);
  if (!frame) return;
  const cry = L.sobbing(now, phase, reduced);
  const sway = cry ? Math.sin(now / 40) * 0.8 : 0;
  const left = Math.round(wx(obj.x + sway - frame.sw / 2));
  const top = Math.round(wy(obj.y - frame.sh - bob - 2));
  g.drawImage(frame.img, frame.sx, frame.sy, frame.sw, frame.sh, left, top, Math.round(frame.sw * s), Math.round(frame.sh * s));
  obj.top = obj.y - frame.sh - bob - 2;
  if (cry) {
    // 哭哭：兩邊掉眼淚，頭上冒一個表情
    const since = (now + phase * 1000) % 4600;
    g.fillStyle = COLORS.cyan;
    for (let i = 0; i < 3; i++) {
      const p = ((since / 400) + i / 3) % 1;
      for (const side of [-1, 1]) {
        g.globalAlpha = 1 - p;
        g.fillRect(Math.round(wx(obj.x + side * (5 + p * 4))), Math.round(wy(obj.top + 14 + p * 12)), u, u * 2);
      }
    }
    g.globalAlpha = 1;
    const emote = emoteFrame(ctx.sprites, ctx.content, 'sweat');
    if (emote) {
      g.drawImage(emote.img, emote.sx, emote.sy, emote.sw, emote.sh,
        Math.round(wx(obj.x + 6)), Math.round(wy(obj.top - emote.sh + 4)), Math.round(emote.sw * s), Math.round(emote.sh * s));
    }
  }
}

/** @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {ReturnType<typeof viewport> & { u: number }} projection @param {number} now @param {boolean} reduced @param {Ctx['game']['player']['pos'] | undefined} player */
function drawEatenSnacks(ctx, g, { s, wx, wy, u }, now, reduced, player) {
  // 吃掉：縮小、飛向小龍；減少動態效果時直接淡出
  S.eating = S.eating.filter((e) => now - e.at < EAT_MS);
  for (const e of S.eating) {
    const p = Math.max(0, (now - e.at) / EAT_MS);
    const to = player ?? [e.x, e.y];
    const x = reduced ? e.x : e.x + (to[0] - e.x) * p;
    const y = reduced ? e.y : e.y + (to[1] - 18 - e.y) * p;
    const k = reduced ? 1 : 1 - p * 0.8;
    g.save();
    g.globalAlpha = reduced ? Math.max(0, 1 - p) : 1;
    if (e.item.kind === 'truth') {
      const img = e.item.sprite ? ctx.sprites?.frame?.(e.item.sprite, 0) : null;
      drawTruth(g, Math.round(wx(x)), Math.round(wy(y - (img ? img.sh / 2 + 2 : 14))), u, { now, phase: 0, reduced: true, scale: k, img });
    } else {
      const frame = ctx.sprites?.frame?.(e.item.sprite, 0);
      if (frame) {
        const w = frame.sw * k * s;
        g.drawImage(frame.img, frame.sx, frame.sy, frame.sw, frame.sh, Math.round(wx(x) - w / 2), Math.round(wy(y - 16) - w / 2), Math.round(w), Math.round(w));
      }
    }
    g.restore();
  }
}

/** @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {SceneObject[]} snacks
 * @param {ReturnType<typeof viewport> & {u: number}} projection
 * @param {Ctx['game']['player']['pos'] | undefined} player @param {number} nearPx */
function drawSnackFocus(ctx, g, snacks, { s, wx, wy, u }, player, nearPx) {
  // 焦點：頭上的小箭頭＋名字
  const focus = S.focus;
  if (focus && snacks.includes(focus)) {
    const ax = Math.round(wx(focus.x));
    const y0 = Math.round(wy((focus.top ?? focus.y - 34) - 3)) - 6 * u;
    g.fillStyle = COLORS.ink;
    for (let row = 0; row < 4; row++) g.fillRect(ax - (5 - row) * u, y0 + row * u - u, (5 - row) * 2 * u, u * 2);
    g.fillStyle = COLORS.gold;
    for (let row = 0; row < 4; row++) g.fillRect(ax - (4 - row) * u, y0 + row * u, (4 - row) * 2 * u, u);
    const near = player && focus.snackKind === 'lie' && Math.hypot(player[0] - focus.x, player[1] - focus.y) <= nearPx && !S.frozen;
    if (!near) bubble(g, ctx.t(focus.label), ax, y0 - u * 2, s, { tail: false, bg: COLORS.gold, px: 8 });
  }
}

/** @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view */
function drawSnacks(ctx, g, view) {
  const { s, wx, wy } = viewport(view, g);
  const u = Math.max(1, Math.round(s));
  const now = view.now;
  const reduced = Boolean(ctx.reduced?.());
  const snacks = (ctx.visible ?? []).filter((/** @type {SceneObject} */ o) => o.snack);
  const player = ctx.game?.player?.pos;
  const nearPx = ctx.content.lies?.nearPx ?? 60;
  for (const obj of snacks) drawSnack(ctx, g, obj, { s, wx, wy, u }, now, reduced);
  // 靠近的謊言哭著說它那句話（對話中不說）
  if (player && !S.frozen) {
    for (const obj of snacks) {
      if (obj.snackKind !== 'lie') continue;
      if (Math.hypot(player[0] - obj.x, player[1] - obj.y) > nearPx) continue;
      bubble(g, ctx.t(`lies.item.${obj.snack}.claim`), wx(obj.x), wy((obj.top ?? obj.y - 34) - 2), s, { maxW: 140, px: 7.5 });
    }
  }
  drawSnackFocus(ctx, g, snacks, { s, wx, wy, u }, player, nearPx);
  drawEatenSnacks(ctx, g, { s, wx, wy, u }, now, reduced, player);
}

// ── 背包的「吃過的謊言」頁 ──

/** @param {Ctx} ctx @param {HTMLElement} body */
function renderRecord(ctx, body) {
  const { t, content } = ctx;
  const list = items(ctx);
  const { eaten } = stored(ctx);
  body.append(el('p', 'sheet-note lies-count', t('lies.count', {
    n: eaten.length, total: list.length, lies: L.eatenOfKind(list, eaten, 'lie'), truths: L.eatenOfKind(list, eaten, 'truth'),
  })));
  body.append(el('p', 'sheet-note', t('lies.note')));
  const { game } = ctx;
  const known = L.knownScenes(list, {
    visited: visitedStations(content, { inspected: game?.inspected ?? [], cards: game?.cards ?? [], here: game?.sceneId }),
    inspected: game?.inspected ?? [], here: game?.sceneId, eaten,
  });
  for (const row of L.recordRows(list, eaten)) {
    const box = el('article', `ev-card is-egg${row.eaten ? '' : ' is-missing'}`);
    box.dataset.lie = row.id;
    if (row.eaten) {
      // 標點放在 i18n（英文用半形）
      const head = t('lies.head', { kind: t(`lies.kind.${row.kind}`), taste: t(`lies.taste.${row.kind}`) });
      box.append(el('h3', '', row.kind === 'lie' ? t('lies.headClaim', { head, claim: t(`lies.item.${row.id}.claim`) }) : head));
      box.append(el('p', '', t(`lies.item.${row.id}.fact`)));
    } else {
      const scene = content.scenes?.[row.scene];
      box.append(el('h3', '', t('ui.cardMissing')));
      // 還沒去過的場景不說名字（跟彩蛋圖鑑一樣）
      const name = scene && known.has(row.scene) ? t(scene.name) : t('lies.unknownScene');
      box.append(el('span', 'ev-room', t('lies.missing', { scene: name })));
    }
    body.append(box);
  }
}

export default defineFeature({
  id: 'lies',

  /** @param {Ctx} ctx */
  onStart(ctx) {
    S.focus = null;
    S.eating = [];
    catchUpUnlock(ctx);
  },

  onLeaveScene() {
    S.focus = null;
    S.eating = [];
  },

  /** 小龍到過有謊言的場景：記一個旗標，紀錄頁才寫得出場景名。 @param {Ctx} ctx @param {{ sceneId: string }} info */
  onEnterScene(ctx, { sceneId }) {
    catchUpUnlock(ctx);
    if (!ctx.content.lies || !isDragon(ctx) || !items(ctx).some((/** @type {any} */ it) => it.scene === sceneId)) return;
    const flag = L.seenFlag(sceneId);
    if (ctx.game.inspected.has(flag)) return;
    ctx.game.inspected.add(flag);
    ctx.persist?.();
  },

  /** 小龍玩家：這個場景還沒吃掉的謊言與真相（重播中不出現）。 @param {Ctx} ctx @param {SceneObject[]} list */
  objects(ctx, list) {
    if (!ctx.content.lies || !isDragon(ctx) || ctx.replaying?.()) return list;
    const here = L.snacksIn(items(ctx), ctx.game.sceneId, stored(ctx).eaten);
    return here.length ? [...list, ...here.map(L.snackObject)] : list;
  },

  /** @param {Ctx} ctx @param {SceneObject} obj @param {{ now: number }} info */
  onInteract(ctx, obj, { now }) {
    if (!obj?.snack) return false;
    eatSnack(ctx, obj, now);
    return true;
  },

  /** @param {Ctx} ctx @param {{ frozen: boolean }} info */
  tick(ctx, { frozen }) {
    S.frozen = frozen;
  },

  /** 謊言與真相自己畫（核心不畫它們、也不畫它們腳邊的箭頭）。 @param {Ctx} ctx @param {DrawView} opts */
  drawOptions(ctx, opts) {
    if (!isDragon(ctx)) {
      S.focus = null;
      return opts;
    }
    const objects = opts.objects ?? [];
    if (!objects.some((/** @type {SceneObject} */ o) => o.snack) && !opts.focus?.snack) {
      S.focus = null;
      return opts;
    }
    const out = { ...opts, objects: objects.filter((/** @type {SceneObject} */ o) => !o.snack) };
    S.focus = opts.focus?.snack ? opts.focus : null;
    if (S.focus) out.focus = null;
    return out;
  },

  /** @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view */
  draw(ctx, g, view) {
    if (!ctx.content.lies || !isDragon(ctx)) return;
    if (!(ctx.visible ?? []).some((/** @type {SceneObject} */ o) => o.snack) && !S.eating.length) return;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingEnabled = false;
    drawSnacks(ctx, g, view);
    g.restore();
  },

  /** 小龍玩家的背包多一頁「吃過的謊言」。 @param {Ctx} ctx @param {BagData} bag */
  bag(ctx, bag) {
    if (!ctx.content.lies || !isDragon(ctx)) return bag;
    return {
      ...bag,
      pages: [...(bag.pages ?? []), { id: 'lies', label: ctx.t('lies.tab'), render: (/** @type {HTMLElement} */ body) => renderRecord(ctx, body) }],
    };
  },

  /** @param {Ctx} ctx @param {Snapshot} snap */
  snapshot(ctx, snap) {
    if (!ctx.content.lies) return snap;
    return {
      ...snap,
      lies: {
        eaten: stored(ctx).eaten,
        total: items(ctx).length,
        here: isDragon(ctx) ? (ctx.visible ?? []).filter((o) => o.snack)
          .map((o) => ({ id: o.snack, kind: o.snackKind, x: o.x, y: o.y })) : [],
      },
    };
  },
});
