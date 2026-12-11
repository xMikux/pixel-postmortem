// 點燈後的祭典廣場：彩蛋全找齊後系統管理員換的那句、紀念碑第 22／42 下的提示條、地上的扳手；
// 主控台讀 pixelRpg.rootKey 印一句話；/robots.txt 的註解。
// 紀念碑點的次數存在 pixel-postmortem-keep：先存成 21（或 41），再點一下就是第 22（或 42）下。
import { lookup } from '../../../public/js/engine/i18n.js';
import { dicts } from '../../helpers/content.js';
import {
  check, clickObject, enter, gameState, makeSave, noErrors, objectPoint, openGame, pointAtWorld, readSaveData, shot, skipIntro, waitPlayable,
  waitState,
} from '../harness.js';

const LIT = ['lobby/guide', 'visited/plaza', 'plaza/__enter', 'sanctum/finale', 'sanctum/letter', 'plaza/festival-lit', 'plaza/monument'];

/** @param {'zh-TW' | 'en'} lang @param {string} key */
const text = (lang, key) => lookup(dicts[lang], key);

/** @param {{ lang?: string, ach?: Record<string, number>, pos?: [number, number] }} [o] */
const litSave = ({ lang = 'zh-TW', ach = {}, pos = [320, 300] } = {}) => makeSave({
  scene: 'plaza', pos, cards: 'all', lang, inspected: LIT,
  ext: { achievements: { finale: 1765400000000, ...ach }, mobilehints: { touchHint: true } },
});

/** 手機的鏡頭跟著角色：物件在畫面外時，先點畫面邊上的地板往那邊走，直到看得到它。 */
async function bringIntoView(page, id, { touch = false } = {}) {
  for (let i = 0; i < 6; i += 1) {
    const [x, y] = await objectPoint(page, id);
    const { camera, layout } = await gameState(page);
    const margin = 16;
    const inX = x > camera.camX + margin && x < camera.camX + layout.viewW - margin;
    const inY = y > camera.camY + margin && y < camera.camY + layout.viewH - margin;
    if (inX && inY) return;
    const fx = Math.max(camera.camX + margin, Math.min(camera.camX + layout.viewW - margin, x));
    const fy = Math.max(camera.camY + margin, Math.min(camera.camY + layout.viewH - margin, y + 30));
    await pointAtWorld(page, fx, fy, { touch });
    await page.waitForTimeout(1500);
  }
}

/** 點一個小玩具：走過去、到了自動玩一下，等頭上冒出其中一句字（want 可以是幾句之一）。 */
async function playToy(page, id, want, { touch = false } = {}) {
  await bringIntoView(page, id, { touch });
  await clickObject(page, id, { touch });
  await waitState(page, (s, w) => s.floats?.some((f) => w.includes(f)), [want].flat());
}

/** @param {'zh-TW' | 'en'} lang */
const wrenchLines = (lang) => ['l1', 'l2', 'l3'].map((k) => text(lang, `stalls.wrench.${k}`));

/** 點紀念碑，等提示條出現那句字。 */
async function tapMonument(page, want, { touch = false } = {}) {
  await clickObject(page, 'monument', { touch });
  await page.waitForFunction((w) => {
    const el = document.querySelector('#toast');
    return el && !el.hidden && el.textContent === w;
  }, want, { timeout: 12_000 });
}

async function desktop(browser, url, outDir) {
  const { page, context, errors } = await openGame(browser, url, {
    save: litSave({ ach: { 'eggs-all': 1765400000000 } }), keep: { stone: 21 },
  });
  /** @type {string[]} */
  const logs = [];
  page.on('console', (m) => logs.push(m.text()));
  try {
    await enter(page);
    await skipIntro(page);
    await waitPlayable(page);

    // 彩蛋全找齊：管理員頭上冒的那句換了，存檔與物件 id 不變
    await playToy(page, 'festival-admin', text('zh-TW', 'afterword.admin'));
    await shot(page, outDir, 'plaza-extras-01-admin');

    // 紀念碑：存的是 21，再點一下就是 35,000
    await tapMonument(page, text('zh-TW', 'plaza.monument.mark35000'));
    check((await page.evaluate(() => globalThis.pixelRpg.state.plaza.stone)) === 35000, '紀念碑的數字是 35,000');
    check(!(await page.evaluate(() => globalThis.pixelRpg.state.dialog)), '讀過碑文的存檔不再開對話框');
    await shot(page, outDir, 'plaza-extras-02-monument-35000');

    // 地上的扳手：不開對話框，頭上冒一句
    await playToy(page, 'festival-wrench', wrenchLines('zh-TW'));
    check(!(await page.evaluate(() => globalThis.pixelRpg.state.dialog)), '扳手是小玩具，不開對話框');
    await shot(page, outDir, 'plaza-extras-03-wrench');
    const saved = await readSaveData(page);
    check(!(saved.ext.eggs?.found ?? []).includes('festival-wrench'), '扳手不算彩蛋');

    // 主控台：讀 rootKey 印一句、回傳 undefined；state 照舊
    const value = await page.evaluate(() => typeof globalThis.pixelRpg.rootKey);
    check(value === 'undefined', 'pixelRpg.rootKey 回傳 undefined');
    check(logs.some((line) => line.includes('root 金鑰不在這裡') && line.includes("The root key isn't here.")), `主控台印了 rootKey 那句（${logs.join(' | ')}）`);
    check((await page.evaluate(() => globalThis.pixelRpg.state.scene)) === 'plaza', 'pixelRpg.state 照舊');
    noErrors(errors);

    // robots.txt：註解還在，沒有 Disallow
    const robots = await page.goto(`${url}/robots.txt`);
    const body = await robots?.text() ?? '';
    check(body.includes('# There is no /admin here. That was the whole lesson.') && !/^Disallow/m.test(body), `robots.txt 的註解（${body}）`);
    await shot(page, outDir, 'plaza-extras-04-robots');
  } finally {
    await context.close();
  }
}

/** 手機 360 寬、英文：紀念碑第 42 下、扳手；還沒找齊，管理員照原本那句。 */
async function mobile(browser, url, outDir) {
  const { page, context, errors } = await openGame(browser, url, {
    mobile: true, width: 360, lang: 'en', save: litSave({ lang: 'en', pos: [250, 300] }), keep: { stone: 41 },
  });
  try {
    await enter(page);
    await skipIntro(page, { touch: true });
    await waitPlayable(page);
    await tapMonument(page, text('en', 'plaza.monument.mark42'), { touch: true });
    check((await page.evaluate(() => globalThis.pixelRpg.state.plaza.stone)) === 35020, '第 42 下');
    await shot(page, outDir, 'plaza-extras-05-monument-42-en-360');
    await playToy(page, 'festival-wrench', wrenchLines('en'), { touch: true });
    await shot(page, outDir, 'plaza-extras-06-wrench-en-360');
    await playToy(page, 'festival-admin', text('en', 'stalls.admin.l1'), { touch: true });
    noErrors(errors);
  } finally {
    await context.close();
  }
}

export default {
  name: 'plaza-extras',
  async run({ browser, url, outDir }) {
    await desktop(browser, url, outDir);
    await mobile(browser, url, outDir);
  },
};
