// @ts-check
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { enter, makeSave, noErrors, openGame, shot, skipIntro } from '../harness.js';

/** @import { Browser, Page } from 'playwright-core' */
/** @import { BuildInfo } from '../../../types/build' */

const fixtureModules = '/__version-test/js/';

/** @param {Page} page @param {string} lang @param {string} current */
async function simulateUpdates(page, lang, current) {
  // 測試頁維持靜音。以正式模組接上模擬的版本資料，測試檢查結果交給提示的流程。
  await page.route(`**${fixtureModules}**`, (route) => {
    const file = new URL(route.request().url()).pathname.slice(fixtureModules.length);
    const path = fileURLToPath(new URL(`../../../public/js/${file}`, import.meta.url));
    return route.fulfill({ path, contentType: 'application/javascript' });
  });
  return page.evaluateHandle(async ({ lang, current, base }) => {
    const { createI18n } = /** @type {typeof import('../../../public/js/engine/i18n.js')} */ (await import(`${base}engine/i18n.js`));
    const { createUpdateCheck, createUpdateNotice } = /** @type {typeof import('../../../public/js/ui/update-check.js')} */ (await import(`${base}ui/update-check.js`));
    const response = await fetch(`/content/shared/i18n/${lang}/core.json`);
    const i18n = createI18n({ [lang]: await response.json() }, lang);
    let attempts = 0;
    const notice = createUpdateNotice(i18n, () => {
      if (++attempts === 1) return false;
      sessionStorage.setItem('ver1-progress-flushed', '1');
      return true;
    });
    return createUpdateCheck(current, notice.show);
  }, { lang, current, base: fixtureModules });
}

/** @param {Page} page @param {BuildInfo | undefined} version @param {string} label */
async function checkAbout(page, version, label) {
  await page.locator('#btn-about').click();
  const row = page.locator('#about-version');
  await row.scrollIntoViewIfNeeded();
  const link = row.locator('a');
  if (!version || version.short === 'unknown') {
    assert.equal(await row.innerText(), `${label} ${version?.short ?? 'dev'}`);
    assert.equal(await link.count(), 0);
    return;
  }
  assert.equal(await row.innerText(), `${label} ${version.short} · ${version.date}`);
  assert.equal(await link.getAttribute('href'), `https://github.com/xMikux/pixel-postmortem/commit/${version.commit}`);
  assert.equal(await link.getAttribute('target'), '_blank');
  assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
  assert.ok(await row.evaluate((node) => node.scrollWidth <= node.clientWidth));
}

/** @param {Page} page @param {string} lang @param {string} current @param {string} outDir @param {string} label */
async function checkNotice(page, lang, current, outDir, label) {
  const headline = { zh: '修正手機地圖', en: 'Fix mobile map' };
  let next = { commit: current, notice: true, ...headline };
  await page.route('**/version.json', (route) => route.fulfill({ json: next }));
  const check = await simulateUpdates(page, lang, current);
  await check.evaluate((run) => run());
  const notice = page.locator('#update-notice');
  assert.equal(await notice.isVisible(), false);

  next = { ...next, commit: 'b'.repeat(40) };
  await page.locator('#menu-btn').focus();
  await check.evaluate((run) => run());
  const title = page.locator('#update-heading');
  await notice.waitFor();
  assert.equal(await title.innerText(), lang === 'en' ? `New version: ${headline.en}` : `有新版本：${headline.zh}`);
  assert.equal(await page.locator(':focus').getAttribute('id'), 'menu-btn');
  await shot(page, outDir, `update-${label}`, { scale: 'css' });

  await page.keyboard.press('Tab');
  if (await page.locator('#act-btn:focus').count()) await page.keyboard.press('Tab');
  assert.equal(await page.locator(':focus').getAttribute('id'), 'update-reload');
  await page.keyboard.press('Enter');
  assert.match(await page.locator('#update-detail').innerText(), /無法儲存進度|Could not save your progress/);
  await page.keyboard.press('Tab');
  assert.equal(await page.locator(':focus').getAttribute('id'), 'update-close');
  await page.keyboard.press('Enter');
  await notice.waitFor({ state: 'hidden' });
  await check.evaluate((run) => run());
  assert.equal(await notice.isVisible(), false);

  next = { ...next, commit: 'c'.repeat(40), zh: '', en: '' };
  await check.evaluate((run) => run());
  await notice.waitFor();
  assert.equal(await title.innerText(), lang === 'en' ? 'A new version is available' : '有新版本');
  await page.locator('#update-close').click();

  next = { ...next, commit: 'd'.repeat(40), zh: headline.zh.repeat(4), en: headline.en.repeat(4) };
  await check.evaluate((run) => run());
  await notice.waitFor();
  assert.ok(await title.evaluate((node) => node.scrollWidth > node.clientWidth && getComputedStyle(node).textOverflow === 'ellipsis'));
  await check.dispose();

  await Promise.all([page.waitForEvent('load'), page.locator('#update-reload').click()]);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('ver1-progress-flushed')), '1');
  assert.equal(await notice.isVisible(), false);
}

export default {
  name: 'version',
  /** @param {{ browser: Browser, url: string, outDir: string }} env */
  async run({ browser, url, outDir }) {
    for (const lang of ['zh-TW', 'en']) {
      for (const mobile of [false, true]) {
        const { page, context, errors } = await openGame(browser, url, { lang, mobile, save: makeSave({ lang }) });
        try {
          if (!mobile) await page.setViewportSize({ width: 1280, height: 720 });
          const label = `${lang}-${mobile ? '390x844' : '1280x720'}`;
          const dev = await page.locator('script[type="module"]').getAttribute('src') === '/js/main.js';
          const version = dev ? undefined : /** @type {BuildInfo} */ (await (await page.request.get(`${url}/version.json`)).json());
          await checkAbout(page, version, lang === 'en' ? 'Version' : '版本');
          await shot(page, outDir, `about-${label}`, { scale: 'css' });
          await enter(page);
          await skipIntro(page, { touch: mobile });
          await page.locator('#intro').waitFor({ state: 'hidden' });
          await page.locator('#toast').waitFor({ state: 'hidden' });
          await checkNotice(page, lang, version?.commit ?? 'a'.repeat(40), outDir, label);
          noErrors(errors);
        } finally {
          await context.close();
        }
      }
    }
  },
};
