// @ts-check
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build, transform } from 'esbuild';
import { LANGS } from '../public/js/engine/i18n.js';
import { encodeText } from '../public/js/engine/text-codec.js';
import { dictionaryPaths } from '../public/js/game/content.js';
import { belongsToLanguage, coreContent, LAZY_CONTENT } from '../public/js/game/content-bundle.js';
import { buildVersion } from './build-version.mjs';
import { importMain, lazyEntries, nameChunks, splitAssets } from './js-chunks.mjs';
import { englishPage } from './og-page.mjs';
import { canvasImage, smallerImage } from './webp.mjs';
import { hashedAsset } from '../public/js/engine/assets.js';
import { TITLE_SPRITES } from '../public/js/ui/title.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = join(root, 'public');
const entry = 'js/main.js';
const notes = {
  'zh-TW': '你找到藏在字典裡的留言了。城裡還有更多驚喜，等你親自發現。',
  en: 'You found a note tucked into the dictionary. There are more surprises waiting in the city.',
};

/** @param {string} dir */
function filesIn(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((file) => file.isFile())
    .map((file) => relative(dir, join(file.parentPath, file.name)).split(sep).join('/'))
    .filter((file) => !file.split('/').some((part) => part === '.wrangler' || part === '.DS_Store'))
    .sort();
}

/** @param {Map<string, Record<string, any>>} content */
function encodeAchievements(content) {
  const { achievements } = /** @type {import('../types/content').AchievementsData} */ (content.get('content/shared/data/achievements.json'));
  const index = /** @type {import('../types/content').ContentIndex} */ (content.get('content/index.json'));
  const phrases = new Set();
  for (const lang of LANGS) {
    const dictionaries = dictionaryPaths(index, lang).map((path) => content.get(`content/${path}`));
    /** @param {string} key */
    const encodeKey = (key) => {
      const path = key.split('.');
      const leaf = /** @type {string} */ (path.pop());
      for (const dict of dictionaries) {
        const parent = path.reduce((node, segment) => node?.[segment], dict);
        if (!parent) continue;
        const value = parent[leaf];
        if (typeof value !== 'string') continue;
        parent[leaf] = encodeText(value);
        return value;
      }
      throw new Error(`成就缺字：${lang} ${key}`);
    };
    for (const item of achievements) {
      phrases.add(encodeKey(item.title));
      phrases.add(encodeKey(item.body));
    }
    phrases.add(encodeKey('ach.platinum.clue'));
    const dictionary = content.get(`content/shared/i18n/${lang}/achievements.json`);
    if (dictionary) dictionary._note = notes[lang];
  }
  return [...phrases].filter(Boolean);
}

/**
 * 相同用語也可能出現在一般台詞或活動資料，例如「謝幕」與活動開始時間。
 * 以 JSON 的跳脫字元寫這些用語，JSON.parse 仍會還原原字。
 * @param {Record<string, any>} data
 * @param {RegExp} phrasePattern
 */
function stringifyContent(data, phrasePattern) {
  return JSON.stringify(data).replace(/"(?:[^"\\]|\\.)*"/g, (token) => {
    const value = /** @type {string} */ (JSON.parse(token));
    const parts = value.split(phrasePattern);
    if (parts.length === 1) return token;
    const escaped = parts.map((part, index) => index % 2 === 0
      ? JSON.stringify(part).slice(1, -1)
      : part.split('').map((ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`).join(''));
    return `"${escaped.join('')}"`;
  });
}

/** @param {string} dir @param {string[]} files */
function sizes(dir, files, gzip = false) {
  const totals = { HTML: 0, JS: 0, CSS: 0, JSON: 0, 總計: 0 };
  for (const file of files) {
    const bytes = gzip && /\.(html|js|css|json|svg)$/.test(file)
      ? gzipSync(readFileSync(join(dir, file)), { level: 9 }).length : statSync(join(dir, file)).size;
    totals.總計 += bytes;
    if (file.endsWith('.html')) totals.HTML += bytes;
    if (file.endsWith('.js')) totals.JS += bytes;
    if (file.endsWith('.css')) totals.CSS += bytes;
    if (file.endsWith('.json')) totals.JSON += bytes;
  }
  return totals;
}

/** @param {string} html */
function minifyHtml(html) {
  // 保留原樣顯示的文字與標籤間的分隔空白。
  return html.replace(/<(pre|textarea|script|style)\b[^>]*>[\s\S]*?<\/\1>|<!--[\s\S]*?-->|>[ \t\r\n]+(?=<)/gi,
    (token) => token.startsWith('<!--') ? '' : token.startsWith('>') ? '> ' : token).trim();
}

/** 程式直接讀的單張圖：public/assets/ 底下除了合圖以外的 PNG。 */
const IMAGE = /^assets\/(?!atlas\/).+\.png$/;
/** 只有開發者的小房間會查的單張圖（面板裡展示的大圖，devroom.json 的 assetBase 底下）：對照表裡這個資料夾的跟著小房間那一包走。 */
const ROOM_IMAGES = 'devroom/';
/** 入口頁裡直接用 <link> 載的樣式表（連同前面的換行與縮排）；第 1 組是 public/ 底下的路徑。 */
const CORE_STYLESHEET = /\n[ \t]*<link rel="stylesheet" href="\/(css\/[^"]+\.css)">/g;
/** 合起來的那一張（寫出來時檔名帶內容雜湊）。 */
const CORE_CSS = 'css/core.css';
/** 404 頁與它的樣式表：檔名不變，只把字型換成帶雜湊的網址。 */
const NOT_FOUND_PAGE = ['404.html', '404.css'];

/**
 * 單張圖轉無損 WebP（較小時）、改名成內容雜湊，放到 assets/hashed/ 底下。
 * 轉好的檔完全相同（像素一樣）的圖只輸出一份：照路徑排序的第一張輸出，其他的在對照表裡指到它（「=原路徑」）。
 * 回傳給 engine/assets.js 的對照表：public/assets/ 底下的原路徑 → 「雜湊」（WebP）、「雜湊.png」或「=另一張的原路徑」。
 * @param {string[]} sourceFiles
 * @param {(file: string, contents: string | Uint8Array) => string} writeHashed
 */
async function hashImages(sourceFiles, writeHashed) {
  /** @type {Record<string, string>} */
  const table = {};
  /** @type {Map<string, string>} 轉好的檔的雜湊 → 第一張的原路徑 */
  const firstOf = new Map();
  const images = sourceFiles.filter((file) => IMAGE.test(file));
  const converted = await Promise.all(images.map((file) => smallerImage(readFileSync(join(source, file)))));
  images.forEach((file, i) => {
    const { ext, bytes } = converted[i];
    const path = file.replace(/^assets\//, '');
    const digest = `${ext}:${createHash('sha256').update(bytes).digest('hex')}`;
    const first = firstOf.get(digest);
    if (first) {
      table[path] = `=${first}`;
      return;
    }
    firstOf.set(digest, path);
    const written = writeHashed(`assets/hashed/${path.replace(/\.png$/, ext)}`, bytes);
    const hash = written.slice(written.lastIndexOf('-') + 1, -ext.length);
    table[path] = ext === '.webp' ? hash : `${hash}${ext}`;
    if (hashedAsset(table, `/${file}`) !== written) throw new Error(`圖片路徑對不上：${file}`);
  });
  return table;
}

/**
 * 單張圖的對照表放進程式：小房間展示圖的那些只放進小房間那一包（__ASSETS_DEVROOM__，features/devroom/ui.js 查），
 * 其他的在主程式（__ASSETS__，engine/assets.js 查）。CSS、HTML 與圖檔清單在建置時就換好了，用的是整張表。
 * 小房間那份給的是 JSON 字串（用的地方自己 JSON.parse）：esbuild 會把值是物件的常數提出來、所有入口共用，
 * 分包之後就落在主程式；字串才會留在用到它的那個檔裡。
 * @param {Record<string, string>} images hashImages 的對照表
 */
function assetDefines(images) {
  const { core, late } = splitAssets(images, ROOM_IMAGES);
  return { __ASSETS__: JSON.stringify(core), __ASSETS_DEVROOM__: JSON.stringify(JSON.stringify(late)) };
}

/**
 * 文字裡的 /assets/<單張圖>.png 換成發行版的網址（CSS、HTML）。
 * @param {string} text @param {Record<string, string>} table
 */
const updateImagePaths = (text, table) => text.replace(/\/assets\/[\w./-]+\.png\b/g, (url) => hashedAsset(table, url));

/**
 * 文字裡的 /fonts/<字型>.woff2 換成帶內容雜湊的 /fonts/hashed/ 網址（CSS、HTML）；用到哪個才寫哪個。
 * 已雜湊的子集不重複留在 dist/fonts/，credits.json 的路徑也會同步改寫；完整字型 Cubic_11.woff2 與授權檔仍留在 fonts/。
 * @param {(file: string, contents: string | Uint8Array) => string} writeHashed
 */
function fontHasher(writeHashed) {
  /** @type {Map<string, string>} */
  const paths = new Map();
  /** @param {string} text */
  const replace = (text) => text.replace(/\/fonts\/[\w.-]+\.woff2\b/g, (url) => {
    if (!paths.has(url)) paths.set(url, writeHashed(`fonts/hashed${url.slice('/fonts'.length)}`, readFileSync(join(source, url.slice(1)))));
    return /** @type {string} */ (paths.get(url));
  });
  return { paths, replace };
}

/**
 * @param {string[]} sourceFiles
 * @param {(file: string, contents: string | Uint8Array) => string} writeHashed
 * @param {(file: string, contents: string) => void} write
 * @param {Record<string, string>} images hashImages 的對照表
 */
async function hashMedia(sourceFiles, writeHashed, write, images) {
  const audioPaths = new Map();
  const atlasPaths = new Map();
  for (const file of sourceFiles) {
    if (/^audio\/.*\.(mp3|wav|ogg|flac)$/.test(file)) {
      audioPaths.set(`/${file}`, writeHashed(file.replace('audio/', 'audio/hashed/'), readFileSync(join(source, file))));
    }
  }
  // 合圖跟單張圖一樣轉無損 WebP（比較小時），但有半透明像素的留 PNG（見 webp.mjs 的 canvasImage）；合圖的 JSON 指到轉好的檔。
  const atlasImages = sourceFiles.filter((file) => /^assets\/atlas\/[^/]+\.png$/.test(file));
  const atlasConverted = await Promise.all(atlasImages.map((file) => canvasImage(readFileSync(join(source, file)))));
  atlasImages.forEach((file, i) => {
    const { ext, bytes } = atlasConverted[i];
    atlasPaths.set(file.replace('assets/', ''), writeHashed(file.replace('atlas/', 'atlas/hashed/').replace(/\.png$/, ext), bytes));
  });
  for (const file of sourceFiles.filter((file) => /^assets\/atlas\/[^/]+\.json$/.test(file))) {
    const data = JSON.parse(readFileSync(join(source, file), 'utf8'));
    const image = atlasPaths.get(`atlas/${data.meta.image}`);
    if (!image) throw new Error(`合圖缺少圖片：${file}`);
    data.meta.image = basename(image);
    const path = writeHashed(file.replace('atlas/', 'atlas/hashed/'), JSON.stringify(data));
    atlasPaths.set(file.replace('assets/', ''), path.replace('/assets/', ''));
  }
  const manifestPath = 'assets/manifest.json';
  const manifest = JSON.parse(readFileSync(join(source, manifestPath), 'utf8'));
  for (const [key, value] of Object.entries(manifest)) {
    // 單張圖的鍵（字串或 { file }）換成發行版的絕對網址；sprites.js 看到 / 開頭就不加 assets/。
    const file = typeof value === 'string' ? value : value.file;
    if (typeof file === 'string' && !file.startsWith('/')) {
      const hashed = hashedAsset(images, `/assets/${file}`);
      if (hashed === `/assets/${file}`) throw new Error(`manifest 的圖沒有雜湊：${key} ${file}`);
      if (typeof value === 'string') manifest[key] = hashed;
      else value.file = hashed;
    }
  }
  for (const entry of Object.values(manifest)) {
    const { atlas } = /** @type {{ atlas?: string }} */ (entry);
    if (atlas) {
      const hashed = atlasPaths.get(atlas);
      if (!hashed) throw new Error(`找不到合圖：${atlas}`);
      /** @type {{ atlas: string }} */ (entry).atlas = hashed;
    }
  }
  write(manifestPath, JSON.stringify(manifest));
  return { audioPaths, manifestPath, manifest };
}

/**
 * 標題畫面要的合圖（ui/title.js 的 TITLE_SPRITES 所在的那幾張）：資料檔與圖的網址，給入口頁 preload。
 * 這樣它們跟程式、內容合成檔同時開始下載，不用等程式跑起來才一段一段抓。
 * @param {Record<string, any>} manifest 發行版的清單（合圖路徑已經帶雜湊）
 * @param {string} stage 建置中的輸出資料夾
 * @returns {{ json: string, image: string }[]}
 */
function titleAtlases(manifest, stage) {
  const atlases = new Set(TITLE_SPRITES.map((key) => {
    const atlas = manifest[key]?.atlas;
    if (!atlas) throw new Error(`標題畫面的圖不在合圖裡：${key}`);
    return /** @type {string} */ (atlas);
  }));
  return [...atlases].map((atlas) => {
    const data = JSON.parse(readFileSync(join(stage, 'assets', atlas), 'utf8'));
    return { json: `/assets/${atlas}`, image: `/assets/${dirname(atlas)}/${data.meta.image}` };
  });
}

/**
 * 樣式表：入口頁直接用 <link> 載的（一開始就要的）照順序合成一張，首次繪製只等一個請求；
 * 其他的（入口頁用 <meta name="stylesheet"> 標出來、執行中才載的）各自一張。都壓過、檔名帶內容雜湊。
 * @param {string[]} sourceFiles public/ 底下所有的檔
 * @param {(file: string, contents: string | Uint8Array) => string} writeHashed
 * @param {(text: string) => string} updatePaths 把樣式表裡的圖與字型換成發行版的網址
 * @returns {Promise<{ cssPaths: Map<string, string>, html: string }>} 各自一張的網址對照，與 <link> 換成合成檔的入口頁
 */
async function hashStyles(sourceFiles, writeHashed, updatePaths) {
  const sourceHtml = readFileSync(join(source, 'index.html'), 'utf8');
  /** @param {string} file */
  const cssSource = (file) => updatePaths(readFileSync(join(source, file), 'utf8'));
  const coreCss = [...sourceHtml.matchAll(CORE_STYLESHEET)].map((match) => match[1]);
  if (!coreCss.length) throw new Error('index.html 找不到一開始就要載的樣式表');
  const core = await transform(coreCss.map((file) => cssSource(file)).join('\n'), { loader: 'css', sourcefile: CORE_CSS, minify: true });
  const corePath = writeHashed(CORE_CSS, core.code);
  const lazy = sourceFiles.filter((file) => file.startsWith('css/') && file.endsWith('.css') && !coreCss.includes(file));
  const cssPaths = new Map(await Promise.all(lazy.map(async (file) => {
    const { code } = await transform(cssSource(file), { loader: 'css', sourcefile: file, minify: true });
    return /** @type {const} */ ([`/${file}`, writeHashed(file, code)]);
  })));
  let linked = false;
  const html = sourceHtml.replace(CORE_STYLESHEET, () => {
    if (linked) return '';
    linked = true;
    return `\n  <link rel="stylesheet" href="${corePath}">`;
  });
  return { cssPaths, html };
}

/**
 * 內容合成檔（鍵是相對於 content/ 的路徑），檔名帶內容雜湊、永久快取；個別的檔留著，合成檔載不到時退回去讀。
 * - 核心（bundle/content-<語言>-*.json）：當前語言的字典加共用資料。晚載的檔只留房間以外也會讀的欄位。
 * - 進場景前才載的（bundle/<包名>-<語言>-*.json）：那一包的完整共用資料與當前語言的字典。
 * @param {Map<string, Record<string, any>>} content 檔案路徑（content/…）→ 內容
 * @param {RegExp} phrasePattern
 * @param {(file: string, contents: string | Uint8Array) => string} writeHashed
 */
function bundleContent(content, phrasePattern, writeHashed) {
  const files = [...content].map(([file, data]) => /** @type {const} */ ([file.slice('content/'.length), data]));
  const contentPaths = Object.fromEntries(LANGS.map((lang) => {
    const core = Object.fromEntries(files.filter(([path]) => belongsToLanguage(path, lang))
      .map(([path, data]) => [path, coreContent(path, localizeData(path, data, lang))]));
    return [lang, writeHashed(`bundle/content-${lang}.json`, stringifyContent(core, phrasePattern))];
  }));
  const contentChunks = Object.fromEntries(Object.entries(LAZY_CONTENT).map(([name, paths]) => {
    const files = Object.keys(paths).map((path) => {
      const data = content.get(`content/${path}`);
      if (!data) throw new Error(`晚載的內容檔不存在：${name} ${path}`);
      return /** @type {const} */ ([path, data]);
    });
    return [name, Object.fromEntries(LANGS.map((lang) => {
      const chunk = Object.fromEntries(files.filter(([path]) => belongsToLanguage(path, lang)));
      return [lang, writeHashed(`bundle/${name}-${lang}.json`, stringifyContent(chunk, phrasePattern))];
    }))];
  }));
  return { contentPaths, contentChunks };
}

/** 素材說明、回饋表單、證據來源的連結有語言版本。個別 JSON 仍保留原格式，開發版與退回逐檔讀取時使用。
 * @param {string} path @param {Record<string, any>} data @param {typeof LANGS[number]} lang
 */
function localizeData(path, data, lang) {
  if (path === 'shared/credits.json') {
    const { feedback, items } = data;
    return {
      ...data,
      ...(feedback && { feedback: { ...feedback, forms: { [lang]: feedback.forms[lang] } } }),
      items: items.map((/** @type {Record<string, any>} */ item) => {
        const localized = { ...item };
        for (const key of ['title', 'note', 'changes']) {
          const value = item[key];
          if (value && typeof value === 'object') localized[key] = value[lang] ?? value['zh-TW'];
        }
        return localized;
      }),
    };
  }
  if (path === 'shared/data/cards.json') {
    const sources = Object.fromEntries(Object.entries(data.sources).map(([id, { en, ...source }]) => [
      id, lang === 'en' && en ? { name: source.name, ...en } : source,
    ]));
    return { ...data, sources };
  }
  return data;
}

/**
 * 程式打包：主入口一個檔，用 import() 載的模組各自一個檔、呼叫時才下載（功能清單的 lazyFeatures、小房間的製作幕後）。
 * 包兩次：第一次找出哪些模組是 import() 晚載的，第二次讓它們都 import 主入口（為什麼：見 js-chunks.mjs 的 importMain）。
 * @param {Record<string, string>} define 建置時放進程式的常數
 * @param {(text: string) => string} updateCssPaths 執行中才載的樣式表換成帶雜湊的網址（和 HTML 用同一份路徑對照）
 * @param {(file: string, contents: string) => void} write 寫到輸出資料夾（檔都寫在 js/ 底下）
 * @returns {Promise<{ script: string, preloads: string[] }>} 入口頁要載的那個檔、要一起預載的檔（檔名，不含資料夾）
 */
async function bundleScripts(define, updateCssPaths, write) {
  const mainPath = join(source, entry);
  /** @param {Set<string>} lazy 開頭要補「import 主入口」的模組 */
  const run = (lazy) => build({
    absWorkingDir: source,
    entryPoints: [entry],
    bundle: true,
    minify: true,
    define,
    format: 'esm',
    splitting: true,
    outdir: join(source, 'js'),
    entryNames: '[name]-[hash]',
    chunkNames: '[name]-[hash]',
    metafile: true,
    sourcemap: false,
    write: false,
    plugins: [{
      name: 'source',
      setup(builder) {
        builder.onLoad({ filter: /\.js$/ }, ({ path }) => {
          const text = updateCssPaths(readFileSync(path, 'utf8'));
          return { contents: lazy.has(path) ? importMain(text, mainPath) : text, loader: 'js' };
        });
      },
    }],
  });
  const { outputFiles, metafile } = await run(lazyEntries((await run(new Set())).metafile, source));
  const { files, script, preloads } = nameChunks(outputFiles, metafile, { dir: source, entry });
  for (const { name, text } of files) write(`js/${name}`, text);
  return { script, preloads };
}

/**
 * 入口頁的主程式 <script> 換成打包好的那個檔；它靜態 import 的檔（平常沒有，見 js-chunks.mjs 的 nameChunks）在前面加 modulepreload。
 * @param {string} html @param {{ script: string, preloads: string[] }} chunks
 */
function linkScripts(html, { script, preloads }) {
  const tag = `<script type="module" src="/${entry}"></script>`;
  if (!html.includes(tag)) throw new Error('index.html 找不到主程式的 <script>');
  const links = preloads.map((name) => `<link rel="modulepreload" href="/js/${name}">\n  `).join('');
  return html.replace(tag, `${links}<script type="module" src="/js/${script}"></script>`);
}

/** @param {string} out */
export async function buildSite(out = join(root, 'dist')) {
  const sourceFiles = filesIn(source);
  mkdirSync(dirname(out), { recursive: true });
  const stage = mkdtempSync(join(dirname(out), '.pixel-postmortem-build-'));
  /** @param {string} file @param {string | Uint8Array} [contents] */
  function write(file, contents) {
    const destination = join(stage, file);
    mkdirSync(dirname(destination), { recursive: true });
    if (contents === undefined) copyFileSync(join(source, file), destination);
    else writeFileSync(destination, contents);
  }
  /** @param {string} file @param {string | Uint8Array} contents */
  function writeHashed(file, contents) {
    const ext = extname(file);
    const hash = createHash('sha256').update(contents).digest('hex').slice(0, 12);
    const output = `${file.slice(0, -ext.length)}-${hash}${ext}`;
    write(output, contents);
    return `/${output}`;
  }

  try {
    const version = buildVersion(root);
    const images = await hashImages(sourceFiles, writeHashed);
    const { audioPaths, manifestPath, manifest } = await hashMedia(sourceFiles, writeHashed, write, images);
    const { paths: fontPaths, replace: updateFontPaths } = fontHasher(writeHashed);
    const { cssPaths, html: sourceHtml } = await hashStyles(sourceFiles, writeHashed, (text) => updateFontPaths(updateImagePaths(text, images)));
    const htmlWithFonts = updateFontPaths(sourceHtml);
    /** @type {Map<string, Record<string, any>>} */
    const content = new Map();
    for (const file of sourceFiles) {
      if (file.startsWith('content/schema/') || file === 'audio/CREDITS.md') continue;
      if (file === manifestPath || file.startsWith('assets/atlas/') || audioPaths.has(`/${file}`) || fontPaths.has(`/${file}`) || IMAGE.test(file)) continue;
      if (file === 'index.html' || file.startsWith('js/') || file.startsWith('css/')) continue;
      if (file.startsWith('content/') && file.endsWith('.json')) {
        const { $schema, ...data } = JSON.parse(readFileSync(join(source, file), 'utf8'), (_key, value) => (
          typeof value === 'string' ? audioPaths.get(value) ?? fontPaths.get(value) ?? value : value
        ));
        content.set(file, data);
      } else if (file === '_headers') {
        // dist/js、dist/css 只有帶雜湊的檔，才加一年 immutable；開發時的 public/js、public/css 是固定檔名，不能快取一年。
        const rules = ['/js/*', '/css/*'].map((path) => `${path}\n  Cache-Control: public, max-age=31536000, immutable\n`).join('\n');
        write(file, `${readFileSync(join(source, file), 'utf8').trimEnd()}\n\n${rules}`);
      } else if (NOT_FOUND_PAGE.includes(file)) write(file, updateFontPaths(readFileSync(join(source, file), 'utf8')));
      else write(file);
    }
    const phrases = encodeAchievements(content).sort((a, b) => b.length - a.length);
    const phrasePattern = new RegExp(`(${phrases.map((phrase) => phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g');
    for (const [file, data] of content) write(file, stringifyContent(data, phrasePattern));
    const { contentPaths, contentChunks } = bundleContent(content, phrasePattern, writeHashed);

    /** @param {string} text */
    const updateCssPaths = (text) => text.replace(/(['"])(\/css\/[^'"\n]+\.css)\1/g, (match, quote, url) => {
      const hashed = cssPaths.get(url);
      return hashed ? `${quote}${hashed}${quote}` : match;
    });

    // 圖檔清單直接放進程式，開機少一個請求；dist/assets/manifest.json 照樣寫出來給測試與工具查，遊戲不讀它。
    const chunks = await bundleScripts({
      __BUILD__: JSON.stringify(version), ...assetDefines(images), __CONTENT__: JSON.stringify(contentPaths),
      __CONTENT_CHUNKS__: JSON.stringify(contentChunks), __MANIFEST__: JSON.stringify(manifest),
    }, updateCssPaths, write);
    const linkedHtml = linkScripts(updateImagePaths(updateCssPaths(htmlWithFonts), images), chunks);
    // 內容合成檔在 HTML 就開始下載，緊跟在標題字型 preload 之後；crossorigin 讓預載的請求模式跟 contentFetcher 的 fetch 一致，才會被重用。
    const titlePreload = /<link rel="preload" href="\/fonts\/hashed\/Cubic_11-title-[^"]+" as="font" type="font\/woff2" crossorigin>/;
    if (!titlePreload.test(linkedHtml)) throw new Error('index.html 找不到標題字型 preload');
    // 標題要的合圖（資料檔與圖）也一起預載：圖的請求不帶 crossorigin，跟 sprites.js 用 Image 載的方式一致。
    const atlasPreloads = titleAtlases(manifest, stage).map(({ json, image }) => (
      `\n  <link rel="preload" href="${json}" as="fetch" crossorigin>\n  <link rel="preload" href="${image}" as="image">`)).join('');
    const preloadContent = (/** @type {typeof LANGS[number]} */ lang) => linkedHtml.replace(titlePreload,
      `$&\n  <link rel="preload" href="${contentPaths[lang]}" as="fetch" crossorigin>${atlasPreloads}`);
    write('index.html', minifyHtml(preloadContent('zh-TW')));
    write('en/index.html', minifyHtml(englishPage(preloadContent('en'))));
    if (!existsSync(join(stage, 'LICENSE'))) copyFileSync(join(root, 'LICENSE'), join(stage, 'LICENSE'));

    const before = sizes(source, sourceFiles);
    const after = sizes(stage, filesIn(stage));
    rmSync(out, { recursive: true, force: true });
    renameSync(stage, out);
    return { before, after };
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { before, after } = await buildSite();
  const dist = join(root, 'dist');
  const compressed = sizes(dist, filesIn(dist), true);
  console.log('建置完成：dist/（位元組，gzip -9 逐檔壓文字，圖與字型等二進位照原大小）');
  for (const name of /** @type {const} */ (['HTML', 'JS', 'CSS', 'JSON', '總計'])) {
    const change = (after[name] / before[name] - 1) * 100;
    const percent = `${change > 0 ? '+' : ''}${change.toFixed(1)}%`;
    console.log(`${name.padEnd(4)} ${before[name].toLocaleString('en-US')} → ${after[name].toLocaleString('en-US')}（${percent}） gzip ${compressed[name].toLocaleString('en-US')}`);
  }
}
