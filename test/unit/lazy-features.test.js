// @ts-check
// 進場景前才載的功能模組（features/index.js 的 lazyFeatures；目前只有開發者的小房間）：
// - 主程式靜態 import 得到的模組裡沒有小房間裡才用的那些檔（不然又會被打包回主程式）。
// - 清單裡先放的薄殼：它有的掛鉤完整的模組都有，宣告的順序一樣；載到之後換上去，呼叫順序跟以前整個模組在清單裡時一樣。
// - 只有薄殼的時候，存檔裡小房間的資料原封不動。
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createI18n, LANGS, lookup } from '../../public/js/engine/i18n.js';
import { LAZY_CONTENT } from '../../public/js/game/content-bundle.js';
import features, { lazyFeatures } from '../../public/js/game/features/index.js';
import shell from '../../public/js/game/features/devroom/shell.js';
import room from '../../public/js/game/features/devroom/room.js';
import { createRegistry, HOOKS, sortFeatures } from '../../public/js/game/registry.js';
import { parseSave, serializeSave } from '../../public/js/game/save.js';
import { bootContent, bootDicts } from '../helpers/boot-content.js';
import { content, dicts } from '../helpers/content.js';

const JS = new URL('../../public/js/', import.meta.url);
const STATIC_IMPORT = /(?:^|\n)[ \t]*(?:import|export)\s+(?:[^'"()]*?\s+from\s+)?['"]([^'"]+)['"]/g;
const DYNAMIC_IMPORT = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g;

/** @type {Map<string, { text: string, statics: string[], dynamics: string[] }>} 檔（public/js/ 底下的路徑）→ 它 import 的檔 */
const parsed = new Map();

/** @param {string} file public/js/ 底下的路徑 */
function parse(file) {
  const cached = parsed.get(file);
  if (cached) return cached;
  const url = new URL(file, JS);
  const text = readFileSync(url, 'utf8');
  // 註解裡的 import('…')（JSDoc 的型別）不算
  const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');
  /** @param {RegExp} pattern @param {string} from */
  const targets = (pattern, from) => [...from.matchAll(pattern)].map((match) => match[1]).filter((spec) => spec.startsWith('.'))
    .map((spec) => fileURLToPath(new URL(spec, url)).slice(fileURLToPath(JS).length));
  const info = { text, statics: targets(STATIC_IMPORT, text), dynamics: targets(DYNAMIC_IMPORT, code) };
  parsed.set(file, info);
  return info;
}

/** 從一個檔出發，靜態 import 一路到得了的檔。 @param {string} entry */
function reachable(entry) {
  const seen = new Set([entry]);
  for (const file of seen) for (const next of parse(file).statics) seen.add(next);
  return seen;
}

const entry = reachable('main.js');
const lazyEntry = 'game/features/devroom.js';
const roomSide = [...reachable(lazyEntry)].filter((file) => !entry.has(file));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('主程式與晚載的那一包各有哪些模組', () => {
  it('讀得到 import：主程式有幾十個模組，每個都存在', () => {
    expect(entry.size).toBeGreaterThan(80);
    for (const file of [...entry, ...roomSide]) expect(existsSync(new URL(file, JS)), file).toBe(true);
    expect(entry.has('game/features/index.js')).toBe(true);
    expect(entry.has('game/scene-chunks.js')).toBe(true);
  });

  it('小房間裡才用的模組，主程式靜態 import 不到', () => {
    const folder = 'game/features/devroom/';
    const wanted = ['room', 'crate', 'critters', 'draw', 'exhibits', 'highlights', 'jukebox', 'pages', 'stats', 'stats-art', 'timeline', 'ui', 'wardrobe']
      .map((name) => `${folder}${name}.js`);
    expect(roomSide).toEqual(expect.arrayContaining([lazyEntry, 'game/features/devroom/stats-board.js', ...wanted]));
    for (const file of [lazyEntry, 'game/features/devroom/devroom-making.js', 'game/features/devroom/stats-board.js', ...wanted]) expect(entry.has(file), file).toBe(false);
  });

  it('小房間留在主程式的只有薄殼、共用的狀態、「關於」的捷徑、後台門與規則', () => {
    const kept = [...entry].filter((file) => /devroom/.test(file)).sort();
    expect(kept).toEqual(['game/devroom/progress.js', 'game/features/devroom/about.js', 'game/features/devroom/door.js', 'game/features/devroom/rules/access.js', 'game/features/devroom/rules/crate.js', 'game/features/devroom/shell.js', 'game/features/devroom/state.js']);
  });

  it('主程式裡的 import() 只有 lazyFeatures 那幾個；製作幕後由小房間那一包再晚一點載', () => {
    const fromEntry = [...entry].flatMap((file) => parse(file).dynamics);
    expect(fromEntry).toEqual([lazyEntry]);
    expect(parse('game/features/index.js').dynamics).toEqual([lazyEntry]);
    const fromRoom = [...new Set(roomSide.flatMap((file) => parse(file).dynamics))];
    expect(fromRoom).toEqual(['game/features/devroom/devroom-making.js']);
  });

  it('主程式的模組寫死的小房間的字，都在開機時的字典裡', async () => {
    const boot = await bootDicts();
    const keys = new Set([...entry].flatMap((file) => [...parse(file).text.matchAll(/['"`]((?:devroom|making)\.[\w.]+)['"`]/g)].map((match) => match[1])));
    const used = [...keys].filter((key) => typeof lookup(dicts['zh-TW'], key) === 'string');
    expect(used.length).toBeGreaterThan(5);
    for (const key of used) for (const lang of LANGS) expect(lookup(boot[lang], key), `${lang} ${key}`).toBe(lookup(dicts[lang], key));
  });
});

describe('lazyFeatures 的宣告', () => {
  it('每一個在清單裡都有同 id 的薄殼、有同名的一包內容，要等它的場景都存在', () => {
    expect(lazyFeatures.map((item) => item.id)).toEqual(['devroom']);
    expect(Object.keys(LAZY_CONTENT).sort()).toEqual(lazyFeatures.map((item) => item.id).sort());
    for (const item of lazyFeatures) {
      expect(features.filter((feature) => feature.id === item.id), item.id).toHaveLength(1);
      expect(item.scenes.length).toBeGreaterThan(0);
      for (const scene of item.scenes) expect(content.scenes[scene], scene).toBeTruthy();
    }
    expect(features.find((feature) => feature.id === 'devroom')).toBe(shell);
  });

  it('load() 載到的是完整的模組，id 一樣', async () => {
    const mod = await lazyFeatures[0].load();
    expect(mod.default).toBe(room);
    expect(mod.default.id).toBe(shell.id);
  });
});

describe('薄殼與完整的模組', () => {
  /** @param {object} feature */
  const hooksOf = (feature) => Object.keys(HOOKS).filter((name) => typeof (/** @type {any} */ (feature))[name] === 'function');

  it('薄殼有的掛鉤完整的模組都有；薄殼只有每個場景都要跑的那幾個', () => {
    expect(hooksOf(shell).sort()).toEqual(['drawOptions', 'init', 'onRenderText', 'onStart', 'snapshot']);
    for (const name of hooksOf(shell)) expect(hooksOf(room), name).toContain(name);
    // 完整的模組多出來的，都限定在小房間、或收的是房間裡的狀態（沒進過房間就沒有東西要收）
    const extra = hooksOf(room).filter((name) => !hooksOf(shell).includes(name)).sort();
    expect(extra).toEqual(['draw', 'freezes', 'objects', 'onEnterScene', 'onInteract', 'onLeaveScene', 'onStop', 'tick']);
    const scoped = /** @type {Record<string, string[]>} */ (room.scenes);
    for (const name of ['draw', 'objects', 'onEnterScene', 'onInteract', 'tick']) expect(scoped[name], name).toEqual(['devroom']);
  });

  it('宣告的順序一樣（都沒有 first／last／order），換上去不會改變別人的先後', () => {
    for (const key of ['first', 'last', 'order']) expect(/** @type {any} */ (shell)[key], key).toEqual(/** @type {any} */ (room)[key]);
    const withRoom = features.map((feature) => (feature.id === 'devroom' ? room : feature));
    expect(sortFeatures(withRoom).map((feature) => feature.id)).toEqual(sortFeatures(features).map((feature) => feature.id));
  });

  it('薄殼的掛鉤在別的場景做的事跟完整的模組一樣：state 的 devroom 欄位、換裝', async () => {
    vi.stubGlobal('document', { getElementById: () => null });
    const boot = await bootContent();
    const save = {
      v: 4, lang: 'zh-TW', scene: 'plaza', pos: [0, 0], inspected: ['sanctum/finale', 'devroom/door-found'], kind: 'robot', name: 'Efina', cards: [],
      ext: { achievements: { finale: 1 }, devroom: { dressed: true, eaten: ['x'], spot: true } }, // 暱稱 Efina＝小龍
    };
    const ctx = /** @type {any} */ ({
      content: boot, game: { sceneId: 'plaza', inspected: new Set(save.inspected) }, getSave: () => save, featureData: (/** @type {string} */ id) => /** @type {any} */ (save.ext)[id],
      replaying: () => false, reduced: () => true, keepStorage: null, t: (/** @type {string} */ key) => key,
    });
    const opts = /** @type {any} */ ({ kind: 'dragon' });
    expect(shell.drawOptions?.(ctx, opts)).toEqual(room.drawOptions?.(ctx, opts));
    expect(shell.drawOptions?.(ctx, opts)).not.toEqual(opts); // 真的換了裝
    expect(shell.snapshot?.(ctx, /** @type {any} */ ({}))).toEqual(room.snapshot?.(ctx, /** @type {any} */ ({})));
  });
});

describe('registry.replace：載到之後把薄殼換成完整的模組', () => {
  it('換之前小房間裡沒有房間的物件；換之後有，而且每個掛鉤的呼叫順序跟整個模組一開始就在清單裡時一樣', () => {
    const reg = createRegistry([...features]);
    const ctx = /** @type {any} */ ({
      content, game: { sceneId: 'devroom', scene: content.scenes.devroom, inspected: new Set(), player: { pos: [320, 290] } },
      getSave: () => ({ inspected: [], ext: {} }), featureData: () => undefined, replaying: () => false, reduced: () => true, keepStorage: null,
      t: createI18n(dicts, 'zh-TW').t,
    });
    reg.setContext(ctx);
    expect(reg.get('devroom')).toBe(shell);
    const before = reg.list;
    reg.replace(room);
    expect(reg.get('devroom')).toBe(room);
    expect(reg.list).not.toBe(before);
    const fromStart = createRegistry(features.map((feature) => (feature.id === 'devroom' ? room : feature)));
    expect(reg.list.map((feature) => feature.id)).toEqual(fromStart.list.map((feature) => feature.id));
    expect(reg.list.map((feature) => feature.id)).toEqual(before.map((feature) => feature.id));
    for (const name of Object.keys(HOOKS)) expect(reg.has(name), name).toBe(fromStart.has(name));
  });

  it('換了之後新的掛鉤真的被呼叫，而且只在它宣告的場景', () => {
    const tick = vi.spyOn(room, 'tick').mockImplementation(() => {});
    try {
      const reg = createRegistry([...features].filter((feature) => ['devroom', 'doors'].includes(feature.id)));
      const ctx = /** @type {any} */ ({ game: { sceneId: 'lobby' } });
      reg.setContext(ctx);
      reg.replace(room);
      reg.emit('tick', /** @type {any} */ ({ now: 0, dt: 0, frozen: false }));
      expect(tick).not.toHaveBeenCalled();
      ctx.game.sceneId = 'devroom';
      reg.emit('tick', /** @type {any} */ ({ now: 16, dt: 16, frozen: false }));
      expect(tick).toHaveBeenCalledTimes(1);
    } finally {
      tick.mockRestore();
    }
  });

  it('清單裡沒有這個 id、或換上去之後不合規定：丟錯，原本的清單不動', () => {
    const reg = createRegistry([...features]);
    const before = reg.list;
    expect(() => reg.replace(/** @type {any} */ ({ id: 'attic' }))).toThrow('清單裡沒有 attic');
    expect(() => reg.replace(/** @type {any} */ ({ id: 'devroom', order: { after: ['devroom'] } }))).toThrow(/^features: /);
    expect(reg.list).toBe(before);
    expect(reg.get('devroom')).toBe(shell);
  });
});

describe('只有薄殼的時候，存檔裡小房間的資料原封不動', () => {
  it('開機、開始遊戲、換語言、每一幀的掛鉤都跑過，再存檔、讀檔：ext.devroom 一個欄位都沒變', async () => {
    vi.stubGlobal('document', { getElementById: () => null });
    const boot = await bootContent();
    const data = {
      crate: { seen: [...(content.devroom?.crate.pool ?? []).slice(0, 2)], bag: ['later'] }, drawn: ['p1'], eaten: ['fib'], spot: true, dressed: true,
      future: { added: 'by a newer version' },
    };
    const original = structuredClone(data);
    let save = /** @type {any} */ ({
      v: 4, lang: 'zh-TW', scene: 'plaza', pos: [252, 213], inspected: ['lobby/guide', 'sanctum/finale'], kind: 'robot', name: '', cards: [],
      ext: { achievements: { finale: 1765400000000 }, devroom: data },
    });
    const ctx = /** @type {any} */ ({
      content: boot, game: { sceneId: 'plaza', scene: boot.scenes.plaza, inspected: new Set(save.inspected), player: { pos: [252, 213] } },
      getSave: () => save, setSave: (/** @type {object} */ next) => { save = next; },
      featureData: (/** @type {string} */ id) => save.ext?.[id],
      setFeatureData: (/** @type {string} */ id, /** @type {unknown} */ value) => { save = { ...save, ext: { ...save.ext, [id]: value } }; },
      persist: vi.fn(), showToast: vi.fn(), track: vi.fn(), say: vi.fn(), refreshObjects: vi.fn(),
      dialog: { show: vi.fn(), open: false }, sheet: { isOpen: false }, keepStorage: null,
      replaying: () => false, reduced: () => true, t: createI18n(dicts, 'zh-TW').t,
    });
    const reg = createRegistry([shell]);
    reg.setContext(ctx);
    reg.emit('init');
    reg.emit('onStart');
    reg.emit('onRenderText');
    reg.emit('tick', /** @type {any} */ ({ now: 0, dt: 16, frozen: false }));
    reg.pipe('drawOptions', /** @type {any} */ ({ kind: 'robot' }));
    reg.pipe('snapshot', /** @type {any} */ ({}), 0);
    expect(save.ext.devroom).toEqual(original);
    const stored = parseSave(serializeSave(save), boot);
    expect(stored?.ext?.devroom).toEqual(original);
  });
});
