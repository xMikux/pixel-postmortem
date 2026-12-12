// 山頂神域的「給玩家的一封信」：謝幕後才出現、只提示一次、信紙面板、兩種語言的段落，以及位置與名牌。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import letter, { HINT, LETTER, LETTER_DATE, letterNodes, mustReadLetter, PARAGRAPHS } from '../../public/js/game/features/letter.js';
import plaza from '../../public/js/game/features/plaza.js';
import features from '../../public/js/game/features/index.js';
import festival from '../../public/js/game/features/festival.js';
import { createRegistry, sortFeatures } from '../../public/js/game/registry.js';
import { createTravel } from '../../public/js/game/travel.js';
import { FINALE_FLAG } from '../../public/js/game/festival-state.js';
import { parseSave } from '../../public/js/game/save.js';
import { lookup } from '../../public/js/engine/i18n.js';
import { inWalk } from '../../public/js/engine/world.js';
import { LABEL_OFFSET_Y, tagBox } from '../../public/js/engine/render.js';
import { content, dicts } from '../helpers/content.js';
import { baseCtx } from '../helpers/fake-ctx.js';
import { fixtureText } from '../helpers/save-progress.js';

const scene = content.scenes.sanctum;
const obj = scene.objects.find((o) => o.id === LETTER);
const READ_FLAG = `sanctum/${LETTER}`;
const HINT_FLAG = `sanctum/${HINT}`;

/** 很小的假 DOM：信紙只用到 createElement、append、className、textContent、dateTime。 */
function fakeDocument() {
  const node = (tag) => ({
    tag, className: '', textContent: '', dateTime: '', children: [],
    append(...kids) { this.children.push(...kids); },
  });
  return { createElement: node };
}

function fakeCtx({ inspected = [], lang = 'zh-TW', replaying = false, sceneId = 'sanctum' } = {}) {
  const ctx = Object.assign(baseCtx({ save: { inspected }, sceneId }), {
    i18n: { lang },
    t: (key) => lookup(dicts[lang], key) ?? key,
    replaying: () => replaying,
    markInspected: vi.fn((id, room = ctx.game.sceneId) => ctx.game.inspected.add(`${room}/${id}`)),
    showToast: vi.fn(),
    say: vi.fn(),
    panels: /** @type {any[]} */ ([]),
    sheet: { isOpen: false, showPanel(opts) { ctx.panels.push(opts); } },
    dialog: { open: false },
  });
  return ctx;
}

/** 節點樹裡的文字（字串子節點也算）。 */
const textOf = (n) => typeof n === 'string' ? n : `${n.textContent}${(n.children ?? []).map(textOf).join('')}`;

let savedDocument;
beforeEach(() => {
  savedDocument = globalThis.document;
  globalThis.document = /** @type {any} */ (fakeDocument());
});
afterEach(() => {
  globalThis.document = savedDocument;
});

describe('場景檔：信的位置', () => {
  it('信在神域的可走範圍裡、用 prop-letter 的圖，拜殿左前方', () => {
    expect(obj).toBeTruthy();
    expect(obj.sprite).toBe('prop-letter');
    expect(inWalk([obj.x, obj.y], scene)).toBe(true);
    expect(obj.x).toBeGreaterThanOrEqual(240);
    expect(obj.x).toBeLessThanOrEqual(260);
    expect(obj.y).toBeGreaterThanOrEqual(150);
    expect(obj.y).toBeLessThanOrEqual(160);
  });

  it('信的名牌跟上柱的名牌不重疊（兩種語言）', () => {
    const upper = scene.objects.find((o) => o.zt === 'verify');
    const px = content.world.labelPx ?? 8;
    // 每個字都當作一整格寬，比實際寬，算是最差的情況
    const canvas = /** @type {any} */ ({ measureText: (text) => ({ width: text.length * px }) });
    for (const lang of ['zh-TW', 'en']) {
      const box = (o) => tagBox(canvas, lookup(dicts[lang], o.label), o.x, o.y + LABEL_OFFSET_Y + (o.labelOffset?.[1] ?? 0), px, 1);
      const a = box(obj);
      const b = box(upper);
      const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
      expect(apart, lang).toBe(true);
    }
  });

  it('功能清單裡有 letter', () => {
    expect(features.map((f) => f.id)).toContain(LETTER);
  });
});

describe('謝幕前後', () => {
  it('謝幕前看不到信、也不能調查，不提示', () => {
    const ctx = fakeCtx();
    expect(letter.objects(ctx, scene.objects).some((o) => o.id === LETTER)).toBe(false);
    expect(letter.onInteract(ctx, obj)).toBe(false);
    letter.tick(ctx, { frozen: false });
    expect(ctx.showToast).not.toHaveBeenCalled();
    expect(ctx.panels).toHaveLength(0);
  });

  it('謝幕後信在物件清單裡；plaza 也不會接手調查信', () => {
    const ctx = fakeCtx({ inspected: [FINALE_FLAG] });
    expect(letter.objects(ctx, scene.objects).some((o) => o.id === LETTER)).toBe(true);
    expect(plaza.onInteract(/** @type {any} */ (ctx), obj)).toBe(false);
  });

  it('調查打開信紙面板：一顆按鈕，關掉記 sanctum/letter，可以重讀', () => {
    const ctx = fakeCtx({ inspected: [FINALE_FLAG] });
    expect(letter.onInteract(ctx, obj)).toBe(true);
    const panel = ctx.panels[0];
    expect(panel.kind).toBe(LETTER);
    expect(panel.title).toBe('給玩家的一封信');
    expect(panel.buttons).toHaveLength(1);
    expect(panel.buttons[0].label).toBe('把信放回去');
    expect(ctx.game.inspected.has(READ_FLAG)).toBe(false);
    panel.buttons[0].onClick();
    expect(ctx.game.inspected.has(READ_FLAG)).toBe(true);
    expect(letter.onInteract(ctx, obj)).toBe(true);
    ctx.panels[1].buttons[0].onClick();
    expect(ctx.markInspected).toHaveBeenCalledTimes(1);
  });

  it('重播中不處理', () => {
    const ctx = fakeCtx({ inspected: [FINALE_FLAG], replaying: true });
    expect(letter.onInteract(ctx, obj)).toBe(false);
  });

  it('提示只出現一次；畫面凍結（面板、對話框、過場）時先等', () => {
    const ctx = fakeCtx({ inspected: [FINALE_FLAG] });
    letter.tick(ctx, { frozen: true });
    expect(ctx.showToast).not.toHaveBeenCalled();
    letter.tick(ctx, { frozen: false });
    expect(ctx.showToast).toHaveBeenCalledWith(lookup(dicts['zh-TW'], 'letter.appeared'));
    expect(ctx.game.inspected.has(HINT_FLAG)).toBe(true);
    letter.tick(ctx, { frozen: false });
    expect(ctx.showToast).toHaveBeenCalledTimes(1);
  });

  it('上方已經有提示條或橫幅時先等，消失後才提示', () => {
    const shown = new Set(['banner']);
    globalThis.document = /** @type {any} */ ({
      ...fakeDocument(),
      getElementById: (id) => ({ hidden: !shown.has(id) }),
    });
    const ctx = fakeCtx({ inspected: [FINALE_FLAG] });
    letter.tick(ctx, { frozen: false });
    expect(ctx.showToast).not.toHaveBeenCalled();
    shown.clear();
    letter.tick(ctx, { frozen: false });
    expect(ctx.showToast).toHaveBeenCalledTimes(1);
  });

  it('提示過的存檔不再提示', () => {
    const ctx = fakeCtx({ inspected: [FINALE_FLAG, HINT_FLAG] });
    letter.tick(ctx, { frozen: false });
    expect(ctx.showToast).not.toHaveBeenCalled();
  });

  it('v3 謝幕存檔轉上來後看得到信', () => {
    const save = parseSave(fixtureText('v3-finale.json'), content);
    const ctx = fakeCtx({ inspected: save.inspected });
    expect(letter.objects(ctx, scene.objects).some((o) => o.id === LETTER)).toBe(true);
  });
});

describe('信紙與字典', () => {
  it('兩種語言的 letter.* 鍵都在、段數一樣', () => {
    for (const lang of ['zh-TW', 'en']) {
      for (const key of ['label', 'title', ...PARAGRAPHS, 'date', 'sign', 'close', 'appeared', 'blocked']) {
        expect(lookup(dicts[lang], `letter.${key}`), `${lang} ${key}`).toBeTypeOf('string');
      }
      expect(lookup(dicts[lang], 'letter.p7'), lang).toBeUndefined();
    }
  });

  it('繁中：每段一個 <p>，日期與署名同一行（全形空格），日期用 <time datetime>', () => {
    const [paper] = letterNodes(/** @type {any} */ (fakeCtx({ inspected: [FINALE_FLAG] })));
    expect(paper.tag).toBe('article');
    expect(paper.className).toBe('letter-paper');
    const paras = paper.children.slice(0, -1);
    expect(paras.map((p) => p.tag)).toEqual(PARAGRAPHS.map(() => 'p'));
    expect(paras[0].textContent.startsWith('首先，謝謝你玩這個遊戲！')).toBe(true);
    const sign = paper.children.at(-1);
    expect(sign.className).toBe('letter-sign');
    expect(sign.children[0].tag).toBe('time');
    expect(sign.children[0].dateTime).toBe(LETTER_DATE);
    expect(textOf(sign)).toBe('2026/12/12　Max 筆');
  });

  it('英文：日期和名字各一行', () => {
    const [paper] = letterNodes(/** @type {any} */ (fakeCtx({ inspected: [FINALE_FLAG], lang: 'en' })));
    const sign = paper.children.at(-1);
    expect(sign.children.map((n) => typeof n === 'string' ? n : n.tag)).toEqual(['time', 'br', 'Max']);
    expect(sign.children[0].textContent).toBe('December 12, 2026');
  });

  it('機器可讀的日期跟兩種語言字典裡的日期是同一天', () => {
    const [y, m, d] = LETTER_DATE.split('-').map(Number);
    expect(lookup(dicts['zh-TW'], 'letter.date')).toBe(`${y}/${m}/${d}`);
    const en = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
    expect(lookup(dicts.en, 'letter.date')).toBe(en);
  });
});

describe('謝幕後還沒讀信不能離開神域', () => {
  const door = scene.objects.find((o) => o.id === 'door-plaza');
  const BLOCKED = {
    'zh-TW': '回去之前，先看看拜殿左前方小桌上的那封信吧。',
    en: 'Before you head back, read the letter on the small table to the left of the shrine.',
  };

  /** 用真的掛載點與換場景：只裝 letter 和一個立刻換過去的過場。 */
  function travelCtx(opts) {
    const ctx = /** @type {any} */ (fakeCtx(opts));
    ctx.busy = false;
    ctx.features = createRegistry([letter, { id: 'walk', transition: async (c, info) => { info.swap(); } }]);
    ctx.setScene = vi.fn((id) => { ctx.game.sceneId = id; ctx.game.scene = content.scenes[id]; });
    ctx.persist = vi.fn();
    ctx.reduced = () => true;
    ctx.dialog = { open: false, show: vi.fn() };
    ctx.features.setContext(ctx);
    Object.assign(ctx, createTravel(ctx));
    return ctx;
  }

  /** 兩種離開的方式各試一次：調查下山的門、用地圖（ctx.travel）走到別的房間。回傳有沒有被擋。 */
  async function tryLeave(ctx, to = 'plaza') {
    const byDoor = letter.onInteract(ctx, door);
    const before = ctx.game.sceneId;
    await ctx.travel(to, content.scenes[to].entry ?? [0, 0]);
    const byMap = ctx.game.sceneId === before;
    ctx.game.sceneId = before;
    ctx.game.scene = content.scenes[before];
    return { byDoor, byMap };
  }

  it('判斷：謝幕後、沒讀過信才擋', () => {
    expect(mustReadLetter(new Set())).toBe(false);
    expect(mustReadLetter(new Set([FINALE_FLAG]))).toBe(true);
    expect(mustReadLetter(new Set([FINALE_FLAG, READ_FLAG]))).toBe(false);
  });

  it('謝幕前不擋：門與地圖都照常', async () => {
    const ctx = travelCtx();
    expect(await tryLeave(ctx)).toEqual({ byDoor: false, byMap: false });
    expect(ctx.say).not.toHaveBeenCalled();
  });

  it('謝幕後沒讀信：門、地圖去廣場、地圖去別的房間都擋，用對話框說明（名牌是場景名），不換場景', async () => {
    const ctx = travelCtx({ inspected: [FINALE_FLAG] });
    expect(await tryLeave(ctx)).toEqual({ byDoor: true, byMap: true });
    expect(await tryLeave(ctx, 'lobby')).toEqual({ byDoor: true, byMap: true });
    expect(ctx.setScene).not.toHaveBeenCalled();
    expect(ctx.persist).not.toHaveBeenCalled();
    expect(ctx.busy).toBe(false);
    expect(ctx.say).toHaveBeenCalledTimes(4);
    for (const call of ctx.say.mock.calls) expect(call).toEqual([[BLOCKED['zh-TW']], '山頂神域']);
  });

  it('英文的提示', async () => {
    const ctx = travelCtx({ inspected: [FINALE_FLAG], lang: 'en' });
    await tryLeave(ctx);
    expect(ctx.say).toHaveBeenLastCalledWith([BLOCKED.en], lookup(dicts.en, 'scene.sanctum.name'));
  });

  it('按「把信放回去」之後立刻能走，不用換場景', async () => {
    const ctx = travelCtx({ inspected: [FINALE_FLAG] });
    expect((await tryLeave(ctx)).byMap).toBe(true);
    letter.onInteract(ctx, obj);
    ctx.panels[0].buttons[0].onClick();
    ctx.say.mockClear();
    expect(letter.onInteract(ctx, door)).toBe(false);
    await ctx.travel('plaza', [320, 181]);
    expect(ctx.game.sceneId).toBe('plaza');
    expect(ctx.say).not.toHaveBeenCalled();
  });

  it('只看信紙面板、還沒按「把信放回去」時照樣擋', async () => {
    const ctx = travelCtx({ inspected: [FINALE_FLAG] });
    letter.onInteract(ctx, obj);
    expect(await tryLeave(ctx)).toEqual({ byDoor: true, byMap: true });
  });

  it('走進神域（從別的場景往神域）不擋', async () => {
    const ctx = travelCtx({ inspected: [FINALE_FLAG], sceneId: 'plaza' });
    await ctx.travel('sanctum', [320, 298]);
    expect(ctx.game.sceneId).toBe('sanctum');
  });

  it('謝幕後停在別的場景的存檔：別的場景之間照常走，不會被拉回神域', async () => {
    const ctx = travelCtx({ inspected: [FINALE_FLAG], sceneId: 'plaza' });
    await ctx.travel('lobby', [0, 0]);
    expect(ctx.game.sceneId).toBe('lobby');
    expect(ctx.say).not.toHaveBeenCalled();
  });

  it('重播中不擋（神域沒有重播，只是跟信的其他處理一致）', async () => {
    const ctx = travelCtx({ inspected: [FINALE_FLAG], replaying: true });
    expect(await tryLeave(ctx)).toEqual({ byDoor: false, byMap: false });
  });

  it('還沒做好的門（soon）不算離開', () => {
    const ctx = fakeCtx({ inspected: [FINALE_FLAG] });
    expect(letter.onInteract(ctx, { ...door, door: { soon: true } })).toBe(false);
  });

  it('v3 謝幕存檔轉上來、沒讀過信：在神域一樣要先讀信', async () => {
    const save = parseSave(fixtureText('v3-finale.json'), content);
    const ctx = travelCtx({ inspected: save.inspected });
    expect(await tryLeave(ctx)).toEqual({ byDoor: true, byMap: true });
  });

  it('擋門排在 festival 前面：被擋時 festival 不會記成「走台階下山」', () => {
    const sorted = sortFeatures(features).map((f) => f.id);
    expect(sorted.indexOf(LETTER)).toBeLessThan(sorted.indexOf('festival'));
    const spy = vi.spyOn(festival, 'onInteract');
    try {
      const reg = createRegistry(features);
      reg.setContext(/** @type {any} */ (fakeCtx({ inspected: [FINALE_FLAG] })));
      expect(reg.claim('onInteract', door, { now: 0 })).toBe(true);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});
