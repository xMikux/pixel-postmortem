// @ts-check
// 功能模組：祭典廣場（場景 plaza）。零信任的三根柱子 → 結論、反思題、謝幕；紀念碑（Task FX17 起合併了計數石）；主線計時（17 分鐘）；
// 12 月 8 日 16:01 的祭典燈籠。設定在 content/rooms/plaza/plaza.json，字在 i18n 的 plaza 命名空間。
// 規則都是純函式（時間從外面傳進來），掛鉤只做接線；測試在 test/plaza.test.js。
/** @import { Ctx, DrawView, SaveData, SceneObject, Snapshot } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { el } from '../../engine/dom.js';
import { inspectKey } from '../save.js';
import { hslToRgb, rgbToHsl } from '../../engine/sprites.js';
import { keepStorage, lastBuilt, readKeep, unlock, writeKeep } from './achievements.js';

export const PLAZA = 'plaza';
const FINALE = 'finale';
const RUN_SAVE_MS = 5000;
const DEFAULT_LANTERN = { month: 12, day: 8, hour: 16, minute: 1 };

// ── 純函式 ──

/**
 * 這個時間是不是「12 月 8 日 16:01 那一分鐘」（本機時間，哪一年都算）。
 * @param {Date} date @param {{ month: number, day: number, hour: number, minute: number }} [when]
 */
export function isLanternTime(date, when = DEFAULT_LANTERN) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return false;
  return date.getMonth() + 1 === when.month && date.getDate() === when.day
    && date.getHours() === when.hour && date.getMinutes() === when.minute;
}

/** 走完主線花的時間在 minutes 分鐘以內（含）。 @param {number} ms @param {number} [minutes] */
export function isFastRun(ms, minutes = 17) {
  return Number.isFinite(ms) && ms > 0 && ms <= minutes * 60_000;
}

/** @param {number} ms @returns {{ h: number, m: number, s: number }} */
export function splitDuration(ms) {
  const total = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  return { h: Math.floor(total / 3600), m: Math.floor(total / 60) % 60, s: total % 60 };
}

/** 「16:59」或「1:02:03」。 @param {number} ms */
export function formatDuration(ms) {
  const { h, m, s } = splitDuration(ms);
  const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** 計數石上的數字（34,978 起算）。 @param {number} start @param {number} clicks */
export function stoneCount(start, clicks) {
  return start + Math.max(0, Math.floor(Number.isFinite(clicks) ? clicks : 0));
}

/** 千分位逗號（兩種語言都用）。 @param {number} n */
export function formatCount(n) {
  return Math.floor(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * @typedef {{ ms: number, done?: boolean, untimed?: boolean }} Run
 * ms：累積的遊玩時間（只算遊戲畫面開著、在跑的時候）；done：到謝幕了；untimed：不是從頭開始的（舊存檔），不算快不快。
 */

/** @param {unknown} raw @returns {Run | null} */
export function cleanRun(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const data = /** @type {any} */ (raw);
  if (!Number.isFinite(data.ms) || data.ms < 0) return null;
  /** @type {Run} */
  const run = { ms: data.ms };
  if (data.done === true) run.done = true;
  if (data.untimed === true) run.untimed = true;
  return run;
}

/**
 * 進遊戲時：存檔裡有計時就接著算；沒有的話，看起來是新遊戲（在起點、沒有證據卡）就從 0 開始，否則記成不計時。
 * @param {SaveData} save @param {{ start: { scene: string } }} content
 * @returns {Run}
 */
export function runFor(save, content) {
  const saved = cleanRun(save?.ext?.[PLAZA]?.run);
  if (saved) return saved;
  const fresh = (save?.cards ?? []).length === 0 && (save?.scene ?? content.start.scene) === content.start.scene;
  return fresh ? { ms: 0 } : { ms: 0, untimed: true };
}

/** 加時間；謝幕之後就停。 @param {Run} run @param {number} ms */
export function addTime(run, ms) {
  if (run.done || !Number.isFinite(ms) || ms <= 0) return run;
  return { ...run, ms: run.ms + ms };
}

/** 謝幕：停表。 @param {Run} run */
export function finishRun(run) {
  return run.done ? run : { ...run, done: true };
}

/** 停表之後算不算「跟那天一樣快」。 @param {Run} run @param {number} [minutes] */
export function runIsFast(run, minutes = 17) {
  return Boolean(run.done && !run.untimed && isFastRun(run.ms, minutes));
}

/** 三根柱子看過哪幾根。 @param {Iterable<string>} inspected @param {{ object: string }[]} pillars */
export function pillarsSeen(inspected, pillars) {
  const have = new Set(inspected);
  return pillars.filter((p) => have.has(inspectKey(PLAZA, p.object))).length;
}

/** ?now=2026-12-08T16:01:30 可以假裝現在的時間（測燈籠用）。 @param {string} search @returns {Date | null} */
export function fakeNow(search) {
  try {
    const value = new URLSearchParams(search).get('now');
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  } catch {
    return null;
  }
}

// ── 柱子換色 ──

/** 三根柱子共用的圖（manifest 的鍵）；換過色的版本叫 `pillar@<柱子 id>`，只存在記憶體。 */
export const PILLAR_SPRITE = 'pillar';
/** @param {string} id */
export const pillarSprite = (id) => `${PILLAR_SPRITE}@${id}`;

/** '#3b5dc9' → [59, 93, 201]；格式不對回傳 null。 @param {unknown} hex @returns {[number, number, number] | null} */
export function parseHex(hex) {
  const m = typeof hex === 'string' ? /^#([0-9a-f]{6})$/i.exec(hex.trim()) : null;
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** 柱子原圖的色帶：飽和的紅色（火焰是橘黃、石頭是灰白，都不算）。 @param {number} h @param {number} s */
export const isBand = (h, s) => s >= 0.3 && (h >= 330 || h < 12);
/** 原圖色帶的主色亮度（148, 41, 59）。 */
const BAND_L = 0.37;

/**
 * 把柱子中間的紅色帶換成指定顏色（就地改 RGBA）：色相、飽和度換成目標色，亮度照原本的明暗、整體往目標色的亮度移一半。
 * 石頭、火焰、描邊、透明像素都不動。
 * @param {Uint8ClampedArray | number[]} data @param {[number, number, number]} rgb
 */
export function tintBand(data, rgb) {
  const [th, ts, tl] = rgbToHsl(...rgb);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
    if (!isBand(h, s)) continue;
    const [r, g, b] = hslToRgb(th, Math.max(ts, 0.45), Math.min(0.92, Math.max(0.12, l + (tl - BAND_L) * 0.5)));
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  }
  return data;
}

/** 換好色的柱子（離屏 canvas，每種顏色只做一次）。 @type {Map<string, any>} */
const pillarCanvases = new Map();
/** 已經掛上換色版本的圖庫（換場景、重新開始都不重做）。 @type {WeakSet<object>} */
const patchedSprites = new WeakSet();

/**
 * 第一次進廣場時，依 data/plaza.json 的 color 把三根柱子各做一張離屏 canvas，
 * 再讓圖庫的 frame() 認得 `pillar@<id>` 這幾個名字（其他名字照舊）。成功回傳 true。
 * @param {Ctx} ctx
 */
function preparePillars(ctx) {
  const sprites = ctx.sprites;
  if (!sprites?.image || !globalThis.document?.createElement) return false;
  if (patchedSprites.has(sprites)) return true;
  const img = sprites.image(PILLAR_SPRITE);
  if (!img) return false;
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  for (const pillar of pillars(ctx)) {
    const rgb = parseHex(pillar.color);
    if (!rgb) continue;
    const canvas = globalThis.document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    if (!g) continue;
    g.imageSmoothingEnabled = false;
    g.drawImage(img, 0, 0);
    const data = g.getImageData(0, 0, w, h);
    tintBand(data.data, rgb);
    g.putImageData(data, 0, 0);
    pillarCanvases.set(pillarSprite(pillar.id), canvas);
  }
  const frame = sprites.frame;
  sprites.frame = (/** @type {string} */ name, /** @type {number} */ now) => {
    const canvas = pillarCanvases.get(name);
    if (!canvas) return frame.call(sprites, name, now);
    return { img: canvas, sx: 0, sy: 0, sw: canvas.width, sh: canvas.height, frame: 0, frames: 1 };
  };
  patchedSprites.add(sprites);
  return true;
}

// ── 畫面 ──

/** 一條來源：名字＋原文＋Wayback 備份。 @param {Ctx} ctx @param {{ name: string, url: string, archive: string, en?: any }} source */
function sourceItem(ctx, source) {
  const links = ctx.i18n?.lang === 'en' && source.en ? source.en : source;
  const item = el('li', '', `${ctx.t(source.name)} `);
  for (const [label, href] of [[ctx.t('ui.original'), links.url], [ctx.t('ui.archive'), links.archive]]) {
    const a = el('a', '', label);
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    item.append(a);
  }
  return item;
}

/** @param {string} text @param {string} href */
function link(text, href) {
  const a = el('a', '', text);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

/** @param {string[]} items */
function list(items, ordered = false) {
  const box = el(ordered ? 'ol' : 'ul', 'plaza-list');
  for (const item of items) box.append(el('li', '', item));
  return box;
}

// ── 模組狀態（一個分頁只有一個遊戲） ──

/** @type {Run} */
let run = { ms: 0, untimed: true };
let lastRunSave = 0;
let lit = false;
let litToastShown = false;

/** @param {Ctx} ctx */
const cfg = (ctx) => /** @type {Partial<NonNullable<Ctx['content']['plaza']>>} */ (ctx.content.plaza ?? {});
/** @param {Ctx} ctx */
const pillars = (ctx) => /** @type {any[]} */ (cfg(ctx).pillars ?? []);
/** @param {Ctx} ctx */
const finaleDone = (ctx) => ctx.game.inspected.has(inspectKey(PLAZA, FINALE));
/** 計數石點了幾下（存在本機的 pixel-postmortem-keep，讀一次就記在這裡）。 @type {number | null} */
let stoneCache = null;
/** @param {Ctx} ctx */
const stoneClicks = (ctx) => {
  if (stoneCache === null) {
    const n = readKeep(keepStorage(ctx)).stone;
    stoneCache = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }
  return stoneCache;
};
/** @param {Ctx} ctx */
const builtNames = (ctx) => (lastBuilt(ctx.featureData('defend')) ?? []).map((id) => ctx.t(`plaza.measure.${id}`));

/** @param {Ctx} ctx */
function saveRun(ctx) {
  ctx.setFeatureData(PLAZA, { ...ctx.featureData(PLAZA), run });
  lastRunSave = performance.now();
}

/** 柱子的面板：原則、事件裡怎麼被忽略、對應的防線、相關的證據卡。 @param {Ctx} ctx @param {SceneObject} obj */
function openPillar(ctx, obj) {
  const t = ctx.t;
  const pillar = pillars(ctx).find((p) => p.id === obj.zt);
  if (!pillar) return false;
  ctx.markInspected(obj.id);
  const base = `plaza.pillar.${pillar.id}`;
  const built = new Set(lastBuilt(ctx.featureData('defend')) ?? []);
  /** @type {HTMLElement[]} */
  const nodes = [
    el('p', 'plaza-en', t(`${base}.en`)),
    el('p', '', t(`${base}.principle`)),
    el('h4', 'plaza-h', t('plaza.pillar.seenTitle')),
    el('p', '', t(`${base}.seen`)),
    el('h4', 'plaza-h', t('plaza.pillar.measuresTitle')),
    list(pillar.measures.map((/** @type {string} */ id) =>
      `${t(`plaza.measure.${id}`)}${built.has(id) ? t('plaza.pillar.youBuilt') : ''}`)),
    el('h4', 'plaza-h', t('plaza.pillar.cardsTitle')),
  ];
  for (const id of pillar.cards) {
    if (ctx.game.cards.includes(id) && ctx.sheet.cardElement) {
      nodes.push(ctx.sheet.cardElement(id));
    } else {
      const box = el('article', 'ev-card is-missing');
      box.append(el('h3', '', t('ui.cardMissing')));
      nodes.push(box);
    }
  }
  const seen = pillarsSeen(ctx.game.inspected, pillars(ctx));
  nodes.push(el('p', 'sheet-note', t('plaza.pillar.progress', { n: seen, total: pillars(ctx).length })));
  const after = () => {
    if (seen >= pillars(ctx).length && !finaleDone(ctx)) playFinale(ctx);
  };
  ctx.sheet.showPanel({
    kind: 'pillar', title: t(`${base}.title`), nodes, className: 'plaza-pillar',
    buttons: [{ label: t('plaza.pillar.ok'), onClick: after }], onClose: after, single: true,
  });
  return true;
}

/**
 * 結論 → 反思題 → 謝幕。中途關掉（Esc、點外面）就直接跳到謝幕（最後一頁）。
 * 第一次自動播的時候右上的關閉藏起來、只留「下一頁」（single，Task FX17／RV1 R10）；從謝幕告示重看時照舊有關閉。
 * @param {Ctx} ctx
 */
function playFinale(ctx) {
  const t = ctx.t;
  const single = !finaleDone(ctx);
  const toCredits = () => showCredits(ctx);
  ctx.sheet.showPanel({
    kind: 'conclusion', title: t('plaza.conclusion.title'), className: 'plaza-finale',
    nodes: [
      el('p', 'sheet-note', t('plaza.conclusion.lead')),
      list([t('plaza.conclusion.l1'), t('plaza.conclusion.l2'), t('plaza.conclusion.l3')], true),
    ],
    buttons: [{ label: t('plaza.next'), onClick: () => showReflection(ctx, single) }],
    onClose: toCredits, single,
  });
}

/** 反思題：先問玩家防守時蓋了哪三道（存檔裡沒有就跳過），再給我們的答案。 @param {Ctx} ctx @param {boolean} [single] */
function showReflection(ctx, single = false) {
  const t = ctx.t;
  const names = builtNames(ctx);
  /** @type {HTMLElement[]} */
  const nodes = [el('p', 'plaza-question', t('plaza.reflection.question'))];
  if (names.length) nodes.push(el('h4', 'plaza-h', t('plaza.reflection.yours')), list(names));
  nodes.push(
    el('h4', 'plaza-h', t('plaza.reflection.ours')),
    list([t('plaza.reflection.a1'), t('plaza.reflection.a2')], true),
    el('p', 'sheet-note', `${t('plaza.reflection.whyLabel')}${t('plaza.reflection.why')}`),
  );
  ctx.sheet.showPanel({
    kind: 'reflection', title: t('plaza.reflection.title'), className: 'plaza-finale', nodes,
    buttons: [{ label: t('plaza.next'), onClick: () => showCredits(ctx) }],
    onClose: () => showCredits(ctx), single,
  });
}

/** 謝幕：停表、列來源與授權；關掉回廣場自由逛。 @param {Ctx} ctx */
function showCredits(ctx) {
  const t = ctx.t;
  const first = !finaleDone(ctx);
  if (!run.done) {
    run = finishRun(run);
    saveRun(ctx);
  }
  const fast = runIsFast(run, cfg(ctx).fastMinutes);
  /** @type {HTMLElement[]} */
  const nodes = [el('p', 'credits-lead', t('plaza.credits.by')), el('p', 'sheet-note', t('plaza.credits.unofficial'))];
  if (!run.untimed) {
    nodes.push(el('p', 'credits-time', t('plaza.credits.time', { time: formatDuration(run.ms) })));
    if (fast) nodes.push(el('p', 'credits-fast', t('plaza.fast')));
  }
  nodes.push(el('h4', 'plaza-h', t('plaza.credits.sourcesTitle')));
  const sources = el('ul', 'ev-sources credits-sources');
  for (const source of Object.values(ctx.content.sources ?? {})) sources.append(sourceItem(ctx, /** @type {any} */ (source)));
  for (const ref of cfg(ctx).refs ?? []) sources.append(sourceItem(ctx, ref));
  nodes.push(sources, el('h4', 'plaza-h', t('plaza.credits.assetsTitle')));
  const assets = el('ul', 'plaza-list credits-assets');
  assets.append(el('li', '', t('plaza.credits.art')));
  const font = el('li', '', `${t('plaza.credits.font')} `);
  font.append(link(t('plaza.credits.license'), '/fonts/Cubic_11-LICENSE.txt'));
  assets.append(font);
  for (const track of cfg(ctx).music ?? []) {
    const item = el('li', '', `${t('plaza.credits.track', { name: t(track.name), license: track.license })} `);
    item.append(link(t('ui.original'), track.url));
    assets.append(item);
  }
  nodes.push(assets, el('p', 'sheet-note', t('plaza.credits.musicNote')), el('p', 'credits-thanks', t('plaza.credits.thanks')));
  const end = () => {
    if (!first) return;
    ctx.markInspected(FINALE, PLAZA);
    unlock(ctx, 'finale');
    if (fast) {
      unlock(ctx, 'fast-run');
      ctx.showBanner?.(t('plaza.fast'), false, 2600);
    }
  };
  ctx.sheet.showPanel({
    kind: 'credits', title: t('plaza.credits.title'), className: 'plaza-credits', nodes,
    buttons: [{ label: t('plaza.credits.back'), onClick: end }], onClose: end,
  });
}

/**
 * 紀念碑（Task FX17 合併了計數石）：每調查一次，碑座上的數字加一（只存在這台裝置）；
 * 第一次調查才念碑文與數字的由來（之後只冒「+1」，免得點一百下要關一百次對話框）。
 * 主線時間只在謝幕面板上（RV1 R17：不在碑上重複）。
 * @param {Ctx} ctx @param {SceneObject} obj
 */
function touchMonument(ctx, obj) {
  const t = ctx.t;
  const clicks = stoneClicks(ctx) + 1;
  stoneCache = clicks;
  writeKeep(keepStorage(ctx), { stone: clicks });
  const total = stoneCount(cfg(ctx).stoneStart ?? 0, clicks);
  ctx.addFloat?.(obj.x, obj.y - 40, `+1`, '#ffcd75');
  if (clicks >= (cfg(ctx).stoneGoal ?? 100)) unlock(ctx, 'stone-100');
  if (!ctx.game.inspected.has(inspectKey(PLAZA, obj.id))) {
    ctx.markInspected(obj.id);
    ctx.say([
      t('plaza.monument.l1', { n: cfg(ctx).travelers ?? 42 }), t('plaza.monument.l2'),
      t('plaza.monument.count'), t('plaza.monument.now', { n: formatCount(total) }),
    ], t(/** @type {string} */ (obj.label)));
  }
  return true;
}

/** 謝幕告示：謝幕前說明怎麼開始，之後可以再看一次。 @param {Ctx} ctx @param {SceneObject} obj */
function readBoard(ctx, obj) {
  const t = ctx.t;
  ctx.markInspected(obj.id);
  if (!finaleDone(ctx)) {
    const seen = pillarsSeen(ctx.game.inspected, pillars(ctx));
    ctx.say([t('plaza.board.before'), t('plaza.pillar.progress', { n: seen, total: pillars(ctx).length })], t(/** @type {string} */ (obj.label)));
    return true;
  }
  ctx.say([t('plaza.board.after')], t(/** @type {string} */ (obj.label)), () => playFinale(ctx));
  return true;
}

// ── 燈籠（16:01） ──

/**
 * 掛在廣場上方的一串燈籠＋慢慢飄上去的天燈。座標都是世界座標。
 * @param {CanvasRenderingContext2D} g @param {DrawView} view @param {boolean} still
 */
function drawLanterns(g, view, still) {
  const s = g.canvas.width / view.viewW;
  const wx = (/** @type {number} */ x) => (x - view.camX) * s;
  const wy = (/** @type {number} */ y) => (y - view.camY) * s;
  const now = still ? 0 : view.now;
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  // 整片暖光
  g.fillStyle = 'rgba(255, 150, 70, 0.07)';
  g.fillRect(0, 0, g.canvas.width, g.canvas.height);
  // 繩子
  const ropeY = (/** @type {number} */ x) => 150 + 16 * (1 - ((x - 320) / 300) ** 2);
  g.strokeStyle = 'rgba(60, 30, 40, 0.9)';
  g.lineWidth = Math.max(1, Math.round(s));
  g.beginPath();
  for (let x = 20; x <= 620; x += 10) {
    if (x === 20) g.moveTo(wx(x), wy(ropeY(x)));
    else g.lineTo(wx(x), wy(ropeY(x)));
  }
  g.stroke();
  /** @param {number} x @param {number} y @param {number} w @param {number} h @param {string} body @param {number} alpha */
  const lantern = (x, y, w, h, body, alpha) => {
    g.globalAlpha = alpha;
    const glow = g.createRadialGradient(wx(x), wy(y), 0, wx(x), wy(y), 18 * s);
    glow.addColorStop(0, 'rgba(255, 190, 90, 0.45)');
    glow.addColorStop(1, 'rgba(255, 190, 90, 0)');
    g.fillStyle = glow;
    g.fillRect(wx(x - 18), wy(y - 18), 36 * s, 36 * s);
    g.fillStyle = body;
    g.fillRect(Math.round(wx(x - w / 2)), Math.round(wy(y - h / 2)), Math.round(w * s), Math.round(h * s));
    g.fillStyle = '#ffcd75';
    g.fillRect(Math.round(wx(x - w / 2)), Math.round(wy(y - h / 2 + h * 0.3)), Math.round(w * s), Math.max(1, Math.round(s)));
    g.fillStyle = '#333c57';
    g.fillRect(Math.round(wx(x - w / 2 + 1)), Math.round(wy(y - h / 2 - 1)), Math.round((w - 2) * s), Math.max(1, Math.round(s)));
    g.fillRect(Math.round(wx(x - w / 2 + 1)), Math.round(wy(y + h / 2)), Math.round((w - 2) * s), Math.max(1, Math.round(s)));
  };
  for (let i = 0; i < 16; i += 1) {
    const x = 38 + i * 37.5;
    const sway = still ? 0 : Math.sin(now / 900 + i) * 1.2;
    lantern(x + sway, ropeY(x) + 9, 10, 13, i % 3 === 1 ? '#ef7d57' : '#b13e53', 1);
  }
  // 天燈：從廣場慢慢往上飄
  const SKY = 9;
  for (let i = 0; i < SKY; i += 1) {
    const period = 16000 + (i % 3) * 2500;
    const phase = still ? (i + 0.5) / SKY : ((now + i * 1931) % period) / period;
    const x = 60 + ((i * 197) % 520) + (still ? 0 : Math.sin(now / 1400 + i * 2) * 6);
    const y = 330 - phase * 360;
    const fade = Math.min(1, phase * 5, (1 - phase) * 4);
    lantern(x, y, 7, 9, '#ffcd75', 0.85 * fade);
  }
  g.restore();
}

/**
 * 謝幕前、還沒看過的柱子腳下的光（Task FX17）：一圈柔光＋淡淡的光柱，慢慢呼吸（約 5.6 秒一次）；減少動態效果時停在中間的亮度。
 * 回傳 0–1 的亮度。 @param {number} now @param {boolean} reduced
 */
export function pillarBreath(now, reduced) {
  return reduced ? 0.5 : 0.5 + 0.5 * Math.sin(now / 900);
}

/** 紀念碑座上的數字、柱子腳下的光圈。 @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view */
function drawMarks(ctx, g, view) {
  const s = g.canvas.width / view.viewW;
  const wx = (/** @type {number} */ x) => (x - view.camX) * s;
  const wy = (/** @type {number} */ y) => (y - view.camY) * s;
  const before = !finaleDone(ctx);
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  for (const obj of ctx.visible) {
    if (obj.zt) {
      const seen = ctx.game.inspected.has(inspectKey(PLAZA, obj.id));
      if (before && !seen) {
        // 謝幕前：柱子是這裡唯一的主線，腳下一圈柔光＋往上的淡光柱，慢慢呼吸
        const b = pillarBreath(view.now, Boolean(view.reduced));
        const cx = wx(obj.x);
        const cy = wy(obj.y);
        g.globalCompositeOperation = 'lighter';
        const glow = g.createRadialGradient(cx, cy, 0, cx, cy, 24 * s);
        glow.addColorStop(0, 'rgba(255, 205, 117, 0.55)');
        glow.addColorStop(1, 'rgba(255, 205, 117, 0)');
        g.globalAlpha = 0.35 + 0.4 * b;
        g.fillStyle = glow;
        g.beginPath();
        g.ellipse(cx, cy, 24 * s, 8 * s, 0, 0, Math.PI * 2);
        g.fill();
        const beam = g.createLinearGradient(0, cy, 0, cy - 70 * s);
        beam.addColorStop(0, 'rgba(255, 205, 117, 0.22)');
        beam.addColorStop(1, 'rgba(255, 205, 117, 0)');
        g.globalAlpha = 0.4 + 0.6 * b;
        g.fillStyle = beam;
        g.fillRect(Math.round(cx - 9 * s), Math.round(cy - 70 * s), Math.round(18 * s), Math.round(70 * s));
        g.globalCompositeOperation = 'source-over';
      }
      const pulse = seen || view.reduced ? 1 : before ? 0.6 + 0.4 * pillarBreath(view.now, false) : 0.55 + 0.45 * Math.sin(view.now / 300);
      g.globalAlpha = pulse;
      g.strokeStyle = seen ? '#a7f070' : '#ffcd75';
      g.lineWidth = Math.max(1, Math.round(s));
      g.beginPath();
      g.ellipse(wx(obj.x), wy(obj.y), 16 * s, 5 * s, 0, 0, Math.PI * 2);
      g.stroke();
    }
    if (obj.plaza === 'monument') {
      const text = formatCount(stoneCount(cfg(ctx).stoneStart ?? 0, stoneClicks(ctx)));
      const px = Math.max(8, Math.round(8 * s));
      g.globalAlpha = 1;
      g.font = `${px}px "Cubic 11", ui-monospace, monospace`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const w = g.measureText(text).width + 4 * s;
      const y = wy(obj.y - 16); // 數字刻在紀念碑的碑座上（圖 48×64，碑座正面在腳底上方 10–22 px）
      g.fillStyle = 'rgba(26, 28, 44, 0.85)';
      g.fillRect(Math.round(wx(obj.x) - w / 2), Math.round(y - px / 2 - s), Math.round(w), Math.round(px + 2 * s));
      g.fillStyle = '#ffcd75';
      g.fillText(text, Math.round(wx(obj.x)), Math.round(y));
    }
  }
  g.restore();
}

export default defineFeature({
  id: PLAZA,
  scenes: { onEnterScene: [PLAZA], onInteract: [PLAZA], draw: [PLAZA], objects: [PLAZA] },

  /** 打開頁面的時間（或網址的 ?now=）在 12/8 16:01 那一分鐘，就掛燈籠。 @param {Ctx} ctx */
  init(ctx) {
    const when = cfg(ctx).lantern ?? DEFAULT_LANTERN;
    lit = isLanternTime(fakeNow(globalThis.location?.search ?? '') ?? new Date(), when);
  },

  /** 讀計時；開始遊戲那一刻也算「打開」。 @param {Ctx} ctx */
  onStart(ctx) {
    run = runFor(ctx.getSave(), ctx.content);
    stoneCache = null;
    lastRunSave = performance.now();
    if (!lit) lit = isLanternTime(fakeNow(globalThis.location?.search ?? '') ?? new Date(), cfg(ctx).lantern ?? DEFAULT_LANTERN);
    saveRun(ctx);
  },

  /** 主線計時：遊戲在跑的時間都算（對話、看卡也算），謝幕停表。 @param {Ctx} ctx @param {{ now: number, dt: number }} info */
  tick(ctx, { now, dt }) {
    if (run.done || run.untimed) return;
    run = addTime(run, dt * 1000);
    if (now - lastRunSave > RUN_SAVE_MS) saveRun(ctx);
  },

  /** 每次存檔都帶上目前的計時。 @param {Ctx} ctx @param {SaveData} data */
  onSave(ctx, data) {
    return { ...data, ext: { ...data.ext, [PLAZA]: { ...data.ext?.[PLAZA], run } } };
  },

  /** @param {Ctx} ctx */
  onStop(ctx) {
    saveRun(ctx);
  },

  /** 進廣場：燈籠時間就提示一下、解開成就。 @param {Ctx} ctx */
  onEnterScene(ctx) {
    if (!lit) return;
    unlock(ctx, 'lanterns');
    if (!litToastShown) {
      litToastShown = true;
      ctx.showBanner?.(ctx.t('plaza.lanterns'), false, 2600);
    }
  },

  /** @param {Ctx} ctx @param {SceneObject} obj */
  onInteract(ctx, obj) {
    if (ctx.replaying()) return false;
    if (obj.zt) return openPillar(ctx, obj);
    if (obj.plaza === 'monument') return touchMonument(ctx, obj);
    if (obj.plaza === 'board') return readBoard(ctx, obj);
    return false;
  },

  /** @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view */
  draw(ctx, g, view) {
    if (lit) drawLanterns(g, view, Boolean(view.reduced));
    drawMarks(ctx, g, view);
  },

  /** 廣場的三根柱子換成各自顏色的圖（圖還沒載好就用原圖）。 @param {Ctx} ctx @param {SceneObject[]} list */
  objects(ctx, list) {
    if (!list.some((obj) => obj.zt && obj.sprite === PILLAR_SPRITE)) return list;
    if (!preparePillars(ctx)) return list;
    return list.map((obj) => {
      const name = obj.zt && obj.sprite === PILLAR_SPRITE ? pillarSprite(obj.zt) : null;
      return name && pillarCanvases.has(name) ? { ...obj, sprite: name } : obj;
    });
  },

  /** 自動化測試用。 @param {Ctx} ctx @param {Snapshot} snap */
  snapshot(ctx, snap) {
    return {
      ...snap,
      plaza: {
        run: { ...run },
        lanterns: lit,
        stone: stoneCount(cfg(ctx).stoneStart ?? 0, stoneClicks(ctx)),
        pillars: pillarsSeen(ctx.game.inspected, pillars(ctx)),
        finale: finaleDone(ctx),
      },
    };
  },
});
