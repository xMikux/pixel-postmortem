// 祭典廣場整理：場景檔的物件與雙語字串，準備中、謝幕後點燈、舊存檔的進度。

import { describe, expect, it, vi } from 'vitest';
import { lookup } from '../../public/js/engine/i18n.js';
import festival, { preparingObjects } from '../../public/js/game/features/festival.js';
import { FESTIVAL_LIT_FLAG, FINALE_FLAG } from '../../public/js/game/festival-state.js';
import { LIGHTUP_MS, LIGHTUP_REDUCED_MS } from '../../public/js/game/features/festival-light.js';
import { collectionProgress } from '../../public/js/game/features/collection.js';
import { sceneEggObjects } from '../../public/js/game/eggs.js';
import { savedUnlocks } from '../../public/js/game/features/feats.js';
import { snackObject } from '../../public/js/game/lies.js';
import { parseSave } from '../../public/js/game/save.js';
import { blockers, canStand, nearestInteractable, pickObject } from '../../public/js/engine/world.js';
import features from '../../public/js/game/features/index.js';
import { createRegistry, sortFeatures } from '../../public/js/game/registry.js';
import { content, dicts } from '../helpers/content.js';
import { sceneObjects, heightOf } from '../helpers/spacing.js';
import { scene, sanctum, byId, KEEP, fakeCtx, arriveFromShrine, useFakeDocument } from '../helpers/festival-ctx.js';

useFakeDocument();

describe('場景檔：廣場與神域的物件', () => {
  it('三根柱子和結論碑的標籤畫在角色之上（labelOnTop）', () => {
    for (const obj of sanctum.objects) expect(Boolean(obj.labelOnTop), obj.id).toBe(Boolean(obj.zt || obj.id === 'conclusion-stone'));
    expect(scene.objects.some((obj) => obj.zt || obj.id === 'conclusion-stone')).toBe(false);
    expect(byId('curtain-board')).toBeUndefined();
    for (const lang of ['zh-TW', 'en']) expect(lookup(dicts[lang], 'plaza.board.label')).toBeUndefined();
  });

  it('告示牌 festival-signs 拿掉了，「逛完祭典」的清單也不再要它（10 件都還在廣場上）', () => {
    expect(byId('festival-signs')).toBeUndefined();
    expect(content.feats.plazaStalls).not.toContain('festival-signs');
    expect(content.feats.plazaStalls).toHaveLength(10);
    for (const id of content.feats.plazaStalls) expect(byId(id), id).toBeTruthy();
    for (const lang of ['zh-TW', 'en']) expect(lookup(dicts[lang], 'stalls.signboard.label'), lang).toBeUndefined();
    expect(lookup(dicts['zh-TW'], 'feats.plazaStalls.body')).toContain('十個');
    expect(lookup(dicts.en, 'feats.plazaStalls.body')).toContain('all 10');
  });

  it('計數石併進紀念碑：只剩一座紀念碑（用紀念碑的圖），碑文＋數字的由來，沒有「你這次走完主線花了」', () => {
    expect(byId('count-stone')).toBeUndefined();
    expect(scene.objects.filter((o) => o.plaza === 'monument' || o.plaza === 'stone').map((o) => o.id)).toEqual(['monument']);
    expect(byId('monument').sprite).toBe('monument');
    for (const lang of ['zh-TW', 'en']) {
      for (const key of ['label', 'l1', 'l2', 'count', 'now']) expect(lookup(dicts[lang], `plaza.monument.${key}`), `${lang} ${key}`).toBeTypeOf('string');
      expect(lookup(dicts[lang], 'plaza.monument.yours'), lang).toBeUndefined();
      expect(lookup(dicts[lang], 'plaza.stone.label'), lang).toBeUndefined();
    }
    expect(lookup(dicts['zh-TW'], 'plaza.monument.count')).toContain('34,978');
    expect(lookup(dicts.en, 'plaza.monument.count')).toContain('34,978');
    expect(lookup(dicts['zh-TW'], 'ach.stone100.body')).toContain('紀念碑');
    expect(lookup(dicts.en, 'ach.stone100.body')).toContain('monument');
  });

  it('回防守房間的門：標籤整個在焦點箭頭上面（箭頭在地墊上方、標籤下方）', () => {
    const door = byId('door-defend');
    const labelPx = content.world.labelPx ?? 8;
    const labelTop = door.y + 2 + door.labelOffset[1];
    const labelBottom = labelTop + labelPx + 3; // tagBox：字高＋上下各 1.5
    // render.js：地墊高 12，箭頭的頂端在 top − 4 − 6（上下晃 1.5）
    const arrowTop = door.y - 12 - 4 - 6 - 1.5 - 1;
    const arrowBottom = door.y - 12 - 4 - 6 + 5 + 1.5;
    expect(labelBottom).toBeLessThanOrEqual(arrowTop);
    expect(arrowBottom).toBeLessThanOrEqual(door.y - 12); // 箭頭在地墊上方
  });

  it('準備中、管理員、下山與點燈提示都有雙語', () => {
    expect(lookup(dicts['zh-TW'], 'festival.start')).toContain('祭典開始');
    expect(lookup(dicts.en, 'festival.start')).toMatch(/festival has begun/i);
    for (const lang of ['zh-TW', 'en']) for (const key of ['preparing', 'admin', 'returnBySteps', 'collectLater']) {
      expect(lookup(dicts[lang], `festival.${key}`)).toBeTypeOf('string');
    }
  });
});

describe('祭典廣場的準備與點燈', () => {
  it('模組在清單裡，排在 plaza、devroom 後面（看得到它們給的物件）', () => {
    const ids = sortFeatures(features).map((f) => f.id); // 實際的呼叫順序（模組宣告的 order）
    expect(ids).toContain('festival');
    expect(ids.indexOf('festival')).toBeGreaterThan(ids.indexOf('plaza'));
    expect(ids.indexOf('festival')).toBeGreaterThan(ids.indexOf('devroom'));
  });

  it('準備中只保留管理員和兩扇門，攤位、圖鑑彩蛋、小龍線索與謊言都選不到', () => {
    const dragonSnack = snackObject(content.lies.items.find((it) => it.scene === 'plaza'));
    const list = [...sceneObjects('plaza'), dragonSnack, { ...dragonSnack, id: 'clue-example', dragon: true }];
    const visible = preparingObjects(list);
    expect(visible.map(({ id }) => id)).toEqual(KEEP);
    expect(visible.find(({ id }) => id === 'festival-admin')).toMatchObject({ verb: 'talk', toy: undefined, lines: ['festival.admin'] });
    expect(byId('festival-admin').toy).toBeDefined();
    expect(sceneEggObjects(content, 'plaza').length).toBeGreaterThan(0);
    expect(pickObject([320, 165], visible, content.world.tapRadius, heightOf)).toBeNull();
    expect(nearestInteractable([320, 218], visible, content.world.reach)).toBeNull();
    expect(canStand([320, 153], scene, blockers({ objects: visible }))).toBe(true);
    const legacy = parseSave(JSON.stringify({ v: 3, scene: 'plaza', pos: [320, 284], inspected: ['visited/plaza'] }), content);
    const ctx = fakeCtx({ inspected: legacy.inspected });
    expect(legacy.pos).toEqual([320, 284]);
    expect(festival.snapshot(ctx, {}).festival.phase).toBe('preparing');
    expect(festival.onInteract(ctx, visible[0])).toBe(true);
    expect(ctx.said[0].lines).toEqual(['festival.admin']);
    expect(ctx.game.inspected.has('plaza/festival-admin')).toBe(false);
  });

  it('物件與進場台詞只在廣場切換，點亮後回復原資料', () => {
    const ctx = fakeCtx();
    const reg = createRegistry([festival]);
    const dialogue = { id: '__enter', lines: scene.enterLines ?? [] };
    reg.setContext(ctx);
    expect(reg.pipe('objects', scene.objects)).toHaveLength(3);
    expect(reg.pipe('enterDialogue', dialogue)).toEqual({ id: '__enter-preparing', lines: ['festival.preparing'] });
    ctx.game.sceneId = 'lobby';
    expect(reg.pipe('objects', scene.objects)).toBe(scene.objects);
    expect(reg.pipe('enterDialogue', dialogue)).toBe(dialogue);
    ctx.game.sceneId = 'plaza';
    ctx.game.inspected.add(FINALE_FLAG).add(FESTIVAL_LIT_FLAG);
    expect(reg.pipe('objects', scene.objects)).toBe(scene.objects);
    expect(reg.pipe('enterDialogue', dialogue)).toEqual({ id: '__enter', lines: [] }); // 點燈後的歡迎由點燈完成時說
  });

  it('謝幕不會立刻開放；走門返回、過場結束後播點燈，完成才存旗標並開放', () => {
    const keys = new EventTarget();
    vi.stubGlobal('addEventListener', keys.addEventListener.bind(keys));
    const ctx = fakeCtx({ inspected: [FINALE_FLAG] });
    festival.onStart(ctx);
    arriveFromShrine(ctx, { door: false });
    festival.tick(ctx, { now: 0, frozen: false });
    expect(festival.snapshot(ctx, {}).festival.phase).toBe('preparing');
    arriveFromShrine(ctx);
    festival.tick(ctx, { now: 100, frozen: true });
    expect(festival.snapshot(ctx, {}).festival.phase).toBe('preparing');
    festival.tick(ctx, { now: 500, frozen: false });
    expect(festival.snapshot(ctx, {}).festival.phase).toBe('lighting');
    expect(ctx.visible.map(({ id }) => id)).toEqual(KEEP);
    expect(ctx.game.inspected.has(FESTIVAL_LIT_FLAG)).toBe(false);
    expect(ctx.toasts).toEqual([]);
    festival.tick(ctx, { now: 500 + LIGHTUP_MS, frozen: true });
    expect(ctx.busy).toBe(false);
    expect(ctx.game.inspected.has(FESTIVAL_LIT_FLAG)).toBe(true);
    expect(ctx.game.inspected.has('plaza/festival-arrival')).toBe(false);
    expect(ctx.visible).toEqual(scene.objects);
    expect(ctx.toasts).toEqual(['festival.start']);
    arriveFromShrine(ctx);
    festival.tick(ctx, { now: 5000, frozen: false });
    expect(ctx.toasts).toHaveLength(1);
    expect(ctx.said).toHaveLength(1);
  });

  it('減少動態時下山後 0.9 秒淡入才點亮；更新前已謝幕的存檔直接保留開放的廣場', () => {
    const keys = new EventTarget();
    vi.stubGlobal('addEventListener', keys.addEventListener.bind(keys));
    const ctx = fakeCtx({ inspected: [FINALE_FLAG], reduced: true });
    festival.onStart(ctx);
    arriveFromShrine(ctx);
    festival.tick(ctx, { now: 0, frozen: false });
    expect(festival.snapshot(ctx, {}).festival).toMatchObject({ phase: 'lighting', reduced: true, fast: false });
    expect(ctx.visible.map(({ id }) => id)).toEqual(KEEP);
    festival.tick(ctx, { now: LIGHTUP_REDUCED_MS - 1, frozen: false });
    expect(festival.snapshot(ctx, {}).festival.phase).toBe('lighting');
    festival.tick(ctx, { now: LIGHTUP_REDUCED_MS, frozen: false });
    expect(festival.snapshot(ctx, {}).festival.phase).toBe('lit');
    expect(ctx.game.inspected.has(FESTIVAL_LIT_FLAG)).toBe(true);
    const save = parseSave(JSON.stringify({ v: 3, scene: 'plaza', inspected: [FINALE_FLAG] }), content);
    const returning = fakeCtx({ inspected: save.inspected });
    festival.onStart(returning);
    festival.tick(returning, { now: 0, frozen: false });
    expect(festival.snapshot(returning, {}).festival.phase).toBe('lit');
    expect(returning.toasts).toEqual([]);
    expect(returning.said).toEqual([]);
    const interrupted = fakeCtx({ inspected: [FINALE_FLAG, 'plaza/festival-arrival'], reduced: true });
    festival.onStart(interrupted);
    festival.tick(interrupted, { now: 0, frozen: false });
    expect(interrupted.game.inspected.has(FESTIVAL_LIT_FLAG)).toBe(false);
    festival.tick(interrupted, { now: LIGHTUP_REDUCED_MS, frozen: false });
    expect(interrupted.game.inspected.has(FESTIVAL_LIT_FLAG)).toBe(true);
    expect(interrupted.toasts).toEqual(['festival.start']);
    expect(interrupted.said).toEqual([{ lines: ['festival.welcome'], speaker: 'scene.plaza.name' }]);
  });

  it('舊版未謝幕的玩家仍保有彩蛋、籤與成就進度，待點燈後能補齊', () => {
    const inspected = ['visited/plaza', ...content.feats.plazaStalls.slice(0, -1).map((id) => `plaza/${id}`)];
    const before = { v: 3, scene: 'plaza', inspected, cards: [], ext: {
      achievements: { finale: 1 }, eggs: { found: ['thanks'] }, stalls: { prizes: { omikuji: ['daikichi'] } },
    } };
    const save = parseSave(JSON.stringify(before), content);
    const ctx = fakeCtx({ inspected: save.inspected, ext: save.ext });
    festival.onStart(ctx);
    ctx.refreshObjects();
    expect(festival.snapshot(ctx, {}).festival.phase).toBe('preparing');
    expect(save.inspected).toEqual(inspected);
    expect(save.ext).toEqual(before.ext);
    const progress = collectionProgress(content, save);
    expect(progress.find((row) => row.id === 'omikuji')).toMatchObject({ n: 1, total: 10, rooms: ['plaza'] });
    const after = { ...save, inspected: new Set([...save.inspected, FINALE_FLAG, FESTIVAL_LIT_FLAG]) };
    expect(collectionProgress(content, after)).toEqual(progress);
    expect(savedUnlocks(content, after)).not.toContain('plaza-stalls');
    after.inspected.add(`plaza/${content.feats.plazaStalls.at(-1)}`);
    expect(savedUnlocks(content, after)).toContain('plaza-stalls');
  });
});
