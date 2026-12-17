// @ts-check
// 量測與截圖共用的場景：每個場景是一份存檔（照 e2e 路線的寫法，或 test/fixtures/saves/ 的範例存檔改幾個欄位）
// 加上「走到那裡」的步驟。步驟只用 page.mjs 的驅動，真時鐘與假時鐘都能跑。
//
// 特效等級一律寫死在存檔（ext.fx.level）：留給「自動」的話，遊戲會依量到的影格時間升降級，
// 改快了反而換成比較重的等級，前後數字就不能比。
/** @import { Driver } from './page.mjs' */
import { readFileSync } from 'node:fs';
import { allCards, makeSave } from '../../test/e2e/harness.js';
import { enterGame, settle } from './page.mjs';

/** @param {string} name @returns {any} */
const fixture = (name) => JSON.parse(readFileSync(new URL(`../../test/fixtures/saves/${name}`, import.meta.url), 'utf8'));

/** 假時鐘的起點（台北時間）。 */
export const DAY = Date.parse('2026-12-14T10:00:00+08:00');
/** 燈籠時間：12/8 16:01 那一分鐘（plaza.js 的 isLanternTime）。 */
export const LANTERN_DAY = Date.parse('2026-12-08T16:01:00+08:00');
/** 真時鐘時用網址的 ?now= 換成燈籠時間（plaza.js 的 fakeNow）。 */
const LANTERN_QUERY = 'now=2026-12-08T16:01:30';

const FINALE = ['visited/plaza', 'plaza/__enter', 'sanctum/__enter', 'sanctum/finale', 'plaza/festival-lit'];

/** @param {string} level */
const fxExt = (level) => ({ fx: { level } });

/** 大廳：看過導覽員、進場白已經說過。 @param {{ fx?: string, greeted?: boolean, cards?: string[] }} [o] */
const lobbySave = (o = {}) => makeSave({
  scene: 'lobby', pos: [320, 268], cards: o.cards ?? [],
  inspected: o.greeted === false ? [] : ['lobby/guide', 'visited/lobby', 'lobby/__enter'],
  ext: fxExt(o.fx ?? 'std'),
});

/** 謝幕之後、廣場點過燈。 @param {string} fx */
const litPlazaSave = (fx) => makeSave({
  scene: 'plaza', pos: [320, 260], cards: 'all', inspected: ['lobby/guide', ...FINALE],
  ext: { ...fxExt(fx), achievements: { finale: 1765400000000 } },
});

/**
 * 後期存檔：範例存檔 v4-festival-pending（主線卡全拿）站到廣場，但還沒謝幕（拿掉 sanctum/finale），計時還在跑（ext.plaza.run 沒有 done）。
 * 再把謝幕前去得到的房間的物件（含彩蛋）都記成看過、攤位獎品放進去、成就全部解開（存檔與本機備份都有），
 * 這樣每秒的成就／收集／特技檢查會把「已達成」的每一個都再丟進 unlock() 一次，每 30 秒的計時存檔也會跑。
 */
async function lateSave() {
  const [{ content }, { sceneObjects }] = await Promise.all([import('../../test/helpers/content.js'), import('../../test/helpers/spacing.js')]);
  const base = fixture('v4-festival-pending.json');
  const stalls = fixture('v1-fx14-stalls.json').ext;
  const rooms = Object.keys(content.scenes).filter((id) => id !== 'sanctum' && id !== 'devroom');
  const seen = rooms.flatMap((id) => sceneObjects(id, { devroomDoor: false }).map((/** @type {{ id: string }} */ obj) => `${id}/${obj.id}`));
  const at = 1765400000000;
  const achievements = Object.fromEntries((content.achievements ?? []).map((/** @type {{ id: string }} */ a, /** @type {number} */ i) => [a.id, at + i]));
  const save = {
    ...base,
    scene: 'plaza', pos: [320, 260],
    inspected: [...new Set([...base.inspected.filter((/** @type {string} */ k) => k !== 'sanctum/finale'), 'lobby/__enter', 'plaza/__enter', ...seen])],
    ext: {
      ...base.ext,
      ...fxExt('std'),
      plaza: { run: { ms: 15 * 60_000 } },
      stalls: { collected: {}, prizes: stalls.stalls.prizes },
      achievements,
    },
  };
  return { save, keep: { achievements } };
}
const late = await lateSave();

/** 開發者的小房間（e2e 03-devroom 的存檔），站在展品前。 */
const devroomSave = () => makeSave({
  scene: 'devroom', pos: [320, 290], cards: 'all',
  inspected: ['lobby/guide', 'visited/plaza', 'visited/devroom', 'sanctum/finale', 'plaza/festival-lit', 'devroom/door-found', 'devroom/entered'],
  ext: { ...fxExt('std'), achievements: { finale: 1765400000000 } },
});

/**
 * 重播：站在房間的碎片（fragment）前。proddb 的掃描重播（e2e 22-scan-hud）站著不動約 7 秒就會被抓到，
 * 量測用 cluster 的搜尋重播（90 秒時限，站著不動不會結束）；截圖兩個都截。
 * @param {'proddb' | 'cluster'} room
 */
const replaySave = (room) => (room === 'proddb'
  ? makeSave({ scene: 'proddb', pos: [205, 236], cards: allCards().slice(0, 4), inspected: ['proddb/__enter'], ext: fxExt('std') })
  : makeSave({ scene: 'cluster', pos: [320, 274], cards: allCards().slice(0, 3), inspected: ['cluster/__enter'], ext: fxExt('std') }));

/** 進遊戲並按掉進場對話。 @param {Driver} d */
async function play(d) {
  await enterGame(d);
  await settle(d);
}

/** 在重播開始前一刻：按調查、說完開場、等重播開始。 @param {Driver} d */
async function startReplay(d) {
  await play(d);
  await d.click('#act-btn');
  await d.until((s) => s.dialog);
  for (let i = 0; i < 40 && (await d.state())?.dialog; i++) {
    await d.press('Space');
    await d.wait(80);
  }
  await d.until((s) => s.replay?.status === 'playing');
}

/** 打開地圖面板。 @param {Driver} d */
async function openMap(d) {
  await play(d);
  await d.click('#map-btn');
  await d.until((s) => s.sheet === 'map');
}

/**
 * @typedef {object} Scene
 * @property {string} id
 * @property {string} what 一句說明
 * @property {object | null} save
 * @property {object | null} [keep] 一起寫進 pixel-postmortem-keep
 * @property {string} [query] 網址參數（真時鐘）
 * @property {number} [clock] 假時鐘的起點，預設 DAY
 * @property {(d: Driver) => Promise<void>} [reach] 從標題畫面走到要量／要截的那一刻；沒有就停在標題
 */

/** @type {Record<string, Scene>} */
export const SCENES = {
  title: { id: 'title', what: '標題畫面（遊戲迴圈還沒開始）', save: lobbySave() },
  lobby: { id: 'lobby', what: '大廳，站著不動（字牌、門墊、氣氛粒子 std）', save: lobbySave(), reach: play },
  'lobby-dialog': { id: 'lobby-dialog', what: '大廳，第一次進來的導覽員對話打開', save: lobbySave({ greeted: false }), reach: enterGame },
  'lobby-map': { id: 'lobby-map', what: '大廳，地圖面板打開', save: lobbySave(), reach: openMap },
  'lobby-bag': {
    id: 'lobby-bag', what: '大廳，背包面板打開', save: lobbySave({ cards: allCards().slice(0, 4) }),
    reach: async (d) => { await play(d); await d.click('#bag-btn'); await d.until((s) => s.sheet); },
  },
  'travel-map': {
    id: 'travel-map', what: '大廳走進服務區的門，走地圖過場播到一半', save: lobbySave(),
    reach: async (d) => {
      await play(d);
      await d.click('#map-btn');
      await d.until((s) => s.sheet === 'map');
      await d.click('[data-room="services"]');
      await d.until((s) => s.travelmap);
    },
  },
  'plaza-lit': { id: 'plaza-lit', what: '祭典廣場，點過燈（白天，特效 std）', save: litPlazaSave('std'), reach: play },
  'plaza-lit-high': { id: 'plaza-lit-high', what: '祭典廣場，點過燈（白天，特效 high）', save: litPlazaSave('high'), reach: play },
  'plaza-lantern': {
    id: 'plaza-lantern', what: '祭典廣場，點過燈＋燈籠時間（12/8 16:01）', save: litPlazaSave('std'),
    query: LANTERN_QUERY, clock: LANTERN_DAY, reach: play,
  },
  'plaza-late': { id: 'plaza-late', what: '後期存檔站在廣場（謝幕前、計時在跑、成就全解開）', save: late.save, keep: late.keep, reach: play },
  devroom: { id: 'devroom', what: '開發者的小房間，站在展品前（?seed=7）', save: devroomSave(), query: 'seed=7', reach: play },
  replay: { id: 'replay', what: 'cluster 的搜尋重播進行中', save: replaySave('cluster'), reach: startReplay },
  'replay-scan': { id: 'replay-scan', what: 'proddb 的掃描重播剛開始（掃描 HUD）', save: replaySave('proddb'), reach: startReplay },
};

/** 大廳裡來回走的兩個點（世界座標，不在任何物件上，中間要繞過物件）。 */
export const LOBBY_WALK = /** @type {const} */ ([[100, 300], [530, 292]]);
