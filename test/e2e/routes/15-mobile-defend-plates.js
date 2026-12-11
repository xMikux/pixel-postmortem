// @ts-check
// 手機直式 360（觸控）：換你防守的牆牌只在牆看得到時出現。
// 先站在左牆旁邊（牌子要畫出來，也不能被畫面左緣切掉），再走到場景中間，鏡頭離開三道牆後畫布上不該留著牌子。
// 用畫布像素判斷：數牌子那一列裡進度條的綠色（#a7f070）有幾點。
import assert from 'node:assert/strict';
import { check, enter, gameState, makeSave, nextFrames, noErrors, openGame, pointAtWorld, shot, waitPlayable, waitState } from '../harness.js';
import { content as loaded } from '../../helpers/content.js';
import { WALL_PLATE_BOTTOM_DY, WALL_W } from '../../../public/js/game/features/defense.js';

const content = /** @type {import('../../../types/ctx').Content} */ (loaded);
const walls = content.scenes.defend.objects.filter((obj) => obj.unfinished);
const left = walls.find((obj) => obj.unfinished === 'wall-98');
assert.ok(left && walls.length === 3);
const BAR_GREEN = [167, 240, 112]; // #a7f070，牆牌進度條的顏色
const BAR_MIN = 100; // 進度條至少有這麼多點；場景裡零星的綠色粒子遠少於這個數

/**
 * 某道牆的牌子那一列（世界 y：牌底往上 14 像素），在畫布左半或右半數進度條綠色有幾點；順便回傳牌子最左、最右的綠點（畫布像素）。
 * @param {import('playwright-core').Page} page @param {{ y: number }} wall @param {'left' | 'right'} side
 */
async function plateGreen(page, wall, side) {
  const { camera, layout } = await gameState(page);
  return page.evaluate(({ top, bottom, camY, viewW, side, rgb }) => {
    const canvas = /** @type {HTMLCanvasElement} */ (document.querySelector('#game'));
    const g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
    const s = canvas.width / viewW;
    const y0 = Math.max(0, Math.floor((top - camY) * s));
    const y1 = Math.min(canvas.height, Math.ceil((bottom - camY) * s));
    const half = Math.floor(canvas.width / 2);
    const x0 = side === 'left' ? 0 : half;
    const { data } = g.getImageData(x0, y0, half, Math.max(1, y1 - y0));
    let count = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] !== rgb[0] || data[i + 1] !== rgb[1] || data[i + 2] !== rgb[2]) continue;
      count++;
      const x = x0 + (i / 4) % half;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
    }
    return { count, minX, maxX, width: canvas.width };
  }, { top: wall.y + WALL_PLATE_BOTTOM_DY - 14, bottom: wall.y + WALL_PLATE_BOTTOM_DY, camY: camera.camY, viewW: layout.viewW, side, rgb: BAR_GREEN });
}

export default {
  name: 'mobile-defend-plates',
  /** @param {{ browser: import('playwright-core').Browser, url: string, outDir: string }} env */
  async run({ browser, url, outDir }) {
    const save = makeSave({
      scene: 'defend', pos: [90, 230], cards: 'all',
      inspected: ['lobby/guide', 'defend/__enter', 'visited/defend'], ext: { mobilehints: { touchHint: true } },
    });
    const { page, context, errors } = await openGame(browser, url, { save, mobile: true });
    try {
      await page.setViewportSize({ width: 360, height: 780 });
      await enter(page);
      await waitPlayable(page);
      await nextFrames(page, 3);

      // 站在左牆旁：牌子畫出來，而且整塊在畫布裡
      const near = await plateGreen(page, left, 'left');
      await shot(page, outDir, 'defend-plates-01-near-left-mobile360');
      check(near.count >= BAR_MIN, `站在左牆旁，牆牌的進度條要畫出來（綠點 ${near.count}）`);
      check(near.minX > 0, `左牆的牌子不被畫面左緣切掉（最左的綠點在 ${near.minX}）`);

      // 走到場景中間：鏡頭的左緣要超過左牆的右緣，左牆才整個在畫面外
      // 手機只能點畫面裡的地板，所以往畫面右側一段一段點過去
      const edge = left.x + WALL_W / 2;
      for (let i = 0; i < 4 && (await gameState(page)).camera.camX <= edge + 20; i++) {
        const { camera: cam, layout: lay } = await gameState(page);
        const to = Math.round(cam.camX + lay.viewW * 0.8);
        await pointAtWorld(page, to, 236, { touch: true });
        await waitState(page, (s, x) => Math.abs(s.pos[0] - x) < 6, to, { timeout: 8000 });
      }
      await waitState(page, (s, x) => s.camera.camX > x, edge);
      await nextFrames(page, 3);
      const { camera, layout } = await gameState(page);
      for (const wall of walls) {
        const out = wall.x + WALL_W / 2 < camera.camX || wall.x - WALL_W / 2 > camera.camX + layout.viewW;
        check(out, `${wall.unfinished} 要在畫面外（鏡頭 ${camera.camX}..${camera.camX + layout.viewW}）`);
        const side = wall.x < camera.camX ? 'left' : 'right';
        const away = await plateGreen(page, wall, side);
        check(away.count < BAR_MIN, `鏡頭離開 ${wall.unfinished} 後，畫面${side === 'left' ? '左' : '右'}邊不該留著它的牌子（綠點 ${away.count}）`);
      }
      await shot(page, outDir, 'defend-plates-02-center-mobile360');
      noErrors(errors);
    } finally {
      await context.close();
    }
  },
};
