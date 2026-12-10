// Task FX14：畫面縮放的設定（features/display.js）——存檔格式、切換立刻重算、「從頭開始」補寫回去。
import { describe, expect, it, vi } from 'vitest';
import display, { parseDisplaySetting, pixelPerfectOf, serializeDisplaySetting, setPixelPerfect } from '../../public/js/game/features/display.js';
import { content, dicts } from '../helpers/content.js';

function fakeCtx(ext = {}) {
  let save = { ext: { ...ext } };
  return {
    resize: vi.fn(),
    getSave: () => save,
    featureData: (id) => save.ext?.[id],
    setFeatureData: (id, value) => {
      const next = { ...save.ext };
      if (value === undefined) delete next[id];
      else next[id] = value;
      save = { ...save, ext: next };
    },
    /** 「從頭開始」：清掉 ext */
    wipe() { save = { ext: {} }; },
  };
}

describe('畫面縮放的設定（Task FX14）', () => {
  it('存檔格式：只有 pixelPerfect === true 才算開；預設（填滿）不存', () => {
    expect(parseDisplaySetting(undefined)).toEqual({ pixelPerfect: false });
    expect(parseDisplaySetting({ pixelPerfect: 'yes' })).toEqual({ pixelPerfect: false });
    expect(parseDisplaySetting([true])).toEqual({ pixelPerfect: false });
    expect(parseDisplaySetting({ pixelPerfect: true })).toEqual({ pixelPerfect: true });
    expect(serializeDisplaySetting(true)).toEqual({ pixelPerfect: true });
    expect(serializeDisplaySetting(false)).toBeUndefined();
  });

  it('init 讀存檔放到 ctx.pixelPerfect', () => {
    const on = fakeCtx({ display: { pixelPerfect: true } });
    display.init(on);
    expect(on.pixelPerfect).toBe(true);
    const off = fakeCtx();
    display.init(off);
    expect(off.pixelPerfect).toBe(false);
  });

  it('切換：存檔、立刻重算畫面', () => {
    const ctx = fakeCtx();
    display.init(ctx);
    setPixelPerfect(ctx, true);
    expect(ctx.pixelPerfect).toBe(true);
    expect(ctx.featureData('display')).toEqual({ pixelPerfect: true });
    expect(ctx.resize).toHaveBeenCalledTimes(1);
    setPixelPerfect(ctx, false);
    expect(pixelPerfectOf(ctx)).toBe(false);
    expect(ctx.getSave().ext).not.toHaveProperty('display');
    expect(ctx.resize).toHaveBeenCalledTimes(2);
  });

  it('「從頭開始」清掉 ext 之後，onStart 把設定補寫回去', () => {
    const ctx = fakeCtx({ display: { pixelPerfect: true } });
    display.init(ctx);
    ctx.wipe();
    display.onStart(ctx);
    expect(ctx.featureData('display')).toEqual({ pixelPerfect: true });
  });

  it('設定面板的字兩種語言都有', () => {
    expect(content).toBeTruthy();
    for (const lang of ['zh-TW', 'en']) {
      const d = dicts[lang]?.display;
      expect(d, lang).toBeTruthy();
      for (const key of ['label', 'pixelPerfect', 'on', 'off']) expect(typeof d[key], `${lang} ${key}`).toBe('string');
      for (const key of ['fill', 'on', 'small']) expect(typeof d.note[key], `${lang} note.${key}`).toBe('string');
    }
  });
});
