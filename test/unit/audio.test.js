import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  audioPath, clampVolume, createAudioEngine, defaultSettings, effectiveGain, isIosLike, loopBounds, normalizeSettings, primePlayback, selectTrack, silentWavUri, smoothLoopSeam,
} from '../../public/js/engine/audio.js';
import { content } from '../helpers/content.js';
import { createFakeAudio, flush } from '../helpers/fake-audio.js';

const audio = content.audio;
const PUBLIC = new URL('../../public/', import.meta.url);

describe('音量規則', () => {
  it('預設音量照原版（0.25）；音效沒另外設就跟音樂一樣', () => {
    expect(audio.volume).toBe(0.25);
    expect(defaultSettings(audio)).toEqual({ music: 0.25, sfx: 0.25, musicMuted: false, sfxMuted: false });
    expect(defaultSettings({ volume: 0.4 })).toMatchObject({ music: 0.4, sfx: 0.4 });
    expect(defaultSettings(undefined)).toMatchObject({ music: 0, sfx: 0 });
  });

  it('存檔裡的設定整理成合法的樣子：壞的欄位用預設，不丟掉整份', () => {
    const d = defaultSettings(audio);
    expect(normalizeSettings({ music: 0.6, sfx: 0, musicMuted: true, sfxMuted: false }, d))
      .toEqual({ music: 0.6, sfx: 0, musicMuted: true, sfxMuted: false });
    expect(normalizeSettings({ music: 5, sfx: -1 }, d)).toMatchObject({ music: 1, sfx: 0 });
    expect(normalizeSettings({ music: 'loud', sfx: NaN, musicMuted: 'yes' }, d)).toEqual(d);
    expect(normalizeSettings(undefined, d)).toEqual(d);
    expect(normalizeSettings('x', d)).toEqual(d);
    expect(normalizeSettings({ music: 0.333 }, d).music).toBe(0.33);
  });

  it('靜音時實際音量是 0', () => {
    expect(effectiveGain(0.4, true)).toBe(0);
    expect(effectiveGain(0.4, false)).toBe(0.4);
    expect(clampVolume(2)).toBe(1);
    expect(clampVolume(NaN)).toBe(0);
  });
});

describe('場景對曲子', () => {
  it('每個場景（含新場景 causes、defend、plaza）都排了曲子，曲名都在 tracks 裡', () => {
    for (const id of Object.keys(content.scenes)) expect(audio.scenes, `場景 ${id} 沒排曲子`).toHaveProperty(id);
    for (const id of ['causes', 'defend', 'plaza']) expect(selectTrack(audio, id)).toBeTruthy();
    for (const [scene, track] of Object.entries(audio.scenes)) expect(audio.tracks, `${scene} → ${track}`).toHaveProperty(track);
    for (const track of [audio.title, ...Object.values(audio.replay)]) expect(audio.tracks).toHaveProperty(track);
  });

  it('標題畫面、場景、重播中（單獨設定的場景與預設）各放對的曲子', () => {
    expect(selectTrack(audio, null)).toBe(audio.title);
    expect(selectTrack(audio, 'lobby')).toBe('oboro');
    expect(selectTrack(audio, 'services')).toBe('stageSelect');
    expect(selectTrack(audio, 'services', true)).toBe('rerun');
    expect(selectTrack(audio, 'octgate')).toBe('rerun');
    expect(selectTrack(audio, 'octgate', true)).toBe('battle');
    expect(selectTrack(audio, 'plaza')).toBe('festival');
    expect(selectTrack(audio, 'devroom')).toBe('devroomCandle');
    expect(selectTrack(audio, 'cache')).toBe('nighttide');
  });

  it('沒排的場景、none、曲名不存在、沒有 audio 設定，都是靜音（null）', () => {
    expect(selectTrack(audio, 'nowhere')).toBeNull();
    expect(selectTrack({ tracks: { a: '/audio/cc0/a.mp3' }, scenes: { x: 'none', y: 'ghost' } }, 'x')).toBeNull();
    expect(selectTrack({ tracks: { a: '/audio/cc0/a.mp3' }, scenes: { x: 'none', y: 'ghost' } }, 'y')).toBeNull();
    expect(selectTrack(undefined, 'lobby')).toBeNull();
    expect(selectTrack({ tracks: {}, scenes: { toString: 'a' } }, 'toString')).toBeNull();
  });
});

describe('曲子與授權', () => {
  const files = [...Object.values(audio.tracks).flat(), ...Object.values(audio.sfx).flat()];

  it('只用 public/audio/cc0、public/audio/ccby 與自製的 public/audio/original 的檔案，而且檔案真的存在', () => {
    for (const file of [...files, ...Object.values(audio.cues).flat()]) {
      expect(file, file).toMatch(/^\/audio\/(cc0|ccby|original)\/[\w.-]+\.(mp3|wav|ogg|flac)$/);
      expect(existsSync(new URL(`.${file}`, PUBLIC)), `${file} 不存在`).toBe(true);
      expect(audioPath(file)).toBe(file);
    }
    expect(JSON.stringify(audio)).not.toMatch(/maou|amacha|opentracks/i);
  });

  it('每個用到的 CC BY 曲子都有作者、授權（CC BY 4.0）與來源連結（作者與授權資料在 content/shared/credits.json）', () => {
    const credits = content.credits;
    expect(credits.licenses.ccby4.url).toBe('https://creativecommons.org/licenses/by/4.0/');
    const ccbyTracks = Object.values(audio.tracks).flat().filter((f) => f.startsWith('/audio/ccby/'));
    expect(ccbyTracks.length).toBeGreaterThan(0);
    for (const file of ccbyTracks) {
      const item = credits.items.find((i) => i.file === file || i.alternateFiles?.includes(file));
      expect(item, `${file} 沒有出處`).toBeTruthy();
      expect(item.license).toBe('ccby4');
      expect(item.author).toBeTruthy();
      expect(item.url).toMatch(/^https:\/\//);
    }
  });

  it('audioPath 擋掉 .. 與奇怪的字元', () => {
    expect(audioPath('/audio/../secret')).toBeNull();
    expect(audioPath('/audio/a b.mp3')).toBeNull();
    expect(audioPath('cc0/x')).toBe('/audio/cc0/x.mp3');
    expect(audioPath(5)).toBeNull();
  });

  it('loopBounds：去掉頭尾靜音；整段靜音回傳 null', () => {
    const data = new Float32Array([0, 0, 0.5, 0.5, 0, 0, 0, 0]);
    expect(loopBounds({ length: 8, numberOfChannels: 1, sampleRate: 4, getChannelData: () => data })).toEqual({ start: 0.5, end: 1 });
    expect(loopBounds({ length: 4, numberOfChannels: 1, sampleRate: 4, getChannelData: () => new Float32Array(4) })).toBeNull();
  });

  it('循環接點平順，原來的頭尾與其他取樣位置保持固定', () => {
    const samples = new Float32Array(480).fill(-0.25);
    samples[0] = 0.25;
    const buffer = { length: samples.length, numberOfChannels: 1, sampleRate: 48000, getChannelData: () => samples };
    const bounds = loopBounds(buffer);
    smoothLoopSeam(buffer, bounds);
    expect(loopBounds(buffer)).toEqual(bounds);
    expect(samples[479]).toBe(samples[0]);
    expect(samples[335]).toBe(-0.25);
  });
});

describe('播放器（假的 Web Audio）', () => {
  const settings = { music: 0.25, sfx: 0.25, musicMuted: false, sfxMuted: false };
  const make = (opts) => {
    const fake = createFakeAudio(opts);
    return { ...fake, engine: createAudioEngine(audio, { settings, env: fake.env }) };
  };

  it('瀏覽器能播 Opus 就優先取 Ogg，解碼失敗則改用 MP3', async () => {
    const { env, log } = createFakeAudio({ startRunning: true });
    class Context extends env.AudioContext {
      decodeAudioData(file) {
        if (file.endsWith('.ogg')) return Promise.reject(new Error('decode'));
        return super.decodeAudioData(file);
      }
    }
    const [opus, mp3] = audio.tracks.oboro;
    const engine = createAudioEngine(audio, { settings, env: {
      ...env, AudioContext: Context, document: { createElement: () => ({ canPlayType: () => 'probably' }) },
    } });
    engine.select('oboro');
    engine.unlock();
    await flush();
    expect(log.fetched).toEqual([opus, mp3]);
    expect(engine.current).toBe('oboro');
  });

  it('指定整段循環的場景曲保留頭尾取樣，其他曲子照常剪靜音和平滑接點', async () => {
    const { env, log } = createFakeAudio({ startRunning: true });
    const original = new Float32Array(100).fill(0.2, 2, 98);
    original[0] = -0.001;
    original[97] = -0.2;
    original[99] = 0.0019;
    class Context extends env.AudioContext {
      async decodeAudioData() {
        const samples = original.slice();
        return { length: samples.length, numberOfChannels: 1, sampleRate: 1000, getChannelData: () => samples };
      }
    }
    const engine = createAudioEngine(audio, { settings, env: { ...env, AudioContext: Context } });
    engine.unlock();
    engine.select(selectTrack(audio, 'devroom'));
    await flush();
    const [candle] = log.started;
    expect(candle).toMatchObject({ loop: true, offset: 0, source: { loopStart: 0, loopEnd: 0.1 } });
    expect(candle.buffer.getChannelData(0)).toEqual(original);

    engine.select(selectTrack(audio, 'cache'));
    await flush();
    const [, nighttide] = log.started;
    expect(nighttide).toMatchObject({ loop: true, offset: 0.002, source: { loopStart: 0.002, loopEnd: 0.098 } });
    expect(nighttide.buffer.getChannelData(0)[97]).toBe(original[2]);
  });

  it('下一首只下載一次，選到後才解碼並播放', async () => {
    const { env, log } = createFakeAudio({ startRunning: true });
    const fetches = [];
    const engine = createAudioEngine(audio, { settings, env: {
      ...env, fetch: (file, args) => { fetches.push({ file, args }); return env.fetch(file); },
    } });
    engine.prefetch('stageSelect');
    expect(fetches).toEqual([]);
    engine.unlock();
    engine.prefetch('stageSelect');
    await flush();
    expect(fetches).toMatchObject([{ file: audio.tracks.stageSelect[1], args: { priority: 'low' } }]);
    expect(log.started).toEqual([]);
    engine.select('stageSelect');
    await flush();
    expect(fetches).toHaveLength(1);
    expect(engine.current).toBe('stageSelect');
  });

  it('使用者還沒互動（沒呼叫 unlock）：不建立 AudioContext、不下載、不出聲', async () => {
    const { engine, log } = make();
    engine.select('oboro');
    await engine.play('select');
    await flush();
    expect(engine.unlocked).toBe(false);
    expect(engine.created).toBe(false);
    expect(log.contexts).toHaveLength(0);
    expect(log.fetched).toHaveLength(0);
    expect(log.started).toHaveLength(0);
  });

  it('第一次互動後才開始放：先前選好的曲子會放出來，之後換曲淡出淡入', async () => {
    const { engine, log } = make();
    engine.select('oboro');
    engine.unlock();
    await flush();
    expect(log.contexts).toHaveLength(1);
    expect(engine.unlocked).toBe(true);
    expect(log.fetched).toEqual([audio.tracks.oboro[1]]);
    expect(log.started).toHaveLength(1);
    expect(log.started[0].loop).toBe(true);
    expect(engine.current).toBe('oboro');

    engine.select('stageSelect');
    await flush();
    expect(engine.current).toBe('stageSelect');
    expect(log.started).toHaveLength(2);
    expect(log.stopped).toHaveLength(1); // 舊的那首淡出後停下
  });

  it('同一首不會重播；選 null 就淡出變靜音', async () => {
    const { engine, log } = make({ startRunning: true });
    engine.unlock();
    engine.select('build');
    await flush();
    engine.select('build');
    await flush();
    expect(log.started).toHaveLength(1);
    engine.select(null);
    await flush();
    expect(engine.current).toBeNull();
  });

  it('音效：沒解鎖不放；解鎖後放，太快連按會被擋掉', async () => {
    const { engine, log } = make();
    await engine.play('card');
    await flush();
    expect(log.started).toHaveLength(0);
    engine.unlock();
    await flush();
    await engine.play('card');
    await engine.play('card'); // 同一時間點，被擋
    expect(log.started).toHaveLength(1);
    expect(log.fetched).toContain(audio.sfx.card);
    await engine.play('not-a-sound');
    expect(log.started).toHaveLength(1);
  });

  it('音量與靜音分開兩條：改設定就改對應的 gain', async () => {
    const { engine, log } = make();
    engine.unlock();
    await flush();
    const { music: musicBus, sfx: sfxBus } = log.contexts[0].buses;
    expect(musicBus.gain.value).toBe(0.25);
    expect(sfxBus.gain.value).toBe(0.25);
    engine.setSettings({ music: 0.8, sfx: 0.1, musicMuted: true, sfxMuted: false });
    expect(musicBus.gain.value).toBe(0);
    expect(sfxBus.gain.value).toBe(0.1);
    engine.setSettings({ music: 0.8, sfx: 0.1, musicMuted: false, sfxMuted: true });
    expect(musicBus.gain.value).toBe(0.8);
    expect(sfxBus.gain.value).toBe(0);
  });

  it('沒有 Web Audio 的環境：什麼都不會壞', async () => {
    const engine = createAudioEngine(audio, { settings, env: {} });
    engine.select('oboro');
    engine.unlock();
    await engine.play('select');
    expect(engine.created).toBe(false);
  });

  it('分頁藏起來就暫停，回來再繼續', async () => {
    const { engine, log } = make();
    engine.unlock();
    await flush();
    engine.setHidden(true);
    await flush();
    expect(log.contexts[0].state).toBe('suspended');
    engine.setHidden(false);
    await flush();
    expect(log.contexts[0].state).toBe('running');
  });
});

describe('手機解鎖', () => {
  const settings = { music: 0.25, sfx: 0.25, musicMuted: false, sfxMuted: false };

  it('第一次 resume() 一直不回應：再呼叫 unlock() 會再 resume 一次，第二次才解鎖（以前被還沒結束的第一次擋掉，永遠沒聲音）', async () => {
    const fake = createFakeAudio({ hangFirstResumes: 1 });
    const engine = createAudioEngine(audio, { settings, env: fake.env });
    engine.select('oboro');
    engine.unlock(); // pointerdown：resume() 卡住
    await flush();
    expect(engine.unlocked).toBe(false);
    expect(fake.log.started).toHaveLength(0);
    engine.unlock(); // touchend／click：這次才算使用者啟用
    await flush();
    expect(fake.log.resumeCalls).toBe(2);
    expect(fake.log.contexts).toHaveLength(1);
    expect(engine.unlocked).toBe(true);
    expect(fake.log.started).toHaveLength(1);
  });

  it('unlock({ create: false })：還沒有 AudioContext 就不建，也不碰 audioSession；有了就照常 resume', async () => {
    const audioSession = { type: 'auto' };
    const env = { ...createFakeAudio().env, navigator: { userAgent: 'iPhone', audioSession } };
    const fake = createFakeAudio();
    const engine = createAudioEngine(audio, { settings, env: { ...fake.env, navigator: env.navigator } });
    engine.unlock({ create: false });
    expect(fake.log.contexts).toHaveLength(0);
    expect(audioSession.type).toBe('auto');
    engine.unlock();
    await flush();
    expect(fake.log.contexts).toHaveLength(1);
    expect(audioSession.type).toBe('playback');
  });

  it('iPhone 且有 navigator.audioSession：解鎖時設成 playback；Android、桌機不碰', () => {
    const make = (userAgent, extra = {}) => ({ navigator: { userAgent, audioSession: { type: 'auto' }, ...extra } });
    const iphone = make('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15');
    expect(primePlayback(iphone)).toBe('audioSession');
    expect(iphone.navigator.audioSession.type).toBe('playback');
    const ipad = make('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', { platform: 'MacIntel', maxTouchPoints: 5 });
    expect(isIosLike(ipad)).toBe(true);
    for (const env of [make('Mozilla/5.0 (Linux; Android 14; SM-S918B) Chrome/130 Mobile Safari/537.36'), make('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', { platform: 'MacIntel', maxTouchPoints: 0 })]) {
      expect(primePlayback(env)).toBeNull();
      expect(env.navigator.audioSession.type).toBe('auto');
    }
    expect(primePlayback({})).toBeNull();
  });

  it('舊 iOS 沒有 audioSession：播一段極短的無聲 <audio>（playsinline）；audioSession 設不了也一樣走這條', () => {
    const made = [];
    const document = {
      createElement(tag) {
        const el = { tag, attrs: {}, played: 0, setAttribute(k, v) { this.attrs[k] = v; }, play() { this.played++; return Promise.resolve(); } };
        made.push(el);
        return el;
      },
    };
    const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 12_0 like Mac OS X)';
    expect(primePlayback({ navigator: { userAgent: ua }, document })).toBe('audio');
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ tag: 'audio', played: 1, volume: 0 });
    expect(made[0].attrs).toHaveProperty('playsinline');
    expect(made[0].src).toMatch(/^data:audio\/wav;base64,/);
    const locked = { type: 'auto' };
    Object.defineProperty(locked, 'type', { set() { throw new Error('nope'); }, get: () => 'auto' });
    expect(primePlayback({ navigator: { userAgent: ua, audioSession: locked }, document })).toBe('audio');
  });

  it('無聲 wav 是合法的 RIFF／PCM，很短、全是 0x80', () => {
    const bytes = Buffer.from(silentWavUri().split(',')[1], 'base64');
    expect(bytes.toString('ascii', 0, 4)).toBe('RIFF');
    expect(bytes.toString('ascii', 8, 12)).toBe('WAVE');
    expect(bytes.readUInt32LE(4)).toBe(bytes.length - 8);
    expect(bytes.readUInt32LE(40)).toBe(bytes.length - 44);
    expect(bytes.length).toBeLessThan(1000);
    expect(bytes.subarray(44).every((b) => b === 128)).toBe(true);
  });
});
