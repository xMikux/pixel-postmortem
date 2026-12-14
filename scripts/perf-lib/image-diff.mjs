// @ts-check
// 兩張 PNG 逐像素比對（sharp 解成 RGBA）；不同的地方畫成差異圖：原圖變暗的灰階當底，不同的像素塗紅。
import sharp from 'sharp';

/**
 * @param {string} file
 * @returns {Promise<{ width: number, height: number, data: Buffer }>}
 */
export async function readRgba(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
}

/**
 * 數不同的像素：任何一個通道差超過 tolerance 就算。尺寸不同時整張都算不同。
 * @param {{ width: number, height: number, data: Buffer }} a
 * @param {{ width: number, height: number, data: Buffer }} b
 * @param {number} [tolerance]
 * @returns {{ differing: number, total: number, sizeMismatch: boolean, mask: Uint8Array | null }}
 */
export function diffPixels(a, b, tolerance = 0) {
  if (a.width !== b.width || a.height !== b.height) {
    return { differing: Math.max(a.width * a.height, b.width * b.height), total: a.width * a.height, sizeMismatch: true, mask: null };
  }
  const total = a.width * a.height;
  const mask = new Uint8Array(total);
  let differing = 0;
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    const d = Math.max(Math.abs(a.data[o] - b.data[o]), Math.abs(a.data[o + 1] - b.data[o + 1]),
      Math.abs(a.data[o + 2] - b.data[o + 2]), Math.abs(a.data[o + 3] - b.data[o + 3]));
    if (d > tolerance) {
      mask[i] = 1;
      differing++;
    }
  }
  return { differing, total, sizeMismatch: false, mask };
}

/**
 * 寫差異圖。
 * @param {{ width: number, height: number, data: Buffer }} a @param {Uint8Array} mask @param {string} file
 */
export async function writeDiff(a, mask, file) {
  const out = Buffer.alloc(a.width * a.height * 4);
  for (let i = 0; i < mask.length; i++) {
    const o = i * 4;
    if (mask[i]) {
      out[o] = 255;
      out[o + 1] = 0;
      out[o + 2] = 64;
    } else {
      const y = Math.round((0.2126 * a.data[o] + 0.7152 * a.data[o + 1] + 0.0722 * a.data[o + 2]) * 0.35);
      out[o] = y;
      out[o + 1] = y;
      out[o + 2] = y;
    }
    out[o + 3] = 255;
  }
  await sharp(out, { raw: { width: a.width, height: a.height, channels: 4 } }).png().toFile(file);
}
