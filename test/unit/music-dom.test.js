// 音樂模組產生的 DOM：「關於」的素材來源、設定面板的音量那一段。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMusicFeature } from '../../public/js/game/features/music.js';
import { createI18n } from '../../public/js/engine/i18n.js';
import { content, dicts } from '../helpers/content.js';

import { fakeDocument } from '../helpers/dom-tree.js';

/** 音樂模組要的 ctx：存檔記在記憶體裡。 @param {string} lang */
function musicCtx(lang, store = { ext: /** @type {Record<string, any>} */ ({}) }) {
  const i18n = createI18n(dicts, lang);
  /** @type {any[]} */
  const tracked = [];
  return {
    content, t: i18n.t, i18n, store, tracked,
    game: { cards: [], replay: null, inspected: new Set(), sceneId: 'lobby' },
    sheet: { kind: null },
    featureData: (/** @type {string} */ id) => store.ext[id],
    setFeatureData: (/** @type {string} */ id, /** @type {any} */ value) => { store.ext = { ...store.ext, [id]: value }; },
    track: (/** @type {string} */ name, /** @type {any} */ data) => { tracked.push([name, data]); },
  };
}

/** 素材來源的假資料：涵蓋合成一組、同一張專輯、沒網址（自製）、兩個出處、音效包、重複網址、網址跟授權一樣、沒登記的授權。 */
const CREDITS = {
  licenses: {
    cc0: { name: 'CC0 1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/' },
    ccby4: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
    arr: { name: 'All rights reserved', url: '' },
  },
  items: [
    {
      kind: 'music', title: { 'zh-TW': '朧月', en: 'Hazy Moon' }, author: 'Composer A', collection: 'Album One', license: 'ccby4',
      url: 'https://example.org/a/hazy', modified: true, changes: { 'zh-TW': '剪掉頭尾靜音', en: 'Trimmed silence' },
      note: { 'zh-TW': '同一張專輯。第一首。', en: 'Same album. First one.' },
    },
    {
      kind: 'music', title: 'Second Song', author: 'Composer A', collection: 'Album One', license: 'ccby4', url: 'https://example.org/a/second',
      modified: true, note: { 'zh-TW': '同一張專輯。第二首。', en: 'Same album. Second one.' },
    },
    { kind: 'music', title: { 'zh-TW': '開場', en: 'Opening' }, copyright: 'The Team', license: 'arr' },
    { kind: 'music', title: 'Left', author: 'Composer B', collection: 'X', license: 'cc0', url: 'https://example.org/b/left' },
    { kind: 'music', title: 'Right', author: 'Composer B', collection: 'Y', license: 'cc0', url: 'https://example.org/b/right' },
    { kind: 'sfx', title: 'Click', author: 'Sound Maker', collection: 'UI Pack', license: 'cc0', url: 'https://example.org/pack' },
    { kind: 'sfx', title: 'Ding', author: 'Sound Maker', collection: 'UI Pack', license: 'cc0', url: 'https://example.org/pack' },
    { kind: 'sfx', title: 'Boom', author: 'Sound Maker', license: 'cc0', url: 'https://creativecommons.org/publicdomain/zero/1.0/' },
    { kind: 'font', title: 'Pixel Font', author: 'Font Maker', license: 'ofl', url: 'https://example.org/font', modified: true },
  ],
};

/** 「關於」頁：返回鈕前面放素材來源。 */
function aboutPage() {
  const doc = fakeDocument();
  const about = doc.createElement('section');
  about.id = 'about';
  const intro = doc.createElement('p');
  intro.textContent = 'intro';
  const back = doc.createElement('button');
  back.id = 'btn-about-back';
  about.append(intro, back);
  doc.body.append(about);
  return { doc, about };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('「關於」的素材來源', () => {
  /** @param {string} lang @param {any} credits */
  const render = (lang, credits = CREDITS) => {
    const { doc, about } = aboutPage();
    const feature = createMusicFeature(/** @type {any} */ ({ document: doc, location: { search: '?mute=1' } }));
    const ctx = musicCtx(lang);
    const withCredits = { ...ctx, content: { ...content, credits } };
    feature.init(withCredits);
    feature.onRenderText(withCredits);
    return { doc, about, feature, ctx: withCredits };
  };

  /** @param {any} about @param {ReturnType<typeof createI18n>['t']} t @param {string[]} tracks */
  function expectCredits(about, t, tracks) {
    const box = about.querySelector('#about-music');
    expect(box.querySelectorAll('h3, h4').map((/** @type {any} */ heading) => heading.textContent))
      .toEqual(['aboutHeading', 'music', 'sfx', 'fontHeading'].map((key) => t(`music.${key}`)));
    const groups = box.querySelectorAll('.music-credit');
    expect(groups.map((/** @type {any} */ g) => g.dataset.credit.split(':')[0])).toEqual(['music', 'music', 'music', 'sfx', 'font']);
    const [album, own, composer, sfx, font] = groups;
    const songs = album.querySelectorAll('.music-credit-tracks a');
    expect(songs.map((/** @type {any} */ a) => a.textContent)).toEqual(tracks);
    expect(songs.map((/** @type {any} */ a) => a.href)).toEqual(['https://example.org/a/hazy', 'https://example.org/a/second']);
    expect(album.querySelector('.music-credit-license a').href).toBe('https://creativecommons.org/licenses/by/4.0/');
    expect(own.querySelector('.music-credit-tracks')).toBeNull();
    expect(own.querySelector('.music-credit-license a')).toBeNull();
    expect(composer.querySelectorAll('.music-credit-tracks a')).toHaveLength(2);
    expect(sfx.querySelectorAll('.music-credit-tracks a').map((/** @type {any} */ a) => a.href)).toEqual(['https://example.org/pack']);
    expect(font.querySelector('.music-credit-license a')).toBeNull();
    for (const a of box.querySelectorAll('a')) expect([a.target, a.rel]).toEqual(['_blank', 'noopener noreferrer']);
    expect(about.children[about.children.indexOf(box) + 1]).toBe(about.querySelector('#btn-about-back'));
  }

  it('中文：分區、合成一組、連結與授權', () => {
    const { about, ctx } = render('zh-TW');
    expectCredits(about, ctx.t, ['朧月', 'Second Song']);
  });

  it('英文：分區、合成一組、連結與授權', () => {
    const { about, ctx } = render('en');
    expectCredits(about, ctx.t, ['Hazy Moon', 'Second Song']);
  });

  it('重畫時沿用同一個盒子；換語言整塊換掉', () => {
    const { doc, about, feature, ctx } = render('zh-TW');
    const box = doc.getElementById('about-music');
    const en = createI18n(dicts, 'en');
    feature.onRenderText({ ...ctx, t: en.t, i18n: en });
    expect(doc.getElementById('about-music')).toBe(box);
    expect(about.children.filter((/** @type {any} */ c) => c.id === 'about-music')).toHaveLength(1);
    expectCredits(about, en.t, ['Hazy Moon', 'Second Song']);
  });

  it('真的素材清單：中英文的每一組都畫出來，每個連結都開新分頁', () => {
    for (const lang of ['zh-TW', 'en']) {
      const { doc } = render(lang, content.credits);
      const box = doc.getElementById('about-music');
      expect(box.querySelectorAll('.music-credit').length, lang).toBeGreaterThan(5);
      const links = box.querySelectorAll('a');
      expect(links.length, lang).toBeGreaterThan(5);
      for (const a of links) expect([Boolean(a.href), a.target, a.rel], lang).toEqual([true, '_blank', 'noopener noreferrer']);
    }
  });

  it('沒有「關於」頁或沒有素材清單時不畫', () => {
    const doc = fakeDocument();
    const feature = createMusicFeature(/** @type {any} */ ({ document: doc, location: { search: '?mute=1' } }));
    const ctx = musicCtx('zh-TW');
    feature.init(ctx);
    feature.onRenderText(ctx);
    expect(doc.body.children).toHaveLength(0);
    const { about, feature: other, ctx: noCredits } = render('zh-TW', null);
    other.onRenderText(noCredits);
    expect(about.children).toHaveLength(2);
  });
});

describe('設定面板：音量那一段', () => {
  const open = (lang = 'zh-TW') => {
    const doc = fakeDocument();
    const feature = createMusicFeature(/** @type {any} */ ({ document: doc, location: { search: '?mute=1' } }));
    const ctx = musicCtx(lang);
    feature.init(ctx);
    const panel = { sections: [], footer: /** @type {any[]} */ ([]), focus: null };
    feature.settings(ctx, panel);
    doc.body.append(panel.footer[0]); // 設定面板開著：音量段落在畫面上
    return { doc, feature, ctx, panel, root: panel.footer[0] };
  };
  /** @param {any} root @param {string} id */
  const byId = (root, id) => root.querySelector(`#${id}`);

  /** @param {any} root @param {ReturnType<typeof createI18n>['t']} t */
  function expectVolumes(root, t) {
    expect(root.getAttribute('aria-labelledby')).toBe('music-settings-title');
    expect(byId(root, 'music-settings-title').textContent).toBe(t('music.settings'));
    expect(root.querySelector('.music-hint').textContent).toBe(t('music.hint'));
    expect(root.querySelectorAll('input[type="range"]')).toHaveLength(2);
    for (const kind of ['music', 'sfx']) {
      const slider = byId(root, `music-vol-${kind}`);
      const row = slider.closest('.music-row');
      const label = row.querySelector('label');
      const output = row.querySelector('output');
      const mute = row.querySelector('.music-mute');
      expect([label.htmlFor, output.htmlFor]).toEqual([slider.id, slider.id]);
      expect(label.textContent).toBe(t(`music.${kind}`));
      expect([slider.min, slider.max, slider.step, slider.value]).toEqual(['0', '100', '5', '25']);
      expect(slider.getAttribute('aria-valuetext')).toBe('25%');
      expect(output.textContent).toBe('25%');
      expect(mute.getAttribute('aria-pressed')).toBe('false');
    }
  }

  it('中文', () => {
    const { root, ctx } = open('zh-TW');
    expectVolumes(root, ctx.t);
  });

  it('英文', () => {
    const { root, ctx } = open('en');
    expectVolumes(root, ctx.t);
  });

  it('拉滑桿、按靜音之後：數字、按鈕字、aria 跟著變，存檔與事件也記下', () => {
    const { root, ctx, feature } = open('zh-TW');
    const slider = byId(root, 'music-vol-music');
    slider.value = '40';
    slider.fire('input');
    expect(ctx.store.ext.music).toBeUndefined(); // 還在拉：先不存
    expect(slider.closest('.music-row').querySelector('output').textContent).toBe('40%'); // 數字照樣跟著變
    slider.fire('change');
    expect(ctx.store.ext.music).toMatchObject({ music: 0.4 });
    const sfxSlider = byId(root, 'music-vol-sfx');
    sfxSlider.fire('change');
    const mutes = [];
    for (const n of root.children) if (typeof n !== 'string' && n.className === 'music-row') mutes.push(n.children[3]);
    mutes[1].fire('click');
    expect(ctx.store.ext.music).toEqual({ music: 0.4, sfx: 0.25, musicMuted: false, sfxMuted: true });
    expect(ctx.tracked).toEqual([['settings_changed', { setting: 'sfx_muted', value: true }]]);
    expect(slider.getAttribute('aria-valuetext')).toBe('40%');
    expect(slider.closest('.music-row').querySelector('output').textContent).toBe('40%');
    expect(sfxSlider.getAttribute('aria-valuetext')).toBe(ctx.t('music.mute'));
    expect(sfxSlider.closest('.music-row').querySelector('output').textContent).toBe('—');
    expect(mutes[1].getAttribute('aria-pressed')).toBe('true');
    const en = createI18n(dicts, 'en');
    feature.onRenderText({ ...ctx, t: en.t, i18n: en });
    expect(byId(root, 'music-settings-title').textContent).toBe(en.t('music.settings'));
    expect(slider.value).toBe('40');
    expect(sfxSlider.value).toBe('25');
    expect(sfxSlider.getAttribute('aria-valuetext')).toBe(en.t('music.mute'));
    expect(mutes[1].getAttribute('aria-pressed')).toBe('true');
    expect(mutes[1].getAttribute('aria-label')).toBe(en.t('music.rowLabel', { kind: en.t('music.sfx'), action: en.t('music.unmute') }));
  });
});

describe('設定面板：音效試聽（已解鎖的假播放器）', () => {
  it('只有音效滑桿放開（change）送一次選單音；兩個滑桿拉動（input）都即時套用到播放器，放開才存檔', async () => {
    const doc = fakeDocument();
    /** @type {Record<string, Function[]>} */
    const gestures = {};
    const fetched = /** @type {string[]} */ ([]);
    const param = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
    const node = () => ({ gain: param(), connect() {}, disconnect() {}, start() {}, stop() {} });
    class FakeContext {
      constructor() { this.state = 'suspended'; this.currentTime = 0; this.destination = {}; }
      addEventListener() {}
      resume() { this.state = 'running'; return Promise.resolve(); }
      createGain() { return node(); }
      createBufferSource() { return node(); }
      decodeAudioData() { return Promise.resolve({ length: 100, sampleRate: 100 }); }
    }
    const env = /** @type {any} */ ({
      document: Object.assign(doc, {
        addEventListener(/** @type {string} */ type, /** @type {Function} */ fn) { (gestures[type] ??= []).push(fn); },
        removeEventListener() {},
      }),
      location: { search: '' },
      AudioContext: FakeContext,
      performance: { now: () => 0 },
      fetch: async (/** @type {string} */ path) => { fetched.push(path); return { ok: true, status: 200, arrayBuffer: async () => path }; },
    });
    const feature = createMusicFeature(env);
    const ctx = musicCtx('zh-TW');
    feature.init(ctx);
    for (const fn of gestures.pointerup ?? []) fn({ type: 'pointerup' });
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    const panel = { sections: [], footer: /** @type {any[]} */ ([]), focus: null };
    feature.settings(ctx, panel);
    const root = panel.footer[0];
    const selectFile = content.audio.sfx.select;
    const plays = () => fetched.filter((f) => f === selectFile).length;
    const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

    const music = root.querySelector('#music-vol-music');
    const sfx = root.querySelector('#music-vol-sfx');
    music.value = '40';
    music.fire('input');
    sfx.value = '60';
    sfx.fire('input');
    await flush();
    expect(ctx.store.ext.music).toBeUndefined(); // 拉的時候不存
    expect(feature.snapshot?.(ctx, /** @type {any} */ ({})).music).toMatchObject({ music: 0.4, sfx: 0.6 }); // 播放器已經是新的音量
    expect(plays()).toBe(0);

    music.fire('change');
    await flush();
    expect(ctx.store.ext.music).toMatchObject({ music: 0.4, sfx: 0.6 });
    expect(plays()).toBe(0);
    sfx.fire('change');
    await flush();
    expect(plays()).toBe(1);
  });
});
