// 掛鉤順序改成模組自己宣告（first／last、order.after／before），只在某些場景的掛鉤宣告 scenes。
// - 排出來的順序跟改之前（features/index.js 靠排列順序＋註解）在每個掛鉤上都一樣
// - index.js 的清單怎麼挪，宣告的規則都還在
// - 宣告矛盾、循環、形狀不對時丟出看得懂的錯誤
// - scenes：不在那些場景時，掛載點當作模組沒有這個掛鉤
import { afterEach, describe, expect, it, vi } from 'vitest';
import features from '../../public/js/game/features/index.js';
import { createRegistry, HOOKS, SCENE_HOOKS, sortFeatures, validateFeatures } from '../../public/js/game/registry.js';
import plaza from '../../public/js/game/features/plaza.js';
import causes from '../../public/js/game/features/causes.js';
import lobbyScan from '../../public/js/game/features/lobbyscan.js';
import mobilehints from '../../public/js/game/features/mobilehints.js';
import defense from '../../public/js/game/features/defense.js';
import festival from '../../public/js/game/features/festival.js';
import devroom, { door as devroomDoor } from '../../public/js/game/features/devroom.js';
import { content } from '../helpers/content.js';

/**
 * 改之前（2026-12-10，改用模組自己宣告的順序之前）每個掛鉤實際的呼叫順序：features/index.js 的清單順序，
 * 只留有實作那個掛鉤的模組。
 */
const BEFORE = {
  init: ['fx', 'replay', 'music', 'achievements', 'event1208', 'plaza', 'eggs', 'devroom', 'collection', 'display', 'mobilehints'],
  onStart: ['fx', 'feats', 'replay', 'music', 'achievements', 'event1208', 'plaza', 'eggs', 'defense', 'devroom', 'lies', 'stalls', 'lobbyscan', 'collection', 'display', 'mobilehints', 'festival', 'pacing', 'doors'],
  onReady: ['dragon'],
  onStop: ['fx', 'replay', 'music', 'intro', 'plaza'],
  onEnterScene: ['fx', 'feats', 'music', 'plaza', 'eggs', 'causes', 'devroom', 'lies', 'stalls', 'lobbyscan', 'visits', 'mobilehints'],
  onLeaveScene: ['feats', 'replay', 'defense', 'devroom', 'lies', 'lobbyscan'],
  onRenderText: ['replay', 'music', 'achievements', 'eggs', 'devroom'],
  onCards: ['fx', 'feats'],
  freezes: ['replay', 'defense', 'devroom'],
  tick: ['fx', 'feats', 'replay', 'music', 'achievements', 'event1208', 'plaza', 'eggs', 'causes', 'defense', 'devroom', 'lies', 'lobbyscan', 'collection', 'mobilehints', 'festival', 'pacing', 'doors'],
  draw: ['plaza', 'eggs', 'causes', 'defense', 'devroom', 'lies', 'stalls', 'lobbyscan', 'pacing', 'doors'],
  drawOverlay: ['fx', 'replay', 'mobilehints'],
  onInteract: ['fx', 'feats', 'replay', 'event1208', 'plaza', 'eggs', 'causes', 'defense', 'devroom', 'lies', 'stalls'],
  objects: ['replay', 'dragon', 'plaza', 'eggs', 'causes', 'defense', 'devroom', 'lies', 'festival', 'doors'],
  drawOptions: ['fx', 'replay', 'dragon', 'eggs', 'devroom', 'lies', 'stalls'], // lobbyscan 原本在最後包 fxLayer 畫地板，現在用 drawFloor 掛鉤
  bag: ['dragon', 'lies'],
  snapshot: ['fx', 'feats', 'replay', 'music', 'intro', 'travelmap', 'event1208', 'plaza', 'eggs', 'causes', 'defense', 'devroom', 'lies', 'stalls', 'lobbyscan', 'festival', 'pacing', 'doors'],
  onSave: ['replay', 'plaza'],
  intro: ['intro'],
  transition: ['travelmap'],
};

/** 以前寫在 index.js 註解（與各模組測試）裡的順序規則：[前, 後]。 */
const RULES = [
  ['feats', 'replay'], // feats 只看不接手，要看得到重播中的調查
  ['event1208', 'plaza'], // 紀念碑與計數石 event1208 只看不接手
  ['achievements', 'eggs'], // eggs 拿得到 unlock
  ['eggs', 'stalls'], // 頭上的東西蓋得過彩蛋的道具
  ['replay', 'mobilehints'], // drawOverlay 抄 replay 剛寫好的目標
  ['plaza', 'festival'], // festival 看得到 plaza、devroom 給的物件
  ['devroom', 'festival'],
  ['devroom-door', 'festival'], // 祭典廣場的後台門從 devroom 拆成自己的模組
];

/** 只有 game.sceneId 的假 ctx。 @param {string} sceneId */
const ctxIn = (sceneId) => /** @type {any} */ ({ game: { sceneId } });

/** @param {any[]} list @param {string} hook */
const hookOrder = (list, hook) => list.filter((f) => typeof f[hook] === 'function').map((f) => f.id);

describe('宣告出來的順序跟改之前一樣', () => {
  const sorted = sortFeatures(features);

  it('每個掛鉤的呼叫順序都跟快照一樣（之後新增的模組、掛鉤不算，只比兩邊都有的）', () => {
    for (const [hook, before] of Object.entries(BEFORE)) {
      const now = hookOrder(sorted, hook);
      const common = new Set(now.filter((id) => before.includes(id)));
      expect(now.filter((id) => common.has(id)), hook).toEqual(before.filter((id) => common.has(id)));
      expect(common.size, `${hook}：快照裡的模組幾乎都還在`).toBeGreaterThanOrEqual(before.length - 1);
    }
  });

  it('小房間的模組進房間前才載：載到之前清單裡是薄殼，它有的掛鉤排在同一個位置；換上去之後每個掛鉤都跟快照一樣', () => {
    // 載到之前：薄殼只有每個場景都要跑的掛鉤，位置跟快照裡的 devroom 一樣
    const shellHooks = Object.keys(BEFORE).filter((hook) => hookOrder(sorted, hook).includes('devroom'));
    expect(shellHooks.sort()).toEqual(['drawOptions', 'init', 'onRenderText', 'onStart', 'snapshot']);
    for (const hook of shellHooks) {
      const now = hookOrder(sorted, hook).filter((id) => BEFORE[hook].includes(id));
      expect(now, hook).toEqual(BEFORE[hook].filter((id) => now.includes(id)));
      expect(now, hook).toContain('devroom');
    }
    // 載到之後（registry 的 replace）：快照裡有 devroom 的掛鉤，一個都沒少、順序一樣
    const reg = createRegistry([...features]);
    reg.replace(devroom);
    for (const [hook, before] of Object.entries(BEFORE)) {
      const now = hookOrder(reg.list, hook).filter((id) => before.includes(id));
      expect(now, hook).toEqual(before.filter((id) => now.includes(id)));
      if (before.includes('devroom')) expect(now, hook).toContain('devroom');
    }
    expect(reg.list.map((f) => f.id)).toEqual(sorted.map((f) => f.id));
  });

  it('掛載點真的照這個順序呼叫（tick 走一次）', () => {
    const log = [];
    const spies = features.filter((f) => typeof f.tick === 'function').map((f) => vi.spyOn(f, 'tick').mockImplementation(() => { log.push(f.id); }));
    try {
      const reg = createRegistry(features);
      reg.setContext(/** @type {any} */ ({ game: { sceneId: 'lobby' } }));
      reg.emit('tick', { now: 0, dt: 0, frozen: false });
      expect(log.filter((id) => BEFORE.tick.includes(id))).toEqual(BEFORE.tick.filter((id) => log.includes(id)));
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it('fx 第一個、doors 最後一個；其他規則都成立', () => {
    const ids = sorted.map((f) => f.id);
    expect(ids[0]).toBe('fx');
    expect(ids.at(-1)).toBe('doors');
    for (const [a, b] of RULES) expect(ids.indexOf(a), `${a} 在 ${b} 前面`).toBeLessThan(ids.indexOf(b));
  });

  it('index.js 的清單倒過來、打亂，規則還是成立（新增或挪動一行不會弄壞別人）', () => {
    let seed = 7;
    const rng = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const shuffles = [[...features].reverse()];
    for (let n = 0; n < 20; n += 1) shuffles.push([...features].sort(() => rng() - 0.5));
    for (const list of shuffles) {
      const ids = sortFeatures(list).map((f) => f.id);
      expect(ids[0]).toBe('fx');
      expect(ids.at(-1)).toBe('doors');
      for (const [a, b] of RULES) expect(ids.indexOf(a)).toBeLessThan(ids.indexOf(b));
    }
  });

  it('宣告都通過檢查；order 寫的 id 都在清單裡、scenes 寫的場景都存在（拼錯會被抓到）', () => {
    expect(validateFeatures(features)).toEqual([]);
    const ids = new Set(features.map((f) => f.id));
    for (const f of features) {
      for (const id of [...(f.order?.after ?? []), ...(f.order?.before ?? [])]) expect(ids.has(id), `${f.id} → ${id}`).toBe(true);
      const scenes = Array.isArray(f.scenes) ? f.scenes : Object.values(f.scenes ?? {}).flat();
      for (const scene of scenes) expect(content.scenes[scene], `${f.id} scenes：${scene}`).toBeTruthy();
    }
  });
});

describe('sortFeatures：宣告的意思', () => {
  const ids = (list) => sortFeatures(list).map((f) => f.id);

  it('沒宣告就照清單順序；first 排最前、last 排最後（多個時照清單順序）', () => {
    expect(ids([{ id: 'a' }, { id: 'b' }, { id: 'c' }])).toEqual(['a', 'b', 'c']);
    expect(ids([{ id: 'a' }, { id: 'z', last: true }, { id: 'b' }, { id: 'f', first: true }, { id: 'g', first: true }]))
      .toEqual(['f', 'g', 'a', 'b', 'z']);
  });

  it('order.after／before；清單裡沒有的 id 不管（模組可以拿掉）', () => {
    expect(ids([{ id: 'a', order: { after: ['c'] } }, { id: 'b' }, { id: 'c' }])).toEqual(['b', 'c', 'a']);
    // 每次挑「前面的都排好了」裡清單位置最小的：b 不用等，先排；a 要等 c
    expect(ids([{ id: 'a' }, { id: 'b' }, { id: 'c', order: { before: ['a'] } }])).toEqual(['b', 'c', 'a']);
    expect(ids([{ id: 'a', order: { after: ['gone'], before: ['gone2'] } }, { id: 'b' }])).toEqual(['a', 'b']);
  });

  it('first 之間、last 之間也可以用 order 排', () => {
    expect(ids([{ id: 'a', first: true, order: { after: ['b'] } }, { id: 'b', first: true }, { id: 'c' }])).toEqual(['b', 'a', 'c']);
    expect(ids([{ id: 'x' }, { id: 'a', last: true }, { id: 'b', last: true, order: { before: ['a'] } }])).toEqual(['x', 'b', 'a']);
  });

  it('不改傳進來的清單', () => {
    const list = [{ id: 'a', order: { after: ['b'] } }, { id: 'b' }];
    sortFeatures(list);
    expect(list.map((f) => f.id)).toEqual(['a', 'b']);
  });
});

describe('宣告矛盾或循環時丟出錯誤', () => {
  it('循環：寫出整圈', () => {
    expect(() => sortFeatures([
      { id: 'a', order: { after: ['c'] } },
      { id: 'b', order: { after: ['a'] } },
      { id: 'c', order: { after: ['b'] } },
      { id: 'd' },
    ])).toThrow('features 順序有循環：a → b → c → a');
    expect(() => sortFeatures([{ id: 'a', order: { before: ['b'] } }, { id: 'b', order: { before: ['a'] } }]))
      .toThrow(/循環：a → b → a/);
  });

  it('first 的模組要排在一般模組後面、一般模組要排在 first 前面', () => {
    expect(() => sortFeatures([{ id: 'fx', first: true, order: { after: ['b'] } }, { id: 'b' }]))
      .toThrow('features 順序矛盾：fx 要排在 b 後面 (order.after), 但 b 是 一般 (沒設 first / last), fx 是 first');
    expect(() => sortFeatures([{ id: 'fx', first: true }, { id: 'b', order: { before: ['fx'] } }])).toThrow(/b 要排在 fx 前面.*fx 是 first/);
  });

  it('last 的模組要排在一般模組前面、一般模組要排在 last 後面、first 要排在 last 後面', () => {
    expect(() => sortFeatures([{ id: 'doors', last: true, order: { before: ['b'] } }, { id: 'b' }])).toThrow(/矛盾：doors 要排在 b 前面/);
    expect(() => sortFeatures([{ id: 'doors', last: true }, { id: 'b', order: { after: ['doors'] } }])).toThrow(/矛盾：b 要排在 doors 後面/);
    expect(() => sortFeatures([{ id: 'a', first: true, order: { after: ['z'] } }, { id: 'z', last: true }])).toThrow(/矛盾/);
  });

  it('createRegistry 建不起來（啟動時就發現，不會跑到一半才出錯）', () => {
    expect(() => createRegistry([{ id: 'a', order: { after: ['b'] } }, { id: 'b', order: { after: ['a'] } }])).toThrow(/循環/);
    expect(() => createRegistry([{ id: 'a', first: true, last: true }])).toThrow('a: first 和 last 不能同時設');
  });

  it('形狀不對：validateFeatures 抓得到', () => {
    expect(validateFeatures([
      { id: 'a', first: 'yes' },
      { id: 'b', order: ['c'] },
      { id: 'c', order: { after: 'b' } },
      { id: 'd', order: { afterr: ['a'] } },
      { id: 'e', order: { before: ['e'] } },
      { id: 'f', scenes: [] },
      { id: 'g', scenes: { snapshot: ['plaza'] }, snapshot() {} },
      { id: 'h', scenes: { draw: ['plaza'] } },
      { id: 'i', scenes: { tick: 'plaza' }, tick() {} },
      { id: 'j', scenes: 'plaza' },
    ])).toEqual([
      'a: first 要是 true 或 false',
      'b: order 要是 { after: [...], before: [...] }',
      'c: order.after 要是模組 id 的陣列',
      'd: order 不認得 afterr (只有 after / before)',
      'e: order.before 不能寫自己',
      'f: scenes 要是場景 id 的陣列, 不能是空的',
      `g: scenes 不能限定 snapshot (只能限定 ${SCENE_HOOKS.join(' / ')})`,
      'h: scenes 限定了 draw，但模組沒有這個掛鉤',
      'i: scenes.tick 要是場景 id 的陣列, 不能是空的',
      'j: scenes 要是場景 id 的陣列，或 { 掛鉤: [場景 id] }',
    ]);
  });

  it('成就面板與圖鑑的宣告（achievementPanel、book）：形狀對才過', () => {
    const fn = () => null;
    expect(validateFeatures([
      { id: 'ok', achievementPanel: { progress: { x: fn }, clues: { x: fn }, hidden: [fn], sections: [fn], toastBlockers: [fn] },
        book: { pages: [{ id: 'p', label: 'k', render: fn }], headers: [fn] } },
    ])).toEqual([]);
    expect(validateFeatures([
      { id: 'a', achievementPanel: [] },
      { id: 'b', achievementPanel: { progres: {} } },
      { id: 'c', achievementPanel: { progress: { x: 1 }, sections: fn } },
      { id: 'd', book: { pages: [{ id: 'p', render: fn }] } },
    ])).toEqual([
      'a: achievementPanel 要是物件',
      'b: achievementPanel 不認得 progres (只有 progress / clues / hidden / sections / toastBlockers)',
      'c: achievementPanel.progress 的形狀不對',
      'c: achievementPanel.sections 的形狀不對',
      'd: book.pages 的形狀不對',
    ]);
  });
});

describe('scenes：只在某些場景呼叫', () => {
  it('陣列＝所有跟場景有關的掛鉤都限定；init、onStart、snapshot 這類照常呼叫', async () => {
    const log = [];
    const feature = { id: 'p', scenes: ['plaza'] };
    for (const hook of Object.keys(HOOKS)) {
      feature[hook] = (ctx, value) => { log.push(hook); return HOOKS[hook] === 'pipe' ? value : undefined; };
    }
    const reg = createRegistry([feature]);
    reg.setContext(ctxIn('lobby'));
    for (const hook of Object.keys(HOOKS)) {
      const kind = HOOKS[hook];
      if (kind === 'takeover') await reg.takeover(hook, {});
      else reg[kind](hook, kind === 'pipe' ? [] : {});
    }
    expect(log.sort()).toEqual(Object.keys(HOOKS).filter((h) => !SCENE_HOOKS.includes(h)).sort());
    log.length = 0;
    reg.setContext(ctxIn('plaza'));
    for (const hook of SCENE_HOOKS) reg[HOOKS[hook]](hook, HOOKS[hook] === 'pipe' ? [] : {});
    expect(log).toEqual([...SCENE_HOOKS]);
  });

  it('{ 掛鉤: [場景] }＝只限定列出來的掛鉤；可以列好幾個場景', () => {
    const log = [];
    const reg = createRegistry([{
      id: 'd',
      scenes: { draw: ['plaza', 'devroom'] },
      draw() { log.push('draw'); },
      tick() { log.push('tick'); },
    }]);
    for (const scene of ['lobby', 'plaza', 'devroom']) {
      reg.setContext(ctxIn(scene));
      reg.emit('draw');
      reg.emit('tick');
    }
    expect(log).toEqual(['tick', 'draw', 'tick', 'draw', 'tick']);
  });

  it('claim：不在場景的模組不搶；pipe：值原樣傳下去', () => {
    const reg = createRegistry([
      { id: 'a', scenes: { onInteract: ['plaza'], objects: ['plaza'] }, onInteract: () => true, objects: (ctx, list) => [...list, 'a'] },
      { id: 'b', onInteract: () => true, objects: (ctx, list) => [...list, 'b'] },
    ]);
    const spy = vi.fn(() => true);
    reg.list[1].onInteract = spy;
    reg.setContext(ctxIn('lobby'));
    expect(reg.claim('onInteract', {}, { now: 0 })).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(reg.pipe('objects', [])).toEqual(['b']);
    reg.setContext(ctxIn('plaza'));
    expect(reg.pipe('objects', [])).toEqual(['a', 'b']);
  });
});

describe('拿掉的 sceneId 判斷改成 scenes 宣告：別的場景不呼叫、那個場景照常呼叫', () => {
  /** [模組, 掛鉤, 場景]：模組裡原本開頭寫 `if (ctx.game.sceneId !== X) return` 的掛鉤 */
  const MOVED = [
    [plaza, 'onEnterScene', 'plaza'], [plaza, 'onEnterScene', 'sanctum'], [plaza, 'onInteract', 'plaza'],
    [plaza, 'draw', 'plaza'], [plaza, 'drawOptions', 'sanctum'], [plaza, 'objects', 'sanctum'],
    [causes, 'onEnterScene', 'causes'], [causes, 'onInteract', 'causes'], [causes, 'draw', 'causes'],
    [causes, 'objects', 'causes'], [causes, 'tick', 'causes'],
    [lobbyScan, 'onEnterScene', 'lobby'], [lobbyScan, 'onLeaveScene', 'lobby'], [lobbyScan, 'tick', 'lobby'],
    [lobbyScan, 'drawFloor', 'lobby'], [lobbyScan, 'draw', 'lobby'], [mobilehints, 'tick', 'lobby'],
    [defense, 'objects', 'defend'], [defense, 'onInteract', 'defend'], [defense, 'draw', 'defend'],
    [festival, 'objects', 'plaza'],
    // devroom 拆成小房間（devroom）與祭典廣場的後台門（devroom-door）兩個模組，各自只在自己的場景
    [devroomDoor, 'onEnterScene', 'plaza'], [devroomDoor, 'onLeaveScene', 'plaza'], [devroomDoor, 'objects', 'plaza'], [devroomDoor, 'onInteract', 'plaza'],
    [devroomDoor, 'tick', 'plaza'], [devroomDoor, 'drawOptions', 'plaza'], [devroomDoor, 'draw', 'plaza'],
    [devroom, 'onEnterScene', 'devroom'], [devroom, 'objects', 'devroom'], [devroom, 'onInteract', 'devroom'], [devroom, 'tick', 'devroom'], [devroom, 'draw', 'devroom'],
  ];
  const spies = [];
  afterEach(() => { while (spies.length) spies.pop().mockRestore(); });

  it.each(MOVED.map(([f, hook, scene]) => [f.id, hook, scene, f]))('%s.%s 只在 %s', (id, hook, scene, feature) => {
    const spy = vi.spyOn(feature, hook).mockImplementation((ctx, value) => (HOOKS[hook] === 'pipe' ? value : undefined));
    spies.push(spy);
    const reg = createRegistry([feature]);
    const fire = () => reg[HOOKS[hook]](hook, HOOKS[hook] === 'pipe' ? [] : {}, {});
    for (const other of ['lobby', 'interlude']) {
      if (other === scene) continue;
      reg.setContext(ctxIn(other));
      fire();
    }
    expect(spy).not.toHaveBeenCalled();
    reg.setContext(ctxIn(scene));
    fire();
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
