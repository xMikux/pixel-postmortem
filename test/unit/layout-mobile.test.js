// 版面與裝置：筆電縮放、設定面板的說明句、後巷與底邊出口的名牌、浮字躲開名牌、
// 手機直式第一次進大廳的操作提示、手機直式重播 HUD 縮成一行。
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { FLOAT_HEAD_GAP, LAPTOP_MIN_RAW, fillScale, floatGap, floatLift, headStackBox, layoutFor, overlayInsets } from '../../public/js/engine/render.js';
import { createHud } from '../../public/js/ui/hud.js';
import { extraNoteKey, fillWholeNow } from '../../public/js/game/features/display.js';
import mobilehints, { HINT_KEY, HINT_SCENE, REPLAY_CLASS, isPhonePortrait, shouldShowHint } from '../../public/js/game/features/mobilehints.js';
import features from '../../public/js/game/features/index.js';
import { validateFeatures, sortFeatures } from '../../public/js/game/registry.js';
import { content, dicts, readJson } from '../helpers/content.js';
import { fakeCanvas as sharedFakeCanvas } from '../helpers/fake-canvas.js';
import { FakeElement } from '../helpers/ui-page.js';

// 手機與桌機的判斷（dom.js 的 coarse）在 node 裡換成可以切的旗標
const touch = vi.hoisted(() => ({ coarse: false }));
vi.mock('../../public/js/engine/dom.js', async (orig) => ({ ...(await orig()), coarse: () => touch.coarse }));

const world = { w: 640, h: 360 };
const DESK = { touch: false, dpr: 1 };

describe('非觸控的筆電也整個場景（小數倍率）', () => {
  it('1366×657、1280×650（瀏覽器內容區）：1.75 倍、整個場景、不用鏡頭', () => {
    for (const [w, h] of [[1366, 657], [1280, 650]]) {
      const l = layoutFor(w, h, world, DESK);
      expect(l).toMatchObject({ whole: true, scale: 1.75, viewW: 640, viewH: 360, width: 1120, height: 630 });
      expect(l.width).toBeLessThanOrEqual(w);
      expect(l.height).toBeLessThanOrEqual(h);
    }
  });

  it('dpr 2 的筆電：倍率捨到 1/8，一樣整個場景', () => {
    const l = layoutFor(1366, 657, world, { touch: false, dpr: 2 });
    expect(l.whole).toBe(true);
    expect(l.scale).toBe(1.75); // raw 1.825 → floor(1.825 × 8) / 8 = 1.75
    expect(layoutFor(1280, 700, world, { touch: false, dpr: 2 }).scale).toBe(1.875);
  });

  it('fit ≥ 2 的大螢幕跟原本的填滿模式一樣；1440×760 是 2 倍、1915×950 是 2.5 倍', () => {
    expect(layoutFor(1440, 760, world, DESK)).toMatchObject({ whole: true, scale: 2 });
    expect(layoutFor(1915, 950, world, DESK)).toMatchObject({ whole: true, scale: 2.5 });
    expect(layoutFor(1915, 950, world, DESK)).toEqual(layoutFor(1915, 950, world, { dpr: 1 }));
  });

  it('門檻：raw < LAPTOP_MIN_RAW、直式、觸控、像素完美都照舊（scale 2、鏡頭跟著角色）', () => {
    expect(LAPTOP_MIN_RAW).toBe(1.5);
    expect(layoutFor(960, 540, world, DESK)).toMatchObject({ whole: true, scale: 1.5 }); // 剛好 1.5
    expect(layoutFor(950, 530, world, DESK)).toMatchObject({ whole: false, scale: 2 }); // raw 1.47
    expect(layoutFor(1000, 1200, world, DESK)).toMatchObject({ whole: false, scale: 2 }); // 直式
    const old = layoutFor(1366, 657, world, { dpr: 1 }); // 觸控（預設）
    expect(old).toMatchObject({ whole: false, scale: 2 });
    expect(old.viewH).toBeCloseTo(266.5);
    expect(layoutFor(1366, 657, world, { touch: false, dpr: 1, pixelPerfect: true })).toEqual(old);
  });

  it('手機不變：390×844、844×390 不管 touch 是什麼都一樣', () => {
    for (const [w, h] of [[390, 844], [844, 390], [667, 375]]) {
      expect(layoutFor(w, h, world, DESK)).toEqual(layoutFor(w, h, world, { dpr: 1 }));
    }
  });

  it('fillScale 的下限可以指定；預設 2 跟原本的填滿模式一樣', () => {
    expect(fillScale(1.83, 1)).toBe(2);
    expect(fillScale(1.83, 1, 1.5)).toBe(1.75);
    expect(fillScale(1.52, 1, 1.5)).toBe(1.5);
  });

  it('1.75 倍時兩條列蓋住的世界像素（標籤躲開用）', () => {
    const ins = overlayInsets(layoutFor(1366, 657, world, DESK));
    expect(ins.top).toBeCloseTo(60 / 1.75);
    expect(ins.bottom).toBeCloseTo(64 / 1.75);
  });

  it('hud.js 的 resize 照裝置（coarse）決定：非觸控的筆電整個場景、觸控的不是', () => {
    const app = { style: { setProperty() {} }, classList: { toggle() {} } };
    const saved = { document: globalThis.document, innerWidth: globalThis.innerWidth, innerHeight: globalThis.innerHeight };
    globalThis.document = /** @type {any} */ ({ getElementById: () => app });
    globalThis.innerWidth = 1366;
    globalThis.innerHeight = 657;
    try {
      const resizeOn = (coarse) => {
        touch.coarse = coarse;
        const ctx = { world, canvas: { style: {}, width: 0, height: 0 }, pixelPerfect: false, layout: null };
        createHud(/** @type {any} */ (ctx)).resize();
        return ctx.layout;
      };
      expect(resizeOn(false).whole).toBe(true);
      expect(resizeOn(false).scale).toBe(1.75);
      expect(resizeOn(true).whole).toBe(false);
    } finally {
      touch.coarse = false;
      for (const [k, v] of Object.entries(saved)) globalThis[k] = v;
    }
  });
});

describe('後巷底邊兩扇門的名牌', () => {
  const scene = readJson('content/rooms/interlude/scene.json');
  const doors = ['door-proddb', 'door-octgate'].map((id) => scene.objects.find((o) => o.id === id));
  // 標籤的世界座標：中心 x＋dx、上緣 y＋2＋dy；字 8 px、左右各 2 px、上下各 1.5 px（render.js 的 tagBox，2 倍時）
  const box = (o, text) => {
    const [dx, dy] = o.labelOffset ?? [0, 0];
    const w = [...text].reduce((n, c) => n + (c.charCodeAt(0) < 0x2e80 ? 5 : 8), 0) + 4; // 英數約 4 px，估大一點
    return { x: o.x + dx - w / 2, y: o.y + 2 + dy, w, h: 11 };
  };
  const zh = dicts['zh-TW'];
  const en = dicts.en;
  const text = (d, key) => key.split('.').reduce((a, k) => a?.[k], d);

  it('兩扇門都有 labelOffset，名牌在箭頭（y − 20）上方、在動作列（1.75 倍時也算）上方', () => {
    const maxY = 360 - 64 / 1.75; // 最小的整個場景倍率
    for (const o of doors) {
      expect(Array.isArray(o.labelOffset)).toBe(true);
      const b = box(o, text(zh, o.label));
      expect(b.y + b.h).toBeLessThanOrEqual(o.y - 20 - 3); // 箭頭上緣（4 px 高、外框 1 px）
      expect(b.y + b.h).toBeLessThanOrEqual(maxY);
    }
  });

  it('兩個名牌不重疊（中英；上下錯開）', () => {
    for (const d of [zh, en]) {
      const [a, b] = doors.map((o) => box(o, text(d, o.label)));
      const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
      expect(apart).toBe(true);
    }
  });

  it('門本身沒有搬（點選位置不變）', () => {
    expect(doors.map((o) => [o.x, o.y])).toEqual([[284, 336], [356, 336]]);
  });
});

describe('浮字躲開角色頭上的名牌與表情泡泡', () => {
  const { g: fakeCanvas } = sharedFakeCanvas({ font: '', measure: (t) => [...t].length * 14 });

  it('headStackBox：上緣＝名牌、碎念、泡泡最上面，下緣＝腳底，寬取最寬的', () => {
    const s = 2;
    const tagH = 14 + 3 * 2; // tagPx round(7×2)=14、padY 3
    const plain = headStackBox(fakeCanvas, {}, { cx: 100, top: 200, feet: 260, cw: 32, s });
    expect(plain).toEqual({ x: 68, y: 200, w: 64, h: 60 });
    const named = headStackBox(fakeCanvas, { name: '嗶嗶' }, { cx: 100, top: 200, feet: 260, cw: 32, s });
    expect(named.y).toBe(200 - tagH);
    const bubbled = headStackBox(fakeCanvas, { name: '嗶嗶' }, { cx: 100, top: 200, feet: 260, cw: 32, s, bubble: { sw: 16, sh: 16 } });
    expect(bubbled.y).toBe(200 - tagH - 32);
    const longName = headStackBox(fakeCanvas, { name: 'abcdefghij' }, { cx: 100, top: 200, feet: 260, cw: 32, s });
    expect(longName.w).toBe(10 * 14 + 8); // 字寬＋左右 padX 4
  });

  it('floatLift：跟頭上那疊左右重疊的浮字推到它上緣再往上 gap；不重疊、在腳底下面的不動', () => {
    const avoid = { x: 80, y: 150, w: 40, h: 110 };
    const gap = 12;
    const over = { x: 60, y: 140, w: 100, h: 20 };
    const aside = { x: 200, y: 140, w: 60, h: 20 };
    const below = { x: 60, y: 300, w: 100, h: 20 };
    const dy = floatLift([over, aside, below], avoid, gap);
    expect(dy).toBe(140 + 20 - (150 - gap));
    expect(over.y - dy + over.h).toBe(avoid.y - gap);
    expect([over.lifted, aside.lifted, below.lifted]).toEqual([true, false, false]);
  });

  it('疊好的兩行浮字一起推，行距不變', () => {
    const avoid = { x: 80, y: 150, w: 40, h: 110 };
    const a = { x: 60, y: 140, w: 100, h: 20 };
    const b = { x: 60, y: 114, w: 100, h: 20 }; // 疊在上面那一行
    const dy = floatLift([a, b], avoid, 12);
    expect((a.y - dy) - (b.y - dy)).toBe(26);
    expect(a.y - dy + a.h).toBe(138);
  });

  it('已經夠高的浮字不推', () => {
    expect(floatLift([{ x: 60, y: 50, w: 100, h: 20 }], { x: 80, y: 150, w: 40, h: 110 }, 12)).toBe(0);
  });

  it('間距：2 倍時 12 px（FLOAT_HEAD_GAP 世界 px × 倍率，至少 12）', () => {
    expect(FLOAT_HEAD_GAP * 2).toBe(12);
    expect(floatGap(2)).toBe(12);
    expect(floatGap(1)).toBe(12); // 倍率小時至少 12
    expect(floatGap(4)).toBe(24);
  });
});

/** 假的 ctx：存檔 ext、toast、狀態旗標。 */
function fakeCtx({ ext = {}, sceneId = 'lobby', layout = { whole: false, compact: false } } = {}) {
  let save = { ext: { ...ext } };
  return {
    layout,
    game: { sceneId, replay: null },
    dialog: { open: false },
    sheet: { isOpen: false },
    busy: false,
    t: (k) => `T(${k})`,
    showToast: vi.fn(),
    featureData: (id) => save.ext?.[id],
    setFeatureData: (id, value) => { save = { ...save, ext: { ...save.ext, [id]: value } }; },
    getSave: () => save,
  };
}

describe('手機直式第一次進大廳的操作提示', () => {
  it('isPhonePortrait：觸控＋鏡頭模式＋不是橫放＋高 > 寬', () => {
    const cam = { whole: false, compact: false };
    expect(isPhonePortrait(cam, true, 390, 844)).toBe(true);
    expect(isPhonePortrait(cam, false, 390, 844)).toBe(false);
    expect(isPhonePortrait({ whole: false, compact: true }, true, 844, 390)).toBe(false);
    expect(isPhonePortrait({ whole: true, compact: false }, true, 1366, 1024)).toBe(false);
    expect(isPhonePortrait(cam, true, 900, 600)).toBe(false);
    expect(isPhonePortrait(null, true, 390, 844)).toBe(false);
  });

  it('shouldShowHint：只在大廳、還沒跳過、沒有對話或面板擋著', () => {
    const base = { pending: true, shown: false, portrait: true, sceneId: HINT_SCENE, blocked: false };
    expect(shouldShowHint(base)).toBe(true);
    expect(shouldShowHint({ ...base, shown: true })).toBe(false);
    expect(shouldShowHint({ ...base, portrait: false })).toBe(false);
    expect(shouldShowHint({ ...base, sceneId: 'services' })).toBe(false);
    expect(shouldShowHint({ ...base, blocked: true })).toBe(false);
    expect(shouldShowHint({ ...base, pending: false })).toBe(false);
  });

  it('提示的字沿用 ui.hintTouch，中英都有', () => {
    expect(HINT_KEY).toBe('ui.hintTouch');
    expect(dicts['zh-TW'].ui.hintTouch).toBe('點地板走路，點東西調查');
    expect(dicts.en.ui.hintTouch).toMatch(/^Tap the floor to walk/);
  });

  it('模組：直式手機進大廳 → 對話關掉才跳一次、記旗標；之後不再跳；桌機不跳', () => {
    vi.stubGlobal('innerWidth', 390);
    vi.stubGlobal('innerHeight', 844);
    touch.coarse = true;
    const ctx = fakeCtx();
    mobilehints.onStart(ctx);
    mobilehints.onEnterScene(ctx, { sceneId: 'lobby', reason: 'start' });
    ctx.dialog.open = true;
    mobilehints.tick(ctx);
    expect(ctx.showToast).not.toHaveBeenCalled();
    ctx.dialog.open = false;
    mobilehints.tick(ctx);
    expect(ctx.showToast).toHaveBeenCalledTimes(1);
    expect(ctx.showToast).toHaveBeenCalledWith('T(ui.hintTouch)');
    expect(ctx.featureData('mobilehints')).toEqual({ touchHint: true });
    mobilehints.tick(ctx);
    mobilehints.onEnterScene(ctx, { sceneId: 'lobby', reason: 'travel' });
    mobilehints.tick(ctx);
    expect(ctx.showToast).toHaveBeenCalledTimes(1);

    touch.coarse = false; // 桌機
    const desk = fakeCtx();
    mobilehints.onStart(desk);
    mobilehints.onEnterScene(desk, { sceneId: 'lobby', reason: 'start' });
    mobilehints.tick(desk);
    expect(desk.showToast).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('模組：在別的場景進遊戲不跳；重播中不跳', () => {
    vi.stubGlobal('innerWidth', 390);
    vi.stubGlobal('innerHeight', 844);
    touch.coarse = true;
    const ctx = fakeCtx({ sceneId: 'services' });
    mobilehints.onStart(ctx);
    mobilehints.onEnterScene(ctx, { sceneId: 'services', reason: 'start' });
    mobilehints.tick(ctx);
    expect(ctx.showToast).not.toHaveBeenCalled();
    const rp = fakeCtx();
    rp.game.replay = {};
    mobilehints.onStart(rp);
    mobilehints.onEnterScene(rp, { sceneId: 'lobby', reason: 'travel' });
    mobilehints.tick(rp);
    expect(rp.showToast).not.toHaveBeenCalled();
    touch.coarse = false;
    vi.unstubAllGlobals();
  });

  it('模組：已經記過旗標就不排提示；離開大廳就取消', () => {
    const ctx = fakeCtx({ ext: { mobilehints: { touchHint: true } } });
    mobilehints.onStart(ctx);
    mobilehints.onEnterScene(ctx, { sceneId: 'lobby', reason: 'travel' });
    mobilehints.tick(ctx);
    expect(ctx.showToast).not.toHaveBeenCalled();
  });
});

describe('手機直式重播 HUD 縮成一行', () => {
  const css = readFileSync(new URL('../../public/css/mobilehints.css', import.meta.url), 'utf8');

  it('CSS 只管手機直式（不是 is-whole、不是 is-compact），藏目標與標籤、動作列換成目標', () => {
    const scope = `#app.${REPLAY_CLASS}:not(.is-whole):not(.is-compact)`;
    expect(css).toContain(`${scope} #replay-hud:not([hidden])`);
    expect(css).toContain(`${scope} #replay-hud .hud-row { display: contents; }`);
    expect(css).toMatch(new RegExp(`${scope.replace(/[.()]/g, '\\$&')} #hud-goal \\{ display: none; \\}`));
    expect(css).toContain(`${scope} #dock-focus { display: none; }`);
    expect(css).toContain(`${scope} #dock-goal {`);
    expect(css).toMatch(/^#dock-goal \{ display: none; \}/m);
    expect(css).not.toMatch(/#hud-quit \{[^}]*display: none/); // 離開重播的按鈕一定要留著
  });

  it('重播中同步目標，結束時清掉 HUD，閒置幀不查 DOM', () => {
    const ctx = fakeCtx({ sceneId: 'cluster' });
    const nodes = Object.fromEntries(['app', 'replay-hud', 'hud-goal', 'dock-goal'].map((id) => [id, new FakeElement()]));
    const getElementById = vi.fn((id) => nodes[id]);
    vi.stubGlobal('document', { getElementById });
    try {
      mobilehints.onStart(ctx);
      mobilehints.drawOverlay(ctx);
      expect(getElementById).not.toHaveBeenCalled();
      ctx.game.replay = {};
      nodes['hud-goal'].textContent = '搜尋節點';
      mobilehints.drawOverlay(ctx);
      expect(nodes.app.classList.contains(REPLAY_CLASS)).toBe(true);
      expect(nodes['dock-goal'].textContent).toBe('搜尋節點');
      ctx.game.replay = null;
      mobilehints.onEnterScene(ctx, { sceneId: 'cluster', reason: 'replay-end' });
      expect(nodes.app.classList.contains(REPLAY_CLASS)).toBe(false);
      expect(nodes['dock-goal'].textContent).toBe('');
      getElementById.mockClear();
      mobilehints.drawOverlay(ctx);
      expect(getElementById).not.toHaveBeenCalled();
    } finally {
      mobilehints.onStop(ctx);
      vi.unstubAllGlobals();
    }
  });

  it('模組排在 replay 後面（drawOverlay 抄 replay 剛寫好的目標）、doors 仍是最後一個', () => {
    const ids = sortFeatures(features).map((f) => f.id); // 實際的呼叫順序（模組宣告的 order）
    expect(ids.indexOf('mobilehints')).toBeGreaterThan(ids.indexOf('replay'));
    expect(ids.at(-1)).toBe('doors');
  });

  it('掛鉤名字都對（validateFeatures 用的那套）', () => {
    expect(validateFeatures([mobilehints])).toEqual([]); // 原本寫死允許的欄位清單；模組多了 order 宣告
    expect(Object.keys(mobilehints).filter((k) => typeof mobilehints[k] === 'function').sort())
      .toEqual(['drawOverlay', 'init', 'onEnterScene', 'onLeaveScene', 'onStart', 'onStop', 'tick']);
    expect(content.scenes[HINT_SCENE]).toBeTruthy();
  });
});

const text = (d, key) => key.split('.').reduce((a, k) => a?.[k], d);

describe('設定面板的說明句（display.js）', () => {
  it('填滿模式不會整個場景（手機、很小的視窗）→「這個設定暫時沒有作用」', () => {
    expect(extraNoteKey({ on: false, fillWhole: false, nowWhole: false })).toBe('display.note.small');
    expect(extraNoteKey({ on: true, fillWhole: false, nowWhole: false })).toBe('display.note.small');
  });

  it('筆電開著像素完美（現在是鏡頭模式、填滿會整個場景）→ 說關掉就能看到整個場景，不說「沒有作用」', () => {
    expect(extraNoteKey({ on: true, fillWhole: true, nowWhole: false })).toBe('display.note.camera');
  });

  it('整個場景的時候不多加一句', () => {
    expect(extraNoteKey({ on: false, fillWhole: true, nowWhole: true })).toBe('');
    expect(extraNoteKey({ on: true, fillWhole: true, nowWhole: true })).toBe('');
  });

  it('跟 layoutFor 對起來：1366×657 非觸控、像素完美開著 → camera；390×844 → small；1280×720 → 不加', () => {
    const key = (w, h, on, touch) => extraNoteKey({
      on,
      fillWhole: layoutFor(w, h, world, { pixelPerfect: false, touch, dpr: 1 }).whole,
      nowWhole: layoutFor(w, h, world, { pixelPerfect: on, touch, dpr: 1 }).whole,
    });
    expect(key(1366, 657, true, false)).toBe('display.note.camera');
    expect(key(1366, 657, false, false)).toBe('');
    expect(key(1366, 657, true, true)).toBe('display.note.small'); // 觸控（平板橫放）
    expect(key(390, 844, false, true)).toBe('display.note.small');
    expect(key(1280, 720, true, false)).toBe('');
  });

  it('display.js 看視窗＋裝置（填滿模式）算，不看目前的 ctx.layout', () => {
    const saved = { innerWidth: globalThis.innerWidth, innerHeight: globalThis.innerHeight };
    globalThis.innerWidth = 1366;
    globalThis.innerHeight = 657;
    try {
      const ctx = /** @type {any} */ ({ world, layout: { whole: false } }); // 目前是鏡頭模式（像素完美開著），填滿卻會整個場景
      touch.coarse = false;
      expect(fillWholeNow(ctx)).toBe(true);
      touch.coarse = true; // 觸控裝置：填滿也是鏡頭模式
      expect(fillWholeNow(ctx)).toBe(false);
    } finally {
      touch.coarse = false;
      for (const [k, v] of Object.entries(saved)) globalThis[k] = v;
    }
  });

  it('新的一句中英都有，英文不用 he／she', () => {
    const zh = text(dicts['zh-TW'], 'display.note.camera');
    const en = text(dicts.en, 'display.note.camera');
    expect(zh).toMatch(/關掉/);
    expect(en).toMatch(/Turn this off/);
    expect(en).not.toMatch(/\b(he|she|his|her)\b/i);
    expect(zh).not.toBe(text(dicts['zh-TW'], 'display.note.small'));
  });
});

describe('底邊單一出口的名牌（labelOffset）', () => {
  const DOORS = [['services', 'door-lobby', [320, 334]], ['cache', 'door-services', [318, 318]], ['causes', 'door-platformdb', [323, 322]]];
  // 標籤的世界座標框：中心 x＋dx、上緣 y＋2＋dy；字寬估大一點（中文 8、英數 5，左右 padding 4）、高 11
  const box = (o, label) => {
    const [dx, dy] = o.labelOffset ?? [0, 0];
    const w = [...label].reduce((n, c) => n + (c.charCodeAt(0) < 0x2e80 ? 5 : 8), 0) + 4;
    return { x: o.x + dx - w / 2, y: o.y + 2 + dy, w, h: 11 };
  };
  const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  for (const [sceneId, doorId, at] of DOORS) {
    const scene = readJson(`content/rooms/${sceneId}/scene.json`);
    const door = scene.objects.find((o) => o.id === doorId);

    it(`${sceneId} 的 ${doorId}：名牌在箭頭上方、1.75 倍時也在動作列上方（中英）`, () => {
      expect(door.mark).toBe('exit');
      expect(door.labelOffset).toEqual([0, -40]);
      for (const lang of ['zh-TW', 'en']) {
        const b = box(door, text(dicts[lang], door.label));
        expect(b.y + b.h).toBeLessThanOrEqual(door.y - 20 - 3); // 箭頭中心 y − 20，高 4、外框 1
        expect(b.y + b.h).toBeLessThanOrEqual(360 - 64 / 1.75);
      }
    });

    it(`${sceneId} 的 ${doorId}：名牌不壓到同場景其他標籤（中英）`, () => {
      for (const lang of ['zh-TW', 'en']) {
        const mine = box(door, text(dicts[lang], door.label));
        for (const o of scene.objects) {
          if (o.id === doorId || !o.label) continue;
          const label = text(dicts[lang], o.label);
          if (typeof label !== 'string') continue;
          expect(overlap(mine, box(o, label)), `${o.id}`).toBe(false);
        }
      }
    });

    it(`${sceneId} 的 ${doorId}：門在背景出口上`, () => {
      expect([door.x, door.y]).toEqual(at);
    });
  }
});
