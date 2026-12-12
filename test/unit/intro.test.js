import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  canSkip, introBackground, introFrame, introLayout, introMode, introTimeline, introView, keyAction, layerOpacity, moteAt, moteCount,
  REDUCED_HOLD, resumeScene, SHORT, shortFrame, SKIP_GRACE_MS, STAGE_H, styledSize, titleStyle, wrapText,
} from '../../public/js/game/intro.js';
import features from '../../public/js/game/features/index.js';
import { validateFeatures } from '../../public/js/game/registry.js';
import { createI18n } from '../../public/js/engine/i18n.js';
import { content, dicts } from '../helpers/content.js';

/** 俐方體 12 px 的大約寬度：半形 6、全形 12。 */
const fakeWidth = (text) => Array.from(text).reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0x2e7f ? 12 : 6), 0);
const size = (text, h = 13) => ({ w: fakeWidth(text), h });

/** 照遊戲裡的做法，用某個視窗大小與語言排一次版。 */
function layoutFor(vw, vh, lang = 'zh-TW', start = null) {
  const dict = dicts[lang];
  const view = introView(vw, vh);
  // Pixel Postmortem（範本 A）：橫式、直式都疊成兩行
  const titles = dict.intro.logo.titleStacked.split('\n');
  const max = view.W - 12;
  const layout = introLayout(view, {
    title: titles.map((line) => size(line, 9)),
    tag: size(dict.intro.logo.tag),
    subtitle: wrapText(dict.game.subtitle, max, fakeWidth).map((line) => size(line)),
    start: wrapText(start ?? dict.intro.start, max, fakeWidth).map((line) => size(line)),
  });
  return { view, layout, titles };
}

describe('播哪一版', () => {
  it('從頭開始一定播完整版；繼續只在這次開網頁第一次播短版', () => {
    expect(introMode({ fresh: true, played: false })).toBe('full');
    expect(introMode({ fresh: true, played: true })).toBe('full');
    expect(introMode({ fresh: false, played: false })).toBe('short');
    expect(introMode({ fresh: false, played: true })).toBe('none');
  });

  it('短版顯示的場景：存檔的場景；不存在或還沒解開就是起點', () => {
    expect(resumeScene(content, { scene: 'services' })).toBe('services');
    expect(resumeScene(content, { scene: 'no-such-room' })).toBe(content.start.scene);
    expect(resumeScene(content, { scene: null })).toBe(content.start.scene);
    expect(resumeScene(content, { scene: 'proddb' }, () => false)).toBe(content.start.scene);
  });

  it('開場的背景是那個場景的背景（「繼續」不再固定是大廳）', () => {
    // 房間背景在 public/assets/rooms/
    expect(introBackground(content, 'lobby')).toBe('/assets/rooms/room-lobby.png');
    expect(introBackground(content, 'defend')).toBe(`/assets/rooms/${content.scenes.defend.bg}.png`);
    expect(introBackground(content, 'plaza')).toBe('/assets/rooms/room-festival.png');
    expect(introBackground(content, 'no-such-room')).toBe(`/assets/rooms/${content.scenes[content.start.scene].bg}.png`);
    for (const [id, scene] of Object.entries(content.scenes)) {
      if (scene.bg) expect(existsSync(new URL(`../../public${introBackground(content, id)}`, import.meta.url)), id).toBe(true);
    }
  });

  it('模組排在清單裡，只接 intro、onStop、snapshot', () => {
    const intro = features.find((f) => f.id === 'intro');
    expect(intro).toBeTruthy();
    expect(validateFeatures(features)).toEqual([]);
    expect(Object.keys(intro).sort()).toEqual(['id', 'intro', 'onStop', 'snapshot']);
    // 接管型掛鉤只有第一個實作的模組會被呼叫：開場只能有一個
    expect(features.filter((f) => typeof f.intro === 'function').map((f) => f.id)).toEqual(['intro']);
  });
});

describe('跳過', () => {
  it('一開始的寬限期內不能跳過（按「開始」的那一下不算）', () => {
    expect(canSkip(0)).toBe(false);
    expect(canSkip(SKIP_GRACE_MS - 1)).toBe(false);
    expect(canSkip(SKIP_GRACE_MS)).toBe(true);
  });

  it('一般按鍵跳過；按住不放的重複攔下來不處理；組合鍵、Tab、功能鍵不攔', () => {
    expect(keyAction({ key: ' ' })).toBe('skip');
    expect(keyAction({ key: 'Enter' })).toBe('skip');
    expect(keyAction({ key: 'Escape' })).toBe('skip');
    expect(keyAction({ key: 'a' })).toBe('skip');
    expect(keyAction({ key: 'Enter', repeat: true })).toBe('ignore');
    expect(keyAction({ key: 'r', metaKey: true })).toBe('pass');
    expect(keyAction({ key: 'r', ctrlKey: true })).toBe('pass');
    expect(keyAction({ key: 'ArrowLeft', altKey: true })).toBe('pass');
    expect(keyAction({ key: 'Tab' })).toBe('pass');
    expect(keyAction({ key: 'Shift' })).toBe('pass');
    expect(keyAction({ key: 'F5' })).toBe('pass');
    expect(keyAction({ key: 'F12' })).toBe('pass');
    expect(keyAction({})).toBe('pass');
  });

  it('整層的不透明度：結束前是 1，之後淡到 0；淡出時間是 0 就直接切掉', () => {
    expect(layerOpacity(100, 1000, 400)).toBe(1);
    expect(layerOpacity(1200, 1000, 400)).toBeCloseTo(0.5);
    expect(layerOpacity(1400, 1000, 400)).toBe(0);
    expect(layerOpacity(999, 1000, 0)).toBe(1);
    expect(layerOpacity(1000, 1000, 0)).toBe(0);
  });
});

describe('版面選擇', () => {
  it('橫式與直式各用一套，倍率是整數', () => {
    expect(introView(1920, 1080)).toEqual({ variant: 'wide', px: 4, W: 480, H: 270 });
    expect(introView(1366, 768)).toMatchObject({ variant: 'wide', px: 3 });
    expect(introView(1024, 600)).toEqual({ variant: 'wide', px: 2, W: 512, H: 300 });
    expect(introView(844, 390)).toMatchObject({ variant: 'wide', px: 2 });
    expect(introView(390, 844)).toEqual({ variant: 'tall', px: 2, W: 195, H: 422 });
    expect(introView(360, 640)).toEqual({ variant: 'tall', px: 2, W: 180, H: 320 });
    expect(introView(768, 1024)).toEqual({ variant: 'tall', px: 3, W: 256, H: 342 });
    expect(introView(320, 568)).toMatchObject({ variant: 'tall', px: 2 });
  });

  it('接近正方形的視窗算橫式；畫布一定蓋滿整個視窗', () => {
    expect(introView(800, 800).variant).toBe('wide');
    expect(introView(800, 900).variant).toBe('tall');
    for (const [vw, vh] of [[1920, 1080], [1280, 720], [1024, 768], [768, 1024], [414, 896], [390, 844], [360, 640], [320, 480], [200, 200]]) {
      const view = introView(vw, vh);
      expect(view.px, `${vw}×${vh}`).toBeGreaterThanOrEqual(1);
      expect(view.W * view.px).toBeGreaterThanOrEqual(vw);
      expect(view.H * view.px).toBeGreaterThanOrEqual(vh);
    }
  });

  it('橫式、直式都把標題疊成兩行（PIXEL／POSTMORTEM），字盡量大、不超出畫面', () => {
    const wide = layoutFor(1920, 1080);
    const laptop = layoutFor(1366, 657);
    const phone = layoutFor(390, 844);
    const small = layoutFor(360, 640);
    const landscape = layoutFor(844, 390);
    for (const l of [wide, laptop, phone, small, landscape]) {
      expect(l.titles).toEqual(['PIXEL', 'POSTMORTEM']);
      expect(l.layout.title).toHaveLength(2);
      // 兩行都置中、在畫面裡
      for (const row of l.layout.title) {
        expect(row.x).toBeGreaterThanOrEqual(0);
        expect(row.x + row.w).toBeLessThanOrEqual(l.view.W);
      }
    }
    // 一個標題字在螢幕上的高度（CSS px）。POSTMORTEM 有 10 個字，手機 390 寬再大也只放得下 2 倍的 2 倍（48 px）：
    // 以前的 RPG 只有 3 個字、可以到 90。新門檻：手機至少 48，而且 POSTMORTEM 那一行至少佔寬度的 55%
    const letter = (l) => 12 * l.layout.zoom * l.view.px;
    expect(letter(phone)).toBeGreaterThanOrEqual(48);
    expect(letter(small)).toBeGreaterThanOrEqual(48);
    const fill = (l) => (l.layout.title[1].w * l.view.px) / (l.view.W * l.view.px);
    expect(fill(phone)).toBeGreaterThanOrEqual(0.55);
    expect(fill(small)).toBeGreaterThanOrEqual(0.55);
    // 桌機、筆電橫式的字比手機的字大（螢幕上的高度）
    expect(letter(wide)).toBeGreaterThan(letter(phone));
    expect(letter(laptop)).toBeGreaterThanOrEqual(36);
    // 小字在手機上是 24 CSS px（俐方體 12 px 的 2 倍），不會糊也不會太小
    expect(12 * phone.view.px).toBe(24);
  });

  const SIZES = [[1920, 1080], [1440, 900], [1366, 768], [1280, 720], [1024, 600], [1024, 768], [844, 390], [768, 1024],
    [820, 1180], [414, 896], [390, 844], [375, 667], [360, 640], [320, 568]];

  it.each(SIZES)('%i×%i：每一段都在畫面裡、由上到下不重疊、不蓋到底部的「跳過」', (vw, vh) => {
    for (const lang of ['zh-TW', 'en']) {
      const { view, layout } = layoutFor(vw, vh, lang);
      const blocks = [
        layout.tag, ...layout.title, ...layout.subtitle,
        layout.stage && { x: layout.stage.x0, y: layout.stage.ground - STAGE_H + 3, w: layout.stage.x1 - layout.stage.x0, h: STAGE_H },
        ...layout.start,
      ].filter(Boolean);
      expect(layout.stage, `${lang} 舞台列`).toBeTruthy();
      expect(layout.zoom).toBeGreaterThanOrEqual(2);
      let y = 0;
      for (const block of blocks) {
        expect(block.x, `${lang} x`).toBeGreaterThanOrEqual(0);
        expect(block.x + block.w, `${lang} 右緣`).toBeLessThanOrEqual(view.W);
        expect(block.y, `${lang} 由上到下`).toBeGreaterThanOrEqual(y);
        y = block.y + block.h;
      }
      // 底部 56 CSS px 留給「跳過」
      expect(layout.bottom * view.px, `${lang} 底`).toBeLessThanOrEqual(vh - 56 + view.px);
      expect(layout.top).toBeGreaterThanOrEqual(4);
      // 舞台上的角色與碎片：由左到右、都在舞台裡
      const xs = [layout.stage.hero, ...layout.stage.fragments];
      expect([...xs].sort((a, b) => a - b)).toEqual(xs);
      expect(xs[0] - 16).toBeGreaterThanOrEqual(0);
      expect(xs.at(-1) + 16).toBeLessThanOrEqual(view.W);
    }
  });

  it('短版的「回到〈房間〉」最長的名字也排得進手機', () => {
    for (const lang of ['zh-TW', 'en']) {
      const names = Object.keys(content.scenes).map((id) => dicts[lang].scene[id].name);
      const longest = names.sort((a, b) => fakeWidth(b) - fakeWidth(a))[0];
      const start = dicts[lang].intro.resume.replace('{room}', longest);
      const { view, layout } = layoutFor(360, 640, lang, start);
      for (const line of layout.start) {
        expect(line.x).toBeGreaterThanOrEqual(0);
        expect(line.x + line.w).toBeLessThanOrEqual(view.W);
      }
      expect(layout.bottom * view.px).toBeLessThanOrEqual(640 - 56 + view.px);
    }
  });

  it('很矮的視窗：先把大字縮小，再不行就拿掉舞台列，字一定還在', () => {
    const view = introView(700, 200);
    const layout = introLayout(view, { title: [size('POSTMORTEM', 9)], tag: size('調查檔案 2026'), subtitle: [size('一場雲端入侵的事後調查')], start: [size('調查開始')] });
    expect(layout.title).toHaveLength(1);
    expect(layout.zoom).toBeGreaterThanOrEqual(1);
    const tiny = introLayout({ variant: 'wide', px: 1, W: 300, H: 110 }, { title: [size('POSTMORTEM', 9)], tag: size('調查檔案 2026'), subtitle: [size('一場雲端入侵的事後調查')], start: [size('調查開始')] });
    expect(tiny.zoom).toBe(1);
    expect(tiny.stage).toBeNull();
    // 沒有圖（載入失敗）也不畫舞台列
    expect(introLayout(introView(1920, 1080), { title: [size('POSTMORTEM', 9)], tag: null, subtitle: [], start: [], stage: false }).stage).toBeNull();
  });

  it('大字的外框與厚度跟著倍率變；一塊字的大小含外框與厚度', () => {
    expect(titleStyle(2)).toEqual({ zoom: 2, outline: 2, depth: 3 });
    expect(titleStyle(5)).toEqual({ zoom: 5, outline: 4, depth: 6 });
    expect(styledSize(30, 9, titleStyle(5))).toEqual({ w: 158, h: 59 });
  });
});

describe('折行', () => {
  it('放得下就一行', () => {
    expect(wrapText('一場雲端入侵的事後調查', 200, fakeWidth)).toEqual(['一場雲端入侵的事後調查']);
    expect(wrapText('  ', 100, fakeWidth)).toEqual([]);
  });

  it('英文在空白處折，而且各行差不多寬', () => {
    const lines = wrapText('Picking up the pieces after a cloud breach', 168, fakeWidth);
    expect(lines).toEqual(['Picking up the pieces', 'after a cloud breach']);
    for (const line of lines) expect(fakeWidth(line)).toBeLessThanOrEqual(168);
  });

  it('中文可以在任何字之間折，不會剩一個字', () => {
    const lines = wrapText('一場雲端入侵的事後調查', 100, fakeWidth);
    expect(lines.join('')).toBe('一場雲端入侵的事後調查');
    expect(lines).toHaveLength(2);
    expect(Math.min(...lines.map((line) => line.length))).toBeGreaterThanOrEqual(5);
  });
});

describe('時間表', () => {
  it('橫式：字每 80ms 掉一個（跟原版一樣），全長 4～5 秒', () => {
    const tl = introTimeline([9]);
    expect(tl.letters.map((l) => l.at)).toEqual([450, 530, 610, 690, 770, 850, 930, 1010, 1090]);
    expect(tl.landed).toBe(1290);
    expect(tl.lands).toEqual([1290]);
    expect(tl.total).toBeGreaterThan(4000);
    expect(tl.total).toBeLessThan(5000);
  });

  it('直式：第一行掉完、落地之後第二行才開始，第二行間隔比較長', () => {
    const tl = introTimeline([5, 3]);
    const first = tl.letters.filter((l) => l.line === 0).map((l) => l.at);
    const second = tl.letters.filter((l) => l.line === 1).map((l) => l.at);
    expect(first).toEqual([450, 530, 610, 690, 770]);
    expect(second[0]).toBe(tl.lands[0]);
    expect(second[1] - second[0]).toBe(110);
    expect(tl.lands).toHaveLength(2);
    expect(tl.landed).toBe(tl.lands[1]);
  });

  it('順序固定：字落地 → 標籤 → 副標 → 影子 → 角色 → 調查開始 → 淡出', () => {
    for (const lines of [[9], [5, 3], [4], [6, 6, 6]]) {
      const tl = introTimeline(lines);
      const order = [tl.landed, tl.tag, tl.subtitle, tl.shadow, tl.hero, tl.shadow + tl.shadowMs, tl.hero + tl.heroMs, tl.start, tl.end, tl.total];
      expect([...order].sort((a, b) => a - b)).toEqual(order);
      expect(tl.total - tl.end).toBe(tl.fade);
    }
  });

  it('名字很長也不會拖：掉字這段最多約 1 秒', () => {
    const tl = introTimeline([30]);
    expect(tl.landed).toBeLessThanOrEqual(450 + 1000 + 200);
    expect(introTimeline([12, 12, 12]).landed).toBeLessThanOrEqual(450 + 1000 + 3 * 200);
  });
});

describe('每一格', () => {
  const tl = introTimeline([5, 3]);

  it('一開始什麼都還沒出現，只有背景在變暗', () => {
    const f = introFrame(200, tl);
    expect(f.drops.every((d) => d === null)).toBe(true);
    expect(f.shade).toBeGreaterThan(0);
    expect(f.shade).toBeLessThan(1);
    expect(f.tag).toBe(0);
    expect(f.subtitle).toBe(0);
    expect(f.shadow).toBeNull();
    expect(f.hero).toBeNull();
    expect(f.fragments).toEqual([null, null, null]);
    expect(f.start).toBe(false);
  });

  it('字從上面掉下來、落地彈一下；第二行掉得比較高', () => {
    const first = tl.letters[0].at;
    expect(introFrame(first, tl).drops[0]).toBe(-36);
    expect(introFrame(first + 100, tl).drops[0]).toBeLessThan(0);
    expect(introFrame(first + tl.drop + 10, tl).drops[0]).toBe(-1);
    expect(introFrame(first + tl.drop + 100, tl).drops[0]).toBe(0);
    expect(introFrame(first + 100, tl).drops[1]).toBeLessThan(introFrame(first + 100, tl).drops[0]);
    const second = tl.letters[5].at;
    expect(introFrame(second, tl).drops[5]).toBe(-44);
    expect(introFrame(second + tl.drop + 10, tl).drops[5]).toBe(-2);
  });

  it('每一行落地都震一下，最後一行震得比較大', () => {
    expect(Math.abs(introFrame(tl.lands[0] + 10, tl).shake)).toBe(1);
    expect(Math.abs(introFrame(tl.lands[1] + 10, tl).shake)).toBe(2);
    expect(introFrame(tl.lands[1] + 400, tl).shake).toBe(0);
  });

  it('影子由左跑到右，經過的位置依序掉出碎片', () => {
    const mid = introFrame(tl.shadow + tl.shadowMs / 2, tl);
    expect(mid.shadow.x).toBeGreaterThan(0.4);
    expect(mid.shadow.x).toBeLessThan(0.7);
    const shown = (t) => introFrame(t, tl).fragments.map(Boolean);
    expect(shown(tl.shadow + 100)).toEqual([false, false, false]);
    expect(shown(tl.shadow + tl.shadowMs * 0.5)).toEqual([true, false, false]);
    expect(shown(tl.shadow + tl.shadowMs * 0.62)).toEqual([true, true, false]);
    expect(shown(tl.shadow + tl.shadowMs)).toEqual([true, true, true]);
    // 碎片出現時，影子正好在它的位置
    const at = tl.shadow + tl.shadowMs * ((0.44 + 0.22) / 1.5);
    expect(introFrame(at, tl).shadow.x).toBeCloseTo(0.44, 2);
    expect(introFrame(tl.shadow + tl.shadowMs + 1, tl).shadow).toBeNull();
  });

  it('角色在影子後面走進來，到定位就停', () => {
    expect(introFrame(tl.hero - 1, tl).hero).toBeNull();
    const walking = introFrame(tl.hero + tl.heroMs / 2, tl).hero;
    expect(walking.moving).toBe(true);
    expect(walking.x).toBeGreaterThan(0);
    expect(walking.x).toBeLessThan(1);
    expect(introFrame(tl.hero + tl.heroMs + 600, tl).hero).toEqual({ x: 1, dy: 0, moving: false });
  });

  it('「調查開始」先閃幾下再停住，同時白光閃一下、光掃過大字', () => {
    expect(introFrame(tl.start - 1, tl).start).toBe(false);
    expect(introFrame(tl.start + 10, tl).start).toBe(true);
    expect(introFrame(tl.start + 170, tl).start).toBe(false);
    expect(introFrame(tl.start + tl.blinkMs, tl).start).toBe(true);
    expect(introFrame(tl.end - 1, tl).start).toBe(true);
    expect(introFrame(tl.start, tl).flash).toBeCloseTo(0.5);
    expect(introFrame(tl.start + 200, tl).flash).toBe(0);
    expect(introFrame(tl.start + tl.sweepMs / 2, tl).sweep).toBeCloseTo(0.5);
    expect(introFrame(tl.start + tl.sweepMs + 1, tl).sweep).toBeNull();
  });

  it('減少動態效果：任何時間都是最後一格，跟完整播完的最後一格內容一樣', () => {
    const still = introFrame(0, tl, { reduced: true });
    expect(introFrame(1234, tl, { reduced: true })).toEqual(still);
    expect(still.drops).toEqual(Array(8).fill(0));
    expect(still).toMatchObject({ shade: 1, shake: 0, tag: 1, subtitle: 1, shadow: null, start: true, flash: 0, sweep: null });
    expect(still.hero).toEqual({ x: 1, dy: 0, moving: false });
    expect(still.fragments).toHaveLength(3);
    expect(still.fragments.every((frag) => frag.dy === 0 && frag.bob === 0)).toBe(true);
    const last = introFrame(tl.end - 1, tl);
    expect(last.drops).toEqual(still.drops);
    expect(last.hero).toEqual(still.hero);
    expect(last.fragments.every(Boolean)).toBe(true);
    expect(last.start).toBe(true);
    expect(REDUCED_HOLD.full).toBeGreaterThan(REDUCED_HOLD.short);
  });

  it('短版：整個 logo 一起落定，1.4 秒結束；減少動態效果時直接是落定的樣子', () => {
    expect(shortFrame(0, 8).drops).toEqual(Array(8).fill(-4));
    expect(shortFrame(0, 8).start).toBe(false);
    const settled = shortFrame(SHORT.in, 8);
    expect(settled.drops).toEqual(Array(8).fill(0));
    expect(settled).toMatchObject({ shade: 1, tag: 1, subtitle: 1, start: true, shadow: null, fragments: [] });
    expect(shortFrame(0, 8, { reduced: true })).toEqual(settled);
    expect(SHORT.total).toBe(SHORT.end + SHORT.fade);
    expect(SHORT.total).toBeLessThan(introTimeline([9]).total / 2);
  });

  it('背景光點：位置只看編號與時間（每次都一樣），都在畫面附近；手機比較少', () => {
    expect(moteAt(3, 1000, 480, 270)).toEqual(moteAt(3, 1000, 480, 270));
    for (let i = 0; i < 28; i++) {
      for (const now of [0, 1500, 4000]) {
        const mote = moteAt(i, now, 480, 270);
        expect(mote.x).toBeGreaterThanOrEqual(-6);
        expect(mote.x).toBeLessThanOrEqual(486);
        expect(mote.y).toBeGreaterThanOrEqual(-5);
        expect(mote.y).toBeLessThanOrEqual(275);
        expect(mote.alpha).toBeGreaterThanOrEqual(0);
        expect(mote.alpha).toBeLessThanOrEqual(0.7);
        expect([0, 1, 2]).toContain(mote.tone);
      }
    }
    expect(moteCount(introView(390, 844))).toBeLessThan(moteCount(introView(1920, 1080)));
  });
});

describe('文字', () => {
  it('兩種語言都有 logo 的字，直式的疊字是兩行', () => {
    for (const lang of ['zh-TW', 'en']) {
      const intro = dicts[lang].intro;
      for (const key of ['title', 'titleStacked', 'tag']) expect(intro.logo[key], `${lang} ${key}`).toBeTruthy();
      for (const key of ['start', 'resume', 'skipKeys', 'skipTouch']) expect(intro[key], `${lang} ${key}`).toBeTruthy();
      expect(intro.logo.titleStacked.split('\n')).toHaveLength(2);
      expect(intro.resume).toContain('{room}');
    }
  });

  it('logo 與標題裡沒有 Zeabur', () => {
    for (const lang of ['zh-TW', 'en']) {
      const texts = [...Object.values(dicts[lang].intro.logo), dicts[lang].intro.start, dicts[lang].game.title, dicts[lang].game.subtitle];
      for (const text of texts) expect(text).not.toMatch(/zeabur/i);
    }
  });
});

// ── 播一場開場的畫面記錄 ──
// 用假的 DOM 與假的畫布把開場一幀一幀播完，記下每一幀的畫布呼叫、這一層的 DOM 與 snapshot，算成雜湊。
// 改寫 features/intro.js 或 intro-logo.js 的內部結構時，這些雜湊要完全不變。
// 假畫布的 getImageData 回傳一個由 fillText 的字決定的固定花樣，所以字塊（外框、厚度、上下兩段顏色）也會被記到。
// 真的要改畫法時，先用 e2e 截圖確認新畫面，再把下面的雜湊換成新的。

const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);

class FakeCanvasContext {
  constructor(canvas) {
    this.canvas = canvas;
    this.log = [];
    this.seed = 0;
    const record = (name) => (...args) => { this.log.push([name, ...args]); };
    for (const name of ['clearRect', 'fillRect', 'drawImage', 'save', 'restore', 'translate', 'scale']) this[name] = record(name);
    return new Proxy(this, {
      set: (obj, key, value) => {
        if (!['log', 'seed'].includes(String(key))) obj.log.push(['=', key, value]);
        obj[key] = value;
        return true;
      },
    });
  }
  measureText(text) { return { width: [...text].length * 12 * 0.6 + 0.3 }; }
  fillText(text, x, y) {
    this.log.push(['fillText', text, x, y]);
    this.seed = [...text].reduce((sum, ch) => sum + ch.codePointAt(0), 0);
  }
  /** 字的範圍內一格一格依字碼決定有沒有筆畫。 */
  getImageData(x0, y0, w, h) {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 2; y < Math.min(h, 14); y++) {
      for (let x = 2; x < w - 2; x++) if ((x * 31 + y * 17 + this.seed) % 7 < 3) data[(y * w + x) * 4 + 3] = 255;
    }
    return { data };
  }
}

class FakeNode {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.id = '';
    this.className = '';
    this.children = [];
    this.dataset = {};
    this.style = {};
    this.attrs = {};
    this.listeners = {};
    this.textContent = '';
    this.width = 300;
    this.height = 150;
    this.ctx = null;
    this.parent = null;
    this.classList = { add: (name) => { this.className = `${this.className} ${name}`.trim(); } };
  }
  append(...nodes) { for (const node of nodes) node.parent = this; this.children.push(...nodes); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  focus(opts) { introDom.focused.push([this.className, opts]); globalThis.document.activeElement = this; }
  blur() { introDom.focused.push([this.className, 'blur']); globalThis.document.activeElement = null; }
  getContext() { return (this.ctx ??= new FakeCanvasContext(this)); }
  get clientWidth() { return 0; }
  get clientHeight() { return 0; }
  /** 畫在 drawImage 裡的畫布記成「大小＋畫過什麼」。 */
  toJSON() { return { canvas: [this.width, this.height], drawn: this.ctx ? digest(this.ctx.log) : null }; }
  dump() {
    return {
      tag: this.tagName, id: this.id, cls: this.className, text: this.textContent, dataset: { ...this.dataset }, style: { ...this.style },
      attrs: { ...this.attrs }, src: this.src, alt: this.alt, type: this.type,
      size: this.tagName === 'CANVAS' ? [this.width, this.height] : undefined,
      listeners: Object.fromEntries(Object.entries(this.listeners).map(([k, v]) => [k, v.length])),
      children: this.children.map((c) => c.dump()),
    };
  }
}

const introDom = { frame: null, clock: 0, listeners: {}, focused: [], body: new FakeNode('body') };

/** 開場要用的 ctx：真的內容與字典、假的 sprites，記下 track 的事件。 */
function introCtx(reduced, tracked) {
  const i18n = createI18n(dicts, 'zh-TW');
  const frame = (name, at) => ({ img: { name, at }, sx: 0, sy: 0, sw: 16, sh: 20 });
  return {
    content, i18n, t: i18n.t, reduced: () => reduced, track: (name) => tracked.push(name),
    sprites: {
      charFrame: (kind, hue, { moving, now }) => frame(`${kind}:${hue}:${moving}`, Math.floor(now / 100)),
      frame: (name, now) => frame(name, Math.floor(now / 100)),
      has: (name) => name === 'fragment',
      oneShot: (name, _start, age) => (age < 400 ? frame(name, Math.floor(age / 100)) : null),
    },
  };
}

/**
 * 播一場開場，每 step 毫秒一幀，回傳整段的記錄。events 的 at 是從開場開始算的毫秒。
 * @param {{ fresh: boolean, save: any, w: number, h: number, reduced: boolean, step?: number, events?: { at: number, do: string }[] }} scene
 */
async function playIntro(scene) {
  const intro = features.find((f) => f.id === 'intro');
  globalThis.innerWidth = scene.w;
  globalThis.innerHeight = scene.h;
  introDom.clock = 1000;
  introDom.focused = [];
  const tracked = [];
  const ctx = introCtx(scene.reduced, tracked);
  const records = [];
  let resolvedAt = null;
  const promise = intro.intro(ctx, { fresh: scene.fresh, save: scene.save });
  promise.then(() => { resolvedAt = introDom.clock - 1000; });
  const layer = introDom.body.children[0];
  const take = (label) => {
    const canvases = layer.children.filter((c) => c.tagName === 'CANVAS');
    records.push({
      label, clock: introDom.clock - 1000, calls: canvases.map((c) => (c.ctx ? c.ctx.log.splice(0) : [])),
      dom: layer.dump(), attached: Boolean(layer.parent), snap: intro.snapshot(ctx, {}).intro, resolvedAt, tracked: [...tracked],
      focused: [...introDom.focused], win: Object.fromEntries(Object.entries(introDom.listeners).map(([k, v]) => [k, v.length])),
    });
  };
  await Promise.resolve();
  take('start');
  const events = [...(scene.events ?? [])];
  for (let n = 0; introDom.frame && n < 1000; n++) {
    introDom.clock += scene.step ?? 50;
    for (const event of events.filter((e) => e.at <= introDom.clock - 1000)) {
      events.splice(events.indexOf(event), 1);
      if (event.do === 'resize') {
        globalThis.innerWidth = scene.h;
        globalThis.innerHeight = scene.w;
        for (const fn of introDom.listeners.resize ?? []) fn();
      } else if (event.do === 'click' || event.do === 'pointerdown') {
        let stopped = false;
        for (const fn of layer.listeners[event.do] ?? []) fn({ stopPropagation() { stopped = true; } });
        records.push({ label: event.do, stopped });
      } else {
        let stopped = false;
        let prevented = false;
        const key = { key: event.do, repeat: false, ctrlKey: false, metaKey: false, altKey: false };
        for (const fn of introDom.listeners.keydown ?? []) {
          fn({ ...key, preventDefault() { prevented = true; }, stopImmediatePropagation() { stopped = true; } });
        }
        records.push({ label: `key ${event.do}`, prevented, stopped });
      }
    }
    const tick = introDom.frame;
    introDom.frame = null;
    tick(introDom.clock);
    await Promise.resolve();
    take('frame');
  }
  await promise;
  take('end');
  return records;
}

const INTRO_SCENES = {
  '短版：桌機，存檔在第一站': {
    scene: { fresh: false, save: { scene: 'services', cards: [], kind: 'detective' }, w: 1280, h: 800, reduced: false }, hash: '4f9b9f2b3f367718',
  },
  '完整版：桌機，減少動態效果（靜止的開場）': {
    scene: { fresh: true, save: null, w: 1280, h: 800, reduced: true }, hash: 'fa7737c0bca99ccf',
  },
  '完整版：直式手機，中途轉橫、按空白鍵跳過': {
    scene: { fresh: true, save: null, w: 390, h: 844, reduced: false, events: [{ at: 100, do: 'Tab' }, { at: 1200, do: 'resize' }, { at: 2600, do: ' ' }] },
    hash: 'aa1cdfb9ee56dce9',
  },
  '完整版：直式手機，減少動態效果，點一下跳過': {
    scene: { fresh: true, save: null, w: 390, h: 844, reduced: true, events: [{ at: 150, do: 'pointerdown' }, { at: 600, do: 'click' }] }, hash: '8c89d53080793b1d',
  },
  '完整版：桌機，自然播完': { scene: { fresh: true, save: null, w: 1280, h: 800, reduced: false, step: 80 }, hash: '95a1b046da6e45ba' },
};

describe('播一場開場的畫面記錄', () => {
  beforeAll(() => {
    vi.stubGlobal('document', {
      createElement: (tag) => new FakeNode(tag), body: introDom.body, activeElement: null, documentElement: null,
    });
    vi.stubGlobal('requestAnimationFrame', (fn) => { introDom.frame = fn; return 1; });
    vi.stubGlobal('cancelAnimationFrame', () => { introDom.frame = null; });
    vi.stubGlobal('addEventListener', (type, fn) => { (introDom.listeners[type] ??= []).push(fn); });
    vi.stubGlobal('removeEventListener', (type, fn) => { introDom.listeners[type] = (introDom.listeners[type] ?? []).filter((f) => f !== fn); });
    vi.spyOn(performance, 'now').mockImplementation(() => introDom.clock);
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  for (const [name, { scene, hash }] of Object.entries(INTRO_SCENES)) {
    it(name, async () => {
      const records = await playIntro(scene);
      const frames = records.filter((r) => r.label === 'frame');
      expect(frames.length).toBeGreaterThan(5);
      // 播完：這一層拆掉、監聽拆掉、交還給遊戲
      expect(records.at(-1).attached).toBe(false);
      expect(records.at(-1).snap).toBeNull();
      expect(records.at(-1).resolvedAt).not.toBeNull();
      expect(records.at(-1).win).toEqual({ keydown: 0, resize: 0 });
      expect(digest(records)).toBe(hash);
    });
  }
});
