// @ts-check
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { defaultTreeAdapter, parse } from 'parse5';
import { gzipSync } from 'node:zlib';
import { openSprites } from '../../public/js/engine/sprites.js';
import { sceneSprites } from '../../public/js/game/travel.js';
import { bootContent } from './boot-content.js';

/** @param {string} dir @param {string} path */
const read = (dir, path) => readFileSync(join(dir, path), 'utf8');

// 跟 scripts/first-load.mjs 同口徑：逐檔 gzip -9，二進位照原大小。只算同站、無存檔且語言符合入口的冷啟動。
/** @param {string} dist @param {string} path */
function transferBytes(dist, path) {
  const bytes = readFileSync(join(dist, path));
  return /\.(html|css|js|json|svg)$/.test(path) ? gzipSync(bytes, { level: 9 }).length : bytes.length;
}

/** @param {string} dist @param {string} page */
function entryResources(dist, page) {
  const boot = new Set([page]);
  /** @type {Set<string>} */
  const idle = new Set();
  /** @type {string[]} */
  const preloads = [];
  const referenced = new Set(boot);
  const headers = [...read(dist, '_headers').matchAll(/^(\/\S*)\n {2}Cache-Control: .+$/gm)].map((m) => m[1]);
  const nodes = parse(read(dist, page)).childNodes.filter(defaultTreeAdapter.isElementNode);
  for (const node of nodes) {
    nodes.push(...node.childNodes.filter(defaultTreeAdapter.isElementNode));
    const attr = Object.fromEntries(node.attrs.map(({ name, value }) => [name, value]));
    const style = node.tagName === 'meta' && attr.name === 'stylesheet';
    const url = style ? attr.content : attr.src ?? (node.tagName === 'link' && attr.href);
    if (!url) continue;
    const { origin, pathname } = new URL(url, 'https://local.test' + page);
    if (origin !== 'https://local.test') continue;
    referenced.add(pathname);
    if (attr.rel === 'preload') preloads.push(pathname);
    if (style) {
      if (attr['data-when'].split(/\s+/).includes('game')) idle.add(pathname);
    } else if (attr.rel !== 'apple-touch-icon') boot.add(pathname);
  }
  const uncached = [...referenced].filter((path) => !headers.some((rule) =>
    rule.endsWith('*') ? path.startsWith(rule.slice(0, -1)) : path === rule));
  return { boot, idle, uncached, preloads };
}

/** @param {string} dist @param {string} page */
export async function firstLoad(dist, page) {
  const { boot, idle, uncached, preloads } = entryResources(dist, page);
  // main.js 在 title.render() 前就開始抓遊戲字型與標題合圖，雖然按鈕不等它們，仍計入開機。
  const gameFonts = readdirSync(join(dist, 'fonts/hashed')).filter((name) => name.startsWith('Cubic_11-game-'));
  if (gameFonts.length !== 1) throw new Error('找不到唯一的遊戲字型');
  boot.add(`/fonts/hashed/${gameFonts[0]}`);

  // 標題閒置時 game.ready 先載 game 樣式與新存檔起始房間。合圖、背景與預載重疊時只算一次。
  const content = await bootContent();
  const sprites = await openSprites(undefined, undefined, JSON.parse(read(dist, 'assets/manifest.json')));
  for (const key of sceneSprites(content, sprites, content.start.scene)) {
    const meta = sprites.meta(key);
    if (meta?.atlas) {
      const path = `/assets/${meta.atlas}`;
      idle.add(path);
      idle.add(join(dirname(path), JSON.parse(read(dist, path)).meta.image));
    } else if (meta?.file) idle.add(meta.file);
  }
  const all = new Set([...boot, ...idle]);
  const sizes = new Map([...all].map((path) => [path, transferBytes(dist, path)]));
  /** @param {RegExp} pattern @param {Set<string>} [paths] */
  function kib(pattern, paths = boot) {
    const files = [...paths].filter((path) => pattern.test(path));
    if (!files.length) throw new Error(`找不到符合 ${pattern} 的開機資源`);
    return files.reduce((sum, path) => sum + (sizes.get(path) ?? 0), 0) / 1024;
  }
  return { all, kib, uncached, preloads };
}
