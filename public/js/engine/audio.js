// @ts-check
// 音樂與音效：純函式（曲目對照、音量整理、循環範圍）＋ Web Audio 的播放器。
// 改自原版 zeabur-rpg 的 audio.js：拿掉主持人與場次，音樂與音效分開兩個音量，Web Audio 與 fetch 都能從外面傳入（測試用假的）。
// 瀏覽器要使用者互動過才准出聲：呼叫 unlock() 之前不會建立 AudioContext，也不會下載任何檔案。
/** @import { AudioData } from '../../../types/content' */
import { asObject } from './util.js';

/**
 * 播放器與 iOS 處理用到的環境（預設是 globalThis；測試換成假的）。
 * @typedef {{
 *   AudioContext?: typeof AudioContext, webkitAudioContext?: typeof AudioContext,
 *   fetch?: typeof fetch, document?: Document, performance?: { now(): number },
 *   navigator?: { userAgent?: string, platform?: string, maxTouchPoints?: number, audioSession?: { type: string } },
 * }} AudioEnv
 */
/**
 * 回報給 onStatus 的狀態（設定面板顯示、測試檢查）。state 在建立 AudioContext 之前是 'locked'。
 * @typedef {AudioSettings & { available: boolean, unlocked: boolean, state: AudioContextState | 'locked', track: string | null, desired: string | null }} AudioStatus
 */
/** 播放中的背景音樂。 @typedef {{ name: string, source: AudioBufferSourceNode, gain: GainNode, startedAt: number }} Playing */

const SILENCE_THRESHOLD = 0.002;

/** @param {number} volume */
export function clampVolume(volume) {
  return Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0));
}

/** 音量只留兩位小數（存檔與滑桿用）。 @param {number} volume */
export function roundVolume(volume) {
  return Math.round(clampVolume(volume) * 100) / 100;
}

/**
 * 預設音量：音樂照原版 show.audio.volume，音效沒另外設就跟音樂一樣。
 * @param {{ volume?: number, sfxVolume?: number } | undefined} audio content.audio
 * @returns {AudioSettings}
 */
export function defaultSettings(audio) {
  const music = roundVolume(audio?.volume ?? 0);
  return { music, sfx: roundVolume(audio?.sfxVolume ?? music), musicMuted: false, sfxMuted: false };
}

/**
 * 把存檔裡的設定整理成合法的樣子：每一欄不對就用預設，不因為一欄壞掉丟掉整份。
 * @typedef {{ music: number, sfx: number, musicMuted: boolean, sfxMuted: boolean }} AudioSettings
 * @param {unknown} raw @param {AudioSettings} defaults
 * @returns {AudioSettings}
 */
export function normalizeSettings(raw, defaults) {
  const data = asObject(raw);
  const volume = (/** @type {unknown} */ value, /** @type {number} */ fallback) =>
    (typeof value === 'number' && Number.isFinite(value) ? roundVolume(value) : fallback);
  return {
    music: volume(data.music, defaults.music),
    sfx: volume(data.sfx, defaults.sfx),
    musicMuted: typeof data.musicMuted === 'boolean' ? data.musicMuted : defaults.musicMuted,
    sfxMuted: typeof data.sfxMuted === 'boolean' ? data.sfxMuted : defaults.sfxMuted,
  };
}

/** 實際送給 GainNode 的音量（靜音＝0）。 @param {number} volume @param {boolean} muted */
export function effectiveGain(volume, muted) {
  return muted ? 0 : clampVolume(volume);
}

/**
 * 這個場景（重播中與否）該放哪一首。標題畫面（沒有場景）用 audio.title。
 * 重播中先看 audio.replay[場景]，再看 audio.replay.default；都沒有就用場景自己的曲子。
 * 找不到、或曲名不在 audio.tracks 裡，就是 null（靜音）。
 * @param {Partial<AudioData['audio']> | null | undefined} audio content.audio @param {string | null | undefined} sceneId @param {boolean} [replaying]
 * @returns {string | null}
 */
export function selectTrack(audio, sceneId, replaying = false) {
  if (!audio?.tracks) return null;
  const has = (/** @type {object | undefined} */ obj, /** @type {string} */ key) => Object.hasOwn(obj ?? {}, key);
  const replay = audio.replay ?? {};
  const scenes = audio.scenes ?? {};
  let name;
  if (!sceneId) name = audio.title;
  else if (replaying && has(replay, sceneId)) name = replay[sceneId];
  else if (replaying && has(replay, 'default')) name = replay.default;
  else if (has(scenes, sceneId)) name = scenes[sceneId];
  return name && name !== 'none' && has(audio.tracks, name) ? name : null;
}

/**
 * 回傳半開區間的取樣索引；整段都是靜音就是空區間。
 * @param {ArrayLike<number>} samples @param {number} threshold
 */
function trimSilence(samples, threshold) {
  let start = 0;
  let end = samples.length;
  while (start < end && Math.abs(samples[start]) <= threshold) start++;
  if (start === end) return { start: 0, end: 0 };
  while (end > start && Math.abs(samples[end - 1]) <= threshold) end--;
  return { start, end };
}

/** 循環播放的範圍（秒）：去掉頭尾的靜音。 @param {Pick<AudioBuffer, 'length' | 'numberOfChannels' | 'sampleRate' | 'getChannelData'>} buffer @param {number} [threshold] */
export function loopBounds(buffer, threshold = SILENCE_THRESHOLD) {
  let start = buffer.length;
  let end = 0;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const range = trimSilence(buffer.getChannelData(channel), threshold);
    if (range.end === 0) continue;
    start = Math.min(start, range.start);
    end = Math.max(end, range.end);
  }
  if (!end) return null;
  return { start: start / buffer.sampleRate, end: end / buffer.sampleRate };
}

/**
 * Smooth the last 3 ms into the first sample without changing either loop point.
 * Codec ringing and a hard splice can otherwise create an audible step.
 * @param {AudioBuffer} buffer @param {{ start: number, end: number }} bounds
 */
export function smoothLoopSeam(buffer, { start, end }) {
  const first = Math.round(start * buffer.sampleRate);
  const last = Math.round(end * buffer.sampleRate) - 1;
  const span = Math.min(Math.round(0.003 * buffer.sampleRate), last - first);
  if (span < 2) return;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel);
    const initial = samples[first];
    if (Math.abs(samples[last] - initial) <= SILENCE_THRESHOLD) continue;
    for (let i = 0; i < span; i++) {
      const blend = (1 + Math.cos(Math.PI * i / span)) / 2;
      samples[last - i] += (initial - samples[last - i]) * blend;
    }
  }
}

/**
 * 內容檔裡的音檔路徑要在 /audio/ 底下、不能有 ..；沒有副檔名就補 .mp3。不合法回傳 null。
 * @param {unknown} file
 */
export function audioPath(file) {
  if (typeof file !== 'string' || !file || file.split('/').includes('..')) return null;
  const path = file.replace(/^\/?audio\//, '');
  if (!/^[\w.-]+(?:\/[\w.-]+)*$/.test(path)) return null;
  return '/audio/' + ((path.split('/').at(-1) ?? '').includes('.') ? path : path + '.mp3');
}

/** iPhone／iPad（含偽裝成 Mac 的 iPadOS）：只有這些需要處理「靜音開關會連 Web Audio 一起靜音」。 @param {AudioEnv | null | undefined} env */
export function isIosLike(env) {
  const nav = env?.navigator;
  if (!nav) return false;
  const ua = String(nav.userAgent ?? '');
  return /iP(hone|ad|od)/.test(ua) || (nav.platform === 'MacIntel' && Number(nav.maxTouchPoints) > 1);
}

/** 極短的無聲 wav（8 kHz、單聲道、8-bit、0.1 秒）的 data URI；給 iOS 把聲音改走「媒體」通道用。 */
export function silentWavUri() {
  const samples = 800;
  const bytes = new Uint8Array(44 + samples);
  const view = new DataView(bytes.buffer);
  const text = (/** @type {number} */ at, /** @type {string} */ str) => { for (let i = 0; i < str.length; i++) bytes[at + i] = str.charCodeAt(i); };
  text(0, 'RIFF'); view.setUint32(4, 36 + samples, true); text(8, 'WAVE'); text(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true); view.setUint32(28, 8000, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true);
  text(36, 'data'); view.setUint32(40, samples, true);
  bytes.fill(128, 44); // 8-bit PCM 的 128＝無聲
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:audio/wav;base64,${btoa(binary)}`;
}

/**
 * iOS 的實體靜音開關：Safari 預設把 Web Audio 當成「鈴聲」類，切靜音就沒聲音。要在使用者互動裡呼叫一次。
 * 新的 iOS 有 `navigator.audioSession`，設成 'playback' 就當成媒體播放；舊的用「播一小段無聲 <audio>」讓整個頁面改走媒體通道。
 * 不是 iPhone／iPad 什麼都不做（桌機、Android 行為不變）。回傳做了哪一種（測試用）：'audioSession'、'audio'、或 null。
 * @param {AudioEnv} env @returns {'audioSession' | 'audio' | null}
 */
export function primePlayback(env) {
  const nav = env.navigator;
  if (!isIosLike(env) || !nav) return null;
  if (nav.audioSession) {
    try {
      nav.audioSession.type = 'playback';
      return 'audioSession';
    } catch { /* 不支援就走下面的無聲 audio */ }
  }
  try {
    const doc = env.document;
    const el = doc?.createElement?.('audio');
    if (!el) return null;
    el.setAttribute?.('playsinline', '');
    el.setAttribute?.('webkit-playsinline', '');
    el.src = silentWavUri();
    el.volume = 0;
    void Promise.resolve(el.play?.()).catch(() => {});
    return 'audio';
  } catch {
    return null;
  }
}

/** 從動畫開始（performance.now 的 since）到現在過了幾秒；沒給 since 就是 0。 @param {{ now(): number }} clock @param {number} [since] */
function elapsed(clock, since) {
  return since == null ? 0 : Math.max(0, (clock.now() - since) / 1000);
}

/** 音檔長度（秒）。 @param {{ length: number, sampleRate: number }} buffer */
function duration(buffer) {
  return buffer.length / buffer.sampleRate;
}

/**
 * 建立並接好四個 bus：音樂與音效直接接到喇叭；背景音樂經過 background（音效壓低）、holdBus（開場、過場壓住）再進音樂 bus。
 * 每個節點一建好就交給 adopt（引擎閉包立刻可用）；held／level 等接線完才用 read 讀。
 * @param {AudioContext} ctx @param {(name: 'musicBus' | 'sfxBus' | 'background' | 'holdBus', node: GainNode) => GainNode} adopt @param {() => { held: boolean, level: AudioSettings }} read
 */
function createBuses(ctx, adopt, read) {
  const musicBus = adopt('musicBus', ctx.createGain());
  const sfxBus = adopt('sfxBus', ctx.createGain());
  const background = adopt('background', ctx.createGain());
  const holdBus = adopt('holdBus', ctx.createGain());
  musicBus.connect(ctx.destination);
  sfxBus.connect(ctx.destination);
  background.connect(holdBus);
  holdBus.connect(musicBus);
  // 接線完才讀「壓住了沒」與音量（接線期間同步呼叫 hold／設定音量也要算進去）
  const { held, level } = read();
  holdBus.gain.value = held ? 0 : 1;
  musicBus.gain.value = effectiveGain(level.music, level.musicMuted);
  sfxBus.gain.value = effectiveGain(level.sfx, level.sfxMuted);
}

/**
 * 停掉音源（when＝AudioContext 的時間）。已經停過的音源再 stop，舊版 WebKit 會丟 InvalidStateError：當作已經停了。
 * @param {{ stop: (when?: number) => void }} source @param {number} when
 */
export function safeStop(source, when) {
  try { source.stop(when); } catch { /* 已經停了 */ }
}

/**
 * 一次性的聲音（長音效 voice 與音樂片段 cue 共用）：回傳給呼叫端的把手（可以淡出停掉），加上「接上 buffer 開始播」。
 * @param {() => AudioContext} ctxOf 現在的 AudioContext
 */
function oneShot(ctxOf) {
  /** 開始播之後才有：聲源與它自己的 gain。 @type {{ source: AudioBufferSourceNode, gain: GainNode } | null} */
  let node = null;
  let stopped = false;
  /** @type {{ stop: (ms?: number) => void, readonly playing: boolean, ready: Promise<boolean> }} */
  const handle = {
    get playing() { return Boolean(node) && !stopped; },
    /** 淡出後停掉（ms＝淡出長度）。 */
    stop(ms = 0) {
      if (stopped) return;
      stopped = true;
      if (!node) return;
      const { source, gain } = node;
      const now = ctxOf().currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      if (ms > 0) gain.gain.linearRampToValueAtTime(0, now + ms / 1000);
      else gain.gain.setValueAtTime(0, now);
      safeStop(source, now + ms / 1000);
    },
    ready: Promise.resolve(false),
  };
  return {
    handle,
    /** 呼叫端已經叫停，或已經播完。 */
    stopped: () => stopped,
    /**
     * 從 offset 秒開始播，經過自己的 gain 接到 bus。loop 有給才設（不給就是聲源的預設：不循環）；onEnd 在播完或被停掉時呼叫一次。
     * @param {AudioBuffer} buffer @param {AudioNode} bus @param {{ offset: number, loop?: boolean, onEnd?: () => void }} opts
     */
    start(buffer, bus, { offset, loop, onEnd }) {
      const ctx = ctxOf();
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      node = { source, gain };
      source.buffer = buffer;
      if (loop !== undefined) source.loop = loop;
      source.connect(gain);
      gain.connect(bus);
      gain.gain.setValueAtTime(1, ctx.currentTime);
      source.onended = () => {
        source.disconnect();
        gain.disconnect();
        stopped = true;
        onEnd?.();
      };
      source.start(ctx.currentTime, offset);
    },
  };
}

/** 同一個音效最短間隔（秒），免得連點狂響。 */
const SFX_GAP = { select: 0.06, card: 0.25, clear: 1, fail: 0.5, replay: 0.5 };
/** 這些音效（過關、失敗）放的時候壓低背景音樂；選單、拿卡這種短音不壓，免得音樂一直抖。 */
const DUCKED = new Set(['clear', 'fail']);
const DUCK_LEVEL = 0.3;

/** @typedef {string | string[]} AudioFiles */

/**
 * 播放器。`env` 可以換成假的（測試）：{ AudioContext, fetch }。
 * - `select(track)` 只記下想放哪首；沒解鎖之前什麼都不做（也不下載）。
 * - `unlock()` 要在使用者互動（點擊、按鍵）裡呼叫；才會建立 AudioContext 並 resume。可以重複呼叫：還沒 running 就再 resume 一次
 *   （手機的 pointerdown 不算「使用者啟用」，那次 resume() 會一直不回應，要等 touchend／click 再呼叫一次才會成功）。
 *   `unlock({ create: false })`：還沒有 AudioContext 時不建立（手機的 pointerdown 用；有了就照常 resume）。
 * - `play(name)` 放音效；沒解鎖或 context 沒在跑就略過。
 * @param {{ tracks: Record<string, AudioFiles>, sfx?: Record<string, AudioFiles>, fadeMs?: number, fullLoopTracks?: string[] }} audio
 * @param {{ settings: AudioSettings, onStatus?: (status: AudioStatus) => void, env?: AudioEnv }} opts
 */
export function createAudioEngine(audio, { settings, onStatus, env = globalThis }) {
  const Context = env.AudioContext ?? env.webkitAudioContext;
  const fetcher = env.fetch ?? globalThis.fetch;
  const clock = env.performance ?? globalThis.performance;
  const fade = (audio.fadeMs ?? 0) / 1000;
  const clips = new Map();
  const sounds = new Map();
  const warned = new Set();
  const lastPlayed = new Map();
  const supportsOpus = Boolean(env.document?.createElement?.('audio')?.canPlayType?.('audio/ogg; codecs="opus"'));
  /** @type {{ name: string, file: string, controller: AbortController, bytes: Promise<ArrayBuffer> } | undefined} */
  let prefetched;
  let available = Boolean(Context);
  let unlocked = false;
  let primed = false;
  /** @type {AudioContext | undefined} */ let ctx;
  /** @type {GainNode | undefined} */ let musicBus;
  /** @type {GainNode | undefined} */ let sfxBus;
  /** @type {GainNode | undefined} */ let background;
  /** @type {GainNode | undefined} */ let holdBus;
  /** 誰正壓著背景音樂（開場、過場）；有人壓著就不換曲，全部放開才照 desired 換。 @type {Set<string>} */
  const holds = new Set();
  /** 一次性片段（開場、過場）的音檔：整段照原樣用，不剪靜音。 @type {Map<string, Promise<AudioBuffer>>} */
  const cueBuffers = new Map();
  let activeDucks = 0;
  /** @type {Promise<void> | undefined} */ let resuming;
  /** @type {string | null} */ let desired = null;
  /** @type {Playing | null} */ let current = null;
  /** @type {Playing | null} */ let outgoing = null;
  let revision = 0;
  let level = settings;
  let suspended = false;

  /** @param {string} key @param {unknown} error */
  function warn(key, error) {
    if (warned.has(key)) return;
    warned.add(key);
    console.warn(`Audio: ${key}: ${error instanceof Error ? error.message : error}`);
  }

  /** 建好的 AudioContext；用到它的地方都在 unlock 建好之後才會走到。 */
  function live() {
    if (!ctx) throw new Error('AudioContext missing');
    return ctx;
  }

  /** createBuses 交出來的四個 bus（建 AudioContext 時一起建好）。 */
  function buses() {
    if (!musicBus || !sfxBus || !background || !holdBus) throw new Error('audio buses missing');
    return { musicBus, sfxBus, background, holdBus };
  }

  function report() {
    onStatus?.({ available, unlocked, state: ctx?.state ?? 'locked', track: current?.name ?? null, desired, ...level });
  }

  function updateGain() {
    if (!ctx || !musicBus || !sfxBus) return;
    musicBus.gain.setTargetAtTime(effectiveGain(level.music, level.musicMuted), ctx.currentTime, 0.015);
    sfxBus.gain.setTargetAtTime(effectiveGain(level.sfx, level.sfxMuted), ctx.currentTime, 0.015);
  }

  /** @param {string} file @param {RequestInit} [init] */
  async function download(file, init) {
    const path = audioPath(file);
    if (!path) throw new Error('invalid audio path');
    const response = await fetcher(path, init);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.arrayBuffer();
  }

  /** @param {string} file */
  async function decode(file) {
    return live().decodeAudioData(await download(file));
  }

  /** @param {AudioFiles | undefined} files */
  function sourcesFor(files) {
    return typeof files === 'string' ? [files] : (files ?? []).filter((file) => supportsOpus || !file.endsWith('.ogg'));
  }

  /** @template T @param {AudioFiles | undefined} files @param {(file: string) => Promise<T>} loadFile */
  async function loadFirst(files, loadFile) {
    let failure;
    for (const file of sourcesFor(files)) {
      try {
        return await loadFile(file);
      } catch (error) {
        failure = error;
      }
    }
    throw failure ?? new Error('no supported audio source');
  }

  /** @param {Map<string, Promise<AudioBuffer>>} buffers @param {AudioFiles} files @param {boolean} [cache] */
  function decodeCached(buffers, files, cache = true) {
    const key = typeof files === 'string' ? files : JSON.stringify(files);
    const existing = buffers.get(key);
    if (existing) return existing;
    const loading = loadFirst(files, decode);
    if (cache) {
      buffers.set(key, loading);
      void loading.catch(() => buffers.delete(key));
    }
    return loading;
  }

  /** @param {string} name */
  function load(name) {
    if (clips.has(name)) return clips.get(name);
    const fullLoop = audio.fullLoopTracks?.includes(name);
    const clip = loadFirst(audio.tracks[name], async (file) => {
      const preload = prefetched?.file === file ? prefetched : undefined;
      if (preload) prefetched = undefined;
      const bytes = await (preload?.bytes ?? download(file)).catch((error) => {
        if (preload) return download(file);
        throw error;
      });
      const buffer = await live().decodeAudioData(bytes);
      const bounds = fullLoop ? { start: 0, end: buffer.length / buffer.sampleRate } : loopBounds(buffer);
      if (!bounds) throw new Error('no audible samples');
      if (!fullLoop) smoothLoopSeam(buffer, bounds);
      return { buffer, bounds };
    });
    clips.set(name, clip);
    void clip.catch(() => {
      if (clips.get(name) === clip) clips.delete(name);
    });
    return clip;
  }

  function discardUnusedClips() {
    for (const name of clips.keys()) {
      if (name !== desired && name !== current?.name && name !== outgoing?.name) clips.delete(name);
    }
  }

  /** @param {string | null} name @param {{ buffer: AudioBuffer, bounds: { start: number, end: number } } | null} clip */
  function transition(name, clip) {
    const ctx = live();
    const now = ctx.currentTime;
    if (outgoing) safeStop(outgoing.source, now);
    if (current) {
      outgoing = current;
      const { gain, source, startedAt } = current;
      const at = fade ? clampVolume((now - startedAt) / fade) : 1;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(at, now);
      if (fade) gain.gain.linearRampToValueAtTime(0, now + fade);
      safeStop(source, now + fade);
    }
    current = null;
    if (clip && name) {
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = clip.buffer;
      source.loop = true;
      source.loopStart = clip.bounds.start;
      source.loopEnd = clip.bounds.end;
      source.connect(gain);
      gain.connect(buses().background);
      source.onended = () => {
        source.disconnect();
        gain.disconnect();
        if (outgoing?.source === source) outgoing = null;
        discardUnusedClips();
      };
      gain.gain.setValueAtTime(fade ? 0 : 1, now);
      if (fade) gain.gain.linearRampToValueAtTime(1, now + fade);
      source.start(now, source.loopStart);
      current = { name, source, gain, startedAt: now };
    }
    discardUnusedClips();
    report();
  }

  /** 讓正在播的曲子跟上 desired（載入完才換；載入期間又換了就丟掉這次）。 */
  async function follow() {
    const token = ++revision;
    const name = desired;
    if (ctx?.state !== 'running' || holds.size || name === (current?.name ?? null)) return;
    try {
      const clip = name ? await load(name) : null;
      if (token === revision && ctx?.state === 'running') transition(name, clip);
    } catch (error) {
      warn(String(name), error);
      if (token === revision && ctx?.state === 'running') transition(null, null);
    }
  }

  function contextChanged() {
    if (ctx?.state === 'running') {
      unlocked = true;
      void follow();
    }
    report();
  }

  /**
   * 每次互動都再呼叫一次 ctx.resume()，不被還沒結束的上一次擋住：
   * 在還沒「使用者啟用」時呼叫的 resume() 會一直 pending，之後要在真正的啟用（touchend／click／keydown）裡再呼叫一次才會一起解開。
   */
  function resume() {
    if (!ctx || ctx.state === 'running' || suspended) return;
    const attempt = Promise.resolve(ctx.resume()).then(contextChanged).catch((/** @type {unknown} */ error) => warn('resume', error)).finally(() => {
      if (resuming === attempt) resuming = undefined;
    });
    resuming = attempt;
  }

  if (!available) warn('unavailable', 'Web Audio is unsupported');
  report();
  return {
    get unlocked() { return unlocked; },
    get created() { return Boolean(ctx); },
    get current() { return current?.name ?? null; },

    /** 使用者互動時呼叫（可重複呼叫）。 @param {{ create?: boolean }} [opts] */
    unlock({ create = true } = {}) {
      if (!available || suspended || !Context) return;
      if (!ctx) {
        if (!create) return;
        if (!primed) {
          primed = true;
          primePlayback(env);
        }
        try {
          ctx = new Context();
          createBuses(ctx, (name, node) => {
            if (name === 'musicBus') musicBus = node;
            else if (name === 'sfxBus') sfxBus = node;
            else if (name === 'background') background = node;
            else holdBus = node;
            return node;
          }, () => ({ held: holds.size > 0, level }));
          ctx.addEventListener?.('statechange', contextChanged);
          contextChanged();
        } catch (error) {
          available = false;
          ctx = undefined;
          warn('unavailable', error);
          report();
          return;
        }
      }
      resume();
    },

    /** 分頁被藏起來就暫停，回來再繼續。 @param {boolean} hidden */
    setHidden(hidden) {
      suspended = hidden;
      if (!ctx) return;
      if (hidden) void Promise.resolve(ctx.suspend?.()).catch((/** @type {unknown} */ error) => warn('suspend', error));
      else resume();
    },

    /** 想放哪一首（null＝靜音）。已解鎖就淡入淡出換過去，沒解鎖先記著。 @param {string | null} track */
    select(track) {
      if (track === desired) return;
      desired = track;
      discardUnusedClips();
      void follow();
      report();
    },

    /** 預抓一首曲子的壓縮檔。等真的需要播放才解碼。 @param {string | null} name */
    prefetch(name) {
      if (name === prefetched?.name) return;
      prefetched?.controller.abort();
      prefetched = undefined;
      if (!name || ctx?.state !== 'running' || suspended || clips.has(name)) return;
      const file = sourcesFor(audio.tracks[name])[0];
      if (!file) return;
      const controller = new AbortController();
      const entry = { name, file, controller, bytes: download(file, { signal: controller.signal, priority: 'low' }) };
      prefetched = entry;
      void entry.bytes.catch(() => { if (prefetched === entry) prefetched = undefined; });
    },

    /** 放一個音效（audio.sfx 裡的名字）；放的時候背景音樂短暫壓低。 @param {string} name */
    async play(name) {
      const file = audio.sfx?.[name];
      const audioCtx = ctx;
      if (!file || audioCtx?.state !== 'running') return;
      const at = audioCtx.currentTime;
      if (at - (lastPlayed.get(name) ?? -Infinity) < ((/** @type {Record<string, number>} */ (SFX_GAP))[name] ?? 0.1)) return;
      lastPlayed.set(name, at);
      try {
        const buffer = await decodeCached(sounds, file);
        if (audioCtx.state !== 'running') return;
        const { sfxBus: out, background: bg } = buses();
        const source = audioCtx.createBufferSource();
        source.buffer = buffer;
        source.connect(out);
        const duck = DUCKED.has(name);
        source.onended = () => {
          source.disconnect();
          if (duck && --activeDucks === 0) bg.gain.setTargetAtTime(1, audioCtx.currentTime, 0.025);
        };
        source.start();
        if (duck && ++activeDucks === 1) bg.gain.setTargetAtTime(DUCK_LEVEL, audioCtx.currentTime, 0.015);
      } catch (error) {
        warn(name, error);
      }
    },

    /**
     * 放一個比較長、可以中途淡出的音效（點燈）：走「音效」的音量與靜音，不壓低背景音樂。
     * `since` 是動畫開始的時間（performance.now）：音檔載入花的時間會跳過，聲音跟畫面同一個起點。
     * @param {string} name audio.sfx 裡的名字 @param {{ since?: number }} [opts]
     * @returns {{ stop: (ms?: number) => void, readonly playing: boolean, ready: Promise<boolean> }}
     */
    voice(name, { since } = {}) {
      const shot = oneShot(live);
      const file = audio.sfx?.[name];
      if (!file || ctx?.state !== 'running') return shot.handle;
      shot.handle.ready = (async () => {
        try {
          const buffer = await decodeCached(sounds, file);
          if (shot.stopped() || ctx?.state !== 'running') return false;
          const offset = elapsed(clock, since);
          if (offset >= duration(buffer)) return false;
          shot.start(buffer, buses().sfxBus, { offset });
          return true;
        } catch (error) {
          warn(name, error);
          return false;
        }
      })();
      return shot.handle;
    },

    /** 先下載、解碼一個音效（audio.sfx 裡的名字），之後 play／voice 不用等。 @param {string} name */
    warm(name) {
      const file = audio.sfx?.[name];
      if (!file || ctx?.state !== 'running') return;
      void decodeCached(sounds, file).catch((error) => warn(name, error));
    },

    /**
     * 一次性的音樂片段（開場、過場的循環段與收尾）：走「音樂」的音量與靜音，不受音效壓低影響。
     * 整段照原樣播（不剪頭尾靜音，循環段才不會有接縫）。沒解鎖、音樂靜音、分頁藏著就安靜地不播，也不下載。
     * `since` 是動畫開始的時間（performance.now）：音檔載入花的時間會跳過，聲音跟畫面同一個起點。
     * `onEnd`：真的播出來的片段停下時（播完或被 stop）呼叫一次（開發者小房間的點唱機用來換下一段、恢復按鈕）。
     * `cache`：解碼好的音檔要不要留著給下次用（預設留：開場、過場的片段每次都會再播）。
     * 點唱機傳 false：一首完整的曲子解碼後有好幾 MB，播完就放掉，再點一次重新下載（走瀏覽器的 HTTP 快取）與解碼；
     * 快取裡已經有的照樣拿來用。
     * @param {AudioFiles} file @param {{ since?: number, loop?: boolean, onEnd?: () => void, cache?: boolean }} [opts]
     * @returns {{ stop: (ms?: number) => void, readonly playing: boolean, ready: Promise<boolean> }}
     */
    cue(file, { since, loop = false, onEnd, cache = true } = {}) {
      const shot = oneShot(live);
      const waiting = ctx?.state === 'running' ? null : resuming;
      if (!ctx || suspended || (ctx.state !== 'running' && !waiting) || !effectiveGain(level.music, level.musicMuted)) return shot.handle;
      shot.handle.ready = (async () => {
        try {
          await waiting;
          const buffer = await decodeCached(cueBuffers, file, cache);
          if (shot.stopped() || ctx?.state !== 'running') return false;
          const length = duration(buffer);
          let offset = elapsed(clock, since);
          if (loop) offset %= length;
          else if (offset >= length) return false;
          shot.start(buffer, buses().musicBus, { offset, loop, onEnd });
          return true;
        } catch (error) {
          warn(String(file), error);
          return false;
        }
      })();
      return shot.handle;
    },

    /**
     * 壓住背景音樂（開場、過場時）：`ms` 內淡到無聲，這段期間場景換了也先不換曲。
     * 同一個 key 重複壓只算一次。 @param {string} key @param {number} [ms]
     */
    hold(key, ms = 0) {
      holds.add(key);
      if (!ctx || !holdBus) return;
      const now = ctx.currentTime;
      holdBus.gain.cancelScheduledValues(now);
      holdBus.gain.setValueAtTime(holdBus.gain.value, now);
      if (ms > 0) holdBus.gain.linearRampToValueAtTime(0, now + ms / 1000);
      else holdBus.gain.setValueAtTime(0, now);
    },

    /**
     * 放開 hold：曲子沒換就把音量淡回來；換了（例如過場換了場景）就直接停掉舊的、照原本的 fadeMs 淡入新的。
     * @param {string} key
     */
    release(key) {
      if (!holds.delete(key) || holds.size || !ctx || !holdBus) return;
      const now = ctx.currentTime;
      holdBus.gain.cancelScheduledValues(now);
      if (desired === (current?.name ?? null)) {
        holdBus.gain.setValueAtTime(holdBus.gain.value, now);
        if (fade) holdBus.gain.linearRampToValueAtTime(1, now + fade);
        else holdBus.gain.setValueAtTime(1, now);
        return;
      }
      for (const old of [outgoing, current]) if (old) safeStop(old.source, now);
      outgoing = null;
      current = null;
      holdBus.gain.setValueAtTime(1, now);
      void follow();
    },

    get held() { return holds.size > 0; },

    /** @param {AudioSettings} next */
    setSettings(next) {
      level = next;
      updateGain();
      report();
    },
  };
}
