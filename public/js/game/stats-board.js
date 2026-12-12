// @ts-check
// 開發者房間的統計看板：讀 Simple Analytics 的公開統計（沒有 key），驗證回應、排好要顯示的列，以及定時重新讀取。
// 這裡不碰 DOM：面板在 features/devroom/stats.js。
// - 只讀一個固定網址；只留瀏覽、訪客與遊戲自己送的事件（allowlist），其他事件名稱一律略過、不顯示。
// - 正式外連只在正式網站的 origin、而且不是測試網址時才開；其他環境用示範資料或注入的讀取函式。

/**
 * 固定的公開統計網址（近 30 天，含今天；end=today 才包含今天）。
 * 回應裡的 end 欄位會標成昨天 23:59:59.999，但同一時間查 end=today 的數字比 end=yesterday 多，start=today&end=today 也查得到當天的數字，
 * 所以今天的資料有算進去。不要照回應的 end 欄位把網址或「含今天」的說明改掉。
 */
export const STATS_URL = 'https://simpleanalytics.com/pixel-postmortem.pages.dev.json?version=6&fields=pageviews,visitors&events=*&start=today-30d&end=today';
/** 只有這個 origin 會連到真的統計服務。 */
export const SITE_ORIGIN = 'https://pixel-postmortem.pages.dev';
/** 每次載入自動送的量測：放在最下面另一組。 */
export const AUTO_EVENTS = Object.freeze(['play_language_detected', 'viewport_measured', 'load_perf_measured']);
/** 回應的上限：事件最多幾筆、名稱最長幾個字、JSON 本體最多幾個位元組。 */
export const LIMITS = Object.freeze({ events: 1000, name: 200, bytes: 512 * 1024 });
/**
 * 時間：每 60 秒重新讀取、8 秒逾時（含讀完 body）；連續失敗 3 次停自動重試。
 * 被限流：讀得到 Retry-After 就照它等（不截短）；讀不到時至少等 2 分鐘、之後加倍，最多 30 分鐘。
 */
export const TIMING = Object.freeze({ intervalMs: 60_000, timeoutMs: 8_000, rateMinMs: 120_000, rateMaxMs: 1_800_000, maxFailures: 3 });
/** setTimeout 一次能等的最長毫秒數（2^31 - 1）；比這更久的等待分段排，每段醒來再看到期了沒。 */
export const MAX_TIMER_MS = 2_147_483_647;
/** fetch 的選項：簡單的 CORS GET，不帶憑證、不送 Referer、不跟轉址、不用快取，不加自訂標頭。 */
export const FETCH_INIT = Object.freeze({
  method: 'GET', mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store',
});

const NAME = /^[a-z0-9_]+$/;
const TEST_PARAMS = /** @type {const} */ ([['track', '0'], ['mute', '1'], ['test', '1'], ['edit', '1']]);

/**
 * @typedef {{ name: string, total: number }} StatsRow
 * @typedef {{ pageviews: number, visitors: number, events: StatsRow[], auto: StatsRow[] }} StatsData
 * @typedef {'network' | 'timeout' | 'http' | 'rate' | 'locked' | 'shape'} FailReason
 * @typedef {{ ok: true, data: StatsData } | { ok: false, reason: FailReason, retryAfterMs?: number | null }} LoadResult
 * @typedef {(url: string, init: RequestInit) => Promise<Response>} Fetcher
 * @typedef {{ status: 'loading' | 'ready' | 'error', data: StatsData | null, readAt: number | null, stale: boolean,
 *   busy: boolean, reason: FailReason | 'wait' | null, halted: boolean, waitUntil: number }} FeedState
 * @typedef {{ until: number, strikes: number }} Cooldown 被限流後最早什麼時候可以再讀（同一頁的看板共用）、連續被限流幾次
 */

/**
 * 能不能連到真的統計服務：origin 完全等於正式網站，而且網址沒有測試參數、不是自動化的瀏覽器。
 * 同一個參數出現好幾次時，只要其中一個是停用的值就不連（例如 ?track=1&track=0）。
 * @param {Pick<Location, 'origin' | 'search'>} location @param {boolean} webdriver
 */
export function liveAllowed(location, webdriver) {
  if (webdriver || location.origin !== SITE_ORIGIN) return false;
  const params = new URLSearchParams(location.search);
  return !TEST_PARAMS.some(([key, value]) => params.getAll(key).includes(value));
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 非負的安全整數（0 也算；字串、浮點數、超過安全整數都不算）。 @param {unknown} value @returns {value is number} */
export function isCount(value) {
  return Number.isSafeInteger(value) && /** @type {number} */ (value) >= 0;
}

/** @param {Record<string, unknown>} record @param {string} key */
const own = (record, key) => (Object.hasOwn(record, key) ? record[key] : undefined);

/**
 * 驗證回應並重建只含要顯示的資料。頂層形狀不對（不是物件、ok 不是 true、瀏覽或訪客不是非負整數、events 不是陣列或超過上限）回傳 null。
 * 事件：名稱不在 known 裡、名稱格式不對或太長、次數不是非負整數的列略過；同一個名稱只取第一列，不相加。
 * 次數由多到少排；同次數照 known 的順序。每次載入自動送的量測另外一組。
 * @param {unknown} raw @param {readonly string[]} known 遊戲會送的事件（analytics.json 的 events）
 * @returns {StatsData | null}
 */
export function parseStats(raw, known) {
  if (!isRecord(raw) || own(raw, 'ok') !== true) return null;
  const pageviews = own(raw, 'pageviews');
  const visitors = own(raw, 'visitors');
  const events = own(raw, 'events');
  if (!isCount(pageviews) || !isCount(visitors) || !Array.isArray(events) || events.length > LIMITS.events) return null;
  const order = new Map(known.map((name, i) => [name, i]));
  /** @type {Map<string, number>} */
  const totals = new Map();
  for (const row of events) {
    if (!isRecord(row)) continue;
    const name = own(row, 'name');
    const total = own(row, 'total');
    if (typeof name !== 'string' || name.length > LIMITS.name || !NAME.test(name)) continue;
    if (!order.has(name) || totals.has(name) || !isCount(total)) continue;
    totals.set(name, total);
  }
  const rows = [...totals].map(([name, total]) => ({ name, total }))
    .sort((a, b) => b.total - a.total || /** @type {number} */ (order.get(a.name)) - /** @type {number} */ (order.get(b.name)));
  const auto = new Set(AUTO_EVENTS);
  return {
    pageviews,
    visitors,
    events: rows.filter((row) => !auto.has(row.name)),
    auto: rows.filter((row) => auto.has(row.name)),
  };
}

/** Retry-After：秒數或 HTTP 日期；讀不懂回傳 null。 @param {string | null | undefined} value @param {number} now */
export function retryAfterMs(value, now) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const text = value.trim();
  if (/^\d+$/.test(text)) return Number(text) * 1000;
  const at = Date.parse(text);
  return Number.isFinite(at) ? Math.max(0, at - now) : null;
}

/** 不讀的回應本體：取消，讓還在下載的部分停下來。 @param {Response} response */
export function discardBody(response) {
  try {
    const body = response.body;
    if (body && !body.locked) void body.cancel().catch(() => {});
  } catch { /* 沒有 body 或不能取消：不用處理 */ }
}

/**
 * 讀完 body，超過 limit 個位元組就中止並丟錯（照實際收到的位元組算，不信 Content-Length）。
 * signal 中止時取消讀取並丟錯（body 卡住也不會一直等下去）。
 * @param {Response} response @param {number} limit @param {AbortSignal} [signal]
 */
export async function readLimited(response, limit, signal) {
  if (signal?.aborted) {
    discardBody(response);
    throw new Error('aborted');
  }
  /** @type {Promise<never>} */
  let aborted = new Promise(() => {});
  /** @type {() => void} */
  let onAbort = () => {};
  if (signal) {
    aborted = new Promise((_, reject) => {
      onAbort = () => reject(new Error('aborted'));
      signal.addEventListener('abort', onAbort, { once: true });
    });
    aborted.catch(() => {});
  }
  const reader = response.body?.getReader?.();
  try {
    if (!reader) {
      const text = await Promise.race([response.text(), aborted]);
      if (new TextEncoder().encode(text).byteLength > limit) throw new Error('too large');
      return text;
    }
    /** @type {Uint8Array[]} */
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), aborted]);
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new Error('too large');
      chunks.push(value);
    }
    return decode(chunks, size);
  } catch (error) {
    if (reader) void reader.cancel().catch(() => {});
    throw error;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}

/** @param {Uint8Array[]} chunks @param {number} size */
function decode(chunks, size) {
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/**
 * 讀一次統計：只用固定網址與固定選項。任何失敗都回傳 { ok: false, reason }，不會丟錯。
 * @param {Fetcher} fetcher @param {readonly string[]} known @param {AbortSignal} signal @param {() => number} [now]
 * @returns {Promise<LoadResult>}
 */
export async function loadStats(fetcher, known, signal, now = Date.now) {
  /** @type {Response} */
  let response;
  try {
    response = await fetcher(STATS_URL, { ...FETCH_INIT, signal });
  } catch {
    return { ok: false, reason: signal.aborted ? 'timeout' : 'network' };
  }
  if (!response.ok) {
    // 錯誤狀態只看狀態碼與標頭，本體不讀：取消掉，不留在途的下載
    let header = null;
    if (response.status === 429) {
      try { header = response.headers.get('Retry-After'); } catch { /* 讀不到標頭就用預設的等待 */ }
    }
    discardBody(response);
    if (response.status === 429) return { ok: false, reason: 'rate', retryAfterMs: retryAfterMs(header, now()) };
    return { ok: false, reason: response.status === 423 ? 'locked' : 'http' };
  }
  /** @type {unknown} */
  let raw;
  try {
    raw = JSON.parse(await readLimited(response, LIMITS.bytes, signal));
  } catch {
    return { ok: false, reason: signal.aborted ? 'timeout' : 'shape' };
  }
  const data = parseStats(raw, known);
  return data ? { ok: true, data } : { ok: false, reason: 'shape' };
}

/**
 * 開發版與測試用的示範資料（不連線）：瀏覽、訪客與每個已知事件都給一個固定的數字。
 * @param {readonly string[]} known @returns {StatsData}
 */
export function sampleStats(known) {
  const events = known.map((name, i) => ({ name, total: ((i * 37 + 11) % 90) + 1 }));
  return /** @type {StatsData} */ (parseStats({ ok: true, pageviews: 120, visitors: 64, events }, known));
}

/** 新的限流冷卻（同一頁的看板共用同一個，關掉再打開也要遵守）。 @returns {Cooldown} */
export function createCooldown() {
  return { until: 0, strikes: 0 };
}

/**
 * 定時讀取：打開就讀，成功後每 60 秒再讀；同一時間只有一個請求；逾時就讓那次請求作廢（晚到的結果不用）；失敗保留上一次的數字並標成過期。
 * 被限流時照 cooldown 等，冷卻中手動重試也不送。423 或連續失敗 3 次停自動重試（這個面板），按重試還能再讀。
 * 讀取函式回了 429：不管面板還在不在、分頁在不在背景、這次請求是不是已經作廢，都先記進共用冷卻，之後才決定要不要更新畫面。
 * 送出、套用結果、排下一次之前都先看 isActive（面板還在）與 isHidden（分頁在背景）：面板不在就停，分頁在背景就暫停。
 * 等待超過計時器上限（約 24.8 天）時分段排：每段醒來還沒到期就再排下一段，不送請求。
 * pause()（分頁隱藏、pagehide）停計時與在途請求；resume() 沿用原本排定的時間，還在冷卻就先寫要等到什麼時候；stop() 之後什麼都不做。
 * @param {{ load: (signal: AbortSignal) => Promise<LoadResult>, onChange: (state: FeedState) => void, cooldown?: Cooldown,
 *   isActive?: () => boolean, isHidden?: () => boolean, onInactive?: () => void,
 *   now?: () => number, setTimer?: (fn: () => void, ms: number) => any, clearTimer?: (id: any) => void, timing?: typeof TIMING }} opts
 */
export function createStatsFeed({
  load, onChange, cooldown = createCooldown(), isActive = () => true, isHidden = () => false, onInactive = () => {},
  now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, timing = TIMING,
}) {
  /** @type {FeedState} */
  const state = { status: 'loading', data: null, readAt: null, stale: false, busy: false, reason: null, halted: false, waitUntil: cooldown.until };
  let gen = 0;
  /** @type {any} */
  let timer = null;
  /** @type {any} */
  let deadline = null;
  /** @type {AbortController | null} */
  let controller = null;
  /** @type {FeedState['status']} */
  let before = state.status;
  let stopped = false;
  let paused = false;
  let failures = 0;
  let nextAt = 0;

  const emit = () => { if (!stopped) onChange({ ...state }); };

  function clearSchedule() {
    if (timer !== null) clearTimer(timer);
    timer = null;
  }

  /** 中止在途的請求；它的回應晚到也會被丟掉（代次已經換了）。 */
  function cancelRequest() {
    if (deadline !== null) clearTimer(deadline);
    deadline = null;
    controller?.abort();
    controller = null;
    if (!state.busy) return;
    gen += 1;
    state.busy = false;
    state.status = before;
    nextAt = Math.min(nextAt, now()); // 被中止的那次不算，回來時可以馬上再讀
  }

  /** 還能不能繼續：面板不在了就整個停掉，分頁在背景就暫停。 */
  function usable() {
    if (stopped) return false;
    if (!isActive()) {
      api.stop();
      onInactive();
      return false;
    }
    if (isHidden()) {
      api.pause();
      return false;
    }
    return true;
  }

  /** 排在 at 讀下一次；離 at 超過計時器上限就先排一段，醒來還沒到 at 就再排下一段。 @param {number} at */
  function schedule(at) {
    clearSchedule();
    nextAt = at;
    if (state.halted || stopped || paused || !usable()) return;
    timer = setTimer(() => {
      timer = null;
      if (now() < at) schedule(at);
      else void request(false);
    }, Math.min(MAX_TIMER_MS, Math.max(0, at - now())));
  }

  /** 被限流：把要等到什麼時候記進共用冷卻（有 Retry-After 照它，沒有就退避）。 @param {Extract<LoadResult, { ok: false }>} result */
  function noteRate(result) {
    if (result.reason !== 'rate') return;
    cooldown.strikes += 1;
    const header = result.retryAfterMs;
    const wait = typeof header === 'number' && Number.isFinite(header) && header >= 0
      ? header
      : Math.min(timing.rateMaxMs, timing.rateMinMs * 2 ** (cooldown.strikes - 1));
    cooldown.until = Math.max(cooldown.until, now() + wait);
  }

  /** @param {Extract<LoadResult, { ok: false }>} result */
  function failed(result) {
    failures += 1;
    Object.assign(state, { status: 'error', stale: Boolean(state.data), reason: result.reason });
    state.waitUntil = cooldown.until;
    if (result.reason === 'locked' || failures >= timing.maxFailures) state.halted = true;
    schedule(Math.max(now() + timing.intervalMs, cooldown.until));
  }

  /** 冷卻中：不送，畫面寫要等到什麼時候；自動模式排在冷卻結束。 @param {boolean} manual */
  function coolingDown(manual) {
    state.waitUntil = cooldown.until;
    state.reason = 'wait';
    if (state.status === 'loading') state.status = 'error';
    if (!manual) schedule(Math.max(nextAt, cooldown.until));
    emit();
  }

  /** @param {boolean} manual */
  async function request(manual) {
    if (stopped || paused || state.busy || !usable()) return;
    if (now() < cooldown.until) {
      coolingDown(manual);
      return;
    }
    clearSchedule();
    const mine = ++gen;
    const ctl = new AbortController();
    controller = ctl;
    before = state.status;
    state.busy = true;
    if (!state.data) state.status = 'loading';
    nextAt = now() + timing.intervalMs;
    deadline = setTimer(() => timedOut(mine), timing.timeoutMs);
    emit();
    /** @type {LoadResult} */
    let result;
    try {
      result = await load(ctl.signal);
    } catch {
      result = { ok: false, reason: ctl.signal.aborted ? 'timeout' : 'network' };
    }
    ctl.abort(); // 讀完了：還沒讀完的本體（如果有）一起停掉
    // 限流先記下來：就算這次的結果不用，關掉再打開或回到前景也要等
    if (!result.ok) noteRate(/** @type {Extract<LoadResult, { ok: false }>} */ (result));
    if (mine !== gen || stopped) return; // 舊的回應、逾時作廢，或已經關掉
    if (!usable()) return; // 面板不在或分頁在背景：這次的結果不用
    finishRequest();
    if (!result.ok) {
      failed(/** @type {Extract<LoadResult, { ok: false }>} */ (result));
    } else {
      Object.assign(state, { status: 'ready', data: result.data, readAt: now(), stale: false, reason: null, halted: false, waitUntil: cooldown.until });
      failures = 0;
      cooldown.strikes = 0;
      schedule(now() + timing.intervalMs);
    }
    emit();
  }

  /** 這次請求結束：清逾時計時與 controller。 */
  function finishRequest() {
    if (deadline !== null) clearTimer(deadline);
    deadline = null;
    controller = null;
    state.busy = false;
  }

  /** 逾時：中止請求、讓這一代作廢（讀取函式不理 signal、之後才回來，結果也不用），當成一次失敗。 @param {number} mine */
  function timedOut(mine) {
    deadline = null;
    if (mine !== gen || stopped || !usable()) return;
    controller?.abort();
    gen += 1;
    finishRequest();
    failed({ ok: false, reason: 'timeout' });
    emit();
  }

  const api = {
    /** 開始：馬上讀一次。 */
    start() { void request(false); },
    /** 按「重試」。 */
    read() { return request(true); },
    /** 分頁隱藏、pagehide：停計時與在途請求。 */
    pause() {
      if (stopped || paused) return;
      paused = true;
      clearSchedule();
      const busy = state.busy;
      cancelRequest();
      if (busy) emit();
    },
    /** 分頁回來：照原本排定的時間繼續；還在冷卻就先寫要等到什麼時候，到期才讀。 */
    resume() {
      if (stopped || !paused) return;
      paused = false;
      if (state.halted) return;
      if (now() < cooldown.until) coolingDown(false);
      else schedule(nextAt);
    },
    /** 關掉：停計時、中止在途請求，之後的回應與計時都不理。 */
    stop() {
      if (stopped) return;
      clearSchedule();
      cancelRequest();
      stopped = true;
    },
    get state() { return { ...state }; },
  };
  return api;
}
