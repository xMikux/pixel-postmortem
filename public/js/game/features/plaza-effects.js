// @ts-check
/** @import { DrawView, SceneObject } from '../../../../types/ctx' */
import { COLORS } from '../../engine/palette.js';

export const GATHER_MS = 1300;
export const RISE_MS = 800;

/** @param {number} age */
export function riseFraction(age) {
  const progress = Math.max(0, Math.min(1, (age - GATHER_MS) / RISE_MS));
  return 1 - (1 - progress) ** 2;
}

/** 還沒看過的柱子用慢速亮度變化引導玩家。 @param {number} now @param {boolean} reduced */
export function pillarBreath(now, reduced) {
  return reduced ? 0.5 : 0.5 + 0.5 * Math.sin(now / 900);
}

/** @param {CanvasRenderingContext2D} g @param {number} x @param {number} y @param {number} size @param {string} color */
function glow(g, x, y, size, color) {
  const gradient = g.createRadialGradient(x, y, 0, x, y, size);
  gradient.addColorStop(0, color);
  gradient.addColorStop(1, 'transparent');
  g.fillStyle = gradient;
  g.fillRect(x - size, y - size, size * 2, size * 2);
}

/** @param {CanvasRenderingContext2D} g @param {number} x @param {number} y @param {number} size */
function spark(g, x, y, size) {
  const px = Math.round(x);
  const py = Math.round(y);
  g.fillRect(px - size, py, size * 2 + 1, 1);
  g.fillRect(px, py - size, 1, size * 2 + 1);
}

/** @typedef {{ obj: SceneObject, color: string, seen: boolean }} PillarGlow */

/** @param {CanvasRenderingContext2D} g @param {PillarGlow} pillar @param {number} height @param {number} breath */
function lightPillar(g, { obj: { x, y }, color, seen }, height, breath) {
  g.globalAlpha = seen ? 0.95 : 0.45 + 0.4 * breath;
  g.strokeStyle = seen ? color : COLORS.gold;
  g.beginPath();
  g.ellipse(x, y - 1, 14, 4, 0, 0, Math.PI * 2);
  g.stroke();
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = seen ? 0.95 : 0.28 + 0.2 * breath;
  glow(g, x, y - height + 6, seen ? 17 : 11, seen ? color : COLORS.gold);
  g.globalCompositeOperation = 'source-over';
  if (seen) {
    g.fillStyle = COLORS.paper;
    spark(g, x + 7, y - height + 2, 2);
  }
}

/** @param {CanvasRenderingContext2D} g @param {PillarGlow} pillar @param {SceneObject} stone @param {number} height @param {number} progress */
function gatherRay(g, { obj, color }, stone, height, progress) {
  const fromY = obj.y - height + 6;
  const dx = stone.x - obj.x;
  const dy = stone.y - 4 - fromY;
  const amount = Math.min(1, progress * 1.65);
  const x = obj.x + dx * amount;
  const y = fromY + dy * amount;
  const fade = Math.min(1, (1 - progress) * 7);
  for (const [width, alpha, shade] of /** @type {const} */ ([[10, 0.2, color], [4, 0.65, color], [1, 0.95, COLORS.paper]])) {
    g.lineWidth = width;
    g.globalAlpha = alpha * fade;
    g.strokeStyle = shade;
    g.beginPath();
    g.moveTo(obj.x, fromY);
    g.lineTo(x, y);
    g.stroke();
  }
  g.globalAlpha = fade;
  g.fillStyle = COLORS.paper;
  spark(g, x, y, 3);
  for (let i = 0; i < 4; i += 1) {
    const trail = amount - ((progress * 4 + i / 4) % 0.45);
    if (trail > 0) spark(g, obj.x + dx * trail, fromY + dy * trail, 1);
  }
}

/**
 * 畫讀過的柱火、三道匯集的光和升起時的地面亮光，使用場景世界座標。
 * @param {CanvasRenderingContext2D} g @param {DrawView} view @param {PillarGlow[]} pillars
 * @param {number} height @param {SceneObject | undefined} stone @param {number | null} age
 */
export function drawPillarLights(g, view, pillars, height, stone, age) {
  const s = g.canvas.width / view.viewW;
  const breath = pillarBreath(view.now, Boolean(view.reduced));
  g.save();
  g.setTransform(s, 0, 0, s, -view.camX * s, -view.camY * s);
  g.lineWidth = 1;
  for (const pillar of pillars) lightPillar(g, pillar, height, breath);
  if (stone && age !== null && !view.reduced) {
    const progress = Math.min(1, age / GATHER_MS);
    if (progress < 1) for (const pillar of pillars) gatherRay(g, pillar, stone, height, progress);
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = age < GATHER_MS ? progress * 0.8 : 0.8 * (1 - riseFraction(age));
    glow(g, stone.x, stone.y - 4, 28, COLORS.cyan);
    g.fillStyle = COLORS.paper;
    spark(g, stone.x, stone.y - 4, Math.round(3 * progress));
  }
  g.restore();
}
