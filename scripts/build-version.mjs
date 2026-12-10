// @ts-check
import { execFileSync } from 'node:child_process';

/** @param {string} message */
export function parseCommitMessage(message) {
  const [first, ...body] = message.split(/\r?\n/);
  const subject = first.trim();
  const english = body.find((line) => line.startsWith('English:'));
  return {
    zh: /^[\w-]+-by:/i.test(subject) ? '' : subject,
    en: english?.slice('English:'.length).trim() ?? '',
    notice: !body.some((line) => /^Notice:\s*silent$/i.test(line.trim())),
  };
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
  return { commit, short: commit.slice(0, 7), date, ...parseCommitMessage(git(root, ['log', '-1', '--format=%B'])) };
}
