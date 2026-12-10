// @ts-check
import { describe, expect, it } from 'vitest';
import {
  createGovernor, effectiveLevel, FX_CHOICES, FX_LEVELS, initialAutoLevel, isFxChoice, isFxLevel, median, parseFxSetting,
  serializeFxSetting, stepDown, weaker,
} from '../../public/js/game/features/fx-level.js';
import { cleanExt } from '../../public/js/game/save.js';
import { content } from '../helpers/content.js';

const fx = content.fx;

describe('特效等級：選擇', () => {
  it('四個等級由弱到強，選單多一個「自動」', () => {
    expect(FX_LEVELS).toEqual(['off', 'low', 'std', 'high']);
    expect(FX_CHOICES).toEqual(['auto', 'off', 'low', 'std', 'high']);
    expect(isFxLevel('std')).toBe(true);
    expect(isFxLevel('auto')).toBe(false);
    expect(isFxChoice('auto')).toBe(true);
    expect(isFxChoice('ultra')).toBe(false);
    expect(weaker('high', 'low')).toBe('low');
    expect(stepDown('high')).toBe('std');
    expect(stepDown('std')).toBe('low');
    expect(stepDown('low')).toBe('low');
    expect(stepDown('off')).toBe('off');
  });

  it('玩家選了就用玩家的；沒選（自動）用量到的', () => {
    expect(effectiveLevel({ choice: 'high', auto: 'low' })).toBe('high');
    expect(effectiveLevel({ choice: 'off', auto: 'std' })).toBe('off');
    expect(effectiveLevel({ choice: 'auto', auto: 'low' })).toBe('low');
    expect(effectiveLevel({ choice: 'auto', auto: 'std' })).toBe('std');
  });

  it('prefers-reduced-motion：自動就是「關」；玩家自己選的照玩家選的', () => {
    expect(effectiveLevel({ choice: 'auto', auto: 'std', reduced: true })).toBe('off');
    expect(effectiveLevel({ choice: 'auto', auto: 'low', reduced: true })).toBe('off');
    expect(effectiveLevel({ choice: 'off', auto: 'std', reduced: true })).toBe('off');
    expect(effectiveLevel({ choice: 'low', auto: 'std', reduced: true })).toBe('low');
    expect(effectiveLevel({ choice: 'std', auto: 'low', reduced: true })).toBe('std');
    expect(effectiveLevel({ choice: 'high', auto: 'std', reduced: true })).toBe('high');
  });

  it('存檔裡的設定：壞掉或沒有就當作自動，寫出去再讀回來一樣', () => {
    expect(parseFxSetting(undefined)).toEqual({ choice: 'auto', auto: null });
    expect(parseFxSetting('std')).toEqual({ choice: 'auto', auto: null });
    expect(parseFxSetting({ level: 'ultra', auto: 'high' })).toEqual({ choice: 'auto', auto: null });
    expect(parseFxSetting({ level: 'low' })).toEqual({ choice: 'low', auto: null });
    expect(parseFxSetting(serializeFxSetting('auto', 'low'))).toEqual({ choice: 'auto', auto: 'low' });
    expect(serializeFxSetting('high', null)).toEqual({ level: 'high' });
    // 放得進存檔的 ext
    expect(cleanExt({ fx: serializeFxSetting('auto', 'std') })).toEqual({ fx: { level: 'auto', auto: 'std' } });
  });
});

describe('特效等級：依裝置自動選', () => {
  it('還沒量之前的猜測：弱的裝置從「少」開始，其他從「標準」；上次量到的優先；不會自己選「多」', () => {
    expect(initialAutoLevel({})).toBe('std');
    expect(initialAutoLevel({ cores: 8, memory: 8 })).toBe('std');
    expect(initialAutoLevel({ cores: 2 })).toBe('low');
    expect(initialAutoLevel({ cores: 8, memory: 2 })).toBe('low');
    expect(initialAutoLevel({ cores: 2, saved: 'std' })).toBe('std');
    expect(initialAutoLevel({ cores: 16, saved: 'low' })).toBe('low');
    expect(initialAutoLevel({ cores: 64, memory: 64 })).not.toBe('high');
    // 「減少動態效果」不影響這個猜測（它只記裝置跑得動哪一級；自動要不要關是 effectiveLevel 決定）
    const reducedDevice = { reduced: true, cores: 16, memory: 8 };
    expect(initialAutoLevel(reducedDevice)).toBe('std');
  });

  /** 用固定的影格時間餵 seconds 秒，回傳過程中換過的等級。 @param {ReturnType<typeof createGovernor>} gov @param {number} frameMs @param {number} seconds */
  function feed(gov, frameMs, seconds, from = 0) {
    const changes = [];
    let now = from;
    const end = from + seconds * 1000;
    while (now < end) {
      const next = gov.push(now);
      if (next) changes.push(next);
      now += frameMs;
    }
    return { changes, now };
  }

  it('前幾秒很順（60 FPS）：維持標準', () => {
    const gov = createGovernor('std', fx.auto);
    expect(feed(gov, 16.7, 20).changes).toEqual([]);
    expect(gov.level).toBe('std');
    expect(gov.frameMs).toBeCloseTo(16.7, 1);
    expect(gov.windows).toBeGreaterThan(3);
  });

  it('前幾秒就慢（30 FPS）：第一個視窗量完馬上降到「少」，之後不再往下降', () => {
    const gov = createGovernor('std', fx.auto);
    const { changes } = feed(gov, 33.3, 4);
    expect(changes).toEqual(['low']);
    expect(feed(gov, 33.3, 30, 4000).changes).toEqual([]);
    expect(gov.level).toBe('low');
  });

  it('暖機那段（剛進遊戲）不算', () => {
    const gov = createGovernor('std', fx.auto);
    let now = 0;
    for (; now < fx.auto.warmupMs; now += 60) expect(gov.push(now)).toBeNull();
    expect(feed(gov, 16.7, 6, now).changes).toEqual([]);
    expect(gov.level).toBe('std');
  });

  it('玩到一半變慢：要連續兩個視窗都慢才降，只慢一下不降', () => {
    const gov = createGovernor('std', fx.auto);
    let { now } = feed(gov, 16.7, 6);
    // 一個視窗慢，下一個又順了
    ({ now } = feed(gov, 30, 2.6, now));
    expect(gov.level).toBe('std');
    ({ now } = feed(gov, 16.7, 6, now));
    expect(gov.level).toBe('std');
    // 一直慢
    const { changes } = feed(gov, 30, 8, now);
    expect(changes).toEqual(['low']);
  });

  it('分頁切到背景或卡住的長間隔不算慢', () => {
    const gov = createGovernor('std', fx.auto);
    let { now } = feed(gov, 16.7, 2);
    for (let i = 0; i < 6; i++) {
      now += 5000; // 切走五秒
      expect(gov.push(now)).toBeNull();
      ({ now } = feed(gov, 16.7, 1, now + 16.7));
    }
    expect(gov.level).toBe('std');
  });

  it('從「少」猜起、實際很順：升回「標準」一次；上次是量出來的「少」就不升', () => {
    const hinted = createGovernor('low', { ...fx.auto, upgrade: true });
    expect(feed(hinted, 16.7, 5).changes).toEqual(['std']);
    const measured = createGovernor('low', { ...fx.auto, upgrade: false });
    expect(feed(measured, 16.7, 20).changes).toEqual([]);
    expect(measured.level).toBe('low');
  });

  it('自動不會選「多」或「關」', () => {
    expect(createGovernor('high', fx.auto).level).toBe('std');
    expect(createGovernor('off', fx.auto).level).toBe('std');
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });
});
