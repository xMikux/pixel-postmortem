// @ts-check
// 功能模組：換你防守（場景 defend）。
// 六道防線只有三個名額：走到防線旁邊看說明、蓋或拆。三道蓋好就能讓攻擊者的影子沿八月、十月兩條路線再跑一次，
// 畫面標出在哪一步被擋下、或一路走到資料庫。第一次看完揭曉（9d-1、9d-2），拿到 flow 的卡，往祭典廣場的門就開。
// 可以重選；試過的組合記在存檔（ext.defend），20 種都試過給一個成就（先記在存檔）。
// 彩蛋：角落三道 12/8 沒蓋完的牆（98／83／147 of 200），點著幫忙蓋完。
// 規則在 content/rooms/defend/defense.json；步驟與效果照原版 show.replay（verdict.js 的判定順序：擋住 > 縮小範圍 > 提早發現）。
/** @import { Ctx, DrawView, SceneObject, Snapshot } from '../../../../types/ctx' */
/** @import { DefenseData, Pair } from '../../../../types/content' */
/** 防守房間的內容（content.defense）。 @typedef {DefenseData['defense']} Defense */
import { defineFeature } from '../registry.js';
import { el } from '../../engine/dom.js';
import { burst } from '../../engine/motion.js';
import { measureTag, viewProjector } from '../../engine/render.js';
import { blitSprite } from '../../engine/render-layout.js';
import { COLORS, INK_SCRIM } from '../../engine/palette.js';
import { roomSolved } from '../progress.js';
import { persistWithUnlocks } from './achievements.js';
import { allCombos, comboKey, EXT_ID, readDefense, writeDefense } from '../defense-progress.js';
import { fitsExt } from '../save.js';

// 組合規則與存檔欄位 ext.defend 的解讀在 game/defense-progress.js（成就、祭典廣場、收集頁也讀那裡）
export { allCombos, comboKey, EXT_ID };
export const SCENE = 'defend';
const FLAG_REVEALED = 'defense/revealed';
const MARK_ORDER = /** @type {const} */ (['block', 'limit', 'detect']);
const SPEED = 190; // 影子每秒走幾個世界像素
const STAMP_MS = 800; // 每一步停下來蓋章
const LANE_GAP_MS = 700; // 一條路線跑完、換下一條之前
const END_MS = 900; // 全部跑完到跳出結果

// ── 規則（純函式，測試直接呼叫）──

/**
 * 每一步的判定（跟原版 verdict.js 一樣，每一步各自算）：有蓋「擋住」的就擋住，再來縮小範圍、提早發現，都沒有就是 none。
 * @param {Pick<Defense, 'steps'>} data @param {string[]} chosen
 * @returns {{ n: number, effect: 'block' | 'limit' | 'detect' | 'none', measure?: string }[]}
 */
export function verdictsFor(data, chosen) {
  const selected = new Set(chosen);
  return data.steps.map(({ n, effects }) => {
    for (const effect of MARK_ORDER) {
      const measure = Object.keys(effects).find((id) => selected.has(id) && effects[id] === effect);
      if (measure) return { n, effect, measure };
    }
    return { n, effect: /** @type {const} */ ('none') };
  });
}

/**
 * 路線上的一點：「sN」是第 N 步的位置，不然就是 [x, y]。內容檔裡沒有那一步就是 null（呼叫端略過這一點）。
 * @param {Pick<Defense, 'steps'>} data @param {Pair | string} point @returns {{ x: number, y: number, n: number | null } | null}
 */
function resolvePoint(data, point) {
  if (typeof point === 'string') {
    const n = Number(point.slice(1));
    const step = data.steps.find((s) => s.n === n);
    return step ? { x: step.at[0], y: step.at[1], n } : null;
  }
  return { x: point[0], y: point[1], n: null };
}

/**
 * 結果：每一步的判定、三條路線各自走到哪（第一個「擋住」就停）、加總、你蓋的每一道有沒有派上用場、揭曉的命中數。
 * 路線裡寫了內容檔沒有的步驟就略過那一步。
 * @param {Defense} data @param {string[]} chosen
 */
export function defenseResult(data, chosen) {
  const verdicts = verdictsFor(data, chosen);
  const byN = new Map(verdicts.map((v) => [v.n, v]));
  const reached = new Set();
  const lanes = data.lanes.map((lane) => {
    /** @type {{ n: number, effect: string }[]} */
    const passed = [];
    let stopAt = null;
    for (const n of lane.steps) {
      const v = byN.get(n);
      if (!v) continue;
      passed.push({ n, effect: v.effect });
      reached.add(n);
      if (v.effect === 'block') {
        stopAt = n;
        break;
      }
    }
    const last = lane.steps.at(-1);
    const leaked = stopAt === null;
    return { id: lane.id, steps: passed, stopAt, leaked, limited: leaked && last !== undefined && byN.get(last)?.effect === 'limit' };
  });
  /** @type {Record<string, number>} */
  const counts = { block: 0, limit: 0, detect: 0, none: 0 };
  for (const v of verdicts) counts[v.effect] += 1;
  /** @type {Record<string, string>} */
  const mine = {};
  for (const m of chosen) {
    // 攻擊者走到的步驟才算；那一步已經被別道防線擋住的話，這一道也用不上（例如 SSH 關了，警報器就沒東西可抓）
    const counts = (/** @type {Defense['steps'][number]} */ s) => reached.has(s.n) && s.effects[m]
      && (byN.get(s.n)?.effect !== 'block' || byN.get(s.n)?.measure === m);
    const effects = data.steps.filter(counts).map((s) => s.effects[m]);
    mine[m] = MARK_ORDER.find((e) => effects.includes(e)) ?? 'idle';
  }
  return {
    key: comboKey(data, chosen),
    chosen: data.measures.filter((m) => chosen.includes(m)),
    verdicts,
    lanes,
    counts,
    mine,
    safe: lanes.every((lane) => !lane.leaked),
    hits: chosen.filter((m) => data.best.includes(m)).length,
  };
}

/**
 * 重跑的影子用的那一格：跟重播時的攻擊者同一張（`char-shadow`）。跑的時候用走路的 4 格，減少動態效果時用站著的那張。
 * @param {Ctx['sprites']} sprites @param {boolean} reduced @param {number} now
 */
export function shadowFrame(sprites, reduced, now) {
  return (reduced ? null : sprites?.frame?.('char-shadow-walk', now)) ?? sprites?.frame?.('char-shadow', now);
}

/**
 * 蓋或拆一道防線。
 * @param {Pick<Defense, 'measures' | 'limit'>} data @param {string[]} built @param {string} id
 * @returns {{ result: 'built' | 'removed' | 'full' | 'unknown', built: string[] }}
 */
export function toggleBuild(data, built, id) {
  if (!data.measures.includes(id)) return { result: 'unknown', built };
  if (built.includes(id)) return { result: 'removed', built: built.filter((m) => m !== id) };
  if (built.length >= data.limit) return { result: 'full', built };
  return { result: 'built', built: data.measures.filter((m) => m === id || built.includes(m)) };
}

/**
 * 存檔裡的 ext.defend 整理乾淨（壞掉的欄位用預設值，不丟掉整份；舊欄位的相容見 defense-progress.js 的 readDefense）。
 * @param {Defense | null | undefined} data @param {unknown} raw
 * @returns {{ built: string[], tried: string[], walls: Record<string, number>, achievement: boolean }}
 */
export function cleanDefense(data, raw) {
  return readDefense(data, raw);
}

/**
 * 記下試過的組合：回傳新的清單、是不是第一次試這個組合、是不是剛好 20 種都試過了。
 * @param {Defense} data @param {string[]} tried @param {string} key
 */
export function recordTry(data, tried, key) {
  const total = allCombos(data).length;
  if (tried.includes(key)) return { tried, fresh: false, complete: tried.length >= total, justCompleted: false };
  const next = [...tried, key];
  return { tried: next, fresh: true, complete: next.length >= total, justCompleted: next.length === total };
}

/** 幫忙蓋牆：加一批磚，不超過總數。 @param {Pick<Defense, 'walls' | 'brick'>} data @param {string} id @param {number} now 目前的磚數 */
export function addBricks(data, id, now) {
  const wall = data.walls.find((w) => w.id === id);
  if (!wall) return now;
  return Math.min(wall.total, now + data.brick);
}

/**
 * 影子重跑的時間軸：三條路線依序跑，每到一步停下蓋章，被擋住就停在那裡；走到底的在終點蓋「資料庫」。
 * 路線上找不到的點（內容檔沒有那一步）略過；整條走不出來的路線不跑。
 * @param {Pick<Defense, 'steps' | 'lanes'>} data @param {ReturnType<typeof defenseResult>} result
 * @param {{ speed?: number, stampMs?: number, gapMs?: number, endMs?: number }} [opts]
 */
export function runTimeline(data, result, opts = {}) {
  const { speed = SPEED, stampMs = STAMP_MS, gapMs = LANE_GAP_MS, endMs = END_MS } = opts;
  /** @type {{ t: number, x: number, y: number, lane: number }[]} */
  const keys = [];
  /** @type {{ t: number, x: number, y: number, lane: number, effect: string, n: number | null }[]} */
  const stamps = [];
  /** @type {{ t: number, lane: string }[]} */
  const lanes = [];
  let t = 0;
  data.lanes.forEach((lane, index) => {
    const res = result.lanes[index];
    const points = lane.path.map((p) => resolvePoint(data, p)).filter((p) => p !== null);
    const cut = res.stopAt === null ? points.length : points.findIndex((p) => p.n === res.stopAt) + 1;
    const route = points.slice(0, cut);
    if (!route.length) return;
    const end = route[route.length - 1];
    lanes.push({ t, lane: lane.id });
    keys.push({ t, x: route[0].x, y: route[0].y, lane: index });
    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1];
      const b = route[i];
      t += Math.hypot(b.x - a.x, b.y - a.y) / speed * 1000;
      keys.push({ t, x: b.x, y: b.y, lane: index });
      if (b.n !== null) {
        const effect = res.steps.find((s) => s.n === b.n)?.effect ?? 'none';
        stamps.push({ t, x: b.x, y: b.y, lane: index, effect, n: b.n });
        t += stampMs;
        keys.push({ t, x: b.x, y: b.y, lane: index });
      }
    }
    if (res.leaked) {
      stamps.push({ t, x: end.x, y: end.y, lane: index, effect: 'db', n: null });
      t += stampMs;
      keys.push({ t, x: end.x, y: end.y, lane: index });
    }
    t += gapMs;
    keys.push({ t, x: end.x, y: end.y, lane: index });
  });
  return { keys, stamps, lanes, total: t + endMs };
}

/** 時間軸上某一刻：影子在哪、是哪條路線、已經蓋了哪些章、跑完了沒。 @param {ReturnType<typeof runTimeline>} line @param {number} ms */
export function runFrame(line, ms) {
  const { keys } = line;
  let i = keys.findIndex((k) => k.t > ms);
  if (i === -1) i = keys.length;
  const a = keys[Math.max(0, i - 1)];
  const b = keys[Math.min(keys.length - 1, i)];
  const span = b.t - a.t;
  const f = span > 0 && i < keys.length ? Math.max(0, Math.min(1, (ms - a.t) / span)) : 1;
  const sameLane = a.lane === b.lane;
  const x = sameLane ? a.x + (b.x - a.x) * f : a.x;
  const y = sameLane ? a.y + (b.y - a.y) * f : a.y;
  return { x, y, lane: a.lane, stamps: line.stamps.filter((s) => s.t <= ms), done: ms >= line.total };
}

/** 重跑一開始，鏡頭從玩家移到影子身上要多久（減少動態時直接切過去）。 */
export const CAMERA_PAN_MS = 400;

/**
 * 重跑時鏡頭跟的點：手機的鏡頭只看得到一小塊，所以改跟著影子。
 * 一開始用 CAMERA_PAN_MS 從玩家移過去，之後就是影子的位置；減少動態時直接切換、不平移。
 * @param {[number, number]} playerPos @param {[number, number]} shadowPos @param {number} elapsed 重跑開始後幾毫秒
 * @param {boolean} reduced
 * @returns {[number, number]}
 */
export function runCamera(playerPos, shadowPos, elapsed, reduced) {
  if (reduced || elapsed >= CAMERA_PAN_MS) return [shadowPos[0], shadowPos[1]];
  const k = Math.max(0, elapsed) / CAMERA_PAN_MS;
  const e = k * k * (3 - 2 * k);
  return [playerPos[0] + (shadowPos[0] - playerPos[0]) * e, playerPos[1] + (shadowPos[1] - playerPos[1]) * e];
}

/**
 * 字牌的中心 x 夾在畫布裡（手機鏡頭靠著場景左緣時，左牆的血量標籤不會被切掉）。
 * @param {number} cx 想放的中心 @param {number} w 字牌寬 @param {number} canvasW @param {number} edge 離邊至少幾像素
 */
export function clampChipX(cx, w, canvasW, edge) {
  return Math.max(edge + w / 2, Math.min(cx, canvasW - edge - w / 2));
}

/**
 * 畫布上 left..right 這一段（畫布像素）有沒有任何一點落在畫布裡（0..canvasW）。
 * 字牌夾在畫布內之前先問這個：物件整個在畫面外時就不畫它的字牌，免得字牌黏在畫面邊上。
 * @param {number} left @param {number} right @param {number} canvasW
 */
export function onScreen(left, right, canvasW) {
  return right > 0 && left < canvasW;
}

/** 牆（wall-unfinished）的圖寬（世界像素）：牆牌要不要畫，看這個寬度有沒有進畫面。 */
export const WALL_W = 64;
/** 蓋好的防線外面那圈綠框的邊長（世界像素，以 x 為中心、底在 y+3）。 */
export const BUILT_BOX = 46;

/**
 * 按量好的字牌寬度回傳夾在畫布裡的中心 x；物件的範圍 [left, right]（畫布像素）整個在畫面外時回傳 null。
 * 沒給範圍就用字牌本身沒夾之前的寬度。
 * @param {CanvasRenderingContext2D} g @param {number} w @param {number} cx @param {number} s
 * @param {[number, number]} [span]
 * @returns {number | null}
 */
function chipX(g, w, cx, s, span) {
  const [left, right] = span ?? [cx - w / 2, cx + w / 2];
  if (!onScreen(left, right, g.canvas.width)) return null;
  return clampChipX(cx, w, g.canvas.width, Math.max(1, Math.round(s)));
}

/** 框與字各自按原中心取整；measureTag 已設好字型。
 * @param {CanvasRenderingContext2D} g @param {string} text @param {number} cx @param {number} cy
 * @param {{ w: number, h: number }} size @param {{ bg: string, fg: string }} colors
 */
function drawChip(g, text, cx, cy, { w, h }, { bg, fg }) {
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = bg;
  g.fillRect(Math.round(cx - w / 2), Math.round(cy - h / 2), w, h);
  g.fillStyle = fg;
  g.fillText(text, Math.round(cx), Math.round(cy));
}

// ── 接上遊戲 ──

/** @type {{ result: ReturnType<typeof defenseResult>, line: ReturnType<typeof runTimeline>, t0: number, lane: number, ended: boolean } | null} */
let run = null;

/** defense.json 的內容（換你防守的物件與面板都從這裡來，模組只在有這份資料時有事做）。 @param {Ctx} ctx */
const defenseOf = (ctx) => /** @type {NonNullable<Ctx['content']['defense']>} */ (ctx.content.defense);
/** @param {Ctx} ctx */
const load = (ctx) => cleanDefense(ctx.content.defense, ctx.featureData(EXT_ID));
/**
 * 串起結果句的幾段：中間用 sep，最後一段前用 last（英文要 ", and "，兩段時用 " and "）。
 * @param {string[]} parts @param {string} sep @param {string} last
 */
export function joinList(parts, sep, last) {
  if (parts.length < 2) return parts.join('');
  return `${parts.slice(0, -1).join(sep)}${last}${parts[parts.length - 1]}`;
}

/** 改幾個欄位之後要存的 ext.defend；裡面其他欄位（舊欄位、看不懂的）照樣留著。 @param {Ctx} ctx @param {Partial<ReturnType<typeof load>>} patch */
const withPatch = (ctx, patch) => writeDefense(ctx.featureData(EXT_ID), { ...load(ctx), ...patch });

/** 存不下：跳「無法儲存進度，請再試一次。」 @param {Ctx} ctx */
const saveFailed = (ctx) => ctx.showToast(ctx.t('ui.saveFailed'));

/**
 * 改幾個欄位寫回存檔（只寫 ext.defend）。
 * 寫回時會保留舊欄位與看不懂的欄位（writeDefense），合併後可能超過一個模組的上限（save.js 的 EXT_MAX_CHARS）；
 * 這時什麼都不改（記憶體與存檔都還是上一次完整的資料）、提示存檔失敗，回傳 false，玩家可以再試一次。
 * @param {Ctx} ctx @param {Partial<ReturnType<typeof load>>} patch @param {string[]} [unlocks]
 */
function save(ctx, patch, unlocks = []) {
  const next = withPatch(ctx, patch);
  if (!fitsExt(next)) {
    saveFailed(ctx);
    return false;
  }
  if (unlocks.length) persistWithUnlocks(ctx, { [EXT_ID]: next }, unlocks);
  else ctx.setFeatureData(EXT_ID, next);
  return true;
}

/** 防線的說明與蓋／拆。 @param {Ctx} ctx @param {SceneObject} obj */
function showMeasure(ctx, obj) {
  const t = ctx.t;
  const data = defenseOf(ctx);
  const m = /** @type {string} */ (obj.measure); // 只有防線物件（measure）會來
  const { built } = load(ctx);
  const isBuilt = built.includes(m);
  /** @type {Node[]} */
  const nodes = [
    el('p', 'rv-cause', t(`defense.${m}.title`)),
    el('p', 'sheet-note', t('defense.stepLabel', { step: t(`defense.${m}.step`) })),
  ];
  const tool = t(`defense.${m}.tool`);
  if (tool) {
    const box = el('div', 'rv-tool');
    box.append(el('p', 'rv-tool-name', t('defense.toolLabel', { tool })), el('p', 'sheet-note', t(`defense.${m}.toolNote`)));
    nodes.push(box, el('p', 'sheet-note rv-assume', t('defense.toolAssume')));
  }
  nodes.push(el('p', 'sheet-note', t('defense.count', { n: built.length })));
  /** @type {{ label: string, onClick?: () => void, primary?: boolean, escape?: boolean }[]} */
  const buttons = [];
  if (isBuilt) buttons.push({ label: t('defense.unbuild'), onClick: () => toggle(ctx, m) });
  else if (built.length >= data.limit) nodes.push(el('p', 'sheet-note rv-warn', t('defense.full')));
  else buttons.push({ label: t('defense.build', { n: built.length + 1 }), onClick: () => toggle(ctx, m) });
  // 蓋／拆是選擇，不是一定要做的事：旁邊另放一顆「關閉」當出口，Esc、點外面＝它（不會誤蓋）
  buttons.push({ label: t('ui.close'), primary: false, escape: true });
  ctx.sheet.showPanel({ kind: 'defense-measure', title: t(`defense.${m}.short`), nodes, className: 'rv-panel', buttons });
}

/** @type {ReturnType<typeof setTimeout> | undefined} 防線蓋滿之後 0.3 秒才跳的「準備好了」橫幅 */
let readyTimer;
/** 離開房間、回標題：還沒跳的橫幅不跳了。 */
function cancelReady() {
  clearTimeout(readyTimer);
  readyTimer = undefined;
}

/** 蓋或拆（防線面板的按鈕）。 @param {Ctx} ctx @param {string} m */
export function toggle(ctx, m) {
  const t = ctx.t;
  const data = defenseOf(ctx);
  const res = toggleBuild(data, load(ctx).built, m);
  if (res.result === 'full' || res.result === 'unknown') return;
  if (!save(ctx, { built: res.built })) return;
  if (res.result === 'built' && res.built.length === data.limit) ctx.track?.('defense_built', { combo: res.built });
  const name = t(`defense.${m}.short`);
  const obj = ctx.visible.find((/** @type {SceneObject} */ o) => o.measure === m);
  if (obj && res.result === 'built' && ctx.content.motion) burst(ctx.game.visual, ctx.content.motion, ctx.reduced(), 'dust', obj.x, obj.y - 10, performance.now());
  ctx.showToast(t(res.result === 'built' ? 'defense.builtToast' : 'defense.removedToast', { name, n: res.built.length }));
  if (res.result === 'built' && res.built.length === data.limit) {
    cancelReady();
    readyTimer = setTimeout(() => {
      readyTimer = undefined;
      ctx.showBanner(t('defense.ready'), false, 2400);
    }, 300);
  }
}

/** 讓攻擊者再來一次。 @param {Ctx} ctx */
function startRun(ctx) {
  const data = defenseOf(ctx);
  const { built } = load(ctx);
  if (built.length !== data.limit) return;
  const result = defenseResult(data, built);
  const line = ctx.reduced() ? runTimeline(data, result, { speed: 100000, stampMs: 250, gapMs: 150, endMs: 200 }) : runTimeline(data, result);
  run = { result, line, t0: performance.now(), lane: -1, ended: false };
  ctx.clearFloats();
  ctx.refreshObjects();
  ctx.showBanner(ctx.t('defense.runBanner'), true, 1600);
}

/** 跑完：記下組合 → 結果面板 → （第一次）揭曉 → 卡 → 門。 @param {Ctx} ctx */
function endRun(ctx) {
  if (!run) return;
  const { result } = run;
  run = null;
  ctx.cameraTarget = null; // 鏡頭直接回到玩家
  ctx.refreshObjects();
  const data = defenseOf(ctx);
  const before = load(ctx);
  const rec = recordTry(data, before.tried, result.key);
  // 試過的組合跟遊戲進度一起寫一次。存不下就不記這一次（存檔留著上一次的），提示失敗，再跑一次可以重試
  const next = withPatch(ctx, { tried: rec.tried, achievement: before.achievement || rec.complete });
  const fits = fitsExt(next);
  if (fits) persistWithUnlocks(ctx, { [EXT_ID]: next }, rec.complete && !before.achievement ? ['all-combos'] : []);
  else {
    ctx.persist();
    saveFailed(ctx);
  }
  showResult(ctx, result, fits ? rec.tried.length : before.tried.length, () => {
    if (!ctx.game.inspected.has(FLAG_REVEALED) || !roomSolved(ctx.content, ctx.game.cards, SCENE)) reveal(ctx, result);
  });
}

/** @param {Ctx} ctx @param {ReturnType<typeof defenseResult>} result @param {number} triedCount @param {() => void} then */
function showResult(ctx, result, triedCount, then) {
  const t = ctx.t;
  /** @type {Node[]} */
  const nodes = [el('p', `rv-outcome ${result.safe ? 'is-safe' : 'is-leak'}`, t(result.safe ? 'defense.outcome.safe' : 'defense.outcome.leak'))];

  nodes.push(el('h3', 'rv-h', t('defense.lanesTitle')));
  const lanes = el('ul', 'rv-list');
  for (const lane of result.lanes) {
    const name = t(`defense.lane.${lane.id}`);
    const text = lane.stopAt !== null
      ? t('defense.laneStop', { lane: name, n: lane.stopAt, step: t(`defense.steps.s${lane.stopAt}.title`) })
      : t(lane.limited ? 'defense.laneLeakLimit' : 'defense.laneLeak', { lane: name });
    lanes.append(el('li', lane.stopAt !== null ? 'is-block' : 'is-none', text));
  }
  nodes.push(lanes);

  nodes.push(el('h3', 'rv-h', t('defense.mineTitle')));
  const mine = el('ul', 'rv-list');
  for (const m of result.chosen) mine.append(el('li', `is-${result.mine[m]}`, t('defense.mineRow', { name: t(`defense.${m}.short`), verdict: t(`defense.mine.${result.mine[m]}`) })));
  nodes.push(mine);

  nodes.push(el('h3', 'rv-h', t('defense.stepsTitle')));
  nodes.push(el('p', 'sheet-note', t('defense.initial')));
  const steps = el('ol', 'rv-steps');
  for (const v of result.verdicts) {
    const li = el('li', `is-${v.effect}`);
    li.append(el('span', 'rv-stamp', t(`defense.stamp.${v.effect}`)), el('span', '', t(`defense.script.s${v.n}.${v.effect}`)));
    steps.append(li);
  }
  nodes.push(steps);
  const parts = ['block', 'limit', 'detect', 'none'].filter((e) => result.counts[e]).map((e) => t(`defense.sum.${e}`, { n: result.counts[e] }));
  nodes.push(el('p', 'rv-sum', `${t('defense.sum.lead')}${joinList(parts, t('defense.sum.sep'), t(parts.length === 2 ? 'defense.sum.pairSep' : 'defense.sum.lastSep'))}${t('defense.sum.end')}`));
  nodes.push(el('p', 'sheet-note', t('defense.tried', { n: triedCount })));
  nodes.push(el('p', 'sheet-note', t('defense.rechoose')));
  ctx.sheet.showPanel({
    kind: 'defense-result', title: t('defense.resultTitle'), nodes, className: 'rv-panel',
    buttons: [{ label: t('defense.continue'), onClick: then }],
  });
}

/** 揭曉（9d-1、9d-2）→ 事後才做／一直缺的 → flow 的卡 → 門開。 @param {Ctx} ctx @param {ReturnType<typeof defenseResult>} result */
function reveal(ctx, result) {
  const t = ctx.t;
  const first = !ctx.game.inspected.has(FLAG_REVEALED);
  ctx.markInspected('revealed', SCENE);
  const panel = () => {
    const done = el('ul', 'rv-list');
    for (const i of [1, 2, 3]) {
      const li = el('li', 'is-block');
      li.append(el('strong', '', t(`defense.reveal.done${i}`)), el('span', 'rv-when', t(`defense.reveal.done${i}When`)));
      done.append(li);
    }
    const missing = el('ul', 'rv-list');
    for (const i of [1, 2, 3]) missing.append(el('li', 'is-none', t(`defense.reveal.missing${i}`)));
    const grant = () => {
      const ids = ctx.content.flow.find((e) => e.room === SCENE)?.cards ?? [];
      ctx.grantCards(ids, (/** @type {string[]} */ fresh) => {
        if (fresh.length) ctx.showToast(t('defense.reveal.doorOpen'));
      });
    };
    ctx.sheet.showPanel({
      kind: 'defense-reveal', title: t('defense.reveal.doneTitle'),
      nodes: [done, el('h3', 'rv-h', t('defense.reveal.missingTitle')), missing],
      className: 'rv-panel', buttons: [{ label: t('defense.continue'), onClick: grant }],
    });
  };
  if (!first) {
    panel();
    return;
  }
  ctx.say([t('defense.reveal.l1'), t(`defense.reveal.hits${result.hits}`), t('defense.reveal.l2'), t('defense.reveal.l3')],
    t('scene.defend.name'), panel);
}

/** 沒蓋完的牆：點一下加一批磚，蓋滿各說一句。 @param {Ctx} ctx @param {SceneObject} obj */
export function buildWall(ctx, obj) {
  const t = ctx.t;
  const data = defenseOf(ctx);
  const state = load(ctx);
  const id = /** @type {string} */ (obj.unfinished); // 只有沒蓋完的牆（unfinished）會來
  const wall = /** @type {typeof data.walls[number]} */ (data.walls.find((w) => w.id === id));
  const now = state.walls[id];
  if (now >= wall.total) {
    ctx.say([t('defense.wall.finished')], t(/** @type {string} */ (obj.label)));
    return;
  }
  const next = addBricks(data, id, now);
  /** @type {Record<string, number>} */
  const walls = { ...state.walls, [id]: next };
  const all = data.walls.every((w) => walls[w.id] >= w.total);
  if (!save(ctx, { walls }, all ? ['walls'] : [])) return;
  ctx.addFloat(obj.x, obj.y - 10, t('defense.wall.add', { n: next - now }), COLORS.gold);
  if (ctx.content.motion) burst(ctx.game.visual, ctx.content.motion, ctx.reduced(), 'dust', obj.x, obj.y - 12, performance.now());
  ctx.refreshObjects();
  if (next >= wall.total) {
    const lines = [t(`defense.wall.done${wall.start}`)];
    if (all) lines.push(t('defense.wall.allDone'));
    ctx.say(lines, t(/** @type {string} */ (obj.label)));
  }
}


/** 牆的磚數牌的底邊（相對牆腳 y，世界像素）。牆的圖 64×48，面對時的金色箭頭在 y−59..y−53，所以牌子放在箭頭上面。 */
export const WALL_PLATE_BOTTOM_DY = -63;
/** 牌子裡進度條的寬（世界像素）：接在字的右邊，同一列。 */
const WALL_BAR_W = 24;

/**
 * 牆的磚數牌：字和進度條放在同一塊牌子裡，一起量寬、一起夾在畫布內，所以手機鏡頭靠邊時也不會錯開；牆整個在畫面外時不畫。
 * 進度條是「蓋了多少」，一律綠色（不是血量，不用變色警告）。
 * @param {number} n @param {number} total @returns {number} 0..1
 */
export function wallRatio(n, total) {
  if (!Number.isFinite(n) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.max(0, Math.min(1, n / total));
}

/** @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {ReturnType<typeof viewProjector>} p @param {SceneObject} obj @param {number} px */
function drawWallPlate(ctx, g, p, obj, px) {
  const s = p.s;
  if (!onScreen(p.x(obj.x - WALL_W / 2), p.x(obj.x + WALL_W / 2), g.canvas.width)) return;
  // 牆的物件由 objects 掛鉤補上 hp、maxHp
  const text = ctx.t('defense.wall.progress', { n: /** @type {number} */ (obj.hp), total: /** @type {number} */ (obj.maxHp) });
  // 字型、留白、高度跟其他字牌同一份量法；寬度是字＋間隔＋進度條，排版照牆牌自己的
  const { padX, h, textW: rawTextW } = measureTag(g, text, px, s);
  const u = Math.max(1, Math.round(s));
  const barW = Math.round(WALL_BAR_W * s);
  const barH = 4 * u;
  const gap = 3 * u;
  const textW = Math.ceil(rawTextW);
  const w = textW + gap + barW + padX * 2;
  const cx = clampChipX(p.x(obj.x), w, g.canvas.width, u);
  const x0 = Math.round(cx - w / 2);
  const y0 = Math.round(p.y(obj.y + WALL_PLATE_BOTTOM_DY)) - h;
  g.save();
  g.fillStyle = obj.cleared ? COLORS.gold : INK_SCRIM;
  g.fillRect(x0, y0, w, h);
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.fillStyle = obj.cleared ? COLORS.ink : COLORS.paper;
  g.fillText(text, x0 + padX, Math.round(y0 + h / 2));
  const bx = x0 + padX + textW + gap;
  const by = Math.round(y0 + (h - barH) / 2);
  g.fillStyle = COLORS.ink;
  g.fillRect(bx, by, barW, barH);
  g.fillStyle = obj.cleared ? COLORS.green : COLORS.lime;
  g.fillRect(bx + u, by + u, Math.round((barW - 2 * u) * wallRatio(/** @type {number} */ (obj.hp), /** @type {number} */ (obj.maxHp))), barH - 2 * u);
  g.restore();
}

const STAMP_COLORS = /** @type {Record<string, [string, string]>} */ ({
  block: [COLORS.red, COLORS.paper],
  limit: [COLORS.gold, COLORS.ink],
  detect: [COLORS.orange, COLORS.ink],
  none: [INK_SCRIM, COLORS.mist],
  db: [COLORS.red, COLORS.paper],
});

export default defineFeature({
  id: 'defense',
  scenes: { objects: [SCENE], onInteract: [SCENE], draw: [SCENE] },

  /** @param {Ctx} ctx */
  onStart(ctx) {
    run = null;
    ctx.cameraTarget = null;
  },

  /** @param {Ctx} ctx */
  onLeaveScene(ctx) {
    run = null;
    ctx.cameraTarget = null;
    cancelReady();
  },

  /** 回標題：還沒跳的橫幅不跳了。 */
  onStop() {
    cancelReady();
  },

  /** 防線：蓋好的標記；牆：進度條；重跑時影子物件先收起來。 @param {Ctx} ctx @param {SceneObject[]} list */
  objects(ctx, list) {
    const state = load(ctx);
    const data = defenseOf(ctx);
    return list.flatMap((obj) => {
      if (obj.rerun) return run ? [] : [obj];
      if (obj.measure) return [{ ...obj, built: state.built.includes(obj.measure) }];
      if (obj.unfinished) {
        const wall = /** @type {typeof data.walls[number]} */ (data.walls.find((w) => w.id === obj.unfinished));
        const hp = state.walls[obj.unfinished];
        // 不設 act，render.js 就不會另外畫重播用的血條（它跟這裡的磚數字牌、面對時的箭頭疊在一起）；進度條由 draw 畫
        return [{ ...obj, hp, maxHp: wall.total, cleared: hp >= wall.total }];
      }
      if (obj.door?.to && !ctx.content.scenes[obj.door.to]) {
        // 門通往的場景還沒做（例如祭典廣場）：當成「施工中」的門，調查時說 lines
        return [{ ...obj, door: { ...obj.door, soon: true } }];
      }
      return [obj];
    });
  },

  /** 重跑中玩家不能動。 */
  freezes() {
    return Boolean(run);
  },

  /** @param {Ctx} ctx @param {{ now: number }} info */
  tick(ctx, { now }) {
    if (!run) return;
    const f = runFrame(run.line, now - run.t0);
    ctx.cameraTarget = runCamera(ctx.game.player.pos, [f.x, f.y], now - run.t0, ctx.reduced());
    if (f.lane !== run.lane) {
      run.lane = f.lane;
      ctx.showBanner(ctx.t(`defense.lane.${defenseOf(ctx).lanes[f.lane].id}`), true, 1400);
    }
    if (f.done && !run.ended) {
      run.ended = true;
      endRun(ctx);
    }
  },

  /** @param {Ctx} ctx @param {SceneObject} obj */
  onInteract(ctx, obj) {
    if (ctx.replaying()) return false;
    const t = ctx.t;
    if (run) return true;
    if (obj.door && obj.door.requires === SCENE && !obj.door.soon && !ctx.game.doorOpen(obj)) {
      ctx.say([t('defense.lockedDoor')], t(/** @type {string} */ (obj.label)));
      return true;
    }
    if (obj.measure) {
      ctx.markInspected(obj.id);
      showMeasure(ctx, obj);
      return true;
    }
    if (obj.rerun) {
      ctx.markInspected(obj.id);
      const { built } = load(ctx);
      if (built.length < defenseOf(ctx).limit) {
        ctx.say([t('defense.notReady', { n: built.length })], t(/** @type {string} */ (obj.label)));
      } else {
        ctx.say([t('defense.initial')], t(/** @type {string} */ (obj.label)), () => startRun(ctx));
      }
      return true;
    }
    if (obj.unfinished) {
      ctx.markInspected(obj.id);
      buildWall(ctx, obj);
      return true;
    }
    return false;
  },

  /** 蓋好的防線（綠框＋「已蓋」）、牆的磚數、重跑的影子與每一步的章；字牌的主人整個在畫面外時不畫字牌。 @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view */
  draw(ctx, g, view) {
    const p = viewProjector(g, view);
    const px = Math.max(8, Math.round(7 * p.s));
    g.setTransform(1, 0, 0, 1, 0, 0);
    for (const obj of ctx.visible) {
      if (obj.measure && obj.built) {
        g.save();
        g.strokeStyle = COLORS.lime;
        g.lineWidth = Math.max(1, Math.round(p.s));
        g.strokeRect(Math.round(p.x(obj.x - BUILT_BOX / 2)), Math.round(p.y(obj.y + 3 - BUILT_BOX)), Math.round(BUILT_BOX * p.s), Math.round(BUILT_BOX * p.s));
        g.restore();
        const tag = ctx.t('defense.builtTag');
        const size = measureTag(g, tag, px, p.s);
        const cx = chipX(g, size.w, p.x(obj.x), p.s, [p.x(obj.x - BUILT_BOX / 2), p.x(obj.x + BUILT_BOX / 2)]);
        if (cx !== null) drawChip(g, tag, cx, p.y(obj.y - 48), size, { bg: COLORS.lime, fg: COLORS.ink });
      }
      if (obj.unfinished) drawWallPlate(ctx, g, p, obj, px);
    }
    if (!run) return;
    const f = runFrame(run.line, view.now - run.t0);
    for (const stamp of f.stamps) {
      const tag = ctx.t(`defense.stamp.${stamp.effect}`);
      const size = measureTag(g, tag, px, p.s);
      const cx = chipX(g, size.w, p.x(stamp.x), p.s);
      if (cx === null) continue;
      const [bg, fg] = STAMP_COLORS[stamp.effect] ?? STAMP_COLORS.none;
      g.save();
      g.globalAlpha = stamp.lane === f.lane ? 1 : 0.45;
      drawChip(g, tag, cx, p.y(stamp.y - 34), size, { bg, fg });
      g.restore();
    }
    const fr = shadowFrame(ctx.sprites, Boolean(view.reduced), view.now);
    const hop = view.reduced ? 0 : Math.abs(Math.sin(view.now / 85)) * 2;
    g.save();
    g.globalAlpha = 0.85;
    g.imageSmoothingEnabled = false;
    if (fr) {
      blitSprite(g, fr, p, f.x, { top: f.y - fr.sh - hop });
    } else {
      g.fillStyle = COLORS.steel;
      g.fillRect(Math.round(p.x(f.x - 10)), Math.round(p.y(f.y - 24)), Math.round(20 * p.s), Math.round(24 * p.s));
    }
    g.restore();
  },

  /** @param {Ctx} ctx @param {Snapshot} snap @param {number} now */
  snapshot(ctx, snap, now) {
    const state = load(ctx);
    return {
      ...snap,
      defense: {
        built: state.built, tried: state.tried, walls: state.walls, achievement: state.achievement,
        revealed: ctx.game.inspected.has(FLAG_REVEALED),
        running: Boolean(run), runLeftMs: run ? Math.max(0, run.line.total - (now - run.t0)) : 0,
      },
    };
  },
});
