// @ts-check
// 山頂神域的零信任三柱、結論碑與謝幕；祭典廣場的紀念碑與 12 月 8 日燈籠；跨場景的主線計時。
/** @import { Ctx, DrawView, SaveData, SceneObject, Snapshot } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { $, el } from '../../engine/dom.js';
import { renderFeedbackLink } from '../feedback-link.js';
import { inspectKey } from '../save.js';
import { cardOrder } from '../progress.js';
import { hslToRgb, rgbToHsl } from '../../engine/sprites.js';
import { COLORS, INK_SCRIM } from '../../engine/palette.js';
import { viewProjector } from '../../engine/render-layout.js';
import { measureTag } from '../../engine/render-tags.js';
import { keepStorage, keepWrite, readKeep, unlock } from './achievements.js';
import { EXT_ID as DEFENSE_EXT, lastBuilt } from '../defense-progress.js';
import { drawPillarLights, GATHER_MS, riseFraction, RISE_MS } from './plaza-effects.js';
import { FINALE, FINALE_FLAG, festivalLit, PLAZA, SANCTUM } from '../festival-state.js';
import { drawGlow, glowSprite } from '../../engine/glow-sprite.js';
import { asObject } from '../../engine/util.js';

export { pillarBreath } from './plaza-effects.js';

const STONE = 'conclusion-stone';
const RISING_STONE = `${STONE}@rise`;
const RUN_SAVE_MS = 30_000;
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

/**
 * 點到第 clicks 下時要不要說一句（content/rooms/plaza/plaza.json 的 stoneMarks：鍵是第幾下，值是字典鍵）；沒有就回傳 null。
 * @param {Record<string, string> | undefined} marks @param {number} clicks
 */
export function stoneMark(marks, clicks) {
  const key = marks && Object.hasOwn(marks, String(clicks)) ? marks[String(clicks)] : null;
  return typeof key === 'string' ? key : null;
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
  return pillars.filter((p) => have.has(inspectKey(SANCTUM, p.object))).length;
}

/** 測燈籠用的本機時間，只接受 YYYY-MM-DDTHH:mm:ss，例如 ?now=2026-12-08T16:01:30。 @param {string} search @returns {Date | null} */
export function fakeNow(search) {
  const value = new URLSearchParams(search).get('now');
  if (value?.length !== 19) return null;
  const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/.exec(value);
  if (!parts) return null;
  const date = new Date(value);
  const local = [date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds()];
  return local.every((field, i) => field === Number(parts[i + 1])) ? date : null;
}

// ── 柱子換色 ──

/** 三根柱子共用的圖（manifest 的鍵）；換過色的版本叫 `pillar@<柱子 id>`，只存在記憶體。 */
export const PILLAR_SPRITE = 'pillar';
/** @param {string} id */
export const pillarSprite = (id) => `${PILLAR_SPRITE}@${id}`;

/** '#102030' → [16, 32, 48]；格式不對回傳 null。 @param {unknown} hex @returns {[number, number, number] | null} */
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
 * 第一次進神域時，依 content/rooms/plaza/plaza.json 的 color 把三根柱子各做一張離屏 canvas，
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
  sprites.frame = (/** @type {string} */ name, now = 0) => {
    if (name === RISING_STONE && revealAt !== null) {
      const source = frame.call(sprites, STONE, now);
      return source && { ...source, sh: Math.max(1, Math.round(source.sh * riseFraction(now - revealAt))) };
    }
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
/** 計時已經算到遊戲時間（ctx.playTime）的哪裡。 */
let runAt = 0;
let lastRunSave = 0;
let lit = false;
let litToastShown = false;
/** @type {number | null} */
let revealAt = null;

/** @param {Ctx} ctx */
const cfg = (ctx) => /** @type {Partial<NonNullable<Ctx['content']['plaza']>>} */ (ctx.content.plaza ?? {});
/** @param {Ctx} ctx */
const pillars = (ctx) => cfg(ctx).pillars ?? [];
/** @param {Ctx} ctx */
const finaleDone = (ctx) => ctx.game.inspected.has(FINALE_FLAG);
/** @param {Ctx} ctx */
const stoneRecorded = (ctx) => finaleDone(ctx) || ctx.game.inspected.has(inspectKey(SANCTUM, STONE));
/** @param {Ctx} ctx @param {string} id */
const pillarRead = (ctx, id) => stoneRecorded(ctx) || ctx.game.inspected.has(inspectKey(SANCTUM, id));

/** @type {{ content: Ctx['content'], cards: string[], size: number, missing: number } | undefined} */
let evidence;

/** @param {Ctx} ctx */
function updateEvidence(ctx) {
  const have = new Set(ctx.game.cards);
  let missing = 0;
  for (const id of cardOrder(ctx.content)) if (!have.has(id)) missing++;
  evidence = { content: ctx.content, cards: ctx.game.cards, size: ctx.game.cards.length, missing };
  return missing;
}

/** objects 會在 onEnterScene 前執行；讀檔已經換了 cards，要以新資料算。
 * @param {Ctx} ctx
 */
function missingEvidence(ctx) {
  const { cards } = ctx.game;
  if (evidence?.content !== ctx.content || evidence.cards !== cards || evidence.size !== cards.length) return updateEvidence(ctx);
  return evidence.missing;
}

/** @param {Ctx} ctx */
const evidenceReady = (ctx) => stoneRecorded(ctx) || missingEvidence(ctx) === 0;
/** @param {Ctx} ctx */
const stoneReady = (ctx) => stoneRecorded(ctx)
  || (evidenceReady(ctx) && pillars(ctx).length > 0 && pillars(ctx).every(({ object }) => pillarRead(ctx, object)));
/** @param {Ctx} ctx */
const conclusionStone = (ctx) => ctx.content.scenes[SANCTUM]?.objects.find((obj) => obj.id === STONE);
/** 計數石點了幾下（存在本機的 pixel-postmortem-keep，讀一次就記在這裡）。 @type {number | null} */
let stoneCache = null;
/** @param {Ctx} ctx */
const stoneClicks = (ctx) => {
  if (stoneCache === null) {
    const n = readKeep(keepStorage(ctx)).stone;
    stoneCache = typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }
  return stoneCache;
};
/** @param {Ctx} ctx */
const builtNames = (ctx) => (lastBuilt(ctx.content.defense, ctx.featureData(DEFENSE_EXT)) ?? []).map((id) => ctx.t(`plaza.measure.${id}`));

/**
 * 把計時算到現在的遊戲時間（ctx.playTime）：面板開著、迴圈停著的時間也算，分頁在背景的不算。謝幕之後不再加。
 * 原地累加（規則同 addTime），不每一幀配一個新物件；存檔時才複製。
 * @param {Ctx} ctx
 */
function syncRun(ctx) {
  const at = ctx.playTime();
  if (!(at > runAt)) return;
  if (!run.done && !run.untimed) run.ms += at - runAt;
  runAt = at;
}

/** @param {Ctx} ctx @param {boolean} [routine] 定時存的那一筆（沒有新的事發生） */
function saveRun(ctx, routine = false) {
  syncRun(ctx);
  ctx.setFeatureData(PLAZA, { ...asObject(ctx.featureData(PLAZA)), run: { ...run } }, routine); // 存檔裡放的是這一刻的一份
  lastRunSave = performance.now();
}

/** @param {Ctx} ctx */
function revealStone(ctx) {
  revealAt = null;
  ctx.refreshObjects();
  ctx.showToast?.(ctx.t('scene.sanctum.stoneRaised'));
}

/** 柱子的面板：原則、事件裡怎麼被忽略、對應的防線、相關的證據卡。 @param {Ctx} ctx @param {SceneObject} obj */
function openPillar(ctx, obj) {
  const t = ctx.t;
  const pillar = pillars(ctx).find((p) => p.id === obj.zt);
  if (!pillar) return false;
  const base = `plaza.pillar.${pillar.id}`;
  if (!evidenceReady(ctx)) {
    ctx.say([t('scene.sanctum.missing', { n: missingEvidence(ctx) })], t(`${base}.title`));
    return true;
  }
  const built = new Set(lastBuilt(ctx.content.defense, ctx.featureData(DEFENSE_EXT)) ?? []);
  const original = t(`${base}.en`); // 繁中版附英文原名；英文版標題就是原名，留空不顯示
  /** @type {HTMLElement[]} */
  const nodes = [
    ...(original ? [el('p', 'plaza-en', original)] : []),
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
  const newVisit = !pillarRead(ctx, obj.id);
  const seen = pillars(ctx).filter(({ object }) => pillarRead(ctx, object)).length + Number(newVisit);
  nodes.push(el('p', 'sheet-note', t('plaza.pillar.progress', { n: seen, total: pillars(ctx).length })));
  const after = () => {
    if (pillarRead(ctx, obj.id)) return;
    ctx.markInspected(obj.id);
    if (!stoneReady(ctx)) return;
    if (ctx.reduced()) revealStone(ctx);
    else revealAt = performance.now();
  };
  ctx.sheet.showPanel({
    kind: 'pillar', title: t(`${base}.title`), nodes, className: 'plaza-pillar',
    buttons: [{ label: t('plaza.pillar.ok'), onClick: after }],
  });
  return true;
}

/**
 * 結論 → 反思題 → 謝幕。每頁只有底下「下一頁」一個出口，Esc、點外面＝按它（不再有跳到謝幕的捷徑）。
 * @param {Ctx} ctx
 */
function playFinale(ctx) {
  const t = ctx.t;
  ctx.sheet.showPanel({
    kind: 'conclusion', title: t('plaza.conclusion.title'), className: 'plaza-finale',
    nodes: [
      el('p', 'sheet-note', t('plaza.conclusion.lead')),
      list([t('plaza.conclusion.l1'), t('plaza.conclusion.l2'), t('plaza.conclusion.l3')], true),
    ],
    buttons: [{ label: t('plaza.next'), onClick: () => showReflection(ctx) }],
  });
}

/** 反思題：先問玩家防守時蓋了哪三道（存檔裡沒有就跳過），再給我們的答案。 @param {Ctx} ctx */
function showReflection(ctx) {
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
  });
}

/** 謝幕：停表、列來源與授權；關掉回神域。 @param {Ctx} ctx */
function showCredits(ctx) {
  const t = ctx.t;
  const first = !finaleDone(ctx);
  if (!run.done) {
    syncRun(ctx); // 停表之前算到現在（謝幕前的面板開著的時間也算）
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
  const feedback = el('a', 'plain-btn');
  const stopFeedback = renderFeedbackLink(feedback, ctx.content.credits?.feedback, ctx.i18n, (focused) => {
    if (focused) $('sheet-foot').querySelector('button')?.focus();
    feedback.remove();
  });
  const end = () => {
    if (!first) return;
    ctx.markInspected(FINALE, SANCTUM);
    ctx.refreshObjects();
    unlock(ctx, 'finale');
    if (fast) {
      unlock(ctx, 'fast-run');
      ctx.showBanner?.(t('plaza.fast'), false, 2600);
    }
  };
  ctx.sheet.showPanel({
    kind: 'credits', title: t('plaza.credits.title'), className: 'plaza-credits', nodes,
    footLink: feedback, buttons: [{ label: t('plaza.credits.back'), onClick: end }], onRemoved: stopFeedback,
  });
}

/**
 * 紀念碑（合併了計數石）：每調查一次，碑座上的數字加一（只存在這台裝置）；
 * 第一次調查才念碑文與數字的由來（之後只冒「+1」，免得點一百下要關一百次對話框）。
 * 主線時間只在謝幕面板上（不在碑上重複）。
 * @param {Ctx} ctx @param {SceneObject} obj
 */
function touchMonument(ctx, obj) {
  const t = ctx.t;
  const clicks = stoneClicks(ctx) + 1;
  stoneCache = clicks;
  keepWrite(ctx, { stone: clicks }); // 跟主存檔同一個版本守門
  const total = stoneCount(cfg(ctx).stoneStart ?? 0, clicks);
  ctx.addFloat?.(obj.x, obj.y - 40, `+1`, COLORS.gold);
  if (clicks >= (cfg(ctx).stoneGoal ?? 100)) unlock(ctx, 'stone-100');
  const mark = stoneMark(cfg(ctx).stoneMarks, clicks);
  if (mark) ctx.showToast?.(t(mark));
  if (!ctx.game.inspected.has(inspectKey(PLAZA, obj.id))) {
    ctx.markInspected(obj.id);
    ctx.say([
      t('plaza.monument.l1', { n: cfg(ctx).travelers ?? 42 }), t('plaza.monument.l2'),
      t('plaza.monument.count'), t('plaza.monument.now', { n: formatCount(total) }),
    ], t(/** @type {string} */ (obj.label)));
  }
  return true;
}

// ── 燈籠（16:01） ──

/**
 * 掛在廣場上方的一串燈籠＋慢慢飄上去的天燈。座標都是世界座標。
 * @param {CanvasRenderingContext2D} g @param {DrawView} view @param {boolean} still
 */
function drawLanterns(g, view, still) {
  const { s, x: wx, y: wy } = viewProjector(g, view);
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
    drawGlow(g, glowSprite('rgb(255, 190, 90)', 'rgba(255, 190, 90, 0)'), wx(x), wy(y), 18 * s, 0.45);
    g.fillStyle = body;
    g.fillRect(Math.round(wx(x - w / 2)), Math.round(wy(y - h / 2)), Math.round(w * s), Math.round(h * s));
    g.fillStyle = COLORS.gold;
    g.fillRect(Math.round(wx(x - w / 2)), Math.round(wy(y - h / 2 + h * 0.3)), Math.round(w * s), Math.max(1, Math.round(s)));
    g.fillStyle = COLORS.slate;
    g.fillRect(Math.round(wx(x - w / 2 + 1)), Math.round(wy(y - h / 2 - 1)), Math.round((w - 2) * s), Math.max(1, Math.round(s)));
    g.fillRect(Math.round(wx(x - w / 2 + 1)), Math.round(wy(y + h / 2)), Math.round((w - 2) * s), Math.max(1, Math.round(s)));
  };
  for (let i = 0; i < 16; i += 1) {
    const x = 38 + i * 37.5;
    const sway = still ? 0 : Math.sin(now / 900 + i) * 1.2;
    lantern(x + sway, ropeY(x) + 9, 10, 13, i % 3 === 1 ? COLORS.orange : COLORS.red, 1);
  }
  // 天燈：從廣場慢慢往上飄
  const SKY = 9;
  for (let i = 0; i < SKY; i += 1) {
    const period = 16000 + (i % 3) * 2500;
    const phase = still ? (i + 0.5) / SKY : ((now + i * 1931) % period) / period;
    const x = 60 + ((i * 197) % 520) + (still ? 0 : Math.sin(now / 1400 + i * 2) * 6);
    const y = 330 - phase * 360;
    const fade = Math.min(1, phase * 5, (1 - phase) * 4);
    lantern(x, y, 7, 9, COLORS.gold, 0.85 * fade);
  }
  g.restore();
}

/** 紀念碑座上的數字。 @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view */
function drawMarks(ctx, g, view) {
  const { s, x: wx, y: wy } = viewProjector(g, view);
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  for (const obj of ctx.visible) {
    if (obj.plaza === 'monument') {
      const text = formatCount(stoneCount(cfg(ctx).stoneStart ?? 0, stoneClicks(ctx)));
      const px = Math.max(8, Math.round(8 * s));
      g.globalAlpha = 1;
      const { textW } = measureTag(g, text, px, s);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const w = textW + 4 * s;
      const y = wy(obj.y - 16); // 數字刻在紀念碑的碑座上（圖 48×64，碑座正面在腳底上方 10–22 px）
      g.fillStyle = INK_SCRIM;
      g.fillRect(Math.round(wx(obj.x) - w / 2), Math.round(y - px / 2 - s), Math.round(w), Math.round(px + 2 * s));
      g.fillStyle = COLORS.gold;
      g.fillText(text, Math.round(wx(obj.x)), Math.round(y));
    }
  }
  g.restore();
}

/** 走到台階頂端就進神域。點門仍走原有的調查流程。 @param {Ctx} ctx */
function enterShrineStep(ctx) {
  const door = ctx.visible.find((obj) => obj.door?.to === SANCTUM);
  if (!door) return;
  const [x, y] = ctx.game.player.pos;
  if (Math.abs(x - door.x) <= 14 && Math.abs(y - door.y) <= 4) ctx.interact(door);
}

/** 神域首次進場依證據進度提示。收齊再回來時會看到完整版本。 @param {Ctx} ctx */
function greetSanctum(ctx) {
  const ready = evidenceReady(ctx);
  const flag = ready ? '__enter' : 'enter-missing';
  if (ctx.game.inspected.has(inspectKey(SANCTUM, flag)) || ctx.dialog.open) return;
  ctx.markInspected(flag);
  const line = ready ? 'scene.sanctum.enterReady' : 'scene.sanctum.enterMissing';
  ctx.say([ctx.t(line)], ctx.t('scene.sanctum.name'));
}

/** 建立廣場功能；可注入時鐘供測試使用。 @param {() => number} [now] */
export function createPlaza(now = () => Date.now()) {
return defineFeature({
  id: PLAZA,
  scenes: {
    onEnterScene: [PLAZA, SANCTUM], onLeaveScene: [SANCTUM], onInteract: [PLAZA, SANCTUM],
    draw: [PLAZA, SANCTUM], drawOptions: [SANCTUM], objects: [SANCTUM],
  },

  /** 打開頁面的時間（或網址的 ?now=）在 12/8 16:01 那一分鐘，就掛燈籠。 @param {Ctx} ctx */
  init(ctx) {
    const when = cfg(ctx).lantern ?? DEFAULT_LANTERN;
    lit = isLanternTime(fakeNow(globalThis.location?.search ?? '') ?? new Date(now()), when);
  },

  /** 讀計時；開始遊戲那一刻也算「打開」。 @param {Ctx} ctx */
  onStart(ctx) {
    run = runFor(ctx.getSave(), ctx.content);
    runAt = ctx.playTime();
    evidence = undefined;
    stoneCache = null;
    revealAt = null;
    lastRunSave = performance.now();
    if (!lit) lit = isLanternTime(fakeNow(globalThis.location?.search ?? '') ?? new Date(now()), cfg(ctx).lantern ?? DEFAULT_LANTERN);
    saveRun(ctx);
  },

  /** 主線計時：遊戲在跑的時間都算（對話、看卡、面板開著也算；分頁在背景不算），謝幕停表。 @param {Ctx} ctx @param {{ now: number, dt: number, frozen?: boolean }} info */
  tick(ctx, { now, frozen }) {
    if (!frozen && ctx.game.sceneId === PLAZA) enterShrineStep(ctx);
    if (revealAt !== null && (now - revealAt >= GATHER_MS + RISE_MS || ctx.reduced())) {
      revealStone(ctx);
    }
    syncRun(ctx);
    if (run.done || run.untimed) return;
    if (now - lastRunSave > RUN_SAVE_MS) saveRun(ctx, true);
  },

  /** 每次存檔都帶上目前的計時；這一筆已經有計時了，定時的那一次從這裡重新算起，不重複寫。 @param {Ctx} ctx @param {SaveData} data */
  onSave(ctx, data) {
    syncRun(ctx);
    lastRunSave = performance.now();
    return { ...data, ext: { ...data.ext, [PLAZA]: { ...data.ext?.[PLAZA], run: { ...run } } } };
  },

  /** @param {Ctx} ctx */
  onStop(ctx) {
    saveRun(ctx);
  },

  /** 進神域給進度提示；進廣場若是燈籠時間就提示一下、解開成就。 @param {Ctx} ctx */
  onEnterScene(ctx) {
    if (ctx.game.sceneId === SANCTUM) {
      updateEvidence(ctx);
      greetSanctum(ctx);
      return;
    }
    if (!lit) return;
    unlock(ctx, 'lanterns');
    if (festivalLit(ctx.game.inspected) && !litToastShown) {
      litToastShown = true;
      ctx.showBanner?.(ctx.t('plaza.lanterns'), false, 2600);
    }
  },

  /** @param {Ctx} ctx */
  onCards(ctx) {
    updateEvidence(ctx);
  },

  onLeaveScene() {
    revealAt = null;
  },

  /** @param {Ctx} ctx @param {SceneObject} obj */
  onInteract(ctx, obj) {
    if (ctx.replaying()) return false;
    if (ctx.game.sceneId === PLAZA) return obj.plaza === 'monument' && touchMonument(ctx, obj);
    if (obj.zt) return openPillar(ctx, obj);
    if (obj.id === STONE) {
      if (revealAt === null && stoneReady(ctx)) playFinale(ctx);
      return true;
    }
    return false;
  },

  /** 結論碑升起期間（集合之後到升完）用原圖的頂端逐步露出地面；這段時間碑只在繪製清單裡參與前後排序，objects() 把它濾掉，不能調查也不擋路，升完由 tick 的 revealStone 換回場景裡的碑。 @param {Ctx} ctx @param {DrawView} view */
  drawOptions(ctx, view) {
    if (revealAt === null || view.reduced || view.now - revealAt < GATHER_MS) return;
    const stone = conclusionStone(ctx);
    if (!stone || !ctx.sprites || !patchedSprites.has(ctx.sprites)) return;
    return { ...view, objects: [...(view.objects ?? ctx.visible), { ...stone, sprite: RISING_STONE, hideLabel: true }] };
  },

  /** @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view */
  draw(ctx, g, view) {
    if (ctx.game.sceneId === PLAZA) {
      if (lit && festivalLit(ctx.game.inspected)) drawLanterns(g, view, Boolean(view.reduced));
      drawMarks(ctx, g, view);
      return;
    }
    if (!evidenceReady(ctx)) return;
    const glows = ctx.visible.flatMap((obj) => {
      const pillar = obj.zt && pillars(ctx).find((p) => p.id === obj.zt);
      return pillar ? [{ obj, color: pillar.color, seen: pillarRead(ctx, obj.id) }] : [];
    });
    const height = (ctx.sprites?.frame(PILLAR_SPRITE)?.sh ?? 39) * (ctx.world.spriteScale ?? 1);
    drawPillarLights(g, view, glows, height, conclusionStone(ctx), revealAt === null ? null : Math.max(0, view.now - revealAt));
  },

  /** 控制結論碑何時可調查與擋路，並給柱子換上各自顏色的圖。 @param {Ctx} ctx @param {SceneObject[]} list */
  objects(ctx, list) {
    if (list.some((obj) => obj.id === STONE) && (revealAt !== null || !stoneReady(ctx))) list = list.filter((obj) => obj.id !== STONE);
    if (!list.some((obj) => obj.zt && obj.sprite === PILLAR_SPRITE)) return list;
    if (!evidenceReady(ctx)) return list.map((obj) => obj.zt ? { ...obj, gray: true, alpha: 0.7 } : obj);
    if (!preparePillars(ctx)) return list;
    return list.map((obj) => {
      const name = obj.zt && obj.sprite === PILLAR_SPRITE ? pillarSprite(obj.zt) : null;
      return name && pillarCanvases.has(name) ? { ...obj, sprite: name } : obj;
    });
  },

  /** 自動化測試用。 @param {Ctx} ctx @param {Snapshot} snap @param {number} [now] */
  snapshot(ctx, snap, now = performance.now()) {
    syncRun(ctx); // 面板開著、迴圈停著時也看得到現在的時間
    return {
      ...snap,
      plaza: {
        run: { ...run },
        lanterns: lit,
        stone: stoneCount(cfg(ctx).stoneStart ?? 0, stoneClicks(ctx)),
      },
      sanctum: {
        missing: missingEvidence(ctx),
        pillars: stoneRecorded(ctx) ? pillars(ctx).length : pillarsSeen(ctx.game.inspected, pillars(ctx)),
        conclusion: revealAt !== null ? (now - revealAt < GATHER_MS ? 'gathering' : 'rising') : stoneReady(ctx) ? 'ready' : 'hidden',
        finale: finaleDone(ctx),
      },
    };
  },
});
}

export default createPlaza();
