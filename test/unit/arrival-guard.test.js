// @ts-check
// 換完場景、角色還沒動過的那一下不接受調查（減少動態時從神域連按兩下下山，第二下不能在廣場抽籤）。
import { describe, expect, it, vi } from 'vitest';
import { ARRIVAL_GUARD_MS, arrivalGuarded, createTravel } from '../../public/js/game/travel.js';
import { createRegistry } from '../../public/js/game/registry.js';
import { installBusyLock } from '../../public/js/game/busy.js';

describe('arrivalGuarded（純函式）', () => {
  const arrival = { at: 1000, pos: /** @type {[number, number]} */ ([320, 181]) };

  it('沒換過場景就不擋', () => {
    expect(arrivalGuarded(null, 1000, [320, 181])).toBe(false);
  });

  it('到達後還沒動、在時限內：擋', () => {
    for (const gap of [0, 150, 400, 800, ARRIVAL_GUARD_MS - 1]) expect(arrivalGuarded(arrival, 1000 + gap, [320, 181]), `${gap}ms`).toBe(true);
  });

  it('過了時限，或角色動過了：不擋', () => {
    expect(arrivalGuarded(arrival, 1000 + ARRIVAL_GUARD_MS, [320, 181])).toBe(false);
    expect(arrivalGuarded(arrival, 1100, [320, 182])).toBe(false);
  });
});

describe('travel 之後的 ctx.arrivalGuarded', () => {
  it('換完場景的那一刻開始擋，角色一走就放行；時間一到也放行', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(5000);
    try {
      const game = { sceneId: 'sanctum', scene: { name: 'x' }, inspected: new Set(), player: { pos: [320, 330] } };
      /** @type {any} */
      const ctx = {
        game, t: (/** @type {string} */ k) => k, reduced: () => true,
        dialog: { open: false, show: () => {} },
        features: createRegistry([{ id: 'instant', transition: async (/** @type {any} */ _c, /** @type {any} */ info) => { info.swap(); } }]),
        setScene: (/** @type {string} */ id, /** @type {[number, number]} */ pos) => { game.sceneId = id; game.player.pos = [...pos]; },
        persist: () => {},
      };
      installBusyLock(ctx);
      ctx.features.setContext(ctx);
      Object.assign(ctx, createTravel(ctx));
      expect(ctx.arrivalGuarded()).toBe(false);
      await ctx.travel('plaza', [320, 181]);
      expect(game.sceneId).toBe('plaza');
      expect(ctx.arrivalGuarded(5000 + 800)).toBe(true);
      expect(ctx.arrivalGuarded(5000 + ARRIVAL_GUARD_MS)).toBe(false);
      game.player.pos = [321, 181];
      expect(ctx.arrivalGuarded(5000 + 100)).toBe(false);
    } finally {
      now.mockRestore();
    }
  });
});
