// @ts-check
// registry.js 的分派表（最佳化清單 B2）：建立時就依掛鉤名字排好有實作的模組、依場景快取要呼叫的子集，呼叫時不配置包裝物件。
// 這裡拿改之前的寫法（每次呼叫掃過全部模組、每個模組呼叫前才看場景）當對照，隨機產生模組與行為，
// 比對兩邊的呼叫順序、參數、回傳值、錯誤回報都一模一樣；也包含模組在掛鉤裡換了場景的情況。
import { describe, expect, it, vi } from 'vitest';
import { createRegistry, HOOKS, SCENE_HOOKS, sortFeatures } from '../../public/js/game/registry.js';

/** 改之前的分派（a4d1dbe 的 createRegistry 去掉檢查）：每個模組呼叫前才看有沒有實作、現在在不在它限定的場景。 */
/** @param {any[]} input @param {any} ctx @param {(id: string, hook: string, error: unknown) => void} onError */
function reference(input, ctx, onError) {
  const list = sortFeatures(input);
  /** @param {any} feature @param {string} hook */
  const scenesFor = (feature, hook) => {
    const scenes = feature.scenes;
    if (!scenes || !(/** @type {readonly string[]} */ (SCENE_HOOKS)).includes(hook)) return null;
    if (Array.isArray(scenes)) return new Set(scenes);
    return scenes[hook] ? new Set(scenes[hook]) : null;
  };
  /** @param {any} feature @param {string} name */
  const active = (feature, name) => {
    if (typeof feature[name] !== 'function') return false;
    const scenes = scenesFor(feature, name);
    return !scenes || scenes.has(ctx?.game?.sceneId);
  };
  /** @param {any} feature @param {string} name @param {unknown[]} args */
  const call = (feature, name, args) => {
    try {
      return { ok: true, value: feature[name](ctx, ...args) };
    } catch (error) {
      onError(feature.id, name, error);
      return { ok: false, value: undefined };
    }
  };
  return {
    /** @param {string} name @param {...unknown} args */
    emit(name, ...args) {
      let any = false;
      for (const feature of list) if (active(feature, name) && call(feature, name, args).value === true) any = true;
      return any;
    },
    /** @param {string} name @param {...unknown} args */
    claim(name, ...args) {
      for (const feature of list) if (active(feature, name) && call(feature, name, args).value === true) return true;
      return false;
    },
    /** @param {string} name @param {unknown} value @param {...unknown} args */
    pipe(name, value, ...args) {
      let current = value;
      for (const feature of list) {
        if (!active(feature, name)) continue;
        const result = call(feature, name, [current, ...args]);
        if (result.ok && result.value !== undefined) current = result.value;
      }
      return current;
    },
  };
}

/** 有種子的亂數（mulberry32），每次跑都一樣。 @param {number} seed */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SCENES = ['lobby', 'plaza', 'room'];
/** 拿來測的掛鉤：有限定場景的 emit／claim／pipe，跟不能限定場景的 emit／pipe（snapshot 有第二個參數）。 */
const TESTED = /** @type {const} */ (['tick', 'draw', 'onInteract', 'objects', 'drawOptions', 'onStart', 'snapshot']);

/**
 * 隨機的模組規格：各自實作哪些掛鉤、限定哪些場景、first／last／order。
 * @param {() => number} rand @returns {any[]}
 */
function randomSpecs(rand) {
  const n = 2 + Math.floor(rand() * 8);
  const subset = () => SCENES.filter(() => rand() < 0.5);
  return Array.from({ length: n }, (_, i) => {
    const hooks = TESTED.filter(() => rand() < 0.6);
    const spec = /** @type {any} */ ({ id: `f${i}`, hooks });
    const r = rand();
    if (r < 0.25) {
      const scenes = subset();
      if (scenes.length) spec.scenes = scenes;
    } else if (r < 0.5) {
      /** @type {Record<string, string[]>} */
      const per = {};
      for (const hook of hooks) {
        const scenes = subset();
        if ((/** @type {readonly string[]} */ (SCENE_HOOKS)).includes(hook) && scenes.length && rand() < 0.6) per[hook] = scenes;
      }
      if (Object.keys(per).length) spec.scenes = per;
    }
    const flag = rand();
    if (flag < 0.15) spec.first = true;
    else if (flag < 0.3) spec.last = true;
    return spec;
  }).map((spec, i, all) => {
    // order.after 只接在同一級（沒設 first／last）的前面模組後面，不然是矛盾的宣告
    const plain = all.slice(0, i).filter((other) => !other.first && !other.last);
    if (plain.length && !spec.first && !spec.last && rand() < 0.3) spec.order = { after: [plain[Math.floor(rand() * plain.length)].id] };
    return spec;
  });
}

/**
 * 照規格做出模組。每一次呼叫的行為（回傳什麼、丟不丟錯、要不要換場景）由種子＋模組＋掛鉤＋第幾次決定，
 * 所以兩邊（對照與新的）只要呼叫順序一樣，看到的就一樣；呼叫都記進 log。
 * @param {any[]} specs @param {number} seed @param {string[]} log
 */
function build(specs, seed, log) {
  return specs.map((spec) => {
    /** @type {any} */
    const feature = { id: spec.id };
    if (spec.scenes) feature.scenes = spec.scenes;
    if (spec.first) feature.first = true;
    if (spec.last) feature.last = true;
    if (spec.order) feature.order = spec.order;
    for (const hook of spec.hooks) {
      let count = 0;
      feature[hook] = function (/** @type {any} */ ctx, /** @type {unknown[]} */ ...args) {
        count += 1;
        const rand = rng(seed ^ (spec.id.charCodeAt(1) * 7919) ^ (hook.length * 104729) ^ (count * 15485863));
        log.push(`${this.id}.${hook}@${ctx.game.sceneId}(${args.length}:${JSON.stringify(args)})`);
        if (rand() < 0.15) ctx.game.sceneId = SCENES[Math.floor(rand() * SCENES.length)];
        const r = rand();
        if (r < 0.15) throw new Error(`${this.id}.${hook} boom`);
        if (r < 0.35) return true;
        if (r < 0.5) return undefined;
        if (r < 0.6) return false;
        return [`${this.id}#${count}`];
      };
    }
    return feature;
  });
}

/** 依掛鉤的呼叫方式呼叫一次（pipe 的值、snapshot 的第二個參數都固定）。 @param {any} reg @param {string} hook */
function invoke(reg, hook) {
  const kind = /** @type {Record<string, string>} */ (HOOKS)[hook];
  if (kind === 'pipe') return hook === 'snapshot' ? reg.pipe(hook, ['start'], 42) : reg.pipe(hook, ['start']);
  if (hook === 'draw') return reg[kind](hook, 'g', 'view');
  if (hook === 'onInteract') return reg[kind](hook, { id: 'obj' }, { now: 1 });
  if (hook === 'tick') return reg[kind](hook, { now: 1, dt: 0.016 });
  return reg[kind](hook);
}

describe('分派表跟改之前的分派一模一樣', () => {
  /**
   * 跑一組：同一份規格各做一份模組，對照與新的各自跑同一串呼叫，回傳兩邊的記錄。
   * @param {number} seed
   */
  function compare(seed) {
    const rand = rng(seed);
    const specs = randomSpecs(rand);
    // 每一次呼叫前要不要先換場景（null＝不換），先決定好，兩邊才會一樣
    const calls = Array.from({ length: 40 }, () => ({
      hook: TESTED[Math.floor(rand() * TESTED.length)],
      scene: rand() < 0.5 ? SCENES[Math.floor(rand() * SCENES.length)] : null,
    }));
    /** @param {'ref' | 'new'} which */
    const run = (which) => {
      /** @type {string[]} */
      const log = [];
      const ctx = { game: { sceneId: SCENES[0] } };
      const onError = (/** @type {string} */ id, /** @type {string} */ hook, /** @type {any} */ error) => { log.push(`error ${id}.${hook}: ${error.message}`); };
      const features = build(specs, seed, log);
      /** @type {any} */
      let reg;
      if (which === 'ref') {
        reg = reference(features, ctx, onError);
      } else {
        reg = createRegistry(features, { onError });
        reg.setContext(ctx);
      }
      for (const { hook, scene } of calls) {
        if (scene) ctx.game.sceneId = scene;
        log.push(`=> ${hook}: ${JSON.stringify(invoke(reg, hook))}`);
      }
      return log;
    };
    return { ref: run('ref'), now: run('new') };
  }

  it('隨機 500 組模組，各呼叫 40 次（含掛鉤裡換場景、丟錯、回傳 undefined、first／last／order、scenes 兩種寫法）', () => {
    let switched = 0;
    let errors = 0;
    for (let seed = 1; seed <= 500; seed += 1) {
      const { ref, now } = compare(seed);
      expect(now, `seed ${seed}`).toEqual(ref);
      errors += ref.filter((line) => line.startsWith('error ')).length;
      // 掛鉤裡換了場景、同一次呼叫裡後面的模組看到的是新場景
      for (let i = 1; i < ref.length; i += 1) {
        const scene = (/** @type {string} */ line) => /@(\w+)\(/.exec(line)?.[1];
        if (!ref[i].startsWith('=>') && !ref[i - 1].startsWith('=>') && scene(ref[i]) && scene(ref[i - 1]) && scene(ref[i]) !== scene(ref[i - 1])) switched += 1;
      }
    }
    // 確認隨機資料真的有走到這兩種情況
    expect(switched).toBeGreaterThan(50);
    expect(errors).toBeGreaterThan(100);
  });
});

describe('分派表的細節', () => {
  const ctxIn = (/** @type {string} */ sceneId) => /** @type {any} */ ({ game: { sceneId } });

  it('換場景之後用新場景的子集；換回來也對', () => {
    const calls = /** @type {string[]} */ ([]);
    const reg = createRegistry([
      { id: 'a', tick: () => { calls.push('a'); } },
      { id: 'b', scenes: ['plaza'], tick: () => { calls.push('b'); } },
      { id: 'c', scenes: { tick: ['lobby'] }, tick: () => { calls.push('c'); } },
    ]);
    const ctx = ctxIn('lobby');
    reg.setContext(ctx);
    const tick = /** @type {any} */ ({ now: 0, dt: 0 });
    reg.emit('tick', tick);
    ctx.game.sceneId = 'plaza';
    reg.emit('tick', tick);
    ctx.game.sceneId = 'lobby';
    reg.emit('tick', tick);
    expect(calls).toEqual(['a', 'c', 'a', 'b', 'a', 'c']);
  });

  it('還沒設 ctx：限定了場景的模組不呼叫，其他照常', () => {
    const calls = /** @type {string[]} */ ([]);
    const reg = createRegistry([
      { id: 'a', tick: () => { calls.push('a'); } },
      { id: 'b', scenes: ['lobby'], tick: () => { calls.push('b'); } },
    ]);
    reg.emit('tick', /** @type {any} */ ({ now: 0, dt: 0 }));
    expect(calls).toEqual(['a']);
  });

  it('this 是模組；建立之後才用 vi.spyOn 換掉的掛鉤照樣呼叫得到', () => {
    const feature = { id: 'a', tick() { return this.id; } };
    const reg = createRegistry([feature]);
    reg.setContext(ctxIn('lobby'));
    const spy = vi.spyOn(feature, 'tick');
    reg.emit('tick', /** @type {any} */ ({ now: 0, dt: 0 }));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.results[0].value).toBe('a');
  });

  it('參數個數跟呼叫端給的一樣（不多塞 undefined）', () => {
    /** @type {number[]} */
    const counts = [];
    const reg = createRegistry([{
      id: 'a',
      onStart(/** @type {unknown[]} */ ...args) { counts.push(args.length); },
      draw(/** @type {unknown[]} */ ...args) { counts.push(args.length); },
      snapshot(/** @type {unknown[]} */ ...args) { counts.push(args.length); },
      objects(/** @type {unknown[]} */ ...args) { counts.push(args.length); },
    }]);
    reg.setContext(ctxIn('lobby'));
    reg.emit('onStart');
    reg.emit('draw', /** @type {any} */ ('g'), /** @type {any} */ ('view'));
    reg.pipe('snapshot', /** @type {any} */ ({}), 1);
    reg.pipe('objects', []);
    expect(counts).toEqual([1, 3, 3, 2]);
  });

  it('takeover：第一個有實作的模組接手，丟錯交給 onError；沒有就回傳 null', async () => {
    const onError = vi.fn();
    const reg = createRegistry([
      { id: 'a' },
      { id: 'b', intro: () => { throw new Error('boom'); } },
      { id: 'c', intro: () => {} },
    ], { onError });
    reg.setContext(ctxIn('lobby'));
    await reg.takeover('intro', /** @type {any} */ ({}));
    expect(onError).toHaveBeenCalledWith('b', 'intro', expect.any(Error));
    expect(reg.takeover('transition', /** @type {any} */ ({}))).toBeNull();
  });
});
