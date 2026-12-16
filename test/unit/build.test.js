// @ts-check
import { Linter } from 'eslint';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultTreeAdapter, parse } from 'parse5';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LANGS, loadDicts, lookup } from '../../public/js/engine/i18n.js';
import { decodeText, encodeText } from '../../public/js/engine/text-codec.js';
import { dictionaryPaths } from '../../public/js/game/content.js';
import { coreContent, LAZY_CONTENT } from '../../public/js/game/content-bundle.js';
import { buildSite } from '../../scripts/build.mjs';
import { chunkSetHash } from '../../scripts/js-chunks.mjs';
import { buildVersion } from '../../scripts/build-version.mjs';
import { hasSemiTransparency, samePixels } from '../../scripts/webp.mjs';
import { hashedAsset } from '../../public/js/engine/assets.js';
import { firstLoad } from '../helpers/first-load.js';
import { cspOf, inlineScriptHashes } from '../helpers/csp.js';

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

// 發行版只建置一次，下面幾個 describe 共用 dist。
let temporary = '';
let dist = '';
beforeAll(async () => {
  temporary = mkdtempSync(join(tmpdir(), 'pixel-postmortem-build-test-'));
  dist = join(temporary, 'dist');
  await buildSite(dist);
// 壓縮圖檔會跟同時執行的測試與建置搶 CPU，這個 hook 獨立留較長的時間。
}, 60_000);
afterAll(() => {
  if (temporary) rmSync(temporary, { recursive: true, force: true });
});

describe('發行版冷啟動預算', () => {
  it.each([
    { page: '/index.html', core: 69, ready: 358, first: 434 },
    { page: '/en/index.html', core: 66, ready: 354, first: 430 },
  ])('$page 的開機與首次載入', async ({ page, core, ready, first }) => {
    const { all, kib, uncached, preloads } = await firstLoad(dist, page);
    expect(uncached, '入口頁資源缺 Cache-Control').toEqual([]);
    expect(preloads.join(' ')).not.toContain('Cubic_11-other');
    expect([...all].filter((path) => /^\/audio\/|\.(mp3|ogg|wav|m4a|opus|aac|flac)$/i.test(path))).toEqual([]);
    expect(kib(/\.html$/), 'HTML（KiB）').toBeLessThanOrEqual(3);
    expect(kib(/\.css$/), '開機 CSS（KiB）').toBeLessThanOrEqual(10);
    expect(kib(/\.js$/), '開機 JS（KiB）').toBeLessThanOrEqual(162);
    expect(kib(/^\/bundle\//), '核心內容（KiB）').toBeLessThanOrEqual(core);
    expect(kib(/\.woff2$/), '開機字型（KiB）').toBeLessThanOrEqual(69);
    expect(kib(/^(?!\/assets\/atlas\/).*\.(webp|png|svg|jpg|avif)$/), '標題圖（KiB）').toBeLessThanOrEqual(31);
    expect(kib(/^\/assets\/atlas\//), '開機合圖（KiB）').toBeLessThanOrEqual(15);
    expect(kib(/./), '標題可操作前（KiB）').toBeLessThanOrEqual(ready);
    expect(kib(/./, all), '首次載入（KiB）').toBeLessThanOrEqual(first);
    expect(all.size, '首次載入請求數').toBeLessThanOrEqual(35);
  });
});

/** dist/js 底下的檔名。 */
const jsNames = () => readdirSync(join(dist, 'js')).sort();
/** 入口頁載的那個程式檔（開機就要的全在裡面）。 */
const mainJs = () => /** @type {string} */ (jsNames().find((file) => file.startsWith('main-')));
/** 程式檔裡單張圖的對照表（engine/assets.js 的格式）；沒有就是 null。 @param {string} js @returns {Record<string, string> | null} */
const assetTable = (js) => JSON.parse(js.match(/\{"(?:ach|devroom|photos|rooms|ui)\/[^}]*\}/)?.[0] ?? 'null');
/** 檔名去掉雜湊：main-0123456789ab.js → main.js */
const unhashed = (/** @type {string} */ file) => file.replace(/-[0-9a-f]{12}\.js$/, '.js');
/** dist/js 整組共用的雜湊，照檔案內容重算（互相引用的檔名先換成不含雜湊的）。 */
function jsSetHash() {
  const names = jsNames();
  return chunkSetHash(names.map((file) => ({
    name: unhashed(file),
    text: names.reduce((text, other) => text.replaceAll(other, unhashed(other)), read(dist, `js/${file}`)),
  })));
}

describe('發行版建置：版本、音檔與圖的雜湊檔名', () => {
  it('版本資料（commit、短雜湊）放進 JS bundle，不再產生 version.json', () => {
    const { commit, short } = buildVersion(fileURLToPath(new URL('../../', import.meta.url)));
    const js = mainJs();
    const bundle = read(dist, `js/${js}`);
    expect(bundle).toContain(JSON.stringify(commit));
    expect(bundle).toContain(JSON.stringify(short));
    expect(existsSync(join(dist, 'version.json'))).toBe(false);
    expect(read(dist, '_headers')).not.toContain('version.json');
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
      ...Object.values(audio.tracks).flat(), ...Object.values(audio.sfx).flat(), ...Object.values(audio.cues).flat(),
      ...credits.items.flatMap((/** @type {any} */ item) => [item.file, ...(item.alternateFiles ?? [])]).filter((/** @type {string} */ file) => file.startsWith('/audio')),
      ...devroom.devroom.jukebox.groups.flatMap((/** @type {any} */ group) =>
        group.tracks.flatMap((/** @type {any} */ track) => track.parts.flatMap((/** @type {any} */ part) => part.file))),
    ];
    for (const file of new Set(files)) {
      expect(file).toMatch(/^\/audio\/hashed\//);
      verifyHash(file);
    }
    const manifest = JSON.parse(read(dist, 'assets/manifest.json'));
    const atlases = new Set(Object.values(manifest).flatMap((entry) => /** @type {{ atlas?: string }} */ (entry).atlas ?? []));
    expect(atlases.size).toBe(8);
    for (const atlas of atlases) {
      expect(atlas).toMatch(/^atlas\/hashed\//);
      verifyHash(`assets/${atlas}`);
      const { meta } = JSON.parse(read(dist, `assets/${atlas}`));
      verifyHash(`assets/atlas/hashed/${meta.image}`);
    }
    for (const path of ['/audio/hashed/*', '/assets/atlas/hashed/*', '/bundle/*', '/fonts/hashed/*', '/js/*', '/css/*']) {
      expect(read(dist, '_headers')).toContain(`${path}\n  Cache-Control: public, max-age=31536000, immutable`);
    }
    const headers = read(dist, '_headers');
    for (const path of ['/audio/hashed/*', '/assets/atlas/hashed/*']) {
      expect(headers).toContain(`${path}\n  Cache-Control: public, max-age=31536000, immutable`);
    }
    for (const path of ['/index.html', '/content/*', '/assets/manifest.json', '/404.css']) {
      expect(headers).toContain(`${path}\n  Cache-Control: public, max-age=0, must-revalidate`);
    }
    for (const path of ['/hosted-cloudflare-pages.svg', '/simple-analytics-badge.svg', '/favicon-32.png', '/apple-touch-icon.png']) {
      expect(headers).toContain(`${path}\n  Cache-Control: public, max-age=604800, stale-while-revalidate=86400`);
    }
    expect(headers).toMatch(/^\/\*\n {2}Content-Security-Policy: /m);
    expect(existsSync(join(dist, 'audio/ccby/peritune-oboro2-loop.mp3'))).toBe(false);
    expect(existsSync(join(dist, 'assets/atlas/props.png'))).toBe(false);
  });

  it('圖檔清單放進 JS bundle（開機不另外下載）；兩個入口頁預載標題要的兩張合圖', () => {
    const manifest = JSON.parse(read(dist, 'assets/manifest.json'));
    const js = mainJs();
    const bundle = read(dist, `js/${js}`);
    const atlases = new Set(Object.values(manifest).flatMap((entry) => /** @type {{ atlas?: string }} */ (entry).atlas ?? []));
    for (const atlas of atlases) expect(bundle, atlas).toContain(atlas);
    for (const entry of Object.values(manifest)) {
      const file = typeof entry === 'string' ? entry : /** @type {{ file?: string }} */ (entry).file;
      if (file) expect(bundle, file).toContain(file);
    }
    // 標題畫面用角色小圖與證據卡圖示：角色、介面兩張合圖的資料檔與圖都預載，檔案都在
    const wanted = ['char-robot', 'icon-evidence'].map((key) => /** @type {string} */ (manifest[key].atlas));
    expect(new Set(wanted).size).toBe(2);
    for (const page of ['index.html', 'en/index.html']) {
      const html = read(dist, page);
      // 英文頁經過 parse5，沒有值的屬性會寫成 crossorigin=""
      const preloads = [...html.matchAll(/<link rel="preload" href="([^"]+)" as="(fetch|image)"( crossorigin(?:="")?)?>/g)];
      for (const atlas of wanted) {
        const { meta } = JSON.parse(read(dist, `assets/${atlas}`));
        const json = preloads.find(([, href]) => href === `/assets/${atlas}`);
        const image = preloads.find(([, href]) => href === `/assets/atlas/hashed/${meta.image}`);
        expect(json?.[2], `${page} ${atlas}`).toBe('fetch');
        expect(json?.[3], `${page} ${atlas}`).toMatch(/^ crossorigin/);
        // 圖用 Image 載（不帶 crossorigin）：preload 也不能帶，不然瀏覽器不會重用，等於下載兩次
        expect(image?.slice(2), `${page} ${meta.image}`).toEqual(['image', undefined]);
        expect(existsSync(join(dist, 'assets/atlas/hashed', meta.image))).toBe(true);
      }
      // 只預載標題要的：其他合圖進遊戲才載
      const atlasPreloads = preloads.filter(([, href]) => href.startsWith('/assets/atlas/'));
      expect(atlasPreloads).toHaveLength(4);
    }
  });

  it('一開始就要的五張樣式表合成一張（只有它擋第一次繪製）；其他的留標記、各自一張，兩個入口頁一樣', async () => {
    const sourceHtml = read(source, 'index.html');
    const core = [...sourceHtml.matchAll(/<link rel="stylesheet" href="\/(css\/[^"]+)">/g)].map((m) => m[1]);
    const lazy = [...sourceHtml.matchAll(/<meta name="stylesheet" content="\/css\/([^"]+)\.css" data-when="([^"]+)">/g)].map((m) => [m[1], m[2]]);
    expect(core).toEqual(['css/tokens.css', 'css/game.css', 'css/version.css', 'css/fx.css', 'css/music.css']);
    expect(lazy).toHaveLength(12);
    const cssFiles = readdirSync(join(dist, 'css'));
    const [coreFile, ...others] = cssFiles.filter((file) => /^core-[a-f0-9]{12}\.css$/.test(file));
    expect(others).toEqual([]);
    // 合成檔裡五張的規則都在、照原本的順序（壓過之後的字一樣：分別壓再接起來就是它）
    const merged = read(dist, `css/${coreFile}`);
    const { transform } = await import('esbuild');
    let at = 0;
    for (const file of core) {
      const { code } = await transform(read(source, file).replace(/\/(?:assets|fonts)\/[\w./-]+\.(?:png|woff2)\b/g, 'x'), { loader: 'css', minify: true });
      const first = code.slice(0, code.indexOf('{')).trim();
      const found = merged.indexOf(first, at);
      expect(found, `${file} ${first}`).toBeGreaterThanOrEqual(at);
      at = found;
    }
    // 合成之後原本那五張不再單獨輸出；晚載的各自一張
    expect(cssFiles.filter((file) => /^(?:tokens|game|version|fx|music)-/.test(file))).toEqual([]);
    expect(cssFiles).toHaveLength(1 + lazy.length);
    for (const page of ['index.html', 'en/index.html']) {
      const html = read(dist, page);
      expect([...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => m[1]), page).toEqual([`/css/${coreFile}`]);
      const marks = [...html.matchAll(/<meta name="stylesheet" content="\/css\/([\w-]+)-[a-f0-9]{12}\.css" data-when="([^"]+)">/g)].map((m) => [m[1], m[2]]);
      expect(marks, page).toEqual(lazy);
      for (const [, file] of html.matchAll(/<meta name="stylesheet" content="\/css\/([^"]+)"/g)) expect(cssFiles, page).toContain(file);
    }
  });

  it('單張圖改名成內容雜湊、轉成無損 WebP，逐像素跟原圖相同；所有引用都指到新網址', async () => {
    const images = readdirSync(join(source, 'assets'), { recursive: true }).map(String)
      .filter((file) => file.endsWith('.png') && !file.startsWith('atlas/')).sort();
    expect(images.length).toBeGreaterThan(200);
    // 對照表分兩份：小房間展示圖的跟著小房間那一包程式，其他的在主程式。合起來每張圖一筆，各自查得出自己的圖。
    const core = /** @type {Record<string, string>} */ (assetTable(read(dist, `js/${mainJs()}`)));
    const room = /** @type {Record<string, string>} */ (assetTable(read(dist, `js/${mainJs().replace('main-', 'devroom-')}`)));
    const table = { ...core, ...room };
    const inRoom = (/** @type {string} */ file) => file.startsWith('devroom/');
    expect(Object.keys(table).sort()).toEqual(images);
    expect(Object.keys(room).filter(inRoom).length).toBeGreaterThan(150);
    for (const file of images) {
      const url = hashedAsset(inRoom(file) ? room : core, `/assets/${file}`);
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
        .toEqual([expect.stringMatching(/^\/fonts\/hashed\/Cubic_11-title-[0-9a-f]{12}\.woff2$/)]);
    }
    expect(css).toContain(`url(${hashedAsset(table, '/assets/ui/ui-frame.png')})`);

    // 內容相同的圖只輸出一份：大廳背景跟小房間的 lobby-v3 共用同一個檔。主程式的那份只留被這樣指到的幾筆小房間的圖。
    expect(core['rooms/room-lobby.png']).toBe('=devroom/lobby-v3.png');
    expect(hashedAsset(core, '/assets/rooms/room-lobby.png')).toBe(hashedAsset(room, '/assets/devroom/lobby-v3.png'));
    expect(Object.keys(core).filter(inRoom).map((file) => `=${file}`).sort()).toEqual(Object.values(core).filter((entry) => entry.startsWith('=devroom/')).sort());
    const urls = new Set(images.map((file) => hashedAsset(table, `/assets/${file}`)));
    const written = readdirSync(join(dist, 'assets/hashed'), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
    expect(written.length).toBe(urls.size);
    expect(urls.size).toBeLessThan(images.length);
    const digests = written.map((entry) => createHash('sha256').update(readFileSync(join(entry.parentPath, entry.name))).digest('hex'));
    expect(new Set(digests).size, '輸出的圖不能有內容相同的兩份').toBe(digests.length);
    for (const file of ['og-image.png', 'og-image-en.png', 'favicon-32.png', 'apple-touch-icon.png']) {
      expect(readFileSync(join(dist, file)).equals(readFileSync(join(source, file))), file).toBe(true);
    }
  }, 60_000);

  it('合圖轉成無損 WebP（比較小、而且沒有半透明像素時），解出來跟原圖逐像素相同', async () => {
    const atlases = readdirSync(join(source, 'assets/atlas')).filter((file) => file.endsWith('.json')).sort();
    expect(atlases).toHaveLength(8);
    const manifest = JSON.parse(read(dist, 'assets/manifest.json'));
    const hashedJson = new Map([...new Set(Object.values(manifest).flatMap((entry) => /** @type {{ atlas?: string }} */ (entry).atlas ?? []))]
      .map((path) => [path.replace(/^atlas\/hashed\/(.+)-[0-9a-f]{12}\.json$/, '$1'), path]));
    expect(manifest.parcel.atlas).toBe(hashedJson.get('parcel'));
    for (const file of atlases) {
      const name = file.replace(/\.json$/, '');
      const { meta } = JSON.parse(read(dist, `assets/${hashedJson.get(name)}`));
      const original = readFileSync(join(source, 'assets/atlas', JSON.parse(read(source, `assets/atlas/${file}`)).meta.image));
      const bytes = readFileSync(join(dist, 'assets/atlas/hashed', meta.image));
      expect(meta.image, name).toMatch(new RegExp(`^${name}-[0-9a-f]{12}\\.(webp|png)$`));
      if (name === 'props') expect(meta.image).toMatch(/\.webp$/);
      if (name === 'parcel') expect(meta.image).toMatch(/\.png$/);
      if (meta.image.endsWith('.webp')) expect(bytes.length, name).toBeLessThan(original.length);
      else expect(bytes.equals(original), name).toBe(true);
      expect(meta.image.endsWith('.png'), name).toBe(await hasSemiTransparency(original));
      expect(await samePixels(original, bytes), name).toBe(true);
    }
  });
});

describe('發行版建置：字型、快取規則與內容合成檔', () => {
  it('CSS、HTML 與 credits.json 的字型子集改成雜湊檔名，不重複留在 fonts/', () => {
    const css = readdirSync(join(dist, 'css')).map((file) => read(dist, `css/${file}`)).join('\n');
    const pages = ['index.html', 'en/index.html', '404.html', '404.css'].map((page) => read(dist, page));
    const fonts = new Set([css, ...pages].flatMap((text) => [...text.matchAll(/\/fonts\/[\w./-]+\.woff2/g)].map((m) => m[0])));
    expect([...fonts].map((url) => url.replace(/-[0-9a-f]{12}\.woff2$/, '')).sort())
      .toEqual(['/fonts/hashed/Cubic_11-game', '/fonts/hashed/Cubic_11-other', '/fonts/hashed/Cubic_11-title']);
    for (const url of fonts) {
      const bytes = readFileSync(join(dist, url));
      expect(url).toContain(`-${createHash('sha256').update(bytes).digest('hex').slice(0, 12)}.woff2`);
      expect(bytes.equals(readFileSync(join(source, url.replace(/\/hashed\/(.+)-[0-9a-f]{12}/, '/$1')))), url).toBe(true);
    }
    expect(pages[3]).toMatch(/src: url\("\/fonts\/hashed\/Cubic_11-game-[0-9a-f]{12}\.woff2"\)/);
    for (const file of ['Cubic_11.woff2', 'Cubic_11-LICENSE.txt']) expect(existsSync(join(dist, 'fonts', file)), file).toBe(true);
    for (const file of ['Cubic_11-game.woff2', 'Cubic_11-other.woff2', 'Cubic_11-title.woff2']) {
      expect(existsSync(join(dist, 'fonts', file)), file).toBe(false);
    }
    const credits = JSON.parse(read(dist, 'content/shared/credits.json'));
    const creditFonts = credits.items.filter((/** @type {any} */ item) => item.kind === 'font').map((/** @type {any} */ item) => item.file);
    expect(creditFonts).toContain('/fonts/Cubic_11.woff2');
    for (const url of fonts) expect(creditFonts).toContain(url);
    for (const file of creditFonts) expect(existsSync(join(dist, file)), file).toBe(true);
  });

  it('_headers 的安全標頭照帶，CSP 放行的雜湊跟兩個入口頁的行內腳本一致；404 頁沒有行內樣式', () => {
    const allowed = cspOf(read(dist, '_headers')).get('script-src')?.filter((source) => source.startsWith("'sha256-")) ?? [];
    for (const page of ['index.html', 'en/index.html']) {
      const hashes = inlineScriptHashes(read(dist, page)).map((hash) => `'sha256-${hash}'`);
      expect(hashes.length, page).toBeGreaterThan(0);
      expect([...hashes].sort(), page).toEqual([...allowed].sort());
    }
    expect(read(dist, '404.html')).not.toMatch(/<style\b|\sstyle=/i);
  });

  it('_headers 的 immutable 規則只套到帶正確雜湊的檔', () => {
    const headers = read(dist, '_headers');
    const rules = [...headers.matchAll(/^(\/\S+\*)\n {2}Cache-Control: (.+)$/gm)].map(([, pattern, value]) => ({ pattern, value }));
    expect(new Set(rules.map((rule) => rule.pattern)).size).toBe(rules.length);
    const immutable = rules.filter((rule) => rule.value.includes('immutable')).map((rule) => rule.pattern.slice(0, -1));
    const files = readdirSync(dist, { recursive: true }).map((file) => String(file).split(sep).join('/')).filter((file) => statSync(join(dist, file)).isFile());
    for (const prefix of immutable) {
      const matched = files.filter((file) => `/${file}`.startsWith(prefix));
      expect(matched.length, prefix).toBeGreaterThan(0);
      for (const file of matched) {
        const name = /^(.+)-([0-9a-f]{12})\.[a-z0-9]+$/.exec(file);
        expect(name, file).not.toBeNull();
        // 程式檔互相引用成一圈，整組共用一個雜湊（scripts/js-chunks.mjs）；其他的檔各自是自己內容的雜湊。
        const hash = prefix === '/js/' ? jsSetHash() : createHash('sha256').update(readFileSync(join(dist, file))).digest('hex').slice(0, 12);
        expect(hash, file).toBe(name?.[2]);
      }
    }
    // 沒有規則重疊，不會被 Pages 把標頭合併。
    for (const a of immutable) for (const b of immutable) if (a !== b) expect(a.startsWith(b), `${a} ${b}`).toBe(false);
    for (const rule of rules.filter((r) => !r.value.includes('immutable'))) {
      for (const prefix of immutable) expect(rule.pattern.startsWith(prefix) || prefix.startsWith(rule.pattern.slice(0, -1))).toBe(false);
    }
  });

  it('各語言有自己的核心合成檔、雜湊與入口預載，共用資料保留在兩份檔裡', () => {
    const bundleFiles = readdirSync(join(dist, 'bundle')).sort();
    expect(bundleFiles).toEqual(['content-en', 'content-zh-TW', 'devroom-en', 'devroom-zh-TW']
      .map((name) => expect.stringMatching(new RegExp(`^${name}-[0-9a-f]{12}\\.json$`))));
    const files = readdirSync(join(dist, 'content'), { recursive: true }).map(String).filter((file) => file.endsWith('.json')).sort();
    const lazy = Object.values(LAZY_CONTENT).flatMap((chunk) => Object.keys(chunk));
    const js = read(dist, `js/${mainJs()}`);
    const index = JSON.parse(read(dist, 'content/index.json'));
    // 兩個入口 HTML 預載合成檔，且緊跟在標題字型 preload 之後：網址跟 JS 裡的一致，crossorigin 跟 fetch 的模式相符。
    for (const lang of LANGS) {
      const page = lang === 'en' ? 'en/index.html' : 'index.html';
      const other = lang === 'en' ? 'zh-TW' : 'en';
      const bundleFile = bundleFiles.find((name) => name.startsWith(`content-${lang}-`)) ?? '';
      const text = read(dist, `bundle/${bundleFile}`);
      expect(bundleFile).toBe(`content-${lang}-${createHash('sha256').update(text).digest('hex').slice(0, 12)}.json`);
      expect(text).not.toContain('謝幕'); // 成就的字一樣編碼過
      const bundle = JSON.parse(text);
      const otherFiles = new Set(dictionaryPaths(index, other));
      const expectedFiles = files.filter((file) => !otherFiles.has(file));
      expect(Object.keys(bundle).sort()).toEqual(expectedFiles);
      expect(Object.keys(bundle)).toEqual(expect.arrayContaining(dictionaryPaths(index, lang)));
      for (const file of expectedFiles) {
        const whole = JSON.parse(read(dist, `content/${file}`));
        if (file === 'shared/credits.json') {
          expect(bundle[file].feedback.forms).toEqual({ [lang]: whole.feedback.forms[lang] });
          expect(bundle[file].items).toEqual(whole.items.map((/** @type {Record<string, any>} */ item) => ({
            ...item, ...Object.fromEntries(Object.entries(item).filter(([, value]) => value && typeof value === 'object' && lang in value)
              .map(([key, value]) => [key, value[lang]])),
          })));
        } else if (file === 'shared/data/cards.json') {
          expect(bundle[file].cards).toEqual(whole.cards);
          expect(bundle[file].sources.aug).toEqual({
            name: whole.sources.aug.name,
            url: (lang === 'en' ? whole.sources.aug.en : whole.sources.aug).url,
            archive: (lang === 'en' ? whole.sources.aug.en : whole.sources.aug).archive,
          });
          expect(Object.values(bundle[file].sources).every((source) => !Object.hasOwn(/** @type {object} */ (source), 'en'))).toBe(true);
        } else {
          expect(bundle[file], file).toEqual(coreContent(file, whole));
          if (lazy.includes(file)) expect(JSON.stringify(bundle[file]).length, file).toBeLessThan(JSON.stringify(whole).length / 4);
        }
      }
      expect(bundle['rooms/devroom/scene.json']).toEqual(JSON.parse(read(dist, 'content/rooms/devroom/scene.json')));
      expect(js).toContain(JSON.stringify(`/bundle/${bundleFile}`));
      const html = read(dist, page);
      expect(html.match(/<link rel="preload" href="\/bundle\/[^"]+" as="fetch" crossorigin(?:="")?>/g), page)
        .toEqual([expect.stringContaining(`href="/bundle/${bundleFile}" as="fetch" crossorigin`)]);
      const head = parse(html).childNodes.filter(defaultTreeAdapter.isElementNode).find((n) => n.tagName === 'html')
        ?.childNodes.filter(defaultTreeAdapter.isElementNode).find((n) => n.tagName === 'head');
      const links = (head?.childNodes.filter(defaultTreeAdapter.isElementNode) ?? []).filter((n) => n.tagName === 'link');
      const fontIdx = links.findIndex((n) => n.attrs.some((a) => a.name === 'rel' && a.value === 'preload') && n.attrs.some((a) => a.name === 'as' && a.value === 'font'));
      const fetchIdx = links.findIndex((n) => n.attrs.some((a) => a.name === 'rel' && a.value === 'preload') && n.attrs.some((a) => a.name === 'as' && a.value === 'fetch'));
      const cssIdx = links.findIndex((n) => n.attrs.some((a) => a.name === 'rel' && a.value === 'stylesheet'));
      expect(fontIdx, page).toBeGreaterThan(-1);
      expect(fetchIdx, page).toBe(fontIdx + 1);
      expect(fetchIdx, page).toBeLessThan(cssIdx);
    }
    // 標題背景圖在原始版與兩個發行版入口都標了 fetchpriority="high"。
    for (const [dir, page] of [[source, 'index.html'], [dist, 'index.html'], [dist, 'en/index.html']]) {
      expect(read(dir, page), `${dir}/${page}`).toMatch(/<img class="title-bg"[^>]*fetchpriority="high"/);
    }
  });

  it('進小房間前只載當前語言的完整內容：帶雜湊、網址在 JS 裡、入口頁不預載', () => {
    for (const lang of LANGS) {
      const other = lang === 'en' ? 'zh-TW' : 'en';
      const chunkFile = readdirSync(join(dist, 'bundle')).find((file) => file.startsWith(`devroom-${lang}-`)) ?? '';
      const text = read(dist, `bundle/${chunkFile}`);
      expect(chunkFile).toBe(`devroom-${lang}-${createHash('sha256').update(text).digest('hex').slice(0, 12)}.json`);
      const chunk = JSON.parse(text);
      expect(Object.keys(chunk).sort()).toEqual(Object.keys(LAZY_CONTENT.devroom).filter((path) => !path.endsWith(`/${other}.json`)).sort());
      expect(chunk[`rooms/devroom/${lang}.json`]).toBeDefined();
      for (const file of Object.keys(chunk)) expect(chunk[file], file).toEqual(JSON.parse(read(dist, `content/${file}`)));
      expect(read(dist, `js/${mainJs()}`)).toContain(JSON.stringify(`/bundle/${chunkFile}`));
      for (const page of ['index.html', 'en/index.html']) expect(read(dist, page), page).not.toContain(chunkFile);
      expect(text).not.toContain('謝幕');
    }
  });
});

describe('發行版建置：入口頁面、統計與徽章', () => {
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

      const noscript = read(dir, path).match(/<noscript>([\s\S]*?)<\/noscript>/)?.[1] ?? '';
      expect(noscript, `${dir}/${path}`).toContain('這個遊戲需要啟用 JavaScript 才能遊玩。');
      expect(noscript, `${dir}/${path}`).toContain('This game requires JavaScript to play.');
      if (english) {
        expect(noscript.indexOf('This game requires JavaScript')).toBeLessThan(noscript.indexOf('這個遊戲需要啟用 JavaScript'));
        expect(noscript).toContain('lang="zh-Hant-TW"');
      } else {
        expect(noscript.indexOf('這個遊戲需要啟用 JavaScript')).toBeLessThan(noscript.indexOf('This game requires JavaScript'));
        expect(noscript).toContain('lang="en"');
      }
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
    const js = mainJs();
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
});

describe('發行版建置：字典編碼與省略的開發資料', () => {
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

  it('HTML 只引用主程式一個帶雜湊的 JS 與帶雜湊的 CSS，輸出省略一般註解及開發資料', () => {
    const html = read(dist, 'index.html');
    const jsFiles = jsNames();
    const cssFiles = readdirSync(join(dist, 'css'));
    const linter = new Linter();
    const main = mainJs();
    expect(main).toMatch(/^main-[a-f0-9]{12}\.js$/);
    for (const page of [html, read(dist, 'en/index.html')]) {
      expect(page.match(/<script type="module"[^>]*>/g)).toEqual([`<script type="module" src="/js/${main}">`]);
      expect(page).not.toContain('modulepreload');
      for (const file of jsFiles.filter((file) => file !== main)) expect(page, file).not.toContain(file);
    }
    expect(html).not.toContain('<!--');
    const scripts = jsFiles.map((file) => read(dist, `js/${file}`));
    for (const [i, js] of scripts.entries()) {
      expect(js, jsFiles[i]).not.toContain('/__lb1/');
      expect(linter.verify(js, { languageOptions: { sourceType: 'module' } }), jsFiles[i]).toEqual([]);
      const comments = linter.getSourceCode()?.getAllComments() ?? [];
      expect(comments.filter(({ value }) => !/^!|@license\b|@preserve\b/.test(value)), jsFiles[i]).toEqual([]);
    }
    for (const file of cssFiles) {
      expect(file).toMatch(/-[a-f0-9]{12}\.css$/);
      expect(html.includes(`/css/${file}`) || scripts.some((js) => js.includes(`/css/${file}`)), file).toBe(true);
      expect(read(dist, `css/${file}`)).not.toContain('/*');
    }
    expect(existsSync(join(dist, 'content/schema'))).toBe(false);
    expect(existsSync(join(dist, 'audio/CREDITS.md'))).toBe(false);
    expect(readdirSync(dist, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.map'))).toEqual([]);
  });

  it('程式分成主程式與進場景才載的幾包：主程式不靜態 import 別的檔，晚載的只從主程式拿共用的東西', () => {
    const jsFiles = jsNames();
    const hash = jsSetHash();
    // 整組共用一個雜湊（檔名互相引用成一圈），照內容重算得出同一個。
    expect(jsFiles).toEqual([`devroom-${hash}.js`, `devroom-making-${hash}.js`, `main-${hash}.js`]);
    const [devroom, making, main] = jsFiles.map((file) => read(dist, `js/${file}`));
    /** @param {string} js */
    const staticImports = (js) => [...js.matchAll(/(?:\bfrom|\bimport)\s*"(\.\/[^"]+)"/g)].map((match) => match[1]);
    /** @param {string} js */
    const dynamicImports = (js) => [...js.matchAll(/\bimport\("(\.\/[^"]+)"\)/g)].map((match) => match[1]);
    // 開機只抓主程式一個檔：它沒有靜態 import，小房間那包要進房間才 import()。
    expect(staticImports(main)).toEqual([]);
    expect(dynamicImports(main)).toEqual([`./devroom-${hash}.js`]);
    expect(staticImports(devroom)).toEqual([`./main-${hash}.js`]);
    expect(dynamicImports(devroom)).toEqual([`./devroom-making-${hash}.js`]);
    expect(staticImports(making)).toEqual([`./main-${hash}.js`]);
    expect(dynamicImports(making)).toEqual([]);
    // 房間裡才用的程式不在主程式：留言本翻頁、數字牌、圖鑑的樣式類別只出現在小房間那一包，製作幕後連名字都不在主程式。
    for (const marker of ['dr-pager', 'dr-stats-row', 'dr-codex']) {
      expect(devroom, marker).toContain(marker);
      expect(main, marker).not.toContain(marker);
    }
    expect(making).toContain('"devroom-making"');
    expect(main).not.toContain('devroom-making');
    // 單張圖的對照表：小房間展示圖的那份只在小房間那一包（主程式裡沒有那些檔名），製作幕後那一包沒有對照表。
    expect(Object.keys(assetTable(devroom) ?? {})).toContain('devroom/books/book-1.png');
    expect(main).not.toContain('devroom/books/book-1.png');
    expect(assetTable(making)).toBeNull();
    // 小房間那包至少 40 KB 不在開機的下載裡。
    expect(devroom.length).toBeGreaterThan(40_000);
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
