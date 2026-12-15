// @ts-check
// 祭典點燈的夜色快取（整張背景大小的夜色、挖洞用的那張、每盞燈與光暈）：點燈的畫面停畫一段時間就釋放，
// 之後再用到時重新做，做出來的畫面呼叫跟第一次一樣。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  drawFestivalNight, festivalNight, lightupFrame, NIGHT_RELEASE_MS, releaseFestivalNight,
} from '../../public/js/game/features/festival-light.js';

/** 記下每一個呼叫的假 2D context（漸層也記）。 @param {any[]} log @returns {any} */
function recordingContext(log) {
  return new Proxy(/** @type {Record<string | symbol, any>} */ ({}), {
    get(target, key) {
      if (key in target) return target[key];
      if (key === 'createRadialGradient') {
        return (/** @type {any[]} */ ...args) => {
          log.push(['gradient', ...args]);
          return { addColorStop: (/** @type {any[]} */ ...stop) => log.push(['stop', ...stop]) };
        };
      }
      return (/** @type {any[]} */ ...args) => log.push([key, ...args.map((a) => (a?.tag ? `${a.tag}${a.w}x${a.h}` : a))]);
    },
    set(target, key, value) {
      target[key] = value;
      log.push(['set', key, typeof value === 'object' ? 'gradient' : value]); // 漸層本身記在 createRadialGradient
      return true;
    },
  });
}

/** 假的畫布：建立時記下大小，之後大小改了也看得到。 @type {any[]} */
let made;
/** @type {any[]} */
let log;
beforeEach(() => {
  made = [];
  log = [];
  releaseFestivalNight();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  vi.stubGlobal('document', {
    createElement: () => {
      const canvas = {
        tag: 'canvas', _w: 300, _h: 150,
        get width() { return this._w; }, set width(/** @type {number} */ v) { this._w = v; },
        get height() { return this._h; }, set height(/** @type {number} */ v) { this._h = v; },
        get w() { return this._w; }, get h() { return this._h; },
        getContext: () => recordingContext(log),
      };
      made.push(canvas);
      return canvas;
    },
  });
});
afterEach(() => {
  releaseFestivalNight();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** 背景圖（只用到 img 與裁切範圍）。 @type {any} */
const bg = { img: { tag: 'bg', w: 640, h: 360 }, sx: 0, sy: 0, sw: 640, sh: 360 };
const area = /** @type {[number, number, number, number]} */ ([0, 0, 1280, 720]);
/** 點燈播到 at 毫秒的那一幀，畫在一個記錄畫面呼叫的 context 上，回傳畫面上的呼叫。 */
function drawAt(/** @type {any} */ at) {
  /** @type {any[]} */
  const screen = [];
  drawFestivalNight(recordingContext(screen), bg, area, lightupFrame(at, false));
  return screen;
}

describe('點燈的夜色快取', () => {
  it('點燈途中一直沿用同一份；停畫之後才釋放，每張離屏畫布都縮成 0×0', () => {
    drawAt(0);
    const layers = festivalNight(bg);
    const count = made.length;
    expect(count).toBe(lightupFrame(0, false).lamps.length + 3); // 夜色、挖洞、光暈、每盞燈
    for (let at = 16; at < 3600; at += 16) {
      vi.advanceTimersByTime(16);
      drawAt(at);
    }
    expect(festivalNight(bg)).toBe(layers); // 途中沒有重做
    expect(made.length).toBe(count);
    expect(made.every((/** @type {any} */ c) => c.width > 0 && c.height > 0)).toBe(true);
    vi.advanceTimersByTime(NIGHT_RELEASE_MS - 1);
    expect(made.every((/** @type {any} */ c) => c.width > 0)).toBe(true); // 還沒到
    vi.advanceTimersByTime(1);
    expect(made.every((/** @type {any} */ c) => c.width === 0 && c.height === 0)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('只有地圖的小圖用到（沒有在畫點燈）：不排釋放的計時器，快取照舊留著', () => {
    const layers = festivalNight(bg);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(festivalNight(bg)).toBe(layers);
  });

  it('釋放之後再點一次燈：重新做出來，畫面呼叫跟第一次一模一樣', () => {
    const frames = [0, 400, 1200, 2000, 3300];
    const firstMake = log.splice(0);
    const first = frames.map((at) => drawAt(at));
    const firstBuild = log.splice(0);
    vi.advanceTimersByTime(NIGHT_RELEASE_MS);
    expect(made.every((/** @type {any} */ c) => c.width === 0)).toBe(true);
    /** @type {any} */
    const old = made.length;
    const second = frames.map((at) => drawAt(at));
    const secondBuild = log.splice(0);
    expect(made.length).toBe(old * 2); // 重新做了一份
    expect(made.slice(old).every((/** @type {any} */ c) => c.width > 0)).toBe(true);
    expect(firstMake).toEqual([]);
    expect(secondBuild).toEqual(firstBuild); // 離屏畫布上的呼叫（做夜色、每幀挖洞）一樣
    expect(second).toEqual(first); // 畫到畫面上的呼叫一樣
  });
});
