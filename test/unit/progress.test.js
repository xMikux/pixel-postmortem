import { describe, expect, it } from 'vitest';
import {
  addCard, cardOrder, chapters, cleanName, doorOpen, DRAGON_KIND, isDragonName, KINDS, playerKind, roomSolved,
  roomUnlocked,
} from '../../public/js/game/progress.js';
import { enterDoor } from '../../public/js/engine/world.js';

import { content } from '../helpers/content.js';
const ORDER = ['services', 'cache', 'mgmt', 'cluster', 'proddb', 'interlude', 'octgate', 'octcluster', 'platformdb', 'causes', 'defend'];

/** 依序解到第 n 間房間（不含）為止，拿到的卡。 */
function cardsThrough(n) {
  return content.flow.slice(0, n).flatMap((entry) => entry.cards);
}

describe('章節解鎖順序', () => {
  it('flow 依序是第一章五間、間奏、第二章三間、事後兩間（影響與根因、換你防守）', () => {
    expect(content.flow.map((entry) => entry.room)).toEqual(ORDER);
    expect(chapters(content).map((group) => [group.id, group.rooms.length])).toEqual([['ch1', 5], ['interlude', 1], ['ch2', 3], ['review', 2]]);
  });

  it('一開始只有大廳和使用者的服務能進', () => {
    expect(roomUnlocked(content, [], 'lobby')).toBe(true);
    expect(roomUnlocked(content, [], 'services')).toBe(true);
    for (const room of ORDER.slice(1)) expect(roomUnlocked(content, [], room), room).toBe(false);
  });

  it('每解完一間才開下一間，解過的一直開著', () => {
    for (let i = 1; i < ORDER.length; i++) {
      const cards = cardsThrough(i);
      for (let j = 0; j < ORDER.length; j++) {
        expect(roomUnlocked(content, cards, ORDER[j]), `${i} 間解完時 ${ORDER[j]}`).toBe(j <= i);
      }
    }
  });

  it('房間要收齊所有證據卡才算解完（後巷四張、九區域三張）', () => {
    expect(roomSolved(content, ['ev-report', 'ev-norotate', 'ev-parcel'], 'interlude')).toBe(false);
    expect(roomSolved(content, ['ev-report', 'ev-norotate', 'ev-parcel', 'ev-oct14'], 'interlude')).toBe(true);
    expect(roomSolved(content, ['ev-regions', 'ev-secrets'], 'octcluster')).toBe(false);
    expect(roomSolved(content, [], 'lobby')).toBe(true);
  });

  it('往前的門要前一間解完才開；回去的門一直開著', () => {
    for (const [i, room] of ORDER.entries()) {
      const scene = content.scenes[room];
      const forward = scene.objects.find((obj) => obj.door?.requires === room);
      const back = scene.objects.find((obj) => obj.door && !obj.door.requires && !obj.door.soon);
      expect(back, `${room} 沒有回去的門`).toBeTruthy();
      expect(doorOpen(content, [], back.door)).toBe(true);
      if (i < ORDER.length - 1) {
        expect(forward?.door.to, `${room} 往前的門`).toBe(ORDER[i + 1]);
        expect(doorOpen(content, cardsThrough(i), forward.door)).toBe(false);
        expect(doorOpen(content, cardsThrough(i + 1), forward.door)).toBe(true);
        expect(enterDoor(forward, content)?.scene).toBe(ORDER[i + 1]);
      }
    }
  });

  it('平台資料庫的「往影響與根因」：第二章解完才開，通往 causes，是程式畫的地墊（Task FX5）', () => {
    const door = content.scenes.platformdb.objects.find((obj) => obj.id === 'door-impact');
    expect(door.door.soon).toBeUndefined();
    expect(door.door.to).toBe('causes');
    expect([door.sprite, door.mark, door.openSprite]).toEqual(['none', 'mat', undefined]);
    expect(doorOpen(content, cardsThrough(ORDER.indexOf('platformdb')), door.door)).toBe(false);
    expect(doorOpen(content, cardsThrough(ORDER.indexOf('platformdb') + 1), door.door)).toBe(true);
  });
});

describe('證據卡收集', () => {
  it('一共 18 張（兩章 16 張＋根因、事後各一張），依章節順序排', () => {
    const order = cardOrder(content);
    expect(order).toHaveLength(18);
    expect(new Set(order).size).toBe(18);
    expect(order[0]).toBe('ev-nextchat');
    expect(order.at(-3)).toBe('ev-shutdown');
    expect(order.slice(-2)).toEqual(['ev-rootcause', 'ev-afterfix']);
  });

  it('收卡：新的加進去，重複的與不認得的不收', () => {
    const first = addCard(content, [], 'ev-nextchat');
    expect(first).toEqual({ cards: ['ev-nextchat'], added: true });
    expect(addCard(content, first.cards, 'ev-nextchat').added).toBe(false);
    expect(addCard(content, first.cards, 'ev-made-up').added).toBe(false);
  });
});

describe('角色與暱稱', () => {
  it('12 種角色', () => {
    expect(KINDS).toHaveLength(12);
    expect(KINDS).not.toContain(DRAGON_KIND);
  });

  it('暱稱 Efina：不分大小寫、去掉前後空白都會變成龍', () => {
    for (const name of ['Efina', 'efina', 'EFINA', '  Efina  ', '\tefINa\n']) {
      expect(isDragonName(name), JSON.stringify(name)).toBe(true);
      expect(playerKind({ kind: 'cookie', name })).toBe(DRAGON_KIND);
    }
  });

  it('其他名字不觸發', () => {
    for (const name of ['', 'Efin', 'Efinaa', 'E fina', 'Efina2', 'xEfina', '艾菲娜', null, undefined, 42]) {
      expect(isDragonName(name), String(name)).toBe(false);
    }
    expect(playerKind({ kind: 'cookie', name: 'Alex' })).toBe('cookie');
    expect(playerKind({ kind: 'dragon', name: '' })).toBe('robot'); // 龍不能用選的
    expect(playerKind({})).toBe('robot');
  });

  it('暱稱整理：去空白、控制字元，最多 12 個字', () => {
    expect(cleanName('  小明  ')).toBe('小明');
    expect(cleanName('a\u0000b')).toBe('ab');
    expect(cleanName('一二三四五六七八九十十一十二')).toHaveLength(12);
    expect(cleanName(undefined)).toBe('');
  });
});
