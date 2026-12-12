// @ts-check
/** @import { Credits } from '../../../types/content' */
import { isLang } from '../engine/i18n.js';

/** 只收含時區的 ISO 時間，避免玩家所在的時區影響截止時間。 @param {unknown} value */
export function feedbackDeadline(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)) return NaN;
  const deadline = Date.parse(value);
  // Date.parse 會把 2 月 30 日等不存在的日期進位到下個月。
  const date = value.slice(0, 10);
  return Number.isFinite(deadline) && new Date(date).toISOString().startsWith(date) ? deadline : NaN;
}

/**
 * 開放中的表單才回傳網址與截止時間。網址只帶正式版的短 commit。
 * @param {Credits['feedback']} feedback @param {unknown} lang @param {unknown} short @param {number} now
 */
export function feedbackLink(feedback, lang, short, now) {
  const id = isLang(lang) ? feedback?.forms?.[lang] : undefined;
  if (typeof id !== 'string' || !/^[a-zA-Z0-9]+$/.test(id)) return null;
  const closesAt = feedbackDeadline(feedback?.closesAt);
  if (!(now < closesAt)) return null;
  const query = typeof short === 'string' && /^[0-9a-f]{7}$/.test(short) ? `?commit=${short}` : '';
  return { href: `https://tally.so/r/${id}${query}`, closesAt };
}
