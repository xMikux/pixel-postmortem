// 播放器的生命週期補測：接線期間重入、載入中就停、停了之後才收到 onended。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAudioEngine } from '../../public/js/engine/audio.js';

const AUDIO = {
  tracks: { title: '/audio/title.mp3' },
  sfx: { select: '/audio/select.mp3' },
  fadeMs: 400,
};
const SETTINGS = { music: 0.5, sfx: 0.25, musicMuted: false, sfxMuted: false };
const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

/**
 * 最小的假 Web Audio。onConnect 可以在每次 connect() 時插手（模擬接線期間的同步回呼）；
 * decode 回傳的 Promise 可以由測試控制。
 * @param {{ onConnect?: (node: any, count: number) => void, gate?: Promise<void> }} [opts]
 */
function fakeAudio({ onConnect, gate } = {}) {
  /** @type {any[]} */ const gains = [];
  /** @type {any[]} */ const sources = [];
  let connects = 0;
  const param = () => ({
    value: 1,
    setValueAtTime(/** @type {number} */ v) { this.value = v; },
    linearRampToValueAtTime() {},
    setTargetAtTime(/** @type {number} */ v) { this.value = v; },
    cancelScheduledValues() {},
  });
  const node = (/** @type {any} */ extra = {}) => ({
    connected: true,
    connect() { connects += 1; onConnect?.(this, connects); },
    disconnect() { this.connected = false; },
    start: vi.fn(),
    stop: vi.fn(),
    ...extra,
  });
  class FakeContext {
    constructor() { this.state = 'suspended'; this.currentTime = 0; this.destination = {}; /** @type {Function[]} */ this.listeners = []; }
    addEventListener(/** @type {string} */ _t, /** @type {Function} */ fn) { this.listeners.push(fn); }
    resume() { this.state = 'running'; for (const fn of this.listeners) fn(); return Promise.resolve(); }
    createGain() { const n = node({ gain: param() }); gains.push(n); return n; }
    createBufferSource() { const n = node(); sources.push(n); return n; }
    async decode() { await gate; return { length: 100, sampleRate: 100 }; }
    decodeAudioData() { return this.decode(); }
  }
  const env = { AudioContext: FakeContext, fetch: async (/** @type {string} */ p) => ({ ok: true, status: 200, arrayBuffer: async () => p }), performance: { now: () => 1000 } };
  return { env, gains, sources };
}

afterEach(() => { vi.restoreAllMocks(); });

describe('解鎖時四個 bus 的指派時機', () => {
  it('第四個 gain 接線時同步 hold()：不丟例外，created、unlocked 都是 true（跟舊版一樣）', async () => {
    /** @type {any} */ let engine;
    /** @type {unknown} */ let thrown = null;
    let gainCount = 0;
    const rec = fakeAudio({
      onConnect: () => {
        // 四個 gain 都建好之後的第一次接線：此時 holdBus 必須已經交給引擎
        if (gainCount === 4) return;
        gainCount = 4;
        try { engine.hold('during-connect'); } catch (error) { thrown = error; }
      },
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    engine = createAudioEngine(AUDIO, { settings: SETTINGS, env: /** @type {any} */ (rec.env) });
    engine.unlock();
    await flush();
    expect(thrown).toBeNull();
    expect(warn).not.toHaveBeenCalled();
    expect(engine.created).toBe(true);
    expect(engine.unlocked).toBe(true);
    // 接線期間才呼叫的 hold 要算進初始壓住狀態
    expect(rec.gains).toHaveLength(4);
    expect(rec.gains[3].gain.value).toBe(0);
  });
});

describe('一次性聲音的停止', () => {
  /** 讓 cue 停在「還在解碼」。 */
  async function loading() {
    /** @type {() => void} */ let open = () => {};
    const gate = new Promise((resolve) => { open = /** @type {any} */ (resolve); });
    const rec = fakeAudio({ gate: /** @type {Promise<void>} */ (gate) });
    const engine = createAudioEngine(AUDIO, { settings: SETTINGS, env: /** @type {any} */ (rec.env) });
    engine.unlock();
    await flush();
    return { rec, engine, open };
  }

  it('載入中 stop()：ready 是 false、沒建 source、不呼叫 onEnd', async () => {
    const { rec, engine, open } = await loading();
    const onEnd = vi.fn();
    const handle = engine.cue('/audio/cue.wav', { onEnd });
    handle.stop(100);
    open();
    expect(await handle.ready).toBe(false);
    expect(rec.sources).toHaveLength(0);
    expect(handle.playing).toBe(false);
    expect(onEnd).not.toHaveBeenCalled();
  });

  it('cue 開始後 stop()，再收到 onended：兩個節點斷線、onEnd 只呼叫一次', async () => {
    const { rec, engine, open } = await loading();
    open();
    const onEnd = vi.fn();
    const handle = engine.cue('/audio/cue.wav', { onEnd });
    expect(await handle.ready).toBe(true);
    const source = rec.sources[0];
    const gain = rec.gains[4];
    handle.stop(100);
    expect(handle.playing).toBe(false);
    expect(onEnd).not.toHaveBeenCalled();
    source.onended();
    expect(source.connected).toBe(false);
    expect(gain.connected).toBe(false);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });
});

describe('一次性片段的解碼快取（cue 的 cache）', () => {
  /** 數 decodeAudioData 被叫了幾次；missing 裡的檔下載時回 404。 @param {Set<string>} [missing] */
  async function counting(missing = new Set()) {
    const rec = fakeAudio();
    /** @type {string[]} */
    const decoded = [];
    rec.env.AudioContext.prototype.decodeAudioData = async function decodeAudioData(/** @type {string} */ bytes) {
      decoded.push(bytes);
      return { length: 100, sampleRate: 100 };
    };
    const fetchOk = rec.env.fetch;
    rec.env.fetch = async (/** @type {string} */ p) => (missing.has(p) ? { ok: false, status: 404, arrayBuffer: async () => p } : fetchOk(p));
    const engine = createAudioEngine(AUDIO, { settings: SETTINGS, env: /** @type {any} */ (rec.env) });
    engine.unlock();
    await flush();
    return { engine, decoded };
  }

  it('預設（開場、過場）：同一個檔只解碼一次，之後一直沿用', async () => {
    const { engine, decoded } = await counting();
    for (let i = 0; i < 3; i += 1) expect(await engine.cue('/audio/intro.wav').ready).toBe(true);
    expect(decoded).toEqual(['/audio/intro.wav']);
  });

  it('cache: false（點唱機）：解碼完不留，每次都重新解碼；之後預設的照樣解碼一次並留著', async () => {
    const { engine, decoded } = await counting();
    expect(await engine.cue('/audio/song.mp3', { cache: false }).ready).toBe(true);
    expect(await engine.cue('/audio/song.mp3', { cache: false, loop: true }).ready).toBe(true);
    expect(decoded).toEqual(['/audio/song.mp3', '/audio/song.mp3']);
    await engine.cue('/audio/song.mp3').ready;
    await engine.cue('/audio/song.mp3').ready;
    expect(decoded).toHaveLength(3);
  });

  it('cache: false 但快取裡已經有（過場用過的片段）：直接拿來用，不再解碼', async () => {
    const { engine, decoded } = await counting();
    await engine.cue('/audio/arrive.wav').ready;
    expect(await engine.cue('/audio/arrive.wav', { cache: false }).ready).toBe(true);
    expect(decoded).toEqual(['/audio/arrive.wav']);
  });

  it('cache: false 載不到：ready 是 false、印一次警告，不會丟出沒接住的錯誤', async () => {
    const { engine, decoded } = await counting(new Set(['/audio/missing.mp3']));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await engine.cue('/audio/missing.mp3', { cache: false }).ready).toBe(false);
    expect(await engine.cue('/audio/missing.mp3', { cache: false }).ready).toBe(false);
    expect(decoded).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('停止音源的防護（safeStop）', () => {
  it('已經停過的音源再 stop 丟 InvalidStateError（舊版 WebKit）：吞掉，時間照原樣傳下去', async () => {
    const { safeStop } = await import('../../public/js/engine/audio.js');
    const stop = vi.fn(() => { throw new DOMException('cannot call stop more than once', 'InvalidStateError'); });
    expect(() => safeStop({ stop }, 1.25)).not.toThrow();
    expect(stop).toHaveBeenCalledWith(1.25);
  });

  it('換曲、回到別的曲子時舊的音源 stop 丟錯：照樣換過去，不中斷', async () => {
    const tracks = { title: '/audio/title.mp3', lobby: '/audio/lobby.mp3', plaza: '/audio/plaza.mp3' };
    const rec = fakeAudio();
    // 曲子要算循環範圍，解碼結果要有取樣
    rec.env.AudioContext.prototype.decode = async () => ({
      length: 100, sampleRate: 100, numberOfChannels: 1, getChannelData: () => new Float32Array(100).fill(0.5),
    });
    const engine = createAudioEngine({ ...AUDIO, tracks }, { settings: SETTINGS, env: /** @type {any} */ (rec.env) });
    engine.unlock();
    await flush();
    engine.select('title');
    await flush();
    engine.select('lobby');
    await flush();
    // 現在 title 在淡出（outgoing）、lobby 在播；兩個都已經被 stop 過或即將被 stop，模擬 WebKit 第二次 stop 丟錯
    for (const source of rec.sources) {
      source.stop.mockImplementation(() => { throw new DOMException('already stopped', 'InvalidStateError'); });
    }
    engine.select('plaza');
    await flush();
    expect(rec.sources).toHaveLength(3);
    expect(rec.sources[2].start).toHaveBeenCalledTimes(1);
    // hold 之後放開、曲子已經換了：直接停掉舊的（丟錯也照樣往下）
    engine.hold('panel');
    engine.select('title');
    for (const source of rec.sources) source.stop.mockImplementation(() => { throw new DOMException('already stopped', 'InvalidStateError'); });
    expect(() => engine.release('panel')).not.toThrow();
    await flush();
    expect(rec.sources.at(-1).start).toHaveBeenCalled();
  });
});
