// 內容文字與小地方（影響告示分工、沒蓋完的牆、台詞、地圖、練習掃描區）。
import { describe, expect, it } from 'vitest';
import { content, dicts } from '../helpers/content.js';
import { flagsFromV1 } from '../helpers/old-save.js';
import { lookup } from '../../public/js/engine/i18n.js';
import { IMPACT_SMALL, IMPACT_UNDISCLOSED } from '../../public/js/game/features/causes.js';
import { EPILOGUE, mapGroups, roomVisited } from '../../public/js/ui/panels.js';
import { grayImage } from '../../public/js/engine/render.js';
import visits, { visitedKey } from '../../public/js/game/features/visits.js';
import features from '../../public/js/game/features/index.js';

const LANGS = ['zh-TW', 'en'];
const allCards = Object.keys(content.cards);
const obj = (/** @type {string} */ scene, /** @type {string} */ id) => content.scenes[scene].objects.find((/** @type {any} */ o) => o.id === id);
const rooms = (/** @type {any[]} */ groups) => groups.flatMap((g) => g.rooms);
const room = (/** @type {any[]} */ groups, /** @type {string} */ id) => rooms(groups).find((r) => r.id === id);

describe('R7：影響與根因的兩塊告示分工', () => {
  const big = (/** @type {string} */ lang) => {
    const c = dicts[lang].causes.impactBig;
    return [1, 2, 3].flatMap((i) => [c[`n${i}`], c[`l${i}`]]).concat(IMPACT_SMALL.map((i) => c[`s${i}`])).join('\n');
  };
  const list = (/** @type {string} */ lang) => IMPACT_UNDISCLOSED.map((i) => dicts[lang].causes.impactList[`i${i}`]).join('\n');

  it('兩塊用到的字兩個語言都有，條數跟程式一樣', () => {
    for (const lang of LANGS) {
      for (const i of IMPACT_SMALL) expect(lookup(dicts[lang], `causes.impactBig.s${i}`), `${lang} s${i}`).toBeTypeOf('string');
      for (const i of IMPACT_UNDISCLOSED) expect(lookup(dicts[lang], `causes.impactList.i${i}`), `${lang} i${i}`).toBeTypeOf('string');
      expect(Object.keys(dicts[lang].causes.impactBig).filter((k) => /^s\d+$/.test(k))).toHaveLength(IMPACT_SMALL.length);
      expect(Object.keys(dicts[lang].causes.impactList).filter((k) => /^i\d+$/.test(k))).toHaveLength(IMPACT_UNDISCLOSED.length);
    }
  });

  it('原版的九件事一件都沒丟，而且只出現在其中一塊（不重複）', () => {
    // [繁中片段, 英文片段, 該放哪一塊]
    const facts = [
      ['3,218,965', '3,218,965', 'big'],
      ['321,810', '321,810', 'big'],
      ['10 月 17 日', 'October 17', 'big'],
      ['101 台 GCP', '101 GCP', 'big'],
      ['約 4 小時', 'about 4 hours', 'big'],
      ['個資法第 12 條', 'Article 12', 'big'],
      ['八月的外洩數量', 'leaked in August', 'list'],
      ['損失總額', 'Total losses', 'list'],
      ['勒索', 'Ransom', 'list'],
    ];
    for (const [zh, en, where] of facts) {
      for (const [lang, text] of /** @type {const} */ ([['zh-TW', zh], ['en', en]])) {
        const inBig = big(lang).includes(text);
        const inList = list(lang).includes(text);
        expect(inBig, `${lang} ${text} 在左邊`).toBe(where === 'big');
        expect(inList, `${lang} ${text} 在右邊`).toBe(where === 'list');
      }
    }
  });

  it('右邊每一條都是「官方沒公布／沒提到」', () => {
    for (const i of IMPACT_UNDISCLOSED) {
      expect(dicts['zh-TW'].causes.impactList[`i${i}`]).toMatch(/沒有公布|沒有提到/);
      expect(dicts.en.causes.impactList[`i${i}`]).toMatch(/never published|not disclosed|not mentioned/);
    }
    expect(dicts['zh-TW'].causes.impactList.title).toBe('官方沒公布的');
  });
});

describe('R8：換你防守的三道沒蓋完的牆', () => {
  const walls = ['wall-98', 'wall-83', 'wall-147'];

  it('還在換你防守，名字寫明是 12/8 那天的', () => {
    for (const id of walls) {
      const wall = obj('defend', id);
      expect(wall, id).toBeTruthy();
      expect(lookup(dicts['zh-TW'], wall.label)).toBe('12/8 那天沒蓋完的牆');
      expect(lookup(dicts.en, wall.label)).toContain('Dec 8');
    }
  });

  it('外觀跟六道防線不同：灰階＋半透明（繪圖選項，不是新圖）', () => {
    for (const id of walls) {
      const wall = obj('defend', id);
      expect(wall.sprite).toBe('wall-unfinished');
      expect(wall.gray).toBe(true);
      expect(wall.alpha).toBeGreaterThan(0.3);
      expect(wall.alpha).toBeLessThan(1);
    }
    for (const o of content.scenes.defend.objects.filter((/** @type {any} */ o) => o.measure)) {
      expect(o.gray, o.id).toBeUndefined();
      expect(o.alpha, o.id).toBeUndefined();
    }
  });

  it('資料庫入口有標籤（兩個語言）', () => {
    const db = obj('defend', 'db-entry');
    expect(db.label).toBe('scene.defend.db.label');
    for (const lang of LANGS) expect(lookup(dicts[lang], db.label)).toBeTypeOf('string');
  });

  it('grayImage 在沒有 DOM 的地方回傳原圖', () => {
    const img = { width: 2, height: 2 };
    expect(grayImage(img)).toBe(img);
    expect(grayImage(null)).toBe(null);
  });
});

describe('R15：堆高機、路由器、機櫃的台詞', () => {
  it('堆高機只說堆高機的事；房間說明搬到使用者的服務的進場', () => {
    expect(obj('services', 'forklift').lines).toEqual(['obj.forklift.l1']);
    for (const lang of LANGS) expect(lookup(dicts[lang], 'obj.forklift.l2')).toBeUndefined();
    expect(content.scenes.services.enterLines).toEqual(['scene.services.enter1']);
    expect(lookup(dicts['zh-TW'], 'scene.services.enter1')).toBe('這裡跑著大家部署的服務。調查就從這裡開始。');
    expect(lookup(dicts.en, 'scene.services.enter1')).toBeTypeOf('string');
  });

  it('路由器、機櫃不再在重播前就說「沒有金鑰」', () => {
    for (const id of ['router', 'rack']) {
      const o = obj('cache', id);
      for (const key of o.lines) {
        expect(lookup(dicts['zh-TW'], key)).not.toMatch(/金鑰|嗶/);
        expect(lookup(dicts.en, key)).not.toMatch(/key|Beep/i);
      }
    }
  });
});

describe('R21：地圖的尾聲', () => {
  const plazaCards = allCards;

  it('祭典廣場沒去過時沒有「已解開」；去過（新旗標或舊存檔的進場旗標）就有', () => {
    expect(room(mapGroups(content, plazaCards, 'lobby'), 'plaza').solved).toBe(false);
    expect(room(mapGroups(content, plazaCards, 'lobby', [visitedKey('plaza')]), 'plaza').solved).toBe(true);
    expect(room(mapGroups(content, plazaCards, 'lobby', flagsFromV1(['plaza/__enter'])), 'plaza').solved).toBe(true); // 舊存檔經過轉換步驟（Task RF12）
  });

  it('開發者的小房間沒進過不出現在地圖上（不爆雷）', () => {
    const ids = rooms(mapGroups(content, plazaCards, 'plaza', ['devroom/door-open', 'devroom/door-found', 'devroom/door-hint'])).map((r) => r.id);
    expect(ids).not.toContain('devroom');
  });

  it('進過小房間之後列在尾聲、可以直接過去、標「已解開」', () => {
    for (const flags of [[visitedKey('devroom')], flagsFromV1(['devroom/entered'])]) {
      const groups = mapGroups(content, plazaCards, 'lobby', flags);
      const epilogue = groups.find((g) => g.id === EPILOGUE);
      expect(epilogue?.rooms.map((r) => r.id)).toEqual(['plaza', 'sanctum', 'devroom']);
      expect(room(groups, 'devroom')).toMatchObject({ unlocked: true, solved: true, here: false });
    }
  });

  it('大廳（起點）不會被標成已解開', () => {
    expect(room(mapGroups(content, [], 'services', [visitedKey('lobby')]), 'lobby').solved).toBe(false);
  });

  it('roomVisited：現在就在那一間也算', () => {
    expect(roomVisited([], 'plaza', 'plaza')).toBe(true);
    expect(roomVisited([], 'plaza', 'lobby')).toBe(false);
  });

  it('visits 模組：第一次進場景記旗標並存檔，之後不重複存', () => {
    const inspected = new Set();
    let saved = 0;
    const ctx = { game: { inspected }, persist: () => { saved += 1; } };
    visits.onEnterScene(ctx, { sceneId: 'plaza' });
    visits.onEnterScene(ctx, { sceneId: 'plaza' });
    expect([...inspected]).toEqual(['visited/plaza']);
    expect(saved).toBe(1);
    expect(features).toContain(visits);
  });
});

describe('FX16 意見：導覽員與練習掃描區', () => {
  it('導覽員的練習掃描區邀請挪到最後（操作說明之後）', () => {
    const lines = obj('lobby', 'guide').lines;
    expect(lines.at(-1)).toBe('obj.guide.z4b');
    expect(lines.indexOf('obj.guide.l2')).toBeLessThan(lines.indexOf('obj.guide.z4b'));
    expect(lines.indexOf('obj.guide.z4')).toBe(lines.indexOf('obj.guide.z5') - 1);
  });

  it('第一次觸發的提示多一句「這是練習，不會影響進度」', () => {
    expect(lookup(dicts['zh-TW'], 'lobbyscan.start')).toContain('這是練習，不會影響進度');
    expect(lookup(dicts.en, 'lobbyscan.start')).toMatch(/practice/i);
  });
});
