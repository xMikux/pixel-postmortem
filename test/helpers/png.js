// @ts-check
// 測試用的最小 PNG 解碼（8 位元、灰階／RGB／索引色／灰階＋透明／RGBA、不交錯）→ RGBA 像素（Task RF9：比對合圖與單張圖）。
import { inflateSync } from 'node:zlib';

/**
 * @param {Buffer} buf
 * @returns {{ width: number, height: number, rgba: Uint8Array }}
 */
export function decodePng(buf) {
  let pos = 8;
  let width = 0;
  let height = 0;
  let type = 6;
  /** @type {Buffer[]} */
  const idat = [];
  /** @type {Buffer | null} */
  let palette = null;
  /** @type {Buffer | null} */
  let trns = null;
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const kind = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (kind === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      type = data[9];
      if (data[8] !== 8 || data[12] !== 0) throw new Error('只支援 8 位元、不交錯的 PNG');
    } else if (kind === 'PLTE') palette = data;
    else if (kind === 'tRNS') trns = data;
    else if (kind === 'IDAT') idat.push(data);
    pos += 12 + len;
  }
  const channels = /** @type {Record<number, number>} */ ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 })[type];
  if (!channels) throw new Error(`不支援的顏色類型 ${type}`);
  const out = unfilter(inflateSync(Buffer.concat(idat)), width, height, channels);
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) rgba.set(pixel(out.subarray(i * channels, i * channels + channels), type, palette, trns), i * 4);
  return { width, height, rgba };
}

/** 每一列照 filter 還原。 @param {Buffer} raw @param {number} width @param {number} height @param {number} channels */
function unfilter(raw, width, height, channels) {
  const stride = width * channels;
  const out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? out[y * stride + x - channels] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= channels && y > 0 ? out[(y - 1) * stride + x - channels] : 0;
      out[y * stride + x] = (raw[y * (stride + 1) + 1 + x] + predict(filter, a, b, c)) & 0xff;
    }
  }
  return out;
}

/** @param {number} filter @param {number} a @param {number} b @param {number} c */
export function predict(filter, a, b, c) {
  if (filter === 1) return a;
  if (filter === 2) return b;
  if (filter === 3) return (a + b) >> 1;
  if (filter !== 4) return 0;
  const p = a + b - c;
  const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** 一個像素 → RGBA。 @param {Buffer} s @param {number} type @param {Buffer | null} palette @param {Buffer | null} trns */
function pixel(s, type, palette, trns) {
  if (type === 6) return [s[0], s[1], s[2], s[3]];
  if (type === 2) return [s[0], s[1], s[2], 255];
  if (type === 4) return [s[0], s[0], s[0], s[1]];
  if (type === 0) return [s[0], s[0], s[0], 255];
  const p = /** @type {Buffer} */ (palette);
  return [p[s[0] * 3], p[s[0] * 3 + 1], p[s[0] * 3 + 2], trns && s[0] < trns.length ? trns[s[0]] : 255];
}
