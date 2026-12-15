// @ts-check
// 音樂模組在每次換場景（onRenderText）時重填的字：
// - 「關於」的素材來源：語言與素材清單都沒變就不重畫（以前每換一次場景都整塊重建，含切句子）；
// - 設定面板的音量段落：面板關掉、段落不在畫面上之後不再更新，也不留著參照。
import { describe, expect, it } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import { createMusicFeature } from '../../public/js/game/features/music.js';
import { content, dicts } from '../helpers/content.js';
import { fakeDocument } from '../helpers/dom-tree.js';

/** 假的功能 ctx（只放音樂模組用到的欄位）。 @param {string} lang @returns {any} */
function musicCtx(lang) {
  const i18n = createI18n(dicts, lang);
  /** @type {Record<string, any>} */
  let ext = {};
  return {
    content, t: i18n.t, i18n,
    game: { cards: [], replay: null, inspected: new Set(), sceneId: 'lobby' },
    sheet: { kind: null },
    featureData: (/** @type {any} */ id) => ext[id],
    setFeatureData: (/** @type {any} */ id, /** @type {any} */ value) => { ext = { ...ext, [id]: value }; },
    track() {},
  };
}

/** 有「關於」頁的假頁面與音樂模組（?mute=1：不建播放器）。 */
function setup() {
  const doc = fakeDocument();
  const about = doc.createElement('section');
  about.id = 'about';
  const back = doc.createElement('button');
  back.id = 'btn-about-back';
  about.append(back);
  doc.body.append(about);
  const feature = createMusicFeature(/** @type {any} */ ({ document: doc, location: { search: '?mute=1' } }));
  const ctx = musicCtx('zh-TW');
  feature.init(ctx);
  const en = createI18n(dicts, 'en');
  return { doc, feature, ctx, english: { ...ctx, t: en.t, i18n: en } };
}

describe('「關於」的素材來源：語言沒變就不重畫', () => {
  it('換場景（同一個語言）再叫 onRenderText：盒子裡的節點原封不動；換語言才重畫', () => {
    const { doc, feature, ctx, english } = setup();
    feature.onRenderText(ctx);
    const box = doc.getElementById('about-music');
    const before = [...box.children];
    expect(before.length).toBeGreaterThan(5);
    feature.onRenderText(ctx);
    feature.onRenderText({ ...ctx });
    expect(box.children.every((/** @type {any} */ c, /** @type {any} */ i) => c === before[i])).toBe(true);
    expect(box.children).toHaveLength(before.length);
    feature.onRenderText(english);
    expect(box.children[0]).not.toBe(before[0]);
    expect(box.textContent).toContain('Music');
    feature.onRenderText(ctx); // 換回來：再畫一次
    expect(box.textContent).toEqual(before.map((c) => c.textContent).join(''));
  });

  it('素材清單換了（例如重新載入內容）：照樣重畫', () => {
    const { doc, feature, ctx } = setup();
    feature.onRenderText(ctx);
    const box = doc.getElementById('about-music');
    const first = box.children[0];
    feature.onRenderText({ ...ctx, content: { ...content, credits: { ...content.credits } } });
    expect(box.children[0]).not.toBe(first);
  });
});

describe('設定面板關掉之後，不再更新它的音量段落', () => {
  it('開著時跟著換語言；關掉之後不碰舊的那一份；再打開的新那一份照常', () => {
    const { doc, feature, ctx, english } = setup();
    const open = () => {
      /** @type {any} */
      const panel = { sections: [], footer: [], focus: null };
      feature.settings(ctx, panel);
      doc.body.append(panel.footer[0]); // 面板開著：段落在畫面上
      return panel.footer[0];
    };
    const first = open();
    feature.onRenderText(english);
    expect(first.textContent).toContain('Volume');
    first.remove(); // 關掉面板
    feature.onRenderText(ctx);
    expect(first.textContent).toContain('Volume'); // 不在畫面上：不再更新
    const second = open();
    feature.onRenderText(english);
    expect(second.textContent).toContain('Volume');
    feature.onRenderText(ctx);
    expect(second.textContent).toContain('音量');
    expect(first.textContent).not.toContain('音量');
  });
});
