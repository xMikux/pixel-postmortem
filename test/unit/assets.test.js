// @ts-check
// 單張圖的發行版網址（engine/assets.js）、對照表怎麼分給主程式與晚載的那一包（scripts/js-chunks.mjs）、建置時的無損 WebP（scripts/webp.mjs）。
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { assetUrl, hashedAsset } from '../../public/js/engine/assets.js';
import { canvasImage, hasSemiTransparency, losslessWebp, pickSmaller, samePixels } from '../../scripts/webp.mjs';
import { splitAssets } from '../../scripts/js-chunks.mjs';

describe('assetUrl', () => {
  const map = { 'rooms/room-lobby.png': '0123456789ab', 'devroom/books/book-1.png': 'ba9876543210.png' };

  it('開發版沒有對照表：網址照原樣', () => {
    expect(assetUrl('/assets/rooms/room-lobby.png')).toBe('/assets/rooms/room-lobby.png');
    expect(hashedAsset(null, '/assets/rooms/room-lobby.png')).toBe('/assets/rooms/room-lobby.png');
  });

  it('對照表裡的圖換成 assets/hashed/ 底下帶雜湊的檔名，沒寫副檔名就是 .webp', () => {
    expect(hashedAsset(map, '/assets/rooms/room-lobby.png')).toBe('/assets/hashed/rooms/room-lobby-0123456789ab.webp');
    expect(hashedAsset(map, '/assets/devroom/books/book-1.png')).toBe('/assets/hashed/devroom/books/book-1-ba9876543210.png');
  });

  it('內容相同的圖（「=原路徑」）用另一張的網址', () => {
    const shared = { ...map, 'devroom/lobby-v3.png': '=rooms/room-lobby.png' };
    expect(hashedAsset(shared, '/assets/devroom/lobby-v3.png')).toBe('/assets/hashed/rooms/room-lobby-0123456789ab.webp');
  });

  it('不在對照表、或不是 /assets/ 開頭的網址照原樣', () => {
    expect(hashedAsset(map, '/assets/rooms/room-cache.png')).toBe('/assets/rooms/room-cache.png');
    expect(hashedAsset(map, '/og-image.png')).toBe('/og-image.png');
    expect(hashedAsset(map, '')).toBe('');
  });
});

describe('對照表分成主程式的與跟著晚載那一包的（splitAssets）', () => {
  const table = {
    'ach/first.png': '111111111111',
    'devroom/books/book-1.png': 'ba9876543210.png',
    'devroom/lobby-v3.png': '0123456789ab',
    'devroom/same-as-icon.png': '=ach/first.png',
    'rooms/room-lobby.png': '=devroom/lobby-v3.png',
    'ui/ui-frame.png': '222222222222.png',
  };
  const { core, late } = splitAssets(table, 'devroom/');

  it('資料夾底下的跟著晚載那一包，其他的留在主程式；「=另一張」指到另一份時，被指到的那一筆兩邊都留', () => {
    expect(core).toEqual({
      'ach/first.png': '111111111111',
      'rooms/room-lobby.png': '=devroom/lobby-v3.png',
      'devroom/lobby-v3.png': '0123456789ab',
      'ui/ui-frame.png': '222222222222.png',
    });
    expect(late).toEqual({
      'devroom/books/book-1.png': 'ba9876543210.png',
      'devroom/lobby-v3.png': '0123456789ab',
      'devroom/same-as-icon.png': '=ach/first.png',
      'ach/first.png': '111111111111',
    });
  });

  it('兩份各自查出來的網址跟查整張表一樣', () => {
    for (const path of Object.keys(table)) {
      const own = path.startsWith('devroom/') ? late : core;
      expect(hashedAsset(own, `/assets/${path}`), path).toBe(hashedAsset(table, `/assets/${path}`));
      expect(hashedAsset(own, `/assets/${path}`), path).toMatch(/^\/assets\/hashed\//);
    }
  });

  it('一路指過去的每一筆都帶著；資料夾底下沒有圖時晚載那份是空的，原本的表不動', () => {
    const chain = { 'rooms/a.png': '=devroom/b.png', 'devroom/b.png': '=devroom/c.png', 'devroom/c.png': '333333333333' };
    expect(splitAssets(chain, 'devroom/').core).toEqual(chain);
    expect(hashedAsset(splitAssets(chain, 'devroom/').core, '/assets/rooms/a.png')).toBe('/assets/hashed/devroom/c-333333333333.webp');
    expect(splitAssets(table, 'none/')).toEqual({ core: table, late: {} });
    expect(Object.keys(table)).toHaveLength(6);
  });
});

describe('無損 WebP', () => {
  /** 半透明、全透明（顏色不是黑）與不透明的像素都有。 */
  async function samplePng() {
    const raw = Buffer.alloc(8 * 4 * 4);
    for (let i = 0; i < 32; i++) raw.set([(i * 37) % 256, (i * 91) % 256, (i * 13) % 256, [0, 255, 128, 7][i % 4]], i * 4);
    return sharp(raw, { raw: { width: 8, height: 4, channels: 4 } }).png().toBuffer();
  }

  it('解回來的 RGBA 跟原圖逐像素相同，連透明像素的顏色也保留', async () => {
    const png = await samplePng();
    const webp = await losslessWebp(png);
    expect(webp.subarray(8, 12).toString('ascii')).toBe('WEBP');
    expect(await samePixels(png, webp)).toBe(true);
  });

  it('像素不同就判定不同；轉完沒有變小就留 PNG', async () => {
    const png = await samplePng();
    const other = await sharp(png).negate({ alpha: false }).png().toBuffer();
    expect(await samePixels(png, other)).toBe(false);
    const [small, big] = [new Uint8Array(10), new Uint8Array(20)];
    expect(pickSmaller(big, small)).toEqual({ ext: '.webp', bytes: small });
    expect(pickSmaller(small, big)).toEqual({ ext: '.png', bytes: small });
    expect(pickSmaller(small, new Uint8Array(10)).ext).toBe('.png');
  });

  it('畫進 canvas 的圖：有半透明像素就留 PNG，只有全透明與不透明的才考慮 WebP', async () => {
    const semi = await samplePng();
    expect(await hasSemiTransparency(semi)).toBe(true);
    expect(await canvasImage(semi)).toEqual({ ext: '.png', bytes: semi });
    const raw = Buffer.alloc(64 * 64 * 4);
    for (let i = 0; i < 64 * 64; i++) raw.set(i % 3 ? [200, 40, 90, 255] : [12, 34, 56, 0], i * 4);
    const crisp = await sharp(raw, { raw: { width: 64, height: 64, channels: 4 } }).png({ compressionLevel: 0 }).toBuffer();
    expect(await hasSemiTransparency(crisp)).toBe(false);
    const picked = await canvasImage(crisp);
    expect(picked.ext).toBe('.webp');
    expect(await samePixels(crisp, picked.bytes)).toBe(true);
  });
});
