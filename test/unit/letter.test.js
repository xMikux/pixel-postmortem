// 山頂神域的「給玩家的一封信」：謝幕後才出現、只提示一次、信紙面板、兩種語言的段落，以及位置與名牌。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import letter, { HINT, LETTER, LETTER_DATE, letterNodes, PARAGRAPHS } from '../../public/js/game/features/letter.js';
import plaza from '../../public/js/game/features/plaza.js';
import features from '../../public/js/game/features/index.js';
import { FINALE_FLAG } from '../../public/js/game/festival-state.js';
import { parseSave } from '../../public/js/game/save.js';
import { lookup } from '../../public/js/engine/i18n.js';
import { inWalk } from '../../public/js/engine/world.js';
import { LABEL_OFFSET_Y, tagBox } from '../../public/js/engine/render.js';
import { content, dicts } from '../helpers/content.js';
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
  const ctx = {
    content,
    i18n: { lang },
    t: (key) => lookup(dicts[lang], key) ?? key,
    game: { sceneId, scene: content.scenes[sceneId], inspected: new Set(inspected), cards: [] },
    replaying: () => replaying,
    markInspected: vi.fn((id, room = ctx.game.sceneId) => ctx.game.inspected.add(`${room}/${id}`)),
    showToast: vi.fn(),
    panels: /** @type {any[]} */ ([]),
    sheet: { isOpen: false, showPanel(opts) { ctx.panels.push(opts); } },
    dialog: { open: false },
  };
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
      for (const key of ['label', 'title', ...PARAGRAPHS, 'date', 'sign', 'close', 'appeared']) {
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
    expect(textOf(sign)).toBe('2026/12/11　Max 筆');
  });

  it('英文：日期和名字各一行', () => {
    const [paper] = letterNodes(/** @type {any} */ (fakeCtx({ inspected: [FINALE_FLAG], lang: 'en' })));
    const sign = paper.children.at(-1);
    expect(sign.children.map((n) => typeof n === 'string' ? n : n.tag)).toEqual(['time', 'br', 'Max']);
    expect(sign.children[0].textContent).toBe('December 11, 2026');
  });
});
