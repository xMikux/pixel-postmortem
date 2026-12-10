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
    const fetcher = async (url) => {
      if (url.endsWith('en.json')) throw new Error('offline');
      return { ok: true, json: async () => dicts['zh-TW'] };
    };
    const loaded = await loadDicts('/content/i18n/', /** @type {any} */ (fetcher));
    expect(Object.keys(loaded)).toEqual(['zh-TW']);
  });
});
