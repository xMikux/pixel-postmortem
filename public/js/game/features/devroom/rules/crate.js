// @ts-check
// 開發者小房間的房內規則：木箱裡的落選角色（純函式，時間與亂數從外面傳進來，不碰 DOM、不讀時鐘）。
import { clamp } from '../../../../engine/util.js';
import { crateState } from '../../../devroom/progress.js';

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
 * 打開木箱一次：照洗好的順序跳出下一隻還沒出來過的（第一次打開時洗牌；卡池後來多了新的，洗一洗接在後面）。
 * 全部都出來過之後，隨便一隻出來打招呼（fresh: false）。
 * @param {{ order?: string[], seen?: string[] } | null | undefined} raw @param {string[]} ids @param {() => number} rng @param {string[]} [drawable]
 * @returns {{ id: string | null, fresh: boolean, state: { order: string[], seen: string[] } }}
 */
export function crateDraw(raw, ids, rng, drawable = ids) {
  const state = crateState(raw, ids);
  // drawable：箱子裡跳得出來的（房間裡擺著的落選展品不從箱子跳出來，只在調查時記成「出來過」）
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
  if (t >= M.frames && t < M.hop) out.lift = Math.round(CRATE_LIFT * clamp((t - M.frames) / (M.lift - M.frames)));
  else if (t >= M.hop) out.lift = Math.round(CRATE_LIFT * (1 - clamp((t - M.hop) / ((M.close - M.hop) * 0.4))));
  out.glow = t < M.frames ? t / M.frames * 0.5 : t < M.hop ? 0.5 + 0.5 * clamp((t - M.frames) / (M.lift - M.frames)) : Math.max(0, 1 - (t - M.hop) / (M.close - M.hop));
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
