// 亂跑的小蟲（features/egg-hints.js 的 runnerAt / runnerLane）：場景有多塊可走矩形時也算得出位置，不是 NaN。
import { describe, expect, it } from 'vitest';
import { runnerAt, runnerLane } from '../../public/js/game/features/egg-hints.js';
import { inWalk } from '../../public/js/engine/world.js';
import { content } from '../helpers/content.js';

const rules = content.eggs.runner;

/** 一趟裡看得到小蟲的時間點（每趟取幾個）。 @param {number} pass */
function samples(pass) {
  return [0, 200, 900, 1800].map((ms) => pass * rules.everyMs + ms);
}

describe('runnerLane', () => {
  it('只有一塊矩形就是它本身', () => {
    expect(runnerLane([10, 20, 300, 40], 'x:1')).toEqual([10, 20, 300, 40]);
  });

  it('多塊時只挑夠寬的（至少最寬那塊的一半），同一個 key 永遠同一塊', () => {
    const walk = [[0, 0, 400, 50], [0, 60, 100, 20], [0, 90, 250, 30]];
    const seen = new Set();
    for (let i = 0; i < 60; i++) {
      const lane = runnerLane(walk, 'k:' + i);
      expect(lane === walk[0] || lane === walk[2], String(lane)).toBe(true);
      expect(runnerLane(walk, 'k:' + i)).toBe(lane);
      seen.add(lane);
    }
    expect(seen.size).toBe(2);
  });

  it('沒有可用的矩形回傳 null', () => {
    expect(runnerLane([], 'k')).toBe(null);
    expect(runnerLane(undefined, 'k')).toBe(null);
    expect(runnerLane([[0, 0, 0, 10]], 'k')).toBe(null);
  });
});

describe('runnerAt', () => {
  it('單塊矩形的場景跟原本一樣：沿著整塊的寬跑', () => {
    const scene = content.scenes.lobby;
    const [left, top, width, height] = scene.walk;
    for (let pass = 1; pass < 8; pass++) {
      const r = runnerAt(content, scene, 'lobby', pass * rules.everyMs + 500);
      expect(r).not.toBe(null);
      expect(r.x).toBeGreaterThanOrEqual(left);
      expect(r.x).toBeLessThanOrEqual(left + width);
      expect(r.y).toBeGreaterThanOrEqual(top);
      expect(r.y).toBeLessThanOrEqual(top + height);
      expect(r.sprite).toBe(rules.sprite);
    }
  });

  for (const sceneId of ['causes', 'devroom']) {
    it(`多塊矩形的場景（${sceneId}）：位置是數字，而且在可走範圍裡`, () => {
      const scene = content.scenes[sceneId];
      expect(Array.isArray(scene.walk[0])).toBe(true);
      let shown = 0;
      for (let pass = 1; pass < 40; pass++) {
        for (const now of samples(pass)) {
          const r = runnerAt(content, scene, sceneId, now);
          if (!r) continue;
          shown += 1;
          expect(Number.isFinite(r.x), `${sceneId} ${now} x`).toBe(true);
          expect(Number.isFinite(r.y), `${sceneId} ${now} y`).toBe(true);
          expect(inWalk([r.x, r.y], scene), `${sceneId} ${now} (${r.x}, ${r.y})`).toBe(true);
        }
      }
      expect(shown).toBeGreaterThan(40);
    });
  }

  it('每個場景都算得出小蟲的位置（沒有 NaN）', () => {
    for (const [id, scene] of Object.entries(content.scenes)) {
      const r = runnerAt(content, scene, id, rules.everyMs + 300);
      if (!r) continue;
      expect(Number.isFinite(r.x) && Number.isFinite(r.y), id).toBe(true);
    }
  });

  it('跑完一趟（超過那塊的寬）就不見', () => {
    const scene = content.scenes.devroom;
    expect(runnerAt(content, scene, 'devroom', rules.everyMs - 1)).toBe(null);
  });
});
