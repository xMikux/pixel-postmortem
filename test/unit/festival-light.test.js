// 祭典廣場點燈的時間軸（純函式，不用畫布）：石燈一盞一盞、紙燈籠一對一對、光圈從神社漫開、最後一亮；
// 減少動態是一條 0.9 秒的淡入。也檢查相鄰兩幀的變化不大（不會一幀換整張圖）。
import { describe, expect, it } from 'vitest';
import {
  fastFrame, LANTERN_COUNT, LIGHTUP_MS, LIGHTUP_REDUCED_MS, lightupFrame, objectAlpha, SKIP_ARM_MS, SKIP_FAST_MS, stallAlpha, WAVE,
} from '../../public/js/game/features/festival-light.js';
import { content } from '../helpers/content.js';

const scene = content.scenes.plaza;
const PREP = new Set(['festival-admin', 'door-sanctum', 'door-defend']);
const stalls = scene.objects.filter((obj) => !PREP.has(obj.id));
const byId = (id) => scene.objects.find((obj) => obj.id === id);

describe('點燈的時間軸（一般）', () => {
  it('常數：總長 3.6 秒、減少動態 0.9 秒、開頭 0.5 秒只吃掉輸入、快轉 0.4 秒', () => {
    expect(LIGHTUP_MS).toBe(3600);
    expect(LIGHTUP_REDUCED_MS).toBe(900);
    expect(SKIP_ARM_MS).toBe(500);
    expect(SKIP_FAST_MS).toBe(400);
    expect(LANTERN_COUNT).toBe(22);
  });

  it('還沒開始：整張夜色，沒有燈、沒有光圈', () => {
    const frame = lightupFrame(-1, false);
    expect(frame.night).toBe(1);
    expect(frame.waveR).toBeNull();
    expect(frame.lamps.every((a) => a === 0)).toBe(true);
    expect(frame.halos).toEqual([]);
    expect(frame.pulse).toBe(0);
    expect(frame.done).toBe(false);
    expect(lightupFrame(0, false).lamps.every((a) => a === 0)).toBe(true);
  });

  it('石燈由內往外一盞一盞亮：300ms 時前兩盞亮了、後兩盞還沒；800ms 時四盞全亮', () => {
    const at300 = lightupFrame(300, false).lamps;
    expect(at300[0]).toBeGreaterThan(0);
    expect(at300[1]).toBeGreaterThan(0);
    expect(at300[2]).toBe(0);
    expect(at300[3]).toBe(0);
    expect(lightupFrame(800, false).lamps.slice(0, 4)).toEqual([1, 1, 1, 1]);
  });

  it('紙燈籠一對一對：同一對一樣亮、前一對比後一對早；2140ms 時 22 盞全亮', () => {
    for (let t = 650; t <= 2200; t += 25) {
      const lamps = lightupFrame(t, false).lamps;
      for (let j = 0; j < 9; j += 1) {
        const [left, right] = [lamps[4 + 2 * j], lamps[5 + 2 * j]];
        expect(left, `${t} 第 ${j} 對`).toBe(right);
        if (j < 8) expect(left, `${t} 第 ${j} 對比下一對早`).toBeGreaterThanOrEqual(lamps[6 + 2 * j]);
      }
    }
    const firstPair = (t) => lightupFrame(t, false).lamps[4];
    const secondPair = (t) => lightupFrame(t, false).lamps[6];
    expect(firstPair(760)).toBeGreaterThan(0);
    expect(secondPair(760)).toBe(0);
    expect(lightupFrame(2140, false).lamps).toEqual(Array(22).fill(1));
  });

  it('每盞燈的亮度隨時間只會變大', () => {
    let prev = lightupFrame(-1, false).lamps;
    for (let t = 0; t <= LIGHTUP_MS; t += 50) {
      const lamps = lightupFrame(t, false).lamps;
      lamps.forEach((a, i) => expect(a, `${t} 第 ${i} 盞`).toBeGreaterThanOrEqual(prev[i]));
      prev = lamps;
    }
  });

  it('光暈：每盞燈亮起的那一刻開始，420ms 內從 0 走到 1', () => {
    const at150 = lightupFrame(150, false).halos;
    expect(at150).toEqual([{ i: 0, p: 0 }]);
    const later = lightupFrame(150 + 210, false).halos.find((h) => h.i === 0);
    expect(later?.p).toBeCloseTo(0.5);
    expect(lightupFrame(150 + 420, false).halos.some((h) => h.i === 0)).toBe(false);
    expect(lightupFrame(3000, false).halos).toEqual([]);
  });

  it('光圈：1000ms 前沒有；之後一路變大，3200ms 到最大，柔邊的內緣蓋過畫面最遠的角落', () => {
    expect(lightupFrame(999, false).waveR).toBeNull();
    expect(lightupFrame(1000, false).waveR).toBe(WAVE.r[0]);
    let prev = 0;
    for (let t = 1000; t <= 3200; t += 50) {
      const r = /** @type {number} */ (lightupFrame(t, false).waveR);
      expect(r, String(t)).toBeGreaterThanOrEqual(prev);
      prev = r;
    }
    expect(lightupFrame(3200, false).waveR).toBe(WAVE.r[1]);
    const [cx, cy] = WAVE.center;
    const corner = Math.max(...[[0, 0], [640, 0], [0, 360], [640, 360]].map(([x, y]) => Math.hypot(x - cx, y - cy)));
    expect(WAVE.r[1] - WAVE.edge).toBeGreaterThan(corner);
  });

  it('夜色在 3200ms 後停畫；最後一亮在 3200～3600ms；3599 還沒完成、3600 完成', () => {
    expect(lightupFrame(3199, false).night).toBe(1);
    expect(lightupFrame(3200, false).night).toBe(0);
    expect(lightupFrame(3100, false).pulse).toBe(0);
    expect(lightupFrame(3400, false).pulse).toBeCloseTo(0.35);
    expect(lightupFrame(3600, false).pulse).toBe(0);
    expect(lightupFrame(3599, false).done).toBe(false);
    expect(lightupFrame(3600, false).done).toBe(true);
    expect(lightupFrame(3000, false).stalls).toBeNull();
  });

  it('物件在光圈碰到時才浮現：籤筒比機器人早；光圈最大時場景裡每個物件都完全不透明', () => {
    expect(stallAlpha(null, byId('stall-omikuji'))).toBe(0);
    const firstSeen = (obj) => {
      for (let t = 1000; t <= 3200; t += 10) if (stallAlpha(lightupFrame(t, false).waveR, obj) > 0) return t;
      return Infinity;
    };
    expect(firstSeen(byId('stall-omikuji'))).toBeLessThan(firstSeen(byId('festival-bot')));
    expect(firstSeen(byId('taiko'))).toBeLessThan(firstSeen(byId('festival-vending')));
    const full = lightupFrame(3200, false).waveR;
    for (const obj of stalls) expect(stallAlpha(full, obj), obj.id).toBe(1);
  });
});

describe('點燈的時間軸（減少動態）', () => {
  it('沒有逐盞的燈、光暈、光圈、最後一亮；夜色與物件一起淡，加起來是 1；900ms 完成', () => {
    for (let t = -1; t <= 1000; t += 50) {
      const frame = lightupFrame(t, true);
      expect(frame.lamps).toEqual([]);
      expect(frame.halos).toEqual([]);
      expect(frame.pulse).toBe(0);
      expect(frame.waveR).toBeNull();
      expect(/** @type {number} */ (frame.stalls) + frame.night).toBeCloseTo(1);
    }
    expect(lightupFrame(-1, true).night).toBe(1);
    expect(lightupFrame(899, true).done).toBe(false);
    expect(lightupFrame(900, true).done).toBe(true);
    expect(lightupFrame(900, true).night).toBe(0);
  });
});

describe('快轉', () => {
  it('從按下那一刻的畫面接著淡：q=0 跟原本那一幀一樣，q=1 時夜色、光暈都沒了、物件全不透明、完成', () => {
    for (const from of [600, 1500, 2600, 3300]) {
      const base = lightupFrame(from, false);
      const start = fastFrame(from, 0, false);
      expect(start.night).toBe(base.night);
      expect(start.glow).toBe(1);
      expect(start.done).toBe(false);
      for (const obj of stalls) expect(objectAlpha(start, obj), `${from} ${obj.id}`).toBe(objectAlpha(base, obj));
      const end = fastFrame(from, 1, false);
      expect(end.night).toBe(0);
      expect(end.glow).toBe(0);
      expect(end.done).toBe(true);
      for (const obj of stalls) expect(objectAlpha(end, obj), `${from} ${obj.id}`).toBe(1);
      expect(fastFrame(from, 0.99, false).done).toBe(false);
    }
  });

  it('不把剩下的照比例壓縮：快轉中光圈停在按下那一刻，不會幾幀內衝出去', () => {
    const r = lightupFrame(1500, false).waveR;
    for (let q = 0; q <= 1; q += 0.1) expect(fastFrame(1500, q, false).waveR).toBe(r);
  });
});

describe('不會一幀換整張圖', () => {
  /** @param {boolean} reduced */
  function maxStep(reduced) {
    const total = reduced ? LIGHTUP_REDUCED_MS : LIGHTUP_MS;
    const values = (t) => {
      const frame = lightupFrame(t, reduced);
      // 夜色停畫的那一刻光圈已經蓋過整個畫面，所以 night 用「畫面上看得到的夜色」：光圈出來之後只算光圈外
      const night = reduced ? frame.night : frame.night * (frame.waveR === null ? 1 : 0);
      return [night, ...frame.lamps, ...stalls.map((obj) => frame.stalls ?? stallAlpha(frame.waveR, obj))];
    };
    let worst = 0;
    let prev = values(-1);
    for (let t = 0; t <= total; t += 16) {
      const next = values(t);
      next.forEach((v, i) => { if (i > 0 || reduced) worst = Math.max(worst, Math.abs(v - prev[i])); });
      prev = next;
    }
    return worst;
  }

  it('一般：每 16ms 取樣，每盞燈、每個物件相鄰兩次的差不超過 0.2', () => {
    expect(maxStep(false)).toBeLessThanOrEqual(0.2);
  });

  it('減少動態：夜色與物件相鄰兩次的差不超過 0.2', () => {
    expect(maxStep(true)).toBeLessThanOrEqual(0.2);
  });

  it('快轉（0.4 秒）：每 16ms 取樣，夜色、光暈與每個物件相鄰兩次的差不超過 0.2', () => {
    for (const from of [550, 1200, 2000, 3000]) {
      let prev = fastFrame(from, 0, false);
      for (let t = 16; t <= SKIP_FAST_MS + 16; t += 16) {
        const next = fastFrame(from, t / SKIP_FAST_MS, false);
        expect(Math.abs(next.night - prev.night), `${from}+${t}`).toBeLessThanOrEqual(0.2);
        expect(Math.abs(next.glow - prev.glow), `${from}+${t}`).toBeLessThanOrEqual(0.2);
        for (const obj of stalls) expect(Math.abs(objectAlpha(next, obj) - objectAlpha(prev, obj)), `${from}+${t} ${obj.id}`).toBeLessThanOrEqual(0.2);
        prev = next;
      }
    }
  });
});
