// @ts-check
// 開發者房間走近時的描邊：預先算好的離屏畫布（整張背景的像素、每件東西的描邊）
// - 背景裡的描邊都算好之後，整張背景的像素就釋放；
// - 離開房間、回標題時全部釋放；
// - 再進房間重新算，算出來的像素一模一樣（畫面不變）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as R from '../../public/js/game/devroom.js';
import devroomFeature from '../../public/js/game/features/devroom.js';
import { edgeMask, outlineMask, releaseHighlights } from '../../public/js/game/features/devroom/highlights.js';
import { S } from '../../public/js/game/features/devroom/state.js';
import { content } from '../helpers/content.js';

/** 假的離屏畫布：getImageData 回傳照位置算出來的像素（有深有淺、有透明），putImageData 記下寫進去的像素。 @type {any[]} */
let made;
beforeEach(() => {
  made = [];
  releaseHighlights();
  vi.stubGlobal('document', {
    createElement: () => {
      const canvas = {
        width: 300, height: 150, put: /** @type {number[] | null} */ (null),
        getContext: () => ({
          drawImage() {},
          getImageData: (/** @type {any} */ x, /** @type {any} */ y, /** @type {any} */ w, /** @type {any} */ h) => {
            const data = new Uint8ClampedArray(w * h * 4);
            for (let i = 0; i < w * h; i += 1) {
              const px = x + (i % w);
              const py = y + Math.floor(i / w);
              const dark = (px * 7 + py * 13) % 5 === 0;
              data.set([dark ? 20 : 200, dark ? 30 : 210, dark ? 40 : 220, (px + py) % 9 === 0 ? 0 : 255], i * 4);
            }
            return { data };
          },
          createImageData: (/** @type {any} */ w, /** @type {any} */ h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
          putImageData: (/** @type {any} */ image) => { canvas.put = [...image.data]; },
        }),
      };
      made.push(canvas);
      return canvas;
    },
  });
});
afterEach(() => {
  releaseHighlights();
  vi.unstubAllGlobals();
});

const scene = content.scenes[R.SCENE];
const edges = scene.objects.filter((/** @type {any} */ o) => o.hl?.mode === 'edge');
const props = [...new Set(scene.objects.filter((/** @type {any} */ o) => o.prop).map((/** @type {any} */ o) => o.prop.sprite))];

/** 假的 sprites：背景與物件的圖都是一張「載好的」圖。 */
const ctx = /** @type {any} */ ({
  content,
  sprites: { frame: (/** @type {any} */ key) => ({ img: { width: 640, key }, sx: 0, sy: 0, sw: key === scene.bg ? 640 : 24, sh: key === scene.bg ? 360 : 32 }) },
});

/** 算出所有描邊，回傳每一張寫進去的像素。 */
const buildAll = () => [...edges.map((/** @type {any} */ o) => /** @type {any} */ (edgeMask(ctx, o))?.put), ...props.map((sprite) => /** @type {any} */ (outlineMask(ctx, sprite))?.put)];

describe('開發者房間描邊的離屏畫布', () => {
  it('房間裡有 edge 描邊與實體物件（測試有東西可測）', () => {
    expect(edges.length).toBeGreaterThan(1);
    expect(props.length).toBeGreaterThan(1);
  });

  it('背景的描邊一件一件算：還沒算完時背景像素留著，最後一件算完就釋放（縮成 0×0）', () => {
    edgeMask(ctx, edges[0]);
    const bg = made[0];
    expect(bg.width).toBe(640);
    expect(S.hl.has('§bg')).toBe(true);
    for (const obj of edges.slice(1, -1)) edgeMask(ctx, obj);
    expect(bg.width).toBe(640);
    edgeMask(ctx, edges.at(-1));
    expect([bg.width, bg.height]).toEqual([0, 0]);
    expect(S.hl.has('§bg')).toBe(false);
    // 描邊本身留著，下一幀直接用，不再讀背景
    const count = made.length;
    for (const obj of edges) expect(edgeMask(ctx, obj)).toBe(S.hl.get(`edge:${obj.id}`));
    expect(made.length).toBe(count);
  });

  it('離開房間（onLeaveScene）：每一張都縮成 0×0、快取清空；再進房間算出來的像素一模一樣', () => {
    const first = buildAll();
    expect(first.every((data) => Array.isArray(data) && data.length > 0)).toBe(true);
    const old = [...S.hl.values()]; // 存在快取裡的（outlineMask 的暫存畫布用完就丟，不在這裡）
    expect(old.length).toBe(edges.length + props.length);
    /** @type {any} */ (devroomFeature).onLeaveScene(/** @type {any} */ ({ ...ctx, game: { inspected: new Set() } }));
    expect(S.hl.size).toBe(0);
    expect(old.every((/** @type {any} */ c) => c.width === 0 && c.height === 0)).toBe(true);
    const again = buildAll();
    expect(again).toEqual(first);
  });

  it('回標題（onStop）也釋放', () => {
    buildAll();
    const old = [...S.hl.values()];
    /** @type {any} */ (devroomFeature).onStop(/** @type {any} */ (ctx));
    expect(S.hl.size).toBe(0);
    expect(old.every((/** @type {any} */ c) => c.width === 0 && c.height === 0)).toBe(true);
  });
});
