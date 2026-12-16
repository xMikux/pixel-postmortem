// @ts-check
// 放射光暈的小圖：每種配色畫一張 64×64 的離屏畫布並快取，之後用 drawImage 縮放，不必每幀建漸層。

const SIZE = 64;
const R = SIZE / 2;

/** 中間多的色階：固定放在七成半徑處。 */
const MID_AT = 0.7;

/** 中間色（沒有就是空字串）→ 中心色 → 外緣色。分三層查，命中時不必組字串。 @type {Map<string, Map<string, Map<string, HTMLCanvasElement | null>>>} */
const cache = new Map();

/** @template V @param {Map<string, Map<string, V>>} map @param {string} key @returns {Map<string, V>} */
function sub(map, key) {
  let next = map.get(key);
  if (!next) map.set(key, next = new Map());
  return next;
}

/**
 * 中心是 color、外緣淡出的光暈。color 給不透明的顏色，濃淡由畫的那一邊決定。畫布拿不到 context 時是 null。
 * @param {string} color @param {string} [edge] 外緣的顏色（透明度 0） @param {string} [mid] 七成半徑處多一個色階
 */
export function glowSprite(color, edge = 'transparent', mid = '') {
  const edges = sub(sub(cache, mid), color);
  let sprite = edges.get(edge);
  if (sprite !== undefined) return sprite;
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const g = canvas.getContext('2d');
  sprite = g ? canvas : null;
  if (g) {
    const gradient = g.createRadialGradient(R, R, 0, R, R, R);
    gradient.addColorStop(0, color);
    if (mid) gradient.addColorStop(MID_AT, mid);
    gradient.addColorStop(1, edge);
    g.fillStyle = gradient;
    g.fillRect(0, 0, SIZE, SIZE);
  }
  edges.set(edge, sprite);
  return sprite;
}

/**
 * 以 (cx, cy) 為中心、radius 為半徑畫光暈。alpha 乘在目前的 globalAlpha 上，畫完還原。
 * half 只畫中心左右、上下這麼寬的部分 [halfW, halfH]（最多到 radius）。
 * @param {CanvasRenderingContext2D} g @param {HTMLCanvasElement | null} sprite
 * @param {number} cx @param {number} cy @param {number} radius @param {number} alpha
 * @param {readonly [number, number]} [half]
 */
export function drawGlow(g, sprite, cx, cy, radius, alpha, half) {
  if (!sprite || !(radius > 0)) return;
  const w = half ? Math.min(radius, half[0]) : radius;
  const h = half ? Math.min(radius, half[1]) : radius;
  const sw = R * w / radius;
  const sh = R * h / radius;
  const prevAlpha = g.globalAlpha;
  const prevSmoothing = g.imageSmoothingEnabled;
  g.globalAlpha = prevAlpha * alpha;
  g.imageSmoothingEnabled = true;
  g.drawImage(sprite, R - sw, R - sh, 2 * sw, 2 * sh, cx - w, cy - h, 2 * w, 2 * h);
  g.globalAlpha = prevAlpha;
  g.imageSmoothingEnabled = prevSmoothing;
}
