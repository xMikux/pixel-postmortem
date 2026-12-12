// @ts-check
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import { feedbackLink } from '../../public/js/game/feedback.js';
import { renderFeedbackLink } from '../../public/js/game/feedback-link.js';
import plaza from '../../public/js/game/features/plaza.js';
import { FINALE_FLAG } from '../../public/js/game/festival-state.js';
import { dicts } from '../helpers/content.js';
import { fakeDocument } from '../helpers/dom-tree.js';
import { fakeCtx, shrineObj } from '../helpers/festival-ctx.js';

const forms = { 'zh-TW': '1WrbkQ', en: 'jeB0y6' };
const config = { forms, closesAt: '2027-01-31T23:59:00+08:00' };
const deadline = Date.UTC(2027, 0, 31, 15, 59);
const before = deadline - 1;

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

  function setup() {
    vi.useFakeTimers({ now: before });
    const events = new EventTarget();
    const doc = Object.assign(fakeDocument(), {
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
    });
    vi.stubGlobal('document', doc);
    const link = doc.createElement('a');
    const i18n = createI18n(dicts, 'zh-TW');
    return { link, i18n, events };
  }

  it('切換語言同步更新網址、新分頁提示，關閉後不保留 href', () => {
    const { link, i18n } = setup();
    const stop = renderFeedbackLink(link, config, i18n, vi.fn());
    expect(link.hidden).toBe(false);
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
    expect(link.referrerPolicy).toBe('no-referrer');
    expect(link.textContent).toBe('回報問題或分享心得');
    expect(link.getAttribute('aria-label')).toBe('回報問題或分享心得（另開分頁）');
    expect(link.getAttribute('href')).toBe('https://tally.so/r/1WrbkQ');
    stop?.();
    i18n.setLang('en');
    renderFeedbackLink(link, config, i18n, vi.fn());
    expect(link.textContent).toBe('Report a bug or share feedback');
    expect(link.getAttribute('aria-label')).toBe('Report a bug or share feedback (opens in a new tab)');
    expect(link.getAttribute('href')).toBe('https://tally.so/r/jeB0y6');
    vi.advanceTimersByTime(1);
    expect(link.hidden).toBe(true);
    expect(link.getAttribute('href')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('從背景回來時重查期限，通知畫面移走焦點', () => {
    const { link, i18n, events } = setup();
    const onExpire = vi.fn();
    renderFeedbackLink(link, config, i18n, onExpire);
    link.focus();
    vi.setSystemTime(deadline);
    events.dispatchEvent(new Event('visibilitychange'));
    expect(onExpire).toHaveBeenCalledWith(true);
    expect(link.hidden).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('背景暫停時即使計時器還沒執行，過期的點擊也不開表單', () => {
    const { link, i18n } = setup();
    const preventDefault = vi.fn();
    renderFeedbackLink(link, config, i18n, vi.fn());
    vi.setSystemTime(deadline);
    link.fire('click', { preventDefault });
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(link.hidden).toBe(true);
    expect(link.getAttribute('href')).toBeNull();
  });

  it('謝幕致謝後的連結不觸發返回、完成或成就', () => {
    const { i18n } = setup();
    const ctx = fakeCtx({ sceneId: 'sanctum', reduced: true });
    ctx.i18n = i18n;
    ctx.game.inspected.add('sanctum/pillar-verify');
    ctx.game.inspected.add('sanctum/pillar-least');
    plaza.onStart?.(ctx);
    plaza.onInteract?.(ctx, shrineObj('pillar-assume'));
    ctx.panels.at(-1).buttons[0].onClick();
    plaza.onInteract?.(ctx, shrineObj('conclusion-stone'));
    ctx.panels.at(-1).buttons[0].onClick();
    ctx.panels.at(-1).buttons[0].onClick();
    const panel = ctx.panels.at(-1);
    expect(panel.kind).toBe('credits');
    expect(panel.nodes.at(-2).className).toBe('credits-thanks');
    const link = panel.nodes.at(-1).querySelector('a');
    expect(link.getAttribute('href')).toBe('https://tally.so/r/1WrbkQ');
    link.click();
    expect(ctx.panels.at(-1)).toBe(panel);
    expect(ctx.game.inspected.has(FINALE_FLAG)).toBe(false);
    expect(ctx.getSave().ext.achievements?.finale).toBeUndefined();
    panel.onRemoved();
    expect(vi.getTimerCount()).toBe(0);
    panel.buttons[0].onClick();
    expect(ctx.game.inspected.has(FINALE_FLAG)).toBe(true);
  });
});
