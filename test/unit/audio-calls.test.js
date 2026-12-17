// @ts-check
// 用固定的操作腳本驅動 createAudioEngine，檢查聲源、接線、淡入淡出、下載和狀態回報。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAudioEngine } from '../../public/js/engine/audio.js';
import { audioBuses, flush } from '../helpers/fake-audio.js';

/** 固定的音訊設定（不讀 content/，內容改了也不影響這份記錄）。 */
const AUDIO = {
  tracks: {
    title: '/audio/cc0/title.mp3',
    lobby: ['/audio/cc0/lobby.ogg', '/audio/cc0/lobby.mp3'],
    loopy: '/audio/cc0/loopy.mp3',
  },
  fullLoopTracks: ['loopy'],
  sfx: {
    select: '/audio/cc0/select.mp3',
    clear: '/audio/cc0/clear.mp3',
    lantern: '/audio/original/lantern.wav',
    broken: '/audio/cc0/broken.mp3',
  },
  fadeMs: 400,
};
const SETTINGS = { music: 0.5, sfx: 0.25, musicMuted: false, sfxMuted: false };

/**
 * 會記帳的假 Web Audio。每個節點有編號（gain1、src2…），每一次方法呼叫與屬性設定都記成一行字。
 * @param {{ failDecode?: string[], canOpus?: boolean }} [opts]
 */
function recorder({ failDecode = [], canOpus = true } = {}) {
  /** @type {string[]} */
  const log = [];
  /** @type {Map<string, any>} 節點編號 → 節點 */
  const nodes = new Map();
  let next = 0;
  const fmt = (/** @type {any} */ v) => {
    if (typeof v === 'function') return 'fn';
    if (v && typeof v === 'object' && '$id' in v) return v.$id;
    if (typeof v === 'number') return String(Math.round(v * 1e6) / 1e6);
    return v === undefined ? '-' : String(v);
  };
  const say = (/** @type {string} */ who, /** @type {string} */ what, /** @type {any[]} */ ...args) => {
    log.push([who, what, ...args.map(fmt)].join(' '));
  };

  class Param {
    constructor(/** @type {string} */ id, value = 1) { this.$id = id; this.v = value; }
    get value() { return this.v; }
    set value(v) { say(this.$id, '=', v); this.v = v; }
    setValueAtTime(/** @type {number} */ v, /** @type {number} */ t) { say(this.$id, 'set', v, t); this.v = v; }
    linearRampToValueAtTime(/** @type {number} */ v, /** @type {number} */ t) { say(this.$id, 'ramp', v, t); }
    setTargetAtTime(/** @type {number} */ v, /** @type {number} */ t, /** @type {number} */ k) { say(this.$id, 'target', v, t, k); this.v = v; }
    cancelScheduledValues(/** @type {number} */ t) { say(this.$id, 'cancel', t); }
  }

  /** 節點：方法呼叫與屬性設定都記下來。 @param {string} kind */
  function node(kind) {
    const id = `${kind}${++next}`;
    /** @type {Record<string, any>} */
    const self = {
      $id: id,
      to: [],
      connect(/** @type {any} */ to) { this.to.push(to); say(id, 'connect', to); },
      disconnect() { say(id, 'disconnect'); },
      start(/** @type {number} */ at, /** @type {number} */ offset) { say(id, 'start', at, offset); },
      stop(/** @type {number} */ at) { say(id, 'stop', at); },
    };
    if (kind === 'gain') self.gain = new Param(`${id}.gain`);
    const proxy = new Proxy(self, {
      set(target, key, value) {
        say(id, `${String(key)}=`, value);
        target[/** @type {string} */ (key)] = value;
        return true;
      },
    });
    nodes.set(id, proxy);
    return proxy;
  }

  const clock = { t: 1000 };
  /** @type {any} */
  let context = null;
  class FakeContext {
    constructor() {
      say('ctx', 'new');
      this.state = 'suspended';
      this.currentTime = 0;
      this.destination = { $id: 'dest' };
      /** @type {Function[]} */ this.listeners = [];
      context = this;
    }
    addEventListener(/** @type {string} */ type, /** @type {Function} */ fn) { say('ctx', 'listen', type); this.listeners.push(fn); }
    resume() {
      say('ctx', 'resume');
      this.state = 'running';
      for (const fn of this.listeners) fn();
      return Promise.resolve();
    }
    suspend() {
      say('ctx', 'suspend');
      this.state = 'suspended';
      for (const fn of this.listeners) fn();
      return Promise.resolve();
    }
    createGain() { const n = node('gain'); say('ctx', 'createGain', n); return n; }
    createBufferSource() { const n = node('src'); say('ctx', 'createBufferSource', n); return n; }
    /** @param {string} bytes 假 fetch 給的就是路徑 */
    decodeAudioData(bytes) {
      say('ctx', 'decode', bytes);
      if (failDecode.includes(bytes)) return Promise.reject(new Error(`cannot decode ${bytes}`));
      // 1 秒、取樣率 100；頭尾各 10 格靜音，讓循環範圍與接縫處理有事做
      const samples = new Float32Array(100).fill(0.5);
      samples.fill(0, 0, 10);
      samples.fill(0, 90);
      samples[89] = -0.5;
      return Promise.resolve({ $id: `buf(${bytes})`, length: 100, sampleRate: 100, numberOfChannels: 1, getChannelData: () => samples });
    }
  }

  const fetch = async (/** @type {string} */ path, /** @type {any} */ init) => {
    say('net', 'fetch', path, init?.priority);
    return { ok: true, status: 200, arrayBuffer: async () => path };
  };
  const env = {
    AudioContext: FakeContext,
    fetch,
    performance: { now: () => clock.t },
    document: { createElement: () => ({ canPlayType: () => (canOpus ? 'probably' : '') }) },
  };
  return {
    env, log, clock, say, nodes,
    get ctx() { return context; },
    /** 時間往前走（秒）：AudioContext 與 performance 一起。 @param {number} s */
    advance(s) {
      clock.t += s * 1000;
      if (context) context.currentTime += s;
    },
  };
}

/** 讓某個聲源像播完一樣觸發 onended。 @param {any} source */
const ended = (source) => source.onended();

afterEach(() => { vi.restoreAllMocks(); });

describe('播放器的呼叫記錄（假 Web Audio）', () => {
  it.each([
    { canOpus: true, failOpus: false, expected: ['ogg'] },
    { canOpus: true, failOpus: true, expected: ['ogg', 'mp3'] },
    { canOpus: false, failOpus: false, expected: ['mp3'] },
  ])('音效與片段沿用背景曲的格式備援：%j', async ({ canOpus, failOpus, expected }) => {
    const files = (/** @type {string} */ name) => ['ogg', 'mp3'].map((ext) => `/audio/original/${name}.${ext}`);
    const rec = recorder({ canOpus, failDecode: failOpus ? [files('voice')[0], files('cue')[0]] : [] });
    const engine = createAudioEngine({ tracks: {}, sfx: { voice: files('voice'), legacy: '/audio/cc0/legacy.wav' } }, {
      settings: SETTINGS, env: /** @type {any} */ (rec.env),
    });
    engine.unlock();
    await flush();
    engine.warm('voice');
    expect(await engine.voice('voice').ready).toBe(true);
    await engine.play('voice'); // 共用 warm 解碼好的備援格式
    expect(await engine.cue(files('cue')).ready).toBe(true);
    await engine.play('legacy');
    expect(await engine.cue('/audio/cc0/legacy.wav').ready).toBe(true);
    const downloads = rec.log.filter((entry) => entry.startsWith('net fetch'));
    expect(downloads).toEqual([
      ...['voice', 'cue'].flatMap((name) => expected.map((ext) => `net fetch /audio/original/${name}.${ext} -`)),
      'net fetch /audio/cc0/legacy.wav -',
      'net fetch /audio/cc0/legacy.wav -',
    ]);
  });

  it('解鎖 → 壓住 → 開場片段循環與收尾 → 放開換曲 → 預抓 → 音效與壓低 → 長音效淡出 → 過場 → 音量 → 切到背景再回來', async () => {
    const rec = recorder({ failDecode: ['/audio/cc0/broken.mp3', '/audio/original/missing.wav'] });
    const { log, say } = rec;
    vi.spyOn(console, 'warn').mockImplementation((msg) => { say('warn', String(msg)); });
    const engine = createAudioEngine(AUDIO, {
      settings: SETTINGS,
      env: /** @type {any} */ (rec.env),
      onStatus: (s) => say('status', `${s.available}/${s.unlocked}/${s.state}/${s.track}/${s.desired}/${s.music}/${s.musicMuted}`),
    });
    /** @param {any} node @param {string} method */
    const recorded = (node, method) => log.filter((line) => line === `${node.$id} ${method}` || line.startsWith(`${node.$id} ${method} `))
      .map((line) => line.slice(node.$id.length + method.length + 1).trim());
    /** @param {any} handle @param {boolean} ready */
    const expectHandle = async (handle, ready) => {
      expect(await handle.ready).toBe(ready);
      expect(handle.playing).toBe(ready);
    };

    engine.select('title');
    engine.hold('intro');
    engine.unlock({ create: false });
    const early = engine.cue('/audio/original/intro-loop.wav');
    await expectHandle(early, false);
    await flush();

    expect(rec.ctx).toBeNull();
    engine.unlock();
    await flush();
    const buses = audioBuses([...rec.nodes.values()], rec.ctx.destination);
    expect(buses.music.to).toEqual([rec.ctx.destination]);
    expect(buses.sfx.to).toEqual([rec.ctx.destination]);
    expect(buses.background.to).toEqual([buses.hold]);
    expect(buses.hold.to).toEqual([buses.music]);
    expect([buses.music.gain.value, buses.sfx.gain.value, buses.hold.gain.value]).toEqual([0.5, 0.25, 0]);
    expect(rec.ctx.state).toBe('running');

    rec.advance(1);
    const loop = engine.cue('/audio/original/intro-loop.wav', { since: rec.clock.t - 2500, loop: true });
    await flush();
    await expectHandle(loop, true);
    const loopSource = findSource(rec, '/audio/original/intro-loop.wav');
    expect(loopSource.loop).toBe(true);
    expect(loopSource.to[0].to).toEqual([buses.music]);
    expect(recorded(loopSource, 'start')).toEqual(['1 0.5']);

    rec.advance(0.5);
    /** @type {string[]} */
    const endings = [];
    const tail = engine.cue('/audio/original/intro-end.wav', { since: rec.clock.t - 200, onEnd: () => endings.push('tail') });
    await flush();
    await expectHandle(tail, true);
    loop.stop(200);
    loop.stop(200);
    expect(loop.playing).toBe(false);
    expect(recorded(loopSource, 'stop')).toEqual(['1.7']);
    const tailSource = findSource(rec, '/audio/original/intro-end.wav');
    expect(recorded(tailSource, 'start')).toEqual(['1.5 0.2']);
    expect(tailSource.loop).toBe(false);
    ended(tailSource);
    expect(endings).toEqual(['tail']);
    const late = engine.cue('/audio/original/intro-end.wav', { since: rec.clock.t - 5000 });
    await flush();
    await expectHandle(late, false);
    const broken = engine.cue('/audio/original/missing.wav');
    await flush();
    await expectHandle(broken, false);

    rec.advance(0.25);
    engine.release('intro');
    await flush();
    await flush();

    rec.advance(2);
    engine.select('lobby');
    await flush();
    await flush();

    engine.prefetch('loopy');
    engine.prefetch('loopy');
    await flush();
    rec.advance(1);
    engine.select('loopy');
    await flush();
    await flush();
    const lobby = findSource(rec, '/audio/cc0/lobby.ogg');
    const loopy = findSource(rec, '/audio/cc0/loopy.mp3');
    expect(log.filter((line) => line.startsWith('net fetch /audio/cc0/loopy.mp3'))).toEqual(['net fetch /audio/cc0/loopy.mp3 low']);
    expect(log).not.toContain('net fetch /audio/cc0/lobby.mp3 -');
    expect(loopy.loop).toBe(true);
    expect(lobby.to[0].to).toEqual([buses.background]);
    expect(recorded(lobby.to[0].gain, 'ramp')).toEqual(['1 4.15', '0 5.15']);
    expect(recorded(lobby, 'stop')).toEqual(['5.15']);
    ended(lobby);
    expect(recorded(lobby, 'disconnect')).toEqual(['']);
    expect(engine.current).toBe('loopy');

    rec.advance(1);
    await engine.play('select');
    await engine.play('select');
    rec.advance(0.1);
    await engine.play('select');
    await engine.play('clear');
    await engine.play('nope');
    const clear = findSource(rec, '/audio/cc0/clear.mp3');
    expect(clear.to).toEqual([buses.sfx]);
    ended(clear);
    expect(recorded(buses.background.gain, 'target')).toEqual(['0.3 5.85 0.015', '1 5.85 0.025']);
    expect([...rec.nodes.values()].filter((node) => node.buffer?.$id === 'buf(/audio/cc0/select.mp3)')).toHaveLength(2);
    await engine.play('broken');

    rec.advance(1);
    engine.warm('lantern');
    engine.warm('lantern');
    await flush();
    const lantern = engine.voice('lantern', { since: rec.clock.t - 300 });
    await expectHandle(lantern, true);
    lantern.stop(150);
    expect(lantern.playing).toBe(false);
    const voice = findSource(rec, '/audio/original/lantern.wav');
    expect(voice.to[0].to).toEqual([buses.sfx]);
    expect(recorded(voice, 'start')).toEqual(['6.85 0.3']);
    expect(recorded(voice, 'stop')).toEqual(['7']);
    const quick = engine.voice('lantern');
    await expectHandle(quick, true);
    const quickSource = findLastSource(rec);
    quick.stop();
    expect(recorded(quickSource, 'stop')).toEqual(['6.85']);
    const gone = engine.voice('lantern', { since: rec.clock.t - 4000 });
    await expectHandle(gone, false);
    const ghost = engine.voice('nope');
    await expectHandle(ghost, false);
    const brokenVoice = engine.voice('broken');
    await expectHandle(brokenVoice, false);
    const natural = engine.voice('lantern');
    await expectHandle(natural, true);
    ended(findLastSource(rec));
    expect(natural.playing).toBe(false);
    expect(log.filter((line) => line.startsWith('net fetch /audio/original/lantern.wav'))).toHaveLength(1);

    rec.advance(1);
    engine.hold('travel', 300);
    engine.hold('travel', 300);
    expect(engine.held).toBe(true);
    expect(recorded(buses.hold.gain, 'ramp').at(-1)).toBe('0 8.15');
    engine.select('title');
    await flush();
    expect(engine.current).toBe('loopy');
    engine.release('travel');
    await flush();
    await flush();

    rec.advance(1);
    engine.hold('peek');
    engine.release('peek');
    engine.release('peek');
    expect(engine.current).toBe('title');
    expect(recorded(buses.hold.gain, 'ramp').at(-1)).toBe('1 9.25');

    engine.setSettings({ music: 0.8, sfx: 0.1, musicMuted: true, sfxMuted: false });
    const mutedCue = engine.cue('/audio/original/intro-loop.wav');
    await expectHandle(mutedCue, false);
    expect([buses.music.gain.value, buses.sfx.gain.value]).toEqual([0, 0.1]);
    engine.setSettings(SETTINGS);

    engine.setHidden(true);
    await flush();
    expect(rec.ctx.state).toBe('suspended');
    const hiddenCue = engine.cue('/audio/original/intro-loop.wav');
    await expectHandle(hiddenCue, false);
    engine.unlock();
    engine.setHidden(false);
    await flush();
    expect(rec.ctx.state).toBe('running');
    expect(engine).toMatchObject({ unlocked: true, created: true, current: 'title' });
    expect(log.filter((line) => line.startsWith('warn '))).toEqual([
      'warn Audio: /audio/original/missing.wav: cannot decode /audio/original/missing.wav',
      'warn Audio: broken: cannot decode /audio/cc0/broken.mp3',
    ]);
  });

  it('沒有 Web Audio、或建立 AudioContext 失敗：只警告一次，之後什麼都不做', async () => {
    const lines = [];
    vi.spyOn(console, 'warn').mockImplementation((msg) => { lines.push(`warn ${msg}`); });
    const none = createAudioEngine(AUDIO, { settings: SETTINGS, env: /** @type {any} */ ({ fetch: async () => ({ ok: false }) }), onStatus: (s) => lines.push(`status ${s.available}/${s.state}`) });
    none.unlock();
    none.select('title');
    lines.push(`created=${none.created}`);
    class Broken { constructor() { throw new Error('no device'); } }
    const failing = createAudioEngine(AUDIO, { settings: SETTINGS, env: /** @type {any} */ ({ AudioContext: Broken, fetch: async () => ({ ok: false }) }), onStatus: (s) => lines.push(`status ${s.available}/${s.state}`) });
    failing.unlock();
    failing.unlock();
    lines.push(`created=${failing.created}`);
    const handle = failing.cue('/audio/original/intro-loop.wav');
    lines.push(`cue ready=${await handle.ready}`);
    expect(lines.filter((line) => line.startsWith('warn '))).toEqual([
      'warn Audio: unavailable: Web Audio is unsupported', 'warn Audio: unavailable: no device',
    ]);
    expect(lines.filter((line) => line.startsWith('created='))).toEqual(['created=false', 'created=false']);
    expect(lines.at(-1)).toBe('cue ready=false');
  });
});

/** 找播某個檔的聲源（最後一個）。 @param {ReturnType<typeof recorder>} rec @param {string} file */
function findSource(rec, file) {
  const line = rec.log.findLast((l) => / buffer= /.test(l) && l.endsWith(`buf(${file})`));
  if (!line) throw new Error(`no source for ${file}`);
  return rec.nodes.get(line.split(' ')[0]);
}

/** 最後建立的聲源。 @param {ReturnType<typeof recorder>} rec */
function findLastSource(rec) {
  const line = rec.log.findLast((l) => l.startsWith('ctx createBufferSource'));
  return rec.nodes.get(/** @type {string} */ (line).split(' ')[2]);
}
