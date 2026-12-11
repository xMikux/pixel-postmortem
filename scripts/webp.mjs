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
 * WebP 比 PNG 小才用 WebP（一樣大也留 PNG）。
 * @param {Uint8Array} png @param {Uint8Array} webp
 * @returns {{ ext: '.webp' | '.png', bytes: Uint8Array }}
 */
export function pickSmaller(png, webp) {
  return webp.length < png.length ? { ext: '.webp', bytes: webp } : { ext: '.png', bytes: png };
}
