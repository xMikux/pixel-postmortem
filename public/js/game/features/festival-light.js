// @ts-check
/** @import { Rect } from '../../engine/geom.js' */
/** @import { Sprites } from '../../../../types/ui' */
import { clamp } from '../../engine/util.js';
/** @typedef {NonNullable<ReturnType<Sprites['frame']>>} Background */

export const LIGHTUP_MS = 3600;
export const LIGHTUP_REDUCED_MS = 900;
/** 點燈開始後這段時間內的輸入只吃掉、不跳過（下山時連按的第二下）。 */
export const SKIP_ARM_MS = 500;
/** 跳過時把剩下的動畫壓縮成這麼長。 */
export const SKIP_FAST_MS = 400;

const STONE = { from: 150, gap: 120, fade: 260 };
const PAPER = { from: 700, gap: 150, fade: 240 };
const HALO = { ms: 420, alpha: 0.6, grow: [1.2, 2.6] };
// 光圈從 0 開始長（一開始就有半徑的話，出現的那一幀中心會一下子亮起來），先快後慢，1 秒時就看得出在擴；
// 終點半徑要讓柔邊的內緣蓋過離神社最遠的角落（約 383 px），夜色停畫的那一幀才不會跳。
export const WAVE = { from: 1000, to: 3200, r: [0, 480], edge: 90, center: [320, 150] };
const STALL_EDGE = 70;
const PULSE = { from: 3200, to: LIGHTUP_MS, alpha: 0.6 };
const STONE_COUNT = 4;

/** @param {number} p */
const easeOutCubic = (p) => 1 - (1 - p) ** 3;
/** @param {number} p */
const easeOutSine = (p) => Math.sin((Math.PI * p) / 2);
/** @param {number} p */
const smoothstep = (p) => p * p * (3 - 2 * p);
/** @param {number} a @param {number} b @param {number} p */
const lerp = (a, b, p) => a + (b - a) * p;

// 由神社往兩側的攤位，先點石燈，再從內往外點紙燈。
const LANTERNS = [
  [241, 140, 14], [400, 140, 14], [193, 128, 12], [447, 128, 12],
  [229, 21, 11], [411, 21, 11],
  [205, 36, 11], [434, 36, 11], [182, 47, 12], [457, 47, 12],
  [157, 56, 11], [482, 56, 11], [132, 63, 11], [508, 63, 11],
  [107, 68, 12], [534, 68, 12], [78, 71, 11], [561, 71, 11],
  [50, 72, 12], [589, 72, 12], [18, 69, 11], [622, 69, 11],
];

/** 第 i 盞燈開始亮的時間與淡入長度：石燈由內往外一盞一盞，紙燈籠兩盞一對。 @param {number} i */
function lampTiming(i) {
  if (i < STONE_COUNT) return { at: STONE.from + i * STONE.gap, fade: STONE.fade };
  return { at: PAPER.from + Math.floor((i - STONE_COUNT) / 2) * PAPER.gap, fade: PAPER.fade };
}

export const LANTERN_COUNT = LANTERNS.length;

/**
 * glow：光暈與最後一亮的強度倍率；lift：每個物件的透明度再往 1 拉多少（快轉時用）。
 * @typedef {{ night: number, waveR: number | null, lamps: number[], halos: { i: number, p: number }[],
 *   pulse: number, stalls: number | null, glow: number, lift: number, done: boolean }} LightupFrame
 */

/**
 * 點燈某一刻的畫面狀態（畫圖與測試共用）。
 * @param {number} elapsed 點燈開始後的毫秒（已經算過快轉）；負數表示還沒開始
 * @param {boolean} reduced
 * @returns {LightupFrame}
 */
export function lightupFrame(elapsed, reduced) {
  if (reduced) {
    const p = elapsed < 0 ? 0 : smoothstep(clamp(elapsed / LIGHTUP_REDUCED_MS));
    return { night: 1 - p, waveR: null, lamps: [], halos: [], pulse: 0, stalls: p, glow: 1, lift: 0, done: elapsed >= LIGHTUP_REDUCED_MS };
  }
  /** @type {{ i: number, p: number }[]} */
  const halos = [];
  const lamps = LANTERNS.map((_, i) => {
    const { at, fade } = lampTiming(i);
    if (elapsed >= at && elapsed < at + HALO.ms) halos.push({ i, p: (elapsed - at) / HALO.ms });
    return elapsed < at ? 0 : easeOutCubic(clamp((elapsed - at) / fade));
  });
  const waveR = elapsed < WAVE.from ? null
    : lerp(WAVE.r[0], WAVE.r[1], easeOutSine(clamp((elapsed - WAVE.from) / (WAVE.to - WAVE.from))));
  const pulse = elapsed >= PULSE.from && elapsed < PULSE.to
    ? PULSE.alpha * Math.sin(Math.PI * (elapsed - PULSE.from) / (PULSE.to - PULSE.from)) : 0;
  return { night: elapsed >= WAVE.to ? 0 : 1, waveR, lamps, halos, pulse, stalls: null, glow: 1, lift: 0, done: elapsed >= LIGHTUP_MS };
}

/**
 * 快轉：停在按下那一刻的畫面，SKIP_FAST_MS 內把剩下的夜色、光暈淡掉，物件淡到不透明。
 * 不把剩下的動畫照比例壓縮：那樣光圈會在幾幀內衝出去（每幀亮度跳 3～4），最後一亮也會變成一下閃光。
 * @param {number} from 開始快轉時播到哪（毫秒） @param {number} q 快轉進行了多少（0～1） @param {boolean} reduced
 * @returns {LightupFrame}
 */
export function fastFrame(from, q, reduced) {
  const base = lightupFrame(from, reduced);
  const s = smoothstep(clamp(q));
  return { ...base, night: base.night * (1 - s), glow: 1 - s, lift: s, done: q >= 1 };
}

/** 某個物件在這一幀的透明度。 @param {LightupFrame} frame @param {{ x: number, y: number }} obj */
export function objectAlpha(frame, obj) {
  const alpha = frame.stalls ?? stallAlpha(frame.waveR, obj);
  return alpha + (1 - alpha) * frame.lift;
}

/** 光圈碰到物件時它才淡入（一般模式）。 @param {number | null} waveR @param {{ x: number, y: number }} obj */
export const stallAlpha = (waveR, obj) => (waveR === null ? 0
  : smoothstep(clamp((waveR - Math.hypot(obj.x - WAVE.center[0], obj.y - WAVE.center[1])) / STALL_EDGE)));

/**
 * @typedef {{ bg: Background, night: HTMLCanvasElement, scratch: { canvas: HTMLCanvasElement, g: CanvasRenderingContext2D },
 *   halo: HTMLCanvasElement, lamps: { canvas: HTMLCanvasElement, x: number, y: number, cx: number, cy: number, radius: number, dist: number }[] }} NightCache
 */
/** @type {NightCache | null} 最後一次做好的夜色（做不出來時是 null） */
let cached = null;
/** @type {Background | null} cached 是用哪一張背景做的（做不出來也記下，不在每一幀重試） */
let cachedFor = null;

/** 點燈的畫面停畫這麼久就釋放夜色快取（毫秒）：點燈只播一次，點完之後廣場一直是亮的，不會再用到。 */
export const NIGHT_RELEASE_MS = 1000;
let lastDrawAt = 0;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let releaseTimer;

/**
 * 把夜色的離屏畫布（整張背景大小的夜色與挖洞用的兩張、每盞燈與光暈）縮成 0×0 並丟掉快取。
 * 之後再用到（例如從頭開始再點一次燈、還沒點燈的廣場在地圖上的小圖）時重新做，做出來的一樣。
 */
export function releaseFestivalNight() {
  clearTimeout(releaseTimer);
  releaseTimer = undefined;
  if (cached) {
    for (const canvas of [cached.night, cached.scratch.canvas, cached.halo, ...cached.lamps.map((lamp) => lamp.canvas)]) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
  cached = null;
  cachedFor = null;
}

/** 點燈畫了一幀：記下時間；停畫 NIGHT_RELEASE_MS 之後釋放（整段點燈只排一個計時器，到點時還在畫就往後延）。 */
function releaseWhenIdle() {
  lastDrawAt = performance.now();
  if (releaseTimer !== undefined) return;
  const check = () => {
    const idle = performance.now() - lastDrawAt;
    if (idle < NIGHT_RELEASE_MS) {
      releaseTimer = setTimeout(check, NIGHT_RELEASE_MS - idle);
      return;
    }
    releaseTimer = undefined;
    releaseFestivalNight();
  };
  releaseTimer = setTimeout(check, NIGHT_RELEASE_MS);
}

/** 一張離屏畫布與它的 2D context；拿不到 context（例如記憶體不夠）回傳 null。 @param {number} w @param {number} h */
function layer(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');
  return g ? { canvas, g } : null;
}

/** @param {Background} bg @param {number} x @param {number} y @param {number} radius */
function lampLayer(bg, x, y, radius) {
  const size = radius * 2;
  const made = layer(size, size);
  if (!made) return null;
  const { canvas, g } = made;
  const left = x - radius;
  const top = y - radius;
  g.drawImage(bg.img, bg.sx + left, bg.sy + top, size, size, 0, 0, size, size);
  const edge = g.createRadialGradient(radius, radius, radius * 0.53, radius, radius, radius);
  edge.addColorStop(0, '#fff');
  edge.addColorStop(1, '#fff0');
  g.globalCompositeOperation = 'destination-in';
  g.fillStyle = edge;
  g.fillRect(0, 0, size, size);
  return { canvas, x: left, y: top, cx: x, cy: y, radius, dist: Math.hypot(x - WAVE.center[0], y - WAVE.center[1]) };
}

/** @param {Background} bg @returns {NightCache | null} 畫布拿不到 context 時是 null（不畫夜色） */
function makeNight(bg) {
  const { img, sx, sy, sw, sh } = bg;
  const base = layer(sw, sh);
  if (!base) return null;
  const { canvas, g } = base;
  g.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  // 壓掉原圖的暖色溢光，保留神社、階梯至前景通道的一帶冷色月光。
  g.globalCompositeOperation = 'multiply';
  g.save();
  g.translate(320, 162);
  g.scale(128, 260);
  const moon = g.createRadialGradient(0, 0, 0, 0, 0, 1);
  moon.addColorStop(0, '#8296d4');
  moon.addColorStop(0.48, '#657bb9');
  moon.addColorStop(1, '#405281');
  g.fillStyle = moon;
  g.fillRect(-320 / 128, -162 / 260, sw / 128, sh / 260);
  g.restore();
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#46639d21';
  g.fillRect(0, 0, sw, sh);
  for (const [x, y, radius] of LANTERNS) {
    const shade = g.createRadialGradient(x, y, radius * 0.52, x, y, radius);
    shade.addColorStop(0, '#19203dd9');
    shade.addColorStop(1, '#19203d00');
    g.fillStyle = shade;
    g.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
  }
  const scratch = layer(sw, sh);
  const halo = haloLayer();
  const lamps = [];
  for (const [x, y, radius] of LANTERNS) {
    const lamp = lampLayer(bg, x, y, radius);
    if (!lamp) return null;
    lamps.push(lamp);
  }
  return scratch && halo ? { bg, night: canvas, scratch, halo, lamps } : null;
}

/** 燈亮起時的暖色光暈（以 lighter 疊上去）。 */
function haloLayer() {
  const size = 64;
  const made = layer(size, size);
  if (!made) return null;
  const { canvas, g } = made;
  const glow = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  glow.addColorStop(0, '#ffbe5a99');
  glow.addColorStop(1, '#ffbe5a00');
  g.fillStyle = glow;
  g.fillRect(0, 0, size, size);
  return canvas;
}

/** 這張背景的夜色圖層（同一張背景只做一次）；畫布拿不到 context 時是 null。 @param {Background} bg */
export function festivalNight(bg) {
  if (!cachedFor || cachedFor.img !== bg.img || cachedFor.sx !== bg.sx || cachedFor.sy !== bg.sy) {
    cached = makeNight(bg);
    cachedFor = bg;
  }
  return cached;
}

/**
 * 畫在背景之上、物件之下：夜色（光圈內挖掉）、還沒被光圈蓋過的燈、光暈與最後的一亮。
 * 點燈結束（不再呼叫）之後 NIGHT_RELEASE_MS 釋放夜色快取。
 * @param {CanvasRenderingContext2D} g @param {Background} bg @param {Rect} area @param {LightupFrame} frame
 */
export function drawFestivalNight(g, bg, [x, y, w, h], frame) {
  releaseWhenIdle();
  const layers = festivalNight(bg);
  if (!layers) return;
  const { night, scratch, halo, lamps } = layers;
  const { waveR } = frame;
  const scaleX = w / bg.sw;
  const scaleY = h / bg.sh;
  const inner = waveR === null ? -Infinity : Math.max(0, waveR - WAVE.edge);
  g.save();
  if (frame.night > 0) {
    g.globalAlpha = frame.night;
    if (waveR === null) g.drawImage(night, x, y, w, h);
    else {
      const s = scratch.g;
      s.globalCompositeOperation = 'copy';
      s.drawImage(night, 0, 0);
      s.globalCompositeOperation = 'destination-out';
      const [cx, cy] = WAVE.center;
      const hole = s.createRadialGradient(cx, cy, inner, cx, cy, waveR);
      hole.addColorStop(0, '#000');
      hole.addColorStop(1, '#0000');
      s.fillStyle = hole;
      s.fillRect(Math.max(0, cx - waveR), Math.max(0, cy - waveR), 2 * waveR, 2 * waveR);
      g.drawImage(scratch.canvas, x, y, w, h);
    }
    frame.lamps.forEach((alpha, i) => {
      const lamp = lamps[i];
      if (alpha <= 0 || lamp.dist + lamp.radius < inner) return;
      g.globalAlpha = alpha * frame.night;
      g.drawImage(lamp.canvas, x + lamp.x * scaleX, y + lamp.y * scaleY, lamp.canvas.width * scaleX, lamp.canvas.height * scaleY);
    });
  }
  g.globalCompositeOperation = 'lighter';
  /** @param {number} i @param {number} radius @param {number} alpha */
  const glow = (i, radius, alpha) => {
    const lamp = lamps[i];
    g.globalAlpha = alpha;
    g.drawImage(halo, x + (lamp.cx - radius) * scaleX, y + (lamp.cy - radius) * scaleY, 2 * radius * scaleX, 2 * radius * scaleY);
  };
  for (const { i, p } of frame.halos) {
    glow(i, lamps[i].radius * lerp(HALO.grow[0], HALO.grow[1], easeOutCubic(p)), HALO.alpha * (1 - p) ** 2 * frame.glow);
  }
  if (frame.pulse * frame.glow > 0) lamps.forEach((lamp, i) => glow(i, lamp.radius * 2, frame.pulse * frame.glow));
  g.restore();
}
