// @ts-check
// 建置用：PNG 轉無損 WebP，並逐像素比對（含透明像素的顏色）確認解回來完全一樣。
// sharp（Apache-2.0，內含 LGPL-3.0 的 libvips）只在建置時用，不進 dist/。
import sharp from 'sharp';

/** @param {Uint8Array} bytes */
async function rgba(bytes) {
  const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/**
 * 兩張圖的 RGBA 像素是否完全相同（寬高也要一樣）。
 * @param {Uint8Array} a @param {Uint8Array} b
 */
export async function samePixels(a, b) {
  const [x, y] = await Promise.all([rgba(a), rgba(b)]);
  return x.width === y.width && x.height === y.height && x.data.equals(y.data);
}

/**
 * 無損 WebP；exact 保留透明像素的顏色。解回來跟原圖不同就丟錯，不會默默換掉畫面。
 * @param {Uint8Array} png
 * @returns {Promise<Buffer>}
 */
export async function losslessWebp(png) {
  const webp = await sharp(png).webp({ lossless: true, exact: true, effort: 6 }).toBuffer();
  if (!(await samePixels(png, webp))) throw new Error('無損 WebP 解回來的像素跟原圖不同');
  return webp;
}

/**
 * 一張 PNG 在發行版用哪種格式：WebP 比較小就用 WebP，否則留 PNG。
 * @param {Uint8Array} png
 * @returns {Promise<{ ext: '.webp' | '.png', bytes: Uint8Array }>}
 */
export async function smallerImage(png) {
  return pickSmaller(png, await losslessWebp(png));
}

/**
 * 有沒有半透明的像素（alpha 不是 0 也不是 255）。
 * @param {Uint8Array} png
 */
export async function hasSemiTransparency(png) {
  const { data } = await rgba(png);
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 0 && data[i] !== 255) return true;
  return false;
}

/**
 * 畫進 canvas 的圖（合圖）在發行版用哪種格式。瀏覽器解碼時會把顏色乘上 alpha 存起來，Chrome 的 WebP 解碼無條件捨去、
 * PNG 解碼四捨五入，半透明像素畫出來會差一點（例如 (255,190,92,56) 讀回來是 191 與 187）；
 * 所以有半透明像素的圖一律留 PNG。合圖留 PNG 時，重新壓縮後更小且逐像素相同才採用。
 * @param {Uint8Array} png
 * @returns {Promise<{ ext: '.webp' | '.png', bytes: Uint8Array }>}
 */
export async function canvasImage(png) {
  if (!(await hasSemiTransparency(png))) {
    const image = await smallerImage(png);
    if (image.ext === '.webp') return image;
  }
  const compressed = await sharp(png).png({ compressionLevel: 9, adaptiveFiltering: false }).toBuffer();
  const useCompressed = compressed.length < png.length && await samePixels(png, compressed);
  return { ext: '.png', bytes: useCompressed ? compressed : png };
}

/**
 * WebP 比 PNG 小才用 WebP（一樣大也留 PNG）。
 * @param {Uint8Array} png @param {Uint8Array} webp
 * @returns {{ ext: '.webp' | '.png', bytes: Uint8Array }}
 */
export function pickSmaller(png, webp) {
  return webp.length < png.length ? { ext: '.webp', bytes: webp } : { ext: '.png', bytes: png };
}
