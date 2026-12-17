// @ts-check
// 功能模組：音樂與音效。依場景（與是否重播中）換背景音樂，在拿到證據卡、過關、失敗、按選單、祭典點燈時放音效。
// 播放與規則在 ../audio.js（純函式＋可注入假 Web Audio 的播放器）；這裡只負責接線。設定面板裡的音量那一段（`settings` 掛鉤）
// 畫在 music-settings.js，「關於」裡的素材來源畫在 music-credits.js。
// 對照表（場景→曲子、事件→音效）在 content/shared/data/audio.json；作者、來源、授權在 content/shared/credits.json。用 public/audio/cc0、public/audio/ccby 的檔案，加上自己合成的 public/audio/original（開場、過場、過關、失敗、祭典點燈）。
// 瀏覽器要使用者互動過才能出聲：第一次點擊或按鍵之後才建立 AudioContext 開始播。
/** @import { Ctx, SaveData, Snapshot } from '../../../../types/ctx' */
/** @import { AudioFiles } from '../../engine/audio.js' */
import { defineFeature } from '../registry.js';
import { createAudioEngine, defaultSettings, normalizeSettings, selectTrack } from '../../engine/audio.js';
import { festivalLit, PLAZA } from '../festival-state.js';
import { lightupStatus } from './festival.js';
import { renderCredits } from './music-credits.js';
import { createVolumeSection } from './music-settings.js';
import { hasQueryValue } from '../query.js';

export { creditSections, pickText } from './music-credits.js';

export const ID = 'music';
// 互動手勢：手機的觸控 pointerdown 不算「使用者啟用」（只有 pointerup／touchend／click 算），所以這幾種都要聽；
// 沒到 running 之前每一次都會再呼叫 resume()（見 engine/audio.js 的 unlock）。
const GESTURES = ['pointerdown', 'pointerup', 'keydown', 'touchend', 'click'];
/** 點燈快轉時，整段的點燈音效在這麼久內淡出（音效不跟著加速）。 */
export const LANTERN_FADE_MS = 150;

/** 網址有 ?mute=1：測試時用，音樂與音效完全不播。 @param {any} env */
export function muteRequested(env) {
  try {
    return hasQueryValue(new URLSearchParams(env.location?.search ?? ''), 'mute', '1');
  } catch {
    return false;
  }
}

/** 目前在用的播放器與音訊設定（最後一個 init 的音樂模組）；?mute=1 或沒有音訊設定時是 null。 */
/** @type {{ engine: ReturnType<typeof createAudioEngine>, audio: any } | null} */
let shared = null;

/**
 * 開場、過場用的音樂片段：別的功能模組 import 這個來播 content/shared/data/audio.json 的 `cues`。
 * 走「音樂」的音量與靜音；音樂模組沒建立播放器（?mute=1）、還沒解鎖、音樂靜音時都是安靜的空操作，也不下載。
 */
export const musicCues = {
  /** @param {string} name audio.cues 的名字 @param {{ since?: number, loop?: boolean, onEnd?: () => void }} [opts] */
  play(name, opts) {
    const file = shared?.audio.cues?.[name];
    if (!shared || !file) return { stop() {}, playing: false, ready: Promise.resolve(false) };
    return shared.engine.cue(file, opts);
  },
  /**
   * 直接播一個音檔（/audio/ 底下；開發者小房間的點唱機用：落選的音樂、換掉的舊音效）。規則跟 play 一樣。
   * `cache: false`：解碼好的音檔播完就放掉（見 audio.js 的 cue）。
   * @param {AudioFiles} file @param {{ since?: number, loop?: boolean, onEnd?: () => void, cache?: boolean }} [opts]
   */
  playFile(file, opts) {
    if (!shared || !file) return { stop() {}, playing: false, ready: Promise.resolve(false) };
    return shared.engine.cue(file, opts);
  },
  /** 壓住場景背景音樂（ms 內淡到無聲）。 @param {string} key @param {number} [ms] */
  hold(key, ms) { shared?.engine.hold(key, ms); },
  /** 放開：新場景的曲子照原本的 fadeMs 淡入。 @param {string} key */
  release(key) { shared?.engine.release(key); },
};

/**
 * @param {{ AudioContext?: any, fetch?: typeof fetch, document?: Document, location?: { search: string }, performance?: { now(): number } }} [env] 測試時換成假的
 */
export function createMusicFeature(env = /** @type {any} */ (globalThis)) {
  const doc = env.document;
  /** @type {ReturnType<typeof createAudioEngine> | null} */
  let engine = null;
  /** @type {any} */ let audio = null;
  /** @type {import('../../engine/audio.js').AudioSettings} */ let settings = { music: 0, sfx: 0, musicMuted: false, sfxMuted: false };
  /** @type {ReturnType<typeof createVolumeSection> | null} 最後打開的那一份音量面板 */ let ui = null;
  let forcedMute = false;
  let cardCount = 0;
  let wonSeen = false;
  let sheetSeen = /** @type {string | null} */ (null);
  /** @type {string | null} */ let nextTrack = null;
  /** @type {string | null} */ let pendingPreload = null;
  /** @type {{ stop: (ms?: number) => void } | null} 正在播的整段點燈音效 */ let lantern = null;
  let lightingSeen = false;
  let fastSeen = false;
  let litSeen = false;

  /** 預抓排在主線下一站的曲子；支線用出口預測。 @param {Ctx} ctx @param {string} sceneId @param {boolean} replaying */
  function predictTrack(ctx, sceneId, replaying) {
    const flow = [ctx.content.start?.scene, ...(ctx.content.flow ?? []).map((step) => step.room)];
    const index = flow.indexOf(sceneId);
    const scene = ctx.content.scenes?.[sceneId];
    const exits = (scene?.objects ?? []).flatMap((obj) => obj.door ? [obj.door.to] : []);
    const forwardExit = scene?.objects.find((obj) => obj.door?.requires === sceneId)?.door?.to;
    const rooms = [index >= 0 ? flow[index + 1] : undefined, forwardExit, ...exits];
    const current = selectTrack(audio, sceneId, replaying);
    for (const room of rooms) {
      const candidate = room ? selectTrack(audio, room) : null;
      if (candidate && candidate !== current) return candidate;
    }
    return null;
  }

  function schedulePreload() {
    if (!nextTrack || nextTrack === pendingPreload) return;
    const track = pendingPreload = nextTrack;
    const preload = () => {
      if (pendingPreload === track && nextTrack === track) engine?.prefetch(track);
    };
    const view = doc?.defaultView;
    if (view?.requestIdleCallback) view.requestIdleCallback(preload);
    else view?.setTimeout(preload, 750);
  }

  /** 音量套用了、還沒存（滑桿還在拉）。 */
  let unsaved = false;

  /** @param {Ctx} ctx */
  function saveSettings(ctx) {
    unsaved = false;
    ctx.setFeatureData(ID, { ...settings });
  }

  /**
   * 改音量：馬上套用、更新面板。save 是 false（滑桿還在拉）時先不存，放開時再叫一次才存；跟上次存的一樣就不寫。
   * @param {Ctx} ctx @param {Partial<import('../../engine/audio.js').AudioSettings>} patch @param {boolean} [save]
   */
  function change(ctx, patch, save = true) {
    const keys = /** @type {(keyof typeof settings)[]} */ (Object.keys(patch));
    if (keys.some((key) => patch[key] !== settings[key])) {
      settings = { ...settings, ...patch };
      engine?.setSettings(settings);
      unsaved = true;
    }
    if (save && unsaved) saveSettings(ctx);
    ui?.render(ctx);
  }

  // ── 事件音效 ──
  /** 盯著狀態有沒有變：拿到證據卡、過關、失敗、祭典點燈。（核心沒有這些事件的掛鉤，用每幀比對，不用改核心。） @param {Ctx} ctx */
  function watchEvents(ctx) {
    if (!engine) return;
    const cards = ctx.game.cards.length;
    if (cards > cardCount) void engine.play('card');
    cardCount = cards;
    const won = Boolean(ctx.game.replay?.wonAt);
    if (won && !wonSeen) void engine.play('clear');
    wonSeen = won;
    const sheet = ctx.sheet.kind ?? null;
    if (sheet !== sheetSeen) {
      if (sheet === 'lost') void engine.play('fail');
      else if (sheet === 'egg') void engine.play('card');
      sheetSeen = sheet;
    }
    watchLightup(ctx);
  }

  /**
   * 祭典廣場點燈：開始時放整段點燈音效（對齊動畫的時間軸）；快轉時淡出整段；
   * 快轉或減少動態結束時只放最後一亮的短音。正常播完不另外放（整段本來就收在最後一亮）。
   * @param {Ctx} ctx
   */
  function watchLightup(ctx) {
    if (!engine) return;
    const light = lightupStatus();
    if (light.lighting && !lightingSeen && !light.reduced) {
      lantern?.stop(LANTERN_FADE_MS);
      lantern = engine.voice('lantern', { since: light.startedAt });
    }
    const fast = light.lighting && light.fast;
    if (fast && !fastSeen) stopLantern();
    const lit = festivalLit(ctx.game.inspected);
    if (lit && !litSeen && lightingSeen) {
      if (light.reduced || light.fast) {
        stopLantern();
        void engine.play('lantern-end');
      }
      lantern = null;
    }
    lightingSeen = light.lighting;
    fastSeen = fast;
    litSeen = lit;
  }

  function stopLantern() {
    lantern?.stop(LANTERN_FADE_MS);
    lantern = null;
  }

  return defineFeature({
    id: ID,
    preferences: ['music', 'sfx', 'musicMuted', 'sfxMuted'],

    /** 讀音量設定、建立播放器、綁互動解鎖與按鈕音效、畫音量面板。 @param {Ctx} ctx */
    init(ctx) {
      audio = ctx.content.audio;
      if (!audio) return;
      const defaults = defaultSettings(audio);
      settings = normalizeSettings(ctx.featureData(ID), defaults);
      // 網址帶 ?mute=1（測試用）：完全不出聲，連 AudioContext 都不建立；音量面板與存檔照常
      forcedMute = muteRequested(env);
      /** 互動手勢：觸控的 pointerdown 還不是使用者啟用，只重試 resume()；AudioContext 等 pointerup／touchend／click 才建（滑鼠、按鍵照舊一碰就建，桌機不變）。 @param {Event} event */
      const unlock = (event) => {
        const touchDown = event.type === 'pointerdown' && /** @type {PointerEvent} */ (event).pointerType === 'touch';
        engine?.unlock({ create: !touchDown });
      };
      let listening = false;
      /** 還沒 running 才聽互動手勢；跑起來就拿掉，之後如果又被系統暫停（手機切 app、來電）再裝回來。 @param {boolean} on */
      const listen = (on) => {
        if (!doc || on === listening) return;
        listening = on;
        for (const type of GESTURES) (on ? doc.addEventListener : doc.removeEventListener).call(doc, type, unlock, true);
      };
      if (!forcedMute) {
        engine = createAudioEngine(audio, { settings, env, onStatus: (status) => {
          listen(status.available && status.state !== 'running');
          if (status.state === 'running' && status.track === status.desired) schedulePreload();
        } });
        engine.select(selectTrack(audio, null));
      }
      shared = engine ? { engine, audio } : null;
      if (doc && engine) {
        doc.addEventListener('visibilitychange', () => engine?.setHidden(doc.visibilityState === 'hidden'));
        doc.addEventListener('click', (event) => {
          const button = /** @type {Element | null} */ (event.target)?.closest?.('button');
          if (!button || /** @type {HTMLButtonElement} */ (button).disabled || button.id === 'act-btn' || button.id === 'sheet-close') return;
          void engine?.play('select');
        });
      }
    },

    /**
     * 設定面板的音量那一段：接在所有段落後面（`footer`），所以不管模組順序，音量都在特效、畫面大小下面。
     * @param {Ctx} ctx @param {import('../../../../types/feature').SettingsPanel} panel
     */
    settings(ctx, panel) {
      if (!doc) return panel;
      ui = createVolumeSection(doc, ctx, {
        settings: () => settings,
        change: (patch, save) => change(ctx, patch, save),
        preview: () => { void engine?.play('select'); },
      });
      panel.footer.push(ui.root);
      return panel;
    },

    /** 進場時寫回正規化的音量設定。 @param {Ctx} ctx */
    onStart(ctx) {
      if (audio) saveSettings(ctx);
    },

    /** 滑桿拉到一半沒有放開就被收掉（面板關了、觸控被系統取消）：還沒存的音量跟著下一筆存檔寫進去。 @param {Ctx} _ctx @param {SaveData} data */
    onSave(_ctx, data) {
      if (!unsaved) return data;
      unsaved = false;
      return { ...data, ext: { ...data.ext, [ID]: { ...settings } } };
    },

    onRenderText(/** @type {Ctx} */ ctx) {
      // 設定面板關掉之後，那一份音量段落已經不在畫面上：不再更新它，也不留著參照
      if (ui && !ui.root.isConnected) ui = null;
      ui?.render(ctx);
      renderCredits(doc, ctx);
    },

    /** @param {Ctx} ctx @param {{ sceneId: string, replaying: boolean, reason: string }} info */
    onEnterScene(ctx, { sceneId, replaying, reason }) {
      if (!engine) return;
      if (reason === 'start') {
        cardCount = ctx.game.cards.length;
        wonSeen = Boolean(ctx.game.replay?.wonAt);
        sheetSeen = ctx.sheet.kind ?? null;
        // 載入已點燈的存檔不放點燈音效
        litSeen = festivalLit(ctx.game.inspected);
        lightingSeen = false;
        fastSeen = false;
      }
      if (sceneId === PLAZA && !festivalLit(ctx.game.inspected)) {
        engine.warm('lantern');
        engine.warm('lantern-end');
      }
      nextTrack = predictTrack(ctx, sceneId, replaying);
      if (!nextTrack) {
        pendingPreload = null;
        engine.prefetch(null);
      }
      const track = selectTrack(audio, sceneId, replaying);
      engine.select(track);
      if (engine.unlocked && engine.current === track) schedulePreload();
      if (reason === 'replay-start') void engine.play('replay');
    },

    /** 回標題：放標題的曲子。 */
    onStop() {
      stopLantern();
      lightingSeen = fastSeen = false;
      nextTrack = pendingPreload = null;
      engine?.prefetch(null);
      engine?.select(selectTrack(audio, null));
    },

    /** @param {Ctx} ctx */
    tick(ctx) {
      watchEvents(ctx);
    },

    /** 自動化測試與除錯用。 */
    snapshot(/** @type {Ctx} */ ctx, /** @type {Snapshot} */ snap) {
      return { ...snap, music: { track: engine?.current ?? null, unlocked: Boolean(engine?.unlocked), forcedMute, ...settings } };
    },
  });
}

export default createMusicFeature();
