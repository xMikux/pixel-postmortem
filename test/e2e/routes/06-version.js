// @ts-check
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { buildVersion } from '../../../scripts/build-version.mjs';
import { makeSave, noErrors, openGame, shot } from '../harness.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));

/** @import { Browser, Page } from 'playwright-core' */
/** @import { BuildInfo } from '../../../types/build' */

/** @param {Page} page @param {Pick<BuildInfo, 'commit' | 'short'> | undefined} version @param {string} label */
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
  assert.match(await row.innerText(), new RegExp(`^${label} ${version.short} · \\d{4}-\\d{2}-\\d{2}$`));
  assert.equal(await link.getAttribute('href'), `https://github.com/xMikux/pixel-postmortem/commit/${version.commit}`);
  assert.equal(await link.getAttribute('target'), '_blank');
  assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
  assert.ok(await row.evaluate((node) => node.scrollWidth <= node.clientWidth));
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
          // 發行版跟建置用同一個 commit；日期取頁面上的（建置與測試可能跨過午夜）。
          const version = dev ? undefined : buildVersion(root);
          await checkAbout(page, version, lang === 'en' ? 'Version' : '版本');
          await shot(page, outDir, `about-${label}`, { scale: 'css' });
          noErrors(errors);
        } finally {
          await context.close();
        }
      }
    }
  },
};
