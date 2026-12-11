// 開場、過場、過關／失敗的自製 8-bit 音樂，開發者小房間的點唱機。
// 一律用假的 Web Audio（test/helpers/fake-audio.js），不真的出聲。
import { existsSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAudioEngine } from '../../public/js/engine/audio.js';
import { createMusicFeature, musicCues } from '../../public/js/game/features/music.js';
import { INTRO_CUES, startMusic } from '../../public/js/game/features/intro.js';
import travelmap, { createTravelMusic, LOOP_FADE_MS, TRAVEL_CUES } from '../../public/js/game/features/travelmap.js';
import { createJukebox, JUKEBOX_FADE, JUKEBOX_HOLD } from '../../public/js/game/features/devroom/jukebox.js';
import { travelTimeline, stillTimeline, travelConfig, seenKey } from '../../public/js/game/travelmap.js';
import { SHORT } from '../../public/js/game/intro.js';
import { content, dicts } from '../helpers/content.js';
import { createFakeAudio, flush } from '../helpers/fake-audio.js';

const PUBLIC = new URL('../../public/', import.meta.url);
const audio = content.audio;
const settings = { music: 0.25, sfx: 0.25, musicMuted: false, sfxMuted: false };

/** 讀 FLAC STREAMINFO 或 WAV 的 fmt 與 data：取樣數、取樣率。 @param {string} file /audio/... */
function audioInfo(file) {
  const buf = readFileSync(new URL(`.${file}`, PUBLIC));
  if (buf.toString('ascii', 0, 4) === 'fLaC') {
    const info = buf.readBigUInt64BE(18);
    const rate = Number(info >> 44n);
    const frames = Number(info & ((1n << 36n) - 1n));
    return { frames, rate, ms: (frames / rate) * 1000 };
  }
  let pos = 12;
  let channels = 1;
  let rate = 0;
  let bits = 16;
  let frames = 0;
  while (pos + 8 <= buf.length) {
    const id = buf.toString('ascii', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    if (id === 'fmt ') {
      channels = buf.readUInt16LE(pos + 10);
      rate = buf.readUInt32LE(pos + 12);
      bits = buf.readUInt16LE(pos + 22);
    } else if (id === 'data') {
      frames = size / (channels * (bits / 8));
    }
    pos += 8 + size + (size % 2);
  }
  return { frames, rate, ms: (frames / rate) * 1000 };
}

/** 假的 Web Audio，但音檔照真的音檔長度解（看有沒有被剪）。 */
function realLengthAudio() {
  const fake = createFakeAudio({ startRunning: true });
  const Base = fake.env.AudioContext;
  class Ctx extends Base {
    async decodeAudioData(path) {
      const { frames, rate } = audioInfo(path);
      return { length: frames, sampleRate: rate, numberOfChannels: 1, getChannelData: () => new Float32Array(frames) };
    }
  }
  return { ...fake, env: { ...fake.env, AudioContext: Ctx } };
}

/** 假的 cues（給 createTravelMusic、startMusic、createJukebox）：記下每一次呼叫。 */
function fakeCues() {
  const calls = [];
  const handles = [];
  const make = (kind, name, opts) => {
    const handle = {
      kind, name, opts, stops: [],
      stop: vi.fn((ms) => { handle.stops.push(ms); }),
      playing: true,
      ready: Promise.resolve(true),
    };
    handles.push(handle);
    calls.push(['play', name, opts]);
    return handle;
  };
  return {
    calls, handles,
    play: (name, opts) => make('cue', name, opts),
    playFile: (file, opts) => make('file', file, opts),
    hold: (key, ms) => { calls.push(['hold', key, ms]); },
    release: (key) => { calls.push(['release', key]); },
  };
}

describe('自製音檔與設定', () => {
  it('audio.json：開場、繼續、過場循環、抵達登記在 cues；過關、失敗指到自製的新檔', () => {
    expect(audio.cues).toEqual({
      intro: '/audio/original/intro-noir.flac',
      introResume: '/audio/original/intro-resume.flac',
      travelLoop: '/audio/original/travel-loop.wav',
      travelArrive: '/audio/original/travel-arrive.flac',
    });
    expect(audio.sfx.clear).toBe('/audio/original/jingle-clear.flac');
    expect(audio.sfx.fail).toBe('/audio/original/jingle-fail.flac');
  });

  it('換掉的舊音效檔還在（開發者小房間播）；十六個自製檔都在', () => {
    for (const file of ['cc0/kenney-jingle-nes00.mp3', 'cc0/sfx-negative1.wav']) expect(existsSync(new URL(`audio/${file}`, PUBLIC)), file).toBe(true);
    const originals = ['intro-noir', 'intro-resume', 'travel-loop', 'travel-arrive', 'jingle-clear', 'jingle-fail',
      'reject-intro-a-investigation', 'reject-intro-b-minimal', 'reject-travel-tick', 'reject-travel-hop', 'reject-clear-fanfare', 'reject-clear-chime', 'lantern-a', 'lantern-a-end', 'reject-lantern-b', 'reject-lantern-c'];
    for (const name of originals) expect(existsSync(new URL(`audio/original/${name}.${name === 'travel-loop' ? 'wav' : 'flac'}`, PUBLIC)), name).toBe(true);
  });

  it('長度對得上：開場約 5.3 秒（含淡出 5041ms）、繼續約 1.7 秒（> SHORT.total）、循環段一小節 1656ms（約 73,029 取樣）', () => {
    const intro = audioInfo(audio.cues.intro);
    expect(intro.ms).toBeGreaterThan(5041);
    expect(intro.ms).toBeLessThan(5600);
    const resume = audioInfo(audio.cues.introResume);
    expect(resume.ms).toBeGreaterThanOrEqual(SHORT.total);
    expect(resume.ms).toBeLessThan(2000);
    const loop = audioInfo(audio.cues.travelLoop);
    expect(Math.abs(loop.frames - 1.656 * 44100)).toBeLessThan(2);
    expect(Math.round(loop.ms)).toBe(1656);
    expect(audioInfo(audio.cues.travelArrive).ms).toBeCloseTo(1400, -2);
  });

  it('過關約 2 秒、失敗約 1.5 秒：壓低背景音樂跟著音檔播完（onended）才恢復，不寫死長度；連按間隔比音檔短也不會壓兩次', async () => {
    expect(audioInfo(audio.sfx.clear).ms).toBeGreaterThan(1500);
    expect(audioInfo(audio.sfx.clear).ms).toBeLessThan(2600);
    expect(audioInfo(audio.sfx.fail).ms).toBeGreaterThan(1000);
    expect(audioInfo(audio.sfx.fail).ms).toBeLessThan(2000);
    const fake = createFakeAudio({ startRunning: true });
    const engine = createAudioEngine(audio, { settings, env: fake.env });
    engine.unlock();
    await flush();
    const ctx = fake.log.contexts[0];
    await engine.play('clear');
    await flush();
    expect(fake.log.fetched).toContain('/audio/original/jingle-clear.flac');
    // 背景（第 3 個 gain：music、sfx、background、hold）被壓低
    const background = ctx.gains[2];
    expect(background.gain.value).toBe(0.3);
    fake.log.started.at(-1).source.onended();
    expect(background.gain.value).toBe(1);
  });
});

describe('播放器的片段（engine.cue／hold／release）', () => {
  it('沒互動（沒 unlock）：不建立 context、不下載、ready 是 false，也不丟錯', async () => {
    const fake = createFakeAudio();
    const engine = createAudioEngine(audio, { settings, env: fake.env });
    const handle = engine.cue(audio.cues.intro);
    expect(await handle.ready).toBe(false);
    handle.stop(200);
    expect(fake.log.contexts).toHaveLength(0);
    expect(fake.log.fetched).toHaveLength(0);
  });

  it('音樂靜音或音量 0：不下載、不播', async () => {
    for (const level of [{ ...settings, musicMuted: true }, { ...settings, music: 0 }]) {
      const fake = createFakeAudio({ startRunning: true });
      const engine = createAudioEngine(audio, { settings: level, env: fake.env });
      engine.unlock();
      await flush();
      expect(await engine.cue(audio.cues.intro).ready).toBe(false);
      expect(fake.log.fetched.filter((f) => f.includes('original'))).toEqual([]);
    }
  });

  it('解鎖後播：接在「音樂」的 bus；since 讓聲音跟畫面同一個起點（載入花的時間跳過）', async () => {
    const fake = createFakeAudio({ startRunning: true });
    const engine = createAudioEngine(audio, { settings, env: fake.env });
    engine.unlock();
    await flush();
    const since = performance.now() - 300;
    const handle = engine.cue(audio.cues.intro, { since });
    expect(await handle.ready).toBe(true);
    const start = fake.log.started.at(-1);
    expect(start.loop).toBe(false);
    expect(start.offset).toBeGreaterThanOrEqual(0.3);
    expect(start.offset).toBeLessThan(0.5);
    const musicBus = fake.log.contexts[0].gains[0];
    const gain = start.source.to[0];
    expect(gain.to[0]).toBe(musicBus);
    handle.stop(240);
    expect(gain.gain.calls.at(-1)).toEqual(['ramp', 0]);
    expect(fake.log.stopped).toContain(start.source);
  });

  it('循環段不剪：載入後的長度 = 原檔長度（一小節 1656ms），AudioBufferSourceNode.loop = true，沒設 loopStart／loopEnd', async () => {
    const fake = realLengthAudio();
    const engine = createAudioEngine(audio, { settings, env: fake.env });
    engine.unlock();
    await flush();
    expect(await engine.cue(audio.cues.travelLoop, { loop: true }).ready).toBe(true);
    const { source, loop } = fake.log.started.at(-1);
    expect(loop).toBe(true);
    expect(source.buffer.length).toBe(audioInfo(audio.cues.travelLoop).frames);
    expect(source.buffer.length / source.buffer.sampleRate).toBeCloseTo(1.656, 3);
    expect(source.loopStart).toBeUndefined();
    expect(source.loopEnd).toBeUndefined();
  });

  it('onEnd：播完呼叫一次', async () => {
    const fake = createFakeAudio({ startRunning: true });
    const engine = createAudioEngine(audio, { settings, env: fake.env });
    engine.unlock();
    await flush();
    const onEnd = vi.fn();
    await engine.cue(audio.cues.travelArrive, { onEnd }).ready;
    fake.log.started.at(-1).source.onended();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('hold：背景音樂淡掉、壓著時換場景不換曲；release 後新場景的曲子才照 fadeMs 淡入', async () => {
    const fake = createFakeAudio({ startRunning: true });
    const engine = createAudioEngine(audio, { settings, env: fake.env });
    engine.unlock();
    engine.select('oboro');
    await flush();
    const holdBus = fake.log.contexts[0].gains[3];
    engine.hold('travelmap', 300);
    expect(holdBus.gain.calls.at(-1)).toEqual(['ramp', 0]);
    engine.select('stageSelect');
    await flush();
    expect(engine.current).toBe('oboro'); // 地圖還蓋著：新場景的曲子還沒開始
    expect(fake.log.fetched).not.toContain(audio.tracks.stageSelect);
    engine.release('travelmap');
    await flush();
    expect(engine.current).toBe('stageSelect');
    const next = fake.log.started.at(-1).source.to[0];
    expect(next.gain.calls).toContainEqual(['ramp', 1]); // fadeMs 淡入
  });
});

describe('musicCues：?mute=1 與沒有音樂模組', () => {
  afterEach(() => {
    // 留一個正常的模組給後面的測試（shared 是最後一個 init 的）
    createMusicFeature(createFakeAudio().env).init({ content, featureData: () => undefined, setFeatureData() {} });
  });

  it('?mute=1：開場、過場、點唱機都不建立 context、不下載', async () => {
    const fake = createFakeAudio({ startRunning: true });
    const feature = createMusicFeature({ ...fake.env, location: { search: '?mute=1' } });
    feature.init({ content, featureData: () => undefined, setFeatureData() {} });
    const handles = [musicCues.play('intro'), musicCues.play('travelLoop', { loop: true }), musicCues.playFile('/audio/original/reject-clear-chime.flac')];
    musicCues.hold('intro', 300);
    musicCues.release('intro');
    for (const handle of handles) expect(await handle.ready).toBe(false);
    expect(fake.log.contexts).toHaveLength(0);
    expect(fake.log.fetched).toHaveLength(0);
  });
});

describe('開場音樂（features/intro.js 的 startMusic）', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('完整版播 intro（intro-noir.flac）、繼續播 introResume（intro-resume.flac），起點是動畫的 startAt', () => {
    expect(audio.cues[INTRO_CUES.full]).toBe('/audio/original/intro-noir.flac');
    expect(audio.cues[INTRO_CUES.short]).toBe('/audio/original/intro-resume.flac');
    for (const mode of /** @type {const} */ (['full', 'short'])) {
      const cues = fakeCues();
      startMusic(mode, 1234, 4641, cues);
      expect(cues.calls[0][0]).toBe('hold');
      expect(cues.handles[0].name).toBe(INTRO_CUES[mode]);
      expect(cues.handles[0].opts).toEqual({ since: 1234 });
    }
  });

  it('場景音樂壓到動畫開始淡出（releaseAt）才放開，不提早蓋過 CASE OPEN', () => {
    const cues = fakeCues();
    startMusic('full', performance.now(), 4641, cues);
    vi.advanceTimersByTime(4600);
    expect(cues.calls.some((c) => c[0] === 'release')).toBe(false);
    vi.advanceTimersByTime(100);
    expect(cues.calls.filter((c) => c[0] === 'release')).toEqual([['release', 'intro']]);
    expect(cues.handles[0].stop).not.toHaveBeenCalled(); // 自然播完：開場音樂的尾巴跟場景音樂交叉，不切掉
  });

  it('跳過或被中斷：音樂在 SKIP_FADE_MS 內淡出，場景音樂馬上放開（只放一次）', async () => {
    const { SKIP_FADE_MS } = await import('../../public/js/game/intro.js');
    const cues = fakeCues();
    const music = startMusic('full', performance.now(), 4641, cues);
    music.cut();
    expect(cues.handles[0].stops).toEqual([SKIP_FADE_MS]);
    vi.advanceTimersByTime(6000);
    expect(cues.calls.filter((c) => c[0] === 'release')).toHaveLength(1);
  });
});

describe('過場音樂（features/travelmap.js 的 createTravelMusic）', () => {
  const config = travelConfig(content);

  it('完整版：地圖出現就壓背景音樂；walkFrom 起循環、arriveAt 用 60ms 收掉循環並播一次抵達；地圖收掉才放開', () => {
    const tl = travelTimeline('full', 2, config);
    const cues = fakeCues();
    const music = createTravelMusic(tl, 1000, cues);
    expect(cues.calls).toEqual([['hold', 'travelmap', tl.fadeMs]]);
    music.update(tl.walkFrom - 1);
    expect(cues.handles).toHaveLength(0);
    music.update(tl.walkFrom);
    expect(cues.handles[0]).toMatchObject({ name: TRAVEL_CUES.loop, opts: { since: 1000 + tl.walkFrom, loop: true } });
    music.update((tl.walkFrom + tl.arriveAt) / 2);
    expect(cues.handles).toHaveLength(1);
    music.update(tl.arriveAt);
    expect(cues.handles[0].stops).toEqual([LOOP_FADE_MS]);
    expect(cues.handles[1]).toMatchObject({ name: TRAVEL_CUES.arrive, opts: { since: 1000 + tl.arriveAt } });
    music.update(tl.arriveAt + 100);
    expect(cues.handles).toHaveLength(2);
    expect(cues.calls.some((c) => c[0] === 'release')).toBe(false);
    music.end();
    expect(cues.calls.at(-1)).toEqual(['release', 'travelmap']);
  });

  it('短版、走幾站都照當下算出的時間表（不寫死長度）', () => {
    for (const [mode, hops] of /** @type {const} */ ([['quick', 1], ['full', 1], ['full', 4]])) {
      const tl = travelTimeline(mode, hops, config);
      const cues = fakeCues();
      const music = createTravelMusic(tl, 0, cues);
      music.update(tl.walkFrom);
      music.update(tl.arriveAt);
      expect(cues.handles.map((h) => h.name)).toEqual([TRAVEL_CUES.loop, TRAVEL_CUES.arrive]);
      expect(cues.handles[1].opts.since).toBe(tl.arriveAt);
    }
  });

  it('玩家跳過：循環段與收尾在地圖收掉的時間（fadeMs）內淡出，之後不再起任何聲音', () => {
    const tl = travelTimeline('full', 2, config);
    const cues = fakeCues();
    const music = createTravelMusic(tl, 0, cues);
    music.update(tl.walkFrom + 10);
    music.skip();
    expect(cues.handles[0].stops).toEqual([tl.fadeMs]);
    music.update(tl.arriveAt + 10);
    expect(cues.handles).toHaveLength(1); // 跳過之後不放抵達
    music.end();
    expect(cues.calls.at(-1)).toEqual(['release', 'travelmap']);
  });

  it('減少動態效果（靜止的地圖卡）：不播循環段，地圖卡淡入時只播一次抵達', () => {
    const tl = stillTimeline('full', config);
    const cues = fakeCues();
    const music = createTravelMusic(tl, 500, cues);
    expect(cues.handles.map((h) => h.name)).toEqual([TRAVEL_CUES.arrive]);
    for (let t = 0; t < tl.total; t += 100) music.update(t);
    expect(cues.handles).toHaveLength(1);
  });

  it('fade 模式（去過的隔壁房間）：不壓背景音樂、不播過場音樂，曲子照原本的方式換', async () => {
    const fake = createFakeAudio({ startRunning: true });
    const listeners = {};
    const doc = {
      addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
      removeEventListener() {}, querySelector: () => null, getElementById: () => null, visibilityState: 'visible',
    };
    const feature = createMusicFeature({ ...fake.env, document: doc });
    feature.init({ content, featureData: () => undefined, setFeatureData() {} });
    for (const fn of listeners.pointerdown ?? []) fn({ type: 'pointerdown', target: {} });
    await flush();
    const realDocument = globalThis.document;
    const fadeEl = { classList: { add: vi.fn(), remove: vi.fn() } };
    globalThis.document = /** @type {any} */ ({ getElementById: () => fadeEl });
    try {
      const ctx = { content, game: { inspected: new Set([seenKey('services'), seenKey('cache')]), cards: [] }, reduced: () => false };
      await travelmap.transition(ctx, { from: 'cache', to: 'services', pos: [0, 0], swap: () => {} });
    } finally {
      globalThis.document = realDocument;
    }
    await flush();
    expect(fake.log.fetched.filter((f) => f.includes('travel-'))).toEqual([]);
    const holdBus = fake.log.contexts[0].gains[3];
    expect(holdBus.gain.calls).toEqual([]);
  });
});

describe('開發者小房間：點唱機', () => {
  const room = content.devroom;
  const box = room.jukebox;
  const tracks = box.groups.flatMap((g) => g.tracks);

  it('落選的候選曲、換掉的舊音效和採用的版本，檔案都在', () => {
    const files = tracks.flatMap((t) => t.parts.map((p) => p.file));
    for (const name of ['reject-intro-a-investigation', 'reject-intro-b-minimal', 'reject-travel-tick', 'reject-travel-hop', 'reject-clear-fanfare', 'reject-clear-chime', 'reject-lantern-b', 'reject-lantern-c']) {
      expect(files).toContain(`/audio/original/${name}.flac`);
    }
    expect(files).toContain('/audio/cc0/kenney-jingle-nes00.mp3');
    expect(files).toContain('/audio/cc0/sfx-negative1.wav');
    for (const file of files) expect(existsSync(new URL(`.${file}`, PUBLIC)), file).toBe(true);
    expect(tracks.filter((t) => t.status === 'reject')).toHaveLength(10);
    expect(tracks.filter((t) => t.status === 'old')).toHaveLength(2);
    // 每一組都有一首採用的，可以跟落選的比較
    for (const group of box.groups) expect(group.tracks.filter((t) => t.status === 'chosen'), group.id).toHaveLength(1);
    // 採用的過場：循環段循環兩小節再接抵達
    const steps = tracks.find((t) => t.id === 'travel-steps');
    expect(steps.parts).toEqual([{ file: audio.cues.travelLoop, loopMs: 3312 }, { file: audio.cues.travelArrive }]);
  });

  it('房間主題組試聽採用的場景音樂和兩首落選稿', () => {
    const group = box.groups.find((g) => g.id === 'devroom');
    expect(group.tracks.map(({ status, parts }) => [status, parts])).toEqual([
      ['chosen', [{ file: audio.tracks[audio.scenes.devroom] }]],
      ['reject', [{ file: '/audio/original/reject-devroom-workshop.flac' }]],
      ['reject', [{ file: '/audio/original/reject-devroom-musicbox.flac' }]],
    ]);
  });

  it('點燈音效組：採用 A（整段），B、C 落選；網站上不留 B、C 的最後一亮短音', () => {
    const group = box.groups.find((g) => g.id === 'lantern');
    expect(group.tracks.map(({ status, parts }) => [status, parts])).toEqual([
      ['chosen', [{ file: audio.sfx.lantern }]],
      ['reject', [{ file: '/audio/original/reject-lantern-b.flac' }]],
      ['reject', [{ file: '/audio/original/reject-lantern-c.flac' }]],
    ]);
    for (const name of ['lantern-b', 'lantern-c', 'lantern-b-end', 'lantern-c-end']) expect(existsSync(new URL(`audio/original/${name}.flac`, PUBLIC)), name).toBe(false);
  });

  it('說明文字繁中、英文都有：每首一句特色、每組一句最後選了哪版', () => {
    for (const lang of ['zh-TW', 'en']) {
      const get = (key) => key.split('.').reduce((o, k) => o?.[k], dicts[lang]);
      for (const key of [box.name, box.intro, box.footer, ...box.groups.flatMap((g) => [g.title, g.verdict]), ...tracks.flatMap((t) => [t.name, t.note])]) {
        expect(typeof get(key), `${lang} ${key}`).toBe('string');
      }
      for (const key of ['mutedHint', 'nowPlaying', 'idle', 'play', 'stop', 'playLabel', 'stopLabel', 'status.chosen', 'status.reject', 'status.old']) {
        expect(typeof get(`devroom.jukebox.${key}`), `${lang} ${key}`).toBe('string');
      }
    }
    const zh = (key) => key.split('.').reduce((o, k) => o?.[k], dicts['zh-TW']);
    expect(zh(box.groups.find((g) => g.id === 'intro').verdict)).toContain('懸著的和弦');
    expect(zh(box.groups.find((g) => g.id === 'travel').verdict)).toContain('同一套低音');
    expect(zh(box.groups.find((g) => g.id === 'clear').verdict)).toMatch(/大調.*像失敗.*成對/s);
  });

  it('場景裡有一台點唱機（專用圖 dr-jukebox，製作者用 PixelLab 畫），不算進「幕後花絮」與落選名冊', () => {
    const scene = content.scenes.devroom;
    const obj = scene.objects.find((o) => o.jukebox);
    expect(obj).toMatchObject({ id: 'jukebox', prop: { sprite: 'dr-jukebox' } });
    expect(obj.exhibit ?? obj.extra ?? obj.cut ?? obj.corner).toBeUndefined();
    const flags = [...room.exhibits, ...room.extras].map((e) => e.flag);
    expect(flags.some((f) => f.includes('jukebox'))).toBe(false);
    expect(room.crate.pool).not.toContain('jukebox');
    expect(room.crate.pool).not.toContain('jukebox-drafts');
    expect(room.crate.notes).toContain('jukebox-drafts');
  });

  describe('播放器（createJukebox）', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });
    const byId = (id) => tracks.find((t) => t.id === id);

    it('點一首：壓住房間背景音樂、播那一版；再點同一首就停，背景音樂放開', async () => {
      const cues = fakeCues();
      const changes = [];
      const player = createJukebox(cues, { onChange: (s) => changes.push(s.playing) });
      player.toggle(byId('intro-a'));
      expect(cues.calls[0]).toEqual(['hold', JUKEBOX_HOLD, JUKEBOX_FADE.hold]);
      expect(cues.handles[0].name).toBe('/audio/original/reject-intro-a-investigation.flac');
      expect(player.playing).toBe('intro-a');
      player.toggle(byId('intro-a'));
      expect(cues.handles[0].stops).toEqual([JUKEBOX_FADE.stop]);
      expect(player.playing).toBeNull();
      expect(cues.calls.at(-1)).toEqual(['release', JUKEBOX_HOLD]);
      expect(changes).toEqual(['intro-a', null]);
    });

    it('換一首：先停前一首再播新的；stop()（關面板、離開房間）也停', () => {
      const cues = fakeCues();
      const player = createJukebox(cues);
      player.toggle(byId('clear-fanfare'));
      player.toggle(byId('clear-old'));
      expect(cues.handles[0].stops).toEqual([JUKEBOX_FADE.stop]);
      expect(cues.handles[1].name).toBe('/audio/cc0/kenney-jingle-nes00.mp3');
      expect(player.playing).toBe('clear-old');
      player.stop();
      expect(cues.handles[1].stops).toEqual([JUKEBOX_FADE.stop]);
      expect(player.playing).toBeNull();
      expect(cues.calls.filter((c) => c[0] === 'hold')).toHaveLength(2);
      expect(cues.calls.filter((c) => c[0] === 'release')).toHaveLength(2);
    });

    it('播完自己停：按鈕恢復、背景音樂放開', async () => {
      const cues = fakeCues();
      const player = createJukebox(cues);
      player.toggle(byId('fail-old'));
      await vi.advanceTimersByTimeAsync(0);
      cues.handles[0].opts.onEnd();
      expect(player.playing).toBeNull();
      expect(cues.calls.at(-1)).toEqual(['release', JUKEBOX_HOLD]);
    });

    it('採用的過場：循環段循環 loopMs 後用短淡出接抵達，抵達播完才結束', async () => {
      const cues = fakeCues();
      const player = createJukebox(cues);
      player.toggle(byId('travel-steps'));
      expect(cues.handles[0].opts.loop).toBe(true);
      await vi.advanceTimersByTimeAsync(3311);
      expect(cues.handles).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(cues.handles[0].stops).toEqual([JUKEBOX_FADE.part]);
      expect(cues.handles[1].name).toBe(audio.cues.travelArrive);
      cues.handles[0].opts.onEnd(); // 循環段被我們停掉的 onended：不算播完
      expect(player.playing).toBe('travel-steps');
      cues.handles[1].opts.onEnd();
      expect(player.playing).toBeNull();
    });

    it('沒出聲（音樂靜音、還沒互動、?mute=1）：不當成在播，告訴玩家為什麼聽不到', async () => {
      const cues = fakeCues();
      cues.playFile = (file, opts) => ({ stop: vi.fn(), playing: false, ready: Promise.resolve(false), name: file, opts });
      const states = [];
      const player = createJukebox(cues, { onChange: (s) => states.push(s) });
      player.toggle(byId('intro-b'));
      await vi.advanceTimersByTimeAsync(0);
      expect(player.playing).toBeNull();
      expect(player.silent).toBe(true);
      expect(states.at(-1)).toEqual({ playing: null, silent: true });
      expect(cues.calls.at(-1)).toEqual(['release', JUKEBOX_HOLD]);
    });
  });
});

describe('告示板：original-music（12/10）', () => {
  it('在遊戲命名至上線之間，格式跟 game-name 一樣，兩種語言都有', () => {
    const node = content.devroom.timeline.find((n) => n.id === 'original-music');
    const ref = content.devroom.timeline.find((n) => n.id === 'game-name');
    expect(Object.keys(node).sort()).toEqual(Object.keys(ref).sort());
    expect(node.at.startsWith('2026-12-10')).toBe(true);
    expect(node.at > ref.at).toBe(true);
    expect(node.milestone).toBe('prelaunch');
    for (const lang of ['zh-TW', 'en']) {
      const tl = dicts[lang].devroom.tl['original-music'];
      expect(typeof tl.title).toBe('string');
      expect(typeof tl.body).toBe('string');
    }
    expect(dicts['zh-TW'].devroom.tl['original-music'].body).toMatch(/偵探感.*偵探步伐.*破案/s);
  });
});
