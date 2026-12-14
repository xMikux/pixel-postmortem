// @ts-check
/** @import { Credits } from '../../../types/content' */
/** @import { I18n } from '../../../types/ui' */
import { buildInfo } from './build-info.js';
import { feedbackLink } from './feedback.js';

/**
 * 入口開放時回傳清理函式，重畫標題、進遊戲或離開謝幕時呼叫。
 * @param {HTMLAnchorElement} link @param {Credits['feedback']} config @param {I18n} i18n
 * @param {(focused: boolean) => void} onExpire 收起入口，必要時把焦點移回同一區
 * @param {() => number} [now] 現在的時間（毫秒）；測試傳假的時鐘
 */
export function renderFeedbackLink(link, config, i18n, onExpire, now = Date.now) {
  const form = feedbackLink(config, i18n?.lang, buildInfo.short, now());
  link.hidden = !form;
  if (!form) {
    if (link.href) link.removeAttribute('href');
    return;
  }
  const { closesAt, href } = form;
  const label = i18n.t('feedback.link');
  link.textContent = label;
  link.setAttribute('aria-label', i18n.t('feedback.newTab', { link: label }));
  link.setAttribute('href', href);
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.referrerPolicy = 'no-referrer';

  // 分段等待，以免距離截止超過 setTimeout 的上限。從背景回來或點連結時也重查。
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  function stop() {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', check);
    link.removeEventListener('click', check);
  }
  /** @param {Event} [event] */
  function check(event) {
    clearTimeout(timer);
    const remaining = closesAt - now();
    if (remaining > 0) {
      timer = setTimeout(check, Math.min(remaining, 2_147_483_647));
      return;
    }
    event?.preventDefault();
    stop();
    onExpire(document.activeElement === link);
    link.hidden = true;
    link.removeAttribute('href');
    link.removeAttribute('aria-label');
  }
  document.addEventListener('visibilitychange', check);
  link.addEventListener('click', check);
  check();
  return stop;
}
