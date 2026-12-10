// Task ACH3：收集進度、收藏家、龍龍愛好者、成就面板的分組與進度（純函式＋假 ctx）。
import { describe, expect, it } from 'vitest';
import { lookup } from '../../public/js/engine/i18n.js';
import {
  achievementCounts, achievementGroups, CROSS, progressOf, registerProgress, unlockedOf,
} from '../../public/js/game/features/achievements.js';
import collection, {
  collectedAll, collectionProgress, collectionTotal, collectionUnlocks, cratePool, devoteeDone, devoteeSteps, DEVOTEE_STEPS,
  orderRooms, registerAll, toyCollections, WHERE,
} from '../../public/js/game/features/collection.js';
import { dragonOnlyIds, eggList } from '../../public/js/game/features/eggs.js';
import { PAGES } from '../../public/js/game/features/event1208.js';
import { prizePools } from '../../public/js/game/prizes.js';
import { content, dicts } from '../helpers/content.js';
import { extFromV1 } from '../helpers/old-save.js';

const EMPTY = { inspected: [], cards: [], ext: {} };
const byId = (rows) => Object.fromEntries(rows.map((r) => [r.id, r]));

/** 一般的每一類都收齊的存檔（從資料算出來）。 */
function fullSave() {
  const only = dragonOnlyIds(content);
  const eggs = eggList(content).filter((e) => !only.has(e.id));
  const inspected = [];
  const found = [];
  for (const e of eggs) {
    if (e.ref) inspected.push(`${e.scene}/${e.ref}`);
    else if (e.flag) inspected.push(e.flag);
    else found.push(e.id);
  }
  const collected = Object.fromEntries(toyCollections(content).map((c) => [c.key, Array.from({ length: c.total }, (_, i) => i)]));
  return {
    inspected,
    cards: content.flow.flatMap((e) => e.cards),
    ext: {
      eggs: { found },
      stalls: { collected, prizes: Object.fromEntries(prizePools(content).map((p) => [p.key, p.items.map((i) => i.id)])) }, // 攤位獎品（Task FX12）
      event1208: { seen: [...PAGES] },
      devroom: { crate: { order: cratePool(content), seen: cratePool(content) }, drawn: content.devroom.papers.map((p) => p.id) },
    },
  };
}

function memoryStorage() {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => { map.set(k, String(v)); } };
}

function fakeCtx(save) {
  let current = { lang: 'zh-TW', scene: 'lobby', kind: 'robot', name: '', ...save };
  const toasts = [];
  return {
    content,
    keepStorage: memoryStorage(),
    running: false,
    t: (key, vars) => `${key}${vars ? JSON.stringify(vars) : ''}`,
    getSave: () => current,
    featureData: (id) => current.ext?.[id],
    setFeatureData: (id, value) => { current = { ...current, ext: { ...current.ext, [id]: value } }; },
    showToast: (text) => toasts.push(text),
    toasts,
  };
}

describe('collectionProgress：數字從資料算', () => {
  const rows = byId(collectionProgress(content, EMPTY));

  it('一般玩家的類別與總數（證據卡 18、彩蛋 58、道具 23、扭蛋 8、撈金魚 9、射擊攤 6、籤 10、紀錄 6、木箱 31、紙簍 23；Task FX13 加了公開版的落選稿與兩件被砍的小物，Task DR6 紙簍再加 6 張）', () => {
    expect(Object.keys(rows)).toEqual(['cards', 'eggs', 'items', 'gacha', 'goldfish', 'shoot', 'omikuji', 'record', 'crate', 'papers']);
    expect(rows.cards.total).toBe(content.flow.flatMap((e) => e.cards).length);
    expect(rows.eggs.total).toBe(content.eggs.total - dragonOnlyIds(content).size);
    expect(rows.items.total).toBe(content.eggs.items.length);
    expect(rows.crate.total).toBe(content.devroom.crate.pool.length);
    expect(rows.papers.total).toBe(content.devroom.papers.length);
    expect(rows.record.total).toBe(PAGES.length);
    // 目前的資料
    expect(rows.gacha.total).toBe(content.prizes.gacha.items.length);
    expect(rows.omikuji.total).toBe(content.prizes.omikuji.items.length);
    expect([rows.cards, rows.eggs, rows.items, rows.gacha, rows.goldfish, rows.shoot, rows.omikuji, rows.record, rows.crate, rows.papers]
      .map((r) => r.total)).toEqual([18, 58, 23, 8, 9, 6, 10, 6, 31, 23]);
    expect(collectionTotal(Object.values(rows))).toEqual({ n: 0, total: 192 });
  });

  it('沒收齊的列出房間（照場景順序，只列房間），不是房間的用 * 開頭', () => {
    expect(rows.gacha.rooms).toEqual(['lobby']);
    expect(rows.omikuji.rooms).toEqual(['plaza']);
    expect(rows.record.rooms).toEqual(['plaza']);
    expect(rows.crate.rooms).toEqual(['devroom']);
    expect(rows.cards.rooms[0]).toBe('services');
    expect(rows.eggs.rooms.at(-1)).toBe(WHERE.roaming);
    expect(rows.items.rooms).toContain(WHERE.anywhere);
    for (const r of Object.values(rows)) for (const room of r.rooms) expect(room.startsWith('*') || room in content.scenes).toBe(true);
    expect(orderRooms(content, ['plaza', 'lobby', 'lobby', '*x', null])).toEqual(['lobby', 'plaza', '*x']);
  });

  it('收到一些：數字跟著變，收齊的那類沒有房間', () => {
    const save = {
      inspected: ['interlude/mailbox'],
      cards: ['ev-nextchat', 'ev-adminkey'],
      ext: extFromV1({ eggs: { found: ['lamp'] }, stalls: { collected: { omikuji: [0, 1, 2, 3, 4], gacha: [1, 1, 99] } }, event1208: { seen: ['photo'] } }), // 舊存檔經過轉換步驟（Task RF12）
    };
    const r = byId(collectionProgress(content, save));
    expect(r.cards.n).toBe(2);
    expect(r.cards.rooms).not.toContain('services');
    expect(r.eggs.n).toBe(2);
    expect(r.omikuji).toMatchObject({ n: 5, total: 10, rooms: ['plaza'] }); // 舊存檔的五種籤換算成獎池（Task FX15）
    expect(r.gacha.n).toBe(1); // 舊的第 2 句＝過期的憑證；99 不算
    expect(r.record.n).toBe(1);
  });

  it('壞掉的存檔不丟錯，當作空的', () => {
    const r = collectionProgress(content, { inspected: 'x', cards: null, ext: { eggs: 5, stalls: [], devroom: 'no', event1208: null } });
    expect(collectionTotal(r).n).toBe(0);
    expect(collectionProgress(content, null).length).toBe(10);
  });

  it('全部收齊 → 收藏家（小龍類別不算進去）', () => {
    const save = fullSave();
    const rows2 = collectionProgress(content, save, { dragon: true });
    expect(collectedAll(rows2)).toBe(true);
    expect(collectionTotal(rows2)).toEqual({ n: 192, total: 192 });
    expect(collectionUnlocks(content, save, {})).toEqual(['collect-all']);
    // 少一張籤就不行
    const prizes = save.ext.stalls.prizes;
    const less = { ...save, ext: { ...save.ext, stalls: { ...save.ext.stalls, prizes: { ...prizes, omikuji: prizes.omikuji.slice(1) } } } };
    expect(collectionUnlocks(content, less, {})).toEqual([]);
  });
});

describe('小龍專屬', () => {
  it('opts.dragon 才有小龍類別，都標 dragon: true', () => {
    expect(collectionProgress(content, EMPTY).some((r) => r.dragon)).toBe(false);
    const rows = collectionProgress(content, EMPTY, { dragon: true }).filter((r) => r.dragon);
    expect(rows.map((r) => r.id)).toEqual(DEVOTEE_STEPS.map((s) => s.id));
    expect(byId(rows)['dragon-snacks'].total).toBe(content.lies.items.length);
    expect(byId(rows)['dragon-devroom'].total).toBe(content.devroom.lies.items.length);
  });

  it('小龍類別的數字：吃掉的、換衣服；成就已解開就當作滿的', () => {
    const save = { inspected: ['dragon/arrived'], cards: [], ext: { dragon: { eaten: [content.lies.items[0].id] }, devroom: { dressed: true } } };
    const r = byId(collectionProgress(content, save, { dragon: true }));
    expect(r['dragon-card'].n).toBe(1);
    expect(r['dragon-snacks'].n).toBe(1);
    expect(r['dragon-dress'].n).toBe(1);
    expect(r['dragon-nap'].n).toBe(0);
    const r2 = byId(collectionProgress(content, save, { dragon: true, unlocked: { 'devroom-nap': 1, 'dragon-snacks': 1 } }));
    expect(r2['dragon-nap'].n).toBe(1);
    expect(r2['dragon-snacks']).toMatchObject({ n: 10, rooms: [] });
  });

  it('龍龍愛好者：小龍格的旗標＋四個小龍成就，不包含收藏家', () => {
    const four = { 'dragon-snacks': 1, 'devroom-fed': 1, 'devroom-nap': 1, 'devroom-dress': 1 };
    expect(devoteeDone(['dragon/arrived'], four)).toBe(true);
    expect(devoteeDone([], four)).toBe(false);
    const { 'devroom-fed': _, ...three } = four;
    expect(devoteeDone(['dragon/arrived'], three)).toBe(false);
    expect(devoteeSteps(['dragon/arrived'], three).filter((s) => s.done)).toHaveLength(4);
    // 一般的收集一個都沒有也解得開
    expect(collectionUnlocks(content, { ...EMPTY, inspected: ['dragon/arrived'] }, four)).toEqual(['dragon-devotee']);
  });
});

describe('成就清單：dragon 與 room 欄位', () => {
  const list = content.achievements;
  const get = (id) => list.find((a) => a.id === id);

  it('小龍專屬的都標 dragon: true；收藏家不是、龍龍愛好者是', () => {
    for (const id of ['devroom-nap', 'devroom-fed', 'devroom-dress', 'dragon-snacks', 'dragon-devotee']) expect(get(id)?.dragon, id).toBe(true);
    for (const id of ['collect-all', 'eggs-all', 'devroom-crate', 'finale']) expect(get(id)?.dragon, id).toBeUndefined();
    expect(list.filter((a) => a.dragon)).toHaveLength(5);
  });

  it('room 都是真的場景；標題「龍龍愛好者」固定', () => {
    for (const a of list) if ('room' in a) expect(a.room in content.scenes, a.id).toBe(true);
    expect(lookup(dicts['zh-TW'], get('dragon-devotee').title)).toBe('龍龍愛好者');
    expect(lookup(dicts.en, get('dragon-devotee').title)).toBe('Dragon devotee');
    expect(lookup(dicts['zh-TW'], get('collect-all').title)).toBe('收藏家');
  });

  it('面板用到的字兩種語言都有', () => {
    const keys = ['collection.title', 'collection.count', 'collection.progress', 'collection.clue', 'collection.anyRoom', 'collection.missingIn',
      'collection.sep', 'collection.where.roaming', 'collection.where.anywhere', 'collection.group.cross', 'collection.dragon.title', 'collection.dragon.count',
      ...collectionProgress(content, EMPTY, { dragon: true }).map((r) => `collection.cat.${r.id}`)];
    for (const g of achievementGroups(content, list.filter((a) => !a.dragon))) if (g.id !== CROSS) keys.push(`ui.chapter.${g.id}`);
    for (const key of keys) {
      expect(lookup(dicts['zh-TW'], key), `zh-TW ${key}`).toBeTypeOf('string');
      expect(lookup(dicts.en, key), `en ${key}`).toBeTypeOf('string');
    }
  });

  it('一般玩家的總數不算小龍專屬', () => {
    const c = achievementCounts(list, { 'devroom-nap': 1, finale: 2 });
    // 白金（Task ACH4）也不算進一般的總數
    expect(c).toEqual({ n: 1, total: list.length - 5 - 1, dragonN: 1, dragonTotal: 5 });
  });

  it('分組照章節，沒有 room 的（countdown、收藏家…）放「跨關」，排最後', () => {
    const groups = achievementGroups(content, list.filter((a) => !a.dragon));
    expect(groups.map((g) => g.id)).toEqual(['prologue', 'ch1', 'interlude', 'ch2', 'review', 'epilogue', CROSS]);
    const cross = groups.at(-1).items.map((a) => a.id);
    expect(cross).toEqual(expect.arrayContaining(['countdown', 'collect-all', 'fast-run', 'eggs-37', 'eggs-all']));
    expect(groups.flatMap((g) => g.items)).toHaveLength(list.length - 5);
  });
});

describe('進度登記與自動解開', () => {
  it('registerProgress：不合理的回傳當作沒有、丟錯不弄壞面板', () => {
    registerProgress('test-a', () => ({ n: 12, total: 10 }));
    registerProgress('test-b', () => ({ n: 1, total: 0 }));
    registerProgress('test-c', () => { throw new Error('x'); });
    const ctx = fakeCtx({});
    expect(progressOf(ctx, 'test-a')).toEqual({ n: 10, total: 10 });
    expect(progressOf(ctx, 'test-b')).toBeNull();
    const err = console.error;
    console.error = () => {};
    expect(progressOf(ctx, 'test-c')).toBeNull();
    console.error = err;
    expect(progressOf(ctx, 'nope')).toBeNull();
  });

  it('registerAll 接上的進度：收藏家、龍龍愛好者、ACH2 的三個、既有的幾個', () => {
    registerAll();
    const ctx = fakeCtx({ ext: { feats: { best: { octgate: 4000 }, tips: ['x'], svc: [] }, defend: { tried: [['m1', 'm4', 'm5']] } } });
    expect(progressOf(ctx, 'collect-all')).toEqual({ n: 0, total: 192 });
    expect(progressOf(ctx, 'dragon-devotee')).toEqual({ n: 0, total: 5 });
    expect(progressOf(ctx, 'countdown')).toEqual({ n: 1, total: 6 });
    expect(progressOf(ctx, 'cluster-tour')?.total).toBe(content.scenes.cluster.replay.reveal.length);
    expect(progressOf(ctx, 'services-all')?.n).toBe(0);
    expect(progressOf(ctx, 'all-combos')).toEqual({ n: 1, total: 20 });
    expect(progressOf(ctx, 'eggs-37')).toEqual({ n: 0, total: 37 });
    expect(progressOf(ctx, 'dragon-snacks')).toEqual({ n: 0, total: 10 });
    expect(progressOf(ctx, 'devroom-fed')).toEqual({ n: 0, total: 4 });
    expect(progressOf(ctx, 'stone-100')).toEqual({ n: 0, total: 100 });
  });

  it('tick 每秒看存檔：收齊就補發收藏家；小龍五件事做完補發龍龍愛好者', () => {
    const ctx = fakeCtx(fullSave());
    collection.onStart(ctx);
    collection.tick(ctx, { now: 100, dt: 0.016 });
    expect(Object.keys(unlockedOf(ctx))).toEqual(['collect-all']);

    const four = { 'dragon-snacks': 1, 'devroom-fed': 2, 'devroom-nap': 3, 'devroom-dress': 4 };
    const dragon = fakeCtx({ name: 'Efina', inspected: ['dragon/arrived'], cards: [], ext: { achievements: four } });
    collection.onStart(dragon);
    collection.tick(dragon, { now: 100, dt: 0.016 });
    expect('dragon-devotee' in unlockedOf(dragon)).toBe(true);
    expect('collect-all' in unlockedOf(dragon)).toBe(false);
  });
});
