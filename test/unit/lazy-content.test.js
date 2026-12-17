// @ts-check
// 開發者小房間的內容進房間前才載（game/content-bundle.js 的 LAZY_CONTENT）。開機時 content.devroom 與字典只有留在核心的欄位；
// 這裡拿「開機時的內容」跟「完整的內容」比：房間以外會讀它的每個地方，兩邊算出來的結果要一樣；
// 那一包併進來之後，要跟一次載完整的一模一樣。動了房間以外的讀法、或 LAZY_CONTENT 留的欄位，這裡會抓到。
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createI18n, LANGS, lookup } from '../../public/js/engine/i18n.js';
import { createSpritesFromLoaded, parseManifestEntry } from '../../public/js/engine/sprites.js';
import { LAZY_CONTENT } from '../../public/js/game/content-bundle.js';
import { ENTERED } from '../../public/js/game/devroom/progress.js';
import { LANTERN, PLAZA_DOOR } from '../../public/js/game/features/devroom/rules/access.js';
import { collectionProgress, collectionUnlocks, cratePool } from '../../public/js/game/features/collection.js';
import door from '../../public/js/game/features/devroom/door.js';
import shell, { catchUpUnlocks, roomSnapshot, wearDress } from '../../public/js/game/features/devroom/shell.js';
import { allFlags, cratePool as roomCratePool, doorState, finale, lieDefs } from '../../public/js/game/features/devroom/state.js';
import { spritePlan } from '../../public/js/game/travel.js';
import { bootContent, bootDicts, mergeChunk } from '../helpers/boot-content.js';
import { content as full, dicts as fullDicts, readJson, textKeys } from '../helpers/content.js';

/** @typedef {import('../../types/ctx').Content} Content */

/** @type {Content} */
let boot;
/** @type {Record<string, Record<string, any>>} */
let bootDict;
beforeAll(async () => {
  [boot, bootDict] = await Promise.all([bootContent(), bootDicts()]);
});

const room = /** @type {NonNullable<Content['devroom']>} */ (full.devroom);
const FINALE = { finale: 1765400000000 };
const flags16 = /** @type {string[]} */ (room.achievements.find((a) => a.id === 'devroom-all')?.rule?.flags);
const lieIds = room.lies.items.map((lie) => lie.id);

/**
 * 幾種存檔：空的、謝幕後找到門、小房間裡幾乎都做完的小龍。
 * @returns {{ label: string, dragon: boolean, inspected: string[], ext: Record<string, any> }[]} dragon：暱稱是 Efina（玩的是小龍）
 */
const saves = () => [
  { label: '新存檔', dragon: false, inspected: [], ext: {} },
  { label: '謝幕後找到門', dragon: false, inspected: ['sanctum/finale', 'devroom/door-found'], ext: { achievements: { ...FINALE } } },
  {
    label: '小房間做到一半',
    dragon: false,
    inspected: ['sanctum/finale', 'devroom/door-found', ENTERED, ...flags16.slice(0, 9)],
    ext: { achievements: { ...FINALE }, devroom: { crate: { seen: room.crate.pool.slice(0, 3), bag: [] }, drawn: room.papers.slice(0, 2).map((p) => p.id), spot: true } },
  },
  {
    label: '小龍全做完',
    dragon: true,
    inspected: ['sanctum/finale', 'devroom/door-found', ENTERED, 'dragon/arrived', ...flags16],
    ext: {
      achievements: { ...FINALE, 'devroom-nap': 1765400001000 },
      devroom: { crate: { seen: [...room.crate.pool], bag: [] }, drawn: room.papers.map((p) => p.id), eaten: [...lieIds], dressed: true, spot: true },
    },
  },
];

/**
 * 薄殼與後台門用得到的假 ctx。
 * @param {Content} content @param {ReturnType<typeof saves>[number]} from @param {string} [scene]
 */
function fakeCtx(content, from, scene = 'plaza') {
  const save = { v: 2, lang: 'zh-TW', scene, pos: [0, 0], inspected: [...from.inspected], kind: 'robot', name: from.dragon ? 'Efina' : 'Tester', cards: [], ext: structuredClone(from.ext) };
  const zh = createI18n(fullDicts, 'zh-TW');
  return /** @type {any} */ ({
    content,
    game: { sceneId: scene, scene: content.scenes[scene], inspected: new Set(from.inspected), player: { pos: [300, 230] } },
    persist: vi.fn(), showToast: vi.fn(), track: vi.fn(), say: vi.fn(), travel: vi.fn(), refreshObjects: vi.fn(), markInspected: vi.fn(),
    dialog: { show: vi.fn(), open: false },
    keepStorage: null,
    replaying: () => false,
    getSave: () => save,
    setSave: (/** @type {object} */ next) => Object.assign(save, next),
    featureData: (/** @type {string} */ id) => save.ext?.[id],
    setFeatureData: (/** @type {string} */ id, /** @type {unknown} */ value) => { save.ext = { ...save.ext, [id]: value }; },
    t: zh.t,
    reduced: () => true,
    sheet: { isOpen: false },
  });
}

describe('開機時的內容：小房間只留房間以外要的欄位', () => {
  it('devroom.json 只剩 LAZY_CONTENT 列的欄位，展品只剩 id 與旗標；製作幕後整個不在', () => {
    const kept = /** @type {Record<string, unknown>} */ (/** @type {any} */ (LAZY_CONTENT.devroom['rooms/devroom/devroom.json']).devroom);
    expect(Object.keys(/** @type {object} */ (boot.devroom)).sort()).toEqual(Object.keys(kept).filter((field) => field in room).sort());
    expect(boot.devroom?.exhibits.map((exhibit) => Object.keys(exhibit).sort())).toEqual(room.exhibits.map(() => ['flag', 'id']));
    expect(boot.making).toBeUndefined();
    expect(JSON.stringify(boot.devroom).length).toBeLessThan(JSON.stringify(room).length / 10);
  });

  it('場景檔整個在（存檔在不在這一間、地圖、圖的分批載入都要看它）；其他的內容跟完整的一樣', () => {
    expect(boot.scenes.devroom).toEqual(full.scenes.devroom);
    const { devroom: _a, making: _b, ...restBoot } = boot;
    const { devroom: _c, making: _d, ...restFull } = full;
    expect(restBoot).toEqual(restFull);
  });

  it('字典：小房間的字只留場景名字、後台門、「關於」的捷徑，值跟完整的一樣；別的房間與共用的字不變', () => {
    for (const lang of LANGS) {
      expect(bootDict[lang].scene.devroom).toEqual(fullDicts[lang].scene.devroom);
      expect(Object.keys(bootDict[lang].devroom).sort()).toEqual(['about', 'door']);
      expect(bootDict[lang].devroom.door).toEqual(fullDicts[lang].devroom.door);
      expect(bootDict[lang].devroom.about).toEqual(fullDicts[lang].devroom.about);
      // 製作幕後的字（making）只有房間裡的面板用，整個等那一包
      expect(bootDict[lang].making).toBeUndefined();
      const { devroom: _a, ...restBoot } = bootDict[lang];
      const { devroom: _b, making: _c, ...restFull } = fullDicts[lang];
      expect(restBoot).toEqual(restFull);
      expect(JSON.stringify(bootDict[lang].devroom).length).toBeLessThan(JSON.stringify(fullDicts[lang].devroom).length / 10);
    }
  });
});

describe('房間以外讀小房間內容的地方：開機時的內容算出來跟完整的一樣', () => {
  it.each(saves())('收集進度、收藏家與龍龍愛好者（$label）', (save) => {
    for (const dragon of [false, true]) {
      expect(collectionProgress(boot, save, { dragon }), `dragon ${dragon}`).toEqual(collectionProgress(full, save, { dragon }));
    }
    expect(cratePool(boot)).toEqual(cratePool(full));
    expect(cratePool(boot).length).toBeGreaterThan(0);
    const unlocked = save.ext.achievements ?? {};
    expect(collectionUnlocks(boot, save, unlocked)).toEqual(collectionUnlocks(full, save, unlocked));
  });

  it.each(saves())('薄殼：pixelRpg.state 的 devroom 欄位、門的狀態、換裝、補發成就（$label）', (save) => {
    const [a, b] = [fakeCtx(boot, save), fakeCtx(full, save)];
    expect(roomSnapshot(a, /** @type {any} */ ({}))).toEqual(roomSnapshot(b, /** @type {any} */ ({})));
    expect(allFlags(a)).toEqual(allFlags(b));
    expect(lieDefs(a).map((lie) => lie.id)).toEqual(lieDefs(b).map((lie) => lie.id));
    expect(roomCratePool(a).map((reject) => reject.id)).toEqual(roomCratePool(b).map((reject) => reject.id));
    expect([finale(a), doorState(a)]).toEqual([finale(b), doorState(b)]);
    const opts = /** @type {any} */ ({ kind: save.dragon ? 'dragon' : 'robot' });
    expect(wearDress(a, opts)).toEqual(wearDress(b, opts));
    expect(shell.drawOptions?.(a, opts)).toEqual(wearDress(b, opts));
    catchUpUnlocks(a, save.inspected);
    catchUpUnlocks(b, save.inspected);
    expect(Object.keys(a.getSave().ext.achievements ?? {}).sort()).toEqual(Object.keys(b.getSave().ext.achievements ?? {}).sort());
  });

  it('換裝真的有換：小龍穿著衣櫃的衣服時，開機時的內容也換成換裝圖', () => {
    const opts = /** @type {any} */ ({ kind: 'dragon' });
    expect(wearDress(fakeCtx(boot, saves()[3]), opts)).not.toEqual(opts);
    expect(wearDress(fakeCtx(boot, saves()[2]), opts)).toBe(opts);
  });

  it('補發成就真的有發：全做完的存檔用開機時的內容也解開「吃飽了」與「幕後花絮」', () => {
    const ctx = fakeCtx(boot, saves()[3]);
    catchUpUnlocks(ctx, saves()[3].inspected);
    expect(Object.keys(ctx.getSave().ext.achievements)).toEqual(expect.arrayContaining(['devroom-fed', 'devroom-all']));
  });

  it.each(saves())('祭典廣場的後台門：給的物件一樣（$label）', (save) => {
    const [a, b] = [fakeCtx(boot, save), fakeCtx(full, save)];
    const strip = (/** @type {any[]} */ list) => JSON.parse(JSON.stringify(list));
    expect(strip(door.objects?.(a, []) ?? [])).toEqual(strip(door.objects?.(b, []) ?? []));
  });

  it('謝幕後的後台門真的在：石板，找到之後是通往小房間的門', () => {
    const before = fakeCtx(boot, { ...saves()[1], inspected: ['sanctum/finale'] });
    expect((door.objects?.(before, []) ?? []).map((obj) => obj.id)).toContain(LANTERN.id);
    const found = (door.objects?.(fakeCtx(boot, saves()[1]), []) ?? []).find((obj) => obj.id === PLAZA_DOOR.id);
    expect(found?.door?.to).toBe('devroom');
  });

  it('圖的分批載入：別的場景要哪些圖不變；小房間的圖等那一包到了才算得全', () => {
    const manifest = /** @type {Record<string, unknown>} */ (readJson('assets/manifest.json'));
    /** @type {Record<string, NonNullable<ReturnType<typeof parseManifestEntry>>>} */
    const metas = {};
    for (const [key, value] of Object.entries(manifest)) {
      const meta = parseManifestEntry(value);
      if (meta) metas[key] = meta;
    }
    const sprites = createSpritesFromLoaded(metas, new Map(), (img) => img);
    const [a, b] = [spritePlan(boot, sprites), spritePlan(full, sprites)];
    expect([...a.common].sort()).toEqual([...b.common].sort());
    for (const scene of Object.keys(full.scenes).filter((id) => id !== 'devroom')) {
      expect([...(a.scenes.get(scene) ?? [])].sort(), scene).toEqual([...(b.scenes.get(scene) ?? [])].sort());
    }
    const [early, whole] = [a.scenes.get('devroom') ?? [], b.scenes.get('devroom') ?? []];
    for (const name of early) expect(whole).toContain(name);
    expect(whole.length).toBeGreaterThan(early.length);
  });

  it('別的場景與共用資料提到的每個字都在開機時的字典裡（房間以外不會顯示成鍵）', () => {
    // 小房間場景檔裡物件的名字與台詞只有人在房間裡才會顯示，那時字典已經補齊
    const outside = { ...boot, scenes: Object.fromEntries(Object.entries(boot.scenes).filter(([id]) => id !== 'devroom')) };
    expect(textKeys(outside).length).toBeGreaterThan(300);
    for (const lang of LANGS) {
      const missing = textKeys(outside).filter((key) => lookup(fullDicts[lang], key) !== undefined && lookup(bootDict[lang], key) === undefined);
      expect(missing, lang).toEqual([]);
    }
  });

  it('留在主程式的小房間模組寫死的字都在開機時的字典裡', () => {
    const files = ['features/devroom/shell.js', 'features/devroom/state.js', 'features/devroom/about.js', 'features/devroom/door.js', 'features/devroom/rules/access.js', 'devroom/progress.js', 'features/devroom/rules/crate.js'];
    const keys = new Set(files.flatMap((file) => {
      const text = readFileSync(new URL(`../../public/js/game/${file}`, import.meta.url), 'utf8');
      return [...text.matchAll(/['"`]((?:devroom|making|scene\.devroom)\.[\w.]+)['"`]/g)].map((match) => match[1]);
    }));
    // 物件的 id、成就的 id 也長得像鍵；只看字典裡真的有的
    const used = [...keys].filter((key) => typeof lookup(fullDicts['zh-TW'], key) === 'string');
    expect(used).toEqual(expect.arrayContaining(['devroom.door.name', 'devroom.door.found', 'devroom.about.shortcut']));
    for (const key of used) {
      for (const lang of LANGS) expect(lookup(bootDict[lang], key), `${lang} ${key}`).toBe(lookup(fullDicts[lang], key));
    }
  });
});

describe('那一包併進來之後', () => {
  it('內容與字典跟一次載完整的一模一樣，沒有衝突的字', async () => {
    const [content, dicts] = await Promise.all([bootContent(), bootDicts()]);
    const warn = vi.fn();
    const before = content.devroom;
    await mergeChunk('devroom', content, dicts, warn);
    expect(warn).not.toHaveBeenCalled();
    expect(content).toEqual(full);
    expect(dicts).toEqual(fullDicts);
    // 就地換：遊戲各處拿著的是同一個 content 物件，devroom 換成完整的那一份
    expect(content.devroom).not.toBe(before);
    expect(content.devroom?.exhibits[0]).toEqual(room.exhibits[0]);
  });

  it('併兩次（重試之後又到一次）結果一樣', async () => {
    const [content, dicts] = await Promise.all([bootContent(), bootDicts()]);
    const warn = vi.fn();
    await mergeChunk('devroom', content, dicts, warn);
    await mergeChunk('devroom', content, dicts, warn);
    expect(warn).not.toHaveBeenCalled();
    expect(content).toEqual(full);
    expect(dicts).toEqual(fullDicts);
  });

  it('開機時只載到一種語言：晚載的字只補那一種', async () => {
    const [content, dicts] = await Promise.all([bootContent(), bootDicts()]);
    const only = { 'zh-TW': dicts['zh-TW'] };
    await mergeChunk('devroom', content, only);
    expect(Object.keys(only)).toEqual(['zh-TW']);
    expect(only['zh-TW']).toEqual(fullDicts['zh-TW']);
  });
});
