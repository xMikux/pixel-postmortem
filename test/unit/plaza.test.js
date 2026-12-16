import { describe, expect, it, vi } from 'vitest';
import { lookup } from '../../public/js/engine/i18n.js';
import plaza, {
  addTime, cleanRun, createPlaza, fakeNow, finishRun, formatCount, formatDuration, isFastRun, isLanternTime, pillarsSeen,
  runFor, runIsFast, splitDuration, stoneCount, stoneMark,
} from '../../public/js/game/features/plaza.js';
import { KEEP_KEY } from '../../public/js/game/features/achievements.js';
import { content, dicts, validateContent } from '../helpers/content.js';
import { DENY, DENY_CREDITS } from '../helpers/privacy.js';
import { memoryStorage } from '../helpers/storage.js';
import { baseCtx } from '../helpers/fake-ctx.js';

const MIN = 60_000;

/** 假的遊戲 ctx（只有 plaza 模組會用到的部分）。 */
function fakeCtx({ save = {}, storage = memoryStorage(), scene = 'plaza' } = {}) {
  const toasts = [];
  const said = [];
  const ctx = baseCtx({ save: { lang: 'zh-TW', scene, pos: null, inspected: [], kind: 'robot', name: '', cards: [], ...save }, sceneId: scene });
  Object.assign(ctx, {
    keepStorage: storage,
    markInspected: (id, sceneId = scene) => ctx.game.inspected.add(`${sceneId}/${id}`),
    say: (lines, speaker) => said.push({ lines, speaker }),
    showToast: (text) => toasts.push(text),
    addFloat: () => {},
    toasts,
    said,
  });
  return ctx;
}

describe('主線計時與 17 分鐘', () => {
  it('17 分鐘以內（含）算快，超過、0、不是數字都不算', () => {
    expect(isFastRun(16 * MIN + 59_000)).toBe(true);
    expect(isFastRun(17 * MIN)).toBe(true);
    expect(isFastRun(17 * MIN + 1)).toBe(false);
    expect(isFastRun(0)).toBe(false);
    expect(isFastRun(Number.NaN)).toBe(false);
    expect(isFastRun(20 * MIN, 25)).toBe(true);
  });

  it('新遊戲（起點、沒有卡）從 0 開始；中途接舊存檔記成不計時；存檔裡有計時就接著算', () => {
    expect(runFor({ scene: 'lobby', cards: [] }, content)).toEqual({ ms: 0 });
    expect(runFor({ scene: null, cards: [] }, content)).toEqual({ ms: 0 });
    expect(runFor({ scene: 'platformdb', cards: ['ev-nextchat'] }, content)).toEqual({ ms: 0, untimed: true });
    expect(runFor({ scene: 'plaza', cards: [], ext: { plaza: { run: { ms: 1234 } } } }, content)).toEqual({ ms: 1234 });
    expect(runFor({ ext: { plaza: { run: { ms: -1 } } }, scene: 'lobby', cards: [] }, content)).toEqual({ ms: 0 });
  });

  it('時間一直加，謝幕停表後就不再加；不計時的不算快', () => {
    let run = { ms: 0 };
    for (let i = 0; i < 60; i += 1) run = addTime(run, 16_000); // 16 分鐘
    expect(run.ms).toBe(16 * MIN);
    expect(addTime(run, Number.NaN)).toBe(run);
    run = finishRun(run);
    expect(run.done).toBe(true);
    expect(addTime(run, 5 * MIN).ms).toBe(16 * MIN);
    expect(runIsFast(run)).toBe(true);
    expect(runIsFast({ ...run, ms: 18 * MIN })).toBe(false);
    expect(runIsFast({ ...run, untimed: true })).toBe(false);
    expect(runIsFast({ ms: 10 * MIN })).toBe(false); // 還沒走到謝幕
    expect(finishRun(run)).toBe(run);
  });

  it('存檔讀回來的計時只留對的欄位', () => {
    expect(cleanRun({ ms: 5, done: true, untimed: 'x', extra: 1 })).toEqual({ ms: 5, done: true });
    expect(cleanRun(null)).toBeNull();
    expect(cleanRun([1])).toBeNull();
    expect(cleanRun({ ms: 'a' })).toBeNull();
  });

  it('時間的寫法：分:秒，超過一小時加時', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(16 * MIN + 59_400)).toBe('16:59');
    expect(formatDuration(3 * 3600_000 + 2 * MIN + 3000)).toBe('3:02:03');
    expect(splitDuration(-5)).toEqual({ h: 0, m: 0, s: 0 });
  });

  it('掛鉤：tick 累積時間、onSave 帶上計時、謝幕前不停', () => {
    const ctx = fakeCtx({ save: { scene: 'lobby' } });
    let played = 9000; // 上一局留下的遊戲時間不算進這一局
    ctx.playTime = () => played;
    plaza.onStart(ctx);
    played += 500;
    plaza.tick(ctx, { now: 0, dt: 0.05 });
    played += 250;
    plaza.tick(ctx, { now: 16, dt: 0.05 });
    const saved = plaza.onSave(ctx, { ...ctx.getSave(), ext: { music: { muted: true } } });
    expect(saved.ext.plaza.run).toEqual({ ms: 750 });
    expect(saved.ext.music).toEqual({ muted: true });
  });

  it('計時照遊戲時間（ctx.playTime）走，不看 dt：面板開著、迴圈停著時存檔也帶到現在；時間倒退不扣', () => {
    const ctx = fakeCtx({ save: { scene: 'lobby' } });
    let played = 0;
    ctx.playTime = () => played;
    plaza.onStart(ctx);
    played = 16;
    plaza.tick(ctx, { now: 16, dt: 0.016 });
    played = 60_016; // 面板開了一分鐘，中間沒有 tick
    expect(plaza.onSave(ctx, ctx.getSave()).ext.plaza.run).toEqual({ ms: 60_016 });
    played = 60_010;
    plaza.tick(ctx, { now: 60_032, dt: 0.016 });
    expect(plaza.onSave(ctx, ctx.getSave()).ext.plaza.run).toEqual({ ms: 60_016 });
    played = 60_032;
    plaza.tick(ctx, { now: 60_032, dt: 0.016 });
    expect(plaza.onSave(ctx, ctx.getSave()).ext.plaza.run).toEqual({ ms: 60_032 });
  });

  it('不計時的主線、謝幕之後：遊戲時間照走，計時不動', () => {
    const untimed = fakeCtx({ save: { scene: 'platformdb', cards: ['ev-nextchat'] } });
    let played = 0;
    untimed.playTime = () => played;
    plaza.onStart(untimed);
    played = 5000;
    plaza.tick(untimed, { now: 5000, dt: 0.016 });
    expect(plaza.onSave(untimed, untimed.getSave()).ext.plaza.run).toEqual({ ms: 0, untimed: true });
    const done = fakeCtx({ save: { scene: 'lobby', ext: { plaza: { run: { ms: 1234, done: true } } } } });
    done.playTime = () => played;
    plaza.onStart(done);
    played = 9000;
    plaza.tick(done, { now: 9000, dt: 0.016 });
    expect(plaza.onSave(done, done.getSave()).ext.plaza.run).toEqual({ ms: 1234, done: true });
  });
});

describe('12 月 8 日 16:01 的燈籠', () => {
  it('只有 12/8 16:01:00–16:01:59（本機時間，哪一年都算）', () => {
    expect(isLanternTime(new Date(2026, 11, 8, 16, 1, 0))).toBe(true);
    expect(isLanternTime(new Date(2026, 11, 8, 16, 1, 59, 999))).toBe(true);
    expect(isLanternTime(new Date(2031, 11, 8, 16, 1, 30))).toBe(true);
    expect(isLanternTime(new Date(2026, 11, 8, 16, 0, 59))).toBe(false);
    expect(isLanternTime(new Date(2026, 11, 8, 16, 2, 0))).toBe(false);
    expect(isLanternTime(new Date(2026, 11, 8, 4, 1, 0))).toBe(false);
    expect(isLanternTime(new Date(2026, 11, 9, 16, 1, 0))).toBe(false);
    expect(isLanternTime(new Date(2026, 10, 8, 16, 1, 0))).toBe(false);
    expect(isLanternTime(new Date('invalid'))).toBe(false);
  });

  it('時間點可以從內容檔改', () => {
    expect(isLanternTime(new Date(2026, 0, 2, 3, 4), { month: 1, day: 2, hour: 3, minute: 4 })).toBe(true);
    expect(content.plaza.lantern).toEqual({ month: 12, day: 8, hour: 16, minute: 1 });
  });

  it('?now= 可以假裝現在的時間；格式不對就不理', () => {
    const date = fakeNow('?now=2026-12-08T16:01:30');
    expect(date && isLanternTime(date)).toBe(true);
    expect(fakeNow('?now=garbage')).toBeNull();
    expect(fakeNow('')).toBeNull();
  });

  it.each([
    '0', '2026-02-30T16:01:00', '2026-02-29T16:01:00', '2026-04-31T16:01:00',
    '2026-12-08T24:00:00', '2026-12-08T16:60:00', '2026-12-08T16:01:60',
    '2026-12-08', '2026-12-08T16:01', '2026-12-08 16:01:30', '2026-12-08T16:01:30.000',
    '2026-12-08T16:01:30Z', '2026-12-08T16:01:30+08:00',
  ])('拒絕無效或非本機完整格式 %s', (value) => {
    expect(fakeNow(`?now=${encodeURIComponent(value)}`)).toBeNull();
  });

  it('閏年與四位數年份依本機時間解讀', () => {
    expect(fakeNow('?now=2028-02-29T16:01:30')).toEqual(new Date(2028, 1, 29, 16, 1, 30));
    expect(fakeNow('?now=0099-01-02T03:04:05')?.getFullYear()).toBe(99);
  });

  it('無效網址回到真實時間，成就以實際解開時的時間戳記錄', () => {
    vi.useFakeTimers();
    try {
      const when = new Date(2026, 11, 8, 16, 1, 15);
      vi.setSystemTime(when);
      vi.stubGlobal('location', { search: '?now=0' });
      const fallback = fakeCtx();
      plaza.init(fallback);
      expect(plaza.snapshot(fallback, {}).plaza.lanterns).toBe(true);

      const recordedAt = new Date(2026, 11, 9, 13, 0, 0);
      vi.setSystemTime(recordedAt);
      vi.stubGlobal('location', { search: '?now=2026-12-08T16:01:30' });
      const withOverride = fakeCtx();
      plaza.init(withOverride);
      plaza.onEnterScene(withOverride);
      expect(withOverride.featureData('achievements').lanterns).toBe(recordedAt.getTime());
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
      plaza.init(fakeCtx());
    }
  });
});

describe('廣場時鐘', () => {
  it('注入時鐘決定點燈分鐘的 lit 狀態', () => {
    vi.stubGlobal('location', { search: '' });
    try {
      const atMinute = createPlaza(() => new Date(2026, 11, 8, 16, 1, 0).getTime());
      const beforeMinute = createPlaza(() => new Date(2026, 11, 8, 16, 0, 59).getTime());
      const ctx = fakeCtx();
      atMinute.init(ctx);
      expect(atMinute.snapshot(ctx, {}).plaza.lanterns).toBe(true);
      beforeMinute.init(ctx);
      expect(beforeMinute.snapshot(ctx, {}).plaza.lanterns).toBe(false);
    } finally {
      vi.unstubAllGlobals();
      plaza.init(fakeCtx());
    }
  });
});

describe('計數石', () => {
  it('從 34,978 開始，點一下加一', () => {
    expect(content.plaza.stoneStart).toBe(34978);
    expect(stoneCount(34978, 0)).toBe(34978);
    expect(stoneCount(34978, 3)).toBe(34981);
    expect(stoneCount(34978, -2)).toBe(34978);
    expect(stoneCount(34978, Number.NaN)).toBe(34978);
    expect(formatCount(34978)).toBe('34,978');
    expect(formatCount(1234567)).toBe('1,234,567');
    expect(formatCount(42)).toBe('42');
  });

  it('點的次數存在本機（pixel-postmortem-keep），點到 100 下解開成就', () => {
    const storage = memoryStorage();
    const ctx = fakeCtx({ storage });
    plaza.onStart(ctx);
    const stone = content.scenes.plaza.objects.find((obj) => obj.plaza === 'monument'); // 計數石併進紀念碑
    for (let i = 0; i < 99; i += 1) expect(plaza.onInteract(ctx, stone)).toBe(true);
    expect(JSON.parse(storage.getItem(KEEP_KEY)).stone).toBe(99);
    expect(ctx.getSave().ext.achievements).toBeUndefined();
    expect(ctx.said).toHaveLength(1); // 第一次才說明，之後只加一
    plaza.onInteract(ctx, stone);
    expect(Object.keys(ctx.getSave().ext.achievements)).toEqual(['stone-100']);
    expect(plaza.snapshot(ctx, {}).plaza.stone).toBe(34978 + 100);
  });

  it('兩個數字：第 22 下剛好 35,000、第 42 下跟那天的旅人數一樣，各冒一次提示條', () => {
    const marks = content.plaza.stoneMarks;
    expect(Object.keys(marks)).toEqual(['22', '42']);
    expect(stoneCount(content.plaza.stoneStart, 22)).toBe(35000);
    expect(content.plaza.travelers).toBe(42);
    expect(stoneMark(marks, 22)).toBe('plaza.monument.mark35000');
    expect(stoneMark(marks, 42)).toBe('plaza.monument.mark42');
    for (const n of [0, 1, 21, 23, 41, 43, 100]) expect(stoneMark(marks, n), String(n)).toBeNull();
    expect(stoneMark(undefined, 22)).toBeNull();
    expect(stoneMark({}, /** @type {any} */ ('constructor'))).toBeNull(); // 只看自己的鍵

    const storage = memoryStorage();
    const ctx = fakeCtx({ storage });
    plaza.onStart(ctx);
    const stone = content.scenes.plaza.objects.find((obj) => obj.plaza === 'monument');
    const toastAt = {};
    for (let i = 1; i <= 100; i += 1) {
      const before = ctx.toasts.length;
      plaza.onInteract(ctx, stone);
      if (ctx.toasts.length > before) toastAt[i] = ctx.toasts.slice(before);
    }
    expect(toastAt[22]).toEqual(['plaza.monument.mark35000']);
    expect(toastAt[42]).toEqual(['plaza.monument.mark42']);
    expect(toastAt[21]).toBeUndefined();
    expect(toastAt[23]).toBeUndefined();
    expect(Object.keys(ctx.getSave().ext.achievements)).toEqual(['stone-100']); // 第 100 下照樣解開
  });

  it('點的次數接著本機存的數：存了 21 下，再點一下就是第 22 下', () => {
    const storage = memoryStorage({ [KEEP_KEY]: JSON.stringify({ stone: 21 }) });
    const ctx = fakeCtx({ storage, save: { inspected: ['plaza/monument'] } });
    plaza.onStart(ctx);
    const stone = content.scenes.plaza.objects.find((obj) => obj.plaza === 'monument');
    plaza.onInteract(ctx, stone);
    expect(ctx.toasts).toEqual(['plaza.monument.mark35000']);
    expect(ctx.said).toHaveLength(0);
  });

  it('兩句的字：繁中與英文', () => {
    const zh = (key) => lookup(dicts['zh-TW'], key);
    const en = (key) => lookup(dicts.en, key);
    expect(zh('plaza.monument.mark35000')).toBe('35,000。那天沒有人數到這裡。');
    expect(zh('plaza.monument.mark42')).toBe('第 42 下。那天有 42 位旅人，一人一下。');
    expect(en('plaza.monument.mark35000')).toBe('35,000. Nobody got this far that day.');
    expect(en('plaza.monument.mark42')).toBe('Tap 42. One for each of the 42 travelers that day.');
  });
});

describe('祭典廣場的內容', () => {
  it('場景檢查通過，門通回防守房間', () => {
    expect(validateContent(content).filter((p) => p.startsWith('plaza'))).toEqual([]);
    const door = content.scenes.plaza.objects.find((obj) => obj.door?.to === 'defend');
    expect(door.door.to).toBe('defend');
  });

  it('三根柱子：明確驗證、最低權限、假設入侵，各連到存在的防線與證據卡', () => {
    const pillars = content.plaza.pillars;
    expect(pillars.map((p) => p.id)).toEqual(['verify', 'least', 'assume']);
    for (const p of pillars) {
      expect(content.scenes.sanctum.objects.find((obj) => obj.id === p.object)?.zt).toBe(p.id);
      expect(p.measures.length).toBeGreaterThan(0);
      for (const m of p.measures) expect(content.plaza.measures).toContain(m);
      for (const id of p.cards) expect(content.cards[id], id).toBeTruthy();
    }
    expect(new Set(pillars.flatMap((p) => p.measures)).size).toBe(6);
    expect(pillarsSeen(['sanctum/pillar-verify', 'sanctum/pillar-assume', 'lobby/pillar-least'], pillars)).toBe(2);
  });

  it('用到的字兩種語言都有', () => {
    const keys = [
      'scene.plaza.name', 'plaza.fast', 'plaza.lanterns', 'plaza.next',
      ...['verify', 'least', 'assume'].flatMap((id) => ['label', 'title', 'en', 'principle', 'seen'].map((k) => `plaza.pillar.${id}.${k}`)),
      ...['seenTitle', 'measuresTitle', 'cardsTitle', 'youBuilt', 'progress', 'ok'].map((k) => `plaza.pillar.${k}`),
      ...content.plaza.measures.map((m) => `plaza.measure.${m}`),
      'plaza.monument.label', 'plaza.monument.l1', 'plaza.monument.l2', 'plaza.monument.count', 'plaza.monument.now',
      'plaza.conclusionStone.label', 'scene.sanctum.stoneRaised',
      'plaza.conclusion.title', 'plaza.conclusion.lead', 'plaza.conclusion.l1', 'plaza.conclusion.l2', 'plaza.conclusion.l3',
      ...['title', 'question', 'yours', 'ours', 'a1', 'a2', 'whyLabel', 'why'].map((k) => `plaza.reflection.${k}`),
      ...['title', 'by', 'unofficial', 'time', 'sourcesTitle', 'assetsTitle', 'art', 'font', 'license', 'musicNote', 'thanks', 'back']
        .map((k) => `plaza.credits.${k}`),
      ...content.plaza.refs.map((r) => r.name), ...content.plaza.music.map((m) => m.name),
      'ui.original', 'ui.archive', 'ui.cardMissing',
    ];
    for (const key of keys) {
      expect(lookup(dicts['zh-TW'], key), `zh-TW ${key}`).toBeTypeOf('string');
      expect(lookup(dicts.en, key), `en ${key}`).toBeTypeOf('string');
    }
  });

  it('碑文是 42 位旅人；參考文獻都有原文與 Wayback 備份', () => {
    expect(content.plaza.travelers).toBe(42);
    expect(dicts['zh-TW'].plaza.monument.l1).toContain('42 位旅人曾在這裡');
    for (const ref of content.plaza.refs) {
      expect(ref.url).toMatch(/^https:\/\//);
      expect(ref.archive).toMatch(/^https:\/\/web\.archive\.org\/web\/\d{14}\//);
    }
  });

  it('謝幕不寫人名、組別、課名、學校（只寫「一組學生」）', () => {
    for (const lang of ['zh-TW', 'en']) {
      const text = JSON.stringify(dicts[lang].plaza.credits);
      for (const banned of [...DENY, ...DENY_CREDITS, '組員', '講義', 'Efina']) {
        expect(text, `${lang} ${banned}`).not.toContain(banned);
      }
    }
    expect(dicts['zh-TW'].plaza.credits.by).toBe('一組學生的期末報告作品。');
  });
});
