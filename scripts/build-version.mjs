// @ts-check
import { execFileSync } from 'node:child_process';

/** commit 訊息的標題（第一行；只有署名的訊息沒有標題）。.githooks/commit-msg 用來檢查格式。 @param {string} message */
export function commitSubject(message) {
  const subject = message.split(/\r?\n/)[0].trim();
  return /^[\w-]+-by:/i.test(subject) ? '' : subject;
}

/** @param {string} root @param {string[]} args */
function git(root, args) {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return '';
  }
}

/** @param {string} root @param {Date} [now] @returns {import('../types/build').BuildInfo} */
export function buildVersion(root, now = new Date()) {
  const commit = process.env.CF_PAGES_COMMIT_SHA?.trim() || git(root, ['rev-parse', 'HEAD']).trim() || 'unknown';
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short' }).format(now);
  return { commit, short: commit.slice(0, 7), date };
}
