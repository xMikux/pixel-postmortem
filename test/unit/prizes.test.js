// 金魚桶獨立成物件、撈金魚與射擊攤的獎品（js/prizes.js、features/stalls.js、features/collection.js）。
import { describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import {
  cleanPrizes, drawPrize, pickWeighted, poolItems, prizePools, prizeToast, recordPrize,
} from '../../public/js/game/prizes.js';
import stalls, { loadStalls, setPrizeRandom, stallsData } from '../../public/js/game/features/stalls.js';
import { collectionProgress, collectionTotal } from '../../public/js/game/features/collection.js';
import { blockers, canStand, footprint, pickObject } from '../../public/js/engine/world.js';
import { sceneEggObjects } from '../../public/js/game/eggs.js';
import { heightOf, spriteImage, tapCenter } from '../helpers/spacing.js';
import { content, dicts, readJson } from '../helpers/content.js';

const manifest = readJson('assets/manifest.json');
const zh = createI18n(dicts, 'zh-TW');
const en = createI18n(dicts, 'en');
const plaza = content.scenes.plaza;
const byId = (id) => plaza.objects.find((/** @type {any} */ o) => o.id === id);
const goldfish = poolItems(content.prizes.goldfish);
const shoot = poolItems(content.prizes.shoot);

describe('獎池的資料', () => {
  it('撈金魚 9 種：權重照規格（紅和金 30、黑出目金 15、紅白琉金 15、三色 12、金色 3、怪東西各 6）', () => {
    expect(Object.fromEntries(goldfish.map((p) => [p.id, p.weight]))).toEqual({
      red: 30, black: 15, redwhite: 15, calico: 12, gold: 3, yoyo: 6, duck: 6, usb: 6, sock: 6,
    });
    expect(goldfish.filter((p) => p.quip).map((p) => p.id)).toEqual(['gold', 'yoyo', 'duck', 'usb', 'sock']);
  });

  it('射擊攤 6 種：小龍娃娃是大獎（只在 l4），其他平均', () => {
    expect(shoot.map((p) => p.id)).toEqual(['dragon', 'cat', 'daruma', 'candy', 'robot', 'ramune']);
    expect(shoot.filter((p) => p.jackpot).map((p) => p.id)).toEqual(['dragon']);
    expect(new Set(shoot.filter((p) => !p.jackpot).map((p) => p.weight)).size).toBe(1);
    expect(byId('stall-shoot').toy).toMatchObject({ prize: 'shoot', win: [0, 3], jackpot: [3] });
    expect(byId('stall-goldfish').toy).toMatchObject({ prize: 'goldfish', win: [0, 3] });
  });

  it('每張圖都在 manifest、是 20×20；舊的 item-goldfish 拿掉了', () => {
    for (const p of [...goldfish, ...shoot]) {
      expect(manifest[p.sprite]?.atlas, p.sprite).toMatch(/^atlas\/(prizes|items)\.json$/);
      expect(spriteImage(p.sprite), p.sprite).toMatchObject({ w: 20, h: 20 });
    }
    expect(manifest['item-goldfish']).toBeUndefined();
    expect(spriteImage('goldfish-tub')).toMatchObject({ w: 48, h: 44 });
  });

  it('中英的名字都有；quip 的那幾種兩個語言都有那句話；中英鍵一樣', () => {
    for (const [pool, items] of /** @type {const} */ ([['goldfish', goldfish], ['shoot', shoot]])) {
      for (const p of items) {
        for (const i18n of [zh, en]) {
          expect(i18n.t(`prizes.${pool}.${p.id}.name`), `${pool}.${p.id}`).not.toMatch(/^prizes\./);
          if (p.quip) expect(i18n.t(`prizes.${pool}.${p.id}.quip`)).not.toMatch(/^prizes\./);
        }
      }
    }
    const keys = (/** @type {any} */ o, pre = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v, `${pre}${k}.`) : [`${pre}${k}`]));
    expect(keys(dicts.en.prizes).sort()).toEqual(keys(dicts['zh-TW'].prizes).sort());
    expect(en.t('prizes.goldfish.usb.quip')).toContain('…');
    expect(en.t('prizes.goldfish.usb.quip')).not.toContain('...');
  });

  it('prizePools：照場景找出用到的獎池，在祭典廣場', () => {
    expect(prizePools(content).map((p) => [p.key, p.scene, p.items.length]))
      .toEqual([['gacha', 'lobby', 8], ['goldfish', 'plaza', 9], ['shoot', 'plaza', 6], ['omikuji', 'plaza', 10]]); // 扭蛋、抽籤後來也改用獎池
    expect(prizePools({ scenes: { a: { objects: [{ toy: { prize: 'nope' } }] } } })).toEqual([]);
  });
});

describe('抽獎（亂數從外面給）', () => {
  it('pickWeighted：照權重切區間', () => {
    const items = [{ id: 'a', weight: 1 }, { id: 'b', weight: 3 }];
    expect(pickWeighted(items, () => 0)?.id).toBe('a');
    expect(pickWeighted(items, () => 0.24)?.id).toBe('a');
    expect(pickWeighted(items, () => 0.25)?.id).toBe('b');
    expect(pickWeighted(items, () => 0.999)?.id).toBe('b');
    expect(pickWeighted(items, () => 1)?.id).toBe('b'); // 超出範圍也不壞
    expect(pickWeighted([], () => 0)).toBeNull();
    expect(pickWeighted([{ id: 'x', weight: 0 }, { id: 'y', weight: 0 }], () => 0.6)?.id).toBe('y'); // 全 0 就平均
  });

  it('撈金魚：金色在 [72, 75) 的那一段（權重 3，合計 99）', () => {
    const at = (/** @type {number} */ r) => drawPrize(goldfish, 0, byId('stall-goldfish').toy, () => r)?.id;
    expect(goldfish.reduce((s, p) => s + p.weight, 0)).toBe(99);
    expect(at(0)).toBe('red');
    expect(at(29.9 / 99)).toBe('red');
    expect(at(30 / 99)).toBe('black');
    expect(at(72 / 99)).toBe('gold');
    expect(at(74.9 / 99)).toBe('gold');
    expect(at(75 / 99)).toBe('yoyo');
    expect(at(0.9999)).toBe('sock');
    // 抽很多次，比例接近權重
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const count = /** @type {Record<string, number>} */ ({});
    for (let i = 0; i < 20000; i++) {
      const id = /** @type {string} */ (at(rand()));
      count[id] = (count[id] ?? 0) + 1;
    }
    expect(count.red / 20000).toBeCloseTo(30 / 99, 1);
    expect(count.gold / 20000).toBeGreaterThan(0.01);
    expect(count.gold / 20000).toBeLessThan(0.045);
  });

  it('射擊攤：l4（大獎）一定是小龍娃娃；l1 抽不到小龍娃娃、其他五種平均', () => {
    const toy = byId('stall-shoot').toy;
    for (const r of [0, 0.5, 0.99]) expect(drawPrize(shoot, 3, toy, () => r)?.id).toBe('dragon');
    expect([0, 0.2, 0.4, 0.6, 0.8].map((r) => drawPrize(shoot, 0, toy, () => r)?.id)).toEqual(['cat', 'daruma', 'candy', 'robot', 'ramune']);
  });
});

describe('收集與存檔', () => {
  it('recordPrize：照獎池順序、重複不算、收齊那一次 complete', () => {
    expect(recordPrize([], 'black', goldfish)).toMatchObject({ list: ['black'], fresh: true, n: 1, total: 9, complete: false });
    expect(recordPrize(['black'], 'red', goldfish)).toMatchObject({ list: ['red', 'black'], fresh: true, n: 2 });
    expect(recordPrize(['black'], 'black', goldfish)).toMatchObject({ fresh: false, n: 1 });
    expect(recordPrize(['bogus', 'red'], 'red', goldfish).list).toEqual(['red']);
    const eight = goldfish.map((p) => p.id).filter((id) => id !== 'sock');
    expect(recordPrize(eight, 'sock', goldfish)).toMatchObject({ n: 9, complete: true });
    expect(recordPrize(goldfish.map((p) => p.id), 'sock', goldfish).complete).toBe(false);
  });

  it('存檔 ext.stalls.prizes：壞掉的丟掉；沒拿過獎品就不寫 prizes（舊存檔的樣子不變）', () => {
    expect(cleanPrizes({ goldfish: ['red', 5, 'red', ''], shoot: 'x', other: [] })).toEqual({ goldfish: ['red'] });
    expect(cleanPrizes(null)).toEqual({});
    expect(loadStalls({ collected: { omikuji: [1] }, prizes: { shoot: ['cat'] } })).toEqual({ collected: { omikuji: [1] }, prizes: { shoot: ['cat'] } });
    expect(stallsData({ collected: { omikuji: [1] }, prizes: {} })).toEqual({ collected: { omikuji: [1] } });
    expect(stallsData({ collected: {}, prizes: { goldfish: ['red'] } })).toEqual({ collected: {}, prizes: { goldfish: ['red'] } });
  });

  it('收集區塊：撈金魚 9、射擊攤獎品 6，房間＝祭典廣場；數字跟著存檔', () => {
    const empty = Object.fromEntries(collectionProgress(content, { inspected: [], cards: [], ext: {} }).map((r) => [r.id, r]));
    expect(empty.goldfish).toMatchObject({ n: 0, total: 9, rooms: ['plaza'] });
    expect(empty.shoot).toMatchObject({ n: 0, total: 6, rooms: ['plaza'] });
    const save = { inspected: [], cards: [], ext: { stalls: { collected: {}, prizes: { goldfish: ['red', 'usb', 'nope'], shoot: ['dragon'] } } } };
    const rows = Object.fromEntries(collectionProgress(content, save).map((r) => [r.id, r]));
    expect(rows.goldfish.n).toBe(2);
    expect(rows.shoot.n).toBe(1);
    expect(collectionTotal(Object.values(rows)).n).toBe(3);
    for (const i18n of [zh, en]) for (const id of ['goldfish', 'shoot']) expect(i18n.t(`collection.cat.${id}`)).not.toMatch(/^collection\./);
  });

  it('提示：「撈到了黑出目金！（2 / 9）」；怪東西多一句', () => {
    const black = /** @type {any} */ (goldfish.find((p) => p.id === 'black'));
    const usb = /** @type {any} */ (goldfish.find((p) => p.id === 'usb'));
    expect(prizeToast(zh.t, 'goldfish', black, { n: 2, total: 9 })).toBe('撈到了黑出目金！（2 / 9）');
    expect(prizeToast(zh.t, 'goldfish', usb, { n: 3, total: 9 })).toBe('撈到了隨身碟！（3 / 9）來路不明的隨身碟……千萬別插。');
    expect(prizeToast(en.t, 'goldfish', black, { n: 2, total: 9 })).toBe('Scooped: Black telescope! (2 / 9)');
    expect(prizeToast(en.t, 'shoot', /** @type {any} */ (shoot[0]), { n: 1, total: 6 })).toBe('Won: Dragon plush! (1 / 6) Jackpot! The owner hands it over reluctantly.');
  });
});

describe('掛鉤：撈到、打到時舉在頭上、存檔、提示', () => {
  function fakeCtx(lang = 'zh-TW') {
    let stored = /** @type {any} */ ({ ext: {} });
    const toasts = /** @type {string[]} */ ([]);
    const i18n = createI18n(dicts, lang);
    const ctx = {
      content,
      t: i18n.t,
      game: { sceneId: 'plaza', scene: plaza, player: { pos: [118, 250] } },
      replaying: () => false,
      featureData: (/** @type {string} */ id) => stored.ext[id],
      setFeatureData: (/** @type {string} */ id, /** @type {any} */ value) => { stored = { ...stored, ext: { ...stored.ext, [id]: value } }; },
      persist: vi.fn((/** @type {Record<string, any>} */ ext = {}) => { stored = { ...stored, ext: { ...stored.ext, ...ext } }; }), // 跟 game.js 的 persist 一樣：ext 併進存檔（模組資料與進度同一筆寫入）
      showToast: (/** @type {string} */ text) => toasts.push(text),
      playToy: vi.fn(),
    };
    return { ctx, toasts, stored: () => stored };
  }

  it('撈金魚：兩種不同的魚＋一個怪東西，舉的圖跟著換，收集數字往上加', () => {
    const { ctx, toasts, stored } = fakeCtx();
    stalls.onStart(ctx);
    const fish = byId('stall-goldfish');
    const plays = [[0, 0.1, 'item-goldfish-red'], [3, 40 / 99, 'item-goldfish-black'], [0, 90 / 99, 'prize-usb'], [0, 0.2, 'item-goldfish-red']];
    let now = 1000;
    for (const [index, r, sprite] of plays) {
      setPrizeRandom(() => /** @type {number} */ (r));
      ctx.playToy.mockReturnValueOnce({ index, text: 'x' });
      expect(stalls.onInteract(ctx, fish, { now })).toBe(true);
      expect(stalls.drawOptions(ctx, { now: now + 1000 }).hat?.sprite).toBe(sprite);
      now += 2000;
    }
    // 紙破了：沒有東西，也不出提示
    ctx.playToy.mockReturnValueOnce({ index: 1, text: 'x' });
    stalls.onInteract(ctx, fish, { now });
    setPrizeRandom();
    expect(toasts).toEqual([
      '撈到了紅和金！（1 / 9）',
      '撈到了黑出目金！（2 / 9）',
      '撈到了隨身碟！（3 / 9）來路不明的隨身碟……千萬別插。',
      '撈到了紅和金！（3 / 9）',
    ]);
    expect(stored().ext.stalls).toEqual({ collected: {}, prizes: { goldfish: ['red', 'black', 'usb'] } });
    expect(ctx.persist).toHaveBeenCalledTimes(3);
    expect(stalls.snapshot(ctx, {}).stalls).toMatchObject({ prizes: { goldfish: ['red', 'black', 'usb'] }, last: { pool: 'goldfish', id: 'red' } });
    // 重新開始遊戲讀回來
    stalls.onStart(ctx);
    expect(stalls.snapshot(ctx, {}).stalls.prizes).toEqual({ goldfish: ['red', 'black', 'usb'] });
  });

  it('射擊攤：l1 得到普通獎品、l4 大獎小龍娃娃、沒中沒有；英文提示', () => {
    const { ctx, toasts, stored } = fakeCtx('en');
    stalls.onStart(ctx);
    const booth = byId('stall-shoot');
    setPrizeRandom(() => 0);
    ctx.playToy.mockReturnValueOnce({ index: 0, text: 'x' });
    stalls.onInteract(ctx, booth, { now: 0 });
    expect(stalls.drawOptions(ctx, { now: 1000 }).hat?.sprite).toBe('prize-cat');
    ctx.playToy.mockReturnValueOnce({ index: 3, text: 'x' });
    stalls.onInteract(ctx, booth, { now: 2000 });
    expect(stalls.drawOptions(ctx, { now: 3000 }).hat?.sprite).toBe('prize-dragon');
    ctx.playToy.mockReturnValueOnce({ index: 1, text: 'x' });
    stalls.onInteract(ctx, booth, { now: 4000 });
    expect(stalls.drawOptions(ctx, { now: 5000 }).hat?.sprite).toBe('prize-dragon'); // 沒中：還舉著剛剛的
    setPrizeRandom();
    expect(toasts).toEqual(['Won: Lucky cat! (1 / 6)', 'Won: Dragon plush! (2 / 6) Jackpot! The owner hands it over reluctantly.']);
    expect(stored().ext.stalls.prizes).toEqual({ shoot: ['dragon', 'cat'] });
  });

  it('收齊的那一次多一句', () => {
    const { ctx, toasts } = fakeCtx();
    ctx.featureData = () => ({ collected: {}, prizes: { shoot: ['dragon', 'cat', 'daruma', 'candy', 'robot'] } });
    stalls.onStart(ctx);
    setPrizeRandom(() => 0.9);
    ctx.playToy.mockReturnValueOnce({ index: 0, text: 'x' });
    stalls.onInteract(ctx, byId('stall-shoot'), { now: 0 });
    setPrizeRandom();
    expect(toasts).toEqual(['打到了彈珠汽水！（6 / 6）6 種獎品都拿過了！']);
  });
});

describe('金魚桶（獨立的物件）', () => {
  const tub = byId('stall-goldfish');
  const all = [...plaza.objects, ...sceneEggObjects(content, 'plaza')];

  it('用 goldfish-tub 的圖、擋路、沒有 egg-spot 與 hitRect；標籤在桶子上方', () => {
    expect(tub).toMatchObject({ sprite: 'goldfish-tub', x: 118, y: 232 });
    expect(tub.hitRect).toBeUndefined();
    expect(footprint(tub)).toEqual([102, 218, 32, 14]);
    // 標籤（高約 11）在桶子看得到的上緣（y − 44 + 4）之上、焦點箭頭（y − 44 − 10 起）之上
    const labelTop = tub.y + 2 + tub.labelOffset[1];
    expect(labelTop + 11).toBeLessThanOrEqual(tub.y - 44 - 10);
  });

  it('滑鼠點桶子的中心、左右兩側、上下緣都選到它', () => {
    const [cx, cy] = tapCenter(tub);
    expect([cx, cy]).toEqual([118, 210]);
    // 桶子看得到的範圍：x 101–133、y 192–226
    for (const pt of [[cx, cy], [103, 210], [133, 210], [118, 194], [118, 225], [106, 200], [130, 220]]) {
      expect(pickObject(pt, all, content.world.tapRadius, heightOf)?.id, JSON.stringify(pt)).toBe('stall-goldfish');
    }
  });

  it('角色不會卡住：桶子四周（前、左、右、後面那條走道）都站得到，而且走得通', () => {
    const blocks = blockers({ objects: all });
    for (const pt of [[118, 240], [96, 225], [140, 225], [118, 200], [90, 190], [150, 190]]) {
      expect(canStand(/** @type {any} */ (pt), plaza, blocks), JSON.stringify(pt)).toBe(true);
    }
    expect(canStand([118, 225], plaza, blocks)).toBe(false);
  });
});
