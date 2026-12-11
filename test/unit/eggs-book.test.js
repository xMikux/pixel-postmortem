// 收集整合（背包＝證據卡、圖鑑＝所有收集、成就面板的收集縮成一行）＋彩蛋回饋改輕（RV1 R1、R2、R4）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { content, dicts } from '../helpers/content.js';
import { lookup } from '../../public/js/engine/i18n.js';
import { inspectKey } from '../../public/js/game/save.js';
import eggs, { rewardNodes } from '../../public/js/game/features/eggs.js';
import { bookCount, bookGroups, dragonOnlyIds, eggList, sceneEggObjects } from '../../public/js/game/eggs.js';
import { bookPageIds } from '../../public/js/game/features/egg-book.js';
import {
  collectedAll, collectionProgress, collectionSection, collectionSummary, collectionTotal, collectionUnlocks, COLLECT_ALL,
  cratePool, mergePrizeRows, PRIZES, registerAll, renderPrizes, toyCollections,
} from '../../public/js/game/features/collection.js';
import { PAGES } from '../../public/js/game/features/event1208.js';
import { prizePools } from '../../public/js/game/prizes.js';

const LANGS = Object.keys(dicts);
const only = dragonOnlyIds(content);
const listSize = eggList(content).length;

/** 夠 eggs.js、collection.js 用的假節點。 */
function fakeNode(tag) {
  return {
    tag, className: '', textContent: '', dataset: {}, children: [], attrs: {}, style: {}, open: false, hidden: false,
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = nodes; },
    setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener(type, fn) { this[`on${type}`] = fn; },
    querySelector() { return null; },
    before() {},
  };
}

/** 整棵樹攤平。 */
function walk(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  out.push(node);
  for (const child of node.children ?? []) walk(child, out);
  return out;
}

function fakeCtx(save = {}) {
  let stored = { inspected: [], cards: [], ext: {}, ...save };
  const panels = [];
  const toasts = [];
  const dialogs = [];
  const ctx = {
    content,
    running: true,
    t: (key, vars) => (vars ? `${key}${JSON.stringify(vars)}` : key),
    game: { sceneId: 'interlude', scene: content.scenes.interlude, inspected: new Set(stored.inspected), cards: [], player: { pos: [0, 0] }, visual: { actions: new Map() } },
    visible: [],
    busy: false,
    held: new Set(),
    dialog: { open: false },
    sheet: { isOpen: false, showPanel: (opts) => panels.push(opts), close: vi.fn() },
    sprites: null,
    replaying: () => false,
    getSave: () => stored,
    setSave: (s) => { stored = s; },
    featureData: (id) => stored.ext?.[id],
    setFeatureData: (id, value) => { stored = { ...stored, ext: { ...stored.ext, [id]: value } }; },
    // 跟 game.js 一樣：persist(ext) 把功能模組的資料跟進度一起寫一次（Task CQ-B）
    persist: vi.fn((ext) => { if (ext) stored = { ...stored, ext: { ...stored.ext, ...ext } }; return true; }),
    showToast: (text) => toasts.push(text),
    say: (lines, speaker, then) => { dialogs.push({ lines, speaker }); then?.(); },
    features: { get: () => null },
    keepStorage: null,
  };
  return { ctx, panels, toasts, dialogs, stored: () => stored };
}

/** 一般的每一類都收齊的存檔（從資料算）。 */
function fullSave() {
  const inspected = [];
  const found = [];
  for (const e of eggList(content).filter((x) => !only.has(x.id))) {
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
      stalls: { collected, prizes: Object.fromEntries(prizePools(content).map((p) => [p.key, p.items.map((i) => i.id)])) },
      event1208: { seen: [...PAGES] },
      devroom: { crate: { order: cratePool(content), seen: cratePool(content) }, drawn: content.devroom.papers.map((p) => p.id) },
    },
  };
}

const objOf = (id) => sceneEggObjects(content, eggList(content).find((e) => e.id === id).scene).find((o) => o.eggId === id);
const own = eggList(content).filter((e) => !e.ref && !e.flag && !e.runner && content.scenes[e.scene]);

describe('R1：圖鑑的分母（從資料算）', () => {
  it('一般玩家不算只有小龍拿得到的格子（58），小龍玩家全部都算（59）', () => {
    expect(only.size).toBeGreaterThan(0);
    expect(bookCount(content, [], false)).toEqual({ n: 0, total: listSize - only.size });
    expect(bookCount(content, [], true)).toEqual({ n: 0, total: listSize });
    // 現在的資料：58 / 59
    expect(bookCount(content, [], false).total).toBe(58);
    expect(bookCount(content, [], true).total).toBe(59);
  });

  it('一般玩家：小龍那一格就算記著也不算；不認得的 id 不算；重複的只算一次', () => {
    const dragonId = [...only][0];
    expect(bookCount(content, ['cat', 'cat', dragonId, 'no-such-egg'], false).n).toBe(1);
    expect(bookCount(content, ['cat', dragonId], true).n).toBe(2);
  });

  it('分組裡只有小龍那一格標 special', () => {
    const entries = bookGroups(content, new Set()).flatMap((g) => g.entries);
    expect(entries.filter((e) => e.special).map((e) => e.id).sort()).toEqual([...only].sort());
  });
});

describe('R2：彩蛋回饋改輕（對話框一句＋右上提示，只有新道具或稱號才開面板）', () => {
  beforeEach(() => {
    vi.stubGlobal('document', { createElement: fakeNode, querySelector: () => null, getElementById: () => null, head: fakeNode('head') });
    vi.stubGlobal('performance', { now: () => 1000 });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('一般彩蛋：說一句（就是圖鑑那一格的內文，說的人是彩蛋名字）、提示帶圖鑑 n / 58、不開面板', () => {
    const { ctx, panels, toasts, dialogs } = fakeCtx();
    eggs.onStart(ctx);
    eggs.onInteract(ctx, objOf('cat'));
    expect(dialogs).toEqual([{ lines: ['eggs.list.cat.body'], speaker: 'eggs.list.cat.title' }]);
    expect(toasts).toEqual([`eggs.toastFound${JSON.stringify({ name: 'eggs.list.cat.title', n: 1, total: 58 })}`]);
    expect(panels).toHaveLength(0);
  });

  it('再看一次：只說那一句，不再提示', () => {
    const { ctx, toasts, dialogs } = fakeCtx({ ext: { eggs: { found: ['cat'] } } });
    eggs.onStart(ctx);
    eggs.onInteract(ctx, objOf('cat'));
    expect(dialogs).toHaveLength(1);
    expect(toasts).toHaveLength(0);
  });

  it('小龍玩家的提示分母是 59', () => {
    const { ctx, toasts } = fakeCtx({ kind: 'dragon', name: 'Efina' });
    eggs.onStart(ctx);
    eggs.onInteract(ctx, objOf('cat'));
    expect(toasts[0]).toContain('"total":59');
  });

  it('拿到新道具：對話框看完才開面板，面板最上面是哪個彩蛋（圖鑑 n / 58），接著新道具列', () => {
    const { ctx, panels, dialogs } = fakeCtx({ ext: { eggs: { found: ['bin'] } } });
    eggs.onStart(ctx);
    eggs.onInteract(ctx, objOf('cat')); // 第 2 個：草帽
    expect(dialogs).toHaveLength(1);
    expect(panels).toHaveLength(1);
    expect(panels[0].kind).toBe('egg');
    const [line, unlocks] = panels[0].nodes;
    expect(line.className).toContain('egg-found-line');
    expect(line.textContent).toBe(`eggs.newFound${JSON.stringify({ name: 'eggs.list.cat.title', n: 2, total: 58 })}`);
    expect(unlocks.className).toBe('egg-unlocks');
  });

  it('販賣機的罐子：罐子的說明變成對話框的第二句', () => {
    const { ctx, dialogs } = fakeCtx();
    eggs.onStart(ctx);
    eggs.onInteract(ctx, objOf('vending'));
    expect(dialogs[0].lines).toEqual(['eggs.list.vending.body', 'eggs.toy.drop']);
  });

  it('第 37 種：稱號的面板（同一套）', () => {
    const { ctx, panels } = fakeCtx({ ext: { eggs: { found: own.slice(0, 36).map((e) => e.id) } } });
    ctx.content = { ...content, achievements: [{ id: 'eggs-37', title: 'x', body: 'y' }] };
    eggs.onStart(ctx);
    eggs.onInteract(ctx, objOf(own[36].id));
    expect(panels.at(-1).nodes.some((n) => n.className?.includes('egg-title'))).toBe(true);
  });

  it('ref 彩蛋（後巷的紙箱）：同一個提示；拿到新道具時開同一套面板，寫出是哪個彩蛋', () => {
    const { ctx, toasts, panels, dialogs } = fakeCtx({ ext: { eggs: { found: ['cat'] } } });
    eggs.onStart(ctx);
    eggs.tick(ctx, { now: 0, frozen: false });
    ctx.game.inspected.add(inspectKey('interlude', 'box'));
    eggs.tick(ctx, { now: 16, frozen: false });
    expect(toasts).toEqual([`eggs.toastFound${JSON.stringify({ name: 'eggs.list.box.title', n: 2, total: 58 })}`]);
    expect(dialogs).toHaveLength(0); // 紙箱自己的話由核心說，這裡不再多開對話框
    eggs.tick(ctx, { now: 32, frozen: false }); // 下一幀才開面板（等對話框關掉）
    expect(panels).toHaveLength(1);
    expect(panels[0].nodes[0].textContent).toContain('eggs.list.box.title');
  });

  it('小龍的線索（鱗片）：一樣是提示，標題用線索的名字', () => {
    const { ctx, toasts } = fakeCtx();
    eggs.onStart(ctx);
    eggs.tick(ctx, { now: 0, frozen: false });
    ctx.game.inspected.add(inspectKey('lobby', 'clue-scale'));
    eggs.tick(ctx, { now: 16, frozen: false });
    expect(toasts[0]).toContain('dragon.clues.scale.label');
    expect(toasts[0]).toContain('"total":58');
  });

  it('rewardNodes：好幾個一起找到時名字用 eggs.sep 接起來', () => {
    const { ctx } = fakeCtx();
    const list = ['cat', 'bin'].map((id) => eggList(content).find((e) => e.id === id));
    const [line] = rewardNodes(ctx, list, { count: { n: 2, total: 58 }, fresh: [], title: false });
    expect(line.textContent).toContain('eggs.list.cat.titleeggs.sepeggs.list.bin.title');
  });
});

describe('R4：背包＝證據卡、圖鑑＝所有收集、成就面板一行', () => {
  beforeEach(() => {
    vi.stubGlobal('document', { createElement: fakeNode, querySelector: () => null, getElementById: () => null, head: fakeNode('head') });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('背包：彩蛋模組不再加道具分頁', () => {
    expect(eggs.bag).toBeUndefined();
  });

  it('圖鑑的分頁：彩蛋、道具、祭典獎品', () => {
    registerAll();
    expect(bookPageIds()).toEqual(['book', 'items', PRIZES]);
  });

  it('祭典獎品合成一行：扭蛋、撈金魚、射擊攤、抽籤；合計不變', () => {
    const rows = collectionProgress(content, { inspected: [], cards: [], ext: {} });
    const merged = mergePrizeRows(content, rows);
    const pools = prizePools(content).map((p) => p.key);
    expect(pools).toEqual(['gacha', 'goldfish', 'shoot', 'omikuji']);
    expect(merged.filter((r) => pools.includes(r.id))).toEqual([]);
    const prize = merged.find((r) => r.id === PRIZES);
    expect(prize.total).toBe(prizePools(content).reduce((s, p) => s + p.items.length, 0));
    expect(collectionTotal(merged)).toEqual(collectionTotal(rows));
    // 位置：放在第一個獎池原本的位置
    expect(merged.findIndex((r) => r.id === PRIZES)).toBe(rows.findIndex((r) => r.id === pools[0]));
  });

  it('收藏家的算法不變：全部收齊才解開，差一種獎品就不解開', () => {
    const save = fullSave();
    expect(collectedAll(collectionProgress(content, save))).toBe(true);
    expect(collectionUnlocks(content, save, {})).toContain(COLLECT_ALL);
    const minus = structuredClone(save);
    minus.ext.stalls.prizes.omikuji.pop();
    expect(collectionUnlocks(content, minus, {})).not.toContain(COLLECT_ALL);
    expect(collectionTotal(collectionProgress(content, save)).total).toBe(192);
  });

  it('成就面板的收集：一行「收集 n / N」＋「打開圖鑑」（不再一類一行）', () => {
    const { ctx } = fakeCtx();
    const box = collectionSection(ctx);
    expect(box.className).toContain('col-line');
    const nodes = walk(box);
    expect(nodes.some((n) => n.className?.includes('col-row'))).toBe(false);
    expect(nodes.find((n) => n.className === 'col-line-text').textContent).toMatch(/^collection\.line\{"n":0,"total":\d+\}$/);
    const btn = nodes.find((n) => n.className?.includes('col-open'));
    expect(btn.textContent).toBe('collection.open');
    // 標題畫面（遊戲沒在跑）沒有按鈕
    ctx.running = false;
    expect(walk(collectionSection(ctx)).some((n) => n.className?.includes('col-open'))).toBe(false);
  });

  it('「打開圖鑑」：關掉成就面板、打開圖鑑，最上面的收集進度展開', () => {
    registerAll();
    const { ctx, panels } = fakeCtx();
    eggs.onStart(ctx);
    const btn = walk(collectionSection(ctx)).find((n) => n.className?.includes('col-open'));
    btn.onclick();
    expect(ctx.sheet.close).toHaveBeenCalled();
    expect(panels.at(-1).kind).toBe('eggbook');
    const summary = panels.at(-1).nodes.find((n) => n.className?.includes('col-summary'));
    expect(summary.open).toBe(true);
  });

  it('圖鑑最上面的收集進度：每一類一行，祭典獎品只有一行', () => {
    const { ctx } = fakeCtx();
    const box = collectionSummary(ctx, { open: false });
    expect(box.open).toBe(false);
    const ids = walk(box).filter((n) => n.dataset?.col).map((n) => n.dataset.col);
    expect(ids).toContain(PRIZES);
    expect(ids.filter((id) => ['gacha', 'goldfish', 'shoot', 'omikuji'].includes(id))).toEqual([]);
  });

  it('祭典獎品頁：四段照場景順序，數字從存檔算；拿過的有名字，沒拿過的 ？？？', () => {
    const { ctx } = fakeCtx({ ext: { stalls: { prizes: { goldfish: ['red', 'gold'], omikuji: ['daikichi'] } } } });
    const body = fakeNode('div');
    renderPrizes(ctx, body);
    const groups = body.children.filter((n) => n.className === 'prize-group');
    expect(groups.map((g) => g.dataset.pool)).toEqual(['gacha', 'goldfish', 'shoot', 'omikuji']);
    const head = (key) => groups.find((g) => g.dataset.pool === key).children[0].textContent;
    expect(head('goldfish')).toContain('"n":2,"total":9');
    expect(head('omikuji')).toContain('"n":1,"total":10');
    const cells = walk(groups.find((g) => g.dataset.pool === 'goldfish')).filter((n) => n.dataset?.prize);
    expect(cells.find((c) => c.dataset.prize === 'red').className).toContain('is-found');
    expect(walk(cells.find((c) => c.dataset.prize === 'black')).some((n) => n.textContent === 'eggs.unknown')).toBe(true);
  });

  it('圖鑑的彩蛋頁：一般玩家分母 58、小龍那一格摺在最後；格子點開看內文', () => {
    const { ctx, panels } = fakeCtx({ ext: { eggs: { found: ['cat'] } } });
    eggs.onStart(ctx);
    eggs.tick(ctx, { now: 0, frozen: false });
    // 直接用 openBook（從 eggs 的按鈕打開的一樣）
    return import('../../public/js/game/features/egg-book.js').then(({ openBook }) => {
      openBook(ctx);
      const pane = panels.at(-1).nodes.find((n) => n.className === 'egg-pane');
      const nodes = walk(pane);
      expect(nodes.find((n) => n.className?.includes('egg-count')).textContent).toBe('eggs.count{"n":1,"total":58}');
      expect(nodes.find((n) => n.tag === 'p' && n.textContent.startsWith('eggs.note')).textContent).toContain('"total":58');
      const special = pane.children.find((n) => n.className === 'egg-special');
      expect(special.open).toBe(false);
      expect(walk(special).filter((n) => n.dataset?.egg).map((n) => n.dataset.egg)).toEqual([...only]);
      const cat = nodes.find((n) => n.dataset?.egg === 'cat');
      expect(walk(cat).some((n) => n.tag === 'details')).toBe(true);
      expect(walk(cat).some((n) => n.textContent === 'eggs.list.cat.body')).toBe(true);
      // 小龍玩家：沒有摺起來的那一塊，分母 59
      const dragon = fakeCtx({ kind: 'dragon', name: 'Efina' });
      eggs.onStart(dragon.ctx);
      openBook(dragon.ctx);
      const pane2 = dragon.panels.at(-1).nodes.find((n) => n.className === 'egg-pane');
      expect(pane2.children.some((n) => n.className === 'egg-special')).toBe(false);
      expect(walk(pane2).find((n) => n.className?.includes('egg-count')).textContent).toContain('"total":59');
    });
  });
});

describe('文字（繁中＋英文）', () => {
  it('英文按鈕叫 Collection，中文維持「圖鑑」', () => {
    expect(lookup(dicts.en, 'eggs.button')).toBe('Collection');
    expect(lookup(dicts['zh-TW'], 'eggs.button')).toBe('圖鑑');
  });

  it('新的鍵兩種語言都有', () => {
    for (const lang of LANGS) {
      for (const key of ['eggs.tapHint', 'eggs.newFound', 'eggs.toastFound', 'collection.line', 'collection.open', 'collection.summary',
        'collection.prizes.note', 'collection.prizes.where', 'collection.cat.prizes']) {
        expect(lookup(dicts[lang], key), `${lang} ${key}`).toBeTruthy();
      }
      expect(lookup(dicts[lang], 'eggs.toastFound')).toContain('{n} / {total}');
      expect(lookup(dicts[lang], 'eggs.newFound')).toContain('{name}');
    }
  });

  it('沒有地方再叫人去背包的道具分頁', () => {
    const text = JSON.stringify(dicts);
    expect(text).not.toMatch(/背包的「道具」/);
    expect(text).not.toMatch(/Eggs or Bag/);
    expect(text).not.toMatch(/Easter Egg Collection/);
    expect(lookup(dicts['zh-TW'], 'eggs.unlock.note')).toContain('「圖鑑」的「道具」');
  });
});
