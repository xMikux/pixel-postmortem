// 地圖面板要列的房間（panels.js 的 mapGroups）與整合時拿掉的舊字（Task I2）。
import { describe, expect, it } from 'vitest';
import { content, dicts } from '../helpers/content.js';
import { lookup } from '../../public/js/engine/i18n.js';
import { EPILOGUE, mapGroups, offFlowUnlocked } from '../../public/js/ui/panels.js';

const allCards = Object.keys(content.cards);
const flowCards = (/** @type {string} */ upTo) => {
  const index = content.flow.findIndex((entry) => entry.room === upTo);
  return content.flow.slice(0, index + 1).flatMap((entry) => entry.cards);
};
const rooms = (/** @type {any[]} */ groups) => groups.flatMap((g) => g.rooms);
const room = (/** @type {any[]} */ groups, /** @type {string} */ id) => rooms(groups).find((r) => r.id === id);

describe('地圖：列出全部房間', () => {
  it('每個有門通得到的場景都在地圖上，各出現一次', () => {
    const ids = rooms(mapGroups(content, [], 'lobby')).map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ['lobby', ...content.flow.map((e) => e.room), 'causes', 'defend', 'plaza', 'sanctum']) expect(ids).toContain(id);
    expect(ids).not.toContain('next');
  });

  it('不在 flow 的祭典廣場排在最後一組（尾聲）', () => {
    const groups = mapGroups(content, [], 'lobby');
    expect(groups.at(-1).id).toBe(EPILOGUE);
    expect(groups.at(-1).rooms.map((r) => r.id)).toEqual(['plaza', 'sanctum']);
    expect(groups[0].id).toBe('prologue');
  });

  it('一開始只有大廳與第一間解開；後面的房間（含 causes、defend、plaza）鎖著', () => {
    const groups = mapGroups(content, [], 'lobby');
    expect(room(groups, 'lobby').unlocked).toBe(true);
    expect(room(groups, 'lobby').here).toBe(true);
    expect(room(groups, content.flow[0].room).unlocked).toBe(true);
    for (const id of ['causes', 'defend', 'plaza', 'sanctum']) expect(room(groups, id).unlocked).toBe(false);
  });

  it('祭典廣場在換你防守解完後才解開（跟 defend 的門一樣）', () => {
    expect(offFlowUnlocked(content, flowCards('causes'), 'plaza')).toBe(false);
    expect(offFlowUnlocked(content, flowCards('defend'), 'plaza')).toBe(true);
    expect(offFlowUnlocked(content, flowCards('causes'), 'sanctum')).toBe(false);
    expect(offFlowUnlocked(content, flowCards('defend'), 'sanctum')).toBe(true);
    const groups = mapGroups(content, allCards, 'plaza');
    expect(room(groups, 'plaza')).toEqual({ id: 'plaza', unlocked: true, solved: false, here: true });
    expect(room(groups, 'defend').solved).toBe(true);
  });

  it('每一組的標題兩個語言都有字', () => {
    for (const group of mapGroups(content, [], 'lobby')) {
      for (const lang of ['zh-TW', 'en']) expect(lookup(dicts[lang], `ui.chapter.${group.id}`), `${lang} ui.chapter.${group.id}`).toBeTypeOf('string');
    }
  });
});

describe('過時的字拿掉了、選單的字都在', () => {
  it('沒有「之後：影響與根因（下一版）」與沒人用的 doorImpact.l1', () => {
    for (const lang of ['zh-TW', 'en']) {
      expect(lookup(dicts[lang], 'ui.nextRoom')).toBeUndefined();
      expect(lookup(dicts[lang], 'ui.chapter.next')).toBeUndefined();
      expect(lookup(dicts[lang], 'obj.doorImpact.l1')).toBeUndefined();
      expect(lookup(dicts[lang], 'obj.doorImpact.label')).toBeTypeOf('string');
    }
  });

  it('選單與設定用到的字兩個語言都有', () => {
    const keys = ['ui.menu', 'ui.settings', 'ui.toTitle', 'ui.backToMenu', 'ui.menuSaved', 'ach.title', 'fx.label', 'fx.noteAuto', 'fx.noteReduced',
      ...['auto', 'off', 'low', 'std', 'high'].map((c) => `fx.choice.${c}`), ...['off', 'low', 'std', 'high'].map((c) => `fx.note.${c}`)];
    for (const lang of ['zh-TW', 'en']) for (const key of keys) expect(lookup(dicts[lang], key), `${lang} ${key}`).toBeTypeOf('string');
  });
});
