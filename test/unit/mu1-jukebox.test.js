// 開發者小房間的點唱機與告示板的自製音樂。
// 一律用假的 Web Audio（test/helpers/fake-audio.js），不真的出聲。
import { existsSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createJukebox, JUKEBOX_FADE, JUKEBOX_HOLD } from '../../public/js/game/features/devroom/jukebox.js';
import { createMusicFeature } from '../../public/js/game/features/music.js';
import { content, dicts } from '../helpers/content.js';
import { createFakeAudio, fakeCues, flush } from '../helpers/fake-audio.js';

const PUBLIC = new URL('../../public/', import.meta.url);
const audio = content.audio;
const originals = (name) => [`/audio/original/${name}.ogg`, `/audio/original/${name}.mp3`];

describe('開發者小房間：點唱機', () => {
  const room = content.devroom;
  const box = room.jukebox;
  const tracks = box.groups.flatMap((g) => g.tracks);

  it('落選的候選曲、換掉的舊音效和採用的版本，檔案都在', () => {
    const files = tracks.flatMap((t) => t.parts.flatMap((p) => p.file));
    for (const name of ['reject-intro-a-investigation', 'reject-intro-b-minimal', 'reject-travel-tick', 'reject-travel-hop', 'reject-clear-fanfare', 'reject-clear-chime', 'reject-lantern-b', 'reject-lantern-c']) {
      for (const file of originals(name)) expect(files).toContain(file);
    }
    expect(files).toContain('/audio/cc0/kenney-jingle-nes00.mp3');
    expect(files).toContain('/audio/cc0/sfx-negative1.wav');
    for (const file of files) expect(existsSync(new URL(`.${file}`, PUBLIC)), file).toBe(true);
    expect(tracks.filter((t) => t.status === 'reject')).toHaveLength(10);
    expect(tracks.filter((t) => t.status === 'old')).toHaveLength(2);
    // 每一組都有一首採用的，可以跟落選的比較
    for (const group of box.groups) expect(group.tracks.filter((t) => t.status === 'chosen'), group.id).toHaveLength(1);
    // 採用的過場：循環段循環兩小節再接抵達
    const steps = tracks.find((t) => t.id === 'travel-steps');
    expect(steps.parts).toEqual([{ file: audio.cues.travelLoop, loopMs: 3312 }, { file: audio.cues.travelArrive }]);
  });

  it('房間主題組試聽採用的場景音樂和兩首落選稿', () => {
    const group = box.groups.find((g) => g.id === 'devroom');
    expect(group.tracks.map(({ status, parts }) => [status, parts])).toEqual([
      ['chosen', [{ file: audio.tracks[audio.scenes.devroom] }]],
      ['reject', [{ file: originals('reject-devroom-workshop') }]],
      ['reject', [{ file: originals('reject-devroom-musicbox') }]],
    ]);
  });

  it('點燈音效組：採用 A（整段），B、C 落選；網站上不留 B、C 的最後一亮短音', () => {
    const group = box.groups.find((g) => g.id === 'lantern');
    expect(group.tracks.map(({ status, parts }) => [status, parts])).toEqual([
      ['chosen', [{ file: audio.sfx.lantern }]],
      ['reject', [{ file: originals('reject-lantern-b') }]],
      ['reject', [{ file: originals('reject-lantern-c') }]],
    ]);
    for (const name of ['lantern-b', 'lantern-c', 'lantern-b-end', 'lantern-c-end']) {
      for (const file of originals(name)) expect(existsSync(new URL(`.${file}`, PUBLIC)), file).toBe(false);
    }
  });

  it('說明文字繁中、英文都有：每首一句特色、每組一句最後選了哪版', () => {
    for (const lang of ['zh-TW', 'en']) {
      const get = (key) => key.split('.').reduce((o, k) => o?.[k], dicts[lang]);
      for (const key of [box.name, box.intro, box.footer, ...box.groups.flatMap((g) => [g.title, g.verdict]), ...tracks.flatMap((t) => [t.name, t.note])]) {
        expect(typeof get(key), `${lang} ${key}`).toBe('string');
      }
      for (const key of ['mutedHint', 'nowPlaying', 'idle', 'play', 'stop', 'playLabel', 'stopLabel', 'status.chosen', 'status.reject', 'status.old']) {
        expect(typeof get(`devroom.jukebox.${key}`), `${lang} ${key}`).toBe('string');
      }
    }
    const zh = (key) => key.split('.').reduce((o, k) => o?.[k], dicts['zh-TW']);
    expect(zh(box.groups.find((g) => g.id === 'intro').verdict)).toContain('懸著的和弦');
    expect(zh(box.groups.find((g) => g.id === 'travel').verdict)).toContain('同一套低音');
    expect(zh(box.groups.find((g) => g.id === 'clear').verdict)).toMatch(/大調.*像失敗.*成對/s);
  });

  it('場景裡有一台點唱機（專用圖 dr-jukebox，製作者用 PixelLab 畫），不算進「幕後花絮」與落選名冊', () => {
    const scene = content.scenes.devroom;
    const obj = scene.objects.find((o) => o.jukebox);
    expect(obj).toMatchObject({ id: 'jukebox', prop: { sprite: 'dr-jukebox' } });
    expect(obj.exhibit ?? obj.extra ?? obj.cut ?? obj.corner).toBeUndefined();
    const flags = [...room.exhibits, ...room.extras].map((e) => e.flag);
    expect(flags.some((f) => f.includes('jukebox'))).toBe(false);
    expect(room.crate.pool).not.toContain('jukebox');
    expect(room.crate.pool).not.toContain('jukebox-drafts');
    expect(room.crate.notes).toContain('jukebox-drafts');
  });

  it('不支援 Opus 時，點唱機用音樂引擎播 MP3，播完清掉播放狀態', async () => {
    const fake = createFakeAudio();
    const document = Object.assign(new EventTarget(), { createElement: () => ({ canPlayType: () => '' }) });
    const feature = createMusicFeature({ ...fake.env, document });
    feature.init({ content, featureData: () => undefined });
    document.dispatchEvent(new Event('keydown'));
    await flush();
    const player = createJukebox();
    const chosen = tracks.find((track) => track.id === 'intro-a');
    player.toggle(chosen);
    await flush();
    const file = originals('reject-intro-a-investigation')[1];
    expect(fake.log.fetched.filter((path) => path.startsWith('/audio/original/'))).toEqual([file]);
    expect(player.playing).toBe(chosen.id);
    const played = fake.log.started.at(-1);
    expect(played.buffer.bytes).toBe(file);
    played.source.onended();
    expect(player.playing).toBeNull();
  });

  describe('播放器（createJukebox）', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });
    const byId = (id) => tracks.find((t) => t.id === id);

    it('點一首：壓住房間背景音樂、播那一版；再點同一首就停，背景音樂放開', async () => {
      const cues = fakeCues();
      const changes = [];
      const player = createJukebox(cues, { onChange: (s) => changes.push(s.playing) });
      player.toggle(byId('intro-a'));
      expect(cues.calls[0]).toEqual(['hold', JUKEBOX_HOLD, JUKEBOX_FADE.hold]);
      expect(cues.handles[0].name).toEqual(originals('reject-intro-a-investigation'));
      expect(player.playing).toBe('intro-a');
      player.toggle(byId('intro-a'));
      expect(cues.handles[0].stops).toEqual([JUKEBOX_FADE.stop]);
      expect(player.playing).toBeNull();
      expect(cues.calls.at(-1)).toEqual(['release', JUKEBOX_HOLD]);
      expect(changes).toEqual(['intro-a', null]);
    });

    it('換一首：先停前一首再播新的；stop()（關面板、離開房間）也停', () => {
      const cues = fakeCues();
      const player = createJukebox(cues);
      player.toggle(byId('clear-fanfare'));
      player.toggle(byId('clear-old'));
      expect(cues.handles[0].stops).toEqual([JUKEBOX_FADE.stop]);
      expect(cues.handles[1].name).toBe('/audio/cc0/kenney-jingle-nes00.mp3');
      expect(player.playing).toBe('clear-old');
      player.stop();
      expect(cues.handles[1].stops).toEqual([JUKEBOX_FADE.stop]);
      expect(player.playing).toBeNull();
      expect(cues.calls.filter((c) => c[0] === 'hold')).toHaveLength(2);
      expect(cues.calls.filter((c) => c[0] === 'release')).toHaveLength(2);
    });

    it('播完自己停：按鈕恢復、背景音樂放開', async () => {
      const cues = fakeCues();
      const player = createJukebox(cues);
      player.toggle(byId('fail-old'));
      await vi.advanceTimersByTimeAsync(0);
      cues.handles[0].opts.onEnd();
      expect(player.playing).toBeNull();
      expect(cues.calls.at(-1)).toEqual(['release', JUKEBOX_HOLD]);
    });

    it('採用的過場：循環段循環 loopMs 後用短淡出接抵達，抵達播完才結束', async () => {
      const cues = fakeCues();
      const player = createJukebox(cues);
      player.toggle(byId('travel-steps'));
      expect(cues.handles[0].opts.loop).toBe(true);
      expect(cues.handles[0].opts.cache).toBe(false); // 整首曲子解碼後很大：播完就放掉
      await vi.advanceTimersByTimeAsync(3311);
      expect(cues.handles).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(cues.handles[0].stops).toEqual([JUKEBOX_FADE.part]);
      expect(cues.handles[1].name).toEqual(audio.cues.travelArrive);
      cues.handles[0].opts.onEnd(); // 循環段被我們停掉的 onended：不算播完
      expect(player.playing).toBe('travel-steps');
      expect(cues.handles[1].opts.cache).toBe(false);
      cues.handles[1].opts.onEnd();
      expect(player.playing).toBeNull();
    });

    it('沒出聲（音樂靜音、還沒互動、?mute=1）：不當成在播，告訴玩家為什麼聽不到', async () => {
      const cues = fakeCues();
      cues.playFile = (file, opts) => ({ stop: vi.fn(), playing: false, ready: Promise.resolve(false), name: file, opts });
      const states = [];
      const player = createJukebox(cues, { onChange: (s) => states.push(s) });
      player.toggle(byId('intro-b'));
      await vi.advanceTimersByTimeAsync(0);
      expect(player.playing).toBeNull();
      expect(player.silent).toBe(true);
      expect(states.at(-1)).toEqual({ playing: null, silent: true });
      expect(cues.calls.at(-1)).toEqual(['release', JUKEBOX_HOLD]);
    });
  });
});

describe('告示板：original-music（12/10）', () => {
  it('在遊戲命名至上線之間，格式跟 game-name 一樣，兩種語言都有', () => {
    const node = content.devroom.timeline.find((n) => n.id === 'original-music');
    const ref = content.devroom.timeline.find((n) => n.id === 'game-name');
    expect(Object.keys(node).sort()).toEqual(Object.keys(ref).sort());
    expect(node.at.startsWith('2026-12-10')).toBe(true);
    expect(node.at > ref.at).toBe(true);
    expect(node.milestone).toBe('prelaunch');
    for (const lang of ['zh-TW', 'en']) {
      const tl = dicts[lang].devroom.tl['original-music'];
      expect(typeof tl.title).toBe('string');
      expect(typeof tl.body).toBe('string');
    }
    expect(dicts['zh-TW'].devroom.tl['original-music'].body).toMatch(/偵探感.*偵探步伐.*破案/s);
  });
});
