// @ts-check
// 畫特效粒子、整個畫面的閃光、疊在面板上的最上層粒子（從 fx-engine.js 拆出來）。
// 氣氛粒子在 draw.js 畫，畫完同一層的特效粒子時呼叫這裡的 drawBursts。

/** @import { Burst, Fx } from './state.js' */
import { TAU, lerp } from './pool.js';

/**
 * 畫特效粒子用的鏡頭與倍率：鏡頭左上角（世界座標）、大小的倍率 s、一個像素格幾個畫布像素 u、位置的倍率 ps（省略＝跟 s 一樣）。
 * 呼叫端每次呼叫 drawBursts 建一個（draw.js 直接傳它的 ParticleView）。
 * @typedef {{ camX: number, camY: number, s: number, u: number, ps?: number }} BurstView
 */

/**
 * 畫一個形狀，中心在畫布像素 (X, Y)，w、h 是畫布像素。回傳畫了幾次。
 * @param {CanvasRenderingContext2D} g @param {string} shape
 * @param {number} X @param {number} Y @param {number} w @param {number} h @param {number} u 一個像素格幾個畫布像素
 */
export function paint(g, shape, X, Y, w, h, u) {
  switch (shape) {
    case 'plus': {
      const arm = Math.max(u, Math.round(w));
      g.fillRect(X - arm, Y - (u >> 1), arm * 2 + u, u);
      g.fillRect(X - (u >> 1), Y - arm, u, arm * 2 + u);
      return 2;
    }
    case 'blob': {
      const iw = Math.max(u, Math.round(w * 0.62));
      const ih = Math.max(u, Math.round(h * 0.5));
      g.fillRect(X - (w >> 1), Y - (ih >> 1), w, ih);
      g.fillRect(X - (iw >> 1), Y - (h >> 1), iw, h);
      return 2;
    }
    case 'leafL':
    case 'leafR': {
      // 一片斜的葉子／花瓣：上下兩排，上排往一邊錯開
      const half = Math.max(u, h >> 1);
      const shift = Math.max(u, Math.round(w * 0.3)) * (shape === 'leafR' ? 1 : -1);
      const x0 = X - (w >> 1);
      g.fillRect(x0 + shift, Y - half, w, half);
      g.fillRect(x0, Y, w, half);
      return 2;
    }
    default:
      g.fillRect(X - (w >> 1), Y - (h >> 1), w, h);
      return 1;
  }
}

/**
 * @param {Fx} fx
 * @param {CanvasRenderingContext2D} g @param {any[]} list @param {boolean | null} over null＝全部
 * @param {BurstView} view
 */
export function drawBursts(fx, g, list, over, view) {
  const { st } = fx;
  const { camX, camY, u } = view;
  const ps = view.ps ?? view.s;
  let draws = 0;
  let additive = false;
  g.globalCompositeOperation = 'source-over';
  const shadow = over === null ? null : st.shadow;
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    if (b.delay > 0 || (over !== null && b.over !== over)) continue;
    const t = b.age / b.life;
    const alpha = b.alpha * (b.shape === 'beam' ? Math.min(1, t * 6) * (1 - t) : 1 - t * t);
    if (alpha < 0.03) continue;
    const wantAdd = b.shape === 'beam' && st.lv.glow;
    if (wantAdd !== additive) {
      additive = wantAdd;
      g.globalCompositeOperation = additive ? 'lighter' : 'source-over';
    }
    g.globalAlpha = alpha;
    g.fillStyle = b.color;
    const X = Math.round((b.x - camX) * ps);
    const Y = Math.round((b.y - camY) * ps);
    if (shadow && b.shape !== 'beam' && b.shape !== 'blob') {
      // 亮的地板上（九區域叢集、平台資料庫、正式資料庫）金色與白色看不清楚：右下一格先畫深色的影子
      g.fillStyle = shadow;
      g.globalAlpha = alpha * 0.55;
      draws += burstShape(g, b, X + u, Y + u, view);
      g.fillStyle = b.color;
      g.globalAlpha = alpha;
    }
    draws += burstShape(g, b, X, Y, view, alpha);
  }
  return draws;
}

/**
 * 畫一顆特效粒子的形狀，中心在畫布像素 (X, Y)；大小照這顆粒子的生命進度從 size 變到 size1。
 * @param {CanvasRenderingContext2D} g @param {Burst} b @param {number} X @param {number} Y
 * @param {BurstView} view @param {number} [alpha]
 */
function burstShape(g, b, X, Y, { s, u }, alpha = 1) {
  const t = b.age / b.life;
  const size = lerp(b.size, /** @type {number} */ (b.size1), t); // 發出時 size1 已補成 size（pool.js）
  let draws = 0;
  {
    switch (b.shape) {
      case 'ring': {
        // 一圈小方點往外擴（flat < 1 是貼在地上的橢圓）
        const n = Math.max(6, Math.min(40, Math.round(TAU * size / 2.6)));
        const dot = Math.max(1, Math.round((b.w ?? 1) * s));
        for (let k = 0; k < n; k++) {
          const a = TAU * k / n + (b.spin ? b.spin * t : 0);
          g.fillRect(X + Math.round(Math.cos(a) * size * s) - (dot >> 1),
            Y + Math.round(Math.sin(a) * size * b.flat * s) - (dot >> 1), dot, dot);
        }
        draws += n;
        break;
      }
      case 'glint': {
        // 四芒星：長的十字、短的粗十字、中心一格，長大再縮回去
        const grow = Math.sin(Math.PI * Math.min(1, t * 1.15));
        const arm = Math.max(u, Math.round(size * grow) * u);
        const half = Math.max(u, Math.round(size * grow * 0.4) * u);
        const o = u >> 1;
        g.fillRect(X - arm - o, Y - o, arm * 2 + u, u);
        g.fillRect(X - o, Y - arm - o, u, arm * 2 + u);
        g.fillRect(X - half - o, Y - u - o, half * 2 + u, 3 * u);
        g.fillRect(X - u - o, Y - half - o, 3 * u, half * 2 + u);
        draws += 4;
        break;
      }
      case 'beam': {
        // 往上長的光柱：外寬內窄三層
        const h = Math.round((b.h ?? 40) * Math.min(1, t * 3) * s);
        for (let k = 0; k < 3; k++) {
          const w = Math.max(u, Math.round(size * (1 - k * 0.3) * s));
          g.globalAlpha = alpha * (0.22 + k * 0.2);
          g.fillRect(X - (w >> 1), Y - h, w, h);
        }
        draws += 3;
        break;
      }
      case 'bar': {
        const w = Math.max(1, Math.round(size * (0.3 + 0.7 * Math.abs(Math.cos(b.spin * b.age))) * s));
        g.fillRect(X - (w >> 1), Y, w, Math.max(1, Math.round(size * 2 * s)));
        draws++;
        break;
      }
      default: {
        const w = Math.max(1, Math.round(size * s));
        draws += paint(g, b.shape, X, Y, b.shape === 'plus' ? Math.max(u, w - u) : w, w, u);
        break;
      }
    }
  }
  return draws;
}

/**
 * 整個畫面的閃光（重播開始、過關、失敗），畫在場景畫布最上面。
 * @param {Fx} fx @param {CanvasRenderingContext2D} g @param {number} now
 */
export function drawScreen(fx, g, now) {
  const { st } = fx;
  if (!st.flashes.length || !st.lv.screen) return 0;
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  for (const f of st.flashes) {
    const u = (now - f.at) / f.ms;
    if (u < 0 || u >= 1) continue;
    g.globalAlpha = f.alpha * (1 - u) ** 1.5;
    g.fillStyle = f.color;
    g.fillRect(0, 0, g.canvas.width, g.canvas.height);
  }
  g.restore();
  return st.flashes.length;
}

/**
 * 畫最上層的粒子（疊在面板上面的那張畫布）。座標是 CSS px，unit 是一個像素格幾個 CSS px。
 * @param {Fx} fx @param {CanvasRenderingContext2D} g @param {number} dpr @param {number} unit
 */
export function drawTop(fx, g, dpr, unit) {
  const { st } = fx;
  if (!st.tops.length) return 0;
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  // 這一層的位置是 CSS px（乘 dpr），大小是像素格（乘 unit × dpr）
  const s = unit * dpr;
  const draws = drawBursts(fx, g, st.tops, null, { camX: 0, camY: 0, s, u: Math.max(1, Math.round(s)), ps: dpr });
  g.restore();
  return draws;
}
