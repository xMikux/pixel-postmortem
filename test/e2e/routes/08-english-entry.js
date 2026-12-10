// @ts-check
import assert from 'node:assert/strict';
import { makeSave, noErrors, openGame } from '../harness.js';

/** @import { Browser } from 'playwright-core' */

export default {
  name: 'english-entry',
  /** @param {{ browser: Browser, url: string }} env */
  async run({ browser, url }) {
    const { lang: _lang, ...saveWithoutLanguage } = makeSave();
    const cases = [
      { save: null, lang: 'en', subtitle: 'A cloud breach, investigated after the fact', button: 'Start' },
      { save: makeSave({ lang: 'zh-TW' }), lang: 'zh-TW', subtitle: '一場雲端入侵的事後調查', button: '從頭開始' },
      { save: saveWithoutLanguage, lang: 'en', subtitle: 'A cloud breach, investigated after the fact', button: 'New Game' },
    ];
    for (const { save, lang, subtitle, button } of cases) {
      const { page, context, errors } = await openGame(browser, url, { path: '/en/', lang: 'zh-TW', save });
      try {
        assert.equal(await page.locator('#title-sub').textContent(), subtitle);
        assert.equal(await page.locator('#btn-start').textContent(), button);
        assert.equal(await page.locator(`.lang-btn[data-lang="${lang}"]`).getAttribute('aria-pressed'), 'true');
        assert.equal(new URL(page.url()).pathname, '/en/');
        assert.equal(await page.locator('#btn-continue').isVisible(), Boolean(save));

        // 發行版用直接 HTTP 讀取尾斜線轉址與英文 meta，模擬不執行 JS 的爬蟲。
        const dev = await page.locator('script[type="module"]').getAttribute('src') === '/js/main.js';
        if (!dev && !save) {
          const response = await page.request.get(`${url}/en?mute=1`);
          assert.equal(response.status(), 200);
          assert.equal(new URL(response.url()).pathname, '/en/');
          const html = await response.text();
          assert.match(html, /<html lang="en">/);
          assert.match(html, /<meta property="og:locale" content="en_US">/);
          assert.match(html, /<meta property="og:url" content="https:\/\/pixel-postmortem\.pages\.dev\/en\/">/);
        }
        noErrors(errors);
      } finally {
        await context.close();
      }
    }
  },
};
