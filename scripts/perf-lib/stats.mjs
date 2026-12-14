// @ts-check
// 量測數字的整理：每幀時間的分位數、每一輪的指標、多輪之間的中位數與變動幅度、印成表。

/** 每個指標：名稱、單位、小數位數、印在表上的欄名。 */
export const METRICS = /** @type {const} */ ([
  { key: 'frameMean', label: '幀平均', unit: 'ms', digits: 3 },
  { key: 'frameP50', label: 'p50', unit: 'ms', digits: 3 },
  { key: 'frameP95', label: 'p95', unit: 'ms', digits: 3 },
  { key: 'frameMax', label: 'max', unit: 'ms', digits: 2 },
  { key: 'rafPerSec', label: 'rAF/s', unit: '次', digits: 1 },
  { key: 'allocKBPerFrame', label: 'KB/幀', unit: 'KB', digits: 1 },
  { key: 'gcPerMin', label: 'GC/分', unit: '次', digits: 1 },
  { key: 'gcMsPerMin', label: 'GC ms/分', unit: 'ms', digits: 1 },
  { key: 'getPerMin', label: 'get/分', unit: '次', digits: 1 },
  { key: 'setPerMin', label: 'set/分', unit: '次', digits: 1 },
]);

/** @typedef {Record<(typeof METRICS)[number]['key'], number> & { frames: number, removePerMin: number, hidden?: boolean }} RunMetrics */

/** @param {number[]} sorted @param {number} q */
export function quantile(sorted, q) {
  if (!sorted.length) return 0;
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (at - lo);
}

/** @param {number[]} values */
export const median = (values) => quantile([...values].sort((a, b) => a - b), 0.5);

/**
 * 探針記下的 [時間戳, 毫秒, 時間戳, 毫秒, …] → 每幀 JS 時間的統計。
 * @param {number[]} flat
 */
export function frameStats(flat) {
  const ms = [];
  for (let i = 1; i < flat.length; i += 2) ms.push(flat[i]);
  const sorted = ms.sort((a, b) => a - b);
  const sum = sorted.reduce((s, v) => s + v, 0);
  return { frames: sorted.length, mean: sorted.length ? sum / sorted.length : 0, p50: quantile(sorted, 0.5), p95: quantile(sorted, 0.95), max: sorted.at(-1) ?? 0 };
}

/**
 * 多輪的同一個指標 → 中位數、最小、最大、變動幅度（(最大 − 最小) ÷ 中位數）。
 * @param {number[]} values
 */
export function spreadOf(values) {
  const med = median(values);
  const min = Math.min(...values);
  const max = Math.max(...values);
  return { median: med, min, max, spread: med ? (max - min) / med : 0 };
}

/** @param {RunMetrics[]} runs */
export function summarize(runs) {
  return Object.fromEntries(METRICS.map(({ key }) => [key, spreadOf(runs.map((r) => r[key]))]));
}

/** @param {number} v @param {number} digits */
const fmt = (v, digits) => (Number.isFinite(v) ? v.toFixed(digits) : '-');

/** @param {string[][]} rows */
export function table(rows) {
  const width = (/** @type {string} */ s) => [...s].reduce((w, ch) => w + (/[⺀-￿]/.test(ch) ? 2 : 1), 0);
  const cols = rows[0].map((_, i) => Math.max(...rows.map((r) => width(r[i]))));
  return rows.map((r) => r.map((cell, i) => (i === 0 ? cell + ' '.repeat(cols[i] - width(cell)) : ' '.repeat(cols[i] - width(cell)) + cell)).join('  ')).join('\n');
}

/**
 * 主表：每個場景一列，各指標的中位數；第二張表：同樣的格子放多輪的變動幅度（%）。
 * @param {{ id: string, summary: Record<string, { median: number, spread: number }> }[]} scenarios
 */
export function formatTables(scenarios) {
  const head = ['場景', ...METRICS.map((m) => m.label)];
  const values = scenarios.map((s) => [s.id, ...METRICS.map((m) => fmt(s.summary[m.key].median, m.digits))]);
  const spreads = scenarios.map((s) => [s.id, ...METRICS.map((m) => `${fmt(100 * s.summary[m.key].spread, 0)}%`)]);
  return `${table([head, ...values])}\n\n多輪之間的變動幅度（(最大 − 最小) ÷ 中位數）：\n${table([head, ...spreads])}`;
}

/**
 * 跟另一份結果（例如 test/perf/baseline.json）比：每格印「新 / 舊（差 %）」，差距在兩邊變動幅度之內的標 ~（看不出差別）。
 * @param {{ id: string, summary: Record<string, { median: number, spread: number }> }[]} now
 * @param {Record<string, { summary: Record<string, { median: number, spread: number }> }>} before
 */
export function formatAgainst(now, before) {
  const head = ['場景', ...METRICS.map((m) => m.label)];
  const rows = now.filter((s) => before[s.id]).map((s) => [s.id, ...METRICS.map((m) => {
    const a = before[s.id].summary[m.key];
    const b = s.summary[m.key];
    if (!a) return '-';
    const delta = a.median ? (b.median - a.median) / a.median : 0;
    const noise = Math.max(a.spread, b.spread, 0.02);
    const sign = delta > 0 ? '+' : '';
    return `${fmt(b.median, m.digits)} (${sign}${fmt(100 * delta, 0)}%${Math.abs(delta) <= noise ? '~' : ''})`;
  })]);
  return table([head, ...rows]);
}
