import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('私有清單', () => {
  let root;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'privacy-test-'));
    vi.resetModules();
    vi.stubEnv('PIXEL_POSTMORTEM_DENYLIST', join(root, 'missing.txt'));
    vi.stubEnv('PIXEL_RPG_DENYLIST', undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  function writeList(name, list) {
    const path = join(root, name);
    writeFileSync(path, JSON.stringify(list));
    return path;
  }

  function configure(path) {
    writeFileSync(join(root, '.denylist-path'), `${path}\n`);
  }

  it('優先讀取新環境變數，並匯出字串片段', async () => {
    const list = writeList('primary.txt', { fragments: ['sample-a', 'sample-b', 42] });
    const legacy = writeList('legacy.txt', { words: ['舊清單'] });
    configure(writeList('local.txt', { words: ['本機設定的清單'] }));
    vi.stubEnv('PIXEL_POSTMORTEM_DENYLIST', list);
    vi.stubEnv('PIXEL_RPG_DENYLIST', legacy);
    const { DENY_FRAGMENTS, readDenylist } = await import('../helpers/privacy.js');

    expect(DENY_FRAGMENTS).toEqual(['sample-a', 'sample-b']);
    expect(readDenylist(root)).toEqual({ fragments: ['sample-a', 'sample-b', 42] });
  });

  it('新環境變數未設定時優先使用舊環境變數', async () => {
    const path = writeList('legacy.txt', { words: ['舊清單'] });
    configure(writeList('local.txt', { words: ['本機設定的清單'] }));
    const { readDenylist } = await import('../helpers/privacy.js');

    expect(readDenylist(root, { PIXEL_RPG_DENYLIST: path })).toEqual({ words: ['舊清單'] });
  });

  it('未設定環境變數時讀取本機設定', async () => {
    const list = { fragments: ['sample'] };
    configure(writeList('local.txt', list));
    const { readDenylist } = await import('../helpers/privacy.js');

    expect(readDenylist(root, {})).toEqual(list);
  });

  it('環境變數指向不存在的檔案時回傳空清單', async () => {
    configure(writeList('local.txt', { words: ['本機設定的清單'] }));
    const { readDenylist } = await import('../helpers/privacy.js');

    expect(readDenylist(root)).toEqual({});
  });

  it('本機設定不存在或指向不存在的檔案時回傳空清單', async () => {
    const { readDenylist } = await import('../helpers/privacy.js');

    expect(readDenylist(root, {})).toEqual({});
    configure(join(root, 'missing.txt'));
    expect(readDenylist(root, {})).toEqual({});
  });

  it('清單省略 fragments 時匯出空陣列', async () => {
    vi.stubEnv('PIXEL_POSTMORTEM_DENYLIST', writeList('words.txt', { words: ['測試用字'] }));
    const { DENY, DENY_FRAGMENTS } = await import('../helpers/privacy.js');

    expect(DENY).toEqual(['測試用字']);
    expect(DENY_FRAGMENTS).toEqual([]);
  });
});
