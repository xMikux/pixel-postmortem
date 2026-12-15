import { createActions } from '../../public/js/game/actions.js';
import { describe, expect, it } from 'vitest';
import causesFeature, {
  allLit, cardFits, causeOf, cleanPlaced, litCount, pickableCards, placeCard, tryPlace,
} from '../../public/js/game/features/causes.js';
import { cardOrder, doorOpen, roomSolved, roomUnlocked } from '../../public/js/game/progress.js';
import { lookup } from '../../public/js/engine/i18n.js';
import { parseSave, serializeSave } from '../../public/js/game/save.js';

import { content, dicts } from '../helpers/content.js';
import { baseCtx, spacedKeyText } from '../helpers/fake-ctx.js';

const data = content.causes;
/** 兩章收得到的 16 張證據卡 */
const CHAPTER_CARDS = content.flow.filter((e) => ['ch1', 'interlude', 'ch2'].includes(e.chapter)).flatMap((e) => e.cards);
/** 一組全對的配法 */
const SOLUTION = { 1: 'ev-adminkey', 2: 'ev-rootkey', 3: 'ev-cleanup', 4: 'ev-aug-alarm', 5: 'ev-report' };

/** 二分圖配對：五座台能不能各放一張不同的卡。 */
function perfectMatching(owned) {
  const match = new Map();
  const tryCause = (n, seen) => {
    for (const id of owned) {
      if (!cardFits(data, id, n) || seen.has(id)) continue;
      seen.add(id);
      if (!match.has(id) || tryCause(match.get(id), seen)) {
        match.set(id, n);
        return true;
      }
    }
    return false;
  };
  return data.list.every((c) => tryCause(c.n, new Set()));
}

describe('根因對應表（rooms/causes/causes.json）', () => {
  it('五個根因照原版 show.causes 的順序；可以避免的是第 2、3 項（8c-2）', () => {
    expect(data.list.map((c) => c.n)).toEqual([1, 2, 3, 4, 5]);
    expect(data.list.filter((c) => c.avoidable).map((c) => c.n)).toEqual([2, 3]);
  });

  it('兩章的 16 張證據卡都在對應表裡，表裡沒有不存在的卡', () => {
    expect(Object.keys(data.cards).sort()).toEqual([...CHAPTER_CARDS].sort());
    for (const [id, causes] of Object.entries(data.cards)) {
      expect(content.cards[id], id).toBeTruthy();
      for (const n of causes) expect(causeOf(data, n), `${id} → ${n}`).toBeTruthy();
    }
  });

  it('沿用原版 items[*].causes：管理員金鑰 1、2；root 金鑰 2；清理任務 3；NextChat 不是根因', () => {
    expect(data.cards['ev-adminkey']).toEqual([1, 2]);
    expect(data.cards['ev-rootkey']).toEqual([2]);
    expect(data.cards['ev-cleanup']).toEqual([3]);
    expect(data.cards['ev-nextchat']).toEqual([]);
    expect(data.cards['ev-secrets']).toEqual([2, 3]); // 內網管理憑證
    expect(data.cards['ev-aug-alarm']).toEqual([4]);
    expect(data.cards['ev-node']).toContain(4);
  });

  it('每個根因至少兩張卡對得上，16 張卡一定配得滿五座', () => {
    for (const cause of data.list) {
      expect(CHAPTER_CARDS.filter((id) => cardFits(data, id, cause.n)).length, `根因 ${cause.n}`).toBeGreaterThanOrEqual(2);
    }
    expect(perfectMatching(CHAPTER_CARDS)).toBe(true);
  });

  it('每個根因的字（標籤、標題、用過的破口、提示）兩種語言都有', () => {
    for (const lang of ['zh-TW', 'en']) {
      for (const cause of data.list) {
        for (const field of ['label', 'title', 'used', 'hint']) {
          expect(lookup(dicts[lang], `scene.causes.cause${cause.n}.${field}`), `${lang} cause${cause.n}.${field}`).toBeTypeOf('string');
        }
      }
      for (const i of [1, 2, 3]) expect(lookup(dicts[lang], `causes.impactBig.n${i}`)).toBeTypeOf('string');
      for (const i of [1, 2, 3]) expect(lookup(dicts[lang], `causes.impactList.i${i}`)).toBeTypeOf('string');
    }
  });

  it('影響的數字照原版 show.impact / impactBig（分工：左邊大數字、右邊官方沒公布的）', () => {
    const zh = dicts['zh-TW'].causes;
    expect(zh.impactBig.n1).toBe('3,218,965');
    expect(zh.impactBig.n2).toBe('321,810');
    expect(zh.impactBig.s1).toContain('101 台 GCP');
    expect(Object.keys(zh.impactList).filter((k) => k.startsWith('i'))).toHaveLength(3);
  });
});

describe('配對', () => {
  it('放對：那座亮起來；放錯：不變，告訴你這張比較像哪一個根因', () => {
    const right = placeCard(data, {}, 1, 'ev-adminkey');
    expect(right.result).toBe('right');
    expect(right.placed).toEqual({ 1: 'ev-adminkey' });
    expect(litCount(data, right.placed)).toBe(1);

    const wrong = placeCard(data, right.placed, 4, 'ev-rootkey');
    expect(wrong).toEqual({ result: 'wrong', placed: right.placed, other: 2 });
  });

  it('放錯的提示優先指向還沒亮的根因；NextChat 沒有對應的根因', () => {
    expect(placeCard(data, { 1: 'ev-adminkey' }, 4, 'ev-norotate').other).toBe(2);
    expect(placeCard(data, {}, 1, 'ev-nextchat')).toMatchObject({ result: 'wrong', other: null });
  });

  it('同一張卡不能放兩座；已經亮的台不再換卡', () => {
    const placed = { 1: 'ev-adminkey' };
    expect(placeCard(data, placed, 2, 'ev-adminkey')).toEqual({ result: 'used', placed, on: 1 });
    expect(placeCard(data, placed, 1, 'ev-gate').result).toBe('lit');
  });

  it('五座都放對才算全部亮起', () => {
    let placed = {};
    for (const [n, id] of Object.entries(SOLUTION)) {
      expect(allLit(data, placed)).toBe(false);
      placed = placeCard(data, placed, Number(n), id).placed;
    }
    expect(litCount(data, placed)).toBe(5);
    expect(allLit(data, placed)).toBe(true);
  });

  it('存檔整理：去掉對不上的、重複的、玩家沒有的卡、不存在的根因', () => {
    const raw = { 1: 'ev-adminkey', 2: 'ev-adminkey', 3: 'ev-report', 4: 'ev-node', 9: 'ev-cleanup', 5: 42 };
    expect(cleanPlaced(data, raw)).toEqual({ 1: 'ev-adminkey', 4: 'ev-node' });
    expect(cleanPlaced(data, raw, ['ev-node'])).toEqual({ 4: 'ev-node' });
    expect(cleanPlaced(data, null)).toEqual({});
    expect(cleanPlaced(data, ['ev-adminkey'])).toEqual({});
  });

  it('存檔整理逐欄略過壞值，卡表只認自有的陣列值', () => {
    const mixed = { 1: 'constructor', 2: 'ev-rootkey', 3: '__proto__', 4: 42, 5: 'toString' };
    expect(cleanPlaced(data, mixed, CHAPTER_CARDS)).toEqual({ 2: 'ev-rootkey' });
    expect(cleanPlaced(data, Object.create({ 2: 'ev-rootkey' }))).toEqual({});
    expect(cardFits({ cards: Object.create({ inherited: [1] }) }, 'inherited', 1)).toBe(false);
    const malformed = { cards: { broken: '1' } };
    expect(cardFits(malformed, 'broken', 1)).toBe(false);
    expect(placeCard(malformed, {}, 1, 'broken')).toMatchObject({ result: 'wrong', other: null });
  });

  it('選卡清單照背包的順序、只列手上有的兩章證據卡', () => {
    expect(pickableCards(content, ['ev-shutdown', 'ev-nextchat', 'ev-rootcause'])).toEqual(['ev-nextchat', 'ev-shutdown']);
    expect(pickableCards(content, cardOrder(content))).toEqual(CHAPTER_CARDS);
  });
});

/** 假的 ctx：有存檔（ext）、對話直接看完、收卡直接收。 */
function fakeCtx(cards = [...CHAPTER_CARDS]) {
  const log = [];
  const ctx = baseCtx({ save: { v: 1, lang: 'zh-TW', scene: 'causes', pos: [320, 300], inspected: [], kind: 'robot', name: '', cards }, sceneId: 'causes' });
  const { game } = ctx;
  Object.assign(game, { cards, visual: { particles: [] }, doorOpen: (obj) => doorOpen(content, game.cards, obj.door) });
  Object.assign(ctx, {
    t: spacedKeyText,
    reduced: () => true,
    persist: (ext) => {
      ctx.setSave({ ...ctx.getSave(), ext: { ...ctx.getSave().ext, ...ext }, inspected: [...game.inspected] });
      log.push('persist');
      return true;
    },
    refreshObjects: () => { ctx.visible = causesFeature.objects(ctx, [...game.scene.objects]); },
    addFloat: () => {},
    showToast: (text) => log.push(`toast ${text}`),
    say: (lines, speaker, then) => { log.push(['say', ...lines]); then?.(); },
    grantCards: (ids, then) => {
      const fresh = ids.filter((id) => !game.cards.includes(id));
      game.cards = [...game.cards, ...fresh];
      then?.(fresh);
    },
    afterRoomCards: (fresh) => log.push(`after ${fresh.join(',')}`),
    dialog: { open: false },
    sheet: { isOpen: false },
  });
  ctx.markInspected = createActions(ctx).markInspected;
  ctx.refreshObjects();
  return { ctx, log, save: ctx.getSave };
}

describe('影響與根因（接上遊戲）', () => {
  it('入口：第二章解完，平台資料庫的門才開，通往 causes；causes 也才解鎖', () => {
    const door = content.scenes.platformdb.objects.find((obj) => obj.id === 'door-impact');
    const before = CHAPTER_CARDS.filter((id) => id !== 'ev-shutdown');
    expect(doorOpen(content, before, door.door)).toBe(false);
    expect(roomUnlocked(content, before, 'causes')).toBe(false);
    expect(doorOpen(content, CHAPTER_CARDS, door.door)).toBe(true);
    expect(roomUnlocked(content, CHAPTER_CARDS, 'causes')).toBe(true);
  });

  it('平台資料庫的門改成程式畫的地墊：沒有 openSprite，causes 不換它的圖', () => {
    const { ctx } = fakeCtx(CHAPTER_CARDS.slice(0, 3));
    const raw = content.scenes.platformdb.objects;
    expect(causesFeature.objects(ctx, raw).find((o) => o.id === 'door-impact')).toMatchObject({ sprite: 'none', mark: 'mat' });
    ctx.game.cards = CHAPTER_CARDS;
    expect(causesFeature.objects(ctx, raw).find((o) => o.id === 'door-impact')).toMatchObject({ sprite: 'none', mark: 'mat' });
  });

  it('放錯給提示、不扣分；放對亮起來，存進 ext.causes', () => {
    const { ctx, log, save } = fakeCtx();
    tryPlace(ctx, 4, 'ev-rootkey');
    const said = log.find((entry) => Array.isArray(entry));
    expect(said[1]).toMatch(/^causes\.wrong /);
    expect(said[2]).toMatch(/^causes\.otherHint /);
    expect(said.at(-1)).toContain('causes.noPenalty');
    expect(save().ext?.causes?.placed ?? {}).toEqual({});

    tryPlace(ctx, 4, 'ev-aug-alarm');
    expect(save().ext.causes.placed).toEqual({ 4: 'ev-aug-alarm' });
    expect(ctx.visible.find((o) => o.pedestal === 4)).toMatchObject({ lit: true, done: false });
    expect(ctx.visible.find((o) => o.pedestal === 1)).toMatchObject({ lit: false, done: true });
  });

  it('五座都亮：揭曉兩個可以避免的錯誤，拿到根因卡，往換你防守的門打開', () => {
    const { ctx, log, save } = fakeCtx();
    const exit = content.scenes.causes.objects.find((o) => o.door?.to === 'defend');
    expect(ctx.game.doorOpen(exit)).toBe(false);
    for (const [n, id] of Object.entries(SOLUTION)) tryPlace(ctx, Number(n), id);
    expect(allLit(data, save().ext.causes.placed)).toBe(true);
    expect(save().inspected).toContain('causes/revealed');
    expect(log.filter((entry) => entry === 'persist')).toHaveLength(1);
    const lines = log.filter(Array.isArray).flat();
    expect(lines).toContain('causes.allLit1');
    expect(lines).toContain('causes.avoid1');
    expect(ctx.game.cards).toContain('ev-rootcause');
    expect(roomSolved(content, ctx.game.cards, 'causes')).toBe(true);
    expect(ctx.game.doorOpen(exit)).toBe(true);
    expect(ctx.game.inspected.has('causes/revealed')).toBe(true);
    expect(roomUnlocked(content, ctx.game.cards, 'defend')).toBe(true);
  });

  it('鎖著的門說還差幾座；存檔讀回來還是亮著（ext 轉 JSON 再讀）', () => {
    const { ctx, log, save } = fakeCtx();
    tryPlace(ctx, 1, 'ev-adminkey');
    const exit = ctx.visible.find((o) => o.door?.to === 'defend');
    expect(causesFeature.onInteract(ctx, exit)).toBe(true);
    expect(log.filter(Array.isArray).at(-1)[1]).toBe('causes.lockedDoor {"n":1}');
    const back = parseSave(serializeSave(save()), content);
    expect(cleanPlaced(data, back.ext.causes.placed, back.cards)).toEqual({ 1: 'ev-adminkey' });
  });
});
