// @ts-check
// 冒煙路線：在神域的下山出口連按兩下，第二下不能在廣場做事（不能抽籤、不能再進門、不能關掉點燈後的歡迎的話）。
// 一般／減少動態 × 鍵盤（空白鍵）／滑鼠（點「進入」）／觸控（點「進入」）× 間隔 150、400、800 ms。
import { check, makeSave, nextFrames, noErrors, openGame, readSaveData, shot, waitDialogue, waitState } from '../harness.js';
import { dicts } from '../../helpers/content.js';
import { lookup } from '../../../public/js/engine/i18n.js';

/** 點燈完成後廣場說的歡迎的話：要看得到，不能被連按的第二下關掉。 */
const WELCOME = lookup(dicts['zh-TW'], 'festival.welcome') ?? '';

/** @typedef {{ pixelRpg: { state: any } }} DebugWindow */
/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const GAPS = [150, 400, 800];
const INPUTS = /** @type {const} */ (['keyboard', 'mouse', 'touch']);

/** 謝幕看完、讀過信、站在下山出口；廣場還沒點燈（第一次下山）。 */
const save = () => makeSave({
  scene: 'sanctum', pos: [320, 330], cards: 'all',
  inspected: ['lobby/guide', 'visited/plaza', 'visited/sanctum', 'sanctum/__enter', 'sanctum/finale', 'sanctum/letter-hint', 'sanctum/letter', 'plaza/__enter-preparing'],
  ext: { achievements: { finale: 1765400000000 }, mobilehints: { touchHint: true } },
});

/**
 * @param {import('playwright-core').Browser} browser @param {string} url
 * @param {{ reduced: boolean, input: typeof INPUTS[number], gap: number, outDir: string, shotName?: string }} o
 */
async function doublePress(browser, url, { reduced, input, gap, outDir, shotName }) {
  const { page, context, errors } = await openGame(browser, url, { save: save(), mobile: input === 'touch' });
  try {
    if (reduced) await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.click('#btn-continue');
    await page.waitForFunction(() => {
      const s = (/** @type {Partial<DebugWindow>} */ (/** @type {unknown} */ (globalThis))).pixelRpg?.state;
      return s?.running && !s.intro && !s.busy;
    });
    await waitDialogue(page, 1500);
    await page.waitForFunction(() => {
      const b = /** @type {HTMLButtonElement | null} */ (document.querySelector('#act-btn'));
      return (/** @type {DebugWindow} */ (/** @type {unknown} */ (globalThis))).pixelRpg.state.focus === 'door-plaza' && b && !b.disabled;
    });
    const box = await page.locator('#act-btn').boundingBox();
    if (!box) throw new Error('找不到 #act-btn');
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    for (let k = 0; k < 2; k++) {
      if (input === 'keyboard') await page.keyboard.press('Space');
      else if (input === 'touch') await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
      if (k === 0) await sleep(gap);
    }
    // 等到廣場點完燈、可以操作（第二下若在廣場做了事，會打開面板／對話框或抽籤，下面會檢查到）；
    // 沒等到（例如第二下又進了門）也照樣收集狀態回報。
    await waitState(page, (s) => s.scene === 'plaza' && !s.busy && s.festival?.phase === 'lit', null, { timeout: 10_000 }).catch(() => {});
    // 歡迎的話在剛到廣場的保護時間過了才出現（減少動態時約 1 秒後）
    await page.waitForSelector('#dialogue:not([hidden])', { timeout: 3000 }).catch(() => {});
    await nextFrames(page, 10);
    if (shotName) await shot(page, outDir, shotName);
    const state = await page.evaluate(() => {
      const s = (/** @type {DebugWindow} */ (/** @type {unknown} */ (globalThis))).pixelRpg.state;
      return { scene: s.scene, sheet: s.sheet, dialog: s.dialog, festival: s.festival?.phase };
    });
    const speech = state.dialog ? await page.locator('#dialogue-text').textContent() : '';
    // 對話框開著、但還在打字時，比對開頭
    const welcome = Boolean(speech) && WELCOME.startsWith(speech ?? '');
    const after = await readSaveData(page);
    const drew = after.inspected.includes('plaza/stall-omikuji');
    noErrors(errors);
    return { ...state, welcome, drew, lit: after.inspected.includes('plaza/festival-lit') };
  } finally {
    await context.close();
  }
}

export default {
  name: 'arrival-guard',
  /** @param {{ browser: import('playwright-core').Browser, url: string, outDir: string }} env */
  async run({ browser, url, outDir }) {
    /** @type {string[]} */
    const bad = [];
    let runs = 0;
    for (const reduced of [true, false]) {
      for (const input of INPUTS) {
        for (const gap of GAPS) {
          const shotName = gap === 400 ? `arrival-${reduced ? 'reduced' : 'normal'}-${input}` : undefined;
          const r = await doublePress(browser, url, { reduced, input, gap, outDir, shotName });
          runs++;
          const tag = `${reduced ? '減少動態' : '一般'} ${input} ${gap}ms`;
          if (process.env.E2E_VERBOSE) console.log(`    ${tag}：${JSON.stringify(r)}`);
          if (r.scene !== 'plaza' || r.drew || r.sheet || !r.dialog || !r.welcome || !r.lit) bad.push(`${tag} ${JSON.stringify(r)}`);
        }
      }
    }
    check(bad.length === 0, `連按兩下下山，${runs} 次裡有 ${bad.length} 次第二下在廣場做了事：\n${bad.join('\n')}`);
  },
};
