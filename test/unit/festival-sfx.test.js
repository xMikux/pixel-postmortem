// 祭典廣場點燈的音效：開始時放整段（lantern）；快轉時把整段淡出、結束時只放最後一亮（lantern-end）；
// 減少動態只在淡入結束時放最後一亮；正常播完不另外放；載入已點燈的存檔不放。
import { afterEach, describe, expect, it, vi } from 'vitest';
import festival from '../../public/js/game/features/festival.js';
import { createMusicFeature, LANTERN_FADE_MS } from '../../public/js/game/features/music.js';
import { LIGHTUP_MS, LIGHTUP_REDUCED_MS, SKIP_FAST_MS } from '../../public/js/game/features/festival-light.js';
import { FESTIVAL_LIT_FLAG, FINALE_FLAG } from '../../public/js/game/festival-state.js';
import { content } from '../helpers/content.js';
import { createFakeAudio, flush } from '../helpers/fake-audio.js';
import { installBusyLock } from '../../public/js/game/busy.js';

const LANTERN = content.audio.sfx.lantern[1];
const LANTERN_END = content.audio.sfx['lantern-end'][1];
const ARRIVAL = 'plaza/festival-arrival';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** 人在廣場（剛下山、還沒點燈，或已點燈的存檔），音樂模組已解鎖。 */
async function setup({ inspected = [FINALE_FLAG, ARRIVAL], reduced = false } = {}) {
  const keys = new EventTarget();
  vi.stubGlobal('addEventListener', keys.addEventListener.bind(keys));
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
  const fake = createFakeAudio();
  const listeners = /** @type {Record<string, Function[]>} */ ({});
  const doc = {
    addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
    removeEventListener: (type, fn) => { listeners[type] = (listeners[type] ?? []).filter((f) => f !== fn); },
    getElementById: () => null,
    visibilityState: 'visible',
  };
  const music = createMusicFeature({ ...fake.env, document: /** @type {any} */ (doc), performance });
  let ext = {};
  const ctx = /** @type {any} */ (installBusyLock({
    content,
    t: (key) => key,
    game: { sceneId: 'plaza', scene: content.scenes.plaza, inspected: new Set(inspected), cards: [], replay: null },
    sheet: { kind: null },
    visible: [],
    canvas: new EventTarget(),
    held: new Set(),
    reduced: () => reduced,
    markInspected: (id) => ctx.game.inspected.add(`plaza/${id}`),
    refreshObjects() { ctx.visible = festival.objects(ctx, [...ctx.game.scene.objects]); },
    say() {},
    showToast() {},
    featureData: (id) => ext[id],
    setFeatureData: (id, value) => { ext = { ...ext, [id]: value }; },
  }));
  music.init(ctx);
  for (const fn of [...(listeners.keydown ?? [])]) fn({ type: 'keydown', target: {} });
  await flush();
  festival.onStart(ctx);
  music.onStart(ctx);
  ctx.refreshObjects();
  music.onEnterScene(ctx, { sceneId: 'plaza', from: 'plaza', replaying: false, reason: 'start' });
  /** 一幀：點燈與音樂各跑一次 tick。 @param {number} now */
  const frame = async (now) => {
    clock.mockReturnValue(now);
    festival.tick(ctx, { now, frozen: false });
    music.tick(ctx);
    await flush();
  };
  /** @param {number} now */
  const press = (now) => {
    clock.mockReturnValue(now);
    ctx.canvas.dispatchEvent(new Event('pointerdown', { cancelable: true }));
  };
  /** 點燈音效（不含場景背景音樂）依序開始播的檔案。 */
  const played = () => fake.log.started.map((s) => s.buffer.bytes).filter((file) => file.includes('/lantern'));
  const voice = () => fake.log.started.find((s) => s.buffer.bytes === LANTERN)?.source;
  return { ctx, music, fake, frame, press, played, voice };
}

describe('點燈音效', () => {
  it('audio.json：lantern 是候選 A 的整段，lantern-end 是 A 的最後一亮', () => {
    expect(LANTERN).toBe('/audio/original/lantern-a.mp3');
    expect(LANTERN_END).toBe('/audio/original/lantern-a-end.mp3');
  });

  it('正常播完：開始時放一次整段，從頭播；結束時不另外放、也不切掉整段的尾音', async () => {
    const { frame, played, voice, fake, ctx } = await setup();
    await frame(0);
    expect(played()).toEqual([LANTERN]);
    expect(fake.log.started.find((s) => s.buffer.bytes === LANTERN)?.offset).toBe(0);
    for (let t = 16; t < LIGHTUP_MS; t += 400) await frame(t);
    await frame(LIGHTUP_MS);
    expect(ctx.game.inspected.has(FESTIVAL_LIT_FLAG)).toBe(true);
    await frame(LIGHTUP_MS + 16);
    expect(played()).toEqual([LANTERN]);
    expect(fake.log.stopped).not.toContain(voice());
  });

  it('快轉：整段在 150ms 內淡出（不跟著加速），快轉完放一次最後一亮', async () => {
    const { frame, press, played, voice, fake } = await setup();
    await frame(0);
    await frame(900);
    press(1000);
    await frame(1000);
    const source = voice();
    expect(fake.log.stopped).toContain(source);
    expect(source.to[0].gain.calls).toContainEqual(['ramp', 0]);
    expect(LANTERN_FADE_MS).toBe(150);
    expect(played()).toEqual([LANTERN]);
    await frame(1000 + SKIP_FAST_MS);
    await frame(1000 + SKIP_FAST_MS + 16);
    expect(played()).toEqual([LANTERN, LANTERN_END]);
  });

  it('快轉中再按一下立刻結束（同一幀裡快轉又結束）：整段淡出、最後一亮放一次', async () => {
    const { frame, press, played, voice, fake } = await setup();
    await frame(0);
    press(800);
    press(820);
    await frame(820);
    expect(fake.log.stopped).toContain(voice());
    expect(played()).toEqual([LANTERN, LANTERN_END]);
    await frame(2000);
    expect(played()).toEqual([LANTERN, LANTERN_END]);
  });

  it('減少動態：不放整段，淡入結束時放一次最後一亮', async () => {
    const { frame, played } = await setup({ reduced: true });
    await frame(0);
    await frame(LIGHTUP_REDUCED_MS / 2);
    expect(played()).toEqual([]);
    await frame(LIGHTUP_REDUCED_MS);
    await frame(LIGHTUP_REDUCED_MS + 16);
    expect(played()).toEqual([LANTERN_END]);
  });

  it('載入已點燈的存檔：不放任何點燈音效', async () => {
    const { frame, played } = await setup({ inspected: [FINALE_FLAG, FESTIVAL_LIT_FLAG] });
    for (let t = 0; t <= 2000; t += 500) await frame(t);
    expect(played()).toEqual([]);
  });

  it('點燈中回標題：整段淡出，不放最後一亮', async () => {
    const { frame, played, voice, fake, ctx, music } = await setup();
    await frame(0);
    festival.onStop(ctx);
    music.onStop();
    await flush();
    expect(fake.log.stopped).toContain(voice());
    expect(played()).toEqual([LANTERN]);
  });
});
