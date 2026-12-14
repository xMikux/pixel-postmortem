// @ts-check
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildVersion, commitMessageError, commitSubject } from '../../scripts/build-version.mjs';

afterEach(() => vi.unstubAllEnvs());

describe('commit 訊息', () => {
  it('標題取第一行，略過內文與 trailer', () => {
    expect(commitSubject('加入版本號\r\n\n更新說明\r\nCo-Authored-By: Example <example@example.com>\r\n')).toBe('加入版本號');
  });

  it('空訊息與僅有署名的訊息沒有標題', () => {
    for (const message of ['', 'Co-Authored-By: Example']) expect(commitSubject(message)).toBe('');
  });
});

it('建置優先採用 Pages 的 SHA，依台北時間跨日，沒有 git 資料時保留 unknown', () => {
  const now = new Date('2026-12-09T16:00:00Z');
  vi.stubEnv('CF_PAGES_COMMIT_SHA', 'a'.repeat(40));
  expect(buildVersion(process.cwd(), now)).toMatchObject({ commit: 'a'.repeat(40), short: 'aaaaaaa', date: '2026-12-10' });
  vi.stubEnv('CF_PAGES_COMMIT_SHA', undefined);
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  expect(buildVersion(process.cwd(), now).commit).toBe(head);
  const dir = mkdtempSync(join(tmpdir(), 'pixel-postmortem-no-git-'));
  try {
    expect(buildVersion(dir, now)).toEqual({ commit: 'unknown', short: 'unknown', date: '2026-12-10' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('commit hook 只要求第一行有中文，不要求英文標題', () => {
  for (const [message, status] of /** @type {const} */ ([
    ['修正地圖', 0], ['修正地圖\n\n內文只有說明', 0], ['補測試\n\nEnglish: Add tests', 0],
    ['Fix map', 1], ['Fix map\n\n修正地圖', 1], ['', 1],
    ['# 中文註解\nMerge branch "pg1"', 1], ['# 中文註解\n修正地圖', 0], ['\n# 註解\n\n修正地圖\n', 0],
    ['Merge branch "pg1"\n\n# 修正地圖', 1], ['修正地圖\n# ------------------------ >8 ------------------------\n中文', 0],
    ['Fix map\n# ------------------------ >8 ------------------------\n中文', 1],
  ])) {
    const error = commitMessageError(message);
    if (status === 0) expect(error, message).toBeNull();
    else expect(error, message).toContain('修正地圖在手機上的顯示');
  }
});

it('自訂註解字元與 auto 的判斷跟 Git 設定一致', () => {
  expect(commitMessageError('; 中文註解\nMerge branch "pg1"', ';')).toContain('修正地圖在手機上的顯示');
  expect(commitMessageError('; 中文註解\n修正地圖', ';')).toBeNull();
  expect(commitMessageError('# 修正地圖', ';')).toBeNull();
  expect(commitMessageError('# 中文註解\nMerge branch "pg1"', 'auto')).toContain('修正地圖在手機上的顯示');
});

it('commit hook 讀取 Git 的註解設定與訊息檔，用結束碼回報並印出拒絕原因', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pixel-postmortem-hook-'));
  try {
    const file = join(dir, 'message');
    for (const [key, message, status] of /** @type {const} */ ([
      ['core.commentChar', '# 修正地圖', 0],
      ['core.commentString', '; 中文註解\nFix map', 1],
    ])) {
      writeFileSync(file, message);
      const env = { ...process.env, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: key, GIT_CONFIG_VALUE_0: ';' };
      const result = spawnSync(process.execPath, ['.githooks/commit-msg', file], { encoding: 'utf8', env });
      expect(result.status, result.stderr).toBe(status);
      if (status) expect(result.stderr).toContain('修正地圖在手機上的顯示');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
