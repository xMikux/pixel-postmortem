// @ts-check
// 走地圖過場的規則（純函式，不碰 DOM）：什麼時候播、播多久、跳過、地圖怎麼排、鏡頭在哪。
// 畫面與接線在 features/travelmap.js。從 zeabur-rpg 的 public/js/travel.js 搬來，改成單人：
// 路線是「大廳 → flow → 尾聲站點」，走的是玩家自己的角色，隨時可以跳過。
/** @import { Content } from '../../../types/ctx' */
import { flowEntry, offFlowUnlocked, roomSolved, roomUnlocked } from './progress.js';

/** 「去過這一站」的旗標，放在 game.inspected（存檔的 inspected）。 */
export const SEEN_PREFIX = 'travelmap/';
/** @param {string} room */
export const seenKey = (room) => `${SEEN_PREFIX}${room}`;

/** 不在 flow 裡的起點（大廳）算哪一章。 */
export const PROLOGUE = 'prologue';

/**
 * 預設的時間（毫秒），content.travelmap 可以蓋掉。
 * full：完整過場；quick：很短的版本。walkMs 是走一站的時間，每多一站加 hopMs，最多 maxWalkMs。
 */
export const DEFAULT_CONFIG = {
  farHops: 2,
  /** 同一章的隔壁房間第一次去時播什麼：'quick'（很短的版本）或 'fade'（只淡出淡入） */
  minorFirst: 'quick',
  skipGuardMs: 300,
  pulseMs: 700,
  full: { fadeMs: 250, walkFrom: 400, walkMs: 1800, hopMs: 350, maxWalkMs: 2800, holdMs: 2000 },
  quick: { fadeMs: 200, walkFrom: 250, walkMs: 900, hopMs: 150, maxWalkMs: 1400, holdMs: 1100 },
  /** 減少動態效果時的靜止地圖卡：停多久（原本播完整版的停 fullMs、播很短的停 quickMs），淡入淡出只改透明度 */
  still: { fadeMs: 120, fullMs: 3600, quickMs: 2400 },
  /** 站名下面的一行字：房間 → i18n key */
  lines: /** @type {Record<string, string>} */ ({}),
  /** 站名下面的備註：房間 → i18n key，或 { text, card }（拿到那張證據卡之後才寫出來） */
  notes: {},
};

/** @param {Content} content */
export function travelConfig(content) {
  const custom = /** @type {Partial<NonNullable<Content['travelmap']>>} */ (content?.travelmap ?? {});
  return {
    ...DEFAULT_CONFIG,
    ...custom,
    full: { ...DEFAULT_CONFIG.full, ...custom.full },
    quick: { ...DEFAULT_CONFIG.quick, ...custom.quick },
    still: { ...DEFAULT_CONFIG.still, ...custom.still },
  };
}

/**
 * 這一站站名下面的備註（i18n key），沒有就回傳 ''。
 * 備註可以綁一張證據卡：還沒拿到那張卡就不寫，免得玩家看到一句沒頭沒尾的話。
 * @param {{ notes?: Record<string, string | { text: string, card?: string }> }} config @param {string} room
 * @param {Iterable<string>} [cards] 手上的證據卡
 */
export function stationNote(config, room, cards = []) {
  const note = config?.notes?.[room];
  if (!note) return '';
  if (typeof note === 'string') return note;
  if (note.card && !new Set(cards).has(note.card)) return '';
  return note.text ?? '';
}

// ── 路線與播放規則 ──

/** 地圖上的站依序是起點、主線與額外站點。 @param {Content} content @returns {string[]} */
export function routeOf(content) {
  const rooms = [content?.start?.scene, ...(content?.flow ?? []).map((entry) => entry.room),
    ...Object.keys(content.travelmap?.extraStations ?? {})];
  return [...new Set(rooms.filter((room) => typeof room === 'string' && content.scenes?.[room]))];
}

/** 這一站屬於哪一章（地圖用的分組 id）。 @param {Content} content @param {string} room */
export function chapterOf(content, room) {
  return flowEntry(content, room)?.chapter ?? content.travelmap?.extraStations?.[room] ?? PROLOGUE;
}

/**
 * 去過的站：有旗標、是起點、是現在這一間，或這間房間的證據卡已經收齊（這個功能上線前的舊存檔）。
 * @param {Content} content @param {{ inspected?: Iterable<string>, cards?: Iterable<string>, here?: string }} state
 * @returns {Set<string>}
 */
export function visitedStations(content, { inspected = [], cards = [], here } = {}) {
  const flags = new Set(inspected);
  const have = [...cards];
  const route = routeOf(content);
  return new Set(route.filter((room, index) => index === 0 || room === here || flags.has(seenKey(room)) || flags.has(`visited/${room}`)
    || (flowEntry(content, room) && roomSolved(content, have, room))));
}

/**
 * 這次換場景要怎麼過場。
 *
 * |                              | 第一次到那一站 | 去過了 |
 * |------------------------------|----------------|--------|
 * | 跨章節，或一次跳兩站以上     | full           | quick  |
 * | 同一章的隔壁房間             | quick（可在內容檔用 minorFirst 改成 fade） | fade |
 *
 * 起點或終點不在路線上、原地不動：一律 fade（核心原本的淡出淡入）。
 * 使用者要減少動態效果：什麼時候播照同一張表，但 still 是 true，播的是不會動的地圖卡（見 stillTimeline）。
 * @param {Content} content @param {string} from @param {string} to
 * @param {{ reduced?: boolean, visited?: Iterable<string> }} [opts]
 * @returns {{ mode: 'fade' | 'quick' | 'full', still: boolean, fromIndex: number, toIndex: number, hops: number, crossChapter: boolean, first: boolean }}
 */
export function travelPlan(content, from, to, opts = {}) {
  const route = routeOf(content);
  const fromIndex = route.indexOf(from);
  const toIndex = route.indexOf(to);
  const hops = fromIndex < 0 || toIndex < 0 ? 0 : Math.abs(toIndex - fromIndex);
  const crossChapter = hops > 0 && chapterOf(content, from) !== chapterOf(content, to);
  const first = hops > 0 && !new Set(opts.visited ?? []).has(to);
  const base = { fromIndex, toIndex, hops, crossChapter, first };
  if (hops === 0) return { mode: 'fade', still: false, ...base };
  const config = travelConfig(content);
  const major = crossChapter || hops >= config.farHops;
  /** @type {'fade' | 'quick' | 'full'} */
  const mode = major ? (first ? 'full' : 'quick') : (first && config.minorFirst === 'quick' ? 'quick' : 'fade');
  return { mode, still: Boolean(opts.reduced) && mode !== 'fade', ...base };
}

// ── 時間軸與跳過 ──

/**
 * 過場的時間點（從開始算的毫秒）：蓋上地圖 → 走 → 抵達（這時換場景）→ 停一下讓人看字 → 淡出。
 * @param {'quick' | 'full'} mode @param {number} hops 走幾站 @param {ReturnType<typeof travelConfig>} [config]
 */
export function travelTimeline(mode, hops, config = DEFAULT_CONFIG) {
  const step = config[mode] ?? config.full;
  const walkMs = Math.min(step.maxWalkMs, step.walkMs + Math.max(0, hops - 1) * step.hopMs);
  const arriveAt = step.walkFrom + walkMs;
  const holdUntil = arriveAt + step.holdMs;
  return {
    mode,
    still: false,
    fadeMs: step.fadeMs,
    walkFrom: step.walkFrom,
    walkMs,
    arriveAt,
    holdUntil,
    total: holdUntil + step.fadeMs,
    pulseMs: config.pulseMs,
    // 地圖完全蓋住畫面之前不能跳過，免得換場景被看到；也擋掉進門那一下的連點
    skipGuardMs: Math.max(config.skipGuardMs, step.fadeMs),
  };
}

/**
 * 減少動態效果用的時間點：地圖卡淡入（只改透明度）→ 蓋滿時換場景 → 停著給人看 → 淡出。
 * 沒有「走」這一段：角色一開始就站在目的地，鏡頭不動。跟 travelTimeline 同一個形狀，createRun 可以直接用。
 * @param {'quick' | 'full'} mode @param {ReturnType<typeof travelConfig>} [config]
 */
export function stillTimeline(mode, config = DEFAULT_CONFIG) {
  const step = config.still ?? DEFAULT_CONFIG.still;
  const holdUntil = step.fadeMs + (mode === 'full' ? step.fullMs : step.quickMs);
  return {
    mode,
    still: true,
    fadeMs: step.fadeMs,
    walkFrom: step.fadeMs,
    walkMs: 0,
    arriveAt: step.fadeMs,
    holdUntil,
    total: holdUntil + step.fadeMs,
    pulseMs: 0,
    skipGuardMs: Math.max(config.skipGuardMs, step.fadeMs),
  };
}

/** 只按這些鍵不算「按任意鍵」（修飾鍵、切換焦點、瀏覽器自己的功能鍵）。 */
const NOT_CONTINUE = /^(Shift|Control|Alt|Meta|OS|CapsLock|NumLock|ScrollLock|ContextMenu|Tab|F\d{1,2}|Audio.*|Media.*|Browser.*|Launch.*|PrintScreen|Pause|Unidentified|Dead|Process)/;

/**
 * 靜止的地圖卡「按任意鍵繼續」：這一下鍵盤算不算。按住不放的重複、瀏覽器快速鍵（Ctrl／⌘／Alt 加別的鍵）、
 * 修飾鍵、Tab、F1 到 F12 都不算，也不攔下來。
 * @param {{ key?: string, repeat?: boolean, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean }} event
 */
export function continueKey(event) {
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return false;
  return Boolean(event.key) && !NOT_CONTINUE.test(String(event.key));
}

/** @param {number} t 0..1 */
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
/** @param {number} value */
const clamp01 = (value) => Math.max(0, Math.min(1, value));

/**
 * 某一刻的畫面狀態。
 * @param {ReturnType<typeof travelTimeline>} timeline @param {number} elapsed 從開始算的毫秒
 * @returns {{ p: number, arrived: boolean, since: number, alpha: number, progress: number, done: boolean }}
 *   p：走了多少（0..1，緩進緩出）；since：抵達後過了多久；alpha：整張地圖的不透明度；progress：整段過場的進度
 */
export function travelFrame(timeline, elapsed) {
  // 靜止的地圖卡：角色從頭到尾都站在目的地
  const p = timeline.still ? 1 : easeInOut(clamp01((elapsed - timeline.walkFrom) / timeline.walkMs));
  const fadeIn = timeline.fadeMs > 0 ? clamp01(elapsed / timeline.fadeMs) : 1;
  const fadeOut = timeline.fadeMs > 0 ? clamp01((timeline.total - elapsed) / timeline.fadeMs) : 1;
  return {
    p,
    arrived: elapsed >= timeline.arriveAt,
    since: elapsed - timeline.arriveAt,
    alpha: Math.min(fadeIn, fadeOut),
    progress: clamp01(elapsed / timeline.holdUntil),
    done: elapsed >= timeline.total,
  };
}

/**
 * 跑一次過場：抵達時呼叫一次 swap（真正換場景）；skip 會馬上 swap，直接跳到最後的淡出。
 * 時間從外面傳進來（elapsed），所以不用計時器就能測。
 * @param {ReturnType<typeof travelTimeline>} timeline @param {() => void} swap
 */
export function createRun(timeline, swap) {
  let shift = 0;
  let swapped = false;
  let skipped = false;
  const swapOnce = () => {
    if (swapped) return;
    swapped = true;
    swap();
  };
  return {
    get swapped() { return swapped; },
    get skipped() { return skipped; },
    /** @param {number} elapsed */
    frame(elapsed) {
      const frame = travelFrame(timeline, elapsed + shift);
      if (frame.arrived) swapOnce();
      return skipped ? { ...frame, p: 1, arrived: true } : frame;
    },
    /** 回傳有沒有真的跳過（太早按、已經跳過都不算）。 @param {number} elapsed */
    skip(elapsed) {
      if (skipped || elapsed < timeline.skipGuardMs) return false;
      skipped = true;
      shift = Math.max(0, timeline.holdUntil - elapsed);
      swapOnce();
      return true;
    },
  };
}

// ── 地圖怎麼排 ──

/** 寬度不到這麼多地圖像素（直式手機）就把路線排成直的。 */
export const COLUMN_BELOW = 300;
/** 每段路線取幾個點。 */
export const LINK_SAMPLES = 24;

const ROWS = { marginX: 64, minStep: 96, maxStep: 120, maxCols: 6, top: 60, rowStep: 84, bottom: 52, sway: 6, bulge: 56, turnShift: 14 };
const COLUMN = { x: 30, sway: 12, top: 56, step: 72, bottom: 48, labelDx: 36, right: 6 };

/**
 * 一個地圖像素佔幾個 CSS px：跟場景一樣取整數倍率，最小 2（1920×1080 是 3，手機是 2）。
 * @param {number} cssW @param {number} cssH @param {{ w: number, h: number }} world
 */
export function mapScale(cssW, cssH, world) {
  return Math.max(2, Math.floor(Math.min(cssW / world.w, cssH / world.h)));
}

/**
 * 每一站在地圖上的位置（地圖像素）。
 * - 寬螢幕（rows）：橫的一排一排走，到底就折回來（蛇行），一排最多 6 站，整張地圖通常看得完。
 * - 窄螢幕（column）：路線排成直的，由上往下，站名寫在右邊，鏡頭跟著角色。
 * links[i] 是第 i 站到第 i+1 站那段曲線的兩個控制點；站名寫在 (x + label.dx + shifts[i], y + label.dy)。
 * @param {number} count 幾站 @param {number} viewW 看得到的寬度（地圖像素）
 */
export function routeLayout(count, viewW) {
  const n = Math.max(1, Math.floor(count));
  return viewW < COLUMN_BELOW ? columnLayout(n, viewW) : rowsLayout(n, viewW);
}

/** 窄螢幕：路線排成直的。 @param {number} n 幾站（至少 1） @param {number} viewW */
function columnLayout(n, viewW) {
  const c = COLUMN;
  /** @type {[number, number][]} */
  const points = [];
  /** @type {[[number, number], [number, number]][]} */
  const links = [];
  for (let i = 0; i < n; i++) points.push([c.x + (i % 2 ? c.sway : 0), c.top + i * c.step]);
  for (let i = 0; i + 1 < n; i++) {
    const [a, b] = [points[i], points[i + 1]];
    const dy = (b[1] - a[1]) / 2;
    links.push([[a[0], a[1] + dy], [b[0], b[1] - dy]]);
  }
  return {
    mode: /** @type {'column' | 'rows'} */ ('column'), points, links, cols: 1, rows: n,
    w: viewW, h: c.top + (n - 1) * c.step + c.bottom,
    label: { dx: c.labelDx, dy: 0, w: Math.max(60, Math.floor(viewW - c.x - c.labelDx - c.right)) },
    // 站左右錯開，站名還是對齊同一條線
    shifts: points.map((_, i) => (i % 2 ? -c.sway : 0)),
  };
}

/**
 * 寬螢幕的第 i 站：位置與站名往旁邊挪多少。
 * 折返處的兩站：路線從外側繞過去，站名往內側挪一點才不會被線壓到。
 * @param {number} i @param {number} n @param {number} cols @param {number} x0 @param {number} stepX
 * @returns {{ point: [number, number], shift: number }}
 */
function rowStation(i, n, cols, x0, stepX) {
  const r = ROWS;
  const row = Math.floor(i / cols);
  const j = i % cols;
  const col = row % 2 ? cols - 1 - j : j;
  const point = /** @type {[number, number]} */ ([Math.round(x0 + col * stepX), r.top + row * r.rowStep + (j % 2 ? r.sway : -r.sway)]);
  const turnBelow = j === cols - 1 && i + 1 < n;
  const turnAbove = j === 0 && row > 0;
  if (cols <= 1 || !(turnBelow || turnAbove)) return { point, shift: 0 };
  const rightSide = turnBelow ? row % 2 === 0 : row % 2 === 1;
  return { point, shift: rightSide ? -r.turnShift : r.turnShift };
}

/** 寬螢幕：橫的一排一排走，到底就折回來。 @param {number} n 幾站（至少 1） @param {number} viewW */
function rowsLayout(n, viewW) {
  const r = ROWS;
  const fit = Math.floor((viewW - 2 * r.marginX) / r.minStep) + 1;
  const cols = Math.max(1, Math.min(n, r.maxCols, Math.max(2, fit)));
  const stepX = cols > 1 ? Math.min(r.maxStep, (viewW - 2 * r.marginX) / (cols - 1)) : 0;
  const x0 = (viewW - stepX * (cols - 1)) / 2;
  const rowCount = Math.ceil(n / cols);
  /** @type {[number, number][]} */
  const points = [];
  /** @type {number[]} */
  const shifts = [];
  for (let i = 0; i < n; i++) {
    const { point, shift } = rowStation(i, n, cols, x0, stepX);
    points.push(point);
    shifts.push(shift);
  }
  /** @type {[[number, number], [number, number]][]} */
  const links = [];
  for (let i = 0; i + 1 < n; i++) {
    const [a, b] = [points[i], points[i + 1]];
    if ((i + 1) % cols === 0) {
      // 折到下一排：往外鼓出去再繞回來
      const out = Math.floor(i / cols) % 2 ? -r.bulge : r.bulge;
      links.push([[a[0] + out, a[1]], [b[0] + out, b[1]]]);
    } else {
      const dx = (b[0] - a[0]) / 2;
      links.push([[a[0] + dx, a[1]], [b[0] - dx, b[1]]]);
    }
  }
  return {
    mode: /** @type {'column' | 'rows'} */ ('rows'), points, links, cols, rows: rowCount,
    w: viewW, h: r.top + (rowCount - 1) * r.rowStep + r.bottom,
    label: { dx: 0, dy: 12, w: stepX > 0 ? Math.max(60, Math.floor(stepX - 6)) : 120 },
    shifts,
  };
}

/**
 * 整條路線的折線，與每一站在線上的距離。at(s) 回傳線上 s 像素處的點。
 * @param {ReturnType<typeof routeLayout>} layout
 */
export function routeTrack(layout) {
  /** @type {[number, number][]} */
  const points = [layout.points[0]];
  const nodeIndex = [0];
  layout.links.forEach(([c1, c2], i) => {
    const [a, b] = [layout.points[i], layout.points[i + 1]];
    for (let k = 1; k <= LINK_SAMPLES; k++) {
      const t = k / LINK_SAMPLES;
      const u = 1 - t;
      points.push([
        u ** 3 * a[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t ** 3 * b[0],
        u ** 3 * a[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t ** 3 * b[1],
      ]);
    }
    nodeIndex.push(points.length - 1);
  });
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    lengths.push(lengths[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  }
  const total = lengths[lengths.length - 1];
  return {
    points,
    lengths,
    total,
    nodeAt: nodeIndex.map((index) => lengths[index]),
    /** @param {number} s @returns {[number, number]} */
    at(s) {
      if (s <= 0 || points.length === 1) return points[0];
      if (s >= total) return points[points.length - 1];
      let lo = 1;
      let hi = points.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (lengths[mid] >= s) hi = mid;
        else lo = mid + 1;
      }
      const t = (s - lengths[lo - 1]) / ((lengths[lo] - lengths[lo - 1]) || 1);
      return [points[lo - 1][0] + (points[lo][0] - points[lo - 1][0]) * t, points[lo - 1][1] + (points[lo][1] - points[lo - 1][1]) * t];
    },
  };
}

/**
 * 角色走到哪：線上的距離與位置。
 * @param {ReturnType<typeof routeTrack>} track @param {number} fromIndex @param {number} toIndex @param {number} p 0..1
 */
export function walkerAt(track, fromIndex, toIndex, p) {
  const from = track.nodeAt[fromIndex] ?? 0;
  const to = track.nodeAt[toIndex] ?? from;
  const s = from + (to - from) * p;
  return { s, from, to, point: track.at(s) };
}

/**
 * 鏡頭左上角（地圖像素）。地圖比看得到的範圍小就置中；比較大就跟著 focus，夾在地圖範圍內。
 * top、bottom 是被上方標題與下方名牌蓋住的高度，鏡頭把 focus 放在沒被蓋住的那一塊中間。
 * @param {[number, number]} focus @param {{ w: number, h: number }} map
 * @param {{ w: number, h: number, top?: number, bottom?: number }} view
 */
export function mapCamera(focus, map, view) {
  const top = view.top ?? 0;
  const freeH = Math.max(1, view.h - top - (view.bottom ?? 0));
  const camX = map.w <= view.w ? (map.w - view.w) / 2 : Math.max(0, Math.min(focus[0] - view.w / 2, map.w - view.w));
  const camY = map.h <= freeH
    ? (map.h - freeH) / 2 - top
    : Math.max(0, Math.min(focus[1] - freeH / 2, map.h - freeH)) - top;
  return { camX, camY };
}

/** 靜止的地圖卡：站離看得到的範圍邊緣至少這麼遠（地圖像素），角色與站名才不會被切掉。 */
export const STILL_MARGIN = 44;

/**
 * 靜止的地圖卡鏡頭要看哪裡（之後不再移動）：起點與終點都放得進畫面就看兩站的中間；
 * 放不下（手機上一次跳很多站）就靠近終點，終點一定看得到，路線往起點的方向延伸出畫面。
 * @param {[number, number]} from @param {[number, number]} to
 * @param {{ w: number, h: number, top?: number, bottom?: number }} view
 * @returns {[number, number]}
 */
export function stillFocus(from, to, view) {
  const freeH = Math.max(1, view.h - (view.top ?? 0) - (view.bottom ?? 0));
  /** @param {number} a @param {number} b @param {number} size */
  const axis = (a, b, size) => {
    const reach = Math.max(0, size / 2 - STILL_MARGIN);
    return Math.abs(a - b) / 2 <= reach ? (a + b) / 2 : b + Math.sign(a - b) * reach;
  };
  return [axis(from[0], to[0], view.w), axis(from[1], to[1], freeH)];
}

/**
 * 每一站的狀態（畫地圖用）。
 * @param {Content} content @param {{ visited: Iterable<string>, cards?: Iterable<string>, to?: string }} state
 * @returns {{ room: string, chapter: string, chapterStart: boolean, visited: boolean, open: boolean, target: boolean }[]}
 */
export function stationStates(content, { visited, cards = [], to }) {
  const seen = new Set(visited);
  const have = [...cards];
  return routeOf(content).map((room, index, route) => {
    const chapter = chapterOf(content, room);
    const unlocked = content.travelmap?.extraStations?.[room]
      ? offFlowUnlocked(content, have, room) : roomUnlocked(content, have, room);
    return {
      room,
      chapter,
      chapterStart: index === 0 || chapterOf(content, route[index - 1]) !== chapter,
      visited: seen.has(room),
      open: seen.has(room) || room === to || unlocked,
      target: room === to,
    };
  });
}
