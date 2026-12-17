import { describe, expect, it, vi } from 'vitest';
import music, { createMusicFeature, creditSections, muteRequested } from '../../public/js/game/features/music.js';
import { validateFeatures } from '../../public/js/game/registry.js';
import { createSaveStore, parseSave, serializeSave } from '../../public/js/game/save.js';
import { createI18n } from '../../public/js/engine/i18n.js';
import { content, dicts } from '../helpers/content.js';
import { createFakeAudio, flush } from '../helpers/fake-audio.js';
import { baseCtx } from '../helpers/fake-ctx.js';
import { fakeDocument } from '../helpers/dom-tree.js';
import { memoryStorage } from '../helpers/storage.js';

/** 假的 ctx：存檔用真的 save store（記憶體版），其他只放模組會讀的東西。 */
function fakeCtx({ ext, lang = 'zh-TW' } = {}) {
  const storage = memoryStorage();
  const { data } = storage;
  const base = { lang, scene: 'lobby', pos: [100, 250], inspected: [], kind: 'robot', name: '', cards: [] };
  const store = createSaveStore(storage, ext ? { ...base, ext } : base);
  const i18n = createI18n(dicts, lang);
  // 存檔改走真的 save store：getSave／setSave／featureData／setFeatureData 都換掉，setFeatureData 給 undefined 時刪掉那一格
  const ctx = Object.assign(baseCtx(), {
    t: i18n.t, i18n,
    game: { cards: [], replay: null, inspected: new Set(), sceneId: 'lobby' },
    sheet: { kind: null },
    getSave: store.get,
    setSave: store.set,
    featureData: (id) => store.get().ext?.[id],
    setFeatureData(id, value) {
      const ext = { ...store.get().ext };
      if (value === undefined) delete ext[id]; else ext[id] = value;
      store.set({ ...store.get(), ext });
    },
  });
  return { ctx, store, data };
}

function setup(opts) {
  const fake = createFakeAudio();
  const feature = createMusicFeature(fake.env);
  const world = fakeCtx(opts);
  feature.init(world.ctx);
  return { ...fake, ...world, feature };
}

describe('音樂模組：接上遊戲', () => {
  it('已加進模組清單，介面合法', () => {
    expect(validateFeatures([music])).toEqual([]);
    expect(music.id).toBe('music');
  });

  it('沒互動前：換場景只記下要放哪首，不建立 AudioContext、不出聲', async () => {
    const { feature, ctx, log } = setup();
    feature.onEnterScene(ctx, { sceneId: 'lobby', from: 'lobby', replaying: false, reason: 'start' });
    feature.onEnterScene(ctx, { sceneId: 'services', from: 'lobby', replaying: false, reason: 'travel' });
    ctx.game.cards.push('ev-nextchat');
    feature.tick(ctx, { now: 0, dt: 0.016, frozen: false });
    await flush();
    expect(log.contexts).toHaveLength(0);
    expect(log.fetched).toHaveLength(0);
    expect(log.started).toHaveLength(0);
  });
});

/** 建一個有 document 的假環境，才能模擬「第一次點擊」。 */
function withGesture() {
  const fake = createFakeAudio();
  const listeners = {};
  const doc = {
    addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
    removeEventListener: (type, fn) => { listeners[type] = (listeners[type] ?? []).filter((f) => f !== fn); },
    querySelector: () => null,
    getElementById: () => null,
    visibilityState: 'visible',
  };
  const env = { ...fake.env, document: doc };
  const feature = createMusicFeature(env);
  const world = fakeCtx();
  feature.init(world.ctx);
  const fire = (type, target = {}) => { for (const fn of [...(listeners[type] ?? [])]) fn({ type, target }); };
  return { ...fake, ...world, feature, fire, listeners };
}
const info = (sceneId, replaying = false, reason = 'travel') => ({ sceneId, from: sceneId, replaying, reason });

describe('音樂模組：第一次互動才解鎖', () => {
  it('第一次點擊才解鎖；解鎖後放標題曲，再換場景', async () => {
    const { feature, ctx, fire, log } = withGesture();
    expect(log.contexts).toHaveLength(0);
    fire('pointerdown');
    await flush();
    expect(log.contexts).toHaveLength(1);
    expect(feature.snapshot(ctx, {}).music).toMatchObject({ unlocked: true, track: 'oboro' });
    feature.onEnterScene(ctx, info('lobby', false, 'start'));
    feature.onEnterScene(ctx, info('services'));
    await flush();
    expect(feature.snapshot(ctx, {}).music.track).toBe('stageSelect');
  });

  it('只認得按鍵與點擊這幾種互動；解鎖後不再聽', async () => {
    const { fire, listeners, log } = withGesture();
    fire('keydown');
    await flush();
    expect(log.contexts).toHaveLength(1);
    expect(listeners.keydown ?? []).toHaveLength(0);
    expect(listeners.pointerdown ?? []).toHaveLength(0);
  });
});

describe('音樂模組：手機、桌機、iPhone 與系統暫停後的解鎖', () => {
  it('手機：pointerdown（觸控）還不建 AudioContext；第一次 resume() 卡住，之後 pointerup／touchend／click 再 resume 才解鎖，解鎖後才拿掉監聽', async () => {
    const fake = createFakeAudio({ hangFirstResumes: 1 });
    const listeners = {};
    const doc = {
      addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
      removeEventListener: (type, fn) => { listeners[type] = (listeners[type] ?? []).filter((f) => f !== fn); },
      querySelector: () => null, getElementById: () => null, visibilityState: 'visible',
    };
    const feature = createMusicFeature({ ...fake.env, document: doc });
    const world = fakeCtx();
    feature.init(world.ctx);
    const fire = (type, extra = {}) => { for (const fn of [...(listeners[type] ?? [])]) fn({ type, target: {}, ...extra }); };
    fire('pointerdown', { pointerType: 'touch' });
    await flush();
    expect(fake.log.contexts).toHaveLength(0); // 觸控 pointerdown 不算使用者啟用，先不建
    fire('pointerup', { pointerType: 'touch' }); // 建 context、resume() 卡住
    await flush();
    expect(fake.log.contexts).toHaveLength(1);
    expect(world.ctx && feature.snapshot(world.ctx, {}).music.unlocked).toBe(false);
    expect((listeners.touchend ?? []).length).toBeGreaterThan(0); // 還沒 running：繼續聽
    fire('touchend'); // 再呼叫一次 resume() 才成功
    await flush();
    expect(fake.log.resumeCalls).toBe(2);
    expect(feature.snapshot(world.ctx, {}).music.unlocked).toBe(true);
    for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) expect(listeners[type] ?? [], type).toHaveLength(type === 'click' ? 1 : 0); // click 還有按鈕音效那個
  });

  it('桌機：滑鼠的 pointerdown 照舊一碰就建 AudioContext 並解鎖', async () => {
    const fake = createFakeAudio();
    const listeners = {};
    const doc = {
      addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
      removeEventListener: (type, fn) => { listeners[type] = (listeners[type] ?? []).filter((f) => f !== fn); },
      querySelector: () => null, getElementById: () => null, visibilityState: 'visible',
    };
    const feature = createMusicFeature({ ...fake.env, document: doc });
    const world = fakeCtx();
    feature.init(world.ctx);
    for (const fn of [...listeners.pointerdown]) fn({ type: 'pointerdown', pointerType: 'mouse', target: {} });
    await flush();
    expect(fake.log.contexts).toHaveLength(1);
    expect(feature.snapshot(world.ctx, {}).music.unlocked).toBe(true);
  });

  it('解鎖之後 AudioContext 又被系統暫停（手機切 app、來電）：重新聽互動手勢，下一次點擊就恢復', async () => {
    const fake = createFakeAudio();
    const listeners = {};
    const doc = {
      addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
      removeEventListener: (type, fn) => { listeners[type] = (listeners[type] ?? []).filter((f) => f !== fn); },
      querySelector: () => null, getElementById: () => null, visibilityState: 'visible',
    };
    const feature = createMusicFeature({ ...fake.env, document: doc });
    const world = fakeCtx();
    feature.init(world.ctx);
    for (const fn of [...listeners.keydown]) fn({ type: 'keydown', target: {} });
    await flush();
    expect(listeners.keydown ?? []).toHaveLength(0);
    await fake.log.contexts[0].suspend(); // 系統（不是 setHidden）把它暫停
    expect(listeners.keydown ?? []).toHaveLength(1);
    for (const fn of [...listeners.keydown]) fn({ type: 'keydown', target: {} });
    await flush();
    expect(fake.log.contexts[0].state).toBe('running');
    expect(listeners.keydown ?? []).toHaveLength(0);
  });

  it('?mute=1：iPhone 上也不碰 audioSession、不建無聲 <audio>、不建 AudioContext', async () => {
    const fake = createFakeAudio();
    const listeners = {};
    const audioSession = { type: 'auto' };
    const created = [];
    const doc = {
      addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
      removeEventListener() {}, querySelector: () => null, getElementById: () => null, visibilityState: 'visible',
      createElement: (tag) => { created.push(tag); return {}; },
    };
    const feature = createMusicFeature({ ...fake.env, document: doc, location: { search: '?mute=1' }, navigator: { userAgent: 'iPhone', audioSession } });
    const world = fakeCtx();
    feature.init(world.ctx);
    for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) for (const fn of listeners[type] ?? []) fn({ type, pointerType: 'touch', target: {} });
    await flush();
    expect(fake.log.contexts).toHaveLength(0);
    expect(audioSession.type).toBe('auto');
    expect(created).toEqual([]);
  });

  it('iPhone（沒有 ?mute=1）：第一次真正的互動才把 audioSession 設成 playback', async () => {
    const fake = createFakeAudio();
    const listeners = {};
    const audioSession = { type: 'auto' };
    const doc = {
      addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
      removeEventListener() {}, querySelector: () => null, getElementById: () => null, visibilityState: 'visible',
    };
    const feature = createMusicFeature({ ...fake.env, document: doc, navigator: { userAgent: 'iPhone', audioSession } });
    feature.init(fakeCtx().ctx);
    for (const fn of [...listeners.pointerdown]) fn({ type: 'pointerdown', pointerType: 'touch', target: {} });
    expect(audioSession.type).toBe('auto');
    for (const fn of [...listeners.touchend]) fn({ type: 'touchend', target: {} });
    expect(audioSession.type).toBe('playback');
  });
});

describe('音樂模組：換曲與事件音效（模擬已互動）', () => {
  it('場景＋重播：services 探索與重播放不同的曲子，離開重播換回來；回標題放標題曲', async () => {
    const { feature, ctx, fire } = withGesture();
    fire('keydown');
    await flush();
    const now = async () => { await flush(); return feature.snapshot(ctx, {}).music.track; };
    feature.onEnterScene(ctx, info('services', false, 'start'));
    expect(await now()).toBe('stageSelect');
    feature.onEnterScene(ctx, info('services', true, 'replay-start'));
    expect(await now()).toBe('rerun');
    feature.onEnterScene(ctx, info('services', false, 'replay-end'));
    expect(await now()).toBe('stageSelect');
    feature.onEnterScene(ctx, info('octgate', true, 'replay-start'));
    expect(await now()).toBe('battle');
    feature.onStop(ctx);
    expect(await now()).toBe('oboro');
    feature.onEnterScene(ctx, info('unknown-scene'));
    expect(await now()).toBeNull();
  });

  it('事件音效：拿到證據卡、過關、失敗各放一次，重複的 tick 不會再放', async () => {
    const { feature, ctx, fire, log } = withGesture();
    fire('keydown');
    await flush();
    feature.onEnterScene(ctx, info('services', false, 'start'));
    await flush();
    const sfxFetched = () => log.fetched.filter((p) => !/junkala-stage|oboro/.test(p));
    const tick = async () => { feature.tick(ctx, { now: 0, dt: 0.016, frozen: false }); await flush(); };
    await tick();
    expect(sfxFetched()).toHaveLength(0);

    ctx.game.cards.push('ev-nextchat');
    await tick();
    await tick();
    expect(sfxFetched()).toEqual([content.audio.sfx.card]);

    ctx.game.replay = { wonAt: 1 };
    await tick();
    await tick();
    expect(sfxFetched()).toContain(content.audio.sfx.clear[1]);

    ctx.game.replay = null;
    ctx.sheet.kind = 'lost';
    await tick();
    await tick();
    expect(sfxFetched()).toContain(content.audio.sfx.fail[1]);
    expect(sfxFetched()).toHaveLength(3);
  });

  it('讀檔／重新開始時，已經有的卡不會當成新拿到的', async () => {
    const { feature, ctx, fire, log } = withGesture();
    fire('keydown');
    await flush();
    ctx.game.cards.push('a', 'b', 'c');
    feature.onEnterScene(ctx, info('services', false, 'start'));
    feature.tick(ctx, { now: 0, dt: 0.016, frozen: false });
    await flush();
    expect(log.fetched.some((p) => /coin1/.test(p))).toBe(false);
  });
});

describe('?mute=1（測試用靜音）', () => {
  it.each(['?mute=0&mute=1', '?mute=1&mute=0'])('%s 時只要有一個 1 就靜音', (search) => {
    expect(muteRequested({ location: { search } })).toBe(true);
  });

  it('認得網址參數；沒帶或帶別的值不算', () => {
    expect(muteRequested({ location: { search: '?mute=1' } })).toBe(true);
    expect(muteRequested({ location: { search: '?a=2&mute=1' } })).toBe(true);
    expect(muteRequested({ location: { search: '?mute=0' } })).toBe(false);
    expect(muteRequested({ location: { search: '' } })).toBe(false);
    expect(muteRequested({})).toBe(false);
  });

  it('帶了之後：點擊、按鍵、換場景、拿卡都不建立 AudioContext、不下載、不出聲，音量設定照樣能存', async () => {
    const fake = createFakeAudio({ startRunning: true });
    const listeners = {};
    const doc = {
      addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
      removeEventListener() {}, querySelector: () => null, getElementById: () => null, visibilityState: 'visible',
    };
    const feature = createMusicFeature({ ...fake.env, document: doc, location: { search: '?mute=1' } });
    const { ctx } = fakeCtx();
    feature.init(ctx);
    for (const type of ['pointerdown', 'keydown', 'click']) for (const fn of listeners[type] ?? []) fn({ type, target: {} });
    feature.onEnterScene(ctx, { sceneId: 'services', from: 'lobby', replaying: false, reason: 'start' });
    ctx.game.cards.push('a');
    feature.tick(ctx, { now: 0, dt: 0.016, frozen: false });
    feature.onStart(ctx);
    await flush();
    expect(fake.log.contexts).toHaveLength(0);
    expect(fake.log.fetched).toHaveLength(0);
    expect(fake.log.started).toHaveLength(0);
    expect(feature.snapshot(ctx, {}).music).toMatchObject({ forcedMute: true, track: null, unlocked: false });
    expect(ctx.featureData('music')).toMatchObject({ music: 0.25 });
  });
});

describe('音樂模組：音量存在存檔', () => {
  it('沒存過：用預設（0.25，沒靜音）', () => {
    const { feature, ctx } = setup();
    expect(feature.snapshot(ctx, {}).music).toMatchObject({ music: 0.25, sfx: 0.25, musicMuted: false, sfxMuted: false });
  });

  it('讀得到之前存的音量與靜音；壞掉的欄位退回預設', () => {
    const { feature, ctx } = setup({ ext: { music: { music: 0.6, sfx: 0.1, musicMuted: true, sfxMuted: 'x' } } });
    expect(feature.snapshot(ctx, {}).music).toMatchObject({ music: 0.6, sfx: 0.1, musicMuted: true, sfxMuted: false });
  });

  it('「從頭開始」清掉 ext 後，onStart 把音量寫回去，之後存檔再讀得回來', () => {
    const { feature, ctx, store } = setup({ ext: { music: { music: 0.6, sfx: 0.1, musicMuted: true, sfxMuted: false } } });
    store.set({ ...store.get(), ext: undefined }); // main.js 的 emptySave 就是這樣
    expect(ctx.featureData('music')).toBeUndefined();
    feature.onStart(ctx);
    expect(ctx.featureData('music')).toEqual({ music: 0.6, sfx: 0.1, musicMuted: true, sfxMuted: false });
    const raw = serializeSave(store.get());
    const reloaded = parseSave(raw, { scenes: { lobby: { walk: [0, 0, 640, 360] } }, cards: {} });
    expect(reloaded.ext.music).toEqual({ music: 0.6, sfx: 0.1, musicMuted: true, sfxMuted: false });
  });
});

describe('「關於」的音樂來源', () => {
  it('依種類分區、每個作者與授權一組：作者、來源網址、授權與連結、更動；兩個語言都有字', () => {
    for (const lang of ['zh-TW', 'en']) {
      const i18n = createI18n(dicts, lang);
      const sections = creditSections(content.credits, lang, i18n.t);
      expect(sections.map((s) => s.kind)).toEqual(['music', 'sfx', 'font']);
      const authorOf = (e) => e.author.split(/[（( ]/)[0].trim();
      const [music_, sfx, font] = sections;
      // 自己合成的（xMikux，All rights reserved）放在最後一組
      expect(music_.groups.map(authorOf)).toEqual(['PeriTune', 'Avgvsta', 'Juhani', 'xMikux']);
      expect(sfx.groups.map(authorOf)).toEqual(['Juhani', 'Kenney', 'xMikux']);
      expect(font.groups).toHaveLength(1);
      for (const entry of sections.flatMap((s) => s.groups)) {
        expect(entry.author + entry.copyright).not.toMatch(/^music\./);
        expect(entry.changes).not.toMatch(/^music\./);
        if (entry.license.id === 'arr') {
          expect(entry.license.name).toBe('All rights reserved');
          expect(entry.copyright).toBe('xMikux');
          expect(entry.sources).toEqual([]);
          expect(entry.names.length).toBeGreaterThan(0);
          continue;
        }
        expect(entry.license.name).toMatch(/^(CC|SIL)/);
        expect(entry.license.url).toMatch(/^(https:\/\/creativecommons\.org\/|\/fonts\/)/);
        for (const source of entry.sources) expect(source.url).toMatch(/^https:\/\//);
      }
      const ccby = music_.groups.filter((e) => e.license.id === 'ccby4');
      expect(ccby.map(authorOf)).toEqual(['PeriTune', 'Avgvsta']);
      expect(music_.groups[0].sources.map((s) => s.title)).toEqual(['Oboro2', 'Ohayashi2']);
      expect(sfx.groups[0].sources.map((s) => s.title)).toEqual(['512 Sound Effects (8-bit style)']); // 音效列整包的出處
      expect(sfx.groups[0].changes).toBe(i18n.t('music.unchanged'));
    }
  });
  it('曲名之間的分隔照語言：中文「、」，英文「, 」', () => {
    expect(createI18n(dicts, 'zh-TW').t('music.trackSep')).toBe('、');
    expect(createI18n(dicts, 'en').t('music.trackSep')).toBe(', ');
  });
});

describe('音樂模組：設定面板的音量段落（settings 掛鉤）', () => {
  const withDoc = () => {
    const fake = createFakeAudio();
    const doc = fakeDocument();
    const feature = createMusicFeature({ ...fake.env, document: doc });
    const world = fakeCtx();
    feature.init(world.ctx);
    return { ...world, feature, doc };
  };

  it('音量那一段放在 footer（不是 sections）：標題字、音樂與音效兩列', () => {
    const { feature, ctx } = withDoc();
    const panel = { sections: [], footer: [], focus: null };
    expect(feature.settings(ctx, panel)).toBe(panel);
    expect(panel.sections).toEqual([]);
    expect(panel.footer).toHaveLength(1);
    const root = panel.footer[0];
    expect(root.attrs['aria-labelledby']).toBe('music-settings-title');
    expect(root.textContent).toContain(ctx.t('music.settings'));
    expect(root.textContent).toContain(ctx.t('music.music'));
    expect(root.textContent).toContain(ctx.t('music.sfx'));
  });

  it('拉滑桿：拉的時候每一格都套用、不存檔，放開才存一次；按靜音馬上存', () => {
    const { feature, ctx, store } = withDoc();
    const writes = vi.spyOn(store, 'set');
    const panel = { sections: [], footer: [], focus: null };
    feature.settings(ctx, panel);
    const slider = panel.footer[0].querySelector('#music-vol-music');
    const applied = () => feature.snapshot(ctx, {}).music.music;
    for (const value of ['30', '35', '40']) { // 滑鼠拖過三格
      slider.value = value;
      slider.fire('input');
      expect(applied()).toBe(Number(value) / 100);
    }
    expect(writes).not.toHaveBeenCalled();
    expect(ctx.featureData('music')).toBeUndefined();
    slider.fire('change'); // 放開
    expect(writes).toHaveBeenCalledOnce();
    expect(ctx.featureData('music')).toMatchObject({ music: 0.4 });
    expect(slider.value).toBe('40');
    slider.fire('change'); // 沒再動：不寫
    expect(writes).toHaveBeenCalledOnce();
    const mute = panel.footer[0].querySelector('.music-mute');
    mute.fire('click');
    expect(writes).toHaveBeenCalledTimes(2);
    expect(ctx.featureData('music')).toMatchObject({ musicMuted: true });
    expect(mute.attrs['aria-pressed']).toBe('true');
  });

  it('鍵盤調音量（每按一下 input 與 change 都會發）：一格存一次', () => {
    const { feature, ctx, store } = withDoc();
    const writes = vi.spyOn(store, 'set');
    const panel = { sections: [], footer: [], focus: null };
    feature.settings(ctx, panel);
    const slider = panel.footer[0].querySelector('#music-vol-sfx');
    for (const value of ['20', '15']) {
      slider.value = value;
      slider.fire('input');
      slider.fire('change');
    }
    expect(writes).toHaveBeenCalledTimes(2);
    expect(ctx.featureData('music')).toMatchObject({ sfx: 0.15 });
  });

  it('滑桿拉到一半沒有放開（面板被收掉）：還沒存的音量跟著下一筆存檔寫進去，只帶一次', () => {
    const { feature, ctx, store } = withDoc();
    const panel = { sections: [], footer: [], focus: null };
    feature.settings(ctx, panel);
    const before = store.get();
    expect(feature.onSave(ctx, before)).toBe(before); // 沒有還沒存的：原樣交回
    const slider = panel.footer[0].querySelector('#music-vol-music');
    slider.value = '60';
    slider.fire('input');
    const saved = feature.onSave(ctx, before);
    expect(saved.ext.music).toMatchObject({ music: 0.6 });
    expect(feature.onSave(ctx, saved)).toBe(saved);
  });

  it('換語言重填字時，開著的音量段落跟著換', () => {
    const { feature, ctx, doc } = withDoc();
    const panel = { sections: [], footer: [], focus: null };
    feature.settings(ctx, panel);
    doc.body.append(panel.footer[0]);
    const en = createI18n(dicts, 'en');
    feature.onRenderText({ ...ctx, t: en.t, i18n: en });
    expect(panel.footer[0].textContent).toContain(en.t('music.settings'));
  });

  it('沒有 DOM（測試環境）時不加任何東西', () => {
    const { feature, ctx } = setup();
    const panel = { sections: [], footer: [], focus: null };
    expect(feature.settings(ctx, panel)).toBe(panel);
    expect(panel.footer).toEqual([]);
  });
});
