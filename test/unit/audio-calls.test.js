// 播放器的呼叫記錄：用一個固定的操作腳本驅動 createAudioEngine，記下假 Web Audio 收到的每一個呼叫與參數
// （建立節點、接線、設 gain、開始與停止聲源、下載、狀態回報、警告），整串跟記好的一樣才算過。
// 自動化測試聽不到聲音，這份記錄是「播放器對 Web Audio 做的事完全沒變」的證據。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAudioEngine } from '../../public/js/engine/audio.js';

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

/** 等排隊中的 Promise 跑完。 */
const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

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
      connect(/** @type {any} */ to) { say(id, 'connect', to); },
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
    const step = (/** @type {string} */ label) => log.push(`--- ${label}`);
    /** 記下把手的狀態 @param {string} label @param {any} handle */
    const show = async (label, handle) => {
      const ready = await handle.ready;
      say('handle', label, `playing=${handle.playing}`, `ready=${ready}`);
    };

    step('沒解鎖：只記下要放的曲子，壓住也只記著');
    engine.select('title');
    engine.hold('intro');
    engine.unlock({ create: false });
    const early = engine.cue('/audio/original/intro-loop.wav');
    await show('early cue', early);
    await flush();

    step('解鎖：建四個 bus、resume');
    engine.unlock();
    await flush();

    step('開場：循環片段（從動畫開始算的位置）');
    rec.advance(1);
    const loop = engine.cue('/audio/original/intro-loop.wav', { since: rec.clock.t - 2500, loop: true });
    await flush();
    await show('loop cue', loop);

    step('開場收尾：非循環片段，播完叫 onEnd；循環段淡出');
    rec.advance(0.5);
    const endings = [];
    const tail = engine.cue('/audio/original/intro-end.wav', { since: rec.clock.t - 200, onEnd: () => endings.push('tail') });
    await flush();
    await show('tail cue', tail);
    loop.stop(200);
    loop.stop(200);
    say('handle', 'loop after stop', `playing=${loop.playing}`);
    ended(findSource(rec, '/audio/original/intro-end.wav'));
    say('onEnd', endings.join(','));
    const late = engine.cue('/audio/original/intro-end.wav', { since: rec.clock.t - 5000 });
    await flush();
    await show('late cue (past the end)', late);
    const broken = engine.cue('/audio/original/missing.wav');
    await flush();
    await show('broken cue', broken);

    step('放開：換到標題曲');
    rec.advance(0.25);
    engine.release('intro');
    await flush();
    await flush();

    step('換場景：淡出舊的、淡入新的（瀏覽器能播 Opus 先拿 Ogg）');
    rec.advance(2);
    engine.select('lobby');
    await flush();
    await flush();

    step('預抓下一首，選到時用預抓的檔');
    engine.prefetch('loopy');
    engine.prefetch('loopy');
    await flush();
    rec.advance(1);
    engine.select('loopy');
    await flush();
    await flush();
    step('舊的那首淡出完');
    ended(findSource(rec, '/audio/cc0/lobby.ogg'));

    step('音效：短間隔內重複的略過；過關壓低背景音樂，播完放回來');
    rec.advance(1);
    await engine.play('select');
    await engine.play('select');
    rec.advance(0.1);
    await engine.play('select');
    await engine.play('clear');
    await engine.play('nope');
    ended(findSource(rec, '/audio/cc0/clear.mp3'));
    await engine.play('broken');

    step('長音效：從動畫開始算的位置，淡出停掉');
    rec.advance(1);
    engine.warm('lantern');
    engine.warm('lantern');
    await flush();
    const lantern = engine.voice('lantern', { since: rec.clock.t - 300 });
    await show('voice', lantern);
    lantern.stop(150);
    say('handle', 'voice after stop', `playing=${lantern.playing}`);
    const quick = engine.voice('lantern');
    await show('voice 2', quick);
    quick.stop();
    const gone = engine.voice('lantern', { since: rec.clock.t - 4000 });
    await show('voice past the end', gone);
    const ghost = engine.voice('nope');
    await show('voice unknown', ghost);
    const brokenVoice = engine.voice('broken');
    await show('voice broken', brokenVoice);
    const natural = engine.voice('lantern');
    await show('voice 3', natural);
    ended(findLastSource(rec));
    say('handle', 'voice 3 ended', `playing=${natural.playing}`);

    step('過場：壓住時換場景先不換曲，放開時直接停掉舊的換新的');
    rec.advance(1);
    engine.hold('travel', 300);
    engine.hold('travel', 300);
    say('held', String(engine.held));
    engine.select('title');
    await flush();
    engine.release('travel');
    await flush();
    await flush();

    step('壓住又放開、曲子沒換：音量淡回來');
    rec.advance(1);
    engine.hold('peek');
    engine.release('peek');
    engine.release('peek');

    step('音量：音樂靜音時片段不播');
    engine.setSettings({ music: 0.8, sfx: 0.1, musicMuted: true, sfxMuted: false });
    const mutedCue = engine.cue('/audio/original/intro-loop.wav');
    await show('muted cue', mutedCue);
    engine.setSettings(SETTINGS);

    step('切到背景：暫停；藏著時片段不播、解鎖不動作；回來再 resume');
    engine.setHidden(true);
    await flush();
    const hiddenCue = engine.cue('/audio/original/intro-loop.wav');
    await show('hidden cue', hiddenCue);
    engine.unlock();
    engine.setHidden(false);
    await flush();
    say('state', `unlocked=${engine.unlocked}`, `created=${engine.created}`, `current=${engine.current}`);

    expect(log).toMatchInlineSnapshot(`
      [
        "status true/false/locked/null/null/0.5/false",
        "--- 沒解鎖：只記下要放的曲子，壓住也只記著",
        "status true/false/locked/null/title/0.5/false",
        "handle early cue playing=false ready=false",
        "--- 解鎖：建四個 bus、resume",
        "ctx new",
        "ctx createGain gain1",
        "ctx createGain gain2",
        "ctx createGain gain3",
        "ctx createGain gain4",
        "gain1 connect dest",
        "gain2 connect dest",
        "gain3 connect gain4",
        "gain4 connect gain1",
        "gain4.gain = 0",
        "gain1.gain = 0.5",
        "gain2.gain = 0.25",
        "ctx listen statechange",
        "status true/false/suspended/null/title/0.5/false",
        "ctx resume",
        "status true/true/running/null/title/0.5/false",
        "status true/true/running/null/title/0.5/false",
        "--- 開場：循環片段（從動畫開始算的位置）",
        "net fetch /audio/original/intro-loop.wav -",
        "ctx decode /audio/original/intro-loop.wav",
        "ctx createBufferSource src5",
        "ctx createGain gain6",
        "src5 buffer= buf(/audio/original/intro-loop.wav)",
        "src5 loop= true",
        "src5 connect gain6",
        "gain6 connect gain1",
        "gain6.gain set 1 1",
        "src5 onended= fn",
        "src5 start 1 0.5",
        "handle loop cue playing=true ready=true",
        "--- 開場收尾：非循環片段，播完叫 onEnd；循環段淡出",
        "net fetch /audio/original/intro-end.wav -",
        "ctx decode /audio/original/intro-end.wav",
        "ctx createBufferSource src7",
        "ctx createGain gain8",
        "src7 buffer= buf(/audio/original/intro-end.wav)",
        "src7 loop= false",
        "src7 connect gain8",
        "gain8 connect gain1",
        "gain8.gain set 1 1.5",
        "src7 onended= fn",
        "src7 start 1.5 0.2",
        "handle tail cue playing=true ready=true",
        "gain6.gain cancel 1.5",
        "gain6.gain set 1 1.5",
        "gain6.gain ramp 0 1.7",
        "src5 stop 1.7",
        "handle loop after stop playing=false",
        "src7 disconnect",
        "gain8 disconnect",
        "onEnd tail",
        "handle late cue (past the end) playing=false ready=false",
        "net fetch /audio/original/missing.wav -",
        "ctx decode /audio/original/missing.wav",
        "warn Audio: /audio/original/missing.wav: cannot decode /audio/original/missing.wav",
        "handle broken cue playing=false ready=false",
        "--- 放開：換到標題曲",
        "gain4.gain cancel 1.75",
        "gain4.gain set 1 1.75",
        "net fetch /audio/cc0/title.mp3 -",
        "ctx decode /audio/cc0/title.mp3",
        "ctx createBufferSource src9",
        "ctx createGain gain10",
        "src9 buffer= buf(/audio/cc0/title.mp3)",
        "src9 loop= true",
        "src9 loopStart= 0.1",
        "src9 loopEnd= 0.9",
        "src9 connect gain10",
        "gain10 connect gain3",
        "src9 onended= fn",
        "gain10.gain set 0 1.75",
        "gain10.gain ramp 1 2.15",
        "src9 start 1.75 0.1",
        "status true/true/running/title/title/0.5/false",
        "--- 換場景：淡出舊的、淡入新的（瀏覽器能播 Opus 先拿 Ogg）",
        "net fetch /audio/cc0/lobby.ogg -",
        "status true/true/running/title/lobby/0.5/false",
        "ctx decode /audio/cc0/lobby.ogg",
        "gain10.gain cancel 3.75",
        "gain10.gain set 1 3.75",
        "gain10.gain ramp 0 4.15",
        "src9 stop 4.15",
        "ctx createBufferSource src11",
        "ctx createGain gain12",
        "src11 buffer= buf(/audio/cc0/lobby.ogg)",
        "src11 loop= true",
        "src11 loopStart= 0.1",
        "src11 loopEnd= 0.9",
        "src11 connect gain12",
        "gain12 connect gain3",
        "src11 onended= fn",
        "gain12.gain set 0 3.75",
        "gain12.gain ramp 1 4.15",
        "src11 start 3.75 0.1",
        "status true/true/running/lobby/lobby/0.5/false",
        "--- 預抓下一首，選到時用預抓的檔",
        "net fetch /audio/cc0/loopy.mp3 low",
        "status true/true/running/lobby/loopy/0.5/false",
        "ctx decode /audio/cc0/loopy.mp3",
        "src9 stop 4.75",
        "gain12.gain cancel 4.75",
        "gain12.gain set 1 4.75",
        "gain12.gain ramp 0 5.15",
        "src11 stop 5.15",
        "ctx createBufferSource src13",
        "ctx createGain gain14",
        "src13 buffer= buf(/audio/cc0/loopy.mp3)",
        "src13 loop= true",
        "src13 loopStart= 0",
        "src13 loopEnd= 1",
        "src13 connect gain14",
        "gain14 connect gain3",
        "src13 onended= fn",
        "gain14.gain set 0 4.75",
        "gain14.gain ramp 1 5.15",
        "src13 start 4.75 0",
        "status true/true/running/loopy/loopy/0.5/false",
        "--- 舊的那首淡出完",
        "src11 disconnect",
        "gain12 disconnect",
        "--- 音效：短間隔內重複的略過；過關壓低背景音樂，播完放回來",
        "net fetch /audio/cc0/select.mp3 -",
        "ctx decode /audio/cc0/select.mp3",
        "ctx createBufferSource src15",
        "src15 buffer= buf(/audio/cc0/select.mp3)",
        "src15 connect gain2",
        "src15 onended= fn",
        "src15 start - -",
        "ctx createBufferSource src16",
        "src16 buffer= buf(/audio/cc0/select.mp3)",
        "src16 connect gain2",
        "src16 onended= fn",
        "src16 start - -",
        "net fetch /audio/cc0/clear.mp3 -",
        "ctx decode /audio/cc0/clear.mp3",
        "ctx createBufferSource src17",
        "src17 buffer= buf(/audio/cc0/clear.mp3)",
        "src17 connect gain2",
        "src17 onended= fn",
        "src17 start - -",
        "gain3.gain target 0.3 5.85 0.015",
        "src17 disconnect",
        "gain3.gain target 1 5.85 0.025",
        "net fetch /audio/cc0/broken.mp3 -",
        "ctx decode /audio/cc0/broken.mp3",
        "warn Audio: broken: cannot decode /audio/cc0/broken.mp3",
        "--- 長音效：從動畫開始算的位置，淡出停掉",
        "net fetch /audio/original/lantern.wav -",
        "ctx decode /audio/original/lantern.wav",
        "ctx createBufferSource src18",
        "ctx createGain gain19",
        "src18 buffer= buf(/audio/original/lantern.wav)",
        "src18 connect gain19",
        "gain19 connect gain2",
        "gain19.gain set 1 6.85",
        "src18 onended= fn",
        "src18 start 6.85 0.3",
        "handle voice playing=true ready=true",
        "gain19.gain cancel 6.85",
        "gain19.gain set 1 6.85",
        "gain19.gain ramp 0 7",
        "src18 stop 7",
        "handle voice after stop playing=false",
        "ctx createBufferSource src20",
        "ctx createGain gain21",
        "src20 buffer= buf(/audio/original/lantern.wav)",
        "src20 connect gain21",
        "gain21 connect gain2",
        "gain21.gain set 1 6.85",
        "src20 onended= fn",
        "src20 start 6.85 0",
        "handle voice 2 playing=true ready=true",
        "gain21.gain cancel 6.85",
        "gain21.gain set 1 6.85",
        "gain21.gain set 0 6.85",
        "src20 stop 6.85",
        "handle voice past the end playing=false ready=false",
        "handle voice unknown playing=false ready=false",
        "net fetch /audio/cc0/broken.mp3 -",
        "ctx decode /audio/cc0/broken.mp3",
        "handle voice broken playing=false ready=false",
        "ctx createBufferSource src22",
        "ctx createGain gain23",
        "src22 buffer= buf(/audio/original/lantern.wav)",
        "src22 connect gain23",
        "gain23 connect gain2",
        "gain23.gain set 1 6.85",
        "src22 onended= fn",
        "src22 start 6.85 0",
        "handle voice 3 playing=true ready=true",
        "src22 disconnect",
        "gain23 disconnect",
        "handle voice 3 ended playing=false",
        "--- 過場：壓住時換場景先不換曲，放開時直接停掉舊的換新的",
        "gain4.gain cancel 7.85",
        "gain4.gain set 1 7.85",
        "gain4.gain ramp 0 8.15",
        "gain4.gain cancel 7.85",
        "gain4.gain set 1 7.85",
        "gain4.gain ramp 0 8.15",
        "held true",
        "status true/true/running/loopy/title/0.5/false",
        "gain4.gain cancel 7.85",
        "src13 stop 7.85",
        "gain4.gain set 1 7.85",
        "net fetch /audio/cc0/title.mp3 -",
        "ctx decode /audio/cc0/title.mp3",
        "ctx createBufferSource src24",
        "ctx createGain gain25",
        "src24 buffer= buf(/audio/cc0/title.mp3)",
        "src24 loop= true",
        "src24 loopStart= 0.1",
        "src24 loopEnd= 0.9",
        "src24 connect gain25",
        "gain25 connect gain3",
        "src24 onended= fn",
        "gain25.gain set 0 7.85",
        "gain25.gain ramp 1 8.25",
        "src24 start 7.85 0.1",
        "status true/true/running/title/title/0.5/false",
        "--- 壓住又放開、曲子沒換：音量淡回來",
        "gain4.gain cancel 8.85",
        "gain4.gain set 1 8.85",
        "gain4.gain set 0 8.85",
        "gain4.gain cancel 8.85",
        "gain4.gain set 0 8.85",
        "gain4.gain ramp 1 9.25",
        "--- 音量：音樂靜音時片段不播",
        "gain1.gain target 0 8.85 0.015",
        "gain2.gain target 0.1 8.85 0.015",
        "status true/true/running/title/title/0.8/true",
        "handle muted cue playing=false ready=false",
        "gain1.gain target 0.5 8.85 0.015",
        "gain2.gain target 0.25 8.85 0.015",
        "status true/true/running/title/title/0.5/false",
        "--- 切到背景：暫停；藏著時片段不播、解鎖不動作；回來再 resume",
        "ctx suspend",
        "status true/true/suspended/title/title/0.5/false",
        "handle hidden cue playing=false ready=false",
        "ctx resume",
        "status true/true/running/title/title/0.5/false",
        "status true/true/running/title/title/0.5/false",
        "state unlocked=true created=true current=title",
      ]
    `);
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
    expect(lines).toMatchInlineSnapshot(`
      [
        "warn Audio: unavailable: Web Audio is unsupported",
        "status false/locked",
        "status false/locked",
        "created=false",
        "status true/locked",
        "warn Audio: unavailable: no device",
        "status false/locked",
        "created=false",
        "cue ready=false",
      ]
    `);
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
