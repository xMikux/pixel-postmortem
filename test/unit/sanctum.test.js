// @ts-check
import assert from 'node:assert/strict';
import { describe, expect, it, vi } from 'vitest';
import plaza from '../../public/js/game/features/plaza.js';
import { FINALE_FLAG } from '../../public/js/game/festival-state.js';
import { parseSave } from '../../public/js/game/save.js';
import { content as loaded, dicts } from '../helpers/content.js';
import { lookup } from '../../public/js/engine/i18n.js';
import { inWalk } from '../../public/js/engine/world.js';
import { LABEL_OFFSET_Y, tagBox } from '../../public/js/engine/render.js';
import { heightOf } from '../helpers/spacing.js';

/** @import { SceneObject, Vec } from '../../types/content' */
const content = /** @type {import('../../types/ctx').Content} */ (loaded);
const scene = content.scenes.sanctum;
const pillars = scene.objects.filter((o) => o.zt);
const stone = scene.objects.find((o) => o.id === 'conclusion-stone');
const evidence = content.flow.flatMap(({ cards }) => cards);

/** @param {{ inspected?: string[], cards?: string[] }} [opts] */
function context({ inspected = [], cards = evidence } = {}) {
  const flags = new Set(inspected);
  return {
    content,
    game: { sceneId: 'sanctum', scene, inspected: flags, cards: [...cards] },
    dialog: { open: false },
    markInspected: vi.fn((/** @type {string} */ id) => flags.add(`sanctum/${id}`)),
    say: vi.fn(),
    t: (/** @type {string} */ key, /** @type {Record<string, string | number>} */ vars) => key + (vars ? ` ${vars.n}` : ''),
    replaying: () => false,
    sheet: { showPanel: vi.fn() },
  };
}

/** @param {ReturnType<typeof context>} ctx */
const featureContext = (ctx) => /** @type {import('../../types/ctx').Ctx} */ (/** @type {unknown} */ (ctx));

describe('山頂神域的證據門檻', () => {
  it('中央石板接上回廣場的台階，周圍的鳥居、燈籠與樹在走道外', () => {
    /** @type {Vec[]} */
    const floor = [[320, 215], [171, 240], [467, 240], [320, 346]];
    /** @type {Vec[]} */
    const scenery = [[117, 253], [517, 246], [193, 152], [446, 151], [95, 318], [549, 319]];
    for (const point of floor) expect(inWalk(point, scene)).toBe(true);
    for (const point of scenery) expect(inWalk(point, scene)).toBe(false);
  });

  it('上柱名牌在柱火上方，柱腳和碑頂留有空隙，碑的名牌與兩側柱名牌分開', () => {
    const upper = pillars.find((obj) => obj.zt === 'verify');
    assert.ok(upper && stone);
    const canvas = /** @type {CanvasRenderingContext2D} */ (/** @type {unknown} */ ({ measureText: () => ({ width: 0 }) }));
    /** @param {SceneObject} obj */
    const tag = (obj) => tagBox(canvas, '', obj.x, obj.y + LABEL_OFFSET_Y + (obj.labelOffset?.[1] ?? 0), content.world.labelPx ?? 8, 1);
    const upperTag = tag(upper);
    const stoneTag = tag(stone);
    expect(upper.y - heightOf(upper) - (upperTag.y + upperTag.h)).toBeGreaterThanOrEqual(6);
    expect(stone.y - heightOf(stone) - upper.y).toBeGreaterThanOrEqual(12);
    for (const side of pillars.filter((obj) => obj !== upper)) {
      expect(tag(side).y - (stoneTag.y + stoneTag.h)).toBeGreaterThanOrEqual(3);
    }
  });

  it('卡不齊時調查任一柱只提示剩餘張數，柱子暗，結論碑不出現', () => {
    const ctx = context({ cards: evidence.slice(0, -2), inspected: ['sanctum/pillar-verify'] });
    const objects = plaza.objects(featureContext(ctx), scene.objects);
    expect(objects).not.toContain(stone);
    expect(objects.filter((o) => o.zt)).toHaveLength(3);
    expect(objects.filter((o) => o.zt).every((o) => o.gray && (o.alpha ?? 1) < 1)).toBe(true);
    for (const pillar of pillars) expect(plaza.onInteract(featureContext(ctx), pillar)).toBe(true);
    expect(ctx.say).toHaveBeenCalledTimes(3);
    expect(ctx.say).toHaveBeenLastCalledWith(['scene.sanctum.missing 2'], 'plaza.pillar.assume.title');
    expect(ctx.sheet.showPanel).not.toHaveBeenCalled();
    expect(ctx.markInspected).not.toHaveBeenCalled();
    expect(ctx.game.inspected).toEqual(new Set(['sanctum/pillar-verify']));
  });

  it('缺卡、全收齊各有一次進場提示，兩語都有翻譯', () => {
    const ctx = context({ cards: evidence.slice(1) });
    plaza.onEnterScene(featureContext(ctx));
    plaza.onEnterScene(featureContext(ctx));
    expect(ctx.say).toHaveBeenCalledExactlyOnceWith(['scene.sanctum.enterMissing'], 'scene.sanctum.name');
    ctx.game.cards.push(evidence[0]);
    plaza.onEnterScene(featureContext(ctx));
    plaza.onEnterScene(featureContext(ctx));
    expect(ctx.say).toHaveBeenCalledTimes(2);
    expect(ctx.say).toHaveBeenLastCalledWith(['scene.sanctum.enterReady'], 'scene.sanctum.name');
    expect(plaza.objects(featureContext(ctx), scene.objects).filter((o) => o.zt).every((o) => !o.gray)).toBe(true);
    for (const dict of Object.values(dicts)) {
      for (const key of ['name', 'enterMissing', 'enterReady', 'missing', 'stoneRaised']) {
        expect(lookup(dict, `scene.sanctum.${key}`)).toBeTypeOf('string');
      }
    }
  });

  it('讀取柱子還在廣場時的部分柱火、已升碑與謝幕存檔時保留進度與廣場位置', () => {
    const base = {
      v: 2, scene: 'plaza', pos: [320, 260], cards: evidence,
      ext: { plaza: { run: { ms: 720_000 } } },
    };
    const oldPillars = pillars.map(({ id }) => `plaza/${id}`);
    const scenarios = [
      { before: oldPillars.slice(0, 2), ready: false },
      { before: oldPillars, ready: true, addStone: true },
      { before: ['plaza/conclusion-stone'], ready: true },
      { before: ['plaza/finale'], ready: true },
    ];
    for (const { before, ready, addStone } of scenarios) {
      const original = { ...base, cards: addStone ? [] : base.cards, inspected: ['visited/plaza', 'plaza/monument', ...before] };
      const migrated = parseSave(JSON.stringify(original), content);
      assert.ok(migrated);
      expect(migrated).toMatchObject({ scene: 'plaza', pos: base.pos, ext: base.ext });
      const expected = ['visited/plaza', 'plaza/monument', ...before.map((key) => key.replace('plaza/', 'sanctum/'))];
      if (addStone) expected.push('sanctum/conclusion-stone');
      if (before.includes('plaza/finale')) expected.push('plaza/festival-lit');
      expect(migrated.inspected).toEqual(expected);
      const ctx = context(migrated);
      expect(plaza.objects(featureContext(ctx), scene.objects).some(({ id }) => id === stone?.id)).toBe(ready);
      expect(ctx.game.inspected.has(FINALE_FLAG)).toBe(before.includes('plaza/finale'));
    }
  });
});
