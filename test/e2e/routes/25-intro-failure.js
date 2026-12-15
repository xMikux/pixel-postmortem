// @ts-check
// 冒煙路線：開場動畫建到一半出錯（畫布拿不到 context、「跳過」鈕不能移焦點），全螢幕的 #intro 遮罩不能留下，遊戲要能操作。
import { check, enter, gameState, openGame, waitPlayable, waitState } from '../harness.js';

/** 每一種出錯的方式：在頁面載入前把對應的 DOM 方法換成只對開場那一層丟錯。 */
const CASES = /** @type {const} */ ({
  getContext: () => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    /** @type {any} */ (HTMLCanvasElement.prototype).getContext = function patched(/** @type {any[]} */ ...args) {
      if (this.classList.contains('intro-canvas')) throw new Error('e2e: intro getContext');
      return getContext.apply(this, /** @type {any} */ (args));
    };
  },
  focus: () => {
    const focus = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function patched(options) {
      if (this.classList.contains('intro-skip')) throw new Error('e2e: intro focus');
      return focus.call(this, options);
    };
  },
});

export default {
  name: 'intro-failure',
  /** @param {{ browser: import('playwright-core').Browser, url: string }} env */
  async run({ browser, url }) {
    for (const [name, inject] of Object.entries(CASES)) {
      const { page, context, errors } = await openGame(browser, url, { setup: async (ctx) => { await ctx.addInitScript(inject); } });
      try {
        await enter(page, { fresh: true });
        await waitPlayable(page);
        check(await page.locator('#intro').count() === 0, `${name}：#intro 遮罩還在`);
        // 真的能玩：按住右鍵會走
        const start = (await gameState(page)).pos[0];
        await page.keyboard.down('ArrowRight');
        await waitState(page, (s, x) => s.pos[0] > x + 4, start);
        await page.keyboard.up('ArrowRight');
        const expected = errors.filter((e) => e.includes('feature intro.build'));
        const other = errors.filter((e) => !e.includes('feature intro.build'));
        check(expected.length === 1, `${name}：開場出錯要印一次 feature intro.build：${JSON.stringify(errors)}`);
        check(other.length === 0, `${name}：其他錯誤：${JSON.stringify(other)}`);
      } finally {
        await context.close();
      }
    }
  },
};
