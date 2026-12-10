// @ts-check
/* global document:readonly, location:readonly, Image:readonly, DOMParser:readonly */
// 用現有美術與開場標誌重新合成分享圖，並拍一張本機連結卡片示意。
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, shot, startBrowser, startServer } from '../test/e2e/harness.js';
import { englishPage } from './og-page.mjs';

const server = await startServer();
let chrome;
try {
  chrome = await startBrowser();
  const page = await chrome.browser.newPage({ viewport: { width: 720, height: 540 }, locale: 'zh-TW' });
  const preview = '/__og-preview';
  await page.route(`${server.url}${preview}?mute=1`, (route) => route.fulfill({ contentType: 'text/html', body: `
    <!doctype html><html lang="zh-Hant-TW"><meta charset="utf-8"><title>分享預覽示意</title>
    <link rel="stylesheet" href="/css/tokens.css">
    <style>
      body { margin: 0; display: grid; place-items: center; min-height: 100vh; font: 15px/1.55 system-ui, sans-serif; background: #20222b; color: #e1e5ee; }
      main { width: 568px; }
      .link { color: #8acaf9; margin: 0 0 12px; }
      article { background: #303342; border: 1px solid #484b5d; border-inline-start: 4px solid #ffcd75; border-radius: 8px; overflow: hidden; }
      img { display: block; width: 100%; height: auto; }
      .details { padding: 15px 19px 17px; }
      .site { color: #b8bfce; font-size: 12px; }
      h1 { color: #f6f7fb; margin: 2px 0 5px; font-size: 20px; }
      p { margin: 0; }
    </style>
    <main><p class="link"></p><article><img width="1200" height="630" alt=""><div class="details"><div class="site"></div><h1></h1><p class="description"></p></div></article></main>
  ` }));
  await page.goto(`${server.url}${preview}?mute=1`);
  const covers = await page.evaluate(async () => {
    const { letterPieces, linePiece, lineSize, logoPalette } = /** @type {typeof import('../public/js/game/intro-logo.js')} */ (
      await import(`${location.origin}/js/game/intro-logo.js`));
    const [zh, en, intro, manifest] = await Promise.all([
      '/content/shared/i18n/zh-TW/core.json', '/content/shared/i18n/en/core.json',
      '/content/shared/i18n/zh-TW/intro.json', '/assets/manifest.json',
    ].map(async (path) => (await fetch(path)).json()));
    await document.fonts.load('12px "Cubic 11"', `${zh.game.subtitle} ${en.game.subtitle}`);
    /** @param {string} key */
    const loadImage = async (key) => {
      const entry = manifest[key];
      const image = new Image();
      image.src = `/assets/${typeof entry === 'string' ? entry : entry.file}`;
      await image.decode();
      return image;
    };
    const [plaza, robot, cloud, fragment] = await Promise.all(['room-festival', 'char-robot', 'char-cloud', 'fragment'].map(loadImage));
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 315;
    const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(plaza, 20, 6, 600, 315, 0, 0, 600, 315);
    const palette = logoPalette();
    ctx.fillStyle = 'rgba(26, 28, 44, 0.27)';
    ctx.fillRect(0, 0, 600, 315);
    const rows = /** @type {string[]} */ (intro.intro.logo.titleStacked.split('\n'));
    for (const [i, text] of rows.entries()) {
      const zoom = i === 0 ? 6 : 5;
      const pieces = letterPieces(text, { zoom, outline: 3, depth: 5 }, palette);
      const x = Math.round((600 - lineSize(text).w * zoom) / 2) - 3;
      const y = i === 0 ? 83 : 142;
      for (const piece of pieces) ctx.drawImage(piece.back, x + piece.x, y);
      for (const piece of pieces) ctx.drawImage(piece.face, x + piece.x, y);
    }
    // 兩個角色看向中間的碎片。地面陰影以同一像素尺寸分兩層畫。
    for (const x of [250, 350]) {
      ctx.fillStyle = 'rgba(26, 28, 44, 0.75)';
      ctx.fillRect(x - 23, 300, 46, 6);
      ctx.fillRect(x - 16, 298, 32, 10);
    }
    ctx.save();
    ctx.translate(250, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(robot, -32, 240, 64, 64);
    ctx.restore();
    ctx.drawImage(cloud, 318, 240, 64, 64);
    const frameWidth = fragment.width / manifest.fragment.frames;
    ctx.drawImage(fragment, 0, 0, frameWidth, fragment.height, 300 - frameWidth, 240, frameWidth * 2, fragment.height * 2);

    const output = document.createElement('canvas');
    output.width = 1200;
    output.height = 630;
    const out = /** @type {CanvasRenderingContext2D} */ (output.getContext('2d'));
    out.imageSmoothingEnabled = false;
    out.scale(2, 2);
    /** @param {string[]} lines */
    const cover = (lines) => {
      out.drawImage(canvas, 0, 0);
      for (const [index, text] of lines.entries()) {
        const piece = linePiece(text, { zoom: 2, outline: 2, depth: 0 }, [palette.paper, palette.paper], palette);
        const x = Math.round((600 - piece.w) / 2);
        const y = lines.length === 1 ? 203 : 194 + index * 22;
        out.drawImage(piece.back, x, y);
        out.drawImage(piece.face, x, y);
      }
      return output.toDataURL('image/png');
    };
    return { zh: cover([zh.game.subtitle, en.game.subtitle]), en: cover([en.game.subtitle]) };
  });
  const source = readFileSync(join(ROOT, 'public/index.html'), 'utf8');
  const screenshots = join(ROOT, 'docs/screenshots/OG1');
  for (const [suffix, html, cover] of [['', source, covers.zh], ['-en', englishPage(source), covers.en]]) {
    const png = Buffer.from(cover.split(',')[1], 'base64');
    writeFileSync(join(ROOT, `public/og-image${suffix}.png`), png);
    await page.evaluate(async ({ html, cover }) => {
      const sourcePage = new DOMParser().parseFromString(html, 'text/html');
      document.documentElement.lang = sourcePage.documentElement.lang;
      /** @param {string} name */
      const meta = (name) => sourcePage.head.querySelector(`meta[property="og:${name}"]`)?.getAttribute('content') ?? '';
      const url = meta('url');
      const fields = { '.link': url, '.site': new URL(url).host, h1: meta('title'), '.description': meta('description') };
      for (const [selector, value] of Object.entries(fields)) {
        const field = document.querySelector(selector);
        if (field) field.textContent = value;
      }
      const img = /** @type {HTMLImageElement} */ (document.querySelector('img'));
      img.src = cover;
      img.alt = meta('image:alt');
      await img.decode();
    }, { html, cover });
    await shot(page, screenshots, `preview${suffix}`);
    console.log(`og-image${suffix}.png ${png.length.toLocaleString('en-US')} 位元組`);
  }
} finally {
  await chrome?.stop();
  await server.stop();
}
