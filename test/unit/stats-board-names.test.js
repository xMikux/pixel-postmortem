// 開發者房間的即時統計看板：字典裡每個事件都有中英名稱（跟 analytics.json 的事件清單一致）、面板的文案、統計螢幕這件物件。
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { paintStatsArt, STATS_ART, STATS_ART_SIZE } from '../../public/js/game/features/devroom/stats-art.js';
import { createI18n } from '../../public/js/engine/i18n.js';
import { content, dicts, readJson } from '../helpers/content.js';

const known = Object.keys(readJson('content/shared/data/analytics.json').analytics.events);

describe('事件的顯示名稱', () => {
  const zh = createI18n(dicts, 'zh-TW');
  const en = createI18n(dicts, 'en');
  const names = (lang) => dicts[lang].devroom.stats.event;

  it('開發者房間字典的事件名稱，跟 analytics.json 的事件清單完全一樣（新增事件沒補名稱會失敗）', () => {
    expect(known).toHaveLength(25);
    expect(Object.keys(names('zh-TW')).sort()).toEqual([...known].sort());
    expect(Object.keys(names('en')).sort()).toEqual([...known].sort());
    for (const name of known) {
      expect(zh.t(`devroom.stats.event.${name}`), name).not.toBe(`devroom.stats.event.${name}`);
      expect(en.t(`devroom.stats.event.${name}`), name).not.toMatch(/[一-鿿]/);
    }
  });

  it('清單裡每個事件都真的有程式送出（analytics.js 或 ctx.track 的呼叫）', () => {
    /** @param {string} dir @returns {string[]} */
    const files = (dir) => readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? files(p) : p.endsWith('.js') ? [p] : [];
    });
    // 看板自己的檔不算（裡面有自動量測的名字），只看真的送事件的呼叫
    const code = files('public/js').filter((f) => !/stats-board\.js$|devroom[\\/]stats/.test(f)).map((f) => readFileSync(f, 'utf8')).join('\n');
    for (const name of known) {
      expect(code, name).toMatch(new RegExp(`(\\btrack\\??\\.?\\(|\\bemit\\(|event === )'${name}'`));
    }
  });

  it('次數寫成「N 次」（不是「N 人」）；英文單複數', () => {
    expect(zh.t('devroom.stats.times', { n: 3 })).toBe('3 次');
    expect(zh.t('devroom.stats.times', { n: 3 })).not.toMatch(/人/);
    expect(en.t('devroom.stats.times', { n: 1 })).toBe('1 time');
    expect(en.t('devroom.stats.times', { n: 2 })).toBe('2 times');
  });

  it('標題寫「近 30 天」，不寫累計；說明不寫延遲幾分鐘、不暗示數字一定準', () => {
    expect(zh.t('devroom.stats.title')).toContain('近 30 天');
    expect(en.t('devroom.stats.title')).toContain('last 30 days');
    const all = JSON.stringify(dicts['zh-TW'].devroom.stats);
    expect(all).not.toMatch(/累計|延遲|分鐘延遲/);
    expect(zh.t('devroom.stats.auto')).toBe('開著時每分鐘重新讀取，統計以來源更新為準。');
    expect(zh.t('devroom.stats.source')).toBe('資料來源：Simple Analytics 的公開統計。');
    expect(zh.t('devroom.stats.connect')).toBe('打開看板時，瀏覽器會連到 Simple Analytics 讀取。');
    expect(en.t('devroom.stats.source')).toBe('Source: public stats from Simple Analytics.');
    expect(en.t('devroom.stats.connect')).toBe('Opening the board makes your browser connect to Simple Analytics to read them.');
    // 示範資料的說明（沒有連線）跟連線告知分開：資料來源那句本身不提連線
    for (const lang of ['zh-TW', 'en']) expect(dicts[lang].devroom.stats.source, lang).not.toMatch(/連到|connect/);
    for (const lang of ['zh-TW', 'en']) {
      for (const key of ['consent', 'readOnce', 'once', 'notYet']) expect(dicts[lang].devroom.stats, `${lang} ${key}`).not.toHaveProperty(key);
    }
    expect(zh.t('devroom.stats.readAt', { time: '14:05' })).toBe('最後讀取 14:05。');
    expect(zh.t('devroom.stats.caveat')).toMatch(/參考/);
    expect(zh.t('devroom.stats.autoGroup')).toBe('每次載入自動送的量測');
  });
});

describe('統計螢幕這件物件', () => {
  const scene = content.scenes.devroom;
  const obj = scene.objects.find((o) => o.id === 'stats');

  it('在開發者房間，打開看板；不是展示物件、不算幕後花絮', () => {
    expect(obj).toMatchObject({ stats: true, prop: { sprite: 'dr-stats-screen' }, solid: false });
    expect(obj.exhibit ?? obj.extra ?? obj.corner ?? obj.cut).toBeUndefined();
    expect(content.devroom.achievements[0].rule.flags).not.toContain('devroom/stats');
  });

  it('圖是程式畫的：28×42，每一列一樣寬，每個字元都有顏色（或透明）', () => {
    expect(STATS_ART_SIZE).toEqual({ w: 28, h: 42 });
    expect(new Set(STATS_ART.map((row) => row.length))).toEqual(new Set([28]));
    const cells = [];
    paintStatsArt({ fillStyle: '', fillRect: (x, y) => cells.push([x, y]) });
    const solid = STATS_ART.join('').replace(/\./g, '').length;
    expect(cells).toHaveLength(solid);
  });
});
