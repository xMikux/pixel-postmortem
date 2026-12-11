// @ts-check
import { Linter } from 'eslint';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultTreeAdapter, parse } from 'parse5';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LANGS, loadDicts, lookup } from '../../public/js/engine/i18n.js';
import { decodeText, encodeText } from '../../public/js/engine/text-codec.js';
import { dictionaryPaths } from '../../public/js/game/content.js';
import { buildSite } from '../../scripts/build.mjs';
import { samePixels } from '../../scripts/webp.mjs';
import { hashedAsset } from '../../public/js/engine/assets.js';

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

  it('產生六欄版本資料，JS bundle 內含同一個短雜湊', () => {
    const version = JSON.parse(read(dist, 'version.json'));
    expect(Object.keys(version).sort()).toEqual(['commit', 'date', 'en', 'notice', 'short', 'zh']);
    expect(version).toEqual({
      commit: expect.any(String), short: version.commit.slice(0, 7), date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      notice: expect.any(Boolean), zh: expect.any(String), en: expect.any(String),
    });
    const [js] = readdirSync(join(dist, 'js'));
    expect(read(dist, `js/${js}`)).toContain(JSON.stringify(version.short));
  });

  it('音訊與合圖使用內容雜湊，穩定入口維持重新確認', () => {
    /** @param {string} path */
    function verifyHash(path) {
      const bytes = readFileSync(join(dist, path));
      const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
      expect(path).toMatch(new RegExp(`-${hash}\\.[a-z0-9]+$`));
    }
    const { audio } = JSON.parse(read(dist, 'content/shared/data/audio.json'));
    const credits = JSON.parse(read(dist, 'content/shared/credits.json'));
    const devroom = JSON.parse(read(dist, 'content/rooms/devroom/devroom.json'));
    const files = [
      ...Object.values(audio.tracks).flat(), ...Object.values(audio.sfx), ...Object.values(audio.cues),
      ...credits.items.flatMap((/** @type {any} */ item) => [item.file, ...(item.alternateFiles ?? [])]).filter((/** @type {string} */ file) => file.startsWith('/audio')),
      ...devroom.devroom.jukebox.groups.flatMap((/** @type {any} */ group) =>
        group.tracks.flatMap((/** @type {any} */ track) => track.parts.map((/** @type {any} */ part) => part.file))),
    ];
    for (const file of new Set(files)) {
      expect(file).toMatch(/^\/audio\/hashed\//);
      verifyHash(file);
    }
    const manifest = JSON.parse(read(dist, 'assets/manifest.json'));
    const atlases = new Set(Object.values(manifest).flatMap((entry) => /** @type {{ atlas?: string }} */ (entry).atlas ?? []));
    expect(atlases.size).toBe(7);
    for (const atlas of atlases) {
      expect(atlas).toMatch(/^atlas\/hashed\//);
      verifyHash(`assets/${atlas}`);
      const { meta } = JSON.parse(read(dist, `assets/${atlas}`));
      verifyHash(`assets/atlas/hashed/${meta.image}`);
    }
    const headers = read(dist, '_headers');
    for (const path of ['/audio/hashed/*', '/assets/atlas/hashed/*']) {
      expect(headers).toContain(`${path}\n  Cache-Control: public, max-age=31536000, immutable`);
    }
    for (const path of ['/index.html', '/version.json', '/content/*', '/assets/manifest.json']) {
      expect(headers).toContain(`${path}\n  Cache-Control: public, max-age=0, must-revalidate`);
    }
    expect(existsSync(join(dist, 'audio/ccby/peritune-oboro2-loop.mp3'))).toBe(false);
    expect(existsSync(join(dist, 'assets/atlas/props.png'))).toBe(false);
  });

  it('單張圖改名成內容雜湊、轉成無損 WebP，逐像素跟原圖相同；所有引用都指到新網址', async () => {
    const images = readdirSync(join(source, 'assets'), { recursive: true }).map(String)
      .filter((file) => file.endsWith('.png') && !file.startsWith('atlas/')).sort();
    expect(images.length).toBeGreaterThan(200);
    const [js] = readdirSync(join(dist, 'js'));
    const bundle = read(dist, `js/${js}`);
    const table = JSON.parse(/** @type {string} */ (bundle.match(/\{"(?:ach|devroom|photos|rooms|ui)\/[^}]*\}/)?.[0]));
    expect(Object.keys(table).sort()).toEqual(images);
    for (const file of images) {
      const url = hashedAsset(table, `/assets/${file}`);
      expect(url).toMatch(/^\/assets\/hashed\/.+-[0-9a-f]{12}\.(webp|png)$/);
      const bytes = readFileSync(join(dist, url));
      expect(url).toContain(`-${createHash('sha256').update(bytes).digest('hex').slice(0, 12)}.`);
      const original = readFileSync(join(source, 'assets', file));
      if (url.endsWith('.webp')) expect(bytes.length).toBeLessThan(original.length);
      expect(await samePixels(original, bytes), file).toBe(true);
      expect(existsSync(join(dist, 'assets', file)), file).toBe(false);
    }

    const manifest = JSON.parse(read(dist, 'assets/manifest.json'));
    for (const value of Object.values(manifest)) {
      const file = typeof value === 'string' ? value : value.file;
      if (file) expect(existsSync(join(dist, file)), file).toBe(true);
    }
    expect(read(dist, '_headers')).toContain('/assets/hashed/*\n  Cache-Control: public, max-age=31536000, immutable');
    const css = readdirSync(join(dist, 'css')).map((file) => read(dist, `css/${file}`)).join('\n');
    for (const text of [css, read(dist, 'index.html'), read(dist, 'en/index.html')]) {
      expect(text).not.toMatch(/\/assets\/(?!hashed\/|atlas\/hashed\/)[\w./-]+\.png/);
    }
    expect(read(dist, 'index.html')).toContain(`src="${hashedAsset(table, '/assets/rooms/room-lobby.png')}"`);
    for (const page of ['index.html', 'en/index.html']) {
      expect(read(dist, page)).toContain('<h1 id="title-name">Pixel Postmortem</h1>');
      expect([...read(dist, page).matchAll(/<link rel="preload" href="([^"]+)" as="font" type="font\/woff2" crossorigin/g)].map((m) => m[1]))
        .toEqual(['/fonts/Cubic_11-title.woff2']);
    }
    expect(css).toContain(`url(${hashedAsset(table, '/assets/ui/ui-frame.png')})`);
    for (const file of ['og-image.png', 'og-image-en.png', 'favicon-32.png', 'apple-touch-icon.png']) {
      expect(readFileSync(join(dist, file)).equals(readFileSync(join(source, file))), file).toBe(true);
    }
  }, 60_000);

  it('原始版與發行版都保留 Simple Analytics 腳本及免費方案徽章', () => {
    const badgeUrl = 'https://www.simpleanalytics.com?utm_source=pixel-postmortem.pages.dev&amp;utm_content=badge';
    for (const dir of [source, dist]) {
      const html = read(dir, 'index.html');
      const root = parse(html).childNodes.filter(defaultTreeAdapter.isElementNode).find((node) => node.tagName === 'html');
      const head = root?.childNodes.filter(defaultTreeAdapter.isElementNode).find((node) => node.tagName === 'head');
      const scripts = head?.childNodes.filter(defaultTreeAdapter.isElementNode).filter((node) => node.tagName === 'script') ?? [];
      const analytics = scripts.filter(({ attrs }) => attrs.some(({ name, value }) =>
        name === 'src' && value === 'https://scripts.simpleanalyticscdn.com/latest.js'));
      expect(analytics).toHaveLength(1);
      expect(Object.fromEntries(analytics[0].attrs.map(({ name, value }) => [name, value]))).toEqual({
        'data-collect-dnt': 'true',
        'data-detect-404': 'true',
        async: '',
        src: 'https://scripts.simpleanalyticscdn.com/latest.js',
      });
      const queue = scripts[scripts.indexOf(analytics[0]) - 1];
      expect(queue?.childNodes.map((node) => defaultTreeAdapter.isTextNode(node) ? node.value : '').join('')).toContain('window.sa_event.q');
      const title = html.match(/<section id="title"[^>]*>([\s\S]*?)<\/section>/)?.[1];
      const badge = title?.match(/<a\b[^>]*href="([^"]+)"[^>]*>\s*<img\b[^>]*src="\/simple-analytics-badge\.svg"[^>]*>/);
      expect(badge?.[1]).toBe(badgeUrl);
      expect(existsSync(join(dir, 'simple-analytics-badge.svg'))).toBe(true);
    }
  });

  it('中文與英文入口都有對應語言、網址、分享圖和互相指向的 hreflang', () => {
    const site = 'https://pixel-postmortem.pages.dev/';
    const title = 'Pixel Postmortem';
    const pages = [
      { dir: source, path: 'index.html', english: false },
      { dir: dist, path: 'index.html', english: false },
      { dir: dist, path: 'en/index.html', english: true },
    ];
    for (const { dir, path, english } of pages) {
      const pageUrl = new URL(english ? 'en/' : '', site).href;
      const image = new URL(english ? 'og-image-en.png' : 'og-image.png', site);
      const root = parse(read(dir, path)).childNodes.filter(defaultTreeAdapter.isElementNode).find((node) => node.tagName === 'html');
      expect(root?.attrs.find(({ name }) => name === 'lang')?.value).toBe(english ? 'en' : 'zh-Hant-TW');
      const head = root?.childNodes.filter(defaultTreeAdapter.isElementNode).find((node) => node.tagName === 'head');
      const elements = head?.childNodes.filter(defaultTreeAdapter.isElementNode) ?? [];
      const heading = elements.find(({ tagName }) => tagName === 'title');
      const pageTitle = heading?.childNodes.filter(defaultTreeAdapter.isTextNode).map(({ value }) => value).join('');
      expect(pageTitle).toBe(english ? 'Pixel Postmortem — A Cloud Breach Investigation' : title);

      const meta = new Map(elements.filter(({ tagName }) => tagName === 'meta').map(({ attrs }) => {
        const { name, property, content } = Object.fromEntries(attrs.map((attr) => [attr.name, attr.value]));
        return [name ?? property, content];
      }));
      const description = meta.get('description');
      expect(description).toMatch(english ? /^A pixel-art RPG about investigating a cloud breach\./ : /^一場雲端入侵的事後調查。.*像素 RPG/);
      expect(Object.fromEntries(meta)).toMatchObject({
        'theme-color': '#1a1c2c',
        'og:type': 'website', 'og:site_name': title, 'og:title': title, 'og:description': description,
        'og:url': pageUrl, 'og:image': image.href, 'og:image:width': '1200', 'og:image:height': '630',
        'og:image:alt': expect.stringMatching(english ? /^Two pixel characters/ : /^燈籠照亮/),
        'og:locale': english ? 'en_US' : 'zh_TW', 'og:locale:alternate': english ? 'zh_TW' : 'en_US',
        'twitter:card': 'summary_large_image', 'twitter:title': title, 'twitter:description': description,
        'twitter:image': image.href,
      });
      const links = elements.filter(({ tagName }) => tagName === 'link').map(({ attrs }) =>
        Object.fromEntries(attrs.map(({ name, value }) => [name, value])));
      expect(links.filter(({ rel }) => rel === 'canonical')).toEqual([{ rel: 'canonical', href: pageUrl }]);
      expect(links.filter(({ rel, hreflang }) => rel === 'alternate' && hreflang)).toEqual([
        { rel: 'alternate', hreflang: 'zh-Hant', href: site },
        { rel: 'alternate', hreflang: 'en', href: `${site}en/` },
        { rel: 'alternate', hreflang: 'x-default', href: site },
      ]);

      const png = readFileSync(join(dir, image.pathname.slice(1)));
      expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      expect(png.toString('ascii', 12, 16)).toBe('IHDR');
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    }
    for (const file of ['og-image.png', 'og-image-en.png']) {
      expect(readFileSync(join(dist, file)).equals(readFileSync(join(source, file)))).toBe(true);
    }
    expect(readFileSync(join(dist, 'og-image.png')).equals(readFileSync(join(dist, 'og-image-en.png')))).toBe(false);
  });

  it('robots.txt 原樣留著（含註解、沒有 Disallow）；主控台 rootKey 那句還在發行版的程式裡', () => {
    const robots = read(dist, 'robots.txt');
    expect(robots).toBe(read(source, 'robots.txt'));
    expect(robots).toContain('# There is no /admin here. That was the whole lesson.');
    expect(robots).not.toMatch(/^Disallow/m);
    const [js] = readdirSync(join(dist, 'js'));
    const bundle = read(dist, `js/${js}`);
    expect(bundle).toContain('rootKey');
    expect(bundle).toContain('It was never supposed to be anywhere you could read it.');
  });

  it('原始版與發行版的標題頁尾都以同尺寸列出代管與統計徽章', () => {
    const badgeFile = 'hosted-cloudflare-pages.svg';
    for (const dir of [source, dist]) {
      const root = parse(read(dir, 'index.html')).childNodes.filter(defaultTreeAdapter.isElementNode).find((node) => node.tagName === 'html');
      const body = root?.childNodes.filter(defaultTreeAdapter.isElementNode).find((node) => node.tagName === 'body');
      const title = body?.childNodes.filter(defaultTreeAdapter.isElementNode).find(({ attrs }) =>
        attrs.some(({ name, value }) => name === 'id' && value === 'title'));
      const footer = title?.childNodes.filter(defaultTreeAdapter.isElementNode).flatMap(({ childNodes }) =>
        childNodes.filter(defaultTreeAdapter.isElementNode)).find((node) => node.tagName === 'footer');
      const badges = footer?.childNodes.filter(defaultTreeAdapter.isElementNode).flatMap((node) =>
        node.tagName === 'a' ? node.childNodes.filter(defaultTreeAdapter.isElementNode) : [node]);
      expect(badges?.map(({ tagName, attrs }) => [tagName, Object.fromEntries(attrs.map(({ name, value }) => [name, value]))])).toEqual([
        ['img', { src: `/${badgeFile}`, width: '168', height: '40', alt: 'Hosted on Cloudflare Pages', lang: 'en' }],
        ['img', { src: '/simple-analytics-badge.svg', width: '168', height: '40', alt: 'Simple Analytics' }],
      ]);
      expect(read(dir, badgeFile)).toBe(read(source, badgeFile));
    }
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
    expect(read(dist, 'en/index.html')).toContain(`src="/js/${jsFiles[0]}"`);
    expect(html).not.toContain('<!--');
    const js = read(dist, `js/${jsFiles[0]}`);
    expect(js).not.toContain('/__lb1/');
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
