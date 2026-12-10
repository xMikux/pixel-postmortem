// 每一關的成就（Task ACH2）：features/feats.js 的純函式與掛鉤、門檻資料、字、causes.js 放錯次數、replay.js 被掃到次數。
import { describe, expect, it } from 'vitest';
import { lookup } from '../../public/js/engine/i18n.js';
import feats, {
  clusterTips, collectedCount, countdownProgress, featProgress, homeworkDone, loadFeats, newRun, observeRun, PROGRESS_IDS,
  recordBest, roomCards, savedUnlocks, serviceIds, union, wonUnlocks,
} from '../../public/js/game/features/feats.js';
import { tryPlace } from '../../public/js/game/features/causes.js';
import { defenseResult } from '../../public/js/game/features/defense.js';
import { isStallToy } from '../../public/js/game/features/stalls.js';
import { createReplay, replayTick, seededRng } from '../../public/js/game/replay.js';
import { content, dicts } from '../helpers/content.js';
import { extFromV1 } from '../helpers/old-save.js';

/** 這個 Task 加的成就。 */
const FEATS = [
  'lobby-homework', 'lobby-gacha', 'services-nohint', 'services-all', 'cache-onein42', 'mgmt-note', 'cluster-tour',
  'proddb-clean', 'alley-all', 'alley-cats', 'gate-wave', 'gate-gong', 'octo-unseen', 'pdb-fork', 'pdb-still',
  'causes-perfect', 'causes-october', 'defend-first', 'defend-1208', 'plaza-stalls', 'plaza-omikuji', 'countdown',
];

/** 空的存檔狀態，再蓋上 patch。 */
function saved({ inspected = [], cards = [], ext = {} } = {}) {
  return { inspected: new Set(inspected), cards, ext };
}

function fakeCtx({ sceneId = 'lobby', inspected = [], cards = [], ext = {}, replay = null } = {}) {
  let current = { lang: 'zh-TW', scene: sceneId, inspected: [], cards, ext };
  const toasts = [];
  return {
    content,
    keepStorage: null,
    t: (key, vars) => `${key}${vars ? JSON.stringify(vars) : ''}`,
    getSave: () => current,
    featureData: (id) => current.ext?.[id],
    setFeatureData: (id, value) => { current = { ...current, ext: { ...current.ext, [id]: value } }; },
    showToast: (text) => toasts.push(text),
    game: { sceneId, inspected: new Set(inspected), cards, replay, player: { pos: [0, 0] } },
    toasts,
    unlocked: () => Object.keys(current.ext.achievements ?? {}).sort(),
  };
}

describe('成就清單與字', () => {
  const list = content.achievements;
  const byId = Object.fromEntries(list.map((a) => [a.id, a]));

  it('22 個都在 achievements.json，有 room（跨關的 countdown 例外），兩種語言都有字', () => {
    for (const id of FEATS) {
      const a = byId[id];
      expect(a, id).toBeTruthy();
      if (id === 'countdown') expect(a.room).toBeUndefined();
      else expect(content.scenes[a.room], `${id} room`).toBeTruthy();
      for (const key of [a.title, a.body]) {
        expect(lookup(dicts['zh-TW'], key), `zh-TW ${key}`).toBeTypeOf('string');
        expect(lookup(dicts.en, key), `en ${key}`).toBeTypeOf('string');
      }
    }
  });

  it('不做各關的 -fast（被 countdown 取代）', () => {
    for (const id of ['cache-fast', 'mgmt-fast', 'cluster-fast', 'octo-fast']) expect(byId[id]).toBeUndefined();
  });

  it('標題不跟其他成就重複（兩種語言）', () => {
    for (const lang of ['zh-TW', 'en']) {
      const titles = list.map((a) => lookup(dicts[lang], a.title));
      expect(new Set(titles).size, lang).toBe(titles.length);
    }
  });

  it('要顯示進度的三個標了 progress，featProgress 都回傳數字', () => {
    for (const id of PROGRESS_IDS) {
      expect(byId[id].progress).toBe('feats');
      const p = featProgress(content, undefined, id);
      expect(p.n).toBe(0);
      expect(p.total).toBeGreaterThan(0);
    }
    expect(featProgress(content, undefined, 'pdb-fork')).toBeNull();
  });
});

describe('門檻與事實的出處', () => {
  const ev = content.event1208;
  const n = (id) => ev.eggs.find((e) => e.id === id)?.n;

  it('倒數秒數是原版 show.json 每段 cue 的 countdown（9 區＝30＋50）', () => {
    expect(content.feats.countdown).toEqual({ services: 70, cache: 65, mgmt: 50, cluster: 35, octgate: 20, octcluster: 80 });
    for (const [room, s] of Object.entries(content.feats.countdown)) {
      expect(content.scenes[room].replay.timeLimit, room).toBeGreaterThanOrEqual(s);
    }
  });

  it('12/8 的數字：42 位旅人、綠燈的門與塗鴉各 1 人、椅子 5 人、叉子 23 人排第一、後巷 102 次最多', () => {
    expect(ev.travelers).toBe(42);
    expect(n('greendoor')).toBe(1);
    expect(n('graffiti')).toBe(1);
    expect(n('chair')).toBe(5);
    expect(n('fork')).toBe(23);
    expect(Math.max(...ev.eggs.map((e) => e.n))).toBe(23);
    const alley = ev.scenes.find((s) => s.id === 'interlude');
    expect(alley.finds).toBe(102);
    expect(Math.max(...ev.scenes.map((s) => s.finds))).toBe(102);
    expect(ev.built).toEqual(['m2', 'm5', 'm6']);
  });

  it('清單裡的彩蛋、物件、攤位都存在', () => {
    const eggIds = new Set(content.eggs.list.map((e) => e.id));
    for (const list of Object.values(content.feats.eggs)) for (const id of list) expect(eggIds.has(id), id).toBe(true);
    expect(content.feats.eggs['alley-all']).toEqual(content.eggs.list.filter((e) => e.scene === 'interlude').map((e) => e.id));
    const ids = (scene) => content.scenes[scene].objects.map((o) => o.id);
    for (const id of content.feats.homework.objects) expect(ids('lobby'), id).toContain(id);
    for (const id of content.feats.plazaStalls) expect(ids('plaza'), id).toContain(id);
    expect(content.feats.plazaStalls).toHaveLength(10); // Task FX17 拿掉告示牌 festival-signs
    for (const toy of Object.values(content.feats.toys)) {
      const obj = content.scenes[toy.scene].objects.find((o) => o.id === toy.object);
      expect(obj.lines.length).toBeGreaterThan(toy.line);
    }
    expect(serviceIds(content)).toHaveLength(12);
    expect(clusterTips(content)).toHaveLength(11);
  });

  it('紙箱第 2 句是睡覺的貓、警鑼第 4 句是守衛還在睡', () => {
    expect(lookup(dicts['zh-TW'], 'obj.box.l2')).toContain('貓');
    expect(lookup(dicts['zh-TW'], 'obj.gong.l4')).toContain('守衛還在睡');
  });

  it('扭蛋機：歸 stalls 管、從獎池 gacha 抽（Task FX15）、全轉到的提示兩種語言都有', () => {
    const gacha = content.scenes.lobby.objects.find((o) => o.id === 'gacha');
    expect(gacha.toy.prize).toBe('gacha');
    expect(isStallToy(gacha)).toBe(true);
    expect(content.feats.collect['lobby-gacha']).toEqual({ prize: 'gacha' });
    expect(content.feats.collect['plaza-omikuji']).toEqual({ prize: 'omikuji' });
    for (const lang of ['zh-TW', 'en']) expect(lookup(dicts[lang], 'prizes.gacha.all')).toBeTypeOf('string');
  });

  it('換你防守：只有 m1+m4+m5 三條全擋（defense.best）', () => {
    const d = content.defense;
    const safe = [];
    const ms = d.measures;
    for (let a = 0; a < 6; a += 1) for (let b = a + 1; b < 6; b += 1) for (let c = b + 1; c < 6; c += 1) {
      const pick = [ms[a], ms[b], ms[c]];
      if (defenseResult(d, pick).safe) safe.push(pick.join('+'));
    }
    expect(safe).toEqual(['m1+m4+m5']);
    expect(d.best).toEqual(['m1', 'm4', 'm5']);
  });

  it('影響與根因：只用後巷與第二章的卡排得出五座（causes-october 拿得到）', () => {
    const cards = [...roomCards(content, content.feats.octoberRooms)];
    const fits = (card, n) => content.causes.cards[card]?.includes(n);
    const solve = (n, used) => n > 5 || cards.some((c) => !used.has(c) && fits(c, n) && solve(n + 1, new Set([...used, c])));
    expect(solve(1, new Set())).toBe(true);
  });
});

describe('純函式', () => {
  it('loadFeats：壞掉的欄位用預設值', () => {
    expect(loadFeats(null)).toEqual({ best: {}, lost: {}, svc: [], tips: [], flags: [] });
    expect(loadFeats({ best: { cache: 3000, x: -1, y: 'a' }, lost: { proddb: 0 }, svc: ['a', 'a', 3], tips: 'x', flags: ['gate-gong'] }))
      .toEqual({ best: { cache: 3000 }, lost: { proddb: 0 }, svc: ['a'], tips: [], flags: ['gate-gong'] });
  });

  it('recordBest 只留比較快的；union 沒新東西回傳 null', () => {
    expect(recordBest({}, 'cache', 40000.4)).toEqual({ cache: 40000 });
    const best = { cache: 40000 };
    expect(recordBest(best, 'cache', 50000)).toBe(best);
    expect(recordBest(best, 'cache', 30000)).toEqual({ cache: 30000 });
    expect(recordBest(best, 'cache', 0)).toBe(best);
    expect(union(['a'], ['a'])).toBeNull();
    expect(union(['a'], ['b', 'b', 'a'])).toEqual(['a', 'b']);
  });

  it('countdownProgress：秒數以內才算（剛好等於也算）', () => {
    const limits = content.feats.countdown;
    expect(countdownProgress(limits, {})).toEqual({ n: 0, total: 6 });
    expect(countdownProgress(limits, { services: 70000, cache: 65001, mgmt: 10 })).toEqual({ n: 2, total: 6 });
  });

  it('collectedCount 只算不重複的正整數', () => {
    expect(collectedCount({ collected: { gacha: [0, 1, 1, -1, 'x'] } }, 'gacha')).toBe(2);
    expect(collectedCount(undefined, 'gacha')).toBe(0);
  });
});

describe('看存檔就知道的（可以事後補發）', () => {
  const has = (s, id) => savedUnlocks(content, s).includes(id);

  it('空存檔什麼都沒有', () => {
    expect(savedUnlocks(content, saved())).toEqual([]);
  });

  it('lobby-gacha：扭蛋全部種類；plaza-omikuji：籤全部種類（Task FX15：種數從 content.prizes 算）', () => {
    const ids = (/** @type {string} */ pool) => content.prizes[pool].items.map((/** @type {any} */ it) => it.id);
    const gacha = ids('gacha');
    const omikuji = ids('omikuji');
    expect(gacha).toHaveLength(8);
    expect(omikuji).toHaveLength(10);
    expect(has(saved({ ext: { stalls: { prizes: { gacha: gacha.slice(1) } } } }), 'lobby-gacha')).toBe(false);
    expect(has(saved({ ext: { stalls: { prizes: { gacha } } } }), 'lobby-gacha')).toBe(true);
    expect(has(saved({ ext: { stalls: { prizes: { omikuji: omikuji.slice(0, 9) } } } }), 'plaza-omikuji')).toBe(false);
    expect(has(saved({ ext: { stalls: { prizes: { omikuji } } } }), 'plaza-omikuji')).toBe(true);
    // 舊存檔：以前收齊的四種、五種只算對應的那幾種，不會自己解開（已經解開的存在 ext.achievements，不收回）
    // （舊存檔的 ext 先經過 save.js 的轉換步驟，跟讀檔時一樣，Task RF12）
    expect(has(saved({ ext: extFromV1({ stalls: { collected: { gacha: [0, 1, 2, 3] } } }) }), 'lobby-gacha')).toBe(false);
    expect(has(saved({ ext: extFromV1({ stalls: { collected: { omikuji: [0, 1, 2, 3, 4] } } }) }), 'plaza-omikuji')).toBe(false);
    // 舊的再加上新的種類 → 全部
    const rest = omikuji.filter((id) => !['daikichi', 'chukichi', 'shokichi', 'suekichi', 'kyo'].includes(id));
    expect(has(saved({ ext: extFromV1({ stalls: { collected: { omikuji: [0, 1, 2, 3, 4] }, prizes: { omikuji: rest } } }) }), 'plaza-omikuji')).toBe(true);
  });

  it('cache-onein42：綠燈的門＋塗鴉', () => {
    expect(has(saved({ ext: { eggs: { found: ['greendoor'] } } }), 'cache-onein42')).toBe(false);
    expect(has(saved({ ext: { eggs: { found: ['greendoor', 'graffiti'] } } }), 'cache-onein42')).toBe(true);
  });

  it('alley-all：後巷 8 個（郵筒、紙箱是調查過就算）', () => {
    const found = ['backdoor', 'bin', 'cat', 'alleydrain', 'phone', 'poster'];
    expect(has(saved({ ext: { eggs: { found } } }), 'alley-all')).toBe(false);
    expect(has(saved({ inspected: ['interlude/mailbox', 'interlude/box'], ext: { eggs: { found } } }), 'alley-all')).toBe(true);
  });

  it('pdb-fork：調查過平台資料庫的叉子', () => {
    expect(has(saved({ inspected: ['platformdb/clue-fork'] }), 'pdb-fork')).toBe(true);
  });

  it('alley-cats：紙箱說到睡覺的貓，還要找到巷口的貓；gate-gong：旗標', () => {
    expect(has(saved({ ext: { feats: { flags: ['alley-cats'] } } }), 'alley-cats')).toBe(false);
    expect(has(saved({ ext: { feats: { flags: ['alley-cats'] }, eggs: { found: ['cat'] } } }), 'alley-cats')).toBe(true);
    expect(has(saved({ ext: { feats: { flags: ['gate-gong'] } } }), 'gate-gong')).toBe(true);
  });

  const allCards = content.flow.flatMap((e) => e.cards);
  const lit = { 1: 'ev-adminkey', 2: 'ev-rootkey', 3: 'ev-cleanup', 4: 'ev-aug-alarm', 5: 'ev-report' };
  const october = { 1: 'ev-gate', 2: 'ev-secrets', 3: 'ev-platformdb', 4: 'ev-regions', 5: 'ev-shutdown' };

  it('causes-perfect：五座都亮、wrong 是 0（舊存檔沒有 wrong 不補發）', () => {
    expect(has(saved({ cards: allCards, ext: { causes: { placed: lit, wrong: 0 } } }), 'causes-perfect')).toBe(true);
    expect(has(saved({ cards: allCards, ext: { causes: { placed: lit, wrong: 2 } } }), 'causes-perfect')).toBe(false);
    expect(has(saved({ cards: allCards, ext: { causes: { placed: lit } } }), 'causes-perfect')).toBe(false);
    expect(has(saved({ cards: allCards, ext: { causes: { placed: { 1: 'ev-adminkey' }, wrong: 0 } } }), 'causes-perfect')).toBe(false);
  });

  it('causes-october：五座的卡都來自後巷與第二章', () => {
    expect(has(saved({ cards: allCards, ext: { causes: { placed: lit } } }), 'causes-october')).toBe(false);
    expect(has(saved({ cards: allCards, ext: { causes: { placed: october } } }), 'causes-october')).toBe(true);
    expect(has(saved({ cards: allCards, ext: { causes: { placed: { ...october, 1: 'ev-adminkey' } } } }), 'causes-october')).toBe(false);
  });

  it('defend-first：第一筆就是 m1+m4+m5；defend-1208：試過 m2+m5+m6', () => {
    expect(has(saved({ ext: { defend: { tried: ['m1+m4+m5', 'm2+m5+m6'] } } }), 'defend-first')).toBe(true);
    expect(has(saved({ ext: { defend: { tried: ['m1+m2+m3', 'm1+m4+m5'] } } }), 'defend-first')).toBe(false);
    expect(has(saved({ ext: { defend: { tried: ['m1+m2+m3', 'm2+m5+m6'] } } }), 'defend-1208')).toBe(true);
    expect(has(saved({ ext: { defend: { tried: ['m1+m2+m3'] } } }), 'defend-1208')).toBe(false);
  });

  it('plaza-stalls：11 個攤位都玩過', () => {
    const all = content.feats.plazaStalls.map((id) => `plaza/${id}`);
    expect(has(saved({ inspected: all.slice(1) }), 'plaza-stalls')).toBe(false);
    expect(has(saved({ inspected: all }), 'plaza-stalls')).toBe(true);
  });

  it('countdown：六關的最好成績都在倒數內', () => {
    const best = Object.fromEntries(Object.entries(content.feats.countdown).map(([room, s]) => [room, s * 1000]));
    expect(has(saved({ ext: { feats: { best } } }), 'countdown')).toBe(true);
    expect(has(saved({ ext: { feats: { best: { ...best, cluster: 35001 } } } }), 'countdown')).toBe(false);
    expect(featProgress(content, { best: { ...best, cluster: 35001 } }, 'countdown')).toEqual({ n: 5, total: 6 });
  });

  it('cluster-tour：11 種說明；services-all：12 個服務', () => {
    const tips = clusterTips(content);
    expect(has(saved({ ext: { feats: { tips: tips.slice(2) } } }), 'cluster-tour')).toBe(false);
    expect(featProgress(content, { tips: tips.slice(2) }, 'cluster-tour')).toEqual({ n: 9, total: 11 });
    expect(has(saved({ ext: { feats: { tips } } }), 'cluster-tour')).toBe(true);
    const svc = serviceIds(content);
    expect(featProgress(content, { svc: svc.slice(3) }, 'services-all')).toEqual({ n: 9, total: 12 });
    expect(has(saved({ ext: { feats: { svc } } }), 'services-all')).toBe(true);
  });
});

describe('這一場的成就', () => {
  it('lobby-homework：六樣都看過、還沒有卡', () => {
    const all = content.feats.homework.objects.map((id) => `lobby/${id}`);
    expect(homeworkDone(content, new Set(all), 0)).toBe(true);
    expect(homeworkDone(content, new Set(all), 1)).toBe(false);
    expect(homeworkDone(content, new Set(all.slice(1)), 0)).toBe(false);
  });

  it('wonUnlocks：每一關各自的條件', () => {
    expect(wonUnlocks('services', { hint: null })).toEqual(['services-nohint']);
    expect(wonUnlocks('services', { hint: 'svc-nextchat' })).toEqual([]);
    expect(wonUnlocks('proddb', { lostBefore: 0 })).toEqual(['proddb-clean']);
    expect(wonUnlocks('proddb', { lostBefore: 1 })).toEqual([]);
    expect(wonUnlocks('octcluster', { caught: 0 })).toEqual(['octo-unseen']);
    expect(wonUnlocks('octcluster', { caught: 2 })).toEqual([]);
    expect(wonUnlocks('octgate', { sensorsHit: 2, sensorsTotal: 2 })).toEqual(['gate-wave']);
    expect(wonUnlocks('octgate', { sensorsHit: 1, sensorsTotal: 2 })).toEqual([]);
    expect(wonUnlocks('platformdb', { downloading: true, left: false })).toEqual(['pdb-still']);
    expect(wonUnlocks('platformdb', { downloading: true, left: true })).toEqual([]);
  });

  it('observeRun：城門的偵測器 32px 內算到過；可走範圍最近 13px 走得到', () => {
    const def = content.scenes.octgate.replay;
    const run = newRun({ room: 'octgate', state: { kind: 'reach', def, progress: 0 } });
    observeRun(run, [240, 250], 32);
    expect(run.sensors).toEqual([]);
    observeRun(run, [240, 224], 32);
    observeRun(run, [406, 230], 32);
    expect(run.sensors.sort()).toEqual([0, 1]);
  });

  it('observeRun：下載開始後離開圓台就記下來', () => {
    const def = content.scenes.platformdb.replay;
    const state = { kind: 'download', def, progress: 0 };
    const run = newRun({ room: 'platformdb', state });
    observeRun(run, [200, 290], 32); // 還沒開始，在外面不算
    expect(run.left).toBe(false);
    state.progress = 0.1;
    observeRun(run, [320, 220], 32);
    expect(run).toMatchObject({ downloading: true, left: false });
    observeRun(run, [200, 290], 32);
    expect(run.left).toBe(true);
  });

  it('replay.js：被掃到會記 state.caught（9 區送回入口、正式資料庫失敗）', () => {
    const oc = createReplay(content.scenes.octcluster.replay, { now: 0, rng: seededRng(6) });
    oc.phase = 'connect';
    oc.phaseAt = 0;
    for (let t = 0; t < 30_000; t += 100) replayTick(oc, t, [538, 290]);
    expect(oc.caught).toBeGreaterThanOrEqual(1);
    const safe = createReplay(content.scenes.octcluster.replay, { now: 0, rng: seededRng(6) });
    expect(safe.caught).toBeUndefined();
    const pd = createReplay(content.scenes.proddb.replay, { now: 0, rng: seededRng(3) });
    let t = 0;
    while (pd.status === 'playing' && t < 120_000) {
      replayTick(pd, t, [320, 260]);
      t += 100;
    }
    expect(pd.status).toBe('lost');
    expect(pd.caught).toBe(1);
  });
});

describe('掛鉤（假的 ctx）', () => {
  it('onStart：看存檔補發', () => {
    const ctx = fakeCtx({ inspected: ['platformdb/clue-fork'], ext: { eggs: { found: ['greendoor', 'graffiti'] } } });
    feats.onStart(ctx);
    expect(ctx.unlocked()).toEqual(['cache-onein42', 'pdb-fork']);
  });

  it('onLeaveScene：離開大廳時功課做完了', () => {
    const inspected = content.feats.homework.objects.map((id) => `lobby/${id}`);
    const ctx = fakeCtx({ inspected });
    feats.onStart(ctx);
    feats.onLeaveScene(ctx, { sceneId: 'lobby', to: 'services' });
    expect(ctx.unlocked()).toEqual(['lobby-homework']);
    const late = fakeCtx({ inspected, cards: ['ev-nextchat'] });
    feats.onStart(late);
    feats.onLeaveScene(late, { sceneId: 'lobby', to: 'services' });
    expect(late.unlocked()).toEqual([]);
  });

  it('onCards：拿到 root 金鑰時已經找到椅子', () => {
    const ctx = fakeCtx({ ext: { eggs: { found: ['chair'] } } });
    feats.onCards(ctx, { fresh: ['ev-rootkey'] });
    expect(ctx.unlocked()).toEqual(['mgmt-note']);
    const no = fakeCtx();
    feats.onCards(no, { fresh: ['ev-rootkey'] });
    expect(no.unlocked()).toEqual([]);
  });

  it('重播中打服務記下來，onInteract 不接手', () => {
    const ctx = fakeCtx({ sceneId: 'services', replay: { room: 'services', state: { status: 'playing', def: {} } } });
    expect(feats.onInteract(ctx, { id: 'svc-a', act: true })).toBe(false);
    feats.onInteract(ctx, { id: 'svc-a', act: true });
    feats.onInteract(ctx, { id: 'svc-b', act: true });
    expect(ctx.getSave().ext.feats.svc).toEqual(['svc-a', 'svc-b']);
  });

  it('照順序說的小玩具：警鑼說到第 4 句記旗標、解開', () => {
    const ctx = fakeCtx({ sceneId: 'octgate' });
    feats.onStart(ctx);
    const gong = { id: 'gong', cycleAt: 2 };
    feats.onInteract(ctx, gong);
    gong.cycleAt = 3; // 核心的 playToy 說了第 4 句
    feats.tick(ctx, { now: 10 });
    expect(ctx.getSave().ext.feats.flags).toEqual(['gate-gong']);
    expect(ctx.unlocked()).toEqual(['gate-gong']);
  });

  it('過關：記最好成績、解開這一場的成就；失敗記一次，之後的過關就不算一次躲過', () => {
    const ctx = fakeCtx({ sceneId: 'services' });
    feats.onStart(ctx);
    const state = { status: 'playing', kind: 'hp', def: content.scenes.services.replay, startedAt: 1000, hint: null, progress: 0 };
    ctx.game.replay = { room: 'services', state };
    feats.tick(ctx, { now: 1100 });
    state.status = 'won';
    ctx.game.replay.wonAt = 41000;
    feats.tick(ctx, { now: 41100 });
    expect(ctx.getSave().ext.feats.best).toEqual({ services: 40000 });
    expect(ctx.unlocked()).toContain('services-nohint');

    const db = fakeCtx({ sceneId: 'proddb' });
    feats.onStart(db);
    const lost = { status: 'playing', kind: 'scan', def: content.scenes.proddb.replay, startedAt: 0 };
    db.game.replay = { room: 'proddb', state: lost };
    feats.tick(db, { now: 10 });
    lost.status = 'lost';
    feats.tick(db, { now: 20 });
    feats.tick(db, { now: 30 }); // 同一場只算一次
    expect(db.getSave().ext.feats.lost).toEqual({ proddb: 1 });
    const again = { status: 'playing', kind: 'scan', def: content.scenes.proddb.replay, startedAt: 0 };
    db.game.replay = { room: 'proddb', state: again };
    feats.tick(db, { now: 40 });
    again.status = 'won';
    db.game.replay.wonAt = 50000;
    db.game.replay = null; // 減少動態效果時，下一幀之前重播就收掉了
    feats.onEnterScene(db, { reason: 'replay-end' });
    expect(db.unlocked()).not.toContain('proddb-clean');
  });

  it('第一次挑戰正式資料庫就過關：proddb-clean（在 replay-end 收尾）', () => {
    const ctx = fakeCtx({ sceneId: 'proddb' });
    feats.onStart(ctx);
    const state = { status: 'playing', kind: 'scan', def: content.scenes.proddb.replay, startedAt: 0 };
    ctx.game.replay = { room: 'proddb', state };
    feats.tick(ctx, { now: 10 });
    state.status = 'won';
    ctx.game.replay = null;
    feats.onEnterScene(ctx, { reason: 'replay-end' });
    expect(ctx.unlocked()).toEqual(['proddb-clean']);
  });

  it('causes.js：放錯記 wrong、放對保留 wrong', () => {
    const ctx = {
      ...fakeCtx({ sceneId: 'causes', cards: ['ev-nextchat', 'ev-adminkey'] }),
      say: () => {}, refreshObjects: () => {}, visible: [], addFloat: () => {}, reduced: () => true, persist: () => {},
    };
    ctx.game.visual = {};
    tryPlace(ctx, 1, 'ev-nextchat');
    expect(ctx.getSave().ext.causes).toEqual({ placed: {}, wrong: 1 });
    tryPlace(ctx, 1, 'ev-adminkey');
    expect(ctx.getSave().ext.causes).toEqual({ placed: { 1: 'ev-adminkey' }, wrong: 1 });
    const clean = { ...fakeCtx({ sceneId: 'causes', cards: ['ev-adminkey'] }), refreshObjects: () => {}, visible: [], reduced: () => true };
    clean.game.visual = {};
    tryPlace(clean, 1, 'ev-adminkey');
    expect(clean.getSave().ext.causes.wrong).toBe(0);
  });
});
