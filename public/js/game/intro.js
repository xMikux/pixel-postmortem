// @ts-check
// 開場動畫的規則（純函式，不碰 DOM）：播哪一版、時間表、每一格要畫什麼、版面怎麼排、能不能跳過。
// 從 zeabur-rpg 的 public/js/intro.js 搬來改的：原版只有大螢幕 1920×1080 一種版面、由主持人的步驟觸發；
// 這裡改成單人版，橫式與直式各有一套構圖，時間從外面傳進來。畫圖在 intro-logo.js，接線在 features/intro.js。

/** @import { Content } from '../../../types/ctx' */
import { assetUrl } from '../engine/assets.js';
const clamp = (/** @type {number} */ value, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, value));
/** 往上移 n 個像素（n 是 0 時回傳 0，不是 -0）。 @param {number} n */
const up = (n) => (n > 0 ? -n : 0);

/** 開場一開始的這段時間不接受跳過：按「開始」的那一下（或按著 Enter 不放）不會順便把動畫跳掉。 */
export const SKIP_GRACE_MS = 250;
/** 跳過之後淡出的時間。 */
export const SKIP_FADE_MS = 200;

/**
 * 這次要播哪一版。
 * - 從頭開始：完整版（玩家剛選了「開始」，這是故事的第一幕）。
 * - 繼續：這次開網頁第一次進遊戲時播短版（順便告訴玩家上次停在哪），之後從選單回去就不播。
 * @param {{ fresh: boolean, played: boolean }} info played＝這次開網頁已經播過開場
 * @returns {'full' | 'short' | 'none'}
 */
export function introMode({ fresh, played }) {
  if (fresh) return 'full';
  return played ? 'none' : 'short';
}

/**
 * 「繼續」會回到哪個場景（跟 game.js 的 start 同一套判斷由呼叫的人傳進來的 unlocked 決定）。
 * @param {Pick<Content, 'scenes' | 'start'>} content @param {{ scene?: string | null } | null | undefined} save
 * @param {(id: string) => boolean} [unlocked]
 */
export function resumeScene(content, save, unlocked = (/** @type {string} */ _id) => true) {
  const id = save?.scene && content.scenes?.[save.scene] ? save.scene : content.start.scene;
  return unlocked(id) ? id : content.start.scene;
}

/**
 * 開場底下的背景圖：那個場景自己的背景（「繼續」時就是存檔所在的場景；從頭開始是大廳）。
 * 場景沒有背景時退回起點場景的背景，再沒有就用大廳。
 * @param {Content} content @param {string} sceneId
 */
export function introBackground(content, sceneId) {
  const bg = content.scenes?.[sceneId]?.bg ?? content.scenes?.[content.start?.scene]?.bg ?? 'room-lobby';
  return assetUrl(`/assets/rooms/${bg}.png`); // 房間背景在 public/assets/rooms/
}

/**
 * 開場播放時按鍵怎麼處理：
 * - 'pass'：不攔，交給瀏覽器（組合鍵如重新整理、Tab、功能鍵、單獨的修飾鍵）。
 * - 'ignore'：攔下來但什麼都不做（按住不放的重複；免得按著 Enter 開始遊戲時順便把動畫跳掉）。
 * - 'skip'：跳過。
 * @param {{ key?: string, repeat?: boolean, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean }} event
 * @returns {'pass' | 'ignore' | 'skip'}
 */
export function keyAction(event) {
  if (event.ctrlKey || event.metaKey || event.altKey) return 'pass';
  const key = event.key ?? '';
  if (key === '' || key === 'Unidentified' || key === 'Dead') return 'pass';
  if (key === 'Tab' || key === 'Shift' || key === 'Control' || key === 'Alt' || key === 'Meta' || key === 'CapsLock') return 'pass';
  if (/^F\d{1,2}$/.test(key)) return 'pass';
  return event.repeat ? 'ignore' : 'skip';
}

/** @param {number} elapsed 開場開始後過了幾 ms */
export function canSkip(elapsed) {
  return elapsed >= SKIP_GRACE_MS;
}

/**
 * 整層的不透明度：endAt 之前是 1，之後在 fadeMs 內淡到 0（fadeMs 是 0 就直接切掉）。
 * @param {number} elapsed @param {number} endAt @param {number} fadeMs
 */
export function layerOpacity(elapsed, endAt, fadeMs) {
  if (elapsed < endAt) return 1;
  return fadeMs > 0 ? clamp(1 - (elapsed - endAt) / fadeMs) : 0;
}

// ── 版面 ──

/**
 * 畫面分成「圖上的像素」：整個開場畫在一張 W×H 的小畫布上，再整數倍放大 px 倍。
 * 直式（高比寬多一成以上）：寬度大約 160～200 個圖上像素，手機 390、360 都是 2 倍。
 * 橫式：1920×1080 是 4 倍（480×270），筆電小視窗 2～3 倍，手機橫放 2 倍。平板直式（768×1024）3 倍。
 * @param {number} vw CSS px @param {number} vh CSS px
 */
export function introView(vw, vh) {
  const w = Math.max(1, Math.floor(vw));
  const h = Math.max(1, Math.floor(vh));
  /** @type {'tall' | 'wide'} */
  const variant = h >= w * 1.1 ? 'tall' : 'wide';
  let px = variant === 'tall' ? Math.floor(w / 160) : Math.floor(Math.min(w / 400, h / 180));
  px = clamp(px, 1, 8);
  // 很矮的直式視窗：退一級，讓圖上至少有 260 個像素高
  while (variant === 'tall' && px > 1 && h / px < 260) px--;
  return { variant, px, W: Math.ceil(w / px), H: Math.ceil(h / px) };
}

/** 大字的外框與厚度跟著放大倍率變。 @param {number} zoom */
export function titleStyle(zoom) {
  return { zoom, outline: zoom <= 2 ? zoom : zoom - 1, depth: zoom + 1 };
}

/** 小字（標籤、副標）的畫法：1 倍、1 px 外框。 */
export const SMALL_STYLE = { zoom: 1, outline: 1, depth: 1 };
/** 「調查開始」那一行：厚一點。 */
export const START_STYLE = { zoom: 1, outline: 1, depth: 2 };

/** 一塊字畫出來的大小。 @param {number} w 字本身的寬（1 倍） @param {number} h @param {{ zoom: number, outline: number, depth: number }} style */
export function styledSize(w, h, style) {
  return { w: w * style.zoom + style.outline * 2, h: h * style.zoom + style.outline * 2 + style.depth };
}

/** 舞台列（影子、碎片、角色）的高度：32 px 的圖加上跳起來的空間。 */
export const STAGE_H = 38;
const MAX_ZOOM = 6;

/**
 * 把各段由上到下排好。所有數字都是圖上的像素。
 * 大字的倍率：先看寬度（直式用掉 90% 的寬、橫式 62%），再看高度塞不塞得下，塞不下就縮；縮到 1 倍還不行就不畫舞台列。
 * @param {{ variant: 'tall' | 'wide', px: number, W: number, H: number }} view
 * @param {{ title: { w: number, h: number }[], tag: { w: number, h: number } | null, subtitle: { w: number, h: number }[],
 *   start: { w: number, h: number }[], stage?: boolean }} sizes 每一行字 1 倍時的寬高；title、subtitle、start 都是一行一個
 */
export function introLayout(view, sizes) {
  const { variant, W, H, px } = view;
  const tall = variant === 'tall';
  // 底部留給「跳過」提示（DOM 按鈕，約 56 CSS px）
  const reserve = Math.ceil(56 / px);
  const usable = H - reserve - 8;
  const widest = Math.max(1, ...sizes.title.map((line) => line.w));
  const wantStage = sizes.stage !== false;

  const measure = (/** @type {number} */ zoom, /** @type {boolean} */ withStage) => {
    const style = titleStyle(zoom);
    const titles = sizes.title.map((line) => styledSize(line.w, line.h, style));
    const tag = sizes.tag ? styledSize(sizes.tag.w, sizes.tag.h, SMALL_STYLE) : null;
    const subs = sizes.subtitle.map((line) => styledSize(line.w, line.h, SMALL_STYLE));
    const starts = sizes.start.map((line) => styledSize(line.w, line.h, START_STYLE));
    const fixed = (tag ? tag.h : 0) + titles.reduce((sum, t) => sum + t.h, 0) + subs.reduce((sum, s) => sum + s.h, 0)
      + (withStage ? STAGE_H : 0) + starts.reduce((sum, t) => sum + t.h, 0);
    return { style, titles, tag, subs, starts, fixed };
  };
  // 段落之間的間距以 u 為單位：標籤→大字 1u、大字各行之間 ½u、大字→副標 1u、副標→舞台 2u、舞台→開始 1u
  const gapUnits = (/** @type {ReturnType<typeof measure>} */ m, /** @type {boolean} */ withStage) => (m.tag ? 1 : 0) + (m.titles.length - 1) * 0.5 + (m.subs.length ? 1 : 0)
    + (withStage ? 2 : 0) + (m.starts.length ? 1 : 0);

  let zoom = clamp(Math.floor((W * (tall ? 0.9 : 0.62) - 2) / widest), 1, MAX_ZOOM);
  while (zoom > 1 && styledSize(widest, 1, titleStyle(zoom)).w > W * (tall ? 0.9 : 0.62)) zoom--;
  let stage = wantStage;
  let m = measure(zoom, stage);
  while (m.fixed + gapUnits(m, stage) * 3 > usable) {
    if (zoom > 1) zoom--;
    else if (stage) stage = false;
    else break;
    m = measure(zoom, stage);
  }
  const units = gapUnits(m, stage);
  const u = units > 0 ? clamp(Math.floor((usable - m.fixed) / (units + (tall ? 5 : 4))), 3, tall ? 14 : 9) : 0;
  const total = m.fixed + Math.round(units * u);
  // 直式放在視覺中心偏上，橫式接近正中
  let y = Math.max(4, Math.round((usable - total) * (tall ? 0.44 : 0.5)) + 4);
  const cx = (/** @type {number} */ w) => Math.round((W - w) / 2);
  const out = {
    variant, px, W, H, zoom, style: m.style, u,
    tag: /** @type {{ x: number, y: number, w: number, h: number } | null} */ (null),
    title: /** @type {{ x: number, y: number, w: number, h: number }[]} */ ([]),
    subtitle: /** @type {{ x: number, y: number, w: number, h: number }[]} */ ([]),
    stage: /** @type {null | { x0: number, x1: number, ground: number, hero: number, fragments: number[] }} */ (null),
    start: /** @type {{ x: number, y: number, w: number, h: number }[]} */ ([]),
    top: y, bottom: y,
  };
  if (m.tag) {
    out.tag = { x: cx(m.tag.w), y, ...m.tag };
    y += m.tag.h + u;
  }
  m.titles.forEach((t, i) => {
    out.title.push({ x: cx(t.w), y, ...t });
    y += t.h + (i < m.titles.length - 1 ? Math.round(u / 2) : 0);
  });
  if (m.subs.length) y += u;
  for (const s of m.subs) {
    out.subtitle.push({ x: cx(s.w), y, ...s });
    y += s.h;
  }
  if (stage) {
    y += u * 2;
    const width = Math.min(W - 16, tall ? 172 : 232);
    const x0 = Math.round((W - width) / 2);
    out.stage = {
      x0, x1: x0 + width, ground: y + STAGE_H - 3, hero: x0 + 18,
      fragments: [0.44, 0.67, 0.9].map((f) => Math.round(x0 + width * f)),
    };
    y += STAGE_H;
  }
  if (m.starts.length) y += u;
  for (const t of m.starts) {
    out.start.push({ x: cx(t.w), y, ...t });
    y += t.h;
  }
  out.bottom = y;
  return out;
}

/**
 * 把一句話折成幾行，每行不超過 maxWidth。有空白的語言在空白處斷，中文可以在任何字之間斷。
 * 折好之後再把各行寬度調得接近（不會出現最後一行只剩一兩個字）。
 * @param {string} text @param {number} maxWidth @param {(s: string) => number} width 量一段字的寬
 * @returns {string[]}
 */
export function wrapText(text, maxWidth, width) {
  const clean = String(text ?? '').trim();
  if (!clean) return [];
  if (width(clean) <= maxWidth) return [clean];
  const spaced = /\s/.test(clean);
  const units = spaced ? clean.split(/\s+/) : Array.from(clean);
  const join = spaced ? ' ' : '';
  const greedy = (/** @type {number} */ limit) => {
    const lines = [];
    let line = '';
    for (const unit of units) {
      const next = line ? line + join + unit : unit;
      if (line && width(next) > limit) {
        lines.push(line);
        line = unit;
      } else {
        line = next;
      }
    }
    if (line) lines.push(line);
    return lines;
  };
  let best = greedy(maxWidth);
  // 在行數不變的前提下把上限往下收，各行就會變得差不多寬
  for (let limit = maxWidth - 1; limit > maxWidth / 2; limit--) {
    const lines = greedy(limit);
    if (lines.length !== best.length || lines.some((line) => width(line) > maxWidth)) break;
    best = lines;
  }
  return best;
}

// ── 時間表 ──

const DROP_MS = 200;
const FADE_MS = 400;

/**
 * 完整版的時間表（ms，從開場開始算）。
 * 橫式：大字一行，字一個一個掉下來（每個隔 80ms，跟原版一樣）。
 * 直式：大字疊成兩行以上，第一行照 80ms 掉，停一拍，第二行每個字隔 110ms、比較重，每一行落地都震一下。
 * 之後：標籤、副標 → 影子跑過舞台、丟下三片碎片 → 角色追進來 → 「調查開始」閃一下 → 淡出。
 * 開場音樂 public/audio/original/intro-noir.wav 照 introTimeline([5,10])（PIXEL／POSTMORTEM）的時間點寫死：
 * 改這裡的時間、DROP_MS、FADE_MS 或標題字數，要一起改 scripts/chiptune.mjs 開頭的 LETTERS、LAND、T 再重新產生音檔；
 * 短版的 SHORT 也一樣（intro-resume.wav）。
 * @param {number[]} lines 大字每一行有幾個字
 */
export function introTimeline(lines) {
  const gapOf = (/** @type {number} */ line) => (line === 0 ? 80 : 110);
  // 名字很長的時候把間隔縮短，掉字這段（不含各行落地的時間）最多 1 秒
  const raw = lines.reduce((sum, n, line) => sum + Math.max(0, n - 1) * gapOf(line), 0);
  const squeeze = Math.min(1, 1000 / Math.max(1, raw));
  /** @type {{ at: number, line: number }[]} */
  const letters = [];
  /** @type {number[]} */
  const lands = [];
  let at = 450;
  lines.forEach((n, line) => {
    const gap = Math.floor(gapOf(line) * squeeze);
    for (let i = 0; i < n; i++) letters.push({ at: at + i * gap, line });
    const landed = at + Math.max(0, n - 1) * gap + DROP_MS;
    lands.push(landed);
    at = landed;
  });
  const landed = lands.at(-1) ?? 450;
  const shadow = landed + 400;
  const shadowMs = 800;
  const hero = landed + 1000;
  const heroMs = 600;
  const start = landed + 1700;
  const end = start + 1100;
  return {
    shade: 350, letters, drop: DROP_MS, lands, landed,
    tag: landed + 110, tagMs: 150,
    subtitle: landed + 260, subtitleMs: 450,
    shadow, shadowMs, hero, heroMs,
    start, blinkMs: 640, sweepMs: 600,
    end, fade: FADE_MS, total: end + FADE_MS,
  };
}

/** 短版（繼續）：整個 logo 一起出現，停一下就淡出。 */
export const SHORT = { in: 180, end: 1100, fade: 300, total: 1400 };
/** 減少動態效果時，最後一格停多久（完整版、短版）。 */
export const REDUCED_HOLD = { full: 2200, short: 1000 };

/**
 * 影子在舞台上的位置：0＝舞台左緣、1＝舞台右緣，會從左邊外面跑到右邊外面。
 * @param {number} t 影子出發後過了幾 ms @param {number} ms 跑完的時間
 */
function shadowAt(t, ms) {
  if (t < 0 || t > ms) return null;
  const p = t / ms;
  const x = -0.22 + 1.5 * p;
  return { x, alpha: 0.6 * clamp(Math.min(p / 0.12, (1 - p) / 0.2)), bob: Math.round(Math.sin(t / 90) * 1.5) || 0 };
}

/**
 * 完整版第 elapsed ms 要畫什麼。
 * @param {number} elapsed
 * @param {ReturnType<typeof introTimeline>} tl
 * @param {{ reduced?: boolean, fragments?: number[] }} [opts] fragments：三片碎片在舞台上的位置（0..1），影子經過時才出現
 */
export function introFrame(elapsed, tl, opts = {}) {
  const spots = opts.fragments ?? [0.44, 0.67, 0.9];
  if (opts.reduced) {
    // 直接是最後一格：字都在、碎片都在、角色站好，沒有閃光與震動
    return {
      shade: 1, drops: tl.letters.map(() => 0), shake: 0, tag: 1, subtitle: 1, shadow: null,
      fragments: spots.map(() => ({ dy: 0, age: Infinity, bob: 0 })), hero: { x: 1, dy: 0, moving: false },
      start: true, flash: 0, sweep: null,
    };
  }
  const drops = tl.letters.map((letter) => {
    const t = elapsed - letter.at;
    if (t < 0) return null;
    // 重力掉下來，落地彈 1 px；第二行以後掉得比較高、彈得比較重
    const height = letter.line === 0 ? 36 : 44;
    if (t < tl.drop) return up(Math.round(height * (1 - (t / tl.drop) ** 2)));
    return t < tl.drop + 90 ? (letter.line === 0 ? -1 : -2) : 0;
  });
  let shake = 0;
  tl.lands.forEach((land, i) => {
    const t = elapsed - land;
    const last = i === tl.lands.length - 1;
    if (t >= 0 && t < (last ? 220 : 110)) shake = (Math.floor(t / 55) % 2 ? -1 : 1) * (last ? 2 : 1);
  });
  const shadow = shadowAt(elapsed - tl.shadow, tl.shadowMs);
  const fragments = spots.map((spot, i) => {
    // 影子跑到這個位置的那一刻掉出來
    const at = tl.shadow + tl.shadowMs * ((spot + 0.22) / 1.5);
    const age = elapsed - at;
    if (age < 0) return null;
    const dy = age < 140 ? up(Math.round(10 * (1 - (age / 140) ** 2))) : age < 220 ? -1 : 0;
    return { dy, age, bob: age < 220 ? 0 : Math.round(Math.sin((age + i * 400) / 1200 * Math.PI * 2)) || 0 };
  });
  const heroT = elapsed - tl.hero;
  let hero = null;
  if (heroT >= 0) {
    const p = clamp(heroT / tl.heroMs);
    const arrived = heroT - tl.heroMs;
    // 走進來時一步一跳；站定之後小跳一下
    const dy = p < 1 ? up(Math.round(Math.abs(Math.sin(p * Math.PI * 3)) * 3))
      : arrived < 240 ? up(Math.round(Math.sin(arrived / 240 * Math.PI) * 5)) : 0;
    hero = { x: 1 - (1 - p) ** 2, dy, moving: p < 1 };
  }
  const startT = elapsed - tl.start;
  const sweepT = startT / tl.sweepMs;
  return {
    shade: clamp(elapsed / tl.shade),
    drops, shake,
    tag: clamp((elapsed - tl.tag) / tl.tagMs),
    subtitle: clamp((elapsed - tl.subtitle) / tl.subtitleMs),
    shadow, fragments, hero,
    start: startT >= 0 && (startT >= tl.blinkMs || Math.floor(startT / 160) % 2 === 0),
    flash: startT >= 0 && startT < 180 ? 0.5 * (1 - startT / 180) : 0,
    sweep: sweepT >= 0 && sweepT <= 1 ? sweepT : null,
  };
}

/**
 * 短版第 elapsed ms 要畫什麼：logo 整個從上面 4 px 落定，角色站在中間。
 * @param {number} elapsed @param {number} letters 大字共幾個字 @param {{ reduced?: boolean }} [opts]
 */
export function shortFrame(elapsed, letters, opts = {}) {
  const p = opts.reduced ? 1 : clamp(elapsed / SHORT.in);
  const settle = up(Math.round(4 * (1 - p) ** 2));
  return {
    shade: p,
    drops: Array(letters).fill(settle), shake: 0, tag: p, subtitle: p, shadow: null,
    fragments: [], hero: { x: 1, dy: 0, moving: false },
    start: p >= 1, flash: 0, sweep: null,
  };
}

/**
 * 飄在背景的光點（碎片的碎屑）：位置只由編號與時間決定，往上飄、左右晃。
 * @param {number} i 第幾顆 @param {number} now ms @param {number} W @param {number} H
 */
export function moteAt(i, now, W, H) {
  const r = (/** @type {number} */ salt) => {
    const v = Math.sin((i + 1) * 127.1 + salt * 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const period = 9000 + r(1) * 9000;
  const p = ((now / period) + r(2)) % 1;
  const x = r(3) * W + Math.sin((now / 2600 + r(4)) * Math.PI * 2) * 5;
  const y = H + 4 - p * (H + 8);
  // 出生與消失時淡一點
  const alpha = (0.25 + r(5) * 0.45) * clamp(Math.min(p / 0.15, (1 - p) / 0.25));
  return { x: Math.round(x), y: Math.round(y), size: r(6) < 0.3 ? 2 : 1, alpha, tone: Math.floor(r(7) * 3) };
}

/** 背景光點的數量：直式的小螢幕少一點。 @param {{ variant: string, W: number, H: number }} view */
export function moteCount(view) {
  return view.variant === 'tall' ? 14 : 28;
}
