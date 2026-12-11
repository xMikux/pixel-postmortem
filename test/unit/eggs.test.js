// 彩蛋與圖鑑（規則 game/eggs.js、發現流程 features/eggs.js）：資料檔、放置、找到、存檔、圖鑑計數、37 種稱號、舉道具。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { content, dicts, readJson } from '../helpers/content.js';
import { DENY } from '../helpers/privacy.js';
import { lookup } from '../../public/js/engine/i18n.js';
import { inspectKey } from '../../public/js/game/save.js';
import { clampToWalk } from '../../public/js/engine/world.js';
import { dist } from '../../public/js/engine/geom.js';
import { labelOf } from '../../public/js/ui/hud.js';
import {
  bareTitle, bookGroups, dragonOnlyIds, earnsTitle, foundAll, eggCounts, eggText, foundIds, itemMissing, loadState, newlyUnlocked,
  pickNewHat, sceneEggObjects, toggleHat, unlockedItems, wornItem, HIDDEN_LABEL,
} from '../../public/js/game/eggs.js';
import eggs, { hintFrame, runnerArmed, runnerFor, runnerHit, runnerPaused } from '../../public/js/game/features/eggs.js';
import { eggPulse, runnerAt } from '../../public/js/engine/motion.js';
import { FESTIVAL_LIT_FLAG, FINALE_FLAG } from '../../public/js/game/festival-state.js';
import features from '../../public/js/game/features/index.js';
import achievements, { deferredUnlocks, KEEP_KEY, resetToasts } from '../../public/js/game/features/achievements.js';
import { memoryStorage } from '../helpers/storage.js';
import { sortFeatures } from '../../public/js/game/registry.js';

const data = content.eggs;
const manifest = readJson('assets/manifest.json');
const LANGS = ['zh-TW', 'en'];

/** 全部找到（ref 用 inspected，旗標也是，其他記在 found）。 */
function everything() {
  const state = loadState({ found: data.list.filter((e) => !e.ref && !e.flag).map((e) => e.id) });
  const inspected = new Set(data.list.flatMap((e) => (e.ref ? [inspectKey(e.scene, e.ref)] : e.flag ? [e.flag] : [])));
  return { state, inspected };
}

describe('彩蛋資料（shared/data/eggs.json）', () => {
  it('圖鑑 59 格（那天 52 種＋公開版放回、新加的）、id 不重複、37 種給稱號', () => {
    expect(data.total).toBe(59);
    expect(data.list).toHaveLength(data.total);
    expect(new Set(data.list.map((e) => e.id)).size).toBe(data.total);
    expect(data.dayKinds).toBe(52);
    expect(data.titleAt).toBe(37);
    expect(data.achievementAll).toBe('eggs-all');
    expect(content.achievements.map((a) => a.id)).toEqual(expect.arrayContaining([data.achievement, data.achievementAll]));
  });

  it('Task FX6：每個場景的數量（快取放回 5 個、平台資料庫新加 3 個）', () => {
    const per = {};
    for (const egg of data.list) if (egg.scene) per[egg.scene] = (per[egg.scene] ?? 0) + 1;
    expect(per).toEqual({
      lobby: 7, services: 4, cache: 5, mgmt: 6, cluster: 4, proddb: 3, interlude: 8,
      octgate: 3, octcluster: 4, platformdb: 4, defend: 3, plaza: 5, sanctum: 1,
    });
  });

  it('23 樣道具：12 樣通用、11 樣場景限定，圖都在 manifest 裡', () => {
    expect(data.items).toHaveLength(23);
    expect(data.items.filter((i) => i.scene === undefined)).toHaveLength(12);
    expect(new Set(data.items.map((i) => i.id)).size).toBe(23);
    for (const item of data.items) expect(manifest[item.sprite], item.sprite).toBeTruthy();
    for (const name of [data.spot, data.twinkle, data.runner.sprite, ...Object.values(data.toys).map((t) => t.sprite)]) {
      expect(manifest[name], name).toBeTruthy();
    }
    for (const egg of data.list.filter((e) => e.sprite)) expect(manifest[egg.sprite], egg.id).toBeTruthy();
  });

  it('不是龍也拿得到全部通用道具（最高門檻 ≤ 不算小龍的彩蛋數）', () => {
    const notDragon = data.list.filter((e) => e.group !== 'dragon').length;
    const general = data.items.filter((i) => i.scene === undefined);
    expect(Math.max(...general.map((i) => i.at))).toBeLessThanOrEqual(notDragon);
    expect(data.titleAt).toBeLessThanOrEqual(notDragon);
  });

  it('場景限定道具的門檻不超過那個場景的彩蛋數', () => {
    for (const item of data.items.filter((i) => i.scene)) {
      const n = data.list.filter((e) => e.scene === item.scene).length;
      expect(item.at, item.id).toBeLessThanOrEqual(n);
    }
  });

  it('分布：後巷藏最多；路由快取恢復原版 5 個，亮綠燈的門照樣不閃', () => {
    const per = {};
    for (const egg of data.list) if (egg.scene) per[egg.scene] = (per[egg.scene] ?? 0) + 1;
    const max = Math.max(...Object.values(per));
    expect(per.interlude).toBe(max);
    expect(Object.entries(per).filter(([, n]) => n === max).map(([s]) => s)).toEqual(['interlude']);
    expect(data.list.filter((e) => e.scene === 'cache').map((e) => e.id)).toEqual(['rack', 'graffiti', 'or7', 'conn', 'greendoor']);
    expect(data.list.find((e) => e.id === 'greendoor').hint).toBe('none');
  });

  it('每格的標題與內文兩種語言都有', () => {
    for (const egg of data.list) {
      const { title, body } = eggText(egg);
      for (const lang of LANGS) {
        expect(lookup(dicts[lang], title), `${lang} ${title}`).toBeTruthy();
        expect(lookup(dicts[lang], body), `${lang} ${body}`).toBeTruthy();
      }
    }
    for (const item of data.items) {
      for (const lang of LANGS) expect(lookup(dicts[lang], `eggs.item.${item.id}`), `${lang} ${item.id}`).toBeTruthy();
    }
    for (const scene of data.scenes) {
      for (const lang of LANGS) expect(lookup(dicts[lang], `eggs.sceneName.${scene}`), `${lang} ${scene}`).toBeTruthy();
    }
  });

  it('文字裡沒有原版的組別、組員名字', () => {
    const text = JSON.stringify([dicts['zh-TW'].eggs, dicts.en.eggs]);
    for (const bad of [...DENY, '組員']) expect(text).not.toContain(bad);
  });

  it('開發者彩蛋用英文代稱（使用者 12/9 指定）：塗鴉 Max（12/10 由 Efina 改）、紙箱 willson、值班表 ymz，製作名單三個都有', () => {
    const body = (lang, id) => lookup(dicts[lang], `eggs.list.${id}.body`);
    for (const lang of LANGS) {
      expect(body(lang, 'graffiti')).toContain('Max');
      expect(body(lang, 'carton')).toContain('willson');
      expect(body(lang, 'roster')).toContain('ymz');
      for (const id of ['team', 'teamend']) for (const name of ['Max', 'willson', 'ymz']) expect(body(lang, id)).toContain(name);
    }
    const at = (id) => { const e = data.list.find((x) => x.id === id); return [e.scene, e.x, e.y]; };
    expect(at('graffiti')).toEqual(['cache', 256, 109]); // 原版的位置：快取牆上的笑臉塗鴉
    expect(at('carton')).toEqual(['mgmt', 40, 180]);
    expect(at('roster')).toEqual(['octcluster', 58, 210]); // 原版 (54,196)，挪到立架腳下，讓弧形的窗好選（兩個原版就靠很近）
    expect(at('team')).toEqual(['lobby', 506, 170]); // Task FX9：往左 24 px（還在製作名單面板的攤子上），讓開 lamp 彩蛋
    expect(at('teamend')).toEqual(['plaza', 540, 152]);
  });

  it('小龍的四格直接用 dragon.js 已經有的線索與專屬卡', () => {
    const dragon = data.list.filter((e) => e.group === 'dragon');
    expect(dragon.map((e) => e.id)).toEqual(['dragon', 'scale', 'bitten', 'fork']);
    for (const egg of dragon.filter((e) => e.ref)) {
      const obj = content.scenes[egg.scene].objects.find((o) => o.id === egg.ref);
      expect(obj?.dragon, egg.id).toBe(true);
    }
  });
});

describe('放置（objects 掛鉤）', () => {
  const present = data.list.filter((e) => e.scene && content.scenes[e.scene]);

  it('ref 指到的物件在場景檔裡（場景還沒做好的略過）', () => {
    for (const egg of present.filter((e) => e.ref)) {
      expect(content.scenes[egg.scene].objects.some((o) => o.id === egg.ref), egg.id).toBe(true);
    }
  });

  it('看不見的彩蛋：透明圖、沒有標籤、不擋路、調查得到', () => {
    const objs = sceneEggObjects(content, 'interlude');
    const hidden = objs.filter((o) => o.hidden);
    expect(hidden.length).toBeGreaterThan(5);
    for (const obj of hidden) {
      expect(obj.sprite).toBe(data.spot);
      expect(obj.label).toBe('');
      expect(obj.solid).toBe(false);
      expect(obj.lines.length).toBe(1);
      expect(obj.id.startsWith('egg-')).toBe(true);
    }
    // 機櫃搬回快取牆上（背景畫好的），後巷沒有了
    expect(objs.some((o) => o.eggId === 'rack' || o.eggId === 'graffiti')).toBe(false);
    expect(sceneEggObjects(content, 'cache').find((o) => o.eggId === 'rack')).toMatchObject({ hidden: true, solid: false });
    // 有 sprite 的彩蛋（資料裡目前沒有，規則還在）：看得見、會擋路
    const fake = { ...content, eggs: { ...data, list: [{ id: 'x', scene: 'cache', x: 100, y: 200, sprite: 'rack', label: 'eggs.spot.label' }] } };
    expect(sceneEggObjects(fake, 'cache')[0]).toMatchObject({ sprite: 'rack', hidden: false, solid: true, label: 'eggs.spot.label' });
    // ref 與小蟲不另外放
    expect(objs.some((o) => o.eggId === 'mailbox')).toBe(false);
  });

  it('每個放進去的彩蛋，從可走範圍走得到（reach 以內）', () => {
    for (const sceneId of Object.keys(content.scenes)) {
      for (const obj of sceneEggObjects(content, sceneId)) {
        const near = clampToWalk([obj.x, obj.y], content.scenes[sceneId]);
        expect(dist(near, [obj.x, obj.y]), `${sceneId}/${obj.eggId}`).toBeLessThanOrEqual(content.world.reach);
      }
    }
  });

  it('物件 id 不跟場景裡原有的撞', () => {
    for (const sceneId of Object.keys(content.scenes)) {
      const ids = new Set(content.scenes[sceneId].objects.map((o) => o.id));
      for (const obj of sceneEggObjects(content, sceneId)) expect(ids.has(obj.id), obj.id).toBe(false);
    }
  });

  it('場景還沒出現（例如還沒做好的祭典廣場）就略過', () => {
    const fake = { ...content, scenes: { lobby: content.scenes.lobby } };
    expect(sceneEggObjects(fake, 'plaza')).toEqual([]);
    expect(sceneEggObjects(fake, 'lobby').length).toBeGreaterThan(0);
  });

  it('掛鉤：一般時候加進看得到的物件，重播中不加', () => {
    const ctx = { content, game: { sceneId: 'interlude' }, replaying: () => false };
    const list = [{ id: 'x' }];
    const out = eggs.objects(ctx, list);
    expect(out[0]).toEqual({ id: 'x' });
    expect(out.length).toBe(1 + sceneEggObjects(content, 'interlude').length);
    expect(eggs.objects({ ...ctx, replaying: () => true }, list)).toBe(list);
  });

  it('功能清單裡有 eggs，排在成就模組後面（才拿得到 unlock）', () => {
    const ids = sortFeatures(features).map((f) => f.id); // 實際的呼叫順序（模組宣告的 order，Task RF4）
    expect(ids).toContain('eggs');
    expect(ids.indexOf('eggs')).toBeGreaterThan(ids.indexOf('achievements'));
  });
});

describe('找到與存檔', () => {
  it('loadState：壞掉的欄位用預設值，不丟整份', () => {
    expect(loadState(undefined)).toEqual({ found: [], hat: null, title: false });
    expect(loadState('x')).toEqual({ found: [], hat: null, title: false });
    expect(loadState({ found: ['a', 3, 'a', 'b'], hat: 5, title: 'yes' })).toEqual({ found: ['a', 'b'], hat: null, title: false });
    expect(loadState({ found: [], hat: 'straw', title: true })).toEqual({ found: [], hat: 'straw', title: true });
  });

  it('foundIds：自己記的、調查過的 ref、旗標', () => {
    const found = foundIds(content, { found: ['cat', 'nope'] }, new Set([inspectKey('interlude', 'mailbox'), 'dragon/arrived']));
    expect([...found].sort()).toEqual(['cat', 'dragon', 'mailbox']);
    // 別的場景同名物件不算
    expect(foundIds(content, { found: [] }, new Set(['lobby/mailbox'])).size).toBe(0);
  });

  it('全部找到就是 total（59）', () => {
    const { state, inspected } = everything();
    expect(foundIds(content, state, inspected).size).toBe(data.total);
    expect(foundAll(content, data.total)).toBe(true);
    expect(foundAll(content, data.total - 1)).toBe(false);
  });

  it('成就 eggs-all 不算只有小龍拿得到的 dragon/arrived（Task FX9）：一般玩家找齊其他 58 格就解開', () => {
    const { state, inspected } = everything();
    const all = foundIds(content, state, inspected);
    expect([...dragonOnlyIds(content)]).toEqual(['dragon']);
    const noDragon = new Set([...all].filter((id) => id !== 'dragon'));
    expect(noDragon.size).toBe(data.total - 1);
    expect(foundAll(content, noDragon)).toBe(true);
    expect(foundAll(content, all)).toBe(true);
    const missingOne = new Set([...noDragon].filter((id) => id !== 'cat'));
    expect(foundAll(content, missingOne)).toBe(false);
    expect(foundAll(content, new Set([...missingOne, 'dragon']))).toBe(false); // 小龍格不能抵別的格
  });

  it('圖鑑分組：59 格，後巷、到處亂跑的、小龍、平台資料庫都在，計數對得起來', () => {
    const groups = bookGroups(content, new Set(['cat', 'bug', 'greendoor']));
    const entries = groups.flatMap((g) => g.entries);
    expect(entries).toHaveLength(data.total);
    expect(groups.find((g) => g.id === 'platformdb').entries.map((e) => e.id)).toEqual(['readonly', 'drawers', 'plinth']); // 小叉子在小龍那一組
    expect(entries.filter((e) => e.found).map((e) => e.id).sort()).toEqual(['bug', 'cat', 'greendoor']);
    expect(groups.map((g) => g.id)).toEqual(expect.arrayContaining(['interlude', 'cache', 'roaming', 'dragon', 'plaza']));
    expect(groups.find((g) => g.id === 'cache').entries).toHaveLength(5);
    expect(bareTitle('彩蛋｜吃謊言的小龍來了')).toBe('吃謊言的小龍來了');
  });

  it('eggCounts：全部與每個場景', () => {
    const counts = eggCounts(content, new Set(['cat', 'bin', 'greendoor', 'bug']));
    expect(counts.n).toBe(4);
    expect(counts.scenes).toEqual({ interlude: 2, cache: 1 });
  });
});

describe('道具與稱號', () => {
  const counts = (n, scenes = {}) => ({ n, scenes });

  it('通用道具照總數解鎖，場景限定照那個場景的數量', () => {
    const straw = data.items.find((i) => i.id === 'straw');
    const ram = data.items.find((i) => i.id === 'ram');
    expect(itemMissing(straw, counts(1))).toBe(1);
    expect(itemMissing(straw, counts(2))).toBe(0);
    expect(itemMissing(ram, counts(10))).toBe(3);
    expect(itemMissing(ram, counts(3, { cache: 2 }))).toBe(1);
    expect(itemMissing(ram, counts(3, { cache: 3 }))).toBe(0);
    expect(unlockedItems(content, counts(5)).map((i) => i.id)).toEqual(['straw', 'candyapple']);
  });

  it('新解鎖的道具：自動舉起最新的，場景限定優先', () => {
    const fresh = newlyUnlocked(content, counts(1, { cache: 1 }), counts(2, { cache: 3 }));
    expect(fresh.map((i) => i.id)).toEqual(['straw', 'ram']);
    expect(pickNewHat(fresh).id).toBe('ram');
    expect(pickNewHat(newlyUnlocked(content, counts(4), counts(5))).id).toBe('candyapple');
    expect(pickNewHat([])).toBeNull();
  });

  it('37 種才有稱號', () => {
    expect(earnsTitle(content, 36)).toBe(false);
    expect(earnsTitle(content, 37)).toBe(true);
  });

  it('舉道具：解鎖的才能舉，再點一次收起來', () => {
    const c = counts(10);
    expect(toggleHat(content, null, 'straw', c)).toBe('straw');
    expect(toggleHat(content, 'straw', 'straw', c)).toBeNull();
    expect(toggleHat(content, 'straw', 'party', c)).toBe('party');
    expect(toggleHat(content, 'straw', 'crown', c)).toBe('straw'); // 還沒解鎖
    expect(wornItem(content, 'crown', c)).toBeNull();
    expect(wornItem(content, 'party', c).sprite).toBe('hat-party');
    expect(wornItem(content, 'nope', c)).toBeNull();
  });

  it('小蟲：點到或碰到才算', () => {
    expect(runnerHit({ x: 100, y: 200 }, [110, 200], 16)).toBe(true);
    expect(runnerHit({ x: 100, y: 200 }, [130, 200], 16)).toBe(false);
    expect(runnerHit(null, [100, 200], 16)).toBe(false);
  });
});

// ── 掛鉤：用假的 ctx 與最小的 DOM 走一遍「找到 → 存檔 → 解鎖 → 稱號 → 舉道具」 ──

/** 夠 eggs.js 用的假節點。 */
function fakeNode(tag) {
  return {
    tag, className: '', textContent: '', dataset: {}, children: [], attrs: {},
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = nodes; },
    setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener() {},
    querySelector() { return null; },
    before() {},
  };
}

function fakeCtx(save = {}) {
  let stored = { ext: {}, ...save };
  const panels = [];
  const toasts = [];
  const dialogs = [];
  const ctx = {
    content,
    t: (key, vars) => (vars ? `${key}${JSON.stringify(vars)}` : key),
    game: { sceneId: 'interlude', scene: content.scenes.interlude, inspected: new Set(), player: { pos: [0, 0] }, visual: { actions: new Map() } },
    visible: [],
    sheet: { isOpen: false, showPanel: (opts) => panels.push(opts) },
    sprites: null,
    replaying: () => false,
    getSave: () => stored,
    setSave: (s) => { stored = s; },
    featureData: (id) => stored.ext?.[id],
    setFeatureData: (id, value) => { stored = { ...stored, ext: { ...stored.ext, [id]: value } }; },
    // 跟 game.js 一樣：persist(ext) 把功能模組的資料跟進度一起寫一次（Task CQ-B）
    persist: vi.fn((ext) => { if (ext) stored = { ...stored, ext: { ...stored.ext, ...ext } }; return true; }),
    showToast: (text) => toasts.push(text),
    // Task FX18：自己放的彩蛋改成對話框說一句；假的對話框馬上「看完」，接著做 then（拿到新道具或稱號時開面板）
    say: (lines, speaker, then) => { dialogs.push({ lines, speaker }); then?.(); },
    features: { get: () => null },
    keepStorage: null,
  };
  return { ctx, panels, toasts, dialogs, stored: () => stored };
}

describe('掛鉤（假的 ctx）', () => {
  beforeEach(() => {
    vi.stubGlobal('document', { createElement: fakeNode, querySelector: () => null, getElementById: () => null, head: fakeNode('head') });
    vi.stubGlobal('performance', { now: () => 1000 });
  });
  afterEach(() => vi.unstubAllGlobals());

  const objOf = (id) => sceneEggObjects(content, content.eggs.list.find((e) => e.id === id).scene).find((o) => o.eggId === id);

  it('調查看不見的彩蛋：接手、存進 ext.eggs、說一句＋提示（Task FX18：沒有新道具就不開面板）', () => {
    const { ctx, panels, toasts, dialogs, stored } = fakeCtx();
    eggs.onStart(ctx);
    expect(eggs.onInteract(ctx, { id: 'mailbox', lines: ['x'] })).toBe(false); // 不是彩蛋物件就不接手
    expect(eggs.onInteract(ctx, objOf('cat'))).toBe(true);
    expect(stored().ext.eggs.found).toEqual(['cat']);
    // 找到彩蛋只存一次：ext.eggs 跟著 persist 一起寫，不另外先 setFeatureData（CQ1-15）
    expect(ctx.persist).toHaveBeenCalledTimes(1);
    expect(ctx.persist.mock.calls[0][0].eggs.found).toEqual(['cat']);
    expect(panels).toHaveLength(0);
    expect(dialogs).toHaveLength(1);
    expect(dialogs[0].lines).toEqual(['eggs.list.cat.body']);
    expect(toasts).toHaveLength(1);
    expect(toasts[0].startsWith('eggs.toastFound')).toBe(true);
    // 再看一次不會多算
    eggs.onInteract(ctx, objOf('cat'));
    expect(stored().ext.eggs.found).toEqual(['cat']);
  });

  it('找到第 2 個：解鎖草帽並自動舉起來；drawOptions 畫在頭上', () => {
    const { ctx, stored } = fakeCtx();
    eggs.onStart(ctx);
    eggs.onInteract(ctx, objOf('cat'));
    expect(eggs.drawOptions(ctx, { now: 0 }).hat).toBeUndefined();
    eggs.onInteract(ctx, objOf('bin'));
    expect(stored().ext.eggs.hat).toBe('straw');
    expect(eggs.drawOptions(ctx, { now: 0 }).hat).toEqual({ sprite: 'hat-straw', sink: -1, held: true });
  });

  it('販賣機掉出來的罐子暫時蓋過道具', () => {
    const { ctx } = fakeCtx({ ext: { eggs: { found: ['cat', 'bin'], hat: 'straw' } } });
    eggs.onStart(ctx);
    eggs.onInteract(ctx, objOf('vending'));
    expect(eggs.drawOptions(ctx, { now: 2000 }).hat.sprite).toBe('hat-can');
    expect(eggs.drawOptions(ctx, { now: 1000 + content.eggs.toys.can.ms + 1 }).hat.sprite).toBe('hat-straw');
  });

  it('存檔讀回來：找到的、舉著的都還在', () => {
    const { ctx } = fakeCtx({ ext: { eggs: { found: ['cat', 'bin'], hat: 'straw' } } });
    eggs.onStart(ctx);
    const snap = eggs.snapshot(ctx, {});
    expect(snap.eggs).toMatchObject({ n: 2, total: 59, hat: 'straw', title: false });
  });

  it('ref 彩蛋（後巷的郵筒）：核心記下調查過，下一幀提示', () => {
    const { ctx, toasts } = fakeCtx();
    eggs.onStart(ctx);
    eggs.tick(ctx, { now: 0, frozen: false }); // 第一幀：記下基準
    ctx.game.inspected.add(inspectKey('interlude', 'mailbox'));
    eggs.tick(ctx, { now: 16, frozen: false });
    expect(toasts.some((t) => t.startsWith('eggs.toastFound'))).toBe(true);
    expect(eggs.snapshot(ctx, {}).eggs.found).toContain('mailbox');
  });

  it('存檔裡已經找到的 ref 不會再提示一次', () => {
    const { ctx, toasts } = fakeCtx();
    ctx.game.inspected.add(inspectKey('interlude', 'mailbox'));
    eggs.onStart(ctx);
    eggs.tick(ctx, { now: 0, frozen: false });
    eggs.tick(ctx, { now: 16, frozen: false });
    expect(toasts).toEqual([]);
  });

  it('第 37 種：給稱號（記在 ext.eggs.title），成就模組的 unlock 也被呼叫', () => {
    const own = content.eggs.list.filter((e) => !e.ref && !e.flag && !e.runner && content.scenes[e.scene]);
    expect(own.length).toBeGreaterThanOrEqual(37);
    const { ctx, panels, stored } = fakeCtx({ ext: { eggs: { found: own.slice(0, 36).map((e) => e.id) } } });
    ctx.content = { ...content, achievements: [{ id: 'eggs-37', title: 'x', body: 'y' }] };
    eggs.onStart(ctx);
    expect(eggs.snapshot(ctx, {}).eggs.title).toBe(false);
    eggs.onInteract(ctx, objOf(own[36].id));
    expect(stored().ext.eggs.title).toBe(true);
    expect(stored().ext.achievements?.['eggs-37']).toBeGreaterThan(0);
    const last = panels.at(-1);
    expect(last.nodes.some((n) => n.className?.includes('egg-title'))).toBe(true);
  });

  it('第 37 種（CQ-B2，B-R-04）：彩蛋、稱號成就是同一次 persist；主存檔寫成功之後才抄到本機那份', () => {
    const own = content.eggs.list.filter((e) => !e.ref && !e.flag && !e.runner && content.scenes[e.scene]);
    const keep = memoryStorage();
    const { ctx } = fakeCtx({ ext: { eggs: { found: own.slice(0, 36).map((e) => e.id) } } });
    ctx.content = { ...content, achievements: [{ id: 'eggs-37', title: 'x', body: 'y' }] };
    ctx.keepStorage = keep;
    eggs.onStart(ctx);
    ctx.persist.mockClear();
    let keepAtPersist = 'unset';
    ctx.persist.mockImplementationOnce((ext) => {
      keepAtPersist = keep.getItem(KEEP_KEY); // 寫主存檔的這一刻，本機那份還沒動
      return ctx.setSave({ ...ctx.getSave(), ext: { ...ctx.getSave().ext, ...ext } }) ?? true;
    });
    eggs.onInteract(ctx, objOf(own[36].id));
    expect(ctx.persist).toHaveBeenCalledTimes(1);
    const ext = ctx.persist.mock.calls[0][0];
    expect(ext.eggs.found).toContain(own[36].id);
    expect(ext.eggs.title).toBe(true);
    expect(ext.achievements['eggs-37']).toBeGreaterThan(0);
    expect(keepAtPersist).toBeNull();
    expect(JSON.parse(keep.getItem(KEEP_KEY)).achievements['eggs-37']).toBeGreaterThan(0);
  });

  it('第 37 種：主存檔寫失敗時不抄本機那份、不跳成就提示；之後每秒的檢查再存一次，成功了才補上', () => {
    const own = content.eggs.list.filter((e) => !e.ref && !e.flag && !e.runner && content.scenes[e.scene]);
    const keep = memoryStorage();
    const { ctx, toasts } = fakeCtx({ ext: { eggs: { found: own.slice(0, 36).map((e) => e.id) } } });
    ctx.content = { ...content, achievements: [{ id: 'eggs-37', title: 'x', body: 'y' }] };
    ctx.keepStorage = keep;
    eggs.onStart(ctx);
    ctx.persist.mockImplementationOnce((ext) => { ctx.setSave({ ...ctx.getSave(), ext: { ...ctx.getSave().ext, ...ext } }); return false; });
    resetToasts();
    vi.useFakeTimers();
    try {
      eggs.onInteract(ctx, objOf(own[36].id));
      vi.advanceTimersByTime(5000);
      expect(keep.getItem(KEEP_KEY)).toBeNull();
      expect(toasts.some((t) => t.startsWith('ach.toast'))).toBe(false);
      expect(deferredUnlocks()).toBe(1);
      achievements.tick(ctx, { now: 1e9 }); // 再存一次（假的 persist 這次成功）
      vi.advanceTimersByTime(5000);
      expect(deferredUnlocks()).toBe(0);
      expect(JSON.parse(keep.getItem(KEEP_KEY)).achievements['eggs-37']).toBeGreaterThan(0);
      expect(toasts.some((t) => t.startsWith('ach.toast'))).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('背包不再有「道具」分頁（Task FX18：換道具只在圖鑑）', () => {
    expect(eggs.bag).toBeUndefined();
  });
});

describe('整合修正（Task I3）：名字、減少動態、小蟲的保護時間', () => {
  it('看不見的彩蛋：畫面上沒有標籤，下方動作列有不爆雷的名字（繁中＋英文）', () => {
    const hidden = sceneEggObjects(content, 'interlude').filter((o) => o.hidden);
    for (const obj of hidden) {
      expect(obj.label).toBe('');
      expect(obj.focusLabel).toBe(HIDDEN_LABEL);
    }
    for (const lang of LANGS) expect(lookup(dicts[lang], HIDDEN_LABEL), lang).toBeTruthy();
    // 有 sprite 而且有 label 的彩蛋，標籤照樣畫（資料裡目前沒有這種）
    for (const egg of data.list.filter((e) => e.sprite && e.label)) {
      for (const lang of LANGS) expect(lookup(dicts[lang], egg.label), `${lang} ${egg.id}`).toBeTruthy();
    }
  });

  it('閃光：一般照原版閃；減少動態效果時不閃，只有走近才顯示靜止的第一格', () => {
    const obj = sceneEggObjects(content, 'interlude').find((o) => o.hidden && o.hint !== 'none');
    for (const now of [0, 250, 1200, 2999, 4500]) {
      expect(hintFrame(content, obj, now, false, 999)).toBe(eggPulse(content, obj, now, false));
      expect(hintFrame(content, obj, now, true, 999)).toBe(null);
      expect(hintFrame(content, obj, now, true, 10)).toBe(0);
    }
    expect(hintFrame(content, obj, 0, true, data.reducedHintPx)).toBe(0);
    expect(hintFrame(content, obj, 0, true, data.reducedHintPx + 1)).toBe(null);
    expect(hintFrame(content, { ...obj, hint: 'none' }, 0, true, 0)).toBe(null);
    expect(hintFrame(content, { ...obj, hint: 'none' }, 0, false, 0)).toBe(null);
  });

  it('小蟲出發的那一邊離玩家進場的位置太近時，從另一邊出發', () => {
    const scene = content.scenes.lobby;
    const [left, , width] = scene.walk;
    const every = data.runner.everyMs;
    let checked = 0;
    for (let pass = 1; pass < 12; pass++) {
      const now = pass * every + 300;
      const base = runnerAt(content, scene, 'lobby', now);
      const start = [base.right ? left : left + width, base.y];
      // 玩家站在中間：不換
      expect(runnerFor(content, scene, 'lobby', now, [left + width / 2, base.y])).toEqual(base);
      // 玩家站在出發點旁邊：左右對調
      const moved = runnerFor(content, scene, 'lobby', now, [start[0] + (base.right ? 10 : -10), start[1]]);
      expect(moved.right).toBe(!base.right);
      expect(moved.x).toBeCloseTo(left + width - (base.x - left));
      expect(moved.y).toBe(base.y);
      expect(dist([moved.x, moved.y], start)).toBeGreaterThan(dist([base.x, base.y], start));
      checked += 1;
    }
    expect(checked).toBeGreaterThan(0);
    // 不知道進場位置、或沒有設定 clearPx：照原版
    expect(runnerFor(content, scene, 'lobby', every + 300, null)).toEqual(runnerAt(content, scene, 'lobby', every + 300));
  });

  it('進場景後 graceMs 內碰到小蟲不算', () => {
    expect(data.runner.graceMs).toBeGreaterThanOrEqual(1000);
    expect(runnerArmed(content, 1000, null)).toBe(false);
    expect(runnerArmed(content, 1000 + data.runner.graceMs - 1, 1000)).toBe(false);
    expect(runnerArmed(content, 1000 + data.runner.graceMs, 1000)).toBe(true);
  });

  describe('掛鉤', () => {
    /** @type {{ textContent: string }} */
    let dock;
    beforeEach(() => {
      dock = { textContent: '' };
      vi.stubGlobal('document', {
        createElement: fakeNode, querySelector: () => null, getElementById: (id) => (id === 'dock-focus' ? dock : null), head: fakeNode('head'),
      });
      vi.stubGlobal('performance', { now: () => 1000 });
    });
    afterEach(() => vi.unstubAllGlobals());

    it('一進場景就碰到小蟲不會跳面板；保護時間過了碰到才抓到', () => {
      const { ctx, panels, dialogs, stored } = fakeCtx();
      const scene = ctx.game.scene;
      const [left, top, width, height] = scene.walk;
      const base = 3 * data.runner.everyMs;
      ctx.game.player.pos = [left + width / 2, top + height / 2];
      eggs.onStart(ctx);
      eggs.onEnterScene(ctx, { sceneId: 'interlude', reason: 'start' });
      eggs.tick(ctx, { now: base + 100, frozen: false }); // 進場景的第一幀
      const at = (now) => runnerFor(content, scene, 'interlude', now, ctx.game.player.pos);
      const early = at(base + 1000);
      ctx.game.player.pos = [early.x, early.y];
      eggs.tick(ctx, { now: base + 1000, frozen: false });
      expect(panels).toHaveLength(0);
      expect(stored().ext.eggs?.found ?? []).not.toContain('bug');
      const later = base + 100 + data.runner.graceMs + 200;
      const r = at(later);
      ctx.game.player.pos = [r.x, r.y];
      eggs.tick(ctx, { now: later, frozen: false });
      expect(stored().ext.eggs.found).toContain('bug');
      expect(panels).toHaveLength(0); // Task FX18：第一個彩蛋沒有新道具，只說一句＋提示
      expect(dialogs).toHaveLength(1);
    });

    it('下方動作列（hud.js 的 labelOf）：看不見的彩蛋用 focusLabel，其他東西照舊用 label', () => {
      const hidden = sceneEggObjects(content, 'interlude').find((o) => o.hidden);
      expect(hidden.label).toBe('');
      expect(labelOf(hidden)).toBe(HIDDEN_LABEL);
      const shown = sceneEggObjects(content, 'interlude').find((o) => !o.hidden && o.label);
      if (shown) expect(labelOf(shown)).toBe(shown.label);
      expect(labelOf({ id: 'mailbox', label: 'x', lines: ['y'] })).toBe('x');
      expect(labelOf({ id: 'gate', act: true, cleared: true, label: 'a', clearedLabel: 'b' })).toBe('b');
      expect(eggs.drawOverlay).toBeUndefined(); // 以前的暫補拿掉了，名字只由 hud.js 寫
    });
  });
});

describe('runnerPaused：準備中的廣場不出小蟲', () => {
  it('廣場還沒點燈時暫停，點燈後恢復；其他場景不受影響', () => {
    expect(runnerPaused('plaza', new Set())).toBe(true);
    expect(runnerPaused('plaza', new Set([FINALE_FLAG]))).toBe(true);
    expect(runnerPaused('plaza', new Set([FINALE_FLAG, FESTIVAL_LIT_FLAG]))).toBe(false);
    expect(runnerPaused('lobby', new Set())).toBe(false);
  });
});
