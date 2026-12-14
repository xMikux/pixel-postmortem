// @ts-check
import { readFileSync } from 'node:fs';
import { defaultTreeAdapter, parse } from 'parse5';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import { feedbackLink } from '../../public/js/game/feedback.js';
import { renderFeedbackLink } from '../../public/js/game/feedback-link.js';
import plaza from '../../public/js/game/features/plaza.js';
import { FINALE_FLAG } from '../../public/js/game/festival-state.js';
import { emptySave } from '../../public/js/game/save.js';
import { createSheet } from '../../public/js/ui/sheet.js';
import { createTitle } from '../../public/js/ui/title.js';
import { dicts } from '../helpers/content.js';
import { fakeDocument } from '../helpers/dom-tree.js';
import { fakeCtx, shrineObj } from '../helpers/festival-ctx.js';

const forms = { 'zh-TW': '1WrbkQ', en: 'jeB0y6' };
const config = { forms, closesAt: '2027-01-31T23:59:00+08:00' };
const deadline = Date.UTC(2027, 0, 31, 15, 59);
const before = deadline - 1;
const page = parse(readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8'));

/** 從實際入口頁取出標題和面板的元素與屬性，交給假的 DOM 跑 UI。
 * @param {import('parse5').DefaultTreeAdapterMap['parentNode']} source @param {HTMLElement} parent */
function mount(source, parent) {
  for (const node of source.childNodes.filter(defaultTreeAdapter.isElementNode)) {
    const element = document.createElement(node.tagName);
    for (const { name, value } of node.attrs) element.setAttribute(name, value);
    element.id = element.getAttribute('id') ?? '';
    element.className = element.getAttribute('class') ?? '';
    element.hidden = element.hasAttribute('hidden');
    element.dataset.lang = element.getAttribute('data-lang') ?? '';
    parent.append(element);
    mount(node, element);
  }
}

describe('意見回饋網址', () => {
  it('依目前語言選表，只帶七碼小寫十六進位的 commit', () => {
    expect(feedbackLink(config, 'zh-TW', 'abcd123', before)?.href).toBe('https://tally.so/r/1WrbkQ?commit=abcd123');
    expect(feedbackLink(config, 'en', '0000000', before)?.href).toBe('https://tally.so/r/jeB0y6?commit=0000000');
  });

  it('開發版、空值、長度或字元不對都不加參數', () => {
    for (const short of ['dev', '', null, undefined, 1234567, '123456', '12345678', 'ABC1234', '123456g', 'abcdef0&x=1']) {
      expect(feedbackLink(config, 'en', short, before)?.href).toBe('https://tally.so/r/jeB0y6');
    }
  });

  it('拒絕空白、路徑、網址、參數、片段與其他非英數 ID', () => {
    for (const en of ['', ' a', 'a-b', 'a_b', 'a/b', 'https://example.org', 'a?b', 'a#b', '中文']) {
      expect(feedbackLink({ ...config, forms: { ...forms, en } }, 'en', 'dev', before)).toBeNull();
    }
  });
});

describe('意見回饋開放時間', () => {
  it('台灣時間截止前一毫秒開放，當下與之後關閉', () => {
    expect(feedbackLink(config, 'en', 'dev', before)?.closesAt).toBe(deadline);
    expect(feedbackLink(config, 'en', 'dev', deadline)).toBeNull();
    expect(feedbackLink(config, 'en', 'dev', deadline + 1)).toBeNull();
    expect(feedbackLink({ ...config, closesAt: '2027-01-31T15:59:00Z' }, 'en', 'dev', before)?.closesAt).toBe(deadline);
  });

  it('沒有設定、缺欄位或語言不符時不顯示，也不退回其他語言', () => {
    for (const partial of [undefined, null, {}, { forms }, { ...config, forms: { en: 'abc' } }, { ...config, forms: null }]) {
      expect(feedbackLink(/** @type {any} */ (partial), 'zh-TW', 'dev', before)).toBeNull();
    }
    expect(feedbackLink(config, 'fr', 'dev', before)).toBeNull();
  });

  it('無效日期、沒有時區或超出範圍的時間不顯示', () => {
    for (const closesAt of ['', 'invalid', '2027-02-30T01:00:00Z', '2027-02-01T12:00:00', '2027-02-01T24:00:00Z']) {
      expect(feedbackLink({ forms, closesAt }, 'en', 'dev', before)).toBeNull();
    }
  });
});

describe('回饋連結的顯示與到期', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function setup(now = before) {
    vi.useFakeTimers({ now });
    const events = new EventTarget();
    const doc = Object.assign(fakeDocument(), {
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
    });
    vi.stubGlobal('document', doc);
    mount(page, doc.body);
    const link = doc.createElement('a');
    const i18n = createI18n(dicts, 'zh-TW');
    return { doc, link, i18n, events };
  }

  it('標題的回饋按鈕預設隱藏，切換語言同步更新網址與新分頁提示，到期後焦點回到關於', async () => {
    const { doc, i18n } = setup();
    const link = doc.getElementById('title-feedback');
    expect(doc.body.querySelectorAll('#title-feedback')).toHaveLength(1);
    expect(doc.querySelector('.title-more').children.map((/** @type {HTMLElement} */ n) => n.id))
      .toEqual(['btn-settings', 'btn-about', 'title-feedback']);
    expect(link.tagName).toBe('A');
    expect(link.className).toBe('plain-btn');
    expect(link.hidden).toBe(true);
    expect(link.getAttribute('href')).toBeNull();
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.getAttribute('referrerpolicy')).toBe('no-referrer');
    Object.assign(doc, { documentElement: doc.querySelector('html'), querySelectorAll: doc.body.querySelectorAll });
    vi.stubGlobal('addEventListener', vi.fn());
    const sprites = Promise.resolve(null);
    const title = createTitle({
      i18n, dicts, sprites, store: { get: () => emptySave(), set: vi.fn() }, onEnter: vi.fn(),
      game: { ctx: { content: { credits: { feedback: config } } }, renderText: vi.fn(), renderSaveNotice: vi.fn() },
    });
    await sprites;
    title.render();
    expect(link.hidden).toBe(false);
    expect(link.textContent).toBe('意見回饋');
    expect(link.getAttribute('aria-label')).toBe('意見回饋（另開分頁）');
    expect(link.getAttribute('href')).toBe('https://tally.so/r/1WrbkQ');
    doc.querySelector('.lang-btn[data-lang="en"]').click();
    expect(vi.getTimerCount()).toBe(1);
    expect(link.textContent).toBe('Feedback');
    expect(link.getAttribute('aria-label')).toBe('Feedback (opens in a new tab)');
    expect(link.getAttribute('href')).toBe('https://tally.so/r/jeB0y6');
    link.focus();
    vi.advanceTimersByTime(1);
    expect(doc.activeElement).toBe(doc.getElementById('btn-about'));
    expect(link.hidden).toBe(true);
    expect(link.getAttribute('href')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('從背景回來時重查期限，通知畫面移走焦點', () => {
    const { link, i18n, events } = setup();
    const onExpire = vi.fn();
    let now = before;
    renderFeedbackLink(link, config, i18n, onExpire, () => now);
    link.focus();
    now = deadline; // 只動傳進去的時鐘，不改全域時間
    events.dispatchEvent(new Event('visibilitychange'));
    expect(onExpire).toHaveBeenCalledWith(true);
    expect(link.hidden).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('背景暫停時即使計時器還沒執行，過期的點擊也不開表單', () => {
    const { link, i18n } = setup();
    const preventDefault = vi.fn();
    let now = before;
    renderFeedbackLink(link, config, i18n, vi.fn(), () => now);
    now = deadline;
    link.fire('click', { preventDefault });
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(link.hidden).toBe(true);
    expect(link.getAttribute('href')).toBeNull();
  });

  function credits(now = before, lang = 'zh-TW') {
    const { doc, i18n, events } = setup(now);
    i18n.setLang(lang);
    const ctx = fakeCtx({ sceneId: 'sanctum', reduced: true });
    ctx.i18n = i18n;
    ctx.t = i18n.t;
    const sheet = createSheet(i18n, ctx.content);
    ctx.sheet = sheet;
    ctx.game.inspected.add('sanctum/pillar-verify');
    ctx.game.inspected.add('sanctum/pillar-least');
    plaza.onStart?.(ctx);
    plaza.onInteract?.(ctx, shrineObj('pillar-assume'));
    sheet.dismiss();
    plaza.onInteract?.(ctx, shrineObj('conclusion-stone'));
    sheet.dismiss();
    sheet.dismiss();
    expect(sheet.kind).toBe('credits');
    const foot = doc.getElementById('sheet-foot');
    return { ctx, doc, events, sheet, foot, link: foot.querySelector('a'), back: foot.querySelector('button') };
  }

  it('謝幕預設聚焦返回，點回饋只開新分頁，Esc 才關閉面板並完成謝幕', () => {
    const { ctx, doc, sheet, link, back } = credits();
    expect(doc.querySelector('.plaza-credits').children.at(-1).className).toBe('credits-thanks');
    expect(doc.activeElement).toBe(back);
    expect(back.className).toBe('px-btn');
    expect(back.textContent).toBe(ctx.t('plaza.credits.back'));
    expect(link.className).toBe('plain-btn');
    expect(link.textContent).toBe('意見回饋');
    expect(link.getAttribute('aria-label')).toBe('意見回饋（另開分頁）');
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
    expect(link.referrerPolicy).toBe('no-referrer');
    expect(link.getAttribute('href')).toBe('https://tally.so/r/1WrbkQ');
    const preventDefault = vi.fn();
    link.fire('click', { preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
    expect(sheet.kind).toBe('credits');
    expect(ctx.game.inspected.has(FINALE_FLAG)).toBe(false);
    expect(ctx.getSave().ext.achievements?.finale).toBeUndefined();
    sheet.dismiss();
    expect(sheet.isOpen).toBe(false);
    expect(link.raw.listeners.click).toHaveLength(0); // 成就提示另有自己的計時器
    expect(ctx.game.inspected.has(FINALE_FLAG)).toBe(true);
    expect(ctx.getSave().ext.achievements.finale).toBeTruthy();
  });

  it('謝幕開著到期時移除回饋按鈕、移回焦點，仍可按返回', () => {
    const { ctx, doc, foot, link, back } = credits(before, 'en');
    expect(link.getAttribute('href')).toBe('https://tally.so/r/jeB0y6');
    expect(link.textContent).toBe('Feedback');
    expect(link.getAttribute('aria-label')).toBe('Feedback (opens in a new tab)');
    link.focus();
    vi.advanceTimersByTime(1);
    expect(foot.children).toEqual([back]);
    expect(doc.activeElement).toBe(back);
    expect(ctx.game.inspected.has(FINALE_FLAG)).toBe(false);
    back.click();
    expect(ctx.game.inspected.has(FINALE_FLAG)).toBe(true);
  });

  it('截止後才開謝幕，底部只剩返回，點面板外仍會完成', () => {
    const { ctx, doc, foot, back } = credits(deadline);
    expect(foot.children).toEqual([back]);
    expect(doc.activeElement).toBe(back);
    expect(vi.getTimerCount()).toBe(0);
    doc.getElementById('sheet').fire('pointerdown', { pointerType: 'mouse' });
    expect(ctx.game.inspected.has(FINALE_FLAG)).toBe(true);
  });

  it('謝幕被其他面板取代，移除計時器與監聽，不觸發完成', () => {
    const { ctx, sheet, events } = credits();
    expect(vi.getTimerCount()).toBe(1);
    sheet.showPanel({ kind: 'other', title: '', nodes: [] });
    events.dispatchEvent(new Event('visibilitychange'));
    expect(vi.getTimerCount()).toBe(0);
    expect(ctx.game.inspected.has(FINALE_FLAG)).toBe(false);
  });
});
