// @ts-check
// 開發者小房間的水晶球：製作紀錄面板。
// 不是獨立的功能模組（不在 features/index.js），由 features/devroom.js 在玩家調查水晶球時呼叫：
//   import { openMakingPanel } from './devroom-making.js';
//   openMakingPanel(ctx, { onClose })
// 三屏：大數字 → 兩個版本 → 依模型的 token 與預估成本。
// 大數字以製作者的算法為準：Agent 工作時數（每個對話各自算再相加）＋製作者投入（試玩、指揮、決策，推算；兩個階段）＝合計；
// 「經過時間」（所有對話疊成一條時間線，同時進行的只算一次）放在下面一行小字。
// 里程碑的列表收進告示板的時間軸，這裡只留數字；buildMaking 仍整理 groups（給測試與之後用）。
// 數字一律從 content.making（rooms/devroom/making.json，事先統計好的）讀；謝幕數字的改版與「要不要公開美元」在 content.devroom.making。
// 字在 i18n 的 making 命名空間（making.panel.*）與 devroom 命名空間（devroom.making.*）。
// 上半部是純函式（測試在 test/devroom-making.test.js），下半部是畫面。
/** @import { Ctx } from '../../../../types/ctx' */
import { el, stopKeys } from '../../engine/dom.js';

const PANEL_ID = 'devroom-making';
/** 三屏，照順序。 */
export const SCREENS = /** @type {const} */ (['numbers', 'versions', 'models']);
const SWIPE_PX = 56;
/** 依模型的橫條顏色（CSS class）。 */
const AGENT_TONE = /** @type {Record<string, string>} */ ({ claude: 'gold', codex: 'cyan', gemini: 'lime' });
/** 價格來源的連結文字（i18n key）。 */
const VENDOR_KEY = /** @type {Record<string, string>} */ ({
  claude: 'making.panel.vendor.claude', codex: 'making.panel.vendor.codex', gemini: 'making.panel.vendor.gemini',
});

// ── 純函式 ──

/** @param {unknown} n */
const num = (n) => (typeof n === 'number' && Number.isFinite(n) ? n : null);

/** 有效數字 digits 位、去掉多的 0：20.66 → "20.7"、5.979 → "5.98"、2620 → "2620"。 @param {number} x @param {number} digits */
function sig(x, digits) {
  if (x === 0) return '0';
  const whole = Math.floor(Math.log10(Math.abs(x))) + 1;
  const decimals = Math.max(0, digits - whole);
  return String(Number(x.toFixed(decimals)));
}

/** 千分位逗號。 @param {number} n */
export function groupDigits(n) {
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * 大數字：繁中用萬、億（2066174345 → "20.7 億"），英文用 K、M、B（→ "2.07B"）。三位有效數字。
 * 一萬（英文一千）以下照寫、加千分位。不是數字就回傳 "—"。
 * @param {unknown} value @param {string} [lang]
 */
export function formatBig(value, lang = 'zh-TW') {
  const n = num(value);
  if (n === null) return '—';
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(n);
  const units = lang === 'en'
    ? /** @type {[number, string][]} */ ([[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']])
    : /** @type {[number, string][]} */ ([[1e12, ' 兆'], [1e8, ' 億'], [1e4, ' 萬']]);
  // 門檻略小於 1：999.96M 四捨五入後是 1B，就寫 "1B" 而不是 "1000M"
  for (const [size, unit] of units) {
    if (a >= size * 0.9995) return `${sign}${sig(a / size, 3)}${unit}`;
  }
  return `${sign}${groupDigits(a)}`;
}

/** 小時數：36 → "36"、73.6 → "73.6"（最多一位小數）。不是數字回傳 "—"。 @param {unknown} value */
export function formatHours(value) {
  const n = num(value);
  return n === null ? '—' : String(Math.round(n * 10) / 10);
}

const USD = 'US$';

/**
 * 美元，一律寫 US$（只寫 $ 容易被看成新台幣）：100 以上取整數加千分位（"US$1,077"），以下兩位小數（"US$7.77"）；
 * 0 寫成 "< US$0.01"（統計時四捨五入後是 0，實際不是 0）。不是數字回傳 "—"。
 * @param {unknown} value
 */
export function formatUsd(value) {
  const n = num(value);
  if (n === null) return '—';
  if (n <= 0) return `< ${USD}0.01`;
  if (n >= 100) return `${USD}${groupDigits(n)}`;
  return `${USD}${n.toFixed(2)}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-05 22:04" → { md: "12/5" 或 "Dec 5", time: "22:04" }。 @param {unknown} text @param {string} lang */
function splitStamp(text, lang) {
  const m = typeof text === 'string' ? /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2}))?/.exec(text) : null;
  if (!m) return null;
  const month = Number(m[2]);
  const day = Number(m[3]);
  const md = lang === 'en' ? `${MONTHS[month - 1] ?? month} ${day}` : `${month}/${day}`;
  return { md, time: m[4] ?? '' };
}

/**
 * 里程碑的起訖：同一天寫 "12/6 16:15–16:38"，跨天寫 "12/5 22:04 – 12/6 16:14"；英文月份用縮寫（"Dec 6, 16:15–16:38"）。
 * 缺一邊就只寫有的那邊；兩邊都沒有回傳 ""。
 * @param {unknown} start @param {unknown} end @param {string} [lang]
 */
export function formatRange(start, end, lang = 'zh-TW') {
  const a = splitStamp(start, lang);
  const b = splitStamp(end, lang);
  const join = (/** @type {{ md: string, time: string }} */ s) => (s.time ? `${s.md}${lang === 'en' ? ',' : ''} ${s.time}` : s.md);
  if (a && b) {
    if (a.md === b.md) return a.time && b.time ? `${join(a)}–${b.time}` : a.md;
    return `${join(a)} – ${join(b)}`;
  }
  return a ? join(a) : b ? join(b) : '';
}

/** 0–1 之間的比例（給橫條的長度）。分母是 0 或不是數字就回傳 0。 @param {unknown} value @param {number} peak */
export function ratio(value, peak) {
  const n = num(value);
  if (n === null || !(peak > 0)) return 0;
  return Math.max(0, Math.min(1, n / peak));
}

const arr = (/** @type {unknown} */ v) => (Array.isArray(v) ? v : []);
/** 四捨五入到一位小數（時數相加用，避免 0.1 + 0.2 的尾數）。 @param {number} x */
const round1 = (x) => Math.round(x * 10) / 10;

/**
 * 製作者投入（試玩、指揮、決策，推算）：每個階段的小時數（已含沒有對話紀錄的線下時數）與合計。沒有 time.maker 就沒有階段、合計是 null。
 * @param {any} m
 */
function makerTime(m) {
  const maker = m.time?.maker && typeof m.time.maker === 'object' ? m.time.maker : {};
  const phases = arr(maker.phases).filter((p) => p && typeof p === 'object' && num(p.hours) !== null)
    .map((p) => ({ id: String(p.id ?? ''), hours: /** @type {number} */ (num(p.hours)), offlineHours: num(p.offlineHours) ?? 0 }));
  return {
    phases,
    total: phases.length ? round1(phases.reduce((sum, p) => sum + p.hours, 0)) : null,
    estimated: maker.estimated !== false,
  };
}

/** 「兩個版本」那一頁的順序：先多人版（12/8 上台），再單人版。 */
export const VERSION_IDS = /** @type {const} */ (['staged', 'public']);

/**
 * 一個版本從 making.json 讀到的原始欄位：單人版讀 time.public（agentHours、makerHours、totalHours、makerEstimated），
 * 多人版只有 phases 裡同 id 的 agentHours。
 * @param {any} m @param {string} id
 * @returns {{ agentHours: number | null, makerHours: number | null, totalHours: number | null, estimated: boolean }}
 */
function versionSource(m, id) {
  if (id !== 'public') {
    const phase = arr(m.phases).find((p) => p && typeof p === 'object' && p.id === id);
    return { agentHours: num(phase?.agentHours), makerHours: null, totalHours: null, estimated: true };
  }
  const pub = m.time?.public && typeof m.time.public === 'object' ? m.time.public : {};
  return { agentHours: num(pub.agentHours), makerHours: num(pub.makerHours), totalHours: num(pub.totalHours), estimated: pub.makerEstimated !== false };
}

/**
 * 一個版本的時間：Agent 時數＋製作者投入（那個階段，含線下）＝合計。
 * 製作者投入、合計有現成的就用（單人版的 time.public），沒有就用 time.maker 的同一階段、自己相加。
 * 沒有 Agent 時數就是 null（那一框不畫）；沒有製作者投入就只給 Agent 時數。
 * @param {any} m @param {ReturnType<typeof makerTime>} maker @param {string} id
 */
function versionTimeOf(m, maker, id) {
  const src = versionSource(m, id);
  if (src.agentHours === null) return null;
  const makerPhase = maker.phases.find((p) => p.id === id);
  const hours = src.makerHours ?? makerPhase?.hours ?? null;
  return {
    id,
    agentHours: src.agentHours,
    makerHours: hours,
    offlineHours: hours === null ? 0 : makerPhase?.offlineHours ?? 0,
    estimated: src.estimated && maker.estimated,
    totalHours: hours === null ? null : src.totalHours ?? round1(src.agentHours + hours),
  };
}

/** @param {any} m */
function makingTimes(m) {
  const numbers = {
    days: num(m.calendar?.days),
    activeHours: num(m.time?.activeHours),
    agentHours: num(m.time?.agentHours),
  };
  const extras = {
    tokens: num(m.tokensAllAgents) ?? num(m.claude?.total),
    pixellab: num(m.counts?.pixellabGenerations),
    commits: num(m.counts?.commits),
    workers: num(m.counts?.workers),
  };
  const maker = makerTime(m);
  const versionTimes = VERSION_IDS.flatMap((id) => {
    const time = versionTimeOf(m, maker, id);
    return time ? [time] : [];
  });
  // 整個專案的時間：Agent 工作時數（兩個階段）＋製作者投入（兩個階段，含線下）＝合計
  const totals = numbers.agentHours === null ? null : {
    agentHours: numbers.agentHours,
    makerHours: maker.total,
    makerPhases: maker.phases,
    estimated: maker.estimated,
    totalHours: maker.total === null ? null : round1(numbers.agentHours + maker.total),
  };
  return { numbers, extras, totals, versionTimes };
}

/** @param {any} m @param {boolean} showCost */
function makingPhases(m, showCost) {
  const phaseList = arr(m.phases).filter((p) => p && typeof p === 'object');
  const phasePeak = Math.max(0, ...phaseList.map((p) => num(p.activeHours) ?? 0));
  const phases = phaseList.map((p) => ({
    id: String(p.id ?? ''),
    labelKey: typeof p.labelKey === 'string' ? p.labelKey : `making.phase.${p.id}`,
    start: p.start ?? null,
    end: p.end ?? null,
    activeHours: num(p.activeHours),
    tokens: num(p.tokensAllAgents) ?? num(p.claude?.total),
    cost: showCost ? num(p.costUsdAllAgents) ?? num(p.claude?.costUsd) : null,
    ratio: ratio(p.activeHours, phasePeak),
  }));

  const milestones = arr(m.milestones).filter((s) => s && typeof s === 'object').map((s) => ({
    id: String(s.id ?? ''),
    phase: s.phase ?? null,
    labelKey: typeof s.labelKey === 'string' ? s.labelKey : `making.milestone.${s.id}`,
    start: s.start ?? null,
    end: s.end ?? null,
    activeHours: num(s.activeHours),
  }));
  // 照版本分組（版本的順序照 phases；不在 phases 裡的里程碑放最後一組）
  const known = new Set(phases.map((p) => p.id));
  const groups = phases.map((p) => ({ phase: p.id, labelKey: p.labelKey, items: milestones.filter((s) => s.phase === p.id) }))
    .filter((g) => g.items.length);
  const loose = milestones.filter((s) => !known.has(String(s.phase)));
  if (loose.length) groups.push({ phase: '', labelKey: '', items: loose });
  return { phases, groups };
}

/** @param {any} m */
function makingCost(m) {
  const sources = Object.entries(m.pricing?.sources ?? {})
    .filter(([, url]) => typeof url === 'string' && /^https:\/\//.test(url))
    .map(([agent, url]) => ({ agent, url: /** @type {string} */ (url), labelKey: VENDOR_KEY[agent] ?? null }));
  const byAgent = m.costUsd && typeof m.costUsd === 'object' ? m.costUsd : {};
  // PixelLab 美術生成是「實際付費」，不是照 API 定價換算的預估：資料裡要有金額，並且在 costUsd.actual 標明，才當實付顯示
  const artUsd = num(byAgent.pixellab);
  const artPaid = artUsd !== null && artUsd > 0 && arr(byAgent.actual).includes('pixellab');
  const aiAll = num(byAgent.all) ?? num(m.claude?.costUsd);
  const art = artPaid ? {
    usd: /** @type {number} */ (artUsd),
    calls: num(m.counts?.pixellabGenerations),
    checked: typeof m.counts?.pixellabChecked === 'string' ? m.counts.pixellabChecked : null,
    // 合計：資料有給 allWithArt 就用，沒有就自己加（AI 預估 + 實付）
    total: num(byAgent.allWithArt) ?? (aiAll !== null ? Math.round((aiAll + /** @type {number} */ (artUsd)) * 100) / 100 : null),
  } : null;
  return {
    all: aiAll,
    art,
    parts: ['claude', 'codex', 'gemini'].filter((k) => num(byAgent[k]) !== null).map((k) => ({ agent: k, usd: num(byAgent[k]) })),
    // 說明一定要有：一句「AI 對話是照 API 定價換算的預估，不是實際帳單；實際用的是訂閱方案」（有 PixelLab 實付時多一句），下面一行價格來源與查詢日期
    caveatKey: art ? 'making.panel.caveatActual' : 'making.panel.caveat',
    checked: typeof m.pricing?.checked === 'string' ? m.pricing.checked : (typeof m.updated === 'string' ? m.updated : null),
    sources,
  };
}

/**
 * 把 making.json（`content.making`）與 devroom.json 的補充（`content.devroom.making`）整理成三屏要的資料。
 * 缺欄位時給 null 或空陣列，不丟錯。
 * @param {any} making @param {any} [extra] devroom.json 的 making
 */
export function buildMaking(making, extra) {
  const m = making && typeof making === 'object' ? making : {};
  const x = extra && typeof extra === 'object' ? extra : {};
  const showCost = x.showCost === true;

  const { numbers, extras, totals, versionTimes } = makingTimes(m);

  const { phases, groups } = makingPhases(m, showCost);
  const modelList = arr(m.claude?.byModel).filter((r) => r && typeof r === 'object');
  const modelPeak = Math.max(0, ...modelList.map((r) => num(r.total) ?? 0));
  const models = modelList.map((r) => ({
    model: String(r.model ?? ''),
    agent: String(r.agent ?? 'claude'),
    labelKey: typeof r.labelKey === 'string' ? r.labelKey : 'making.model.other',
    total: num(r.total),
    cost: showCost ? num(r.costUsd) : null,
    ratio: ratio(r.total, modelPeak),
  })).sort((a, b) => (b.total ?? 0) - (a.total ?? 0));

  const cost = showCost ? makingCost(m) : null;

  const revItems = arr(x.revisions).filter((r) => r && typeof r === 'object');
  const revisions = revItems.length ? {
    count: revItems.length,
    titleKey: typeof x.revTitle === 'string' ? x.revTitle : 'devroom.making.revTitle',
    lastKey: typeof x.revLast === 'string' ? x.revLast : 'devroom.making.revLast',
    hours: revItems.map((r) => r.hours).filter((h) => typeof h === 'string' || typeof h === 'number').map(String),
    items: revItems,
  } : null;

  return {
    numbers,
    totals,
    versionTimes,
    extras,
    phases,
    groups,
    models,
    cost,
    revisions,
    updated: typeof m.updated === 'string' ? m.updated : null,
  };
}

// ── 畫面 ──

/** 浮出來的順序（CSS 用 --i 算延遲）。 @param {HTMLElement} node @param {number} i */
function rise(node, i) {
  node.classList.add('dm-rise');
  node.style.setProperty('--i', String(i));
  return node;
}

/** 一條橫條。 @param {number} r 0–1 @param {string} tone */
function bar(r, tone) {
  const track = el('span', `dm-bar is-${tone}`);
  const fill = el('span', 'dm-bar-fill');
  fill.style.width = `${(r * 100).toFixed(1)}%`;
  track.append(fill);
  return track;
}

/** @param {Ctx} ctx */
const langOf = (ctx) => ctx.i18n?.lang ?? 'zh-TW';

/**
 * 第一屏的大數字：Agent 工作時數＋製作者投入（試玩、指揮、決策，推算）＝合計（兩個階段都算製作者投入）；
 * 沒有製作者投入的資料就只有 Agent 時數。
 * @param {ReturnType<typeof buildMaking>} data
 * @returns {{ id: string, label: string, value: number | null, unit: string, op: '' | '+' | '=' }[]}
 */
export function bigNumbers(data) {
  const t = data.totals;
  if (!t) return [{ id: 'agentHours', label: 'making.field.agentHours', value: null, unit: 'making.field.hours', op: '' }];
  const list = /** @type {{ id: string, label: string, value: number | null, unit: string, op: '' | '+' | '=' }[]} */ ([
    { id: 'agentHours', label: 'making.field.agentHours', value: t.agentHours, unit: 'making.field.hours', op: '' },
  ]);
  if (t.makerHours !== null && t.totalHours !== null) {
    list.push(
      { id: 'makerHours', label: t.estimated ? 'making.field.maker' : 'making.field.makerExact', value: t.makerHours, unit: 'making.field.hours', op: '+' },
      { id: 'totalHours', label: 'making.field.totalHours', value: t.totalHours, unit: 'making.field.hours', op: '=' },
    );
  }
  return list;
}

/** 第一屏：水晶球裡的大數字＋次要的一行（日曆天數、經過時間）＋一行小字。 @param {Ctx} ctx @param {ReturnType<typeof buildMaking>} data */
function screenNumbers(ctx, data) {
  const t = ctx.t;
  const lang = langOf(ctx);
  const orb = el('div', 'dm-orb');
  const glass = el('div', 'dm-glass');
  glass.append(el('span', 'dm-mist'), el('span', 'dm-shine'));
  const list = el('ul', 'dm-bigs');
  bigNumbers(data).forEach((b, i) => {
    const li = rise(el('li', 'dm-big'), i);
    li.dataset.stat = b.id;
    if (b.op) li.dataset.op = b.op;
    const value = b.value === null ? '—' : t(b.unit, { n: formatHours(b.value) });
    li.append(el('strong', '', `${b.op ? `${b.op} ` : ''}${value}`), el('span', '', t(b.label)));
    list.append(li);
  });
  glass.append(list);
  orb.append(glass, el('span', 'dm-stand'));

  const minor = [];
  if (data.numbers.days !== null) minor.push(t('making.panel.line.calendar', { n: data.numbers.days }));
  if (data.numbers.activeHours !== null) minor.push(t('making.panel.line.elapsed', { n: formatHours(data.numbers.activeHours) }));
  const parts = [];
  if (data.extras.tokens !== null) parts.push(t('making.panel.line.tokens', { n: formatBig(data.extras.tokens, lang) }));
  if (data.extras.pixellab !== null) parts.push(t('making.panel.line.pixellab', { n: groupDigits(data.extras.pixellab) }));
  if (data.extras.commits !== null) parts.push(t('making.panel.line.commits', { n: groupDigits(data.extras.commits) }));
  if (data.extras.workers !== null) parts.push(t('making.panel.line.workers', { n: groupDigits(data.extras.workers) }));
  /** @type {HTMLElement[]} */
  const nodes = [orb];
  if (minor.length) nodes.push(rise(el('p', 'dm-line dm-elapsed', minor.join(' · ')), 3));
  if (parts.length) nodes.push(rise(el('p', 'dm-line', parts.join(' · ')), 4));
  nodes.push(el('p', 'sheet-note dm-note', t('making.notes.time')));
  return nodes;
}

/** 每個版本那一框的標題。 */
const TIME_TITLE = /** @type {Record<string, string>} */ ({ staged: 'making.panel.timeTitleStaged', public: 'making.panel.timeTitlePublic' });

/** 一個版本的時間框：標題、Agent／製作者投入（多人版註明含線下時數）／合計。 @param {Ctx} ctx @param {ReturnType<typeof buildMaking>['versionTimes'][number]} time */
function timeBox(ctx, time) {
  const t = ctx.t;
  const box = el('section', `dm-time is-${time.id}`);
  box.dataset.version = time.id;
  box.append(el('h4', 'dm-h', t(TIME_TITLE[time.id] ?? 'making.panel.timeTitlePublic')));
  for (const line of versionTimeLines(time)) {
    const row = el('p', line.kind === 'total' ? 'dm-time-total' : `dm-time-row is-${line.kind}`);
    const label = el('span', '', t(line.labelKey));
    if (line.offlineHours) label.append(el('small', 'dm-time-sub', t('making.panel.timeOffline', { n: formatHours(line.offlineHours) })));
    row.append(label, el('strong', '', t('making.field.hours', { n: formatHours(line.hours) })));
    box.append(row);
  }
  return box;
}

/** 第二屏：兩個版本的橫條＋兩個版本各自的時間（里程碑的列表收進告示板的時間軸）。 @param {Ctx} ctx @param {ReturnType<typeof buildMaking>} data */
function screenVersions(ctx, data) {
  const t = ctx.t;
  const lang = langOf(ctx);
  const nodes = [];
  if (data.phases.length) {
    const list = el('ul', 'dm-phases');
    data.phases.forEach((p, i) => {
      const li = rise(el('li', 'dm-phase'), i);
      li.dataset.phase = p.id;
      const meta = [];
      if (p.tokens !== null) meta.push(t('making.panel.tokens', { n: formatBig(p.tokens, lang) }));
      if (p.cost !== null) meta.push(t('making.panel.costAbout', { usd: formatUsd(p.cost) }));
      const head = el('div', 'dm-phase-head');
      head.append(el('span', 'dm-phase-name', t(p.labelKey)), el('span', 'dm-phase-meta', meta.join(' · ')));
      const row = el('div', 'dm-phase-row');
      row.append(bar(p.ratio, p.id === 'public' ? 'lime' : 'gold'),
        el('span', 'dm-phase-hours', p.activeHours === null ? '—' : t('making.field.hours', { n: formatHours(p.activeHours) })));
      li.append(head, row);
      list.append(li);
    });
    nodes.push(list);
    nodes.push(el('p', 'sheet-note', t('making.panel.barNote')));
  }
  if (data.versionTimes.length) {
    const boxes = el('div', 'dm-times');
    for (const time of data.versionTimes) boxes.append(timeBox(ctx, time));
    nodes.push(boxes, el('p', 'sheet-note', t('making.panel.timeNote')));
  }
  if (!nodes.length) nodes.push(el('p', 'sheet-note', t('making.panel.empty')));
  return nodes;
}

/**
 * 一個版本時間框的幾行：Agent 時數、製作者投入（推算；有線下時數就帶著）、合計；沒有製作者投入就只有 Agent 一行。
 * @param {ReturnType<typeof buildMaking>['versionTimes'][number]} time
 * @returns {{ kind: 'agent' | 'user' | 'total', labelKey: string, hours: number, offlineHours?: number }[]}
 */
export function versionTimeLines(time) {
  const lines = /** @type {{ kind: 'agent' | 'user' | 'total', labelKey: string, hours: number, offlineHours?: number }[]} */ ([
    { kind: 'agent', labelKey: 'making.panel.timeAgent', hours: time.agentHours },
  ]);
  if (time.makerHours !== null && time.totalHours !== null) {
    lines.push({ kind: 'user', labelKey: time.estimated ? 'making.panel.timeMaker' : 'making.panel.timeMakerExact', hours: time.makerHours, offlineHours: time.offlineHours },
      { kind: 'total', labelKey: 'making.panel.timeTotal', hours: time.totalHours });
  }
  return lines;
}

/**
 * 費用區塊的幾行：沒有 PixelLab 實付時只有一行總計（AI 對話的預估）；有的話三行：AI 對話（預估）、PixelLab（實付）、合計（預估＋實付）。
 * @param {NonNullable<ReturnType<typeof buildMaking>['cost']>} cost
 * @returns {{ kind: 'estimate' | 'actual' | 'total', labelKey: string, usd: number | null, calls: number | null, checked?: string | null }[]}
 */
export function costLines(cost) {
  if (!cost.art) return [{ kind: 'total', labelKey: 'making.field.costAllAgents', usd: cost.all, calls: null }];
  return [
    { kind: 'estimate', labelKey: 'making.field.costAllAgents', usd: cost.all, calls: null },
    { kind: 'actual', labelKey: 'making.panel.costArt', usd: cost.art.usd, calls: cost.art.calls, checked: cost.art.checked },
    { kind: 'total', labelKey: 'making.panel.costWithArt', usd: cost.art.total, calls: null },
  ];
}

/** @typedef {ReturnType<typeof buildMaking>} MakingData */

/** 第三屏的模型表：欄名一列（只給眼睛看）＋每個模型一列（名字、橫條、token、有費用時加金額）。 @param {Ctx} ctx @param {MakingData} data */
function modelTable(ctx, data) {
  const t = ctx.t;
  const lang = langOf(ctx);
  const list = el('ol', `dm-models${data.cost ? '' : ' is-nocost'}`);
  data.models.forEach((r, i) => {
    const li = rise(el('li', 'dm-model'), i);
    li.dataset.model = r.model;
    li.dataset.agent = r.agent;
    li.append(el('span', 'dm-model-name', t(r.labelKey)), bar(r.ratio, AGENT_TONE[r.agent] ?? 'steel'),
      el('span', 'dm-model-tokens', formatBig(r.total, lang)));
    if (data.cost) li.append(el('span', 'dm-model-cost', formatUsd(r.cost)));
    list.append(li);
  });
  const head = el('div', `dm-models-head${data.cost ? '' : ' is-nocost'}`);
  head.setAttribute('aria-hidden', 'true');
  head.append(el('span', '', ''), el('span', '', ''), el('span', '', t('making.field.tokens')));
  if (data.cost) head.append(el('span', '', t('making.panel.costShort')));
  return [head, list];
}

/** 價格來源一行（連結＋查詢日期）；兩樣都沒有就是 null。 @param {Ctx} ctx @param {NonNullable<MakingData['cost']>} cost */
function costSources(ctx, cost) {
  const t = ctx.t;
  if (!cost.sources.length && !cost.checked) return null;
  const src = el('p', 'sheet-note dm-sources');
  if (cost.sources.length) {
    src.append(t('making.panel.sources'));
    cost.sources.forEach((s, i) => {
      if (i) src.append(t('making.panel.sep'));
      const a = el('a', '', s.labelKey ? t(s.labelKey) : s.agent);
      a.href = s.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      src.append(a);
    });
  }
  if (cost.checked) src.append(t('making.panel.checked', { date: cost.checked }));
  return src;
}

/** 費用區塊：每一行（PixelLab 那行帶呼叫次數與查詢日期）、說明、價格來源。 @param {Ctx} ctx @param {NonNullable<MakingData['cost']>} cost */
function costBox(ctx, cost) {
  const t = ctx.t;
  const box = el('section', 'dm-cost');
  for (const line of costLines(cost)) {
    const row = el('p', line.kind === 'total' ? 'dm-cost-total' : `dm-cost-row is-${line.kind}`);
    const label = el('span', '', t(line.labelKey));
    if (line.calls !== null) {
      const sub = line.checked ? t('making.panel.line.pixellabAsOf', { n: groupDigits(line.calls), date: line.checked }) : t('making.panel.line.pixellab', { n: groupDigits(line.calls) });
      label.append(el('small', 'dm-cost-sub', sub));
    }
    row.append(label, el('strong', '', formatUsd(line.usd)));
    box.append(row);
  }
  box.append(el('p', 'dm-caveat', t(cost.caveatKey)));
  // 價格來源：Anthropic、OpenAI、Google（2026-12-09 查詢）
  const src = costSources(ctx, cost);
  if (src) box.append(src);
  return box;
}

/** 謝幕數字改了幾次的那一行。 @param {Ctx} ctx @param {NonNullable<MakingData['revisions']>} r */
function revisionLine(ctx, r) {
  const t = ctx.t;
  const line = el('p', 'dm-revs');
  const chain = r.hours.length ? t('making.panel.revChain', { list: r.hours.join(' → ') }) : '';
  line.textContent = [t(r.titleKey, { n: r.count }), chain, t(r.lastKey)].filter(Boolean).join(' ');
  return line;
}

/** 第三屏：依模型的 token、預估成本與說明、謝幕數字的改版。 @param {Ctx} ctx @param {MakingData} data */
function screenModels(ctx, data) {
  /** @type {HTMLElement[]} */
  const nodes = [];
  if (data.models.length) nodes.push(...modelTable(ctx, data));
  if (data.cost) nodes.push(costBox(ctx, data.cost));
  if (data.revisions) nodes.push(revisionLine(ctx, data.revisions));
  if (!nodes.length) nodes.push(el('p', 'sheet-note', ctx.t('making.panel.empty')));
  return nodes;
}

const RENDER = /** @type {Record<string, (ctx: any, data: ReturnType<typeof buildMaking>) => Node[]>} */ ({
  numbers: screenNumbers, versions: screenVersions, models: screenModels,
});

/** 面板開著時的狀態。 @type {{ index: number, go: (delta: number) => void } | null} */
let panel = null;
/** 面板開著時掛在 window 的鍵盤監聽（拆掉用 stopKeys(keyboard)）。 @type {{ keys: ((event: KeyboardEvent) => void) | null }} */
const keyboard = { keys: null };

/** 給小房間的 snapshot 與自動化測試：面板沒開是 null。 */
export function makingPanelState() {
  return panel ? { open: true, screen: SCREENS[panel.index], index: panel.index } : null;
}

/**
 * 打開水晶球的製作紀錄面板。沒有 making 資料就回傳 false、什麼都不做。
 * @param {Ctx} ctx 遊戲的 ctx（用到 content、t、i18n、sheet、reduced）
 * @param {{ start?: number, onClose?: () => void }} [opts] start：從第幾屏開始；onClose：面板關掉後呼叫
 */
export function openMakingPanel(ctx, opts = {}) {
  const t = ctx.t;
  const making = ctx.content?.making;
  if (!making || !ctx.sheet) return false;
  const data = buildMaking(making, ctx.content?.devroom?.making);
  const last = SCREENS.length - 1;
  let index = Math.max(0, Math.min(last, Math.floor(opts.start ?? 0)));

  const wrap = el('div', 'dm');
  if (ctx.reduced?.()) wrap.classList.add('is-still');
  const head = el('h3', 'dm-title');
  const page = el('div', 'dm-page');
  const nav = el('nav', 'dm-nav');
  nav.setAttribute('aria-label', t('making.panel.nav.label'));
  const prev = el('button', 'plain-btn dm-prev', t('making.panel.nav.prev'));
  const next = el('button', 'px-btn dm-next');
  prev.type = 'button';
  next.type = 'button';
  const where = el('div', 'dm-where');
  const dots = el('span', 'dm-dots');
  dots.setAttribute('aria-hidden', 'true');
  for (const id of SCREENS) {
    const dot = el('i');
    dot.dataset.screen = id;
    dots.append(dot);
  }
  const count = el('span', 'dm-count');
  count.setAttribute('aria-live', 'polite');
  where.append(dots, count, el('span', 'dm-keys', t('making.panel.nav.keys')));
  const stamp = el('span', 'dm-updated', data.updated ? t('making.updated', { date: data.updated }) : '');
  nav.append(prev, where, next, stamp);
  wrap.append(head, page, nav);

  const render = () => {
    const id = SCREENS[index];
    wrap.dataset.screen = id;
    head.textContent = t(`making.panel.screen.${id}`);
    page.replaceChildren(...RENDER[id](ctx, data));
    prev.disabled = index === 0;
    next.textContent = t(index === last ? 'making.panel.nav.done' : 'making.panel.nav.next');
    ctx.sheet.setBodyExit?.(index === last); // 最後一頁的「完成」就是出口，右上 ✕ 讓位
    count.textContent = t('making.panel.nav.pageOf', { n: index + 1, total: SCREENS.length });
    [...dots.children].forEach((dot, i) => dot.classList.toggle('is-on', i === index));
    const scroller = wrap.closest('#sheet-body');
    if (scroller) scroller.scrollTop = 0;
    if (panel) panel.index = index;
  };
  const go = (/** @type {number} */ delta) => {
    const to = Math.max(0, Math.min(last, index + delta));
    if (to === index) return;
    index = to;
    render();
  };
  prev.addEventListener('click', () => go(-1));
  next.addEventListener('click', () => {
    if (index === last) ctx.sheet.dismiss();
    else go(1);
  });

  // 觸控：左右滑翻頁（直的捲動不算）
  /** @type {{ x: number, y: number } | null} */
  let touch = null;
  wrap.addEventListener('touchstart', (event) => {
    const p = event.touches.length === 1 ? event.touches[0] : null;
    touch = p ? { x: p.clientX, y: p.clientY } : null;
  }, { passive: true });
  wrap.addEventListener('touchend', (event) => {
    const p = event.changedTouches[0];
    if (!touch || !p) return;
    const dx = p.clientX - touch.x;
    const dy = p.clientY - touch.y;
    touch = null;
    if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 2) go(dx < 0 ? 1 : -1);
  }, { passive: true });

  const closed = () => {
    stopKeys(keyboard);
    panel = null;
    opts.onClose?.();
  };
  ctx.sheet.showPanel({ kind: PANEL_ID, title: t('making.title'), nodes: [wrap], className: 'dm-body', onClose: closed });
  panel = { index, go };
  render();
  next.focus();

  // 鍵盤：←→（或 A／D、PageUp／PageDown、Home／End）翻頁；Esc 平常由核心（input.js）關面板，
  // 遊戲迴圈還沒跑時（例如直接呼叫）核心不處理，這裡補上
  stopKeys(keyboard);
  keyboard.keys = (event) => {
    if (ctx.sheet.kind !== PANEL_ID) {
      stopKeys(keyboard);
      panel = null;
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.code === 'Escape') {
      if (!ctx.running) ctx.sheet.dismiss();
      return;
    }
    const delta = { ArrowRight: 1, KeyD: 1, PageDown: 1, ArrowLeft: -1, KeyA: -1, PageUp: -1, Home: -SCREENS.length, End: SCREENS.length }[event.code];
    if (!delta) return;
    event.preventDefault();
    go(delta);
  };
  addEventListener('keydown', keyboard.keys);
  return true;
}
