// Task RF9：public/assets/ 分資料夾＋合圖。成品要自己站得住（不讀 art/）：manifest、合圖的 JSON、合圖的 PNG、單張圖彼此對得上。
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { atlasCells, parseManifestEntry } from '../../public/js/engine/sprites.js';
import { decodePng } from '../helpers/png.js';
import { readJson } from '../helpers/content.js';

const ASSETS = new URL('../../public/assets/', import.meta.url);
const manifest = readJson('assets/manifest.json');
const FOLDERS = ['sprites/characters', 'props', 'items', 'hats', 'prizes', 'ui', 'rooms', 'photos', 'atlas', 'ach', 'devroom'];
/** 不打包、單張載入的（房間背景、魔法陣、樣式檔直接讀的九宮格外框）。 */
const STANDALONE = (/** @type {string} */ key) => key.startsWith('room-') || ['magic', 'ui-frame', 'ui-frame-gold'].includes(key);

/** @type {Map<string, any>} */
const atlases = new Map();
/** @param {string} file 相對 public/assets/ */
function atlas(file) {
  if (!atlases.has(file)) {
    const data = JSON.parse(readFileSync(new URL(file, ASSETS), 'utf8'));
    const dir = file.slice(0, file.lastIndexOf('/') + 1);
    atlases.set(file, { data, sheet: decodePng(readFileSync(new URL(`${dir}${data.meta.image}`, ASSETS))) });
  }
  return atlases.get(file);
}

/** @param {{ width: number, rgba: Uint8Array }} img @param {number} x @param {number} y */
const px = (img, x, y) => Array.from(img.rgba.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));
/** 透明像素的顏色不算（畫的時候看不到）。 @param {number[]} p */
const visible = (p) => (p[3] === 0 ? [0, 0, 0, 0] : p);

describe('資料夾', () => {
  it('public/assets/ 最上層只剩 manifest.json，圖都在分類資料夾裡', () => {
    for (const name of readdirSync(ASSETS)) {
      if (name === '.DS_Store') continue;
      if (statSync(new URL(name, ASSETS)).isFile()) expect(name).toBe('manifest.json');
      else expect(FOLDERS.some((f) => f === name || f.startsWith(`${name}/`)), name).toBe(true);
    }
  });

  it('manifest 每個條目的單張圖都在、放在對的資料夾', () => {
    for (const [key, value] of Object.entries(manifest)) {
      const meta = parseManifestEntry(value);
      expect(meta, key).toBeTruthy();
      const file = /** @type {string} */ (meta?.file);
      expect(existsSync(new URL(file, ASSETS)), file).toBe(true);
      expect(FOLDERS.some((f) => file.startsWith(`${f}/`)), file).toBe(true);
      if (key.startsWith('char-')) expect(file).toBe(`sprites/characters/${key}.png`);
      if (key.startsWith('room-')) expect(file).toBe(`rooms/${key}.png`);
      if (key.startsWith('prize-') || key.startsWith('gacha-')) expect(file).toBe(`prizes/${key}.png`);
      if (key.startsWith('hat-')) expect(file).toBe(`hats/${key}.png`);
      if (key.startsWith('item-')) expect(file).toBe(`items/${key}.png`);
    }
  });

  it('遊戲的程式與樣式不讀 art/，也不再用 public/assets/ 最上層的檔名', () => {
    const files = ['index.html', ...['js', 'css'].flatMap((dir) => readdirSync(new URL(`../../public/${dir}/`, import.meta.url), { recursive: true })
      .map((f) => `${dir}/${f}`))].filter((f) => /\.(js|css|html)$/.test(f));
    for (const f of files) {
      const text = readFileSync(new URL(`../../public/${f}`, import.meta.url), 'utf8');
      expect(text, f).not.toMatch(/['"`(]\/?art\//);
      // 「/assets/<名字>.png」直接寫死在最上層的（找不到 manifest 時的備用路徑 `${…}.png` 不算）
      expect(text.match(/\/assets\/[a-z0-9-]+\.png/g) ?? [], f).toEqual([]);
    }
  });
});

describe('合圖', () => {
  it('大圖不打包，其他的都在合圖裡（格名＝manifest 的鍵）', () => {
    for (const [key, value] of Object.entries(manifest)) {
      if (STANDALONE(key)) {
        expect(value.atlas, key).toBeUndefined();
        continue;
      }
      expect(value.atlas, key).toMatch(/^atlas\/[a-z]+\.json$/);
      expect(value.frame, key).toBe(key);
    }
  });

  it('JSON 是 JSON Hash 格式：每格有位置、原本大小、對齊點、腳底；連續圖有 frameTags 與每格的毫秒數', () => {
    const files = new Set(Object.values(manifest).map((v) => v.atlas).filter(Boolean));
    expect(files.size).toBeGreaterThanOrEqual(6);
    for (const file of files) {
      const { data, sheet } = atlas(file);
      expect(data.meta.size, file).toEqual({ w: sheet.width, h: sheet.height });
      expect(data.meta.format).toBe('RGBA8888');
      for (const [name, cell] of Object.entries(data.frames)) {
        const { frame, spriteSourceSize: src, sourceSize } = /** @type {any} */ (cell);
        expect(frame.x + frame.w <= sheet.width && frame.y + frame.h <= sheet.height, `${file} ${name}`).toBe(true);
        expect([src.w, src.h], name).toEqual([frame.w, frame.h]);
        expect(src.x + src.w <= sourceSize.w && src.y + src.h <= sourceSize.h, name).toBe(true);
        expect(/** @type {any} */ (cell).pivot, name).toEqual({ x: 0.5, y: 1 });
        expect(/** @type {any} */ (cell).foot.y, name).toBeLessThanOrEqual(sourceSize.h);
      }
      for (const tag of data.meta.frameTags) {
        const meta = parseManifestEntry(manifest[tag.name]);
        expect(tag.to - tag.from + 1, tag.name).toBe(meta?.frames);
        expect(tag.fps, tag.name).toBe(meta?.fps);
        expect(data.frames[`${tag.name}#0`].duration, tag.name).toBe(Math.round(1000 / tag.fps));
      }
    }
  });

  it('每一格切回來跟單張圖逐像素一樣；頭頂與格數跟 manifest 一致', () => {
    let checked = 0;
    for (const [key, value] of Object.entries(manifest)) {
      const meta = parseManifestEntry(value);
      if (!meta?.atlas) continue;
      const { data, sheet } = atlas(meta.atlas);
      const cells = atlasCells(data, meta.frame ?? key, meta.frames);
      expect(cells, key).toBeTruthy();
      const single = decodePng(readFileSync(new URL(meta.file, ASSETS)));
      const [w, h] = [cells?.[0].sourceSize.w ?? 0, cells?.[0].sourceSize.h ?? 0];
      expect([w * meta.frames, h], key).toEqual([single.width, single.height]);
      cells?.forEach((cell, i) => {
        if (meta.headTop) expect(/** @type {any} */ (cell).headTop, `${key}#${i}`).toBe(meta.headTop[i]);
        const at = cell.spriteSourceSize ?? { x: 0, y: 0 };
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const inside = x >= at.x && y >= at.y && x < at.x + cell.frame.w && y < at.y + cell.frame.h;
            const got = inside ? px(sheet, cell.frame.x + x - at.x, cell.frame.y + y - at.y) : [0, 0, 0, 0];
            const want = px(single, i * w + x, y);
            if (visible(got).join() !== visible(want).join()) expect(`${key}#${i} (${x},${y}) ${got}`).toBe(`${want}`);
          }
        }
      });
      checked++;
    }
    expect(checked).toBeGreaterThan(150);
  });
});
