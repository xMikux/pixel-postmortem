// @ts-check
// 特效模組產生的 DOM：設定面板的特效那一段、拿到卡時疊在面板上的星星畫布。
// 用一個會記下所有屬性、屬性值（attribute）、data-*、事件監聽的假 DOM，把畫出來的樹整棵轉成文字比對；
// 中文與英文各比一次，點按鈕之後再比一次。假 DOM 跟 music-dom.test.js 的一樣。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFxFeature } from '../../public/js/game/features/fx.js';
import { createI18n } from '../../public/js/engine/i18n.js';
import { content, dicts } from '../helpers/content.js';

import { fakeDocument } from '../helpers/dom-tree.js';

afterEach(() => { vi.unstubAllGlobals(); });

describe('設定面板：特效那一段', () => {
  /** @param {string} lang @param {boolean} [reduced] */
  const open = (lang, reduced = false) => {
    const doc = fakeDocument();
    vi.stubGlobal('document', doc);
    const i18n = createI18n(dicts, lang);
    const store = { ext: /** @type {Record<string, any>} */ ({}) };
    /** @type {any[]} */
    const tracked = [];
    const ctx = /** @type {any} */ ({
      t: i18n.t, reducedFlag: reduced, reduced() { return this.reducedFlag; },
      featureData: (/** @type {string} */ id) => store.ext[id],
      setFeatureData: (/** @type {string} */ id, /** @type {any} */ value) => { store.ext = { ...store.ext, [id]: value }; },
      track: (/** @type {string} */ name, /** @type {any} */ data) => { tracked.push([name, data]); },
    });
    const f = createFxFeature();
    const before = { sections: [{ id: 'other' }], footer: [], focus: null };
    const panel = /** @type {any} */ (f.hooks.settings?.(ctx, /** @type {any} */ (before)));
    const section = panel.sections.at(-1);
    return { f, ctx, store, tracked, panel, section, before };
  };
  /** @param {any} section @param {string} choice */
  const button = (section, choice) => section.querySelector(`[data-fx="${choice}"]`);

  /** @param {any} section */
  const selected = (section) => section.querySelectorAll('[role="radio"][aria-checked="true"]').map((/** @type {any} */ n) => n.dataset.fx).join(',');

  it('中文：自動、四個等級；焦點放在選中的那顆', () => {
    const { panel, section, before, ctx } = open('zh-TW');
    expect(panel.sections[0]).toBe(before.sections[0]);
    expect(panel.focus).toBe(button(section, 'auto'));
    const group = section.querySelector('[role="radiogroup"]');
    expect(group.getAttribute('aria-labelledby')).toBe('menu-fx-label');
    expect(section.querySelector('#menu-fx-label').textContent).toBe(ctx.t('fx.label'));
    expect(group.querySelectorAll('[role="radio"]').map((/** @type {any} */ b) => b.dataset.fx)).toEqual(['auto', 'off', 'low', 'std', 'high']);
    expect(selected(section)).toBe('auto');
    expect(section.querySelector('.menu-note').getAttribute('aria-live')).toBe('polite');
  });

  it('英文', () => {
    const { section, ctx } = open('en');
    expect(section.querySelector('#menu-fx-label').textContent).toBe(ctx.t('fx.label'));
    expect(button(section, 'auto').textContent).toBe(ctx.t('fx.choice.auto'));
    expect(button(section, 'off').textContent).toBe(ctx.t('fx.choice.off'));
  });

  it('按一個等級：存檔、記事件、勾選與說明跟著變；減少動態效果時說明換掉', () => {
    const { section, store, tracked, ctx, f } = open('zh-TW');
    button(section, 'low').fire('click');
    expect(store.ext.fx).toBeDefined();
    expect(tracked).toEqual([['settings_changed', { setting: 'effects', value: 'low' }]]);
    expect(f.state.choice).toBe('low');
    expect(selected(section)).toBe('low');
    expect(section.querySelector('.menu-note').textContent).toBe(ctx.t('fx.note.low'));
    ctx.reducedFlag = true;
    button(section, 'std').fire('click');
    expect(selected(section)).toBe('std');
    expect(section.querySelector('.menu-note').textContent).toBe(ctx.t('fx.noteReduced'));
    button(section, 'off').fire('click');
    expect(selected(section)).toBe('off');
    expect(section.querySelector('.menu-note').textContent).toBe(ctx.t('fx.note.off'));
  });

  it('面板已經有焦點目標時不搶', () => {
    const doc = fakeDocument();
    vi.stubGlobal('document', doc);
    const i18n = createI18n(dicts, 'zh-TW');
    const f = createFxFeature();
    const focus = { id: 'first' };
    const panel = /** @type {any} */ (f.hooks.settings?.(/** @type {any} */ ({ t: i18n.t, reduced: () => false }), /** @type {any} */ ({ sections: [], footer: [], focus })));
    expect(panel.focus).toBe(focus);
  });
});

describe('拿到卡：面板四周的星星與飛進背包', () => {
  function setup() {
    const doc = fakeDocument();
    vi.stubGlobal('document', doc);
    vi.stubGlobal('innerWidth', 800);
    vi.stubGlobal('innerHeight', 600);
    /** @type {string[]} */
    const log = [];
    const g = { clearRect: (/** @type {number[]} */ ...a) => log.push(`clearRect ${a.join(',')}`) };
    const realCreate = doc.createElement;
    doc.createElement = (tag) => {
      const node = realCreate(tag);
      if (tag === 'canvas') node.context = g;
      return node;
    };
    const sheet = doc.createElement('div');
    sheet.id = 'sheet';
    const panel = doc.createElement('div');
    panel.className = 'sheet-panel';
    panel.rect = { left: 100, top: 50, width: 300, height: 200 };
    const body = doc.createElement('div');
    body.id = 'sheet-body';
    panel.append(body);
    sheet.append(panel);
    const bag = doc.createElement('button');
    bag.id = 'bag-btn';
    bag.rect = { left: 700, top: 540, width: 40, height: 40 };
    doc.body.append(sheet, bag);
    const showCard = (/** @type {string} */ id) => {
      const card = doc.createElement('div');
      card.className = 'ev-card';
      card.dataset.card = id;
      body.replaceChildren(card);
    };
    const f = createFxFeature();
    const ctx = /** @type {any} */ ({
      content, world: content.world, sprites: null, t: (/** @type {string} */ k) => k, reduced: () => false,
      featureData: () => undefined, setFeatureData() {}, replaying: () => false,
      game: { sceneId: 'lobby', scene: content.scenes.lobby, player: { pos: [200, 292], moving: false }, visual: { particles: [] }, replay: null, doorOpen: () => true },
      visible: [], sheet: { kind: null, isOpen: false }, dialog: { open: false },
      canvas: { style: {} }, layout: { scale: 3 }, view: () => ({ camX: 0, camY: 0, viewW: 640, viewH: 360 }),
    });
    f.hooks.init(ctx);
    const engine = /** @type {any} */ (f.state.engine);
    const real = { cardShine: engine.cardShine, cardFly: engine.cardFly };
    engine.cardShine = (/** @type {any} */ rect, /** @type {number} */ unit) => {
      log.push(`cardShine ${JSON.stringify(rect)} ${unit}`);
      real.cardShine(rect, unit);
    };
    engine.cardFly = (/** @type {number[]} */ from, /** @type {number[]} */ to, /** @type {number} */ unit) => {
      log.push(`cardFly ${from} → ${to} ${unit}`);
      real.cardFly(from, to, unit);
    };
    engine.drawTop = (/** @type {any} */ gg, /** @type {number} */ dpr, /** @type {number} */ unit) => {
      log.push(`drawTop ${gg === g ? 'g' : '?'} ${dpr} ${unit} tops=${engine.state.tops.length}`);
    };
    engine.drawScreen = () => {};
    let now = 1000;
    const frame = (/** @type {string} */ label) => {
      log.push(`-- ${label}`);
      now += 16;
      f.hooks.drawOverlay?.(ctx, /** @type {any} */ ({}), { now });
    };
    return { doc, ctx, f, log, engine, frame, showCard, bag };
  }

  it('打開、換一張、收下、回標題：星星、飛進背包、上層畫布的大小與清除', () => {
    const { doc, ctx, f, log, engine, frame, showCard, bag } = setup();
    const query = vi.spyOn(doc, 'querySelector');
    frame('沒有面板');
    ctx.sheet.kind = 'card';
    showCard('ev-a');
    frame('第一張');
    frame('同一張');
    showCard('ev-b');
    frame('換一張');
    ctx.sheet.kind = null;
    frame('收下');
    frame('收下之後');
    const size = () => {
      const top = doc.getElementById('fx-top');
      log.push(`top ${top.width}x${top.height}`);
    };
    engine.state.tops.length = 0;
    frame('星星都沒了');
    size(); // 縮成 0×0：等於清空，也釋放記憶體
    frame('再一幀');
    bag.rect = { left: 0, top: 0, width: 0, height: 0 };
    ctx.sheet.kind = 'card';
    showCard('ev-c');
    frame('背包按鈕看不到');
    size(); // 又有星星：照視窗大小設回來
    ctx.sheet.kind = null;
    frame('收下（背包看不到不飛）');
    log.push('-- 回標題');
    f.hooks.onStop?.(ctx);
    const top = doc.getElementById('fx-top');
    expect(doc.body.children.filter((/** @type {any} */ c) => c.id === 'fx-top')).toHaveLength(1);
    expect(query.mock.calls).toEqual([['#sheet .sheet-panel']]);
    const effects = (/** @type {string} */ label) => {
      const index = log.indexOf(`-- ${label}`);
      const rows = log.slice(index + 1);
      const end = rows.findIndex((line) => line.startsWith('-- '));
      return end < 0 ? rows : rows.slice(0, end);
    };
    expect(effects('沒有面板')).toEqual([]);
    expect(effects('第一張')).toContain('cardShine {"left":100,"top":50,"width":300,"height":200} 3');
    expect(effects('同一張').map((line) => line.split(' ')[0])).toEqual(['clearRect', 'drawTop']);
    expect(effects('換一張').map((line) => line.split(' ')[0])).toEqual(['cardFly', 'cardShine', 'clearRect', 'drawTop']);
    expect(effects('收下')).toContain('cardFly 250,150 → 720,560 3');
    expect(effects('收下之後')).toContain('clearRect 0,0,800,600');
    expect(effects('星星都沒了')).toEqual(['top 0x0']);
    expect(effects('再一幀')).toEqual([]);
    expect(effects('背包按鈕看不到')).toContain('top 800x600');
    expect(effects('收下（背包看不到不飛）').some((line) => line.startsWith('cardFly'))).toBe(false);
    expect([top.width, top.height, top.getAttribute('aria-hidden')]).toEqual([0, 0, 'true']);
  });

  it('沒有 DOM 時什麼都不做', () => {
    const f = createFxFeature();
    const ctx = /** @type {any} */ ({
      content, world: content.world, sprites: null, reduced: () => false, featureData: () => undefined, setFeatureData() {},
      sheet: { kind: 'card' }, canvas: { style: {} }, layout: { scale: 2 },
    });
    f.hooks.init(ctx);
    expect(() => f.hooks.drawOverlay?.(ctx, /** @type {any} */ ({}), { now: 0 })).not.toThrow();
  });
});
