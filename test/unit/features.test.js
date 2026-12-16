import { describe, expect, it, vi } from 'vitest';
import { createRegistry, HOOKS, validateFeatures } from '../../public/js/game/registry.js';
import features from '../../public/js/game/features/index.js';
import { createTravel } from '../../public/js/game/travel.js';
import { installBusyLock } from '../../public/js/game/busy.js';

/** 一個會把每次呼叫記到 log 的模組。 */
function recorder(id, log, extra = {}) {
  const feature = { id };
  for (const hook of Object.keys(HOOKS)) {
    feature[hook] = (ctx, ...args) => {
      log.push(`${id}.${hook}`);
      return HOOKS[hook] === 'pipe' ? args[0] : undefined;
    };
  }
  return { ...feature, ...extra };
}

describe('功能模組清單', () => {
  it('啟用的模組：至少有重播、小龍、音樂（各功能自己加進清單），介面都對', () => {
    expect(features.map((f) => f.id)).toEqual(expect.arrayContaining(['replay', 'dragon', 'music']));
    expect(validateFeatures(features)).toEqual([]);
  });

  it('抓得到 id 不對、id 重複、拼錯的掛鉤、不是函式的掛鉤', () => {
    expect(validateFeatures([
      { id: 'Music' },
      { id: 'a', tick() {} },
      { id: 'a', onEnterscene() {} },
      { id: 'b', draw: 1 },
    ])).toEqual([
      'Music: id 要是小寫英數與 -',
      'a: id 重複',
      'a: 不認得的掛鉤 onEnterscene',
      'b: draw 不是函式',
    ]);
    expect(() => createRegistry([{ id: 'x', tikc() {} }])).toThrow('不認得的掛鉤 tikc');
  });
});

describe('掛載點的呼叫順序', () => {
  it('emit：照清單順序呼叫每個模組，第一個參數是 ctx', () => {
    const log = [];
    const ctx = { name: 'ctx' };
    const seen = [];
    const reg = createRegistry([
      recorder('a', log),
      { id: 'b', tick: (c, info) => { seen.push([c, info]); log.push('b.tick'); } },
      recorder('c', log),
    ]);
    reg.setContext(ctx);
    reg.emit('tick', { now: 1 });
    expect(log).toEqual(['a.tick', 'b.tick', 'c.tick']);
    expect(seen).toEqual([[ctx, { now: 1 }]]);
  });

  it('emit：每個都會被呼叫，有任何一個回傳 true 就是 true', () => {
    const log = [];
    const reg = createRegistry([
      recorder('a', log, { onReady: () => { log.push('a'); return true; } }),
      recorder('b', log, { onReady: () => { log.push('b'); } }),
    ]);
    expect(reg.emit('onReady')).toBe(true);
    expect(log).toEqual(['a', 'b']);
    expect(createRegistry([{ id: 'z', onReady() {} }]).emit('onReady')).toBe(false);
  });

  it('claim：第一個回傳 true 的接手，後面的不再呼叫', () => {
    const log = [];
    const reg = createRegistry([
      { id: 'a', onInteract: () => { log.push('a'); return false; } },
      { id: 'b', onInteract: () => { log.push('b'); return true; } },
      { id: 'c', onInteract: () => { log.push('c'); return true; } },
    ]);
    expect(reg.claim('onInteract', { id: 'obj' })).toBe(true);
    expect(log).toEqual(['a', 'b']);
  });

  it('pipe：值依序傳下去；回傳 undefined 或丟錯的模組不改值', () => {
    const onError = vi.fn();
    const reg = createRegistry([
      { id: 'a', objects: (ctx, list) => [...list, 'a'] },
      { id: 'b', objects: () => undefined },
      { id: 'c', objects: () => { throw new Error('boom'); } },
      { id: 'd', objects: (ctx, list) => [...list, 'd'] },
    ], { onError });
    expect(reg.pipe('objects', ['base'])).toEqual(['base', 'a', 'd']);
    expect(onError).toHaveBeenCalledWith('c', 'objects', expect.any(Error));
  });

  it('一個模組丟錯不影響其他模組', () => {
    const log = [];
    const onError = vi.fn();
    const reg = createRegistry([
      { id: 'a', tick: () => { throw new Error('boom'); } },
      { id: 'b', tick: () => { log.push('b'); } },
    ], { onError });
    reg.emit('tick', {});
    expect(log).toEqual(['b']);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('async 的 emit、claim 掛鉤之後才 reject：交給 onError，不留下沒人接的 rejection；回傳值照舊', async () => {
    const onError = vi.fn();
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const log = [];
      const reg = createRegistry([
        { id: 'a', onEnterScene: async () => { await Promise.resolve(); throw new Error('enter boom'); } },
        { id: 'b', onEnterScene: () => { log.push('b'); } },
        { id: 'c', onInteract: async () => { throw new Error('interact boom'); } },
        { id: 'd', onInteract: () => { log.push('d'); return true; } },
        { id: 'e', onEnterScene: async () => { log.push('e'); } },
      ], { onError });
      expect(reg.emit('onEnterScene', 'lobby')).toBe(false);
      // async 掛鉤回傳的 Promise 不是 true：claim 照樣往下問
      expect(reg.claim('onInteract', {})).toBe(true);
      expect(log).toEqual(['b', 'e', 'd']);
      await new Promise((resolve) => { setTimeout(resolve, 0); });
      expect(onError).toHaveBeenCalledTimes(2);
      expect(onError).toHaveBeenCalledWith('a', 'onEnterScene', expect.objectContaining({ message: 'enter boom' }));
      expect(onError).toHaveBeenCalledWith('c', 'onInteract', expect.objectContaining({ message: 'interact boom' }));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('takeover：只有第一個有實作的模組接手；沒有就回傳 null；出錯也會結束', async () => {
    const log = [];
    const reg = createRegistry([
      { id: 'a', tick() {} },
      { id: 'b', intro: async (ctx, info) => { log.push(['b', info.fresh]); } },
      { id: 'c', intro: async () => { log.push(['c']); } },
    ]);
    await reg.takeover('intro', { fresh: true });
    expect(log).toEqual([['b', true]]);
    expect(reg.takeover('transition', {})).toBeNull();
    const onError = vi.fn();
    const broken = createRegistry([{ id: 'x', transition: async () => { throw new Error('boom'); } }], { onError });
    await expect(broken.takeover('transition', {})).resolves.toBeUndefined();
    expect(onError).toHaveBeenCalledWith('x', 'transition', expect.any(Error));
  });

  it('用錯呼叫方式會直接丟錯（核心打錯字時馬上發現）', () => {
    const reg = createRegistry([]);
    expect(() => reg.emit('objects')).toThrow();
    expect(() => reg.pipe('tick', 1)).toThrow();
    expect(() => reg.emit('nope')).toThrow();
  });
});

describe('換場景的掛鉤（transition、onLeaveScene、onEnterScene）', () => {
  /** 不碰 DOM 的假 ctx：記下每一步。 */
  function fakeCtx(list, log) {
    const ctx = {
      game: { sceneId: 'lobby', scene: { name: 'scene.lobby.name' }, inspected: new Set() },
      dialog: { open: false, show: () => log.push('dialog') },
      t: (key) => key,
      features: createRegistry(list),
      setScene: (id, pos, reason) => {
        log.push(`setScene ${id} ${reason}`);
        ctx.game.sceneId = id;
        ctx.features.emit('onEnterScene', { sceneId: id, replaying: false, reason });
      },
      persist: () => log.push('persist'),
      reduced: () => true,
    };
    installBusyLock(ctx);
    ctx.features.setContext(ctx);
    Object.assign(ctx, createTravel(ctx));
    return ctx;
  }

  it('過場模組接管：在它呼叫 swap 時才換場景；過場中 busy；結束後才執行 then', async () => {
    const log = [];
    const ctx = fakeCtx([
      { id: 'walk', transition: async (c, info) => {
        log.push(`transition ${info.from}->${info.to} busy=${c.busy}`);
        await Promise.resolve();
        info.swap();
        log.push('after swap');
      } },
      { id: 'music', onLeaveScene: (c, info) => log.push(`leave ${info.sceneId}->${info.to}`),
        onEnterScene: (c, info) => log.push(`music ${info.sceneId} ${info.reason} replaying=${info.replaying}`) },
    ], log);
    await ctx.travel('services', [320, 268], () => log.push(`then busy=${ctx.busy}`));
    expect(log).toEqual([
      'transition lobby->services busy=true',
      'leave lobby->services',
      'setScene services travel',
      'music services travel replaying=false',
      'persist',
      'after swap',
      'then busy=false',
    ]);
  });

  it('過場模組忘了呼叫 swap，核心照樣換過去；過場中再叫 travel 不理', async () => {
    const log = [];
    const ctx = fakeCtx([{ id: 'walk', transition: async () => { log.push('transition'); } }], log);
    const first = ctx.travel('cache', [1, 2]);
    await ctx.travel('mgmt', [1, 2]);
    await first;
    expect(log).toEqual(['transition', 'setScene cache travel', 'persist']);
  });

  it('leaveScene（claim）：有模組接手就不換場景、不過場、不存檔，busy 照舊是 false；then 不執行', async () => {
    const log = [];
    const seen = [];
    const ctx = fakeCtx([
      { id: 'watch', leaveScene: (c, info) => { seen.push(`watch ${info.sceneId}->${info.to}`); return false; } },
      { id: 'stay', leaveScene: (c, info) => { seen.push(`stay ${info.sceneId}->${info.to}`); return true; } },
      { id: 'late', leaveScene: () => { seen.push('late'); return true; } },
      { id: 'walk', transition: async (c, info) => { log.push('transition'); info.swap(); } },
    ], log);
    await ctx.travel('plaza', [1, 2], () => log.push('then'));
    expect(seen).toEqual(['watch lobby->plaza', 'stay lobby->plaza']);
    expect(log).toEqual([]);
    expect(ctx.busy).toBe(false);
    expect(ctx.game.sceneId).toBe('lobby');
  });

  it('leaveScene 限定場景：只在那個場景擋；沒有模組接手時照常換過去', async () => {
    const log = [];
    const ctx = fakeCtx([
      { id: 'stay', scenes: { leaveScene: ['sanctum'] }, leaveScene: () => true },
      { id: 'walk', transition: async (c, info) => { info.swap(); } },
    ], log);
    await ctx.travel('plaza', [1, 2]);
    expect(log).toEqual(['setScene plaza travel', 'persist']);
    ctx.game.sceneId = 'sanctum';
    log.length = 0;
    await ctx.travel('plaza', [1, 2]);
    expect(log).toEqual([]);
    expect(ctx.game.sceneId).toBe('sanctum');
  });
});

describe('重播與小龍改走掛載點', () => {
  const replay = features.find((f) => f.id === 'replay');
  const dragon = features.find((f) => f.id === 'dragon');

  it('小龍：線索大家都看得到（回到原版）；小龍玩家點到時多一句自己的話', () => {
    const list = [{ id: 'sign', lines: ['a'] }, { id: 'clue', dragon: true, lines: ['b'] }];
    const content = { lies: { clueLines: { clue: 'lies.clue.x' } } };
    const ctx = (name) => ({ content, getSave: () => ({ kind: 'robot', name }) });
    expect(dragon.objects(ctx('Alex'), list)).toEqual(list);
    const mine = dragon.objects(ctx(' efina '), list);
    expect(mine.map((o) => o.id)).toEqual(['sign', 'clue']);
    expect(mine[0].lines).toEqual(['a']);
    expect(mine[1].lines).toEqual(['b', 'lies.clue.x']);
    expect(list[1].lines).toEqual(['b']);
  });

  it('重播：重播中換成小遊戲的物件、存檔記回到碎片旁的位置、凍結看狀態', () => {
    const rp = { props: [{ id: 'crate' }], state: { objects: [{ id: 'svc' }], status: 'won' }, returnPos: [5, 6] };
    const ctx = { game: { replay: rp } };
    expect(replay.objects(ctx, [{ id: 'fragment' }]).map((o) => o.id)).toEqual(['crate', 'svc']);
    expect(replay.onSave(ctx, { pos: [1, 2] }).pos).toEqual([5, 6]);
    expect(replay.freezes(ctx)).toBe(true);
    const idle = { game: { replay: null } };
    expect(replay.objects(idle, [{ id: 'fragment' }]).map((o) => o.id)).toEqual(['fragment']);
    expect(replay.onSave(idle, { pos: [1, 2] }).pos).toEqual([1, 2]);
    expect(replay.freezes(idle)).toBe(false);
  });

  it('兩個模組一起：重播中龍不碎念、影子換外觀', () => {
    const reg = createRegistry(features);
    const ctx = {
      game: { replay: { state: { objects: [] } }, player: { pos: [0, 0] }, inspected: new Set(), sceneId: 'lobby' },
      content: { ghost: { kind: 'ghost', alpha: 0.6 }, dragon: { murmurs: ['m'], murmurEveryMs: 10, murmurMs: 10 } },
      getSave: () => ({ name: 'Efina' }), replaying: () => true, visible: [], t: (k) => k,
    };
    reg.setContext(ctx);
    const base = { now: 0, replay: null, kind: 'dragon', playerAlpha: 1, name: 'Efina', murmur: '' };
    expect(reg.pipe('drawOptions', base)).toMatchObject({ kind: 'ghost', playerAlpha: 0.6, name: '', murmur: '' });
    ctx.game.replay = null;
    ctx.replaying = () => false;
    expect(reg.pipe('drawOptions', base)).toMatchObject({ kind: 'dragon', replay: null, murmur: 'm' });
  });
});
