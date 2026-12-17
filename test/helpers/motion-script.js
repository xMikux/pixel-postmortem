// @ts-check
// 測試用：一段固定的單人動作腳本（走路、停下、待機、各種互動動作），逐幀記下 actorPose 的姿勢與小粒子。
import { createMotionState } from '../../public/js/engine/motion.js';

export const SPEED = 60;
export const FRAME_MS = 50;

/** 腳本裡的物件：一般的、玩具（有 fx 與表情）。 */
const SIGN = { id: 'sign', x: 260, y: 200 };
const TOY = { id: 'toy', x: 150, y: 210, toy: { fx: 'splash', emote: 'heart' } };

/**
 * 第 i 幀的輸入：時間、位置、在不在走、往哪走、這一刻開始的動作（同一幀只設一次）。
 * @param {number} i
 */
function stepAt(i) {
  const now = 1000 + i * FRAME_MS;
  // 0–19 幀待機（落地），20–59 往右走，60–99 停，100–139 往左上走，之後停著做動作、長時間待機
  let x = 200, y = 200, moving = false, heading = null;
  if (i >= 20 && i < 60) { x = 200 + (i - 20) * 3; moving = true; heading = [x + 30, y]; }
  else if (i >= 60 && i < 100) { x = 320; }
  else if (i >= 100 && i < 140) { x = 320 - (i - 100) * 4; y = 200 - (i - 100); moving = true; heading = [x - 40, y - 10]; }
  else if (i >= 140) { x = 160; y = 160; }
  if (i === 50) moving = true, heading = [x, y]; // 在走但目標就在腳下：不算移動
  /** @type {[string, any] | null} */
  let act = null;
  if (i === 150) act = ['look', SIGN];
  if (i === 170) act = ['open', SIGN];
  if (i === 190) act = ['talk', TOY];
  if (i === 210) act = ['toy', TOY];
  if (i === 240) act = ['egg', null];
  const object = i >= 150 && i < 170 ? SIGN : i >= 170 && i < 190 ? SIGN : i >= 190 && i < 240 ? TOY : null;
  return { now, pos: /** @type {[number, number]} */ ([x, y]), moving, heading, act, object };
}

/**
 * 跑完整段（450 幀，含 9 秒以上的待機），回傳每幀的姿勢與粒子。pose 是要比對的姿勢函式（新舊兩版）。
 * @template M
 * @param {(visual: ReturnType<typeof createMotionState>, m: M, frame: ReturnType<typeof stepAt> & { reduced: boolean, speed: number }) => Record<string, unknown>} pose
 * @param {M} m @param {boolean} reduced
 */
export function runMotionScript(pose, m, reduced) {
  const visual = createMotionState();
  const frames = [];
  for (let i = 0; i < 450; i++) {
    const step = stepAt(i);
    if (step.act) {
      const [action, object] = step.act;
      visual.actions.set('player', { id: 'player', action, at: step.now, ...(object ? { object: object.id } : {}) });
    }
    const { moving, face, offsetX, offsetY, lift, sx, sy, alpha, bubble, bubbleAge } = pose(visual, m, { ...step, reduced, speed: SPEED });
    const p = { moving, face, offsetX, offsetY, lift, sx, sy, alpha, bubble, bubbleAge };
    frames.push({ i, p, particles: visual.particles.map((q) => [q.kind, q.x, q.y, q.at, q.lifetime, q.dx, q.dy]) });
  }
  return frames;
}
