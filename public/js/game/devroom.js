// @ts-check
// 開發者小房間的規則（純函式，features/devroom.js 用；測試在 test/devroom.test.js）。
// 時間與亂數一律從外面傳進來，這裡不碰 DOM、不讀時鐘。
/** @import { Content, SaveData } from '../../../types/ctx' */
import { inRectInclusive, seededRng } from '../engine/geom.js';
import { DRAGON_KIND, playerKind } from './progress.js';

/** @typedef {[number, number]} Vec */
/** @typedef {[number, number, number, number]} Rect */

export const SCENE = 'devroom';
export const PLAZA = 'plaza';
/**
 * 祭典廣場神社右邊、兩座石燈籠之間的後台門（腳底的位置；`plaza` 的 walk 上緣是 185）。
 * x 420：點選中心跟繪馬架（472, 171）、鳥居彩蛋（362, 152）都隔 52 px 以上（Task FX7a）。
 */
export const PLAZA_DOOR = /** @type {const} */ ({ id: 'door-devroom', x: 420, y: 184, back: [420, 198] });
/** DR-2 時代「第一次看到門打開」的旗標（FX7a 起不再用來開門，留著不刪）。 */
export const DOOR_SEEN = 'devroom/door-open';
/** 找到後台門的旗標（記在 game.inspected）：謝幕之後調查左邊那座石燈籠的底座才會記下（Task FX7a）。 */
export const DOOR_FOUND = 'devroom/door-found';
/** 謝幕之後第一次在祭典廣場看到燈籠提示的旗標（只提示一次）。 */
export const DOOR_HINT = 'devroom/door-hint';
/**
 * 暗門的線索：兩座石燈籠中間、之後門會出現的那塊石板（透明的點選框，點選中心 (420, 160) 跟門一樣）。
 * 提示是左邊那座石燈籠（火光在 (400, 140)）偶爾晃一下。沒有畫面標籤（寬螢幕會洩漏位置），只有動作列的名字。
 * 位置跟門一樣，是因為燈籠旁邊還有鳥居彩蛋（362, 152）與「假設入侵」柱子：點選框放在燈籠底座時，
 * 鍵盤玩家對到鳥居彩蛋的比例會掉到 55%（AU1 的算法），放在門的位置三個都在 70% 以上（Task FX7a）。
 */
export const LANTERN = /** @type {const} */ ({ id: 'devroom-lantern', x: 420, y: 184, sprite: 'dr-hit-48', flame: [400, 140] });
export const SPOT_FLAG = 'devroom/spot';
/** 小龍換上衣櫃的衣服之後，在這間房間裡走路用的圖（manifest 的 key；走路是 `-walk`；Task FX11）。沒換就是 `char-dragon`。 */
export const DRESS_KIND = 'dr-efina-dress';
/** 走進過小房間的旗標（記在 game.inspected；Task FX10 N1：還沒進過的玩家，成就面板不提小房間）。 */
export const ENTERED = 'devroom/entered';
/** 一般玩家第一次走近謊言小生物時，小龍說明過了（Task FX13，RV1 R22；只說一次）。 */
export const LIES_HINT = 'devroom/lies-hint';
/** 走到謊言多近，小龍才說明（世界像素）。 */
export const LIES_HINT_RADIUS = 64;
/**
 * 玩家進過小房間了沒：有 ENTERED。這個旗標出現之前的存檔（房間裡調查過東西、或 ext.devroom 有資料），
 * 讀檔時由 save.js 的轉換步驟（v1 → v2，Task RF12）補上 ENTERED。
 * @param {Iterable<string> | null | undefined} inspected
 */
export function roomVisited(inspected) {
  return new Set(inspected ?? []).has(ENTERED);
}

// ── 解鎖、玩家 ──

/**
 * 後台門開了沒：解鎖條件的成就（預設 finale）已經解開。
 * @param {Record<string, number> | null | undefined} unlocked 成就 id → 解開時間
 * @param {{ achievement?: string } | null | undefined} [rule] devroom.json 的 unlock
 */
export function roomUnlocked(unlocked, rule) {
  const id = rule?.achievement ?? 'finale';
  return Boolean(unlocked && typeof unlocked[id] === 'number' && unlocked[id] > 0);
}

/**
 * 祭典廣場的後台門現在是什麼樣子：謝幕前什麼都沒有（hidden）；謝幕後還沒找到，只有燈籠的線索（clue）；找到了就是一扇門（open）。
 * @param {boolean} finale 謝幕的成就解開了沒 @param {boolean} found 找到門了沒（DOOR_FOUND）
 * @returns {'hidden' | 'clue' | 'open'}
 */
export function doorState(finale, found) {
  if (!finale) return 'hidden';
  return found ? 'open' : 'clue';
}

/** 石板的線索物件（謝幕後、還沒找到門時才放進祭典廣場）。 */
export function lanternObject() {
  return {
    id: LANTERN.id, x: LANTERN.x, y: LANTERN.y, sprite: LANTERN.sprite, solid: false,
    label: '', focusLabel: 'devroom.door.lantern', lines: ['devroom.door.loose'], devroomLantern: true,
  };
}

/** 是不是小龍玩家（暱稱 Efina，規則跟 features/dragon.js 一樣看 progress.js 的 playerKind）。 @param {SaveData} save */
export function isDragonSave(save) {
  return playerKind(save) === DRAGON_KIND;
}

/**
 * 祭典廣場的後台門物件。開著是一般的門（核心處理進門）；鎖著沒有 door，只有一句話（features/devroom.js 接手）。
 * @param {boolean} open @param {[number, number]} entry 小房間的進門點
 */
export function plazaDoor(open, entry) {
  const base = { id: PLAZA_DOOR.id, x: PLAZA_DOOR.x, y: PLAZA_DOOR.y, foot: [24, 6], label: 'devroom.door.name', devroomDoor: true };
  return open
    ? { ...base, sprite: 'door-open', verb: 'enter', door: { to: SCENE, at: [...entry] } }
    : { ...base, sprite: 'door-locked', lines: ['devroom.door.locked'] };
}

// ── 標題「關於」裡的捷徑（Task FX13） ──

/**
 * 「關於」裡那顆按鈕：謝幕之前是停用的「???」（不透露房間名稱）；謝幕之後就算沒找到石板也能按，直接進房間。
 * @param {boolean} finale 謝幕的成就解開了沒
 */
export function aboutButton(finale) {
  return finale ? { label: 'devroom.about.shortcut', disabled: false } : { label: 'devroom.about.hidden', disabled: true };
}

/**
 * 從「關於」直接進房間：存檔的位置改到房間門口，並記下「找到後台門」（之後回廣場，那扇門自己就在）。
 * @param {SaveData} save @param {[number, number]} entry 小房間的進門點
 * @returns {SaveData}
 */
export function enterFromAbout(save, entry) {
  const base = save && typeof save === 'object' ? save : /** @type {SaveData} */ ({}); // 壞掉的存檔也照樣處理
  const inspected = Array.isArray(base.inspected) ? base.inspected.filter((/** @type {unknown} */ f) => typeof f === 'string') : [];
  return { ...base, scene: SCENE, pos: [entry[0], entry[1]], inspected: inspected.includes(DOOR_FOUND) ? inspected : [...inspected, DOOR_FOUND] };
}

// ── 翻頁 ──

/** 夾在 0..n-1。 @param {number} index @param {number} n */
export function clampIndex(index, n) {
  if (n <= 0) return 0;
  return Math.max(0, Math.min(n - 1, Math.round(index)));
}

/** 左右切換：到頭就停住（不繞回）。 @param {number} index @param {number} delta @param {number} n */
export function stepIndex(index, delta, n) {
  return clampIndex(index + delta, n);
}

/** 按住空白鍵時要看的那一版：前一張；已經是第一張就沒有（null）。 @param {number} index */
export function holdTarget(index) {
  return index > 0 ? index - 1 : null;
}

/** 滑動手勢：橫向超過門檻、而且比縱向大才算。回傳 -1（往前）、1（往後）、0。 @param {number} dx @param {number} dy @param {number} [min] */
export function swipeDir(dx, dy, min = 40) {
  if (Math.abs(dx) < min || Math.abs(dx) < Math.abs(dy)) return 0;
  return dx < 0 ? 1 : -1;
}

/** YYYY-MM-DD → { m, d }（數字，不補 0）。 @param {string} date */
export function splitDate(date) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(date ?? ''));
  return match ? { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) } : null;
}

// ── 告示板：時間軸 ──

/**
 * 時間軸節點依里程碑分組，照 making.json 的里程碑順序；沒有對應里程碑的節點放最後一組（id: null）。
 * @param {{ id: string, milestone: string, [key: string]: any }[]} nodes @param {{ id: string, labelKey?: string, start?: string, end?: string }[]} milestones
 */
export function timelineGroups(nodes, milestones) {
  const known = new Set(milestones.map((m) => m.id));
  const groups = milestones
    .map((m) => ({
      id: m.id, labelKey: m.labelKey ?? null, start: m.start ?? null, end: m.end ?? null,
      phase: /** @type {string | null} */ (/** @type {any} */ (m).phase ?? null),
      activeHours: typeof (/** @type {any} */ (m).activeHours) === 'number' ? /** @type {number} */ (/** @type {any} */ (m).activeHours) : null,
      nodes: nodes.filter((n) => n.milestone === m.id),
    }));
  const rest = nodes.filter((n) => !known.has(n.milestone));
  if (rest.length) groups.push({ id: /** @type {any} */ (null), labelKey: null, start: null, end: null, phase: null, activeHours: null, nodes: rest });
  return groups;
}

/**
 * 告示板的分段：making.json 的里程碑，後面接上 devroom.json 自己的段落（boardSegments，例如 12/9 試玩之後的改版；Task FX13）。
 * making.json 之後重跑產生器、自己就有同一個 id 的里程碑時，用 making.json 的，不重複。
 * @param {any[]} milestones @param {any[] | null | undefined} [extra]
 */
export function boardMilestones(milestones, extra) {
  const list = Array.isArray(milestones) ? milestones : [];
  const known = new Set(list.map((m) => m?.id));
  return [...list, ...(Array.isArray(extra) ? extra : []).filter((m) => m && typeof m.id === 'string' && !known.has(m.id))];
}

/**
 * 時間軸分兩面（上台版、公開版），一面放不下就不會擠在同一面牆（RV1）。依 making.json 的 phases 順序；
 * 沒有 phase 的段落放第一面。回傳每一面的 id 與裡面的段落索引。
 * @param {{ phase?: string | null }[]} groups @param {{ id: string }[]} phases
 */
export function timelineFaces(groups, phases) {
  const ids = (Array.isArray(phases) ? phases : []).map((p) => p.id).filter(Boolean);
  if (!ids.length) return [{ id: null, groups: groups.map((_, i) => i) }];
  const faces = ids.map((id) => ({ id: /** @type {string | null} */ (id), groups: /** @type {number[]} */ ([]) }));
  groups.forEach((g, i) => {
    const at = ids.indexOf(String(g.phase));
    faces[at >= 0 ? at : 0].groups.push(i);
  });
  return faces.filter((f) => f.groups.length);
}

/**
 * 告示板上第 i 根圖釘的 x（板子左右兩端平分成 n 段，圖釘在每段中間）。
 * @param {number} i @param {number} n @param {[number, number]} span 板子的左右 x
 */
export function pinX(i, n, span) {
  const [left, right] = span;
  return left + ((right - left) / n) * (i + 0.5);
}

/**
 * 玩家站在告示板前的哪一段：x 在板子範圍內、y 不超過 near（貼著後牆）才算，否則 -1。
 * @param {Vec} pos @param {{ x: [number, number], near: number }} pins @param {number} n 段數
 */
export function boardSegment(pos, pins, n) {
  const [left, right] = pins.x;
  const [x, y] = pos;
  if (n <= 0 || y > pins.near || x < left || x > right) return -1;
  return clampIndex(Math.floor(((x - left) / (right - left)) * n), n);
}

// ── 紙簍：抽紙團 ──

/**
 * 從還沒抽過的紙團裡隨機抽一張；全部抽過回傳 null。
 * @param {{ id: string }[]} papers @param {Iterable<string>} drawn 抽過的 id @param {() => number} rng 0..1
 */
export function drawPaper(papers, drawn, rng) {
  const seen = new Set(drawn);
  const left = papers.filter((p) => !seen.has(p.id));
  if (!left.length) return null;
  return left[Math.min(left.length - 1, Math.floor(rng() * left.length))];
}

/** 紙簍空了沒。 @param {{ id: string }[]} papers @param {Iterable<string>} drawn */
export function basketEmpty(papers, drawn) {
  const seen = new Set(drawn);
  return papers.every((p) => seen.has(p.id));
}

// ── 木箱：探頭 ──

/** 隨機一隻會探頭的落選角色（peek: true 而且有走路圖）；沒有就 null。 @param {any[]} rejects @param {() => number} rng */
export function pickPeek(rejects, rng) {
  const list = rejects.filter((r) => r.peek && r.walk);
  if (!list.length) return null;
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))];
}

/**
 * 探頭的動畫：從箱口走出去 dist、停一下、走回來，總長 ms。回傳這一刻離箱口多遠（0..1）與要不要顯示。
 * @param {number} t 從開始算的毫秒 @param {number} [ms]
 */
export function peekOffset(t, ms = 1800) {
  if (t < 0 || t >= ms) return { show: false, out: 0 };
  const half = ms * 0.35;
  if (t < half) return { show: true, out: t / half };
  if (t < ms - half) return { show: true, out: 1 };
  return { show: true, out: (ms - t) / half };
}

// ── 畫架：找不同 ──

/**
 * 點在圖上的哪裡（圖的像素座標）：找到的熱點 id、中性的小差異（'neutral'），或什麼都沒有（null）。
 * @param {Vec} pt @param {{ spots: { id: string, rect: Rect }[], neutral?: Rect[] }} spot
 */
export function spotHit(pt, spot) {
  for (const s of spot.spots) if (inRectInclusive(pt, s.rect)) return s.id;
  for (const rect of spot.neutral ?? []) if (inRectInclusive(pt, rect)) return 'neutral';
  return null;
}

/**
 * 點一下之後的進度：找到新的就加進去，兩處都找到 done = true。點錯沒有懲罰。
 * @param {string[]} found @param {string | null} hit @param {{ spots: { id: string }[] }} spot
 */
export function spotProgress(found, hit, spot) {
  const ids = spot.spots.map((s) => s.id);
  const next = hit && ids.includes(hit) && !found.includes(hit) ? [...found, hit] : [...found];
  return { found: next, fresh: next.length > found.length, done: ids.every((id) => next.includes(id)) };
}

/**
 * 畫面上點的位置換成圖的像素座標（圖用 object-fit: contain 縮放）。
 * @param {number} cx @param {number} cy 相對於圖片元素左上角的 CSS px @param {number} boxW @param {number} boxH 元素大小 @param {[number, number]} size 圖的原尺寸
 */
export function toImagePoint(cx, cy, boxW, boxH, size) {
  const [w, h] = size;
  const scale = Math.min(boxW / w, boxH / h);
  const ox = (boxW - w * scale) / 2;
  const oy = (boxH - h * scale) / 2;
  return /** @type {Vec} */ ([(cx - ox) / scale, (cy - oy) / scale]);
}

// ── 成就 ──

/** 幕後花絮：10 件都看過。 @param {Iterable<string>} inspected @param {string[]} flags */
export function seenAll(inspected, flags) {
  const have = new Set(inspected);
  return flags.length > 0 && flags.every((f) => have.has(f));
}

/** 看過幾件。 @param {Iterable<string>} inspected @param {string[]} flags */
export function seenCount(inspected, flags) {
  const have = new Set(inspected);
  return flags.filter((f) => have.has(f)).length;
}

// ── 謊言小生物 ──

/**
 * 照路徑讀值：路徑是鍵的陣列（["making", "counts", "workers"]），陣列的 length 也讀得到。讀不到回傳 undefined。
 * @param {any} root @param {string[]} path
 */
export function readPath(root, path) {
  let node = root;
  for (const key of path) {
    if (node === null || node === undefined) return undefined;
    node = node[key];
  }
  return node;
}

/** 數字照語言加千分位；小數最多一位，整數不帶 .0。 @param {unknown} value */
export function formatNumber(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '?';
  const rounded = Math.round(value * 10) / 10;
  const [int, frac] = String(Math.abs(rounded)).split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${rounded < 0 ? '-' : ''}${grouped}${frac ? `.${frac}` : ''}`;
}

/**
 * 一隻謊言的「真相」要填的數字：照 vars 從 content 讀（making.json、devroom.json），不寫死。
 * vars 的值是路徑陣列，或 { path, add }（讀到的數字再加 add，例如其他 AI 的數量 + Claude）。
 * @param {{ vars?: Record<string, string[] | { path: string[], add?: number }> }} lie @param {Content} content
 * @returns {Record<string, string>}
 */
export function lieVars(lie, content) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const [name, spec] of Object.entries(lie.vars ?? {})) {
    const path = Array.isArray(spec) ? spec : spec.path;
    const add = Array.isArray(spec) ? 0 : spec.add ?? 0;
    const value = readPath(content, path);
    out[name] = formatNumber(typeof value === 'number' ? value + add : value);
  }
  return out;
}

/** 還沒被吃掉的謊言。 @param {{ id: string, [key: string]: any }[]} items @param {Iterable<string>} eaten */
export function liesLeft(items, eaten) {
  const gone = new Set(eaten);
  return items.filter((item) => !gone.has(item.id));
}

/** 四隻都吃掉了沒。 @param {{ id: string }[]} items @param {Iterable<string>} eaten */
export function allEaten(items, eaten) {
  return items.length > 0 && liesLeft(items, eaten).length === 0;
}

/** 吃掉一隻：回傳新的清單（不重複、只收認得的）。 @param {string[]} eaten @param {string} id @param {{ id: string }[]} items */
export function eatLie(eaten, id, items) {
  if (eaten.includes(id) || !items.some((item) => item.id === id)) return eaten;
  return [...eaten, id];
}

/** 存檔裡的 ext.devroom 整理過：只留認得的欄位與型別。 @param {any} raw */
export function cleanRoomData(raw) {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const strings = (/** @type {unknown} */ v) => (Array.isArray(v) ? [...new Set(v.filter((s) => typeof s === 'string'))] : []);
  const crate = obj.crate && typeof obj.crate === 'object' && !Array.isArray(obj.crate) ? obj.crate : {};
  return {
    eaten: strings(obj.eaten), drawn: strings(obj.drawn), spot: strings(obj.spot),
    crate: { order: strings(crate.order), seen: strings(crate.seen) },
    dressed: obj.dressed === true,
  };
}

/**
 * 點一隻謊言會發生什麼：小龍吃掉；一般玩家第一次看到謊話、牠嚇一跳跑開；第二次以後（牠跑累了）謊話下面多一行真相、不跑。
 * @param {{ dragon: boolean, taps: number }} who taps 是這次之前點過幾次
 * @returns {{ action: 'eat' | 'flee' | 'truth', showTruth: boolean, flee: boolean }}
 */
export function lieReaction({ dragon, taps }) {
  if (dragon) return { action: 'eat', showTruth: true, flee: false };
  if (taps <= 0) return { action: 'flee', showTruth: false, flee: true };
  return { action: 'truth', showTruth: true, flee: false };
}

/** 隨機一個在某個長方形裡的點（長方形依面積挑）。 @param {Rect[]} rects @param {() => number} rng @returns {Vec} */
export function randomPoint(rects, rng) {
  const total = rects.reduce((sum, r) => sum + r[2] * r[3], 0);
  let pick = rng() * total;
  for (const [x, y, w, h] of rects) {
    const area = w * h;
    if (pick <= area) return [x + rng() * w, y + rng() * h];
    pick -= area;
  }
  const [x, y, w, h] = rects[rects.length - 1];
  return [x + w / 2, y + h / 2];
}

/** 點在不在任何一個長方形裡（含邊）。 @param {Vec} pt @param {Rect[]} rects */
export function inAny(pt, rects) {
  return rects.some((r) => inRectInclusive(pt, r));
}

/** 夾回最近的長方形。 @param {Vec} pt @param {Rect[]} rects @returns {Vec} */
export function clampToRects(pt, rects) {
  if (!rects.length || inAny(pt, rects)) return [pt[0], pt[1]];
  let best = /** @type {Vec} */ ([pt[0], pt[1]]);
  let bestD = Infinity;
  for (const [x, y, w, h] of rects) {
    const c = /** @type {Vec} */ ([Math.max(x, Math.min(x + w, pt[0])), Math.max(y, Math.min(y + h, pt[1]))]);
    const d = Math.hypot(c[0] - pt[0], c[1] - pt[1]);
    if (d < bestD) { best = c; bestD = d; }
  }
  return best;
}

/**
 * 朝目標走一步（不超過 maxStep）。
 * @param {Vec} pos @param {Vec} target @param {number} maxStep @returns {{ pos: Vec, arrived: boolean }}
 */
export function stepTo(pos, target, maxStep) {
  const dx = target[0] - pos[0];
  const dy = target[1] - pos[1];
  const d = Math.hypot(dx, dy);
  if (d <= maxStep || d === 0) return { pos: [target[0], target[1]], arrived: true };
  return { pos: [pos[0] + (dx / d) * maxStep, pos[1] + (dy / d) * maxStep], arrived: false };
}

/**
 * 嚇一跳要跑去哪：離玩家的反方向 dist 遠，夾回能晃的範圍。玩家剛好疊在牠身上就往右跑。
 * @param {Vec} pos @param {Vec} from 玩家 @param {number} dist @param {Rect[]} rects @returns {Vec}
 */
export function fleeTarget(pos, from, dist, rects) {
  let dx = pos[0] - from[0];
  let dy = pos[1] - from[1];
  const d = Math.hypot(dx, dy);
  if (d < 0.5) { dx = 1; dy = 0; } else { dx /= d; dy /= d; }
  return clampToRects([pos[0] + dx * dist, pos[1] + dy * dist], rects);
}

/**
 * 謊言彼此要隔多遠（腳底的距離，px）。四張圖都是 32×32，點選中心的距離一樣；
 * 規則是點選中心 ≥ 52（2 × tapRadius 26），多留 4 px（Task FX10 N8）。
 */
export const LIE_GAP = 56;

/** 點到一堆點的最近距離。 @param {Vec} p @param {Vec[]} pts */
function nearest(p, pts) {
  let best = Infinity;
  for (const q of pts) best = Math.min(best, Math.hypot(p[0] - q[0], p[1] - q[1]));
  return best;
}

/**
 * 在能晃的範圍裡挑一個離 others 都至少 gap 遠的點；試 tries 次都不夠遠就挑最遠的那個。
 * @param {Rect[]} rects @param {() => number} rng @param {Vec[]} others @param {number} [gap] @param {number} [tries]
 * @returns {Vec}
 */
export function apartPoint(rects, rng, others, gap = LIE_GAP, tries = 24) {
  let best = randomPoint(rects, rng);
  let bestD = nearest(best, others);
  for (let i = 1; i < tries && bestD < gap; i++) {
    const p = randomPoint(rects, rng);
    const d = nearest(p, others);
    if (d > bestD) {
      best = p;
      bestD = d;
    }
  }
  return best;
}

/** 別的謊言現在的位置與要去的點（挑新目標時都要避開）。 @param {{ x: number, y: number, tx?: number, ty?: number }[]} others */
function spotsOf(others) {
  /** @type {Vec[]} */
  const out = [];
  for (const o of others) {
    out.push([o.x, o.y]);
    if (Number.isFinite(o.tx) && Number.isFinite(o.ty)) out.push([/** @type {number} */ (o.tx), /** @type {number} */ (o.ty)]);
  }
  return out;
}

/**
 * 一隻謊言這一幀怎麼動：嚇到就快跑到 flee 點；不然慢慢晃到目標，到了停一下再挑下一個。
 * reduced（減少動態效果）時不動。state 會被改掉並回傳。
 * others（別的謊言）：新目標離牠們現在的位置與目標都 ≥ gap；這一步會讓兩隻靠到 gap 以內就不走、改挑一個目標，
 * 所以只要一開始隔得夠遠，之後就一直隔得夠遠（Task FX10 N8）。
 * @param {{ x: number, y: number, tx: number, ty: number, wait: number, fleeing: boolean }} s
 * @param {{ dt: number, rng: () => number, rects: Rect[], reduced: boolean, speed?: number, fleeSpeed?: number,
 *   others?: { x: number, y: number, tx?: number, ty?: number }[], gap?: number }} opts
 */
export function wanderStep(s, { dt, rng, rects, reduced, speed = 14, fleeSpeed = 90, others = [], gap = LIE_GAP }) {
  if (reduced) {
    s.fleeing = false;
    return s;
  }
  const pick = () => (others.length ? apartPoint(rects, rng, spotsOf(others), gap) : randomPoint(rects, rng));
  const crowded = others.length > 0 && nearest([s.x, s.y], others.map((o) => /** @type {Vec} */ ([o.x, o.y]))) < gap;
  if (!s.fleeing && s.wait > 0) {
    if (!crowded) {
      s.wait = Math.max(0, s.wait - dt);
      return s;
    }
    s.wait = 0; // 跟別隻靠太近（例如剛被嚇跑過來）：不等了，馬上走開
    [s.tx, s.ty] = pick();
  }
  const step = stepTo([s.x, s.y], [s.tx, s.ty], (s.fleeing ? fleeSpeed : speed) * dt);
  if (others.length) {
    const closer = others.some((o) => {
      const now = Math.hypot(s.x - o.x, s.y - o.y);
      const next = Math.hypot(step.pos[0] - o.x, step.pos[1] - o.y);
      return next < gap && next < now;
    });
    if (closer) {
      s.fleeing = false;
      s.wait = 0.2 + rng() * 0.6;
      [s.tx, s.ty] = pick();
      return s;
    }
  }
  [s.x, s.y] = step.pos;
  if (step.arrived) {
    s.fleeing = false;
    s.wait = 1 + rng() * 2.5;
    [s.tx, s.ty] = pick();
  }
  return s;
}

// ── 小龍的窩：午睡 ──

/**
 * 午睡的狀態：小龍玩家站在窩裡不動滿 seconds 秒就睡著；睡著之後一動就醒（醒來那一下 event = 'wake'）。
 * @param {{ still: number, napping: boolean }} s
 * @param {{ dragon: boolean, inNest: boolean, moving: boolean, busy: boolean, dt: number, seconds?: number }} info
 * @returns {{ state: { still: number, napping: boolean }, event: 'sleep' | 'wake' | null }}
 */
export function napStep(s, { dragon, inNest, moving, busy, dt, seconds = 3 }) {
  if (s.napping) {
    if (moving || !inNest || !dragon) return { state: { still: 0, napping: false }, event: 'wake' };
    return { state: s, event: null };
  }
  if (!dragon || !inNest || moving || busy) return { state: { still: 0, napping: false }, event: null };
  const still = s.still + dt;
  if (still >= seconds) return { state: { still, napping: true }, event: 'sleep' };
  return { state: { still, napping: false }, event: null };
}

/** 點在長方形裡。 @param {Vec} pt @param {Rect} rect */
export function inZone(pt, rect) {
  return inRectInclusive(pt, rect);
}

// 可重現的亂數搬到 geom.js 了；這裡轉出去，features/devroom.js 與測試照舊從 R.seededRng 拿。
export { seededRng };

// ── 木箱：落選角色一隻一隻跳出來（Task FX7a） ──

/** 洗牌（不改原陣列）。 @template T @param {T[]} list @param {() => number} rng @returns {T[]} */
export function shuffle(list, rng) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(rng() * (i + 1)));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * 存檔裡的木箱狀態整理過：順序只留卡池裡有的（不重複）、出來過的只留卡池裡有的。
 * @param {{ order?: unknown, seen?: unknown } | null | undefined} raw @param {string[]} ids 卡池
 */
export function crateState(raw, ids) {
  const pool = new Set(ids);
  const keep = (/** @type {unknown} */ v) => (Array.isArray(v) ? [...new Set(v.filter((id) => typeof id === 'string' && pool.has(id)))] : []);
  return { order: keep(raw?.order), seen: keep(raw?.seen) };
}

/**
 * 打開木箱一次：照洗好的順序跳出下一隻還沒出來過的（第一次打開時洗牌；卡池後來多了新的，洗一洗接在後面）。
 * 全部都出來過之後，隨便一隻出來打招呼（fresh: false）。
 * @param {{ order?: string[], seen?: string[] } | null | undefined} raw @param {string[]} ids @param {() => number} rng @param {string[]} [drawable]
 * @returns {{ id: string | null, fresh: boolean, state: { order: string[], seen: string[] } }}
 */
export function crateDraw(raw, ids, rng, drawable = ids) {
  const state = crateState(raw, ids);
  // drawable：箱子裡跳得出來的（房間裡擺著的落選展品不從箱子跳出來，只在調查時記成「出來過」；Task FX13）
  const can = new Set(drawable);
  const pool = ids.filter((id) => can.has(id));
  if (!pool.length) return { id: null, fresh: false, state };
  const known = new Set(state.order);
  const order = [...state.order, ...shuffle(pool.filter((id) => !known.has(id)), rng)];
  const next = order.find((id) => can.has(id) && !state.seen.includes(id));
  if (next) return { id: next, fresh: true, state: { order, seen: [...state.seen, next] } };
  const id = pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
  return { id, fresh: false, state: { order, seen: state.seen } };
}

/**
 * 在房間裡調查了一件落選展品（資料推車、無人機）：記成落選名冊裡「出來過」。
 * @param {{ order?: unknown, seen?: unknown } | null | undefined} raw @param {string[]} ids @param {string} id
 */
export function crateSee(raw, ids, id) {
  const state = crateState(raw, ids);
  if (!ids.includes(id) || state.seen.includes(id)) return state;
  return { order: state.order, seen: [...state.seen, id] };
}

/** 還有幾隻在箱子裡。 @param {{ seen: string[] }} state @param {string[]} ids */
export function crateLeft(state, ids) {
  const seen = new Set(state.seen);
  return ids.filter((id) => !seen.has(id)).length;
}

/** 這次跳出來的是哪一張圖（一張卡有好幾張圖時隨便挑一張）。 @param {{ img?: string | null, imgs?: string[] }} reject @param {() => number} rng */
export function popImage(reject, rng) {
  const list = reject.imgs?.length ? reject.imgs : [reject.img].filter(Boolean);
  if (!list.length) return null;
  return /** @type {string} */ (list[Math.min(list.length - 1, Math.floor(rng() * list.length))]);
}

/** 木箱動畫的分段（毫秒）。 */
export const CRATE_MS = /** @type {const} */ ({ frames: 320, lift: 420, pop: 720, walk: 1320, talk: 2820, back: 3420, hop: 3720, close: 4120, reduced: 1800 });
const CRATE_LIFT = 5;
const CRATE_LAND = 30;
const CRATE_WALK = 20;
const CRATE_MOUTH = 8;
const CRATE_JUMP = 12;

/**
 * 木箱動畫這一刻的樣子。箱子：frame 是開箱圖的第幾格（0..4）、lift 是程式再把蓋子抬高幾 px、glow 是箱口的光（0..1）。
 * 角色：相對箱口正下方地面的位置（dx 往右、dy 往下為正）、要不要藏在箱子前板後面（inside）、走路中（walking）、朝左（back）。
 * 從箱子裡（箱口下面 8 px）往上跳 12 px；落地後往右走兩步（20 px），頭上一句話，再走回來跳進箱子、蓋子蓋上。
 * 減少動態效果：箱子開著、角色站在旁邊、一句話，時間到直接結束，沒有任何移動。
 * @param {number} t 從打開算起的毫秒 @param {boolean} reduced
 */
export function crateTimeline(t, reduced) {
  const M = CRATE_MS;
  const clamp01 = (/** @type {number} */ v) => Math.max(0, Math.min(1, v));
  /** @type {{ phase: string, frame: number, lift: number, glow: number, char: { dx: number, dy: number, inside: boolean, walking: boolean, back: boolean } | null, bubble: boolean, done: boolean }} */
  const out = { phase: 'open', frame: 0, lift: 0, glow: 0, char: null, bubble: false, done: false };
  if (reduced) {
    if (t >= M.reduced) return { ...out, phase: 'done', done: true };
    return { ...out, phase: 'talk', frame: 4, glow: 0.6, char: { dx: CRATE_LAND, dy: 0, inside: false, walking: false, back: false }, bubble: true };
  }
  if (t >= M.close) return { ...out, phase: 'done', done: true };
  // 箱子：開（0 → 4 格，再抬高蓋子）……關（放下蓋子，4 → 0 格）
  if (t < M.frames) out.frame = Math.min(4, Math.floor((t / M.frames) * 5));
  else if (t < M.hop) out.frame = 4;
  else {
    const p = (t - M.hop) / (M.close - M.hop);
    out.frame = p < 0.4 ? 4 : Math.max(0, 4 - Math.floor(((p - 0.4) / 0.6) * 5));
  }
  if (t >= M.frames && t < M.hop) out.lift = Math.round(CRATE_LIFT * clamp01((t - M.frames) / (M.lift - M.frames)));
  else if (t >= M.hop) out.lift = Math.round(CRATE_LIFT * (1 - clamp01((t - M.hop) / ((M.close - M.hop) * 0.4))));
  out.glow = t < M.frames ? t / M.frames * 0.5 : t < M.hop ? 0.5 + 0.5 * clamp01((t - M.frames) / (M.lift - M.frames)) : Math.max(0, 1 - (t - M.hop) / (M.close - M.hop));
  // 角色
  /** @param {number} p */
  const arc = (p) => CRATE_MOUTH * (1 - p) - CRATE_JUMP * 4 * p * (1 - p);
  if (t < M.lift) out.phase = 'open';
  else if (t < M.pop) {
    const p = (t - M.lift) / (M.pop - M.lift);
    out.phase = 'pop';
    out.char = { dx: CRATE_LAND * p, dy: arc(p), inside: p < 0.3, walking: false, back: false };
  } else if (t < M.walk) {
    const p = (t - M.pop) / (M.walk - M.pop);
    out.phase = 'walk';
    out.char = { dx: CRATE_LAND + CRATE_WALK * p, dy: 0, inside: false, walking: true, back: false };
  } else if (t < M.talk) {
    out.phase = 'talk';
    out.char = { dx: CRATE_LAND + CRATE_WALK, dy: 0, inside: false, walking: false, back: false };
    out.bubble = true;
  } else if (t < M.back) {
    const p = (t - M.talk) / (M.back - M.talk);
    out.phase = 'back';
    out.char = { dx: CRATE_LAND + CRATE_WALK * (1 - p), dy: 0, inside: false, walking: true, back: true };
  } else if (t < M.hop) {
    const p = (t - M.back) / (M.hop - M.back);
    out.phase = 'hop';
    out.char = { dx: CRATE_LAND * (1 - p), dy: arc(1 - p), inside: p > 0.7, walking: false, back: true };
  } else out.phase = 'close';
  return out;
}

// ── 房間裡走來走去的小龍（只有不是小龍的玩家看得到，Task FX7a） ──

/** 小龍會去的地方：房間中間的幾個點，和窩（在窩裡睡覺）。 */
export const EFINA_SPOTS = /** @type {Vec[]} */ ([[300, 232], [210, 252], [380, 268], [160, 262], [300, 276]]);
export const EFINA_NEST = /** @type {Vec} */ ([580, 300]);
/** 窩跟房間中間的交界：進出窩都先經過這一點（直線走會切過窩左下角那塊亮晶晶）。 */
export const EFINA_GATE = /** @type {Vec} */ ([540, 280]);
const GATE_X = 530;

/**
 * 一開始的小龍：減少動態效果時直接在窩裡睡；不然從房間中間開始晃。
 * @param {() => number} rng @param {boolean} reduced
 */
export function efinaStart(rng, reduced) {
  if (reduced) return { x: EFINA_NEST[0], y: EFINA_NEST[1], tx: EFINA_NEST[0], ty: EFINA_NEST[1], wait: Infinity, mode: /** @type {'walk' | 'idle' | 'sleep'} */ ('sleep'), right: false, spot: -1, gated: /** @type {boolean | undefined} */ (undefined) };
  const spot = Math.min(EFINA_SPOTS.length - 1, Math.floor(rng() * EFINA_SPOTS.length));
  const [x, y] = EFINA_SPOTS[spot];
  return { x, y, tx: x, ty: y, wait: 1 + rng() * 2, mode: /** @type {'walk' | 'idle' | 'sleep'} */ ('idle'), right: false, spot, gated: /** @type {boolean | undefined} */ (undefined) };
}

/**
 * 小龍這一幀怎麼動：在幾個點之間走來走去，停一下（idle）再走；偶爾回窩睡一陣子（sleep），睡醒再出來。
 * talking 時停在原地。減少動態效果時一直在窩裡睡。state 會被改掉並回傳。
 * @param {ReturnType<typeof efinaStart>} s
 * @param {{ dt: number, rng: () => number, reduced: boolean, talking?: boolean, speed?: number }} opts
 */
export function efinaStep(s, { dt, rng, reduced, talking = false, speed = 24 }) {
  if (reduced) {
    Object.assign(s, { x: EFINA_NEST[0], y: EFINA_NEST[1], tx: EFINA_NEST[0], ty: EFINA_NEST[1], mode: 'sleep', wait: Infinity, spot: -1, gated: undefined });
    return s;
  }
  if (talking) return s;
  if (s.mode !== 'walk') {
    s.wait -= dt;
    if (s.wait > 0) return s;
    // 下一個目標：剛睡醒或 3/4 的機會去另一個點，1/4 回窩
    const toNest = s.mode !== 'sleep' && rng() < 0.25;
    if (toNest) {
      [s.tx, s.ty] = EFINA_NEST;
      s.spot = -1;
    } else {
      let next = Math.min(EFINA_SPOTS.length - 1, Math.floor(rng() * EFINA_SPOTS.length));
      if (next === s.spot) next = (next + 1) % EFINA_SPOTS.length;
      s.spot = next;
      [s.tx, s.ty] = EFINA_SPOTS[next];
    }
    s.mode = 'walk';
    s.gated = undefined;
  }
  // 窩在右下角：從房間中間進出窩，先走到窩口（進、出兩個方向都一樣）。
  // 窩口在分界線 GATE_X 的右邊，所以不能只看「現在在哪一邊」：出窩時走到窩口、一往目標走就又被判成還沒過窩口，會在窩口來回（FX25）。
  // 改成記下「這一趟已經過窩口」（gated）：開始走時，起點、終點同一邊就當作不用過；不同邊就要先到窩口；到目標或開始下一趟時重算。
  s.gated ??= (s.x < GATE_X) === (s.tx < GATE_X);
  const crossing = !s.gated;
  const aim = crossing ? EFINA_GATE : /** @type {Vec} */ ([s.tx, s.ty]);
  if (Math.abs(aim[0] - s.x) > 0.5) s.right = aim[0] > s.x;
  const step = stepTo([s.x, s.y], aim, speed * dt);
  [s.x, s.y] = step.pos;
  if (step.arrived && crossing) {
    s.gated = true;
    return s;
  }
  if (step.arrived) {
    s.gated = undefined;
    const home = s.spot === -1;
    s.mode = home ? 'sleep' : 'idle';
    s.wait = home ? 8 + rng() * 6 : 2 + rng() * 3;
  }
  return s;
}
