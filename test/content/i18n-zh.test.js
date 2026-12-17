// 繁中字典的檢查：套用中文校對之後（名詞統一、鍵與佔位字跟英文一致、清掉的東西真的清掉）、數量寫法統一（敘事十以內用中文數字）。
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import { dictionaryPaths } from '../../public/js/game/content.js';
import { achBody } from '../../public/js/game/features/achievements.js';
import { dicts, index, readJson } from '../helpers/content.js';

/** 攤平成 { 'a.b.c': 字串 }。 */
function flat(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object') flat(v, key, out);
    else out[key] = v;
  }
  return out;
}
const load = (path) => flat(readJson(`content/${path}`));
const zhAll = flat(dicts['zh-TW']);
const enAll = flat(dicts.en);
const vars = (s) => [...new Set(String(s).match(/\{\w+\}/g) ?? [])].sort();

describe('繁中字典：字典的形狀', () => {
  it('每個 zh-TW 檔都讀得到，對應的英文檔鍵一樣', () => {
    const enFiles = dictionaryPaths(index, 'en');
    for (const [i, path] of dictionaryPaths(index, 'zh-TW').entries()) {
      expect(Object.keys(load(enFiles[i])).sort(), path).toEqual(Object.keys(load(path)).sort());
    }
  });

  it('佔位字兩個語言一樣（幕後花絮的件數例外：繁中改用 {total}，英文下一輪校對再改）', () => {
    const except = new Set(['devroom.ui.date']); // ui.date：英文用月份縮寫 {mon}，本來就不同
    for (const key of Object.keys(zhAll)) {
      if (except.has(key)) continue;
      expect(vars(zhAll[key]), key).toEqual(vars(enAll[key]));
    }
  });
});

describe('繁中字典：名詞統一', () => {
  const banned = [
    ['告警', '警示'], ['沒有效期', '沒有到期日'], ['長期保留', '長期有效'], ['最小權限', '最低權限'],
    ['私網', '私有網路'], ['告示板', '告示牌'], ['上台那天', '12/8 那天'], ['屏', '頁'], ['子代理', 'subagent'],
    ['以小龍的', '變成小龍時'], ['九個區域', '9 個區域'], ['／{total}', ' / {total}'], ['200／200', '200 / 200'],
    ['下午 4:01', '16:01'], ['下午 2:24', '14:24'], ['Lieat', 'LiEat'], ['不會帶著', '不會戴著'],
  ];
  it.each(banned)('繁中沒有「%s」（改成「%s」）', (word) => {
    const hits = Object.entries(zhAll).filter(([, v]) => String(v).includes(word)).map(([k]) => k);
    expect(hits).toEqual([]);
  });

  it('十月的「內部網路」只留在證據卡一次；八月的跨專案連線叫私有網路', () => {
    const hits = Object.entries(zhAll).filter(([, v]) => String(v).includes('內部網路')).map(([k]) => k);
    expect(hits).toEqual(['card.node.body']);
    expect(zhAll['card.adminkey.body']).toContain('跨專案的私有網路連線');
  });

  it('scope 第一次出現（快取重播的結尾）有說明', () => {
    expect(zhAll['replay.cache.outro1']).toContain('scope（權限範圍）');
  });
});

describe('繁中字典：清理', () => {
  it('devroom.ach.* 沒在用，兩個語言都刪掉；資料改指 achievements 的鍵', () => {
    for (const lang of ['zh-TW', 'en']) expect(Object.keys(load(`rooms/devroom/${lang}.json`)).filter((k) => k.startsWith('devroom.ach.'))).toEqual([]);
    const room = readJson('content/rooms/devroom/devroom.json').devroom;
    expect(room.achievements.map((a) => [a.title, a.body])).toEqual([
      ['ach.devroomAll.title', 'ach.devroomAll.body'],
      ['ach.devroomSpot.title', 'ach.devroomSpot.body'],
    ]);
  });

  it('efina-bust 從資料拿掉，圖搬到 art/raw3（保留檔案）', () => {
    const room = readJson('content/rooms/devroom/devroom.json').devroom;
    expect(room.images).not.toHaveProperty('efina-bust');
    for (const extra of room.extras ?? []) expect(extra).not.toHaveProperty('bust');
    expect(existsSync(new URL('../../public/assets/devroom/efina/bust.png', import.meta.url))).toBe(false);
    // 公開 repo 沒有 art/（原稿存在私有 repo）：有 art/ 時才檢查原稿還在
    if (existsSync(new URL('../../art/', import.meta.url))) {
      expect(existsSync(new URL('../../art/raw3/efina-c3a5218a/bust.png', import.meta.url))).toBe(true);
    }
  });

  it('幕後花絮的說明由程式帶入件數', () => {
    const zh = createI18n(dicts, 'zh-TW');
    expect(zhAll['ach.devroomAll.body']).toContain('{total}');
    expect(zh.t('ach.devroomAll.body', { n: 3, total: 14 })).toBe('在開發者的小房間裡，把 14 件東西都看過一遍。');
    // 成就面板顯示的說明：件數從模組宣告的進度帶入
    const features = { list: [{ id: 'test', achievementPanel: { progress: { 'devroom-all': () => ({ n: 3, total: 14 }) } } }] };
    expect(achBody(/** @type {any} */ ({ t: zh.t, features }), { id: 'devroom-all', body: 'ach.devroomAll.body' })).toBe('在開發者的小房間裡，把 14 件東西都看過一遍。');
  });
});

describe('PZ-num：繁中數量寫法統一（敘事十以內用中文數字）、刪掉沒用的 rev* key', () => {
  const zh = zhAll;
  const en = enAll;
  it('devroom.making.rev{Hours,Human,Tasks,Commits} 中英都刪掉了', () => {
    for (const k of ['revHours', 'revHuman', 'revTasks', 'revCommits']) {
      expect(zh[`devroom.making.${k}`], k).toBeUndefined();
      expect(en[`devroom.making.${k}`], k).toBeUndefined();
    }
  });

  it('zh-TW 與 en 的 key 集合一致', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort());
  });

  it('敘事裡「1～10＋量詞」不用阿拉伯數字（統計、{n}、場景專名「9 個區域」、{n} / 3 除外）', () => {
    const re = /(?<![\d,.:/×{-])(?<!第 )([1-9]|10)\s*(個|道|步|塊|座|張|條|種|位|件|項|家|隻|枚|顆|句|頁|筆|格|場|間|盤)/g;
    // 9 個區域＝場景專名；前 10 名／第 10 個＝名次；42 人裡的 1 人／各只有 1 個人找到＝12/8 統計
    const allowed = [/9 個區域/, /第 10 個插槽/, /前 10 名/, /1 人/, /1 個人/, /(?<![\d])10 件/];
    const bad = [];
    for (const [key, text] of Object.entries(zh)) {
      let s = String(text);
      for (const a of allowed) s = s.replace(new RegExp(a.source, 'g'), '');
      if (re.test(s)) bad.push(`${key}: ${text}`);
      re.lastIndex = 0;
    }
    expect(bad).toEqual([]);
  });

  it('改過的句子是新寫法', () => {
    expect(zh['ach.devroomFed.body']).toContain('四個小謊言');
    expect(zh['devroom.page.ef03.caption']).toContain('四隻');
    expect(zh['devroom.tl.twelve.body']).toBe('新角色八種全上，變成 12 種；另外五種落選。城下町先不換。');
    expect(zh['devroom.exhibit.frame.backCaption']).toContain('試畫完 3 分鐘');
    expect(zh['feats.alleyAll.body']).toContain('後巷的八個彩蛋');
  });
});
