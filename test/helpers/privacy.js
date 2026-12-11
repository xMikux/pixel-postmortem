// 公開版不能出現的字（組員真名、組別、課名、學校）放在 repo 外的私有檔，這裡只負責讀。
// 找不到檔（例如別人 clone 下來跑測試）就回傳空清單，相關檢查自動略過。
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// 私有清單的路徑可以用環境變數指定（PIXEL_RPG_DENYLIST 也照舊可用）。
const PRIVATE_DIR = join(homedir(), '.private');
const NEW_PATH = join(PRIVATE_DIR, 'denylist.json');
const PATH = process.env.PIXEL_POSTMORTEM_DENYLIST
  ?? process.env.PIXEL_RPG_DENYLIST
  ?? (existsSync(NEW_PATH) ? NEW_PATH : join(PRIVATE_DIR, 'denylist.old.json'));

const raw = existsSync(PATH) ? JSON.parse(readFileSync(PATH, 'utf8')) : {};

/** 一般的禁字（全名、組別、課名、學校） */
export const DENY = Array.isArray(raw.words) ? raw.words : [];
/** 只用在謝幕名單的單字（姓氏），範圍太寬，不拿來掃全部內容 */
export const DENY_CREDITS = Array.isArray(raw.creditsOnly) ? raw.creditsOnly : [];
export const HAS_DENYLIST = DENY.length > 0;
/** 不能明寫的詞的雜湊：[字數, SHA-256]（課名、學校名、組別編號） */
export const DENY_HASHED = Array.isArray(raw.hashed) ? raw.hashed.filter((e) => Array.isArray(e) && e.length === 2) : [];
