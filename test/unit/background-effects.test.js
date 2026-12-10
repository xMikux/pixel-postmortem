// @ts-check
import { afterEach, describe, expect, it, vi } from 'vitest';
import { backgroundLevel, backgroundPhase, drawBackgroundEffects, matchesBackgroundPixel } from '../../public/js/engine/background-effects.js';
import { drawScene } from '../../public/js/engine/render.js';
import { sceneJson, changesBetween } from '../../public/js/tools/editor/model.js';
import { content } from '../helpers/content.js';

/** @import { BackgroundEffect, BackgroundPixelSelection, Scene } from '../../types/content' */
/** @import { DrawView, Game, Sprites } from '../../types/ctx' */
/** @import { Rect } from '../../public/js/engine/geom.js' */

/** @type {BackgroundPixelSelection} */
const select = { hue: [180, 205], minSaturation: 0.25, minValue: 200 };
/** @type {BackgroundEffect} */
const pulse = { kind: 'pulse', rect: [1, 0, 2, 1], select, alpha: 0.12, periodMs: 3200 };
/** @type {BackgroundEffect} */
const blink = { ...pulse, kind: 'blink', periodMs: 1800, phase: 0.21 };
/** @type {BackgroundEffect} */
const flow = { ...pulse, kind: 'flow', rect: [0, 0, 16, 1], flow: { direction: 'right', span: 2 } };
const bg = { img: /** @type {HTMLImageElement} */ ({}), sx: 10, sy: 20, sw: 16, sh: 1 };
/** @type {Rect} */
const destination = [4, 8, 32, 2];

function fakeCanvases(pixels = [91, 225, 251, 255, 10, 0, 22, 255]) {
  /** @type {import('vitest').Mock<(data: { data: Uint8ClampedArray }, x: number, y: number) => void>} */
  const putImageData = vi.fn();
  const source = {
    drawImage: vi.fn(),
    getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(pixels) })),
    putImageData,
  };
  /** @type {() => object} */
  const createCanvas = () => ({ getContext: () => source, width: 0, height: 0 });
  const createElement = vi.fn(createCanvas);
  const documentMock = { createElement, hidden: false };
  vi.stubGlobal('document', documentMock);
  /** @type {{ img: CanvasImageSource, rect: number[], alpha: number, blend: string }[]} */
  const draws = [];
  const output = {
    canvas: { width: 640, height: 360 },
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    setTransform: vi.fn(),
    fillRect: vi.fn(),
    save: vi.fn(),
    restore() { this.globalAlpha = 1; this.globalCompositeOperation = 'source-over'; },
    /** @param {CanvasImageSource} img @param {...number} rect */
    drawImage(img, ...rect) { draws.push({ img, rect, alpha: this.globalAlpha, blend: this.globalCompositeOperation }); },
  };
  const drawingContext = /** @type {CanvasRenderingContext2D} */ (/** @type {unknown} */ (output));
  return { source, output: drawingContext, draws, createElement, documentMock };
}

const desktop = { now: 1600, reduced: false, replay: null, view: { whole: true } };
afterEach(() => vi.unstubAllGlobals());

describe('背景像素遮罩', () => {
  it('篩選色相、飽和度和明度，支援跨 0 度的色相範圍', () => {
    expect(matchesBackgroundPixel(91, 225, 251, select)).toBe(true);
    expect(matchesBackgroundPixel(171, 89, 230, select)).toBe(false);
    expect(matchesBackgroundPixel(245, 252, 252, select)).toBe(false);
    expect(matchesBackgroundPixel(49, 95, 155, select)).toBe(false);
    /** @type {BackgroundPixelSelection} */
    const red = { ...select, hue: [345, 15] };
    expect(matchesBackgroundPixel(255, 21, 44, red)).toBe(true);
    expect(matchesBackgroundPixel(255, 44, 21, red)).toBe(true);
  });

  it('從來源影格讀像素一次，之後重用遮罩，保留選中的原色並還原繪圖狀態', () => {
    const { source, output, draws } = fakeCanvases();
    const effect = { ...pulse };
    drawBackgroundEffects(output, [effect], bg, destination, desktop);
    drawBackgroundEffects(output, [effect], { ...bg }, destination, { ...desktop, now: 2000 });
    expect(source.drawImage).toHaveBeenCalledExactlyOnceWith(bg.img, 11, 20, 2, 1, 0, 0, 2, 1);
    expect(source.getImageData).toHaveBeenCalledExactlyOnceWith(0, 0, 2, 1);
    expect([...source.putImageData.mock.calls[0][0].data]).toEqual([91, 225, 251, 255, 10, 0, 22, 0]);
    expect(draws).toHaveLength(2);
    expect(draws[1].img).toBe(draws[0].img);
    expect(draws[0]).toMatchObject({ rect: [0, 0, 2, 1, 6, 8, 4, 2], alpha: 0.12, blend: 'lighter' });
    expect(output.globalCompositeOperation).toBe('source-over');
    expect(output.globalAlpha).toBe(1);
  });
});

describe('背景動畫', () => {
  it('呼吸光依相位升降及回到起點，燈號有各自相位和長短不同的明暗段', () => {
    expect(backgroundPhase(pulse, 3200)).toBe(0);
    expect([0, 800, 1600, 2400, 3200].map((now) => backgroundLevel('pulse', backgroundPhase(pulse, now))))
      .toEqual([0, expect.closeTo(0.5), 1, expect.closeTo(0.5), 0]);
    const levels = [0, 190, 490, 790, 1790, 1800].map((now) => backgroundLevel('blink', backgroundPhase(blink, now)));
    expect(levels).toEqual([1, 0, 0.85, 0, 1, 1]);
    expect(backgroundLevel('blink', backgroundPhase({ ...blink, phase: 0.65 }, 0))).toBe(0);
  });

  it('流動光帶只重畫來源相同位置的整數條帶，方向會改變亮點位置', () => {
    const { output, draws } = fakeCanvases();
    const phase = { ...desktop, now: 800 };
    drawBackgroundEffects(output, [{ ...flow }], bg, destination, phase);
    drawBackgroundEffects(output, [{ ...flow, flow: { span: 2, direction: 'left' } }], bg, destination, phase);
    expect(draws.map(({ rect }) => rect[0])).toEqual([0, 1, 3, 11, 13, 15]);
    expect(draws.map(({ rect }) => rect[4])).toEqual([4, 6, 10, 26, 30, 34]);
  });

  it('小數倍率先在原圖尺寸合成，使用與背景相同的整數座標縮放', () => {
    const { output, draws, createElement, source } = fakeCanvases();
    const overlayContext = { ...output, canvas: { width: 16, height: 1 }, drawImage: vi.fn(), clearRect: vi.fn() };
    const overlay = { width: 16, height: 1, getContext: () => overlayContext };
    createElement.mockReturnValueOnce(overlay);
    const effect = { ...pulse };
    const box = /** @type {Rect} */ ([4, 8, 28, 2]);
    drawBackgroundEffects(output, [effect], bg, box, desktop);
    drawBackgroundEffects(output, [effect], bg, box, desktop);
    expect(draws).toEqual(Array.from({ length: 2 }, () => ({
      img: overlay, rect: [0, 0, 16, 1, ...box], alpha: 1, blend: 'lighter',
    })));
    expect(overlayContext.clearRect).toHaveBeenCalledTimes(2);
    expect(overlayContext.drawImage.mock.calls[0].slice(1)).toEqual([0, 0, 2, 1, 1, 0, 2, 1]);
    expect(source.getImageData).toHaveBeenCalledTimes(1);
  });

  it('減少動態、特效關閉、分頁隱藏或無配置時不讀像素也不加亮', () => {
    const { output, draws, createElement, documentMock } = fakeCanvases();
    drawBackgroundEffects(output, [pulse], bg, destination, { ...desktop, reduced: true });
    drawBackgroundEffects(output, [pulse], bg, destination, { ...desktop, view: { whole: true, bgFxOff: true } });
    drawBackgroundEffects(output, undefined, bg, destination, desktop);
    documentMock.hidden = true;
    drawBackgroundEffects(output, [pulse], bg, destination, desktop);
    expect(createElement).not.toHaveBeenCalled();
    expect(output.save).not.toHaveBeenCalled();
    expect(draws).toEqual([]);
  });

  it('手機與重播只預備呼吸遮罩，重播的亮度降到兩成', () => {
    const { output, draws, createElement } = fakeCanvases();
    const effects = [{ ...pulse }, blink, flow];
    drawBackgroundEffects(output, effects, bg, destination, { ...desktop, view: { whole: false } });
    drawBackgroundEffects(output, effects, bg, destination, { ...desktop, replay: {} });
    expect(createElement).toHaveBeenCalledTimes(1);
    expect(draws.map(({ alpha }) => alpha)).toEqual([0.12, 0.024]);
  });

  it('正常渲染入口依場景設定準備背景遮罩', () => {
    const { output, draws, createElement } = fakeCanvases([91, 225, 251, 255, 118, 175, 245, 255, 243, 186, 252, 255]);
    const { w, h } = content.world;
    const player = { pos: [320, 310], moving: false };
    const sprites = /** @type {Sprites} */ (/** @type {unknown} */ ({
      frame: () => ({ ...bg, sx: 0, sy: 0, sw: w, sh: h }),
    }));
    /** @type {DrawView} */
    const view = { now: 1600, scale: 1, camX: 0, camY: 0, viewW: w, viewH: h, whole: true, focus: null, objects: [], t: (key) => key };
    const minimal = { world: content.world, player: content.player };
    /** @param {Scene} scene */
    const draw = (scene) => drawScene(output, /** @type {Game} */ (/** @type {unknown} */ ({ content: minimal, scene, player })), sprites, view);
    draw({ ...content.scenes.lobby, bgFx: undefined });
    expect(createElement).not.toHaveBeenCalled();
    expect(draws).toHaveLength(1);
    draw(content.scenes.platformdb);
    expect(createElement).toHaveBeenCalledTimes(content.scenes.platformdb.bgFx.length);
    expect(draws[1].img).toBe(bg.img);
    expect(draws[2].blend).toBe('lighter');
  });

  it('擺位工具匯出整份 scene.json 時保留背景效果', () => {
    const original = content.scenes.platformdb;
    const current = structuredClone(original);
    current.objects[0].x += 1;
    const exported = JSON.parse(sceneJson(original, changesBetween(original, current)));
    expect(exported).toEqual(current);
  });
});
