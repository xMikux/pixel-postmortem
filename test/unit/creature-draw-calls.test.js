// @ts-check
// 會動的小東西的畫布呼叫：開發者房間走來走去的小龍（drawEfina），以及小龍玩家看到的謊言與真相（features/lies.js 的 draw）。
// 固定的輸入（時間、鏡頭、狀態、減少動態效果開或關）畫一次，記下每一個畫布呼叫與屬性設定，跟快照比對。
// 記錄很長，快照只放呼叫數與雜湊；看得懂的部分另外斷言。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { drawEfina } from '../../public/js/game/features/devroom/critters.js';
import { S } from '../../public/js/game/features/devroom/state.js';
import lies from '../../public/js/game/features/lies.js';
import * as L from '../../public/js/game/lies.js';
import { canvasLog } from '../helpers/canvas-log.js';
import { content } from '../helpers/content.js';

/** 記錄的摘要：呼叫數＋雜湊。 @param {any[]} log */
const digest = (log) => {
  // FNV-1a（64 位元，用 BigInt）：只拿來比對記錄有沒有變
  let h = 0xcbf29ce484222325n;
  for (const ch of JSON.stringify(log)) h = ((h ^ BigInt(ch.codePointAt(0) ?? 0)) * 0x100000001b3n) & 0xffffffffffffffffn;
  return `${log.length} ${h.toString(16).padStart(16, '0')}`;
};

/** 假的合圖：每張圖一樣大小，名字放在 img 方便看記錄。 @param {Record<string, number[]>} [sizes] */
const sprites = (sizes = {}) => ({
  frame: (/** @type {string} */ name, /** @type {number} */ at) => ({ img: `${name}@${at}`, sx: 3, sy: 5, sw: sizes[name]?.[0] ?? 22, sh: sizes[name]?.[1] ?? 26 }),
});

describe('drawEfina（開發者房間的小龍）', () => {
  const saved = { efina: S.efina, focus: S.efinaFocus };
  afterEach(() => { S.efina = saved.efina; S.efinaFocus = saved.focus; });

  /** @param {any} efina @param {{ reduced?: boolean, now?: number, focus?: boolean, art?: boolean, width?: number }} [o] */
  function draw(efina, { reduced = false, now = 12345, focus = false, art = true, width = 1280 } = {}) {
    S.efina = efina;
    S.efinaFocus = focus ? efina : null;
    const { g, log } = canvasLog(width);
    const ctx = /** @type {any} */ ({ reduced: () => reduced, sprites: art ? sprites() : null });
    drawEfina(ctx, g, /** @type {any} */ ({ now, viewW: 640, camX: 0, camY: 0 }));
    return { log, top: efina?.top };
  }

  it('沒有小龍：什麼都不畫', () => {
    expect(draw(null).log).toEqual([]);
  });

  it('睡覺：影子、縮扁的圖、飄起來的 z；減少動態時 z 不動', () => {
    const sleep = () => ({ x: 600, y: 325, mode: 'sleep', right: false });
    const moving = draw(sleep(), { now: 4321 });
    const still = draw(sleep(), { reduced: true, now: 4321 });
    expect(moving.log.filter((c) => c[0] === 'strokeText' || c[0] === 'fillText').length).toBe(2);
    expect(moving.top).toBe(303);
    expect([digest(moving.log), digest(still.log)]).toMatchInlineSnapshot(`
      [
        "19 53f3888ae9dc2cbb",
        "19 2f8feb39d198a0cb",
      ]
    `);
    expect(digest(draw(sleep(), { art: false, focus: true }).log)).toMatchInlineSnapshot(`"28 e71c17f88f9fe229"`);
  });

  it('走路與站著：朝右時翻過來畫；手機的小畫布', () => {
    const walk = draw({ x: 300, y: 200, mode: 'walk', right: true, talking: false });
    expect(walk.log.some((c) => c[0] === 'scale' && c[1] === -1)).toBe(true);
    expect(walk.top).toBe(174);
    const idle = draw({ x: 300, y: 200, mode: 'idle', right: false }, { width: 390 });
    const talking = draw({ x: 300, y: 200, mode: 'walk', right: false, talking: true }, { focus: true });
    const reducedWalk = draw({ x: 300, y: 200, mode: 'walk', right: true }, { reduced: true, focus: true });
    expect([digest(walk.log), digest(idle.log), digest(talking.log), digest(reducedWalk.log)]).toMatchInlineSnapshot(`
      [
        "12 6e4ec81380d1afdb",
        "10 701cb309d39ac479",
        "20 881b9c5886ed3ef1",
        "22 523749b004abcab6",
      ]
    `);
  });

  it('焦點箭頭：沒畫出圖時用預設高度', () => {
    expect(digest(draw({ x: 100, y: 300, mode: 'idle', right: false }, { art: false, focus: true }).log)).toMatchInlineSnapshot(`"17 a6dff50bc46b6eb6"`);
  });
});

describe('features/lies.js 的 draw（謊言與真相）', () => {
  const data = /** @type {any} */ (content.lies);
  const truth = data.items.find((/** @type {any} */ i) => i.kind === 'truth');
  const lie = data.items.find((/** @type {any} */ i) => i.kind === 'lie');

  /** 小龍玩家的假 ctx。 @param {{ reduced?: boolean, art?: boolean, player?: number[], visible?: any[] }} [o] */
  function ctxOf({ reduced = false, art = true, player = [0, 0], visible = [] } = {}) {
    let save = { kind: 'robot', name: 'Efina', ext: {} };
    return /** @type {any} */ ({
      content, game: { sceneId: truth.scene, player: { pos: player }, inspected: new Set() },
      t: (/** @type {string} */ key) => key, getSave: () => save,
      featureData: (/** @type {string} */ id) => /** @type {any} */ (save.ext)[id],
      setFeatureData: (/** @type {string} */ id, /** @type {any} */ value) => { save = { ...save, ext: { ...save.ext, [id]: value } }; },
      replaying: () => false, persist: vi.fn(), refreshObjects: vi.fn(), say: vi.fn(), track: vi.fn(),
      reduced: () => reduced, sprites: art ? sprites({ 'item-truth': [20, 20] }) : null, visible,
    });
  }

  /** @param {any} ctx @param {number} now @param {number} [width] */
  function draw(ctx, now, width = 1280) {
    const { g, log } = canvasLog(width);
    lies.draw(ctx, g, /** @type {any} */ ({ now, viewW: 640, camX: 10, camY: 4 }));
    return log;
  }

  /** @param {any} item @param {object} [more] */
  const snack = (item, more = {}) => ({ ...L.snackObject(item), ...more });

  it('真相：有圖、沒有圖（程式畫）、減少動態效果', () => {
    lies.onStart(ctxOf());
    const withArt = snack({ ...truth, sprite: 'item-truth' });
    const plain = snack({ ...truth, sprite: undefined });
    const logs = [
      draw(ctxOf({ visible: [withArt] }), 1000),
      draw(ctxOf({ visible: [plain] }), 2500),
      draw(ctxOf({ visible: [withArt, plain], reduced: true }), 2500, 390),
      draw(ctxOf({ visible: [plain], art: false }), 700),
    ];
    expect(logs.map(digest)).toMatchInlineSnapshot(`
      [
        "50 a44dffddf0d1b860",
        "85 8935e4b049c17765",
        "121 d348279f632ec8ce",
        "85 ddad13b2c1bb6186",
      ]
    `);
    expect(withArt.top).toBeTypeOf('number');
    expect(plain.top).toBeTypeOf('number');
  });

  it('謊言：哭哭、靠近時說話、焦點的名字', () => {
    lies.onStart(ctxOf());
    const one = snack(lie);
    const ctx = ctxOf({ visible: [one], player: [one.x + 20, one.y] });
    lies.drawOptions(ctx, /** @type {any} */ ({ objects: [one], focus: one }));
    lies.tick(ctx, { frozen: false });
    const near = draw(ctx, 3000);
    const far = draw(ctxOf({ visible: [one], player: [one.x + 400, one.y] }), 3000);
    lies.tick(ctx, { frozen: true });
    const frozen = draw(ctx, 4100);
    lies.tick(ctx, { frozen: false });
    lies.drawOptions(ctx, /** @type {any} */ ({ objects: [], focus: null }));
    expect([near, far, frozen].map(digest)).toMatchInlineSnapshot(`
      [
        "40 e4e5ead802093aac",
        "31 9cabf5a9cf798d59",
        "46 cbbe1ef8886203d7",
      ]
    `);
  });

  it.each(['devroom', 'lies'])('%s 的泡泡重用行寬，遊戲字型、補載字型與語言改變時重新量字', async (kind) => {
    const fonts = new EventTarget();
    let finishLoading = () => {};
    const loading = new Promise((resolve) => { finishLoading = () => resolve([]); });
    vi.stubGlobal('document', { fonts: Object.assign(fonts, { load: () => loading }) });
    vi.resetModules();
    try {
      const { ensurePixelFont } = await import('../../public/js/engine/render-tags.js');
      const { createI18n } = await import('../../public/js/engine/i18n.js');
      const { bubble } = await import('../../public/js/game/features/devroom/draw.js');
      const { default: freshLies } = await import('../../public/js/game/features/lies.js');
      const { g, log } = canvasLog(1280);
      let charWidth = 20;
      const measureText = vi.fn((/** @type {string} */ text) => ({ width: text.length * charWidth }));
      Object.defineProperty(g, 'measureText', { value: measureText });
      const one = snack(lie);
      const ctx = ctxOf({ visible: [one], player: [one.x + 20, one.y] });
      const i18n = createI18n({ 'zh-TW': {}, en: {} }, 'zh-TW');
      ctx.t = () => 'alpha beta';
      const drawRows = () => {
        log.length = 0;
        if (kind === 'devroom') bubble(g, [{ text: ctx.t() }], 100, 100, 2, { maxW: 140 });
        else freshLies.draw(ctx, g, /** @type {any} */ ({ now: 3000, viewW: 640, camX: 10, camY: 4 }));
        return log.filter(([method]) => method === 'fillText').map(([, text]) => text);
      };
      const ready = ensurePixelFont();
      expect(drawRows()).toEqual(['alpha beta']);
      const firstMeasures = measureText.mock.calls.length;
      expect(firstMeasures).toBeGreaterThan(0);
      charWidth = 34;
      expect(drawRows()).toEqual(['alpha beta']);
      expect(measureText).toHaveBeenCalledTimes(firstMeasures);
      finishLoading();
      await ready;
      expect(drawRows()).toEqual(['alpha', 'beta']);
      charWidth = 20;
      fonts.dispatchEvent(new Event('loadingdone'));
      expect(drawRows()).toEqual(['alpha beta']);
      charWidth = 34;
      i18n.setLang('en');
      expect(drawRows()).toEqual(['alpha', 'beta']);
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });

  it('吃掉的動畫：真相縮小飛向小龍；減少動態效果時直接淡出', () => {
    const run = (/** @type {boolean} */ reduced) => {
      lies.onStart(ctxOf());
      const ctx = ctxOf({ reduced, player: [100, 200] });
      lies.onInteract(ctx, snack({ ...truth, sprite: 'item-truth' }), { now: 5000 });
      lies.onInteract(ctx, snack(lie), { now: 5100 });
      return [5000, 5200, 5500].map((now) => digest(draw(ctx, now)));
    };
    expect({ moving: run(false), reduced: run(true) }).toMatchInlineSnapshot(`
      {
        "moving": [
          "45 741d10cd84fc485a",
          "41 5ae83d6e536b871a",
          "37 3a7202f8b3de4268",
        ],
        "reduced": [
          "45 741d10cd84fc485a",
          "45 4a749ab56f037928",
          "45 ecfaa583feabd0de",
        ],
      }
    `);
  });
});
