// @ts-check
import { Linter } from 'eslint';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LANGS, loadDicts, lookup } from '../../public/js/engine/i18n.js';
import { decodeText, encodeText } from '../../public/js/engine/text-codec.js';
import { dictionaryPaths } from '../../public/js/game/content.js';
import { buildSite } from '../../scripts/build.mjs';

const source = fileURLToPath(new URL('../../public/', import.meta.url));

/** @param {string} dir @param {string} path */
const read = (dir, path) => readFileSync(join(dir, path), 'utf8');

/** @param {string} dir */
function fileFetch(dir) {
  /** @type {typeof fetch} */
  const get = async (input) => new Response(read(dir, String(input)));
  return get;
}

describe('文字編碼', () => {
  it.each(['你好，小龍 🐉！{total}', 'A traveler’s note\n{n} / {total}', '\uFEFF開頭有 BOM', ''])('可還原 %j，明文也可讀取', (original) => {
    const encoded = encodeText(original);
    expect(encoded).not.toBe(original);
    expect(decodeText(encoded)).toBe(original);
    expect(decodeText(original)).toBe(original);
  });
});

describe('發行版建置', () => {
  let temporary = '';
  let dist = '';
  beforeAll(async () => {
    temporary = mkdtempSync(join(tmpdir(), 'pixel-postmortem-build-test-'));
    dist = join(temporary, 'dist');
    await buildSite(dist);
  });
  afterAll(() => {
    if (temporary) rmSync(temporary, { recursive: true, force: true });
  });

  it('明文字典與發行版字典的載入結果一致，成就標題與條件的明文搜尋不到', async () => {
    const index = /** @type {import('../../types/content').ContentIndex} */ (JSON.parse(read(source, 'content/index.json')));
    const [plain, encoded] = await Promise.all([source, dist].map((dir) =>
      loadDicts('/content/', fileFetch(dir), (lang) => dictionaryPaths(index, lang))));
    expect(encoded).toEqual(plain);

    const path = 'content/shared/data/achievements.json';
    const { achievements } = /** @type {import('../../types/content').AchievementsData} */ (JSON.parse(read(source, path)));
    expect(achievements).toHaveLength(41);
    expect(JSON.parse(read(dist, path))).toEqual({ achievements });

    /** @type {string[]} */
    const phrases = [];
    for (const lang of LANGS) {
      for (const achievement of achievements) {
        const title = lookup(plain[lang], achievement.title);
        const body = lookup(plain[lang], achievement.body);
        if (!title || !body) throw new Error(`成就缺字：${lang} ${achievement.id}`);
        phrases.push(title, body);
      }
      const clue = lookup(plain[lang], 'ach.platinum.clue');
      if (clue) phrases.push(clue);
      const file = `content/shared/i18n/${lang}/achievements.json`;
      expect(JSON.parse(read(dist, file))._note).toEqual(expect.any(String));
      expect(lookup(encoded[lang], '_note')).toBeUndefined();
      expect(lookup(encoded[lang], 'ach.count')).toEqual(lookup(plain[lang], 'ach.count'));
    }

    const textFiles = readdirSync(dist, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.(?:html|js|css|json|svg|txt)$/.test(file));
    const leaks = textFiles.flatMap((file) => {
      const text = read(dist, file);
      return phrases.filter((phrase) => text.includes(phrase)).map((phrase) => ({ file, phrase }));
    });
    expect(leaks).toEqual([]);
  });

  it('HTML 引用單一帶雜湊的 JS 與帶雜湊的 CSS，輸出省略一般註解及開發資料', () => {
    const html = read(dist, 'index.html');
    const jsFiles = readdirSync(join(dist, 'js'));
    const cssFiles = readdirSync(join(dist, 'css'));
    const linter = new Linter();
    expect(jsFiles).toEqual([expect.stringMatching(/^main-[a-f0-9]{12}\.js$/)]);
    expect(html).toContain(`src="/js/${jsFiles[0]}"`);
    expect(html).not.toContain('<!--');
    const js = read(dist, `js/${jsFiles[0]}`);
    expect(linter.verify(js, { languageOptions: { sourceType: 'module' } })).toEqual([]);
    const comments = linter.getSourceCode()?.getAllComments() ?? [];
    expect(comments.filter(({ value }) => !/^!|@license\b|@preserve\b/.test(value))).toEqual([]);
    for (const file of cssFiles) {
      expect(file).toMatch(/-[a-f0-9]{12}\.css$/);
      expect(html.includes(`/css/${file}`) || js.includes(`/css/${file}`), file).toBe(true);
      expect(read(dist, `css/${file}`)).not.toContain('/*');
    }
    expect(existsSync(join(dist, 'content/schema'))).toBe(false);
    expect(existsSync(join(dist, 'audio/CREDITS.md'))).toBe(false);
    expect(readdirSync(dist, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.map'))).toEqual([]);
  });

  it('發行版省略場景編輯器、介面文字與樣式', () => {
    const files = readdirSync(dist, { recursive: true, encoding: 'utf8' });
    expect(files.filter((file) => file.includes('tools/editor') || file.includes('editor.css'))).toEqual([]);
    for (const file of files.filter((file) => /\.(?:js|css)$/.test(file))) {
      const output = read(dist, file);
      expect(output).not.toContain('Scene layout editor');
      expect(output).not.toContain('editor-change-list');
    }
  });
});
