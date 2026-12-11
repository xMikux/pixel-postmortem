// @ts-check
// 功能模組的掛載點（核心；純函式，不碰 DOM。放在 game/ 而不是 features/，因為核心不能 import features/）：依模組自己宣告的順序（first／last、order.after／before）呼叫掛鉤，
// 宣告了 scenes 的掛鉤只在那些場景呼叫。每個掛鉤的意思、呼叫時機與型別在 types/feature.d.ts 的 Hooks。
/** @import { Ctx } from '../../../types/ctx' */
/** @import { ClaimHook, EmitHook, Feature, HookArgs, HookKinds, PipeHook, PipeRest, PipeValue, SceneHook, TakeoverHook } from '../../../types/feature' */

/**
 * 掛鉤分四種呼叫方式：
 * - emit：全部模組照順序呼叫；只要有一個回傳 true，emit 就回傳 true。
 * - claim：照順序呼叫，第一個回傳 true 的模組接手，後面的不再呼叫。
 * - pipe：把一個值依序交給每個模組改，回傳最後的值（模組不想改就原樣回傳）。
 * - takeover：只呼叫第一個有實作的模組（async），沒有模組實作就由核心用預設做法。
 */
export const HOOKS = /** @type {const} @satisfies {HookKinds} */ ({
  init: 'emit',
  onStart: 'emit',
  onReady: 'emit',
  onStop: 'emit',
  onEnterScene: 'emit',
  onLeaveScene: 'emit',
  onRenderText: 'emit',
  onCards: 'emit',
  freezes: 'emit',
  tick: 'emit',
  draw: 'emit',
  drawOverlay: 'emit',
  onInteract: 'claim',
  leaveScene: 'claim',
  objects: 'pipe',
  enterDialogue: 'pipe',
  drawOptions: 'pipe',
  bag: 'pipe',
  menu: 'pipe',
  settings: 'pipe',
  snapshot: 'pipe',
  onSave: 'pipe',
  intro: 'takeover',
  transition: 'takeover',
});

const ID_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;

/**
 * 可以用 `scenes` 限定場景的掛鉤：都在某個場景裡發生（呼叫時看 ctx.game.sceneId；onLeaveScene 時還是舊場景）。
 * init、onStart、snapshot、onSave 這類跟場景無關的掛鉤一律照常呼叫。
 * @type {readonly SceneHook[]}
 */
export const SCENE_HOOKS = Object.freeze(/** @type {SceneHook[]} */ ([
  'onEnterScene', 'onLeaveScene', 'leaveScene', 'onInteract', 'freezes', 'tick', 'objects', 'enterDialogue', 'drawOptions', 'draw', 'drawOverlay',
]));

/** 模組物件上不是掛鉤的欄位（宣告）。 */
const DECLARATIONS = new Set(['id', 'order', 'first', 'last', 'scenes']);

/** @param {unknown} value @returns {value is string[]} */
function isIdList(value) {
  return Array.isArray(value) && value.every((item) => typeof item === 'string' && item.length > 0);
}

/** @param {string} name @param {any} feature @param {string[]} problems */
function validateOrder(name, feature, problems) {
  if ('order' in feature) {
    const order = feature.order;
    if (!order || typeof order !== 'object' || Array.isArray(order)) {
      problems.push(`${name}: order 要是 { after: [...], before: [...] }`);
    } else {
      for (const [key, value] of Object.entries(order)) {
        if (key !== 'after' && key !== 'before') problems.push(`${name}: order 不認得 ${key} (只有 after / before)`);
        else if (!isIdList(value)) problems.push(`${name}: order.${key} 要是模組 id 的陣列`);
        else if (value.includes(feature.id)) problems.push(`${name}: order.${key} 不能寫自己`);
      }
    }
  }
}

/**
 * 宣告欄位（order、first、last、scenes）的形狀不對時回傳問題。
 * @param {string} name @param {any} feature @returns {string[]}
 */
function declarationProblems(name, feature) {
  const problems = [];
  for (const flag of ['first', 'last']) {
    if (flag in feature && typeof feature[flag] !== 'boolean') problems.push(`${name}: ${flag} 要是 true 或 false`);
  }
  if (feature.first === true && feature.last === true) problems.push(`${name}: first 和 last 不能同時設`);
  validateOrder(name, feature, problems);
  if ('scenes' in feature) {
    const scenes = feature.scenes;
    if (Array.isArray(scenes)) {
      if (!scenes.length || !isIdList(scenes)) problems.push(`${name}: scenes 要是場景 id 的陣列, 不能是空的`);
    } else if (!scenes || typeof scenes !== 'object') {
      problems.push(`${name}: scenes 要是場景 id 的陣列，或 { 掛鉤: [場景 id] }`);
    } else {
      for (const [hook, list] of Object.entries(scenes)) {
        if (!(/** @type {readonly string[]} */ (SCENE_HOOKS)).includes(hook)) problems.push(`${name}: scenes 不能限定 ${hook} (只能限定 ${SCENE_HOOKS.join(' / ')})`);
        else if (typeof feature[hook] !== 'function') problems.push(`${name}: scenes 限定了 ${hook}，但模組沒有這個掛鉤`);
        else if (!Array.isArray(list) || !list.length || !isIdList(list)) problems.push(`${name}: scenes.${hook} 要是場景 id 的陣列, 不能是空的`);
      }
    }
  }
  return problems;
}

/**
 * 定義一個功能模組：原樣回傳，什麼都不做。只是讓 tsc 檢查掛鉤的名字、參數與回傳值（types/feature.d.ts），
 * 編輯器裡 ctx 也有提示；拼錯的掛鉤名字（不在 Feature 裡的欄位）`npm run check` 會報。
 * @template {Feature} F
 * @param {F & Record<Exclude<keyof F, keyof Feature>, never>} feature
 * @returns {F}
 */
export function defineFeature(feature) {
  return feature;
}

/**
 * 檢查模組清單，回傳問題（空陣列表示沒問題）：要有 id（小寫英數與 -）、id 不重複、
 * 只能有 HOOKS 裡的掛鉤（拼錯的名字會被抓到）、掛鉤要是函式；order、first、last、scenes 的形狀要對。
 * 順序的矛盾與循環由 sortFeatures 檢查。
 * @param {any[]} list 還沒檢查過的清單（故意是 any：就是要檢查它長什麼樣子）
 * @returns {string[]}
 */
export function validateFeatures(list) {
  const problems = [];
  const seen = new Set();
  for (const [i, feature] of list.entries()) {
    const name = typeof feature?.id === 'string' ? feature.id : `#${i}`;
    if (!feature || typeof feature !== 'object') {
      problems.push(`${name}: 不是物件`);
      continue;
    }
    if (!ID_PATTERN.test(feature.id ?? '')) problems.push(`${name}: id 要是小寫英數與 -`);
    if (seen.has(feature.id)) problems.push(`${name}: id 重複`);
    seen.add(feature.id);
    for (const [key, value] of Object.entries(feature)) {
      if (DECLARATIONS.has(key)) continue;
      if (!Object.hasOwn(HOOKS, key)) problems.push(`${name}: 不認得的掛鉤 ${key}`);
      else if (typeof value !== 'function') problems.push(`${name}: ${key} 不是函式`);
    }
    problems.push(...declarationProblems(name, feature));
  }
  return problems;
}

/** @param {readonly Feature[]} list @param {Map<string, number>} index @param {(a: number, b: number, why: string) => void} edge */
function addDeclaredEdges(list, index, edge) {
  for (const [i, feature] of list.entries()) {
    for (const id of feature.order?.after ?? []) {
      const j = index.get(id);
      if (j !== undefined) edge(j, i, `${feature.id} 要排在 ${id} 後面 (order.after)`);
    }
    for (const id of feature.order?.before ?? []) {
      const j = index.get(id);
      if (j !== undefined) edge(i, j, `${feature.id} 要排在 ${id} 前面 (order.before)`);
    }
  }
}

/**
 * 依宣告排出呼叫順序（每個掛鉤都用這個順序）：
 * - `first: true` 的排在所有沒設的前面，`last: true` 的排在所有沒設的後面；
 * - `order.after: ['a']`＝排在 a 後面，`order.before: ['b']`＝排在 b 前面；清單裡沒有的 id 不管（模組可以拿掉）；
 * - 其他沒有規定的，照 features/index.js 的清單順序。
 * 矛盾（first 的模組要排在一般模組後面、一般模組要排在 last 的後面…）或循環時丟出錯誤，訊息寫出是哪幾個模組。
 * 清單要先通過 validateFeatures。
 * @template {Feature} F
 * @param {readonly F[]} list
 * @returns {F[]}
 */
export function sortFeatures(list) {
  const index = new Map(list.map((feature, i) => [feature.id, i]));
  /** @param {Feature} f */
  const rank = (f) => (f.first ? 0 : f.last ? 2 : 1);
  const label = ['first', '一般 (沒設 first / last)', 'last'];
  /** @type {Set<number>[]} 每個模組要排在哪些模組前面 */
  const next = list.map(() => new Set());
  /** @type {string[]} */
  const problems = [];
  /** 「a 要排在 b 前面」。 @param {number} a @param {number} b @param {string} why */
  const edge = (a, b, why) => {
    const [ra, rb] = [rank(list[a]), rank(list[b])];
    if (ra > rb) problems.push(`${why}, 但 ${list[a].id} 是 ${label[ra]}, ${list[b].id} 是 ${label[rb]}`);
    else next[a].add(b);
  };
  addDeclaredEdges(list, index, edge);
  if (problems.length) throw new Error(`features 順序矛盾：${problems.join('；')}`);

  // 拓撲排序：每次從「前面的都排好了」的模組裡挑 (first/一般/last, 清單位置) 最小的
  const waiting = list.map(() => 0);
  for (const targets of next) for (const j of targets) waiting[j] += 1;
  const placed = list.map(() => false);
  /** @type {F[]} */
  const out = [];
  for (;;) {
    let pick = -1;
    for (let i = 0; i < list.length; i += 1) {
      if (placed[i] || waiting[i] > 0) continue;
      if (pick < 0 || rank(list[i]) < rank(list[pick])) pick = i;
    }
    if (pick < 0) break;
    placed[pick] = true;
    out.push(list[pick]);
    for (const j of next[pick]) waiting[j] -= 1;
  }
  if (out.length < list.length) throw new Error(`features 順序有循環：${findCycle(list, next, placed)}`);
  return out;
}

/**
 * 在還沒排進去的模組裡找一個循環，寫成「a → b → a」（a 要排在 b 前面…）。
 * @param {readonly Feature[]} list @param {Set<number>[]} next @param {boolean[]} placed
 */
function findCycle(list, next, placed) {
  /** @type {number[]} */
  const path = [];
  const onPath = new Set();
  const done = new Set();
  /** @param {number} i @returns {number[] | null} */
  const visit = (i) => {
    if (onPath.has(i)) return [...path.slice(path.indexOf(i)), i];
    if (done.has(i)) return null;
    path.push(i);
    onPath.add(i);
    for (const j of next[i]) {
      if (placed[j]) continue;
      const found = visit(j);
      if (found) return found;
    }
    path.pop();
    onPath.delete(i);
    done.add(i);
    return null;
  };
  for (let i = 0; i < list.length; i += 1) {
    if (placed[i]) continue;
    const cycle = visit(i);
    if (cycle) return cycle.map((j) => list[j].id).join(' → ');
  }
  return list.filter((_, i) => !placed[i]).map((f) => f.id).join(' / ');
}

/**
 * 模組的某個掛鉤限定在哪些場景（沒限定就是 null）。
 * @param {Feature} feature @param {string} hook @returns {Set<string> | null}
 */
function scenesFor(feature, hook) {
  const scenes = feature.scenes;
  if (!scenes || !(/** @type {readonly string[]} */ (SCENE_HOOKS)).includes(hook)) return null;
  if (Array.isArray(scenes)) return new Set(scenes);
  const list = /** @type {Record<string, readonly string[] | undefined>} */ (scenes)[hook];
  return list ? new Set(list) : null;
}

/**
 * 建立掛載點。模組丟錯時不會弄壞遊戲：錯誤交給 onError，這個模組這次當作沒回傳東西。
 * 呼叫順序是 sortFeatures 排出來的；宣告了 scenes 的掛鉤，不在那些場景時當作模組沒有實作。
 * @param {Feature[]} input features/index.js 的清單（沒有宣告順序的模組照清單順序）
 * @param {{ onError?: (id: string, hook: string, error: unknown) => void }} [opts]
 */
export function createRegistry(input, opts = {}) {
  const problems = validateFeatures(input);
  if (problems.length) throw new Error(`features: ${problems.join('；')}`);
  const list = sortFeatures(input);
  /** @type {Map<Feature, Map<string, Set<string> | null>>} 每個模組每個掛鉤限定的場景（算一次） */
  const sceneCache = new Map(list.map((feature) => [feature, new Map()]));
  const onError = opts.onError ?? ((id, hook, error) => console.error(`feature ${id}.${hook}`, error));
  /** @type {Ctx | null} 掛鉤的第一個參數（遊戲的 ctx），createGame 建好之後設定 */
  let ctx = null;

  /** @param {string} name @param {string} kind */
  function check(name, kind) {
    if (/** @type {Record<string, string>} */ (HOOKS)[name] !== kind) throw new Error(`hook ${name} 不是 ${kind}`);
  }

  /**
   * 掛鉤依名字動態呼叫，參數型別由 emit／claim／pipe／takeover 的簽名把關，這裡就當成一般函式。
   * @param {Feature} feature @param {string} name @param {unknown[]} args
   * @returns {{ ok: boolean, value: any }}
   */
  function call(feature, name, args) {
    try {
      return { ok: true, value: /** @type {any} */ (feature)[name](ctx, ...args) }; // 用 feature[name](…) 呼叫，this 照舊是模組物件
    } catch (error) {
      onError(feature.id, name, error);
      return { ok: false, value: undefined };
    }
  }

  /** 掛鉤本身（只拿來看有沒有實作；呼叫要用 feature[name](…)，this 才會是模組）。 @param {Feature} feature @param {string} name @returns {unknown} */
  function hookOf(feature, name) {
    return /** @type {any} */ (feature)[name];
  }

  /** 這一次要不要呼叫這個模組的這個掛鉤：有實作，而且（有限定場景的話）現在在那些場景。 @param {Feature} feature @param {string} name */
  function active(feature, name) {
    if (typeof hookOf(feature, name) !== 'function') return false;
    const cache = /** @type {Map<string, Set<string> | null>} */ (sceneCache.get(feature));
    if (!cache.has(name)) cache.set(name, scenesFor(feature, name));
    const scenes = cache.get(name);
    return !scenes || scenes.has(/** @type {string} */ (ctx?.game?.sceneId));
  }

  return {
    list,
    /** @param {Ctx} next */
    setContext(next) { ctx = next; },
    /** @param {string} id */
    get(id) { return list.find((feature) => feature.id === id) ?? null; },
    /** 有沒有任何模組實作這個掛鉤。 @param {string} name */
    has(name) { return list.some((feature) => typeof hookOf(feature, name) === 'function'); },
    /** @type {<K extends EmitHook>(name: K, ...args: HookArgs<K>) => boolean} */
    emit(name, ...args) {
      check(name, 'emit');
      let any = false;
      for (const feature of list) {
        if (active(feature, name) && call(feature, name, args).value === true) any = true;
      }
      return any;
    },
    /** @type {<K extends ClaimHook>(name: K, ...args: HookArgs<K>) => boolean} */
    claim(name, ...args) {
      check(name, 'claim');
      for (const feature of list) {
        if (active(feature, name) && call(feature, name, args).value === true) return true;
      }
      return false;
    },
    /** @type {<K extends PipeHook>(name: K, value: PipeValue<K>, ...args: PipeRest<K>) => PipeValue<K>} */
    pipe(name, value, ...args) {
      check(name, 'pipe');
      let current = value;
      for (const feature of list) {
        if (!active(feature, name)) continue;
        const result = call(feature, name, [current, ...args]);
        if (result.ok && result.value !== undefined) current = result.value;
      }
      return current;
    },
    /**
     * 第一個實作這個掛鉤的模組接管；回傳它跑完的 Promise（錯誤已經交給 onError），沒有模組實作就回傳 null。
     * @type {<K extends TakeoverHook>(name: K, ...args: HookArgs<K>) => Promise<void> | null}
     */
    takeover(name, ...args) {
      check(name, 'takeover');
      const feature = list.find((item) => active(item, name));
      if (!feature) return null;
      return Promise.resolve()
        .then(() => /** @type {any} */ (feature)[name](ctx, ...args))
        .then(() => undefined, (error) => onError(feature.id, name, error));
    },
  };
}
