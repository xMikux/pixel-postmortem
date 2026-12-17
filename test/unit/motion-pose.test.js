// @ts-check
// 角色動作（engine/motion.js 的 actorPose）：單人的輸入（站在哪、在不在走、往哪走）。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { actorPose, createMotionState } from '../../public/js/engine/motion.js';
import { runMotionScript } from '../helpers/motion-script.js';

const raw = JSON.parse(readFileSync(new URL('../../public/content/shared/data/motion.json', import.meta.url), 'utf8')).motion;
const m = { ...raw, emoteDuration: 1600 };

/** @param {any} visual @param {any} config @param {any} step */
const pose = (visual, config, step) => actorPose(visual, config,
  { id: 'player', pos: step.pos, moving: step.moving, heading: step.heading }, step.object, step.now, step.reduced, step.speed);

describe('actorPose', () => {
  it('動作狀態只有角色記憶、動作與小粒子', () => {
    expect(Object.keys(createMotionState()).sort()).toEqual(['actions', 'actors', 'particles']);
  });

  it('一般動態：落地、左右走、互動的泡泡和粒子、長時間待機', () => {
    const frames = runMotionScript(pose, m, false);
    expect(new Set(frames.map((f) => f.p.bubble))).toEqual(new Set(['', 'ask', 'note', 'heart', 'star']));
    expect(frames.filter((f) => f.p.moving)).toHaveLength(79);
    expect(frames[0].p).toMatchObject({ lift: m.dropPx, alpha: 0 });
    expect(frames[20].p).toMatchObject({ moving: true, face: 'right', alpha: 1 });
    expect(frames[25].p.lift).toBeGreaterThan(0);
    expect(frames[50].p).toMatchObject({ moving: false, face: 'right' });
    expect(frames[100].p).toMatchObject({ moving: true, face: 'left' });
    expect([20, 170, 210, 240].map((i) => frames[i].particles.at(-1)?.[0])).toEqual(['dust', 'impact', 'splash', 'egg']);
    expect([150, 170, 190, 210, 240].map((i) => frames[i].p.bubble)).toEqual(['ask', 'note', 'note', 'heart', 'star']);
    expect(frames[155].p.bubbleAge).toBe(250);
    expect(frames.at(-1)?.p).toMatchObject({ moving: false, lift: 0, alpha: 1, bubble: '' });
    expect(frames[430].p.sx).not.toBe(frames[449].p.sx);
  });

  it('減少動態效果：不跳、不揚灰塵，表情照樣出現', () => {
    const frames = runMotionScript(pose, m, true);
    expect(frames.every((f) => f.particles.length === 0 && f.p.lift === 0)).toBe(true);
    for (const { i, p } of frames) {
      expect([p.sx, p.sy, p.offsetX, p.offsetY, p.alpha], `frame ${i}`).toEqual([1, 1, 0, 0, 1]);
    }
    expect([150, 170, 190, 210, 240, 449].map((i) => frames[i].p.bubble)).toEqual(['ask', 'note', 'note', 'heart', 'star', '']);
  });

  it('在走但目標就在腳下：不算移動，朝向不變', () => {
    const visual = createMotionState();
    const first = actorPose(visual, m, { id: 'player', pos: [100, 100], moving: true, heading: [130, 100] }, null, 0, true, 60);
    expect(first).toMatchObject({ moving: true, face: 'right' });
    const still = actorPose(visual, m, { id: 'player', pos: [100, 100], moving: true, heading: [100, 100] }, null, 50, true, 60);
    expect(still).toMatchObject({ moving: false, face: 'right' });
  });
});
