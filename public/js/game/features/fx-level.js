// @ts-check
// 特效強度的規則（純函式，不碰畫面）：四個等級、玩家的選擇、依影格時間自動選、「減少動態效果」時自動就是關、
// 而且不管選哪一級都沒有畫面閃光與震動。
// 接線在 fx.js，粒子在 fx-engine.js，數值在 content/shared/data/fx.json 的 fx.auto。

/** 由弱到強。
 * @internal test
 */
export const FX_LEVELS = /** @type {const} */ (['off', 'low', 'std', 'high']);
/** 選單上的選項：自動（依裝置）加四個等級。 */
export const FX_CHOICES = /** @type {const} */ (['auto', ...FX_LEVELS]);

/** @typedef {'off' | 'low' | 'std' | 'high'} FxLevel */
/** @typedef {'auto' | FxLevel} FxChoice */

/** @param {unknown} value @returns {value is FxLevel}
 * @internal test
 */
export function isFxLevel(value) {
  return typeof value === 'string' && /** @type {readonly string[]} */ (FX_LEVELS).includes(value);
}

/** @param {unknown} value @returns {value is FxChoice} */
export function isFxChoice(value) {
  return value === 'auto' || isFxLevel(value);
}

/** 兩個等級取比較弱的那個。 @param {FxLevel} a @param {FxLevel} b @returns {FxLevel}
 * @internal test
 */
export function weaker(a, b) {
  return FX_LEVELS.indexOf(a) <= FX_LEVELS.indexOf(b) ? a : b;
}

/** 降一級，最低降到 floor。 @param {FxLevel} level @param {FxLevel} [floor] @returns {FxLevel}
 * @internal test
 */
export function stepDown(level, floor = 'low') {
  const at = FX_LEVELS.indexOf(level);
  const min = FX_LEVELS.indexOf(floor);
  return FX_LEVELS[Math.max(Math.min(at, min), at - 1)];
}

/**
 * 讀存檔裡的設定（save.ext.fx）。壞掉或沒有的欄位當作「自動」。
 * auto 是上一次自動量到的等級，下次開遊戲先從它開始，不用每次都從頭量。
 * @param {unknown} raw
 * @returns {{ choice: FxChoice, auto: FxLevel | null }}
 */
export function parseFxSetting(raw) {
  const data = raw && typeof raw === 'object' ? /** @type {any} */ (raw) : {};
  return {
    choice: isFxChoice(data.level) ? data.level : 'auto',
    auto: data.auto === 'low' || data.auto === 'std' ? data.auto : null,
  };
}

/**
 * 要寫進存檔的樣子。
 * @param {FxChoice} choice @param {FxLevel | null} auto
 */
export function serializeFxSetting(choice, auto) {
  return auto ? { level: choice, auto } : { level: choice };
}

/**
 * 還沒量影格時間前先依裝置猜一個等級：裝置看起來很弱就從「少」開始，其他從「標準」開始。
 * 上一次量到的結果（saved）優先。自動不會選「多」，那是玩家自己要才開。
 * 「減少動態效果」不在這裡管：那是 effectiveLevel 的事（自動時直接關），這裡只記裝置跑得動哪一級。
 * @param {{ cores?: number, memory?: number, saved?: FxLevel | null }} hints
 * @returns {FxLevel}
 */
export function initialAutoLevel({ cores, memory, saved = null } = {}) {
  if (saved === 'low' || saved === 'std') return saved;
  if (Number.isFinite(cores) && /** @type {number} */ (cores) <= 2) return 'low';
  if (Number.isFinite(memory) && /** @type {number} */ (memory) <= 2) return 'low';
  return 'std';
}

/**
 * 現在實際用哪個等級：玩家選了就用玩家的；沒選（自動）用量到的。
 * 系統設定「減少動態效果」時，自動就是「關」；玩家自己選了「少」以上，照玩家選的。
 * @param {{ choice: FxChoice, auto: FxLevel, reduced?: boolean }} state
 * @returns {FxLevel}
 */
export function effectiveLevel({ choice, auto, reduced = false }) {
  if (choice !== 'auto') return choice;
  return reduced ? 'off' : auto;
}

/**
 * 畫面閃光與震動能不能出現：等級本身要有（fx.json 的 levels.<等級>.screen），而且系統沒開「減少動態效果」。
 * 開了「減少動態效果」時，不管玩家手動選哪一級都不閃、不震；粒子照玩家選的量（那是 effectiveLevel 的事）。
 * @param {{ level: FxLevel, levels?: Record<string, { screen?: number | boolean }>, reduced?: boolean }} state
 */
export function screenEffects({ level, levels, reduced = false }) {
  return !reduced && Boolean(levels?.[level]?.screen);
}

/** @param {number[]} values */
export function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const DEFAULT_AUTO = {
  warmupMs: 800, // 剛進遊戲在載圖、排版，不算
  windowMs: 2500, // 每 2.5 秒看一次
  minSamples: 30,
  slowMs: 22, // 影格時間的中位數超過這個（約 45 FPS 以下）算慢
  fastMs: 17.5, // 低於這個（約 57 FPS 以上）算順
  strikes: 2, // 第一次之後，要連續幾個慢的視窗才再降
  ignoreMs: 250, // 比這個還長的間隔是分頁被切到背景或卡住，丟掉重新量
  upgrade: true, // 從「少」猜起、第一個視窗很順時，可不可以升回「標準」（上次是量出來的「少」就不升）
};

/**
 * 自動等級的調節器：每一幀把時間戳丟進來，回傳「要換成哪個等級」或 null。
 * - 前幾秒（第一個視窗）量到慢，馬上降一級；量到很順而且是從「少」猜起的（options.upgrade），升回「標準」（只升這一次）。
 * - 之後連續 strikes 個視窗都慢，再降一級。最低到「少」，不會自己關掉，也不會自己升到「多」。
 * @param {FxLevel} start
 * @param {Partial<typeof DEFAULT_AUTO>} [options]
 */
export function createGovernor(start, options = {}) {
  const cfg = { ...DEFAULT_AUTO, ...options };
  /** @type {number[]} */
  let samples = [];
  let last = /** @type {number | null} */ (null);
  let startedAt = /** @type {number | null} */ (null);
  let windowStart = 0;
  let windows = 0;
  let slow = 0;
  let lowered = false;

  const state = {
    /** @type {FxLevel} */
    level: start === 'high' || start === 'off' ? 'std' : start,
    /** 最近一個視窗的影格時間中位數（ms），還沒量完是 null */
    frameMs: /** @type {number | null} */ (null),
    /** 量完幾個視窗了 */
    get windows() { return windows; },

    /** 暫停之後（回標題、分頁切走）重新開始量。 */
    reset() {
      samples = [];
      last = null;
      startedAt = null;
      slow = 0;
    },

    /**
     * @param {number} now performance.now()
     * @returns {FxLevel | null} 等級有變才回傳
     */
    push(now) {
      if (last === null || startedAt === null) {
        last = now;
        startedAt = now;
        windowStart = now + cfg.warmupMs;
        return null;
      }
      const delta = now - last;
      last = now;
      if (delta > cfg.ignoreMs || delta < 0) {
        samples = [];
        windowStart = Math.max(windowStart, now);
        return null;
      }
      if (now < windowStart) return null;
      samples.push(delta);
      if (now - windowStart < cfg.windowMs || samples.length < cfg.minSamples) return null;

      const mid = median(samples);
      samples = [];
      windowStart = now;
      windows += 1;
      state.frameMs = mid;
      const first = windows === 1;
      if (mid > cfg.slowMs) {
        slow += 1;
        if (first || slow >= cfg.strikes) {
          slow = 0;
          const next = stepDown(state.level, 'low');
          if (next !== state.level) {
            state.level = next;
            lowered = true;
            return next;
          }
        }
        return null;
      }
      slow = 0;
      if (first && cfg.upgrade && !lowered && state.level === 'low' && mid <= cfg.fastMs) {
        state.level = 'std';
        return 'std';
      }
      return null;
    },
  };
  return state;
}
