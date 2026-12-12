// @ts-check
import assert from 'node:assert/strict';
import {
  advanceDialogue, allCards, enter, gameState, makeSave, nextFrames, noErrors, openGame,
  pointAtWorld, skipIntro, waitPlayable, waitState,
} from '../harness.js';
/** @import { Browser, Page } from 'playwright-core' */

/** 點最近的指定顏色，跨出畫面就分段走。 @param {Page} page @param {boolean} mobile @param {boolean} red */
async function walkToZone(page, mobile, red) {
  const { replay, pos: [x, y] } = await gameState(page);
  const warnings = new Set(replay.scans.map((/** @type {{zone: string}} */ s) => s.zone));
  /** @type {{id: string, rect: number[]}[]} */
  const zones = replay.zones;
  const targets = zones.filter(({ id }) => warnings.has(id) === red)
    .map(({ rect: [left, , width] }) => Math.max(left + 14, Math.min(x, left + width - 14)));
  const [goal] = targets.sort((a, b) => Math.abs(a - x) - Math.abs(b - x));
  if (goal === x) return;
  let at = x;
  for (let i = 0; i < 3; i++) {
    const to = mobile ? Math.min(at + 80, Math.max(at - 80, goal)) : goal;
    await pointAtWorld(page, to, y, { touch: mobile });
    await waitState(page, (s, target) => Math.abs(s.pos[0] - target) < 3, to, { timeout: 2500 });
    if (to === goal) return;
    at = (await gameState(page)).pos[0];
  }
  assert.fail('三次點地仍未抵達指定格');
}

/** @param {Page} page */
async function finishScan(page) {
  const map = page.locator('#hud-scan');
  await page.getByRole('button', { name: '重來', exact: true }).tap();
  await map.waitFor({ state: 'visible' });
  for (;;) {
    await waitState(page, (s) => s.replay?.scans.length || s.sheet, null, { timeout: 5000 });
    const { replay } = await gameState(page);
    assert.equal(replay.status, 'playing');
    assert.equal(await map.locator('.is-here').count(), 1);
    assert.equal(await map.locator('.is-red').count(), replay.scans.length);
    if (replay.scans[0].final) {
      assert.equal(replay.scans.length, 4);
      assert.equal(await page.locator('#banner').innerText(), '全區掃描：躲不掉了');
      break;
    }
    await walkToZone(page, true, false);
    await waitState(page, (s) => !s.replay.scans.length);
  }
  await waitState(page, (s) => s.dialog);
  await advanceDialogue(page);
  await waitState(page, (s) => s.cards.length === 6);
  assert.deepEqual((await gameState(page)).cards, allCards().slice(0, 6));
  assert.equal(await map.isVisible(), false);
}

export default {
  name: 'scan-hud',
  /** @param {{ browser: Browser, url: string }} env */
  async run({ browser, url }) {
    for (const mobile of [false, true]) {
      const lang = mobile ? 'zh-TW' : 'en';
      const cards = allCards().slice(0, 4);
      const save = makeSave({ scene: 'proddb', pos: [205, 236], cards, inspected: ['proddb/__enter'], lang });
      const { page, context, errors } = await openGame(browser, url, { mobile, save, lang });
      try {
        await enter(page);
        await skipIntro(page, { touch: mobile });
        await waitPlayable(page);
        if (mobile) await page.tap('#act-btn'); else await page.click('#act-btn');
        await waitState(page, (s) => s.dialog);
        await advanceDialogue(page);
        await waitState(page, (s) => s.replay?.kind === 'scan');
        await nextFrames(page);
        const map = page.locator('#hud-scan');
        const toast = page.locator('#toast');
        assert.equal(await map.isVisible(), mobile);
        if (mobile) {
          assert.equal(await map.locator('span').count(), 4);
          assert.equal(await toast.innerText(), '看腳下，往沒閃紅的地方走。看不到時，看上方的小地圖。');
          assert.ok(await toast.isVisible());
          await page.setViewportSize({ width: 1024, height: 500 });
          await map.waitFor({ state: 'hidden' });
          await page.setViewportSize({ width: 360, height: 800 });
          await map.waitFor({ state: 'visible' });
        } else {
          assert.doesNotMatch(await toast.textContent() ?? '', /Watch your feet/);
        }
        await waitState(page, (s) => s.replay.scans.length);
        await walkToZone(page, mobile, true);
        await waitState(page, (s) => s.replay?.status === 'lost');
        assert.equal(await page.locator('#sheet-body .sheet-note').last().innerText(), mobile
          ? '已拿到的證據卡都會保留，隨時可以重來。'
          : 'You keep your evidence cards. Try again anytime.');
        assert.deepEqual((await gameState(page)).cards, cards);
        if (mobile) await finishScan(page);
        noErrors(errors);
      } finally {
        await context.close();
      }
    }
  },
};
