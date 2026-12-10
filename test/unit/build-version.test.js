// @ts-check
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildVersion, parseCommitMessage } from '../../scripts/build-version.mjs';

afterEach(() => vi.unstubAllEnvs());

describe('commit 訊息', () => {
  it('取雙語標題、略過一般內文與 trailer', () => {
    expect(parseCommitMessage('加入版本提示\r\n\r\n更新說明\r\nEnglish: Add update notice\r\nCo-Authored-By: Example <example@example.com>\r\n'))
      .toEqual({ zh: '加入版本提示', en: 'Add update notice', notice: true });
  });

  it('沒有英文標題時留空，空訊息與僅有署名的訊息沒有標題', () => {
    expect(parseCommitMessage('更新畫面\n\nSigned-off-by: Example')).toEqual({ zh: '更新畫面', en: '', notice: true });
    for (const message of ['', 'Co-Authored-By: Example']) {
      expect(parseCommitMessage(message)).toEqual({ zh: '', en: '', notice: true });
    }
  });

  it('靜默標記須獨立一行，英文字大小寫皆可', () => {
    expect(parseCommitMessage('補測試\n\nNOTICE: SiLeNt\nEnglish: Add tests').notice).toBe(false);
    expect(parseCommitMessage('補測試\n\n提到 Notice: silent').notice).toBe(true);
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
    expect(buildVersion(dir, now)).toEqual({ commit: 'unknown', short: 'unknown', date: '2026-12-10', notice: true, zh: '', en: '' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('commit hook 接受雙語與靜默格式，格式不符時附上範例', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pixel-postmortem-hook-'));
  try {
    const file = join(dir, 'message');
    for (const [message, status] of /** @type {const} */ ([
      ['修正地圖\n\nEnglish: Fix map layout', 0], ['補測試\n\nNotice: silent', 0],
      ['Fix map\n\nEnglish: Fix map layout', 1], ['修正地圖\n\nEnglish:', 1],
    ])) {
      writeFileSync(file, message);
      const result = spawnSync(process.execPath, ['.githooks/commit-msg', file], { encoding: 'utf8' });
      expect(result.status, result.stderr).toBe(status);
      if (status) expect(result.stderr).toContain('English: Fix map layout on mobile');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
