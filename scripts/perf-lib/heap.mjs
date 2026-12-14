// @ts-check
// 每幀配置量與 GC：
// - 配置量用 V8 的取樣配置分析器（CDP HeapProfiler.startSampling）。平均每配置 samplingInterval 位元組取一個樣，
//   每個樣依機率放大，加總就是這段時間配置的位元組數的不偏估計。加上 includeObjectsCollectedByMinorGC／MajorGC，
//   已經被回收的短命物件也算（不加的話只剩停下時還活著的物件，量不到每幀丟掉的那些）。
//   這量的是「配置了多少」，不受 GC 什麼時候跑影響；單看堆積大小的增減會被 GC 吃掉，不能用。
//   同時得到「誰配置的」：依函式與行號加總，列出前幾名。
// - GC 用 Chrome 的追蹤（devtools.timeline 類別）裡的 MinorGC／MajorGC 事件：次數、花的時間、回收的位元組。
/** @import { Browser, CDPSession, Page } from 'playwright-core' */

const SAMPLING_INTERVAL = 4096;

/** @param {CDPSession} cdp */
export async function startHeap(cdp) {
  await cdp.send('HeapProfiler.enable');
  await cdp.send('HeapProfiler.startSampling', {
    samplingInterval: SAMPLING_INTERVAL, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true,
  });
}

/**
 * @typedef {{ selfSize: number, callFrame: { functionName: string, url: string, lineNumber: number }, children: HeapNode[] }} HeapNode
 */

/**
 * 停止取樣：總配置量（位元組）與依呼叫位置加總的配置量。
 * @param {CDPSession} cdp @param {string} baseUrl
 * @returns {Promise<{ bytes: number, sites: Record<string, number> }>}
 */
export async function stopHeap(cdp, baseUrl) {
  const { profile } = /** @type {{ profile: { head: HeapNode } }} */ (await cdp.send('HeapProfiler.stopSampling'));
  await cdp.send('HeapProfiler.disable');
  let bytes = 0;
  /** @type {Record<string, number>} */
  const sites = {};
  /** @param {HeapNode} node */
  const walk = (node) => {
    bytes += node.selfSize;
    if (node.selfSize) {
      const { functionName, url, lineNumber } = node.callFrame;
      const file = url.startsWith(baseUrl) ? url.slice(baseUrl.length + 1) : url || '(native)';
      const key = `${functionName || '(anonymous)'} ${file}:${lineNumber + 1}`;
      sites[key] = (sites[key] ?? 0) + node.selfSize;
    }
    node.children.forEach(walk);
  };
  walk(profile.head);
  return { bytes, sites };
}

/** @param {Browser} browser @param {Page} page */
export const startGcTrace = (browser, page) => browser.startTracing(page, { categories: ['devtools.timeline'] });

/**
 * 停止追蹤，數這一頁（伺服器網址那個 renderer）的 GC。
 * @param {Browser} browser @param {string} baseUrl
 * @returns {Promise<{ count: number, minor: number, major: number, ms: number, freedBytes: number }>}
 */
export async function stopGcTrace(browser, baseUrl) {
  const buf = await browser.stopTracing();
  /** @type {{ name: string, pid: number, dur?: number, args?: any }[]} */
  const events = JSON.parse(buf.toString('utf8')).traceEvents ?? [];
  const pids = new Set();
  for (const e of events) {
    if (e.name !== 'TracingStartedInBrowser') continue;
    for (const f of e.args?.data?.frames ?? []) if (String(f.url).startsWith(baseUrl)) pids.add(f.processId);
  }
  if (!pids.size) {
    // 退而求其次：rAF 最多的那個程序
    /** @type {Map<number, number>} */
    const raf = new Map();
    for (const e of events) if (e.name === 'FireAnimationFrame') raf.set(e.pid, (raf.get(e.pid) ?? 0) + 1);
    const top = [...raf].sort((a, b) => b[1] - a[1])[0];
    if (top) pids.add(top[0]);
  }
  const gcs = events.filter((e) => (e.name === 'MinorGC' || e.name === 'MajorGC') && pids.has(e.pid));
  return {
    count: gcs.length,
    minor: gcs.filter((e) => e.name === 'MinorGC').length,
    major: gcs.filter((e) => e.name === 'MajorGC').length,
    ms: gcs.reduce((s, e) => s + (e.dur ?? 0), 0) / 1000,
    freedBytes: gcs.reduce((s, e) => s + Math.max(0, (e.args?.usedHeapSizeBefore ?? 0) - (e.args?.usedHeapSizeAfter ?? 0)), 0),
  };
}
