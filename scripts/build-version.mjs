// @ts-check
import { execFileSync } from 'node:child_process';

/**
 * 設定值（core.commentString 或 core.commentChar）換成註解行的開頭；沒設定、空字串或 auto 都用 Git 預設的 #。
 * （auto 是 Git 開編輯器時才挑字元，訊息檔裡已經看不出來。）
 * @param {string | undefined} value
 */
export function commentPrefix(value) {
  const prefix = value?.trim();
  return !prefix || prefix === 'auto' ? '#' : prefix;
}

/**
 * 照 Git 的清理規則（strip）去掉註解行與剪刀線以下的內容，再取第一個非空行當 commit 訊息的標題
 * （只有署名的訊息沒有標題）。.githooks/commit-msg 用來檢查格式。
 * @param {string} message @param {string} [comment] 註解行的開頭，預設 #
 */
export function commitSubject(message, comment = '#') {
  const scissors = `${comment} ------------------------ >8 ------------------------`;
  const lines = [];
  for (const line of message.split(/\r?\n/)) {
    if (line === scissors) break;
    if (!line.startsWith(comment)) lines.push(line);
  }
  const subject = lines.find((line) => line.trim())?.trim() ?? '';
  return /^[\w-]+-by:/i.test(subject) ? '' : subject;
}

/**
 * @param {string} message @param {string} [configuredPrefix]
 * @returns {string | null} 拒絕訊息的原因；標題合格時回傳 null。
 */
export function commitMessageError(message, configuredPrefix) {
  const title = commitSubject(message, commentPrefix(configuredPrefix));
  return /\p{Script=Han}/u.test(title) ? null : 'Commit 訊息去掉註解行後，第一行須包含中文字。範例：\n\n修正地圖在手機上的顯示';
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
