import { describe, expect, it } from 'vitest';
import { lookup } from '../../public/js/engine/i18n.js';
import { inWalk } from '../../public/js/engine/world.js';
import { PLAZA_DOOR } from '../../public/js/game/devroom.js';
import feature, {
  ACHIEVEMENT, EVENT_ID, PAGES, addSeen, allSeen, averageEggs, binRows, checkEvent, cleanSeen, eggLabel, flip,
  formatCount, formatPercent, photoFiles, rankEggs, sceneRate,
} from '../../public/js/game/features/event1208.js';
import features from '../../public/js/game/features/index.js';
import { sortFeatures } from '../../public/js/game/registry.js';
import { eggList } from '../../public/js/game/features/eggs.js';
import { content, dicts, readJson } from '../helpers/content.js';

const event = content.event1208;
const raw = readJson('content/rooms/plaza/event1208.json');
const zh = dicts['zh-TW'];
const en = dicts.en;
const sum = (list) => list.reduce((a, b) => a + b, 0);

/** 物件裡所有的字串（含鍵）。 */
function strings(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => strings(v, out));
  else if (value && typeof value === 'object') {
    for (const [key, v] of Object.entries(value)) {
      out.push(key);
      strings(v, out);
    }
  }
  return out;
}

describe('event1208.json：數字', () => {
  it('跟 12/8 的統計一樣：42 位、34,978 下、702 張、447 個、52 種、7 面、3 道、16:01–16:18 約 17 分鐘', () => {
    expect(event).toMatchObject({
      date: '2026-12-08', start: '16:01', end: '16:18', minutes: 17,
      travelers: 42, taps: 34978, cards: 702, eggsFound: 447, eggKinds: 52, flags: 7,
    });
    expect(event.built).toEqual(['m2', 'm5', 'm6']);
  });

  it('跟廣場紀念碑、計數石、圖鑑用的數字一致', () => {
    expect(event.travelers).toBe(content.plaza.travelers);
    expect(event.taps).toBe(content.plaza.stoneStart);
    expect(event.minutes).toBe(content.plaza.fastMinutes);
    expect(event.eggKinds).toBe(content.eggs.dayKinds); // Task FX6：公開版的圖鑑變 59 格，那天的 52 種另外記在 dayKinds
    expect(event.top[0].eggs).toBe(content.eggs.titleAt);
    expect(zh.plaza.monument.l1).toContain(String(event.travelers));
    expect(zh.plaza.monument.count).toContain(formatCount(event.taps)); // Task FX17：計數石併進紀念碑
  });

  it('自己對得起來（checkEvent 沒有問題）', () => {
    expect(checkEvent(event, content)).toEqual([]);
  });

  it('人數：44 筆紀錄扣掉主持人的 2 筆是 42；分布、角色的加總都是 42', () => {
    expect(event.records - event.host.records).toBe(42);
    expect(sum(event.eggBins.counts)).toBe(42);
    expect(sum(event.kinds.map((k) => k.n))).toBe(42);
    expect(event.kinds.some((k) => k.kind === 'dragon')).toBe(false); // 主持人的龍不算
    expect(event.zeroEggs).toBeLessThanOrEqual(event.eggBins.counts[0]);
  });

  it('彩蛋：52 種、各彩蛋人次加總 447、各場景人次加總也是 447', () => {
    expect(event.eggs).toHaveLength(52);
    expect(sum(event.eggs.map((e) => e.n))).toBe(447);
    expect(sum(event.scenes.map((s) => s.finds))).toBe(447);
    expect(sum(event.scenes.map((s) => s.eggs))).toBe(52);
    for (const e of event.eggs) expect(e.n).toBeLessThanOrEqual(event.records);
    expect([...event.eggs].sort((a, b) => b.n - a.n)).toEqual(event.eggs); // 由多到少排好
  });

  it('前 10 名：10 列、由多到少、名次對（同分同名次）、編號不重複且在 1–42', () => {
    expect(event.top).toHaveLength(10);
    const eggs = event.top.map((p) => p.eggs);
    expect([...eggs].sort((a, b) => b - a)).toEqual(eggs);
    event.top.forEach((p) => expect(p.rank).toBe(1 + eggs.filter((n) => n > p.eggs).length));
    expect(new Set(event.top.map((p) => p.no)).size).toBe(10);
    for (const p of event.top) {
      expect(p.no).toBeGreaterThanOrEqual(1);
      expect(p.no).toBeLessThanOrEqual(42);
      expect(Object.keys(p).sort()).toEqual(['eggs', 'kind', 'no', 'rank']); // 只有名次、編號、角色、彩蛋數
      expect(p.eggs).toBeLessThanOrEqual(event.eggKinds);
    }
    // 前 10 名的彩蛋數落在分布裡對應的那一組
    const top = event.top[0].eggs;
    expect(event.eggBins.counts[Math.floor(top / event.eggBins.size)]).toBeGreaterThan(0);
    expect(event.eggBins.counts).toHaveLength(Math.floor(top / event.eggBins.size) + 1);
  });

  it('防線：六道，蓋好的三道滿 200，沒蓋完的是 98／83／147', () => {
    expect(event.walls.map((w) => w.id)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5', 'm6']);
    expect(event.walls.filter((w) => w.built).map((w) => w.id)).toEqual(event.built);
    for (const w of event.walls) expect(w.built).toBe(w.hp === w.max);
    expect(event.walls.filter((w) => !w.built).map((w) => w.hp)).toEqual([98, 83, 147]);
  });

  it('場景發現率：後巷最高（39%）、路由快取最低（6% 左右）', () => {
    const rates = event.scenes.map((s) => ({ id: s.id, rate: sceneRate(s, event.records) })).sort((a, b) => b.rate - a.rate);
    expect(rates[0].id).toBe('interlude');
    expect(formatPercent(rates[0].rate)).toBe('39%');
    expect(rates.at(-1).id).toBe('cache');
    expect(formatPercent(rates.at(-1).rate)).toBe('5.9%');
    for (const r of rates) expect(r.rate).toBeLessThanOrEqual(1);
  });
});

describe('event1208.json：對得上公開版', () => {
  it('每個彩蛋 id 都在公開版的 eggs.json；FX6 放回 team、teamend、or7、conn 之後沒有 gone 了（Task FX9）', () => {
    const ids = new Set(eggList(content).map((e) => e.id));
    const used = event.eggs.filter((e) => e.id).map((e) => e.id);
    for (const id of used) expect(ids.has(id), id).toBe(true);
    expect(new Set(used).size).toBe(used.length);
    for (const id of ['conn', 'or7', 'team', 'teamend']) expect(used, id).toContain(id);
    const gone = event.eggs.filter((e) => !e.id).map((e) => e.gone).sort();
    expect(gone).toEqual([]);
  });

  it('每個場景 id 都在公開版，而且有名字', () => {
    for (const s of [...event.scenes.map((x) => x.id), ...event.objects.map((x) => x.scene)]) {
      expect(content.scenes[s], s).toBeTruthy();
      expect(lookup(zh, content.scenes[s].name), s).toBeTypeOf('string');
    }
  });

  it('防線 id、角色、最多人點的東西，公開版都有對應的字與圖', () => {
    const manifest = readJson('assets/manifest.json');
    for (const w of event.walls) {
      expect(content.plaza.measures).toContain(w.id);
      expect(lookup(zh, `plaza.measure.${w.id}`)).toBeTypeOf('string');
      expect(manifest[`def-${w.id}`], w.id).toBeTruthy();
    }
    for (const kind of [...event.kinds.map((k) => k.kind), ...event.top.map((p) => p.kind)]) {
      expect(lookup(zh, `kinds.${kind}`), kind).toBeTypeOf('string');
      expect(manifest[`char-${kind}`], kind).toBeTruthy();
    }
    for (const o of event.objects) {
      expect(lookup(zh, `event1208.crowd.object.${o.id}`), o.id).toBeTypeOf('string');
      expect(lookup(en, `event1208.crowd.object.${o.id}`), o.id).toBeTypeOf('string');
      if (o.measure) expect(content.plaza.measures).toContain(o.measure);
    }
    expect([...event.objects].sort((a, b) => b.n - a.n)).toEqual(event.objects);
  });

  it('合照：兩種語言各一張，比例是 2016×1320；目前語言的排前面', () => {
    expect(event.photo).toMatchObject({ w: 2016, h: 1320 });
    expect(photoFiles(event.photo, 'zh-TW')).toEqual(['event-photo-zh.png', 'event-photo-en.png']);
    expect(photoFiles(event.photo, 'en')).toEqual(['event-photo-en.png', 'event-photo-zh.png']);
    expect(photoFiles(event.photo, 'ja')).toEqual(['event-photo-zh.png', 'event-photo-en.png']);
    expect(photoFiles({}, 'en')).toEqual([]);
  });
});

describe('event1208.json：個資', () => {
  const all = strings(raw);

  it('所有字串都是 id、時間或檔名：只有英數與 . : - _，沒有任何中日韓文字或空白', () => {
    for (const s of all) {
      expect(s, s).toMatch(/^[A-Za-z0-9.:_-]+$/);
      expect(/[⺀-鿿가-힯豈-﫿＀-￯]/.test(s), s).toBe(false);
    }
  });

  it('沒有暱稱、組別、位置、道具、旗子是誰找到的這類欄位', () => {
    const keys = new Set(all);
    for (const banned of ['name', 'names', 'nickname', 'player', 'players', 'costume', 'hat', 'item', 'items', 'pos', 'x', 'y',
      'seen', 'work', 'lastSeen', 'flagPlayers', 'team', 'group', 'class', 'school', 'i', 'hue']) {
      // 'team' 只會出現在 gone 的值（那天的彩蛋 id），不能是欄位名
      expect(Object.keys(raw.event1208)).not.toContain(banned);
      for (const row of [...event.top, ...event.kinds, ...event.eggs, ...event.scenes, ...event.objects, ...event.walls]) {
        expect(Object.keys(row), banned).not.toContain(banned);
      }
    }
    expect(keys.has('flags')).toBe(true);
    expect(typeof event.flags).toBe('number'); // 旗子只有數量
  });

  it('頂層只有說好的欄位', () => {
    expect(Object.keys(raw)).toEqual(['event1208']);
    expect(Object.keys(event).sort()).toEqual([
      'built', 'cards', 'date', 'eggBins', 'eggKinds', 'eggs', 'eggsFound', 'end', 'flags', 'host', 'kinds', 'minutes',
      'objects', 'photo', 'records', 'scenes', 'start', 'taps', 'top', 'topTied', 'travelers', 'walls', 'zeroEggs',
    ]);
  });

  it('i18n 的 event1208 兩種語言的鍵一樣；英文裡沒有中文字', () => {
    const keysOf = (dict, prefix = '') => Object.entries(dict).flatMap(([k, v]) =>
      typeof v === 'object' ? keysOf(v, `${prefix}${k}.`) : [`${prefix}${k}`]);
    expect(keysOf(en.event1208).sort()).toEqual(keysOf(zh.event1208).sort());
    for (const s of strings(readJson('content/rooms/plaza/en.json').event1208)) expect(/[一-鿿]/.test(s), s).toBe(false);
  });
});

describe('純函式', () => {
  it('formatCount、formatPercent', () => {
    expect(formatCount(34978)).toBe('34,978');
    expect(formatCount(702)).toBe('702');
    expect(formatPercent(0.386)).toBe('39%');
    expect(formatPercent(0.0909)).toBe('9.1%');
    expect(formatPercent(0)).toBe('0%');
    expect(formatPercent(Number.NaN)).toBe('0%');
  });

  it('sceneRate：人次 ÷（彩蛋數 × 紀錄數）；分母是 0 就是 0', () => {
    expect(sceneRate({ eggs: 6, finds: 102 }, 44)).toBeCloseTo(0.3864, 4);
    expect(sceneRate({ eggs: 0, finds: 3 }, 44)).toBe(0);
  });

  it('binRows：每 5 個一組', () => {
    expect(binRows({ size: 5, counts: [3, 1] })).toEqual([{ from: 0, to: 4, n: 3 }, { from: 5, to: 9, n: 1 }]);
    expect(binRows(event.eggBins).at(-1)).toMatchObject({ from: 35, to: 39 });
  });

  it('averageEggs：全場彩蛋扣掉主持人的，除以 42', () => {
    expect(averageEggs(event)).toBeCloseTo((447 - event.host.eggs) / 42, 6);
    expect(averageEggs(event).toFixed(1)).toBe('10.6');
  });

  it('rankEggs：最多的 10 個由多到少、最少的 10 個由少到多', () => {
    const { most, least } = rankEggs(event.eggs);
    expect(most).toHaveLength(10);
    expect(least).toHaveLength(10);
    expect(most[0]).toEqual({ id: 'fork', n: 23 });
    expect(least[0].n).toBe(1);
    expect(most.map((e) => e.n)).toEqual([...most.map((e) => e.n)].sort((a, b) => b - a));
    expect(least.map((e) => e.n)).toEqual([...least.map((e) => e.n)].sort((a, b) => a - b));
    expect(rankEggs([{ n: 1 }, { n: 3 }, { n: 2 }], 2)).toEqual({ most: [{ n: 3 }, { n: 2 }], least: [{ n: 1 }, { n: 2 }] });
  });

  it('eggLabel：找到的寫名字，沒找到的只寫場景（或哪一組），公開版沒有的寫那天的名字', () => {
    expect(eggLabel(content, { id: 'cat', n: 20 }, new Set(['cat']))).toEqual({ type: 'found', key: 'eggs.list.cat.title' });
    expect(eggLabel(content, { id: 'cat', n: 20 }, new Set())).toEqual({ type: 'hidden', key: 'scene.interlude.name' });
    expect(eggLabel(content, { id: 'fork', n: 23 }, new Set())).toEqual({ type: 'hidden', key: 'eggs.group.dragon' });
    expect(eggLabel(content, { id: 'fork', n: 23 }, new Set(['fork']))).toEqual({ type: 'found', key: 'dragon.clues.fork.label' });
    expect(eggLabel(content, { gone: 'or7', n: 7 }, new Set())).toEqual({ type: 'gone', key: 'event1208.gone.or7' });
    expect(eggLabel(content, { id: 'nope', n: 1 }, new Set()).type).toBe('unknown');
    for (const e of event.eggs) {
      for (const found of [new Set(), new Set(eggList(content).map((x) => x.id))]) {
        const label = eggLabel(content, e, found);
        expect(lookup(zh, label.key), label.key).toBeTypeOf('string');
        expect(lookup(en, label.key), label.key).toBeTypeOf('string');
      }
    }
  });

  it('翻頁不超出頭尾；看過的分頁照順序記，六頁都看過才算看完', () => {
    expect(flip(0, -1)).toBe(0);
    expect(flip(0, 1)).toBe(1);
    expect(flip(PAGES.length - 1, 1)).toBe(PAGES.length - 1);
    expect(flip(2, 99)).toBe(PAGES.length - 1);
    expect(flip(2, -99)).toBe(0);
    expect(cleanSeen(undefined)).toEqual([]);
    expect(cleanSeen({ seen: ['eggs', 'bogus', 'photo', 3] })).toEqual(['photo', 'eggs']);
    expect(addSeen(['eggs'], 'photo')).toEqual(['photo', 'eggs']);
    expect(addSeen(['photo'], 'photo')).toEqual(['photo']);
    expect(allSeen(PAGES.slice(1))).toBe(false);
    expect(allSeen([...PAGES].reverse())).toBe(true);
    expect(PAGES[0]).toBe('photo');
  });

  it('checkEvent 抓得到對不起來的資料', () => {
    const broken = structuredClone(event);
    broken.eggBins.counts[0] += 1;
    broken.top[3].eggs = 99;
    broken.eggs[0] = { id: 'not-an-egg', n: broken.eggs[0].n };
    broken.scenes[0].id = 'nowhere';
    const problems = checkEvent(broken, content);
    expect(problems.length).toBeGreaterThanOrEqual(4);
    expect(checkEvent(null, content)).toHaveLength(1);
  });
});

describe('接線', () => {
  /** 假的遊戲 ctx（只有這個模組會用到的部分）。 */
  function fakeCtx({ ext = {}, dialogOpen = false } = {}) {
    let save = { ext };
    const toasts = [];
    const ctx = {
      content,
      keepStorage: null,
      t: (key) => key,
      game: { sceneId: 'plaza', inspected: new Set() },
      dialog: { open: dialogOpen },
      sheet: { isOpen: false, kind: null },
      busy: false,
      getSave: () => save,
      featureData: (id) => save.ext?.[id],
      setFeatureData: (id, value) => { save = { ...save, ext: { ...save.ext, [id]: value } }; },
      markInspected: (id) => ctx.game.inspected.add(`plaza/${id}`),
      replaying: () => false,
      showToast: (text) => toasts.push(text),
      toasts,
    };
    return ctx;
  }

  it('模組在清單裡，而且排在 plaza 之前（看得到紀念碑與計數石的調查）', () => {
    const ids = sortFeatures(features).map((f) => f.id); // 實際的呼叫順序（模組宣告的 order，Task RF4）
    expect(ids).toContain(EVENT_ID);
    expect(ids.indexOf(EVENT_ID)).toBeLessThan(ids.indexOf('plaza'));
    expect(feature.id).toBe(EVENT_ID);
  });

  it('廣場有一個繪馬架，圖是 prop-ema，離其他物件都有距離、在可走範圍內', () => {
    const scene = content.scenes.plaza;
    const ema = scene.objects.filter((o) => o.record === EVENT_ID);
    expect(ema).toHaveLength(1);
    expect(ema[0].sprite).toBe('prop-ema');
    expect(inWalk([ema[0].x, ema[0].y], scene)).toBe(true);
    for (const other of scene.objects) {
      if (other === ema[0] || other.sprite === 'none') continue;
      expect(Math.hypot(other.x - ema[0].x, other.y - ema[0].y), other.id).toBeGreaterThan(48);
    }
  });

  it('繪馬架與後台門的手機名牌顯示範圍各自獨立', () => {
    const { x, y } = content.scenes.plaza.objects.find((obj) => obj.record === EVENT_ID);
    expect(Math.hypot(x - PLAZA_DOOR.x, y - PLAZA_DOOR.y)).toBeGreaterThan(2 * content.world.labelRadius);
  });

  it('成就 record-1208 在清單裡，兩種語言都有字', () => {
    const def = content.achievements.find((a) => a.id === ACHIEVEMENT);
    expect(def).toBeTruthy();
    for (const dict of [zh, en]) {
      expect(lookup(dict, def.title)).toBeTypeOf('string');
      expect(lookup(dict, def.body)).toBeTypeOf('string');
    }
  });

  it('不是繪馬架的物件不接手；重播中也不接手', () => {
    const ctx = fakeCtx();
    expect(feature.onInteract(ctx, { id: 'monument', plaza: 'monument' })).toBe(false);
    expect(feature.onInteract(ctx, { id: 'pillar-verify', zt: 'verify' })).toBe(false);
    expect(feature.onInteract({ ...ctx, replaying: () => true }, { id: 'ema', record: EVENT_ID })).toBe(false);
  });

  it('紀念碑的對話關掉之後提示一次「紀錄在繪馬架上」；看過紀錄就不再提示', () => {
    const ctx = fakeCtx();
    feature.onStart(ctx);
    feature.onInteract(ctx, { id: 'monument', plaza: 'monument' });
    ctx.dialog.open = true; // 廣場模組開了對話
    feature.tick(ctx);
    feature.tick(ctx);
    expect(ctx.toasts).toEqual([]);
    ctx.dialog.open = false;
    feature.tick(ctx);
    expect(ctx.toasts).toEqual(['event1208.hint']);
    feature.tick(ctx);
    expect(ctx.toasts).toHaveLength(1);

    const seen = fakeCtx({ ext: { [EVENT_ID]: { seen: ['photo'] } } });
    feature.onStart(seen);
    feature.onInteract(seen, { id: 'monument', plaza: 'monument' });
    seen.dialog.open = true;
    feature.tick(seen);
    seen.dialog.open = false;
    feature.tick(seen);
    expect(seen.toasts).toEqual([]);
  });

  it('紀念碑第二次以後（已經調查過）不提示（Task FX17：只在第一次）', () => {
    const ctx = fakeCtx();
    ctx.game.inspected.add('plaza/monument');
    feature.onStart(ctx);
    feature.onInteract(ctx, { id: 'monument', plaza: 'monument' });
    for (let i = 0; i < 10; i += 1) feature.tick(ctx);
    expect(ctx.toasts).toEqual([]);
  });

  it('snapshot 帶出看過的分頁', () => {
    const ctx = fakeCtx({ ext: { [EVENT_ID]: { seen: [...PAGES] } } });
    expect(feature.snapshot(ctx, { a: 1 })).toEqual({ a: 1, [EVENT_ID]: { open: false, page: null, seen: [...PAGES], viewed: true } });
  });
});

describe('英文場景名統一（Task FX1）', () => {
  it('路由快取在英文一律叫「Routing Cache」（場景名、圖鑑、12/8 紀錄）', () => {
    const en = JSON.stringify(dicts.en);
    expect(en).not.toContain('Route Cache');
    expect(dicts.en.scene.cache.name).toContain('Routing Cache');
    expect(dicts.en.eggs.sceneName.cache).toBe('Routing Cache');
    expect(dicts.en.event1208.crowd.object.cacheKey).toContain('Routing Cache');
  });
});
