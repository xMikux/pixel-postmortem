// @ts-check
// 開發者小房間的房內規則：小龍的午睡與房間裡走來走去的小龍（純函式，時間與亂數從外面傳進來，不碰 DOM、不讀時鐘）。
import { inRectInclusive } from '../../../../engine/geom.js';
import { stepTo } from './critters.js';

/** @import { Rect, Vec } from './critters.js' */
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

// ── 房間裡走來走去的小龍（只有不是小龍的玩家看得到） ──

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
  // 窩口在分界線 GATE_X 的右邊，所以不能只看「現在在哪一邊」：出窩時走到窩口、一往目標走就又被判成還沒過窩口，會在窩口來回。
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
