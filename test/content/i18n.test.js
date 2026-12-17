// @ts-check
import { describe, expect, it } from 'vitest';
import { createI18n, format, isLang, loadDicts, lookup } from '../../public/js/engine/i18n.js';

const dicts = {
  'zh-TW': { ui: { start: '開始', only: '只有中文', greet: '你好，{name}' }, scene: { lobby: { name: '公網大廳' } } },
  en: { ui: { start: 'Start', greet: 'Hi, {name}' }, scene: { lobby: {} } },
};

describe('i18n', () => {
  it('照目前的語言找字', () => {
    const i18n = createI18n(dicts, 'en');
    expect(i18n.t('ui.start')).toBe('Start');
    expect(i18n.setLang('zh-TW')).toBe('zh-TW');
    expect(i18n.t('ui.start')).toBe('開始');
  });

  it('英文缺字時退回繁中', () => {
    const i18n = createI18n(dicts, 'en');
    expect(i18n.t('ui.only')).toBe('只有中文');
    expect(i18n.t('scene.lobby.name')).toBe('公網大廳');
    expect(i18n.has('ui.only')).toBe(false);
  });

  it('兩邊都沒有就顯示鍵名，方便找出漏掉的字', () => {
    expect(createI18n(dicts, 'en').t('ui.missing')).toBe('ui.missing');
  });

  it('攤平後沿用路徑規則，空字串有翻譯，非字串仍可退回繁中', () => {
    const languages = {
      'zh-TW': { empty: '空', label: '字牌', group: { name: '名稱' }, n: '數量' },
      en: { empty: '', label: {}, group: 'Group', n: 0, list: ['one'], 'a.b': 'unreachable' },
    };
    const i18n = createI18n(languages, 'en');
    for (const lang of /** @type {const} */ (['en', 'zh-TW', 'en'])) {
      i18n.setLang(lang);
      for (const key of ['empty', 'label', 'group', 'group.name', 'n', 'list.0', 'a.b', 'missing']) {
        const own = lookup(languages[lang], key);
        expect(i18n.t(key)).toBe(own ?? lookup(languages['zh-TW'], key) ?? key);
        expect(i18n.has(key)).toBe(own !== undefined);
      }
    }
  });

  it('缺少預設字典時照樣可查英文，兩本都缺時退回鍵名', () => {
    const english = createI18n({ en: dicts.en }, 'en');
    expect(english.t('ui.start')).toBe('Start');
    expect(english.t('ui.only')).toBe('ui.only');
    expect(english.setLang('zh-TW')).toBe('en');
    const missing = createI18n({}, 'en');
    expect(missing.lang).toBe('zh-TW');
    expect(missing.t('ui.start')).toBe('ui.start');
    expect(missing.has('ui.start')).toBe(false);
  });

  it('每次查詢才替換佔位字，退回繁中或鍵名也一樣', () => {
    const template = '{n} {n:item|items} {name} {unknown}';
    const { t } = createI18n({ en: { a: template }, 'zh-TW': { b: template } }, 'en');
    for (const key of ['a', 'b', template]) {
      expect(t(key)).toBe(template);
      expect(t(key, { n: '1', name: 'Ada' })).toBe('1 item Ada {unknown}');
      expect(t(key, { n: 0, name: 'Bob' })).toBe('0 items Bob {unknown}');
      expect(t(key, { name: 'C' })).toBe('{n} {n:item|items} C {unknown}');
    }
  });

  it('路徑指到物件或穿過字串時不算找到', () => {
    expect(lookup(dicts['zh-TW'], 'scene.lobby')).toBeUndefined();
    expect(lookup(dicts['zh-TW'], 'ui.start.x')).toBeUndefined();
    expect(lookup(undefined, 'ui.start')).toBeUndefined();
  });

  it('不認得的語言、或那個語言的字典沒載到，都用繁中', () => {
    expect(createI18n(dicts, 'fr').lang).toBe('zh-TW');
    expect(createI18n({ 'zh-TW': dicts['zh-TW'] }, 'en').lang).toBe('zh-TW');
    const i18n = createI18n(dicts, 'en');
    expect(i18n.setLang('fr')).toBe('en');
    expect(isLang('en')).toBe(true);
    expect(isLang('ja')).toBe(false);
  });

  it('佔位字', () => {
    expect(createI18n(dicts, 'en').t('ui.greet', { name: 'Ada' })).toBe('Hi, Ada');
    expect(format('{a} {b}', { a: 1 })).toBe('1 {b}');
  });

  it('某個語言的檔案載不到時略過', async () => {
    const fetcher = async (/** @type {string} */ url) => {
      if (url.endsWith('en.json')) throw new Error('offline');
      return { ok: true, json: async () => dicts['zh-TW'] };
    };
    const loaded = await loadDicts('/content/i18n/', /** @type {any} */ (fetcher));
    expect(Object.keys(loaded)).toEqual(['zh-TW']);
  });
});
