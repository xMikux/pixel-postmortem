// 測試用的假 Web Audio：記下建立了幾個 context、哪些聲源開始播、各個 gain 被設成多少。
// hangFirstResumes：前 N 次 resume() 一直不回應（模擬手機上「還沒使用者啟用」時呼叫的 resume()）；
// 之後有一次成功的 resume()，那些卡住的也一起解開（Chrome 的實際行為）。log.resumeCalls 記 resume() 被呼叫幾次。
import { vi } from 'vitest';

export function createFakeAudio({ startRunning = false, hangFirstResumes = 0 } = {}) {
  const log = { contexts: [], fetched: [], started: [], stopped: [], resumeCalls: 0 };

  class FakeParam {
    constructor(value = 1) { this.value = value; this.calls = []; }
    setValueAtTime(v) { this.value = v; this.calls.push(['set', v]); }
    linearRampToValueAtTime(v) { this.calls.push(['ramp', v]); }
    setTargetAtTime(v) { this.value = v; this.calls.push(['target', v]); }
    cancelScheduledValues() {}
  }
  class FakeNode {
    constructor() { this.gain = new FakeParam(); this.to = []; }
    connect(node) { this.to.push(node); }
    disconnect() {}
  }
  class FakeSource extends FakeNode {
    start(at, offset) { log.started.push({ buffer: this.buffer, loop: this.loop, offset, source: this }); }
    stop() { log.stopped.push(this); }
  }
  class FakeContext {
    constructor() {
      this.state = startRunning ? 'running' : 'suspended';
      this.currentTime = 0;
      this.destination = new FakeNode();
      this.listeners = [];
      this.gains = [];
      log.contexts.push(this);
    }
    addEventListener(type, fn) { this.listeners.push(fn); }
    resume() {
      log.resumeCalls++;
      if (log.resumeCalls <= hangFirstResumes) return new Promise((resolve) => { (this.hung ??= []).push(resolve); });
      this.state = 'running';
      for (const fn of this.listeners) fn();
      for (const resolve of this.hung ?? []) resolve();
      return Promise.resolve();
    }
    async suspend() { this.state = 'suspended'; for (const fn of this.listeners) fn(); }
    createGain() { const node = new FakeNode(); this.gains.push(node); return node; }
    createBufferSource() { return new FakeSource(); }
    async decodeAudioData(bytes) {
      return { length: 100, numberOfChannels: 1, sampleRate: 100, bytes, getChannelData: () => new Float32Array(100).fill(0.5) };
    }
  }
  const fetch = async (path) => {
    log.fetched.push(path);
    return { ok: true, status: 200, arrayBuffer: async () => path };
  };
  return { env: { AudioContext: FakeContext, fetch }, log };
}

/** 等所有排隊中的 Promise 跑完。 */
export const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

/** 假的 cues（給 createTravelMusic、startMusic、createJukebox）：記下每一次呼叫。 */
export function fakeCues() {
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
