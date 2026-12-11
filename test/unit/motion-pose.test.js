// 角色動作（engine/motion.js 的 actorPose）：單人的輸入（站在哪、在不在走、往哪走）。
// 同一段腳本（待機落地、左右走、目標在腳下、調查、開門、說話、玩玩具、撿彩蛋、9 秒以上的待機）逐幀的姿勢與小粒子，
// 要跟拿掉多人分支之前算出來的一模一樣（雜湊是舊寫法跑同一段腳本記下的）。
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

  it('一般動態：逐幀姿勢與揚起的灰塵跟原本一樣', () => {
    const { hash, frames } = runMotionScript(pose, m, false);
    expect(new Set(frames.map((f) => f.p.bubble))).toEqual(new Set(['', 'ask', 'note', 'heart', 'star']));
    expect(frames.filter((f) => f.p.moving)).toHaveLength(79);
    expect(hash).toBe('3b77e53546d6281b871c35134593ce21b25b7bb7122c772d2113636ac413d901');
  });

  it('減少動態效果：不跳、不揚灰塵，表情照樣出現', () => {
    const { hash, frames } = runMotionScript(pose, m, true);
    expect(frames.every((f) => f.particles.length === 0 && f.p.lift === 0)).toBe(true);
    expect(hash).toBe('89cfd1ab968968a524b7d7b66c75e4a5cd806a4ac59557add3f4bce0a2aad2b1');
  });

  it('在走但目標就在腳下：不算移動，朝向不變', () => {
    const visual = createMotionState();
    const first = actorPose(visual, m, { id: 'player', pos: [100, 100], moving: true, heading: [130, 100] }, null, 0, true, 60);
    expect(first).toMatchObject({ moving: true, face: 'right' });
    const still = actorPose(visual, m, { id: 'player', pos: [100, 100], moving: true, heading: [100, 100] }, null, 50, true, 60);
    expect(still).toMatchObject({ moving: false, face: 'right' });
  });
});
