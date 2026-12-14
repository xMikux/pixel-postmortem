// @ts-check
// 開發者小房間：街機點唱機。開場、過場、過關的落選候選，加上被換掉的舊音效（Kenney nes00、negative1），
// 以及遊戲裡採用的版本（給玩家比較）。點一首播放；再點同一首、換一首、關掉面板或離開房間就停。
// 播放時把房間的背景音樂壓住（musicCues.hold），停下或播完就放開。走「音樂」的音量與靜音；?mute=1、音樂靜音時不下載也不出聲。
// 不算進「幕後花絮」（展示物件＋其他東西）與木箱的落選名冊：那兩個都是看圖的收集，點唱機是另外一件。
/** @import { Ctx, SceneObject } from '../../../../../types/ctx' */
/** @import { AudioFiles } from '../../../engine/audio.js' */
import { el } from '../../../engine/dom.js';
import { musicCues } from '../music.js';
import { room, S } from './state.js';
import { button, openPanel } from './ui.js';

/** 壓住背景音樂用的 key。 */
export const JUKEBOX_HOLD = 'devroom-jukebox';
/** 背景音樂讓位的淡出、停下一首的淡出、循環段接下一段的淡出（ms）。 */
export const JUKEBOX_FADE = { hold: 300, stop: 120, part: 60 };

/**
 * @typedef {{ file: AudioFiles, loopMs?: number }} JukeboxPart
 * @typedef {{ id: string, parts: JukeboxPart[] }} JukeboxTrack
 * @typedef {{ stop: (ms?: number) => void, ready: Promise<boolean> }} CueHandle
 */

/**
 * 播放器（沒有畫面，測試直接用）：一次只播一首；一首可以是幾段接著播（過場的循環段循環 loopMs 再接抵達的收尾）。
 * @param {{ playFile: (file: AudioFiles, opts?: { loop?: boolean, onEnd?: () => void, cache?: boolean }) => CueHandle,
 *   hold: (key: string, ms?: number) => void, release: (key: string) => void }} [cues] 測試時換成假的
 * @param {{ onChange?: (state: { playing: string | null, silent: boolean }) => void, onPlay?: (id: string) => void,
 *   setTimer?: typeof setTimeout, clearTimer?: typeof clearTimeout }} [opts]
 */
export function createJukebox(cues = musicCues, { onChange, onPlay, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  /** @type {{ track: JukeboxTrack, handle: CueHandle | null, timer: any, token: number } | null} */
  let now = null;
  let token = 0;
  let silent = false;

  const changed = () => onChange?.({ playing: now?.track.id ?? null, silent });

  /** @param {number} fadeMs */
  function halt(fadeMs) {
    if (!now) return;
    clearTimer(now.timer);
    now.handle?.stop(fadeMs);
    now = null;
    token += 1;
    cues.release(JUKEBOX_HOLD);
  }

  /** @param {number} mine @param {number} index */
  function playPart(mine, index) {
    if (!now || now.token !== mine) return;
    const part = now.track.parts[index];
    if (!part) {
      halt(0);
      changed();
      return;
    }
    const loop = Boolean(part.loopMs);
    const handle = cues.playFile(part.file, {
      loop,
      cache: false, // 整首曲子解碼後很大：播完就放掉，不一直留在記憶體
      // 自然播完（不是我們停的）：接下一段，最後一段播完就整首結束
      onEnd: () => {
        if (!loop && now?.token === mine && now.handle === handle) playPart(mine, index + 1);
      },
    });
    now.handle = handle;
    void handle.ready.then((ok) => {
      if (!now || now.token !== mine || now.handle !== handle) return;
      if (!ok) {
        // 沒出聲（音樂靜音、還沒解鎖、?mute=1、載不到）：整首當作沒播，告訴玩家為什麼聽不到
        silent = true;
        halt(0);
        changed();
        return;
      }
      silent = false;
      if (index === 0) onPlay?.(now.track.id);
      if (loop) {
        now.timer = setTimer(() => {
          if (!now || now.token !== mine || now.handle !== handle) return;
          handle.stop(JUKEBOX_FADE.part);
          playPart(mine, index + 1);
        }, part.loopMs);
      }
    });
  }

  return {
    /** 正在播哪一首（id）。 */
    get playing() { return now?.track.id ?? null; },
    /** 上一次按播放時有沒有出聲。 */
    get silent() { return silent; },
    /** 點一首：沒在播就播；正在播這首就停；正在播別首就換。 @param {JukeboxTrack} track */
    toggle(track) {
      const same = now?.track.id === track.id;
      halt(JUKEBOX_FADE.stop);
      if (same) {
        changed();
        return;
      }
      token += 1;
      now = { track, handle: null, timer: 0, token };
      cues.hold(JUKEBOX_HOLD, JUKEBOX_FADE.hold);
      playPart(token, 0);
      changed();
    },
    /** 停掉（關面板、離開房間、回標題）。 */
    stop() {
      if (!now) return;
      halt(JUKEBOX_FADE.stop);
      changed();
    },
  };
}

/** 這次進房間用的播放器（面板關掉、離開房間都停）。 @type {ReturnType<typeof createJukebox> | null} */
let player = null;

/** 停掉點唱機（room.js 離開房間、回標題時呼叫）。 */
export function stopJukebox() {
  player?.stop();
}

/** 調查點唱機：打開面板。 @param {Ctx} ctx @param {SceneObject} obj */
export function openJukebox(ctx, obj) {
  const box = room(ctx).jukebox;
  if (!box) return;
  ctx.markInspected(obj.id);
  const t = ctx.t;
  player?.stop();
  /** @type {Map<string, { row: HTMLElement, btn: HTMLButtonElement, name: string }>} */
  const rows = new Map();
  const status = el('p', 'dr-jukebox-status', t('devroom.jukebox.idle'));
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');

  /** @param {{ playing: string | null, silent: boolean }} state */
  const render = ({ playing, silent }) => {
    for (const [id, { row, btn, name }] of rows) {
      const on = id === playing;
      row.classList.toggle('is-playing', on);
      btn.textContent = on ? `■ ${t('devroom.jukebox.stop')}` : `▶ ${t('devroom.jukebox.play')}`;
      btn.setAttribute('aria-pressed', String(on));
      btn.setAttribute('aria-label', t(on ? 'devroom.jukebox.stopLabel' : 'devroom.jukebox.playLabel', { name }));
    }
    const current = playing ? rows.get(playing) : null;
    status.textContent = current ? t('devroom.jukebox.nowPlaying', { name: current.name })
      : silent ? t('devroom.jukebox.mutedHint') : t('devroom.jukebox.idle');
    status.classList.toggle('is-silent', !current && silent);
    if (S.panel?.kind === 'jukebox') Object.assign(S.panel, { playing, silent });
  };
  const mine = createJukebox(musicCues, {
    onChange: (state) => { if (player === mine) render(state); },
    onPlay: (track) => ctx.track?.('jukebox_played', { track }),
  });
  player = mine;

  const groups = box.groups.map((group) => {
    const section = el('section', 'dr-jukebox-group');
    section.dataset.group = group.id;
    section.append(el('h3', 'dr-label', t(group.title)));
    const list = el('ul', 'dr-jukebox-list');
    for (const track of group.tracks) {
      const name = t(track.name);
      const row = el('li', `dr-jukebox-track is-${track.status}`);
      row.dataset.track = track.id;
      const btn = /** @type {HTMLButtonElement} */ (button('', () => mine.toggle(track), 'px-btn dr-jukebox-play'));
      const text = el('div', 'dr-jukebox-text');
      const head = el('p', 'dr-jukebox-name', name);
      head.append(' ', el('span', `dr-tag dr-jukebox-tag is-${track.status}`, t(`devroom.jukebox.status.${track.status}`)));
      text.append(head, el('p', 'dr-caption', t(track.note)));
      row.append(btn, text);
      list.append(row);
      rows.set(track.id, { row, btn, name });
    }
    section.append(list, el('p', 'dr-jukebox-verdict', t(group.verdict)));
    return section;
  });

  openPanel(ctx, t(box.name), [el('p', 'dr-intro', t(box.intro)), status, ...groups, el('p', 'dr-tag', t(box.footer))], {
    className: 'dr-jukebox',
    panel: { kind: 'jukebox', exhibit: 'jukebox', playing: null, silent: false },
    onClose: () => {
      mine.stop();
      if (player === mine) player = null;
    },
  });
  render({ playing: null, silent: false });
}
