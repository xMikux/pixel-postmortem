// @ts-check
// 公開版不能出現的字（組員真名、組別、課名、學校）放在 repo 外的私有檔，這裡只負責讀。
// 找不到檔（例如別人 clone 下來跑測試）就回傳空清單，相關檢查自動略過。
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

/** @param {string} path */
function expandHome(path) {
  return path.startsWith('~/') ? join(homedir(), path.slice(2)) : path;
}

export function readDenylist(root = repoRoot, env = process.env) {
  const envPath = env.PIXEL_POSTMORTEM_DENYLIST ?? env.PIXEL_RPG_DENYLIST;
  let path;
  if (envPath === undefined) {
    const configPath = join(root, '.denylist-path');
    if (!existsSync(configPath)) return {};
    path = expandHome(readFileSync(configPath, 'utf8').trim());
    if (!isAbsolute(path)) return {};
  } else {
    path = expandHome(envPath);
  }
  return path && existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
}

const raw = readDenylist();

/** 一般的禁字（全名、組別、課名、學校） */
export const DENY = Array.isArray(raw.words) ? raw.words : [];
/** 只用在謝幕名單的單字（姓氏），範圍太寬，不拿來掃全部內容 */
export const DENY_CREDITS = Array.isArray(raw.creditsOnly) ? raw.creditsOnly : [];
/** 只在開發者房間內容中比對的字串片段 */
export const DENY_FRAGMENTS = Array.isArray(raw.fragments) ? raw.fragments.filter((/** @type {unknown} */ fragment) => typeof fragment === 'string') : [];
export const HAS_DENYLIST = DENY.length > 0;
/** 不能明寫的詞的雜湊：[字數, SHA-256]（課名、學校名、組別編號） */
export const DENY_HASHED = Array.isArray(raw.hashed) ? raw.hashed.filter((/** @type {unknown} */ e) => Array.isArray(e) && e.length === 2) : [];
