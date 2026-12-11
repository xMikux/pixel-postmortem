// 冒煙路線：手機 390×844（觸控）→ 新存檔 → 開場 → 大廳：畫面沒有橫向捲動、畫布與按鈕都在螢幕內，「調查」與「地圖」點得動。
import { check, nextFrames, noErrors, openGame, shot, skipIntro, waitState } from '../harness.js';

export default {
  name: 'mobile-lobby',
  async run({ browser, url, outDir }) {
    const { page, context, errors } = await openGame(browser, url, { mobile: true });
    try {
      await shot(page, outDir, 'mobile-01-title');
      await page.tap('#btn-start');
      await page.waitForSelector('#app:not([hidden])', { timeout: 15_000 });
      await skipIntro(page, { touch: true }); // 點一下跳過開場
      await shot(page, outDir, 'mobile-02-lobby');

      const layout = await page.evaluate(() => {
        const rect = (sel) => { const r = document.querySelector(sel)?.getBoundingClientRect(); return r && { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom }; };
        return { scrollW: document.documentElement.scrollWidth, innerW: innerWidth, innerH: innerHeight, canvas: rect('#game'), act: rect('#act-btn'), map: rect('#map-btn'), menu: rect('#menu-btn') };
      });
      check(layout.scrollW <= layout.innerW, `不該橫向捲動（scrollWidth ${layout.scrollW} > ${layout.innerW}）`);
      check(layout.canvas && layout.canvas.x >= 0 && layout.canvas.right <= layout.innerW + 1, `畫布要在螢幕內：${JSON.stringify(layout.canvas)}`);
      for (const key of ['act', 'map', 'menu']) {
        const r = layout[key];
        check(r && r.right <= layout.innerW + 1 && r.bottom <= layout.innerH + 1 && r.w >= 40 && r.h >= 30, `${key} 按鈕要在螢幕內、夠大：${JSON.stringify(r)}`);
      }

      // 手機的畫面會跟著角色捲，世界座標對不到畫面，所以改按底下的「調查」（最近的東西）與上面的「地圖」
      await page.tap('#act-btn');
      await page.waitForSelector('#dialogue:not([hidden])', { timeout: 6000 });
      await shot(page, outDir, 'mobile-03-dialogue');
      for (let i = 0; i < 20 && await page.locator('#dialogue').isVisible(); i++) { // 點對話框往下（先打完字、再下一句），直到關掉
        await page.tap('#dialogue');
        await nextFrames(page);
      }
      check(!(await page.locator('#dialogue').isVisible()), '點對話框應該能把對話關掉');
      await page.tap('#map-btn');
      await waitState(page, (s) => s.sheet === 'map', null, { timeout: 5000 });
      await nextFrames(page);
      await shot(page, outDir, 'mobile-04-map');
      const sheet = await page.evaluate(() => { const r = document.querySelector('.sheet-panel')?.getBoundingClientRect(); return r && { x: r.x, right: r.right, bottom: r.bottom, h: innerHeight, w: innerWidth }; });
      check(sheet && sheet.x >= 0 && sheet.right <= sheet.w + 1 && sheet.bottom <= sheet.h + 1, `地圖面板要在螢幕內：${JSON.stringify(sheet)}`);
      noErrors(errors);
    } finally {
      await context.close();
    }
  },
};
