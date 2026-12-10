import { describe, expect, it } from 'vitest';
import { cameraFor, clampSpan, compactBars, fillScale, layoutFor, overlayInsets, rectsOverlap } from '../../public/js/engine/render.js';

const world = { w: 640, h: 360 };
const PP = { pixelPerfect: true };

describe('縮放倍率', () => {
  it('1920×1080：3 倍、整個場景佔滿', () => {
    const layout = layoutFor(1920, 1080, world);
    expect(layout).toMatchObject({ scale: 3, whole: true, viewW: 640, viewH: 360, width: 1920, height: 1080 });
  });

  it('像素完美：整數倍率 floor(min(寬 / 640, 高 / 360))', () => {
    expect(layoutFor(1280, 720, world, PP)).toMatchObject({ scale: 2, whole: true });
    expect(layoutFor(1366, 768, world, PP)).toMatchObject({ scale: 2, whole: true });
    expect(layoutFor(2560, 1440, world, PP)).toMatchObject({ scale: 4, whole: true });
    expect(layoutFor(1920, 1200, world, PP)).toMatchObject({ scale: 3, whole: true }); // 比 16:9 高：上下留邊
    expect(layoutFor(3000, 1080, world, PP)).toMatchObject({ scale: 3, whole: true }); // 比 16:9 寬：左右留邊
    expect(layoutFor(1919, 1080, world, PP)).toMatchObject({ scale: 2, whole: true });
  });

  it('倍率小於 2：維持鏡頭跟隨（scale 2，扣掉上下兩條列）', () => {
    const phone = layoutFor(390, 844, world);
    expect(phone).toMatchObject({ scale: 2, whole: false, viewW: 195 });
    expect(phone.viewH).toBe(360); // (844 − 124) / 2 = 360
    const small = layoutFor(1000, 700, world);
    expect(small).toMatchObject({ scale: 2, whole: false, viewW: 500, viewH: 288 });
    expect(layoutFor(1279, 720, world).whole).toBe(false);
  });

  it('跟隨的鏡頭夾在場景範圍內；整個場景時不動', () => {
    const phone = layoutFor(390, 844, world);
    expect(cameraFor([10, 10], phone, world)).toEqual({ camX: 0, camY: 0 });
    expect(cameraFor([630, 350], phone, world)).toEqual({ camX: 640 - 195, camY: 0 });
    expect(cameraFor([320, 180], layoutFor(1920, 1080, world), world)).toEqual({ camX: 0, camY: 0 });
  });
});

describe('手機橫放（Task FX1）', () => {
  it('矮的橫向畫面兩條列併成一條：844×390 的遊戲視野至少 300 px 高', () => {
    expect(compactBars(844, 390)).toBe(true);
    expect(compactBars(390, 844)).toBe(false);
    expect(compactBars(1280, 720)).toBe(false);
    const land = layoutFor(844, 390, world);
    expect(land).toMatchObject({ whole: false, compact: true, scale: 2 });
    expect(land.height).toBeGreaterThanOrEqual(300);
    expect(land.viewH * land.scale).toBeGreaterThanOrEqual(300);
    expect(layoutFor(667, 375, world).viewH * 2).toBeGreaterThanOrEqual(300);
  });

  it('直式手機、寬螢幕不受影響', () => {
    expect(layoutFor(390, 844, world)).toMatchObject({ compact: false, viewH: 360 });
    expect(layoutFor(1280, 720, world)).toMatchObject({ compact: false, whole: true });
  });
});

describe('疊在場景上的兩條列（Task FX1）', () => {
  it('寬螢幕：上下兩條列蓋住的世界像素（標籤要躲開）；手機是 0', () => {
    expect(overlayInsets(layoutFor(1280, 720, world))).toEqual({ top: 30, bottom: 32 });
    expect(overlayInsets(layoutFor(1920, 1080, world))).toEqual({ top: 20, bottom: 64 / 3 });
    expect(overlayInsets(layoutFor(390, 844, world))).toEqual({ top: 0, bottom: 0 });
  });

  it('標籤夾進看得到的範圍：底邊的門的標籤往上挪到動作列上面', () => {
    // 1280×720：動作列從畫布 y = 656 開始；標籤 22 高、原本放在 y = 662
    expect(clampSpan(662, 22, 61, 655)).toBe(633);
    expect(clampSpan(300, 22, 61, 655)).toBe(300);
    expect(clampSpan(-5, 40, 1, 389)).toBe(1);
  });

  it('標籤跟角色重疊的判斷', () => {
    const player = { x: 100, y: 100, w: 32, h: 32 };
    expect(rectsOverlap({ x: 90, y: 120, w: 60, h: 20 }, player)).toBe(true);
    expect(rectsOverlap({ x: 140, y: 120, w: 60, h: 20 }, player)).toBe(false);
    expect(rectsOverlap({ x: 90, y: 132, w: 60, h: 20 }, player)).toBe(false);
  });
});

describe('填滿視窗與像素完美（Task FX14）', () => {
  const FILL1 = { dpr: 1 };
  const FILL2 = { dpr: 2 };

  it('fillScale：raw × dpr 往下捨到 1/4，不小於 2', () => {
    expect(fillScale(2.639, 1)).toBe(2.5);
    expect(fillScale(2.639, 2)).toBe(2.625);
    expect(fillScale(3, 1)).toBe(3);
    expect(fillScale(2.1, 1)).toBe(2);
    expect(fillScale(2.02, 1.1)).toBe(2); // 捨完小於 2 時夾回 2
    expect(fillScale(2.5, Number.NaN)).toBe(2.5); // dpr 不合理當 1
  });

  /** [寬, 高, 填滿 dpr1, 填滿 dpr2, 像素完美] 的 scale；null＝手機（鏡頭跟隨，scale 2） */
  const cases = /** @type {const} */ ([
    [1915, 950, 2.5, 2.625, 2],
    [1920, 1080, 3, 3, 3],
    [1366, 768, 2, 2.125, 2],
    [1280, 720, 2, 2, 2],
    [390, 844, null, null, null],
    [844, 390, null, null, null],
  ]);

  for (const [w, h, fill1, fill2, pp] of cases) {
    it(`${w}×${h}`, () => {
      const modes = /** @type {const} */ ([[FILL1, fill1], [FILL2, fill2], [{ ...PP, dpr: 1 }, pp], [{ ...PP, dpr: 2 }, pp]]);
      for (const [opts, scale] of modes) {
        const layout = layoutFor(w, h, world, opts);
        if (scale === null) {
          // 手機：兩種模式一模一樣（鏡頭跟著角色、資訊列）
          expect(layout).toEqual(layoutFor(w, h, world));
          expect(layout).toMatchObject({ whole: false, scale: 2 });
          continue;
        }
        expect(layout).toMatchObject({ whole: true, scale, viewW: 640, viewH: 360 });
        // 保持 16:9、放得進視窗
        expect(layout.width).toBeCloseTo(640 * scale, 6);
        expect(layout.height).toBeCloseTo(360 * scale, 6);
        expect(layout.width).toBeLessThanOrEqual(w);
        expect(layout.height).toBeLessThanOrEqual(h);
        // 每個場景像素佔的實體像素是 1/4 的倍數（像素邊界每 4 格對齊一次）
        expect((scale * opts.dpr * 4) % 1).toBe(0);
      }
    });
  }

  it('1915×950：填滿比像素完美大（使用者回報的畫面偏小）', () => {
    const fill = layoutFor(1915, 950, world, FILL1);
    const pp = layoutFor(1915, 950, world, { ...PP, dpr: 1 });
    expect(fill.width).toBe(1600);
    expect(pp.width).toBe(1280);
    expect(layoutFor(1915, 950, world, FILL2).height).toBe(945);
  });

  it('預設是填滿；手機的 compact 不變', () => {
    expect(layoutFor(1919, 1080, world, { dpr: 1 }).scale).toBe(2.75);
    expect(layoutFor(844, 390, world, FILL1)).toMatchObject({ compact: true, whole: false });
    expect(layoutFor(844, 390, world, { ...PP, dpr: 1 })).toMatchObject({ compact: true, whole: false });
  });

  it('疊在場景上的兩條列：小數倍率時蓋住的世界像素也跟著算', () => {
    expect(overlayInsets(layoutFor(1915, 950, world, FILL1))).toEqual({ top: 60 / 2.5, bottom: 64 / 2.5 });
  });
});
