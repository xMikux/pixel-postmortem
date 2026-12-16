// @ts-check
// 水晶球製作紀錄的第三屏（devroom-making.js：模型、費用、價格來源、改版）畫出來的 DOM。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import { openMakingPanel } from '../../public/js/game/features/devroom/devroom-making.js';
import { content, dicts } from '../helpers/content.js';
import { fakeDocument } from '../helpers/dom-tree.js';

/** @type {any} */
let doc;
/** @type {any} */
let saved;
beforeEach(() => {
  saved = globalThis.document;
  doc = fakeDocument();
  globalThis.document = doc;
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('removeEventListener', () => {});
});
afterEach(() => {
  globalThis.document = saved;
  vi.unstubAllGlobals();
});

describe('製作紀錄的第三屏（模型與費用）', () => {
  /** @param {any} data @param {string} [lang] */
  const screen = (data, lang = 'zh-TW') => {
    const i18n = createI18n(dicts, lang);
    /** @type {any} */
    let panel = null;
    const ctx = /** @type {any} */ ({
      content: data, i18n, t: i18n.t, reduced: () => false,
      sheet: { showPanel: (/** @type {any} */ opts) => { panel = opts; }, dismiss() {}, kind: 'devroom-making' },
    });
    expect(openMakingPanel(ctx, { start: 2 })).toBe(true);
    const page = panel.nodes[0].querySelector('.slide-page');
    panel.onRemoved();
    return page;
  };

  it('有費用、有 PixelLab 實付、有價格來源、有改版紀錄', () => {
    const page = screen({ making: content.making, devroom: { making: content.devroom.making } });
    expect(page.querySelectorAll('.dm-models li')).toHaveLength(10);
    expect(page.querySelector('.dm-cost-row.is-estimate strong').textContent).toMatch(/^US\$/);
    expect(page.querySelector('.dm-cost-row.is-actual strong').textContent).toBe('US$12.60');
    expect(page.querySelector('.dm-cost-total strong').textContent).toBe('US$2,551');
    const sources = page.querySelectorAll('.dm-sources a');
    expect(sources.map((/** @type {any} */ a) => a.textContent)).toEqual(['Anthropic', 'OpenAI', 'Google']);
    for (const a of sources) expect([a.target, a.rel]).toEqual(['_blank', 'noopener noreferrer']);
    expect(page.querySelector('.dm-revs').textContent).toContain('11');
  });

  it('英文、沒有費用', () => {
    const page = screen({ making: content.making, devroom: { making: { ...content.devroom.making, showCost: false } } }, 'en');
    expect(page.querySelector('.dm-models.is-nocost')).not.toBeNull();
    expect(page.querySelector('.dm-models-head').getAttribute('aria-hidden')).toBe('true');
    expect(page.querySelector('.dm-model-cost')).toBeNull();
    expect(page.querySelector('.dm-cost')).toBeNull();
  });

  it('只有總費用：沒有實付、沒有價格來源、沒有改版紀錄', () => {
    const making = { ...content.making, costUsd: { all: 10 }, pricing: undefined };
    const page = screen({ making, devroom: { making: { showCost: true } } });
    expect(page.querySelector('.dm-cost-total strong').textContent).toBe('US$10.00');
    expect(page.querySelector('.dm-cost-row.is-actual')).toBeNull();
    expect(page.querySelector('.dm-sources a')).toBeNull();
    expect(page.querySelector('.dm-revs')).toBeNull();
  });

  it('什麼都沒有：只有一句說明', () => {
    const page = screen({ making: { version: 1 }, devroom: { making: {} } });
    expect(page.children).toHaveLength(1);
    expect(page.firstElementChild.classList.contains('sheet-note')).toBe(true);
  });
});
