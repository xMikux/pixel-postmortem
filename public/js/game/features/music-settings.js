// @ts-check
// 設定面板裡的音量那一段：音樂與音效各一列（滑桿、百分比、靜音鈕），加一句說明。
// 音量存在哪、怎麼套到播放器由呼叫端（music.js）決定：這裡只畫 DOM、把操作轉成 change／preview。
/** @import { Ctx } from '../../../../types/ctx' */
/** @import { AudioSettings } from '../../engine/audio.js' */
import { roundVolume } from '../../engine/audio.js';

const KINDS = /** @type {const} */ (['music', 'sfx']);

/**
 * 建一段新的音量面板（每次打開設定面板建一份）；之後音量、語言變了呼叫 render 更新這一份。
 * @param {Document} doc @param {Ctx} ctx
 * @param {{ settings: () => AudioSettings, change: (patch: Partial<AudioSettings>, save?: boolean) => void, preview: () => void }} opts
 *   settings：現在的音量；change：改音量（呼叫端套用並呼叫 render；save 是 false 時先不存檔，滑桿還在拉）；
 *   preview：放開音效滑桿時給一聲
 */
export function createVolumeSection(doc, ctx, { settings, change, preview }) {
  const root = doc.createElement('section');
  root.id = 'music-settings';
  root.className = 'music-settings';
  root.setAttribute('aria-labelledby', 'music-settings-title');
  const heading = doc.createElement('p');
  heading.id = 'music-settings-title';
  heading.className = 'music-heading';
  root.append(heading);
  const rows = /** @type {Record<string, any>} */ ({});
  for (const kind of KINDS) {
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
    const volume = () => ({ [kind]: roundVolume(Number(slider.value) / 100) });
    // 拉的時候每一格都套用（聽得到、數字跟著變），不存檔；放開（鍵盤是每按一下）才存一次
    slider.addEventListener('input', () => change(volume(), false));
    slider.addEventListener('change', () => {
      change(volume());
      // 放開滑桿時給一聲，才聽得出音效多大聲（音樂本來就在播）
      if (kind === 'sfx') preview();
    });
    mute.addEventListener('click', () => {
      const key = kind === 'music' ? 'musicMuted' : 'sfxMuted';
      change({ [key]: !settings()[key] });
      ctx.track?.('settings_changed', { setting: kind === 'music' ? 'music_muted' : 'sfx_muted', value: settings()[key] });
    });
    row.append(label, slider, out, mute);
    root.append(row);
    rows[kind] = { label, slider, out, mute };
  }
  const hint = doc.createElement('p');
  hint.className = 'music-hint';
  root.append(hint);

  /** 照現在的音量與語言填字、滑桿位置、aria。 @param {Ctx} ctx */
  function render(ctx) {
    const t = ctx.t;
    const now = settings();
    heading.textContent = t('music.settings');
    hint.textContent = t('music.hint');
    for (const kind of KINDS) {
      const row = rows[kind];
      const muted = kind === 'music' ? now.musicMuted : now.sfxMuted;
      const volume = now[kind];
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

  render(ctx);
  return { root, render };
}
