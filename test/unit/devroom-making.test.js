// 水晶球的製作紀錄面板（features/devroom-making.js）：格式化、三屏的資料、金額說明、缺欄位。
import { describe, expect, it } from 'vitest';
import { createI18n, lookup } from '../../public/js/engine/i18n.js';
import {
  SCREENS, bigNumbers, buildMaking, costLines, publicTimeLines, formatBig, formatHours, formatRange, formatUsd, groupDigits, makingPanelState, openMakingPanel, ratio,
} from '../../public/js/game/features/devroom-making.js';
import features from '../../public/js/game/features/index.js';
import { content, dicts } from '../helpers/content.js';
import { renderScreen } from '../helpers/making-dom.js';

const making = content.making;
const extra = content.devroom?.making;
const data = buildMaking(making, extra);
const LANGS = ['zh-TW', 'en'];

describe('formatBig：大數字', () => {
  it('繁中用萬、億：20.7 億', () => {
    expect(formatBig(2066174345)).toBe('20.7 億');
    expect(formatBig(1182636377, 'zh-TW')).toBe('11.8 億');
    expect(formatBig(597942085, 'zh-TW')).toBe('5.98 億');
    expect(formatBig(100000000, 'zh-TW')).toBe('1 億');
    expect(formatBig(26195411, 'zh-TW')).toBe('2620 萬');
    expect(formatBig(26998, 'zh-TW')).toBe('2.7 萬');
    expect(formatBig(9876, 'zh-TW')).toBe('9,876');
    expect(formatBig(1.5e12, 'zh-TW')).toBe('1.5 兆');
  });

  it('英文用 K、M、B：2.07B', () => {
    expect(formatBig(2066174345, 'en')).toBe('2.07B');
    expect(formatBig(597942085, 'en')).toBe('598M');
    expect(formatBig(26195411, 'en')).toBe('26.2M');
    expect(formatBig(26998, 'en')).toBe('27K');
    expect(formatBig(999, 'en')).toBe('999');
    expect(formatBig(1000, 'en')).toBe('1K');
  });

  it('進位到下一個單位：不寫成 1000M', () => {
    expect(formatBig(999960000, 'en')).toBe('1B');
    expect(formatBig(999400000, 'en')).toBe('999M');
  });

  it('0、負數、不是數字', () => {
    expect(formatBig(0)).toBe('0');
    expect(formatBig(-2066174345, 'en')).toBe('-2.07B');
    for (const bad of [undefined, null, NaN, '12', Infinity]) expect(formatBig(bad)).toBe('—');
  });
});

describe('其他格式化', () => {
  it('小時最多一位小數', () => {
    expect(formatHours(36.0)).toBe('36');
    expect(formatHours(73.6)).toBe('73.6');
    expect(formatHours(0.34)).toBe('0.3');
    expect(formatHours(undefined)).toBe('—');
  });

  it('美元：100 以上取整數加逗號，以下兩位小數，0 寫成不到一分', () => {
    expect(formatUsd(1077.18)).toBe('$1,077');
    expect(formatUsd(229.27)).toBe('$229');
    expect(formatUsd(7.77)).toBe('$7.77');
    expect(formatUsd(0)).toBe('< $0.01');
    expect(formatUsd(null)).toBe('—');
  });

  it('千分位', () => {
    expect(groupDigits(1234567)).toBe('1,234,567');
    expect(groupDigits(365)).toBe('365');
  });

  it('里程碑起訖：同一天只寫一次日期，跨天兩邊都寫', () => {
    expect(formatRange('2026-12-06 16:15', '2026-12-06 16:38')).toBe('12/6 16:15–16:38');
    expect(formatRange('2026-12-05 22:04', '2026-12-06 16:14')).toBe('12/5 22:04 – 12/6 16:14');
    expect(formatRange('2026-12-06 16:15', '2026-12-06 16:38', 'en')).toBe('Dec 6, 16:15–16:38');
    expect(formatRange('2026-12-05 22:04', '2026-12-06 16:14', 'en')).toBe('Dec 5, 22:04 – Dec 6, 16:14');
    expect(formatRange('2026-12-09', '2026-12-09')).toBe('12/9');
    expect(formatRange('2026-12-09 08:24', null)).toBe('12/9 08:24');
    expect(formatRange(undefined, 'bad')).toBe('');
  });

  it('橫條比例在 0–1 之間', () => {
    expect(ratio(2.7, 33.3)).toBeCloseTo(0.081, 3);
    expect(ratio(40, 33.3)).toBe(1);
    expect(ratio(5, 0)).toBe(0);
    expect(ratio(null, 10)).toBe(0);
  });
});

describe('三屏的資料都從 making.json 組出來', () => {
  it('不是獨立的功能模組（不在 features/index.js）', () => {
    expect(features.map((f) => f.id)).not.toContain('devroom-making');
    expect(SCREENS).toEqual(['numbers', 'versions', 'models']);
  });

  it('第一屏：三個大數字與一行小字，跟 making.json 一樣', () => {
    expect(data.numbers).toEqual({
      days: making.calendar.days, activeHours: making.time.activeHours, agentHours: making.time.agentHours,
    });
    expect(data.extras).toEqual({
      tokens: making.tokensAllAgents, pixellab: making.counts.pixellabGenerations,
      commits: making.counts.commits, workers: making.counts.workers,
    });
    expect(data.updated).toBe(making.updated);
  });

  it('第二屏：兩個版本，橫條長度照實際工作時間，最長的是 1', () => {
    expect(data.phases.map((p) => p.id)).toEqual(making.phases.map((p) => p.id));
    const peak = Math.max(...making.phases.map((p) => p.activeHours));
    data.phases.forEach((p, i) => {
      const src = making.phases[i];
      expect(p.activeHours).toBe(src.activeHours);
      expect(p.tokens).toBe(src.tokensAllAgents);
      expect(p.cost).toBe(src.costUsdAllAgents);
      expect(p.ratio).toBeCloseTo(src.activeHours / peak, 6);
    });
    expect(Math.max(...data.phases.map((p) => p.ratio))).toBe(1);
  });

  it('第二屏：里程碑全部列出，照版本分組、順序不變', () => {
    const flat = data.groups.flatMap((g) => g.items.map((s) => s.id));
    expect(flat).toEqual(making.milestones.map((s) => s.id));
    for (const g of data.groups) for (const s of g.items) expect(s.phase).toBe(g.phase);
    const first = data.groups[0].items[0];
    expect(first).toMatchObject({ start: making.milestones[0].start, end: making.milestones[0].end, activeHours: making.milestones[0].activeHours });
  });

  it('第三屏：依模型，包括 Claude 各模型、Codex、Gemini，照 token 由多到少', () => {
    expect(data.models).toHaveLength(making.claude.byModel.length);
    const agents = new Set(data.models.map((m) => m.agent));
    expect([...agents].sort()).toEqual(['claude', 'codex', 'gemini']);
    const totals = data.models.map((m) => m.total);
    expect(totals).toEqual([...totals].sort((a, b) => b - a));
    for (const m of data.models) {
      const src = making.claude.byModel.find((r) => r.model === m.model);
      expect(m.total).toBe(src.total);
      expect(m.cost).toBe(src.costUsd);
    }
    expect(data.models[0].ratio).toBe(1);
  });

  it('第三屏：預估成本合計與三家的來源', () => {
    expect(data.cost.all).toBe(making.costUsd.all);
    expect(data.cost.parts.map((p) => p.agent)).toEqual(['claude', 'codex', 'gemini']);
    expect(data.cost.sources.map((s) => s.url)).toEqual(Object.values(making.pricing.sources));
    expect(data.cost.checked).toBe(making.pricing.checked);
  });

  it('謝幕數字的改版取自 devroom.json 的 making', () => {
    expect(data.revisions.count).toBe(extra.revisions.length);
    expect(data.revisions.count).toBe(11);
    expect(data.revisions.hours).toEqual(extra.revisions.map((r) => r.hours).filter((h) => h !== null));
  });
});

describe('金額說明一定存在', () => {
  it('公開美元時：一句說明（不是實際帳單、實際用訂閱）、價格來源與查詢日期都有', () => {
    expect(extra.showCost).toBe(true);
    expect(data.cost).not.toBeNull();
    for (const lang of LANGS) {
      const { t } = createI18n(dicts, lang);
      expect(t(data.cost.caveatKey)).not.toBe(data.cost.caveatKey);
      expect(t('making.panel.checked', { date: data.cost.checked })).toContain(making.pricing.checked);
    }
    expect(createI18n(dicts, 'zh-TW').t(data.cost.caveatKey))
      .toBe('AI 對話的美元是照各家 API 定價換算的預估，不是實際帳單；實際用的是各自的訂閱方案。PixelLab 的美術生成費用則是實際付的錢。');
    expect(createI18n(dicts, 'en').t(data.cost.caveatKey).toLowerCase()).toMatch(/not .*bill.*subscription/);
    expect(data.cost.sources.length).toBeGreaterThan(0);
    for (const s of data.cost.sources) expect(s.url).toMatch(/^https:\/\//);
  });

  it('說明的 key 缺了也有預設', () => {
    const bare = buildMaking({ costUsd: { all: 10 } }, { showCost: true });
    expect(bare.cost).toMatchObject({ all: 10, caveatKey: 'making.panel.caveat', checked: null });
    expect(bare.cost.sources).toEqual([]);
  });

  it('沒說要公開（showCost 不是 true）就整個不給金額', () => {
    for (const ext of [undefined, {}, { showCost: false }, { showCost: 'yes' }]) {
      const hidden = buildMaking(making, ext);
      expect(hidden.cost).toBeNull();
      expect(hidden.phases.every((p) => p.cost === null)).toBe(true);
      expect(hidden.models.every((m) => m.cost === null)).toBe(true);
    }
  });

  it('畫面上的金額只出現在有說明的那一屏：有金額就有說明、來源與查價日期，重複的長說明不再畫出來', () => {
    for (const lang of LANGS) {
      const { t } = createI18n(dicts, lang);
      const shown = renderScreen({ making, devroom: { making: { showCost: true } } }, 2, lang);
      expect(shown.text, lang).toContain('$');
      expect(shown.text, lang).toContain(t(data.cost.caveatKey));
      expect(shown.text, lang).toContain(t('making.panel.sources').trim());
      expect(shown.text, lang).toContain(t('making.panel.checked', { date: data.cost.checked }));
      expect(shown.keys.has('making.price.note'), lang).toBe(false);
      // 沒說要公開：整個不給金額與說明
      const hidden = renderScreen({ making, devroom: { making: {} } }, 2, lang);
      expect(hidden.text, lang).not.toContain('$');
      expect(hidden.text, lang).not.toContain(t(data.cost.caveatKey));
    }
  });
});

describe('PixelLab 實付費用', () => {
  it('資料：12.60 美元標成實際付費，預估的 all 不含它，allWithArt 是兩者的總和', () => {
    expect(making.costUsd.pixellab).toBe(12.6);
    expect(making.costUsd.actual).toEqual(['pixellab']);
    expect(making.costUsd.all).toBeGreaterThan(1000);
    expect(Math.round((making.costUsd.all + making.costUsd.pixellab) * 100) / 100).toBe(making.costUsd.allWithArt);
  });

  it('有 pixellab：cost.art 與合計正確，說明改成預估＋實付那句', () => {
    expect(data.cost.all).toBe(making.costUsd.all);
    expect(data.cost.art).toEqual({ usd: 12.6, calls: making.counts.pixellabGenerations, checked: making.counts.pixellabChecked, total: making.costUsd.allWithArt });
    expect(data.cost.caveatKey).toBe('making.panel.caveatActual');
    // 各模型的列表與三家的明細不含 PixelLab（它不是語言模型）
    expect(data.cost.parts.map((p) => p.agent)).toEqual(['claude', 'codex', 'gemini']);
    expect(formatUsd(data.cost.art.usd)).toBe('$12.60');
    expect(formatUsd(data.cost.art.total)).toBe(formatUsd(making.costUsd.all + 12.6));
  });

  it('PixelLab 次數是帳號上的生成次數：1,915 次付費 + 40 次試用 = 1,955（12/11 查帳），附查詢日期；畫面與謊言的真相都這樣寫', () => {
    expect(making.counts.pixellabGenerations).toBe(1955);
    expect(making.counts.pixellabTrial).toBe(40);
    expect(making.counts.pixellabGenerations - making.counts.pixellabTrial).toBe(1915);
    expect(making.counts.pixellabChecked).toBe('2026-12-11');
    expect(making.counts).not.toHaveProperty('pixellabCalls'); // 舊的 384 是「對話裡呼叫工具的次數」，不是生成次數
    for (const phase of making.phases) expect(phase).not.toHaveProperty('pixellabCalls');
    for (const lang of LANGS) {
      const { t } = createI18n(dicts, lang);
      const shown = renderScreen({ making, devroom: { making: { showCost: true } } }, 2, lang);
      expect(shown.text, lang).toContain('1,955');
      expect(shown.text, lang).toContain('2026-12-11');
      expect(shown.text, lang).not.toContain('384');
      expect(t('making.notes.pixellab'), lang).not.toMatch(/呼叫|tool calls/);
      expect(t('making.notes.pixellab'), lang).toContain('40');
      expect(t('devroom.lie.hand-drawn.truth', { calls: '1,955' }), lang).toMatch(/1,955.*(試用|trial)/);
    }
    const first = renderScreen({ making, devroom: { making: { showCost: false } } }, 0, 'zh-TW');
    expect(first.text).toContain('1,955');
  });

  it('沒給 allWithArt 就自己加：預估 + 實付', () => {
    const d = buildMaking({ costUsd: { all: 100.1, pixellab: 12.6, actual: ['pixellab'] } }, { showCost: true });
    expect(d.cost.art).toMatchObject({ usd: 12.6, total: 112.7, calls: null });
  });

  it('沒有 pixellab、或沒標實付、或不是正數：不顯示實付，畫面維持原樣', () => {
    for (const costUsd of [
      { all: 10 },
      { all: 10, pixellab: 12.6 },
      { all: 10, pixellab: 12.6, actual: [] },
      { all: 10, pixellab: 0, actual: ['pixellab'] },
      { all: 10, pixellab: 'x', actual: ['pixellab'] },
      { all: 10, pixellab: 12.6, actual: 'pixellab' },
    ]) {
      const d = buildMaking({ costUsd }, { showCost: true });
      expect(d.cost.art, JSON.stringify(costUsd)).toBeNull();
      expect(d.cost.caveatKey).toBe('making.panel.caveat');
      expect(d.cost.all).toBe(10);
    }
  });

  it('showCost 不是 true 時，實付金額也不給', () => {
    expect(buildMaking(making, { showCost: false }).cost).toBeNull();
  });

  it('畫面的行（有實付）：預估、實付、合計三行，文字兩種語言都有；沒有時只有原本一行', () => {
    const lines = costLines(data.cost);
    expect(lines.map((l) => [l.kind, l.usd])).toEqual([['estimate', making.costUsd.all], ['actual', 12.6], ['total', making.costUsd.allWithArt]]);
    expect(lines[1].calls).toBe(making.counts.pixellabGenerations);
    for (const lang of LANGS) {
      const { t } = createI18n(dicts, lang);
      const text = lines.map((l) => `${t(l.labelKey)} ${formatUsd(l.usd)}`).join('\n');
      expect(text).toContain('$12.60');
      expect(text).toContain(formatUsd(making.costUsd.all));
      expect(text).toContain(formatUsd(making.costUsd.allWithArt));
      expect(text).toMatch(lang === 'en' ? /PixelLab.*paid/ : /PixelLab.*實際付費/);
      expect(t('making.panel.line.pixellab', { n: groupDigits(lines[1].calls) })).toContain(groupDigits(making.counts.pixellabGenerations));
    }
    const bare = costLines(buildMaking({ costUsd: { all: 10 } }, { showCost: true }).cost);
    expect(bare).toEqual([{ kind: 'total', labelKey: 'making.field.costAllAgents', usd: 10, calls: null }]);
    // 畫面上那一屏列出這幾行的金額
    for (const lang of LANGS) {
      const shown = renderScreen({ making, devroom: { making: { showCost: true } } }, 2, lang);
      for (const l of costLines(data.cost)) expect(shown.text, `${lang} ${l.labelKey}`).toContain(formatUsd(l.usd));
    }
  });
});

describe('製作者投入：兩個階段都算，公開版的時間＝Agent 時數＋製作者投入', () => {
  const pub = making.time.public;
  const maker = making.time.maker;
  const makerOf = (id) => maker.phases.find((p) => p.id === id);

  it('資料：每階段的製作者投入（含線下時數），合計是相加；公開版的時間跟階段資料對得上', () => {
    expect(maker.estimated).toBe(true);
    expect(maker.phases.map((p) => p.id)).toEqual(making.phases.map((p) => p.id));
    for (const p of maker.phases) {
      expect(p.hours, p.id).toBeGreaterThan(0);
      expect(p.offlineHours, p.id).toBeGreaterThanOrEqual(0);
      expect(p.offlineHours, p.id).toBeLessThanOrEqual(p.hours);
    }
    expect(maker.totalHours).toBe(Math.round(maker.phases.reduce((sum, p) => sum + p.hours, 0) * 10) / 10);
    // 上台版另含線下的演練與測試（沒有對話紀錄）；公開版沒有
    expect(makerOf('staged').offlineHours).toBeGreaterThan(0);
    // Agent 時數就是 public 階段的 agentHours；製作者投入就是 public 階段的製作者投入
    expect(pub.agentHours).toBe(making.phases.find((p) => p.id === 'public').agentHours);
    expect(pub.makerHours).toBe(makerOf('public').hours);
    expect(pub.makerEstimated).toBe(true);
    expect(pub.totalHours).toBe(Math.round((pub.agentHours + pub.makerHours) * 10) / 10);
    expect(making.time.agentHours).toBeGreaterThan(pub.agentHours);
  });

  it('公開檔不放時段與日期（只有每階段的小時數）', () => {
    const text = JSON.stringify(making.time);
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(Object.keys(pub).sort()).toEqual(['agentHours', 'makerEstimated', 'makerHours', 'totalHours']);
  });

  it('第一屏：Agent 工作時數（兩個階段）＋製作者投入（兩個階段）＝合計', () => {
    expect(data.totals).toMatchObject({ agentHours: making.time.agentHours, makerHours: maker.totalHours, estimated: true });
    expect(data.totals.totalHours).toBe(Math.round((making.time.agentHours + maker.totalHours) * 10) / 10);
    expect(data.totals.makerPhases.map((p) => p.id)).toEqual(['staged', 'public']);
    const big = bigNumbers(data);
    expect(big.map((b) => [b.id, b.label, b.op, b.value])).toEqual([
      ['agentHours', 'making.field.agentHours', '', making.time.agentHours],
      ['makerHours', 'making.field.maker', '+', maker.totalHours],
      ['totalHours', 'making.field.totalHours', '=', data.totals.totalHours],
    ]);
    for (const lang of LANGS) {
      const { t } = createI18n(dicts, lang);
      expect(t('making.field.maker')).toMatch(lang === 'en' ? /Maker's time \(playtesting, directing, deciding; est\.\)/ : /^製作者投入（試玩、指揮、決策，推算）$/);
      const shown = renderScreen({ making }, 0, lang);
      for (const b of big) expect(shown.text, `${lang} ${b.id}`).toContain(t(b.label));
      expect(t('making.notes.time'), lang).not.toMatch(lang === 'en' ? /didn't keep a separate playtest/ : /上台版沒有另外記錄/);
    }
  });

  it('第二屏：Agent、製作者投入（推算）、合計三行，兩種語言都有字', () => {
    expect(data.publicTime).toEqual({ agentHours: pub.agentHours, makerHours: pub.makerHours, estimated: true, totalHours: pub.totalHours });
    const lines = publicTimeLines(data.publicTime);
    expect(lines.map((l) => [l.kind, l.labelKey, l.hours])).toEqual([
      ['agent', 'making.panel.timeAgent', pub.agentHours], ['user', 'making.panel.timeMaker', pub.makerHours], ['total', 'making.panel.timeTotal', pub.totalHours],
    ]);
    for (const lang of LANGS) {
      const { t } = createI18n(dicts, lang);
      for (const l of lines) expect(typeof lookup(dicts[lang], l.labelKey), `${lang}: ${l.labelKey}`).toBe('string');
      expect(t(lines[1].labelKey)).toMatch(lang === 'en' ? /est/i : /推算/);
      // 說明：兩小時內算連續、頭尾加閱讀時間、上台版的線下時間、是推算；不寫本機路徑或對話檔名
      const note = t('making.panel.timeNote');
      expect(note).toMatch(lang === 'en' ? /estimate/i : /推算/);
      expect(note).toMatch(lang === 'en' ? /two hours/ : /兩小時/);
      expect(note).toMatch(lang === 'en' ? /15 minutes/ : /15 分鐘/);
      expect(note).toMatch(lang === 'en' ? /offline/ : /線下/);
      expect(note).not.toMatch(/\/Users|\.jsonl|~\//);
    }
    // 畫面上第二屏列出這幾行的時數
    for (const lang of LANGS) {
      const { t } = createI18n(dicts, lang);
      const shown = renderScreen({ making }, 1, lang);
      for (const l of lines) expect(shown.text, `${lang} ${l.labelKey}`).toContain(t(l.labelKey));
    }
  });

  it('沒給合計就自己加；公開版沒給 makerHours 就用 time.maker 的公開版階段', () => {
    const only = buildMaking({ time: { agentHours: 100, public: { agentHours: 9.3, makerHours: 2.2 } } }, undefined);
    expect(only.publicTime.totalHours).toBe(11.5);
    const fromPhases = buildMaking({ time: { agentHours: 100, maker: { phases: [{ id: 'staged', hours: 10.25 }, { id: 'public', hours: 0.1 }] }, public: { agentHours: 0.2 } } }, undefined);
    expect(fromPhases.publicTime).toMatchObject({ makerHours: 0.1, totalHours: 0.3 });
    expect(fromPhases.totals).toMatchObject({ makerHours: 10.4, totalHours: 110.4 });
  });

  it('退路：只有一個階段的製作者投入就只算那個；沒有製作者投入就只畫 Agent 一行；沒有 time.public 就不畫公開版那塊', () => {
    const one = buildMaking({ time: { agentHours: 50, maker: { estimated: true, phases: [{ id: 'staged', hours: 20 }, { id: 'public', hours: 'x' }] }, public: { agentHours: 9 } } }, undefined);
    expect(one.totals).toMatchObject({ makerHours: 20, totalHours: 70 });
    expect(one.totals.makerPhases.map((p) => p.id)).toEqual(['staged']);
    expect(one.publicTime).toMatchObject({ agentHours: 9, makerHours: null, totalHours: null });
    expect(publicTimeLines(one.publicTime).map((l) => l.kind)).toEqual(['agent']);
    expect(bigNumbers(one).map((b) => b.id)).toEqual(['agentHours', 'makerHours', 'totalHours']);

    const none = buildMaking({ time: { agentHours: 50, public: { agentHours: 9.3 } } }, undefined);
    expect(none.totals).toMatchObject({ agentHours: 50, makerHours: null, totalHours: null });
    expect(bigNumbers(none).map((b) => b.id)).toEqual(['agentHours']);
    expect(none.publicTime).toMatchObject({ agentHours: 9.3, makerHours: null, totalHours: null });
    expect(publicTimeLines(none.publicTime).map((l) => l.kind)).toEqual(['agent']);
    for (const input of [{}, { time: {} }, { time: { public: null } }, { time: { public: { makerHours: 2 } } }, { time: { public: { agentHours: 'x' } } }]) {
      expect(buildMaking(input, undefined).publicTime, JSON.stringify(input)).toBeNull();
    }
    // 標成不是推算時用沒有「推算」的字
    const exact = buildMaking({ time: { agentHours: 1, maker: { estimated: false, phases: [{ id: 'public', hours: 1 }] }, public: { agentHours: 1, makerEstimated: false } } }, undefined);
    expect(bigNumbers(exact)[1].label).toBe('making.field.makerExact');
    expect(publicTimeLines(exact.publicTime)[1].labelKey).toBe('making.panel.timeMakerExact');
  });
});

describe('缺欄位時不會壞掉', () => {
  it('完全沒有資料', () => {
    for (const input of [undefined, null, {}, 'x', 42]) {
      const d = buildMaking(input, undefined);
      expect(d.numbers).toEqual({ days: null, activeHours: null, agentHours: null });
      expect(d.phases).toEqual([]);
      expect(d.groups).toEqual([]);
      expect(d.models).toEqual([]);
      expect(d.cost).toBeNull();
      expect(d.revisions).toBeNull();
      expect(d.updated).toBeNull();
    }
  });

  it('陣列裡有壞掉的項目、數字是字串、缺 labelKey', () => {
    const d = buildMaking({
      calendar: { days: '5' },
      time: { activeHours: 3 },
      phases: [null, { id: 'staged', activeHours: 0 }, { id: 'public' }],
      milestones: [{ id: 'a', phase: 'staged' }, { id: 'b', phase: 'nowhere', activeHours: 1 }, 7],
      claude: { byModel: [{ model: 'x', total: 'many' }, null, { model: 'y', agent: 'codex', total: 10 }] },
      pricing: { sources: { claude: 'javascript:alert(1)', codex: 'https://example.com/p' } },
      costUsd: 'n/a',
    }, { showCost: true, revisions: [null, { hours: null }] });
    expect(d.numbers).toEqual({ days: null, activeHours: 3, agentHours: null });
    expect(d.phases.map((p) => [p.id, p.labelKey, p.ratio])).toEqual([['staged', 'making.phase.staged', 0], ['public', 'making.phase.public', 0]]);
    expect(d.groups.map((g) => [g.phase, g.items.map((s) => s.id)])).toEqual([['staged', ['a']], ['', ['b']]]);
    expect(d.models.map((m) => [m.model, m.labelKey, m.ratio])).toEqual([['y', 'making.model.other', 1], ['x', 'making.model.other', 0]]);
    expect(d.cost.sources.map((s) => s.agent)).toEqual(['codex']); // 只收 https 連結
    expect(d.cost.all).toBeNull();
    expect(d.revisions).toMatchObject({ count: 1, hours: [] });
  });

  it('沒有 making 或沒有 sheet 時 openMakingPanel 回傳 false、不碰畫面', () => {
    expect(openMakingPanel({ t: (k) => k, content: {}, sheet: {} })).toBe(false);
    expect(openMakingPanel({ t: (k) => k, content: { making } })).toBe(false);
    expect(makingPanelState()).toBeNull();
  });
});

describe('文字', () => {
  it('程式用到的 key 兩種語言都有', () => {
    // 三屏實際畫的時候要的字典鍵（含面板標題），再加上資料帶來的 key
    const keys = new Set();
    for (const lang of LANGS) {
      for (let i = 0; i < SCREENS.length; i++) {
        for (const k of renderScreen({ making, devroom: { making: extra } }, i, lang).keys) keys.add(k);
      }
    }
    for (const id of SCREENS) keys.add(`making.panel.screen.${id}`);
    for (const p of data.phases) keys.add(p.labelKey);
    for (const g of data.groups) for (const s of g.items) keys.add(s.labelKey);
    for (const m of data.models) keys.add(m.labelKey);
    for (const s of data.cost.sources) keys.add(s.labelKey);
    keys.add(data.cost.caveatKey).add(data.revisions.titleKey).add(data.revisions.lastKey);
    expect(keys.size).toBeGreaterThan(30);
    for (const lang of LANGS) {
      for (const key of keys) expect(typeof lookup(dicts[lang], key), `${lang}: ${key}`).toBe('string');
    }
  });

  it('依模型點名 Codex、Gemini', () => {
    const names = data.models.map((m) => createI18n(dicts, 'en').t(m.labelKey)).join(' ');
    expect(names).toMatch(/Codex/);
    expect(names).toMatch(/Gemini/);
  });

  it('最後一句是「這裡的數字，停在公開前的最後一次重算」', () => {
    expect(createI18n(dicts, 'zh-TW').t(data.revisions.lastKey)).toBe('這裡的數字，停在公開前的最後一次重算。');
    expect(createI18n(dicts, 'zh-TW').t(data.revisions.titleKey, { n: 11 })).toContain('11');
  });
});
