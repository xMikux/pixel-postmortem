// @ts-check
// 祭典廣場地上的扳手：背景本來就畫著，做成不算數的小玩具（頭上輪流冒三句）。
// - 點燈前不出現（festival 的準備中只留三個物件）；不在彩蛋、小玩具成就裡
// - 點在背景的扳手上選到的就是它；旁邊的太鼓、許願池、抽籤、回防守房間的門點自己的位置還是選到自己
import { describe, expect, it } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import { pickObject } from '../../public/js/engine/world.js';
import { preparingObjects } from '../../public/js/game/features/festival.js';
import { isToy } from '../../public/js/game/toys.js';
import { content, dicts } from '../helpers/content.js';
import { heightOf, sceneObjects, tapCenter } from '../helpers/spacing.js';

const ID = 'festival-wrench';
const scene = content.scenes.plaza;
const wrench = scene.objects.find((/** @type {any} */ o) => o.id === ID);
const zh = createI18n(dicts, 'zh-TW');
const en = createI18n(dicts, 'en');

describe('廣場地上的扳手', () => {
  it('透明的點、不擋路、點選框蓋住背景畫的扳手（約 311–329, 252–265）', () => {
    expect(wrench).toMatchObject({ sprite: 'egg-spot', x: 320, y: 253, solid: false, hitRect: [309, 250, 22, 17], toy: { emote: 'dots' } });
    const [x, y, w, h] = wrench.hitRect;
    expect(x <= 311 && x + w >= 329 && y <= 252 && y + h >= 265).toBe(true);
    expect(isToy(wrench)).toBe(true);
  });

  it('點燈前不出現；不是彩蛋，也不算小玩具成就', () => {
    expect(preparingObjects(scene.objects).map((o) => o.id)).not.toContain(ID);
    expect(content.eggs.list.some((/** @type {any} */ e) => e.id === ID || e.ref === ID)).toBe(false);
    expect(content.feats.plazaStalls).not.toContain(ID);
  });

  it('點扳手的每一格都選到扳手；鄰居的點選中心還是選到鄰居', () => {
    const objects = sceneObjects('plaza');
    const [x, y, w, h] = wrench.hitRect;
    for (let px = x; px <= x + w; px += 1) {
      for (let py = y; py <= y + h; py += 1) expect(pickObject([px, py], objects, 26, heightOf)?.id, `${px},${py}`).toBe(ID);
    }
    for (const id of ['taiko', 'wishpond', 'stall-omikuji', 'door-defend']) {
      const obj = objects.find((o) => o.id === id);
      expect(pickObject(tapCenter(obj), objects, 26, heightOf)?.id, id).toBe(id);
    }
  });

  it('三句短字與名牌：兩種語言', () => {
    expect(wrench.lines).toEqual(['stalls.wrench.l1', 'stalls.wrench.l2', 'stalls.wrench.l3']);
    expect([wrench.label, ...wrench.lines].map((k) => zh.t(k))).toEqual(['地上的扳手', '誰的扳手掉了？', '管理服務那一把？', '先放著，等失主回來找']);
    expect([wrench.label, ...wrench.lines].map((k) => en.t(k))).toEqual([
      'Wrench on the ground', 'Whose wrench is this?', 'The one from the admin service?', 'Leaving it here for its owner.',
    ]);
  });
});
