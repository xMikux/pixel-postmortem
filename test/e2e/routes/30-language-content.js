// @ts-check
import assert from 'node:assert/strict';
import { enter, makeSave, noErrors, openGame, readSaveData, skipIntro, waitPlayable } from '../harness.js';

/** @typedef {{ browser: import('playwright-core').Browser, url: string }} Env */
const CORE_BUNDLE = /^\/bundle\/content-(zh-TW|en)-[0-9a-f]{12}\.json$/;

/** @param {Env} env */
async function entries({ browser, url }) {
  const { lang: _lang, ...oldSave } = makeSave();
  const cases = [
    { path: '/', locale: 'zh-TW', lang: 'zh-TW', bundles: ['zh-TW'] },
    { path: '/en/', locale: 'zh-TW', lang: 'en', bundles: ['en'] },
    { path: '/', locale: 'en', lang: 'en', bundles: ['zh-TW', 'en'] },
    { path: '/', locale: 'en', save: oldSave, lang: 'en', bundles: ['zh-TW', 'en'] },
    { path: '/en/', locale: 'en', save: makeSave({ lang: 'zh-TW' }), lang: 'zh-TW', bundles: ['en', 'zh-TW'] },
  ];
  for (const { path, locale, save, lang, bundles } of cases) {
    /** @type {string[]} */
    const requests = [];
    const { context, errors, page } = await openGame(browser, url, {
      path, lang: locale, save,
      async setup(ctx) {
        // harness 預設 ?mute=1 會略過整個播放器。冷啟動時讓它正常初始化，確認點擊前沒有音檔請求。
        if (!save) await ctx.addInitScript(() => history.replaceState(null, '', location.pathname));
        ctx.on('request', (request) => requests.push(new URL(request.url()).pathname));
      },
    });
    try {
      assert.equal(await page.locator('html').getAttribute('lang'), lang === 'en' ? 'en' : 'zh-Hant-TW');
      const dist = await page.locator('script[type="module"]').getAttribute('src') !== '/js/main.js';
      if (!save) {
        await page.waitForLoadState('networkidle');
        assert.deepEqual(requests.filter((path) => path.startsWith('/audio/')), []);
      }
      const seen = requests.flatMap((path) => CORE_BUNDLE.exec(path)?.[1] ?? []);
      assert.deepEqual(seen, dist ? bundles : []);
      assert.equal(requests.some((path) => path.startsWith('/content/shared/i18n/')), !dist);
      noErrors(errors);
    } finally {
      await context.close();
    }
  }
}

/** @param {Env} env */
async function inGame({ browser, url }) {
  const dist = !(await fetch(`${url}/js/main.js`)).ok;
  let fail = true;
  let attempts = 0;
  let release = () => {};
  /** @type {Promise<void>} */
  const gate = new Promise((resolve) => { release = resolve; });
  const { context, errors, page } = await openGame(browser, url, {
    save: makeSave({ inspected: ['lobby/guide', 'lobby/__enter', 'visited/lobby'] }),
    context: { reducedMotion: 'reduce' },
    async setup(ctx) {
      if (!dist) return;
      await ctx.route((target) => CORE_BUNDLE.exec(target.pathname)?.[1] === 'en', async (route) => {
        attempts += 1;
        if (fail) return route.fulfill({ status: 503, body: 'unavailable' });
        await gate;
        return route.continue();
      });
    },
  });
  try {
    await enter(page);
    await skipIntro(page);
    await waitPlayable(page);
    const before = await readSaveData(page);
    const scene = page.locator('#scene-name');
    const chineseName = await scene.textContent();
    await page.click('#menu-btn');
    await page.click('.menu-item[data-item="settings"]');
    const english = page.locator('#sheet .lang-btn[data-lang="en"]');
    const status = page.locator('#sheet [role="status"]');
    await english.click();
    if (dist) {
      await status.filter({ hasText: '語言載入失敗，請再試一次。' }).waitFor();
      assert.equal(await scene.textContent(), chineseName);
      assert.deepEqual(await readSaveData(page), before);
      fail = false;
      const requested = page.waitForRequest((request) => CORE_BUNDLE.exec(new URL(request.url()).pathname)?.[1] === 'en');
      await english.click();
      await requested;
      await status.filter({ hasText: '載入中' }).waitFor();
      assert.equal(await scene.textContent(), chineseName);
      assert.deepEqual(await readSaveData(page), before);
      release();
    }
    await page.locator('#sheet .lang-btn[data-lang="en"][aria-pressed="true"]').waitFor();
    assert.equal(await scene.textContent(), 'Public Lobby');
    assert.equal(await page.locator('#sheet-title').textContent(), 'Settings');
    assert.deepEqual(await readSaveData(page), { ...before, lang: 'en' });
    await page.locator('#sheet .lang-btn[data-lang="zh-TW"]').click();
    await page.locator('#sheet .lang-btn[data-lang="zh-TW"][aria-pressed="true"]').waitFor();
    assert.equal(await scene.textContent(), chineseName);
    assert.equal(attempts, dist ? 2 : 0);
    noErrors(errors.filter((error) => !error.startsWith('503 ') && !error.includes('server responded with a status of 503')));
  } finally {
    release();
    await context.close();
  }
}

export default {
  name: 'language-content',
  /** @param {Env} env */
  async run(env) {
    await entries(env);
    await inGame(env);
  },
};
