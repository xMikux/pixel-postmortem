// 收齊之後的回應與收尾的小東西：都不動彩蛋、成就、收集的總數。
// - afterword：彩蛋全找齊（eggs-all）而且廣場點過燈，系統管理員頭上那句換成 afterword.admin；其他欄位不動
// - 排在 festival 後面（festival 點燈前會把廣場的物件清單換成準備中的三個）
// - 彩蛋 59、成就 41、收集 198 不變；廣場地上的扳手不在彩蛋、小玩具成就的清單裡
import { describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import afterword, { ADMIN, ADMIN_LINE, EGGS_ALL, wantsAfterword, withAfterword } from '../../public/js/game/features/afterword.js';
import festival from '../../public/js/game/features/festival.js';
import features from '../../public/js/game/features/index.js';
import { collectionProgress, collectionTotal } from '../../public/js/game/features/collection.js';
import { allFlags } from '../../public/js/game/features/devroom/ui.js';
import { createRegistry, sortFeatures } from '../../public/js/game/registry.js';
import { FESTIVAL_LIT_FLAG, FINALE_FLAG } from '../../public/js/game/festival-state.js';
import { content, dicts } from '../helpers/content.js';
import { memoryStorage } from '../helpers/storage.js';

const plaza = content.scenes.plaza;
const LIT = [FINALE_FLAG, FESTIVAL_LIT_FLAG];
const zh = createI18n(dicts, 'zh-TW');
const en = createI18n(dicts, 'en');

/** @param {{ inspected?: string[], unlocked?: Record<string, number>, sceneId?: string }} [opts] */
function fakeCtx({ inspected = [], unlocked = {}, sceneId = 'plaza' } = {}) {
  const save = { ext: { achievements: unlocked } };
  return /** @type {any} */ ({
    content,
    keepStorage: memoryStorage(),
    game: { sceneId, scene: content.scenes[sceneId], inspected: new Set(inspected) },
    featureData: (/** @type {string} */ id) => save.ext[id],
    refreshObjects: vi.fn(),
  });
}

const adminOf = (/** @type {any[]} */ list) => list.find((obj) => obj.id === ADMIN);

describe('系統管理員：收齊之後換一句', () => {
  it('沒點燈不換；點燈但沒找齊不換；兩個都有才換', () => {
    expect(wantsAfterword(fakeCtx({ unlocked: { [EGGS_ALL]: 1 } }))).toBe(false);
    expect(wantsAfterword(fakeCtx({ inspected: LIT }))).toBe(false);
    expect(wantsAfterword(fakeCtx({ inspected: LIT, unlocked: { 'collect-all': 1 } }))).toBe(false);
    expect(wantsAfterword(fakeCtx({ inspected: LIT, unlocked: { [EGGS_ALL]: 1 } }))).toBe(true);
  });

  it('本機留著的那份（pixel-postmortem-keep）解開的也算', () => {
    const ctx = fakeCtx({ inspected: LIT });
    ctx.keepStorage = memoryStorage({ 'pixel-postmortem-keep': JSON.stringify({ achievements: { [EGGS_ALL]: 1 } }) });
    expect(wantsAfterword(ctx)).toBe(true);
  });

  it('只換台詞：id、座標、toy、名牌都不變，其他物件原樣', () => {
    const before = adminOf(plaza.objects);
    const list = withAfterword(plaza.objects);
    const after = adminOf(list);
    expect(after.lines).toEqual([ADMIN_LINE]);
    expect({ ...after, lines: before.lines }).toEqual(before);
    expect(list.filter((obj) => obj.id !== ADMIN)).toEqual(plaza.objects.filter((obj) => obj.id !== ADMIN));
    expect(before.lines).toEqual(['stalls.admin.l1']); // 場景檔本身沒被改
  });

  it('掛鉤：點燈＋找齊才換，否則原樣回傳', () => {
    const list = [...plaza.objects];
    expect(afterword.objects(fakeCtx({ inspected: LIT }), list)).toBe(list);
    expect(adminOf(afterword.objects(fakeCtx({ inspected: LIT, unlocked: { [EGGS_ALL]: 1 } }), list)).lines).toEqual([ADMIN_LINE]);
  });

  it('排在 festival 後面；跟 festival 一起跑：點燈前還是準備中的那句，點燈後才換', () => {
    const order = sortFeatures(features).map((f) => f.id);
    expect(order.indexOf('afterword')).toBeGreaterThan(order.indexOf('festival'));
    expect(order.indexOf('afterword')).toBeGreaterThan(order.indexOf('achievements'));
    const reg = createRegistry([afterword, festival]);
    const preparing = fakeCtx({ inspected: [FINALE_FLAG], unlocked: { [EGGS_ALL]: 1 } });
    reg.setContext(preparing);
    expect(adminOf(reg.pipe('objects', [...plaza.objects])).lines).toEqual(['festival.admin']);
    const lit = fakeCtx({ inspected: LIT, unlocked: { [EGGS_ALL]: 1 } });
    reg.setContext(lit);
    const list = reg.pipe('objects', [...plaza.objects]);
    expect(adminOf(list).lines).toEqual([ADMIN_LINE]);
    expect(list).toHaveLength(plaza.objects.length);
  });

  it('只在廣場：別的場景不呼叫', () => {
    const reg = createRegistry([afterword]);
    reg.setContext(fakeCtx({ inspected: LIT, unlocked: { [EGGS_ALL]: 1 }, sceneId: 'lobby' }));
    const list = [{ id: ADMIN, lines: ['x'] }];
    expect(reg.pipe('objects', list)[0].lines).toEqual(['x']);
  });

  it('在廣場裡剛好找齊：一秒內重算物件一次，之後不再重算', () => {
    const ctx = fakeCtx({ inspected: LIT });
    afterword.onStart?.(ctx);
    afterword.objects(ctx, [...plaza.objects]);
    afterword.tick(ctx, { now: 0, dt: 0, frozen: false });
    expect(ctx.refreshObjects).not.toHaveBeenCalled();
    ctx.featureData = () => ({ [EGGS_ALL]: 1 });
    afterword.tick(ctx, { now: 500, dt: 0, frozen: false });
    expect(ctx.refreshObjects).not.toHaveBeenCalled();
    afterword.tick(ctx, { now: 1000, dt: 0, frozen: false });
    expect(ctx.refreshObjects).toHaveBeenCalledTimes(1);
    afterword.objects(ctx, [...plaza.objects]);
    afterword.tick(ctx, { now: 2000, dt: 0, frozen: false });
    expect(ctx.refreshObjects).toHaveBeenCalledTimes(1);
  });

  it('字典：兩種語言都有，繁中短（頭上冒的字），英文句尾有句點', () => {
    expect(zh.t(ADMIN_LINE)).toBe('一個都沒漏。這份報告可以結案了。');
    expect(en.t(ADMIN_LINE)).toBe('Nothing missed. This report can be closed.');
    expect(zh.t(ADMIN_LINE).length).toBeLessThanOrEqual(16);
  });
});

describe('總數不變', () => {
  it('彩蛋 59（一般玩家 58）、成就 41、收集 198', () => {
    expect(content.eggs.total).toBe(59);
    expect(content.eggs.list).toHaveLength(59);
    expect(content.achievements).toHaveLength(41);
    expect(collectionTotal(collectionProgress(content, { inspected: [], cards: [], ext: {} })).total).toBe(198);
  });

  it('扳手、管理員、紀念碑都不是彩蛋格；扳手不在小玩具成就的清單裡；小房間「16 件東西」不變', () => {
    const eggIds = new Set(content.eggs.list.flatMap((/** @type {any} */ e) => [e.id, e.ref].filter(Boolean)));
    for (const id of ['festival-wrench', 'festival-admin', 'monument']) expect(eggIds.has(id), id).toBe(false);
    expect(content.feats.plazaStalls).toHaveLength(10);
    expect(content.feats.plazaStalls).not.toContain('festival-wrench');
    const flags = allFlags(/** @type {any} */ ({ content }));
    const rule = content.devroom.achievements.find((/** @type {any} */ a) => a.id === 'devroom-all').rule;
    expect(rule.flags).toHaveLength(16);
    expect(flags).toEqual(rule.flags); // 判定跟進度同一份清單
  });
});
