// 彩蛋與圖鑑（規則 game/eggs.js、發現流程 features/eggs.js）：資料檔、放置、找到、存檔、圖鑑計數、37 種稱號、舉道具。
import { describe, expect, it } from 'vitest';
import { content, dicts, readJson } from '../helpers/content.js';
import { DENY } from '../helpers/privacy.js';
import { lookup } from '../../public/js/engine/i18n.js';
import { inspectKey } from '../../public/js/game/save.js';
import { clampToWalk } from '../../public/js/engine/world.js';
import { dist } from '../../public/js/engine/geom.js';
import {
  bareTitle, bookGroups, dragonOnlyIds, earnsTitle, foundAll, eggCounts, eggText, foundIds, itemMissing, loadState,
  newlyUnlocked, pickNewHat, sceneEggObjects, toggleHat, unlockedItems, wornItem,
} from '../../public/js/game/eggs.js';
import eggs, { runnerHit } from '../../public/js/game/features/eggs.js';
import features from '../../public/js/game/features/index.js';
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

  it('每個場景的數量（快取放回 5 個、平台資料庫新加 3 個）', () => {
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

  it('開發者彩蛋用英文代稱：塗鴉 Max（12/10 由 Efina 改）、紙箱 willson、值班表 ymz，製作名單三個都有', () => {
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
    expect(at('team')).toEqual(['lobby', 506, 170]); // 往左 24 px（還在製作名單面板的攤子上），讓開 lamp 彩蛋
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
    const ids = sortFeatures(features).map((f) => f.id); // 實際的呼叫順序（模組宣告的 order）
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

  it('成就 eggs-all 不算只有小龍拿得到的 dragon/arrived：一般玩家找齊其他 58 格就解開', () => {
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
