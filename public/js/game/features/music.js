// @ts-check
// 功能模組：音樂與音效。依場景（與是否重播中）換背景音樂，在拿到證據卡、過關、失敗、按選單、祭典點燈時放音效。
// 播放與規則在 ../audio.js（純函式＋可注入假 Web Audio 的播放器）；這裡只負責接線、設定面板裡的音量那一段（`settings` 掛鉤）與「關於」裡的素材來源。
// 對照表（場景→曲子、事件→音效）在 content/shared/data/audio.json；作者、來源、授權在 content/shared/credits.json。用 public/audio/cc0、public/audio/ccby 的檔案，加上自己合成的 public/audio/original（開場、過場、過關、失敗、祭典點燈）。
// 瀏覽器要使用者互動過才能出聲：第一次點擊或按鍵之後才建立 AudioContext 開始播。
/** @import { Ctx, Snapshot, Translate } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { createAudioEngine, defaultSettings, normalizeSettings, roundVolume, selectTrack } from '../../engine/audio.js';
import { festivalLit, PLAZA } from '../festival-state.js';
import { lightupStatus } from './festival.js';

export const ID = 'music';
// 互動手勢：手機的觸控 pointerdown 不算「使用者啟用」（只有 pointerup／touchend／click 算），所以這幾種都要聽；
// 沒到 running 之前每一次都會再呼叫 resume()（見 engine/audio.js 的 unlock）。
const GESTURES = ['pointerdown', 'pointerup', 'keydown', 'touchend', 'click'];
/** 點燈快轉時，整段的點燈音效在這麼久內淡出（音效不跟著加速）。 */
export const LANTERN_FADE_MS = 150;

/** credits.json 裡的欄位可以是一個字串（所有語言一樣），也可以是 { 'zh-TW': …, en: … }。 @param {any} value @param {string} lang */
export function pickText(value, lang) {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  return String(value[lang] ?? value['zh-TW'] ?? '');
}

/** 「關於」的素材區塊，照這個順序；音樂與音效放在同一個標題底下，字型另開一個。 */
const KINDS = /** @type {const} */ (['music', 'sfx', 'font']);

/** 同一組曲目可能共用一句說明，後面再接各自的補充。 @param {Set<string>} notes @param {string} lang */
function creditNotes(notes, lang) {
  const sentences = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(lang, { granularity: 'sentence' }) : null;
  const seen = new Set();
  const lines = [];
  for (const note of notes) {
    const parts = sentences
      ? [...sentences.segment(note)].map(({ segment }) => segment)
      : note.split(/(?<=[。！？])|(?<=[.!?])(?=\s)/u);
    const fresh = parts.filter((part) => {
      const text = part.trim();
      if (!text || seen.has(text)) return false;
      seen.add(text);
      return true;
    }).join('').trim();
    if (fresh) lines.push(fresh);
  }
  return lines;
}

/**
 * 「關於」裡的素材來源（content.credits，檔案是 content/shared/credits.json）：依種類（音樂、音效、字型）分區，
 * 同一個作者、同一種授權的合成一組，附來源連結（連到來源網址）、授權（連到授權條款）、更動。
 * @param {any} credits content.credits @param {string} lang @param {Translate} t
 */
export function creditSections(credits, lang, t) {
  /** @type {any[]} */
  const items = credits?.items ?? [];
  return KINDS.map((kind) => {
    /** @type {Map<string, any>} */
    const groups = new Map();
    for (const item of items.filter((i) => i.kind === kind)) {
      const key = `${item.author ?? item.copyright}\n${item.license}`;
      let group = groups.get(key);
      if (!group) {
        const license = credits.licenses?.[item.license] ?? { name: item.license, url: '' };
        group = {
          author: item.author ?? '', copyright: item.copyright ?? '', names: [], license: { id: item.license, ...license },
          collections: new Set(), sources: [], changes: new Set(), modified: false, notes: new Set(),
        };
        groups.set(key, group);
      }
      if (item.collection) group.collections.add(item.collection);
      // 字型與沒有來源網址的（自己合成的音檔）直接列名稱
      if (kind === 'font' || !item.url) group.names.push(pickText(item.title, lang));
      if (item.note) group.notes.add(pickText(item.note, lang));
      // 音效只列出處（一整包），曲子與字型列各自的名稱；網址跟授權條款一樣的不重複列
      const label = kind === 'sfx' ? (item.collection ?? pickText(item.title, lang)) : pickText(item.title, lang);
      if (item.url && item.url !== group.license.url && !group.sources.some((/** @type {any} */ s) => s.title === label && s.url === item.url)) {
        group.sources.push({ title: label, url: item.url });
      }
      if (item.modified) {
        group.modified = true;
        if (item.changes) group.changes.add(pickText(item.changes, lang));
      }
    }
    return {
      kind,
      groups: [...groups.values()].map((group) => ({
        author: group.author && kind === 'music' && group.collections.size === 1
          ? `${group.author}${t('music.fromCollection', { name: [...group.collections][0] })}`
          : group.author,
        copyright: group.copyright,
        names: group.names,
        license: group.license,
        sources: group.sources,
        changes: group.modified ? [...group.changes].join(t('music.trackSep')) : t('music.unchanged'),
        notes: creditNotes(group.notes, lang),
      })),
    };
  }).filter((section) => section.groups.length);
}

/** 網址有 ?mute=1：測試時用，音樂與音效完全不播。 @param {any} env */
export function muteRequested(env) {
  try {
    return new URLSearchParams(env.location?.search ?? '').get('mute') === '1';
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
   * @param {string} file @param {{ since?: number, loop?: boolean, onEnd?: () => void }} [opts]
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
  /** @type {any} */ let ui = null;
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

  /** @param {Ctx} ctx */
  function saveSettings(ctx) {
    ctx.setFeatureData(ID, { ...settings });
  }

  /** @param {Ctx} ctx @param {Partial<import('../../engine/audio.js').AudioSettings>} patch */
  function change(ctx, patch) {
    settings = { ...settings, ...patch };
    engine?.setSettings(settings);
    saveSettings(ctx);
    renderUi(ctx);
  }

  // ── 音量面板（設定面板裡的一段，由 settings 掛鉤加）──
  /** 建一段新的音量面板（每次打開設定面板建一份），之後音量、語言變了就更新這一份。 @param {Ctx} ctx @param {Document} doc */
  function buildSection(ctx, doc) {
    const root = doc.createElement('section');
    root.id = 'music-settings';
    root.className = 'music-settings';
    root.setAttribute('aria-labelledby', 'music-settings-title');
    const heading = doc.createElement('p');
    heading.id = 'music-settings-title';
    heading.className = 'music-heading';
    root.append(heading);
    const rows = /** @type {Record<string, any>} */ ({});
    for (const kind of /** @type {const} */ (['music', 'sfx'])) {
      const row = doc.createElement('div');
      row.className = 'music-row';
      const label = doc.createElement('label');
      label.htmlFor = `music-vol-${kind}`;
      const slider = doc.createElement('input');
      slider.type = 'range';
      slider.id = `music-vol-${kind}`;
      slider.min = '0';
      slider.max = '100';
      slider.step = '5';
      const out = doc.createElement('output');
      out.htmlFor = slider.id;
      const mute = doc.createElement('button');
      mute.type = 'button';
      mute.className = 'plain-btn music-mute';
      slider.addEventListener('input', () => {
        change(ctx, { [kind]: roundVolume(Number(slider.value) / 100) });
      });
      // 放開滑桿時給一聲，才聽得出音效多大聲（音樂本來就在播）
      slider.addEventListener('change', () => { if (kind === 'sfx') void engine?.play('select'); });
      mute.addEventListener('click', () => {
        const key = kind === 'music' ? 'musicMuted' : 'sfxMuted';
        change(ctx, { [key]: !settings[key] });
        ctx.track?.('settings_changed', { setting: kind === 'music' ? 'music_muted' : 'sfx_muted', value: settings[key] });
      });
      row.append(label, slider, out, mute);
      root.append(row);
      rows[kind] = { label, slider, out, mute };
    }
    const hint = doc.createElement('p');
    hint.className = 'music-hint';
    root.append(hint);
    ui = { heading, rows, hint };
    renderUi(ctx);
    return root;
  }

  /** @param {Ctx} ctx */
  function renderUi(ctx) {
    if (!ui) return;
    const t = ctx.t;
    ui.heading.textContent = t('music.settings');
    ui.hint.textContent = t('music.hint');
    for (const kind of ['music', 'sfx']) {
      const row = ui.rows[kind];
      const muted = kind === 'music' ? settings.musicMuted : settings.sfxMuted;
      const volume = settings[/** @type {'music' | 'sfx'} */ (kind)];
      row.label.textContent = t(`music.${kind}`);
      row.slider.value = String(Math.round(volume * 100));
      row.slider.disabled = false;
      row.slider.setAttribute('aria-valuetext', muted ? t('music.mute') : t('music.percent', { n: Math.round(volume * 100) }));
      row.out.textContent = muted ? '—' : t('music.percent', { n: Math.round(volume * 100) });
      row.mute.textContent = t(muted ? 'music.unmute' : 'music.mute');
      row.mute.setAttribute('aria-pressed', String(muted));
      row.mute.setAttribute('aria-label', t('music.rowLabel', { kind: t(`music.${kind}`), action: t(muted ? 'music.unmute' : 'music.mute') }));
    }
  }

  // ── 關於：音樂、音效、字型的來源與授權 ──
  /** @param {Ctx} ctx */
  function renderCredits(ctx) {
    const about = doc?.getElementById?.('about');
    const credits = ctx.content.credits;
    if (!doc || !about || !credits) return;
    let box = doc.getElementById('about-music');
    if (!box) {
      box = doc.createElement('div');
      box.id = 'about-music';
      box.className = 'about-music';
      about.insertBefore(box, doc.getElementById('btn-about-back'));
    }
    const t = ctx.t;
    /** @param {string} text_ @param {string} [tag] */
    const text = (text_, tag = 'p', className = '') => {
      const node = doc.createElement(tag);
      if (className) node.className = className;
      node.textContent = text_;
      return node;
    };
    /** @param {string} label @param {string} href */
    const link = (label, href) => {
      const a = doc.createElement('a');
      a.textContent = label;
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      return a;
    };
    const nodes = [text(t('music.aboutHeading'), 'h3'), text(t('music.aboutNote'), 'p', 'about-music-note')];
    for (const section of creditSections(credits, ctx.i18n.lang, t)) {
      if (section.kind === 'font') nodes.push(text(t('music.fontHeading'), 'h3'));
      else nodes.push(text(t(`music.${section.kind}`), 'h4'));
      for (const entry of section.groups) {
        const item = doc.createElement('div');
        item.className = 'music-credit';
        item.dataset.credit = `${section.kind}:${entry.author || entry.copyright}`;
        if (entry.names.length) item.append(text(`${t('music.name')}${entry.names.join(t('music.trackSep'))}`, 'p', 'music-credit-by'));
        if (entry.author) item.append(text(`${t('music.by')}${entry.author}`, 'p', 'music-credit-by'));
        if (entry.copyright) item.append(text(`${t('music.copyright')}${entry.copyright}`, 'p', 'music-credit-by'));
        if (entry.sources.length) {
          const tracks = doc.createElement('p');
          tracks.className = 'music-credit-tracks';
          tracks.append(t('music.source'));
          entry.sources.forEach((/** @type {any} */ track, /** @type {number} */ i) => {
            if (i) tracks.append(t('music.trackSep'));
            tracks.append(link(track.title, track.url));
          });
          item.append(tracks);
        }
        const license = doc.createElement('p');
        license.className = 'music-credit-license';
        // All rights reserved（自製的）沒有授權條款的網址：只寫名稱
        license.append(t('music.license'), entry.license.url ? link(entry.license.name, entry.license.url) : entry.license.name);
        item.append(license, text(`${t('music.changes')}${entry.changes}`, 'p', 'music-credit-changes'));
        for (const note of entry.notes) item.append(text(note, 'p', 'music-credit-note'));
        nodes.push(item);
      }
    }
    box.replaceChildren(...nodes);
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
      if (doc) panel.footer.push(buildSection(ctx, doc));
      return panel;
    },

    /** 「從頭開始」會清掉存檔的 ext：把音量設定寫回去。 @param {Ctx} ctx */
    onStart(ctx) {
      if (audio) saveSettings(ctx);
    },

    onRenderText(/** @type {Ctx} */ ctx) {
      renderUi(ctx);
      renderCredits(ctx);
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
