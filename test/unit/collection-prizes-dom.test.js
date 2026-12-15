// @ts-check
// 圖鑑的「祭典獎品」頁（collection.js 的 renderPrizes）畫出來的 DOM：拿過的、沒拿過的、有沒有圖、點燈前後。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import { FESTIVAL_LIT_FLAG } from '../../public/js/game/festival-state.js';
import { renderPrizes } from '../../public/js/game/features/collection.js';
import { dicts } from '../helpers/content.js';
import { baseCtx } from '../helpers/fake-ctx.js';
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

const t = createI18n(dicts, 'zh-TW').t;
/** @param {any} pane */
const notes = (pane) => pane.querySelectorAll('.sheet-note').map((/** @type {any} */ n) => n.textContent);

describe('圖鑑的祭典獎品頁', () => {
  /** @param {string[]} inspected */
  const prizes = (inspected) => {
    const ctx = baseCtx({ save: { inspected, cards: [], ext: { stalls: { prizes: { gacha: ['padlock', 'oldcert'], shoot: ['dragon', 'cat'], omikuji: ['daikichi'] } } } } });
    Object.assign(ctx, { t: createI18n(dicts, 'zh-TW').t, sprites: { imageUrl: (/** @type {string} */ s) => `/sprites/${s}.png` } });
    const body = doc.createElement('div');
    renderPrizes(ctx, body);
    return body;
  };

  it('還沒點燈：多一句「點燈後才收得到」', () => {
    const pane = prizes([]);
    expect(notes(pane)).toEqual([t('collection.prizes.note'), t('festival.collectLater')]);
    expect(pane.querySelectorAll('section[data-pool]').map((/** @type {any} */ n) => n.dataset.pool)).toEqual(['gacha', 'goldfish', 'shoot', 'omikuji']);
    const gacha = pane.querySelector('[data-pool="gacha"]');
    expect(gacha.querySelector('h3').textContent).toBe(t('eggs.groupHead', { name: t('collection.cat.gacha'), n: 2, total: 8 }));
    const found = gacha.querySelector('[data-prize="padlock"].is-found');
    const image = found.querySelector('.book-detail summary img');
    expect([image.src, image.alt]).toEqual(['/sprites/gacha-padlock.png', '']);
    expect(found.querySelector('.book-detail .book-detail-text').textContent).toBe(t('prizes.gacha.padlock.quip'));
    const missing = gacha.querySelector('[data-prize="mfa"]');
    expect(missing.querySelector('strong').textContent).toBe(t('eggs.unknown'));
    expect(missing.querySelector('details')).toBeNull();
  });

  it('點過燈', () => {
    const pane = prizes(['sanctum/finale', FESTIVAL_LIT_FLAG]);
    expect(notes(pane)).toEqual([t('collection.prizes.note')]);
    expect(pane.querySelectorAll('.is-found').map((/** @type {any} */ n) => n.dataset.prize)).toEqual(['padlock', 'oldcert', 'dragon', 'cat', 'daikichi']);
    const fortune = pane.querySelector('[data-prize="daikichi"].no-art');
    expect(fortune.querySelector('img')).toBeNull();
    expect(fortune.querySelector('.book-detail summary').textContent).toBe(t('prizes.omikuji.daikichi.name'));
  });
});
