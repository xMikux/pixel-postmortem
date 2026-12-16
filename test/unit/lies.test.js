// 小龍吃謊言：內容、規則、掛鉤。
import { createActions } from '../../public/js/game/actions.js';
import { describe, expect, it, vi } from 'vitest';
import { lookup } from '../../public/js/engine/i18n.js';
import { readFileSync } from 'node:fs';
import { blockers, canStand, inWalk, nearestInteractable, pickObject } from '../../public/js/engine/world.js';
import { sceneEggObjects } from '../../public/js/game/eggs.js';
import * as L from '../../public/js/game/lies.js';
import lies from '../../public/js/game/features/lies.js';
import dragon from '../../public/js/game/features/dragon.js';
import { content, dicts, readJson } from '../helpers/content.js';
import { DENY } from '../helpers/privacy.js';

const data = content.lies;
const zh = dicts['zh-TW'];
const en = dicts.en;
const manifest = readJson('assets/manifest.json');

/** 圖高（世界像素）：讀 PNG 檔頭；"none" 是 22（跟 render.js 的 objectHeight 一樣），沒有圖就 20。 */
const heights = new Map();
function spriteHeight(obj) {
  if (obj.sprite === 'none') return 22;
  if (heights.has(obj.sprite)) return heights.get(obj.sprite);
  const entry = manifest[obj.sprite];
  let h = 20;
  if (entry) {
    const file = typeof entry === 'string' ? entry : entry.file;
    try {
      const buf = readFileSync(new URL(`../../public/assets/${file}`, import.meta.url));
      h = buf.readUInt32BE(20);
      if (typeof entry === 'object' && entry.rows) h /= entry.rows;
    } catch { /* 讀不到就當 20 */ }
  }
  heights.set(obj.sprite, h);
  return h;
}

describe('lies.json 內容', () => {
  it('謊言 5–7 個、真相 2–3 個，id 不重複', () => {
    const ids = data.items.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    const nLies = data.items.filter((i) => i.kind === 'lie').length;
    const nTruths = data.items.filter((i) => i.kind === 'truth').length;
    expect(nLies).toBeGreaterThanOrEqual(5);
    expect(nLies).toBeLessThanOrEqual(7);
    expect(nTruths).toBeGreaterThanOrEqual(2);
    expect(nTruths).toBeLessThanOrEqual(3);
    expect(nLies + nTruths).toBe(data.items.length);
  });

  it('分散在整趟流程：每個場景最多一個、場景都存在、不放在大廳與開發者房間', () => {
    const scenes = data.items.map((i) => i.scene);
    expect(new Set(scenes).size).toBe(scenes.length);
    for (const id of scenes) {
      expect(content.scenes[id]).toBeTruthy();
      expect(['lobby', 'devroom']).not.toContain(id);
    }
    const flowRooms = content.flow.map((f) => f.room);
    expect(scenes.filter((s) => flowRooms.includes(s)).length).toBeGreaterThanOrEqual(8);
  });

  it('站得到（在可走範圍內），而且離場景物件、門、彩蛋至少 40 px', () => {
    for (const item of data.items) {
      const scene = content.scenes[item.scene];
      expect(inWalk([item.x, item.y], scene), `${item.id} 不在可走範圍`).toBe(true);
      const others = [
        ...scene.objects.filter((o) => typeof o.x === 'number').map((o) => [o.id, o.x, o.y]),
        ...(content.eggs?.list ?? []).filter((e) => e.scene === item.scene && typeof e.x === 'number').map((e) => [`egg:${e.id}`, e.x, e.y]),
      ];
      for (const [id, x, y] of others) {
        expect(Math.hypot(item.x - x, item.y - y), `${item.id} 跟 ${id} 太近`).toBeGreaterThanOrEqual(40);
      }
    }
  });

  it('間距：跟每個可互動物件的點選中心 ≥ 52 px；鍵盤 ≥ 70%、點選 ≥ 90%（間距檢查的算法）', () => {
    const report = [];
    for (const item of data.items) {
      const scene = content.scenes[item.scene];
      const snack = L.snackObject(item);
      const others = [...scene.objects, ...sceneEggObjects(content, item.scene)].filter((o) => typeof o.x === 'number');
      const list = [...others, snack];
      const center = (o) => [o.x, o.y - spriteHeight(o) / 2];
      const [cx, cy] = center(snack);
      for (const o of others) {
        if (!(o.door || o.act || o.lines?.length)) continue;
        const [ox, oy] = center(o);
        expect(Math.hypot(cx - ox, cy - oy), `${item.id} 跟 ${o.id} 的點選中心太近`).toBeGreaterThanOrEqual(52);
      }
      const where = { ...scene, objects: list };
      const blocks = blockers(where);
      let stand = 0;
      let keyHit = 0;
      for (let x = item.x - 48; x <= item.x + 48; x += 2) {
        for (let y = item.y - 48; y <= item.y + 48; y += 2) {
          if (Math.hypot(x - item.x, y - item.y) > 48 || !canStand([x, y], where, blocks)) continue;
          stand += 1;
          if (nearestInteractable([x, y], list, 48) === snack) keyHit += 1;
        }
      }
      let taps = 0;
      let tapHit = 0;
      for (let x = cx - 26; x <= cx + 26; x += 1) {
        for (let y = cy - 26; y <= cy + 26; y += 1) {
          if (Math.hypot(x - cx, y - cy) > 26) continue;
          taps += 1;
          if (pickObject([x, y], list, 26, spriteHeight) === snack) tapHit += 1;
        }
      }
      const key = keyHit / stand;
      const tap = tapHit / taps;
      report.push(`${item.id} 鍵盤 ${(key * 100).toFixed(0)}% 點選 ${(tap * 100).toFixed(0)}%`);
      expect(key, `${item.id} 鍵盤 ${key}`).toBeGreaterThanOrEqual(0.7);
      expect(tap, `${item.id} 點選 ${tap}`).toBeGreaterThanOrEqual(0.9);
    }
    if (process.env.LIES_REPORT) console.log(report.join('\n'));
  });

  it('謊言用 lie-* 的圖、真相用 truth.png，都在 manifest 裡', () => {
    for (const item of data.items) {
      if (item.kind === 'lie') expect(item.sprite).toMatch(/^lie-/);
      else expect(item.sprite).toBe('truth');
      expect(manifest[item.sprite], item.sprite).toBeTruthy();
    }
  });

  it('兩個語言都有：謊言的說法與事實、真相、反應、紀錄頁、成就、線索的專屬台詞', () => {
    const keys = ['lies.label.lie', 'lies.label.truth', 'lies.says', 'lies.busted', 'lies.truthIs', 'lies.tab', 'lies.count', 'lies.note',
      'lies.kind.lie', 'lies.kind.truth', 'lies.missing', 'lies.taste.lie', 'lies.taste.truth', 'lies.ach.title', 'lies.ach.body',
      ...data.sweet, ...data.bitter, ...Object.values(data.clueLines)];
    for (const item of data.items) {
      keys.push(`lies.item.${item.id}.fact`);
      if (item.kind === 'lie') keys.push(`lies.item.${item.id}.claim`);
    }
    for (const dict of [zh, en]) for (const key of keys) expect(lookup(dict, key), key).toBeTypeOf('string');
  });

  it('線索的專屬台詞對得到場景裡的三個線索', () => {
    const clues = Object.values(content.scenes).flatMap((s) => s.objects.filter((o) => o.dragon).map((o) => o.id));
    expect(Object.keys(data.clueLines).sort()).toEqual([...clues].sort());
  });

  it('成就清單有 dragon-snacks', () => {
    expect(content.achievements.map((a) => a.id)).toContain(data.achievement);
  });

  it('沒有原版的真名、組別、課名；研判照樣標', () => {
    const text = JSON.stringify([data, zh.lies, en.lies]);
    for (const word of DENY) expect(text).not.toContain(word); // 禁字清單在 repo 外（test/helpers/privacy.js）
    expect(zh.lies.item.employee.fact).toContain('研判');
    expect(en.lies.item.employee.fact).toContain("Zeabur's assessment");
  });
});

describe('規則（js/lies.js）', () => {
  const items = [
    { id: 'a', kind: 'lie', scene: 's1', x: 1, y: 2, sprite: 'lie-blob' },
    { id: 'b', kind: 'truth', scene: 's1', x: 3, y: 4 },
    { id: 'c', kind: 'lie', scene: 's2', x: 5, y: 6, sprite: 'lie-ghost' },
  ];

  it('loadDragonData：壞掉的欄位用預設、不重複、其他欄位保留', () => {
    expect(L.loadDragonData(undefined)).toEqual({ eaten: [] });
    expect(L.loadDragonData({ eaten: 'x', other: 1 })).toEqual({ eaten: [], other: 1 });
    expect(L.loadDragonData({ eaten: ['a', 'a', 3, 'b'] })).toEqual({ eaten: ['a', 'b'] });
  });

  it('snacksIn／eat／allEaten', () => {
    expect(L.snacksIn(items, 's1', []).map((i) => i.id)).toEqual(['a', 'b']);
    expect(L.snacksIn(items, 's1', ['a']).map((i) => i.id)).toEqual(['b']);
    expect(L.eat(['c'], 'a', items)).toEqual(['a', 'c']);
    expect(L.eat(['a'], 'a', items)).toEqual(['a']);
    expect(L.eat([], 'zzz', items)).toEqual([]);
    expect(L.allEaten(items, ['a', 'b'])).toBe(false);
    expect(L.allEaten(items, ['c', 'b', 'a'])).toBe(true);
    expect(L.allEaten([], [])).toBe(false);
  });

  it('反應輪著用：謊言甜、真相苦', () => {
    const d = { sweet: ['s1', 's2'], bitter: ['b1'] };
    expect(L.reactionKey(d, 'lie', 0)).toBe('s1');
    expect(L.reactionKey(d, 'lie', 3)).toBe('s2');
    expect(L.reactionKey(d, 'truth', 5)).toBe('b1');
    expect(L.eatenOfKind(items, ['a', 'b', 'c'], 'lie')).toBe(2);
  });

  it('吃下去說的話：謊言＝哭著說的那句→甜→被推翻；真相＝苦→真相', () => {
    expect(L.eatLines(data, data.items.find((i) => i.kind === 'lie'), 0).map((l) => l.key))
      .toEqual(['lies.says', data.sweet[0], 'lies.busted']);
    expect(L.eatLines(data, data.items.find((i) => i.kind === 'truth'), 1).map((l) => l.key))
      .toEqual([data.bitter[1], 'lies.truthIs']);
  });

  it('場景物件：不擋路、能調查；謊言帶 dragon（聞得到），真相不帶、sprite 是 none', () => {
    const lie = L.snackObject(items[0]);
    expect(lie).toMatchObject({ id: 'snack-a', solid: false, snack: 'a', snackKind: 'lie', dragon: true, sprite: 'lie-blob' });
    expect(lie.lines.length).toBe(1);
    const truth = L.snackObject(items[1]);
    expect(truth).toMatchObject({ snackKind: 'truth', sprite: 'none' }); // 沒給圖：程式畫
    expect(truth.dragon).toBeUndefined();
    expect(L.snackObject({ ...items[1], sprite: 'truth' }).sprite).toBe('truth'); // 有圖就用圖
  });

  it('減少動態效果：不飄、不哭', () => {
    expect(L.bobOffset(1234, 1, true)).toBe(0);
    expect(L.sobbing(0, 0, true)).toBe(false);
    const moving = [0, 300, 600, 900].map((t) => L.bobOffset(t, 0, false));
    expect(new Set(moving).size).toBeGreaterThan(1);
    expect([0, 2000].map((t) => L.sobbing(t, 0, false))).toEqual([true, false]);
  });

  it('紀錄頁的列：照內容順序', () => {
    expect(L.recordRows(items, ['c'])).toEqual([
      { id: 'a', kind: 'lie', scene: 's1', eaten: false },
      { id: 'b', kind: 'truth', scene: 's1', eaten: false },
      { id: 'c', kind: 'lie', scene: 's2', eaten: true },
    ]);
  });
});

/** 假的 ctx：暱稱、場景、存檔。 */
function fakeCtx({ name = 'Efina', sceneId = 'cache', replaying = false, ext = {} } = {}) {
  let save = { kind: 'robot', name, ext };
  const ctx = {
    content,
    keepStorage: null,
    game: { sceneId, player: { pos: [0, 0] }, inspected: new Set() },
    t: (key, vars) => `${key}${vars ? JSON.stringify(vars) : ''}`,
    getSave: () => save,
    featureData: (id) => save.ext?.[id],
    setFeatureData: (id, value) => { save = { ...save, ext: { ...save.ext, [id]: value } }; },
    replaying: () => replaying,
    persist: vi.fn((ext = {}) => { save = { ...save, ext: { ...save.ext, ...ext } }; }), // 跟 game.js 的 persist 一樣：ext 併進存檔（模組資料與進度同一筆寫入）
    refreshObjects: vi.fn(),
    say: vi.fn((lines, speaker, then) => then?.()),
    showToast: vi.fn(),
    visible: [],
  };
  return Object.assign(ctx, { markInspected: createActions(/** @type {any} */ (ctx)).markInspected });
}

describe('掛鉤（假的 ctx）', () => {
  it('只有小龍玩家看得到；重播中不出現', () => {
    expect(lies.objects(fakeCtx({ name: 'Alex' }), [{ id: 'x' }])).toEqual([{ id: 'x' }]);
    expect(lies.objects(fakeCtx({ replaying: true }), [{ id: 'x' }])).toEqual([{ id: 'x' }]);
    const list = lies.objects(fakeCtx(), [{ id: 'x' }]);
    expect(list.map((o) => o.id)).toEqual(['x', 'snack-cache-quiet']);
  });

  it('吃掉：存進 ext.dragon.eaten、從場景拿掉、說甜的話；別的物件不接手', () => {
    const ctx = fakeCtx({ ext: { dragon: { eaten: [], keep: 1 } } });
    const [obj] = lies.objects(ctx, []);
    expect(lies.onInteract(ctx, { id: 'sign' }, { now: 0 })).toBe(false);
    expect(lies.onInteract(ctx, obj, { now: 0 })).toBe(true);
    expect(ctx.getSave().ext.dragon).toEqual({ eaten: ['cache-quiet'], keep: 1 });
    expect(ctx.refreshObjects).toHaveBeenCalled();
    const [lines, speaker] = ctx.say.mock.calls[0];
    expect(speaker).toBe('kinds.dragon');
    expect(lines[0]).toContain('lies.says');
    expect(lines[0]).toContain('lies.item.cache-quiet.claim');
    expect(lines[1]).toBe(data.sweet[0]);
    expect(lines[2]).toContain('lies.busted');
    expect(lies.objects(ctx, [])).toEqual([]);
  });

  it('吃真相：苦的反應＋真相', () => {
    const ctx = fakeCtx({ sceneId: 'proddb' });
    const [obj] = lies.objects(ctx, []);
    expect(obj.snackKind).toBe('truth');
    lies.onInteract(ctx, obj, { now: 0 });
    const [lines] = ctx.say.mock.calls[0];
    expect(lines[0]).toBe(data.bitter[0]);
    expect(lines[1]).toContain('lies.truthIs');
  });

  it('全部吃完解開成就 dragon-snacks', () => {
    const last = data.items[data.items.length - 1];
    const ctx = fakeCtx({ sceneId: last.scene, ext: { dragon: { eaten: data.items.slice(0, -1).map((i) => i.id) } } });
    const [obj] = lies.objects(ctx, []);
    lies.onInteract(ctx, obj, { now: 0 });
    expect(Object.keys(ctx.getSave().ext.achievements ?? {})).toContain('dragon-snacks');
  });

  it('背包：小龍玩家多一頁「吃過的謊言」，一般玩家沒有', () => {
    expect(lies.bag(fakeCtx({ name: 'Alex' }), { pages: [] }).pages).toEqual([]);
    const pages = lies.bag(fakeCtx(), { pages: [{ id: 'eggs-items' }] }).pages;
    expect(pages.map((p) => p.id)).toEqual(['eggs-items', 'lies']);
  });

  it('畫面：核心不畫謊言（自己畫），焦點的箭頭也自己畫', () => {
    const snack = L.snackObject(data.items[0]);
    const out = lies.drawOptions(fakeCtx(), { objects: [{ id: 'x' }, snack], focus: snack });
    expect(out.objects.map((o) => o.id)).toEqual(['x']);
    expect(out.focus).toBeNull();
    const plain = { objects: [{ id: 'x' }], focus: null };
    expect(lies.drawOptions(fakeCtx(), plain)).toBe(plain);
  });

  it('小龍線索：一般玩家照原本的話，小龍玩家多一句', () => {
    const scale = content.scenes.lobby.objects.find((o) => o.id === 'clue-scale');
    const normal = dragon.objects(fakeCtx({ name: 'Alex', sceneId: 'lobby' }), [scale])[0];
    expect(normal.lines).toEqual(scale.lines);
    const mine = dragon.objects(fakeCtx({ sceneId: 'lobby' }), [scale])[0];
    expect(mine.lines).toEqual([...scale.lines, 'lies.clue.scale']);
  });
});

describe('存檔：舊資料放在 ext.dragon', () => {
  const old = () => ({ dragon: { eaten: ['cache-quiet'], keep: 1 } });

  it('讀舊存檔、併寫時保留未知欄位，只用 persist 寫一次、不另開 ext.lies', () => {
    const ctx = fakeCtx({ ext: old() });
    const read = L.readDragonData(ctx);
    expect(read).toEqual({ eaten: ['cache-quiet'], keep: 1 });
    L.writeEaten(ctx, read, ['cache-quiet', 'x']);
    expect(ctx.persist).toHaveBeenCalledTimes(1);
    expect(ctx.getSave().ext).toEqual({ dragon: { eaten: ['cache-quiet', 'x'], keep: 1 } });
  });

  it('重複吃同一個：清單不重複', () => {
    const ctx = fakeCtx({ ext: { dragon: { eaten: [] } } });
    const [obj] = lies.objects(ctx, []);
    lies.onInteract(ctx, obj, { now: 0 });
    lies.onInteract(ctx, obj, { now: 1 });
    expect(ctx.getSave().ext.dragon.eaten).toEqual(['cache-quiet']);
  });

  it.each([true, false])('寫入結果 %s 當下就回傳；沒寫進去時下次讀到的還是舊的', (ok) => {
    const ctx = fakeCtx({ ext: old() });
    if (!ok) ctx.persist.mockImplementation(() => false);
    else ctx.persist.mockImplementation(() => true);
    expect(L.writeEaten(ctx, L.readDragonData(ctx), ['cache-quiet', 'x'])).toBe(ok);
    if (!ok) expect(L.readDragonData(ctx).eaten).toEqual(['cache-quiet']);
  });

  it('假物件沒有 persist 時走 setFeatureData，回傳它的結果', () => {
    const ctx = fakeCtx({ ext: old() });
    const setFeatureData = vi.fn(() => true);
    Object.assign(ctx, { persist: undefined, setFeatureData });
    expect(L.writeEaten(ctx, L.readDragonData(ctx), ['x'])).toBe(true);
    expect(setFeatureData).toHaveBeenCalledWith('dragon', { eaten: ['x'], keep: 1 });
  });
});

describe('謊言美食家：已吃清單完整就補發（最後一段對話沒關掉也算）', () => {
  const ach = data.achievement;
  const allIds = data.items.map((/** @type {any} */ i) => i.id);
  /** 跟遊戲一樣解開時記一筆 achievement_unlocked：用它數發了幾次。 */
  const unlocks = (/** @type {any} */ ctx) => ctx.track.mock.calls.filter(([name, info]) => name === 'achievement_unlocked' && info.id === ach).length;
  const withTrack = (/** @type {any} */ opts) => Object.assign(fakeCtx(opts), { track: vi.fn() });

  it('成就 id 是 dragon-snacks', () => {
    expect(ach).toBe('dragon-snacks');
  });

  it('吃完最後一個、對話還開著就重新整理：讀檔（onStart）補發一次，之後進場景不再發', () => {
    const last = data.items[data.items.length - 1];
    const ctx = withTrack({ sceneId: last.scene, ext: { dragon: { eaten: allIds.slice(0, -1) } } });
    ctx.say = vi.fn(); // 對話沒關：不跑收尾
    const [obj] = lies.objects(ctx, []);
    lies.onInteract(ctx, obj, { now: 0 });
    expect(ctx.getSave().ext.dragon.eaten).toEqual(allIds);
    expect(ctx.getSave().ext.achievements?.[ach]).toBeUndefined();
    // 重新整理：同一份存檔、新的執行狀態
    const reloaded = withTrack({ sceneId: last.scene, ext: ctx.getSave().ext });
    reloaded.game.inspected = new Set();
    lies.onStart(reloaded);
    expect(reloaded.getSave().ext.achievements?.[ach]).toBeGreaterThan(0);
    expect(unlocks(reloaded)).toBe(1);
    lies.onEnterScene(reloaded, { sceneId: last.scene });
    lies.onStart(reloaded);
    expect(unlocks(reloaded)).toBe(1);
  });

  it('進場景（onEnterScene）也會補發一次', () => {
    const ctx = withTrack({ sceneId: 'lobby', ext: { dragon: { eaten: [...allIds] } } });
    ctx.game.inspected = new Set();
    lies.onEnterScene(ctx, { sceneId: 'lobby' });
    expect(unlocks(ctx)).toBe(1);
    lies.onEnterScene(ctx, { sceneId: 'cache' });
    expect(unlocks(ctx)).toBe(1);
  });

  it('正常看完最後一段對話：只發一次；之後讀檔、進場景不再發', () => {
    const last = data.items[data.items.length - 1];
    const ctx = withTrack({ sceneId: last.scene, ext: { dragon: { eaten: allIds.slice(0, -1) } } });
    ctx.game.inspected = new Set();
    const [obj] = lies.objects(ctx, []);
    lies.onInteract(ctx, obj, { now: 0 });
    expect(unlocks(ctx)).toBe(1);
    lies.onStart(ctx);
    lies.onEnterScene(ctx, { sceneId: last.scene });
    expect(unlocks(ctx)).toBe(1);
  });

  it('還沒吃完不發；已經解開的舊存檔保留原本的時間、不再跳提示', () => {
    const partial = withTrack({ ext: { dragon: { eaten: allIds.slice(1) } } });
    lies.onStart(partial);
    expect(partial.getSave().ext.achievements?.[ach]).toBeUndefined();
    expect(unlocks(partial)).toBe(0);
    const old = withTrack({ ext: { dragon: { eaten: [...allIds] }, achievements: { [ach]: 1700000000000 } } });
    lies.onStart(old);
    expect(old.getSave().ext.achievements[ach]).toBe(1700000000000);
    expect(unlocks(old)).toBe(0);
  });
});

describe('紀錄頁沒去過的場景寫「？？？」', () => {
  const list = [
    { id: 'a', kind: 'lie', scene: 'cache' },
    { id: 'b', kind: 'truth', scene: 'plaza' },
    { id: 'c', kind: 'lie', scene: 'mgmt' },
  ];

  it('knownScenes：地圖去過的站、自己的旗標、現在這一間、吃過的那個場景', () => {
    expect([...L.knownScenes(list, {})]).toEqual([]);
    expect(L.knownScenes(list, { visited: ['cache'] }).has('cache')).toBe(true);
    expect(L.knownScenes(list, { inspected: [L.seenFlag('plaza')] }).has('plaza')).toBe(true);
    expect(L.knownScenes(list, { here: 'mgmt' }).has('mgmt')).toBe(true);
    expect(L.knownScenes(list, { eaten: ['b'] }).has('plaza')).toBe(true);
    expect(L.knownScenes(list, { eaten: ['b'] }).has('mgmt')).toBe(false);
  });

  it('兩種語言都有「？？？」；成就改名「謊言美食家」，不跟開發者房間的「吃飽了」撞名', () => {
    expect(lookup(zh, 'lies.unknownScene')).toBe('？？？');
    expect(lookup(en, 'lies.unknownScene')).toBe('???');
    const title = (/** @type {string} */ id, /** @type {any} */ d) => lookup(d, content.achievements.find((a) => a.id === id).title);
    expect(title('dragon-snacks', zh)).toBe('謊言美食家');
    expect(title('dragon-snacks', en)).toBe('Lie gourmet');
    expect(title('dragon-snacks', zh)).not.toBe(title('devroom-fed', zh));
    expect(title('dragon-snacks', en)).not.toBe(title('devroom-fed', en));
  });

  it('小龍進到有謊言的場景記旗標（一般玩家、沒有謊言的場景不記）', () => {
    const make = (/** @type {string} */ name, /** @type {string} */ sceneId) => {
      const ctx = fakeCtx({ name, sceneId });
      ctx.game.inspected = new Set();
      return ctx;
    };
    const dragonCtx = make('Efina', 'cache');
    lies.onEnterScene(dragonCtx, { sceneId: 'cache' });
    expect(dragonCtx.game.inspected.has(L.seenFlag('cache'))).toBe(true);
    lies.onEnterScene(dragonCtx, { sceneId: 'cache' });
    expect(dragonCtx.persist).toHaveBeenCalledTimes(1);
    const lobbyCtx = make('Efina', 'lobby');
    lies.onEnterScene(lobbyCtx, { sceneId: 'lobby' });
    expect(lobbyCtx.game.inspected.size).toBe(0);
    const plainCtx = make('someone', 'cache');
    lies.onEnterScene(plainCtx, { sceneId: 'cache' });
    expect(plainCtx.game.inspected.size).toBe(0);
  });
});
