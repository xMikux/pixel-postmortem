// @ts-check
// 讀 WOFF2 字型的 cmap：回傳有字形（glyph id 不是 0）的字元碼。只給測試用，支援 cmap 的 format 4 與 12。
import { brotliDecompressSync } from 'node:zlib';

const GLYF = 10;
const LOCA = 11;

/** @param {Buffer} buf @param {{ at: number }} pos */
function base128(buf, pos) {
  let value = 0;
  for (let i = 0; i < 5; i++) {
    const byte = buf[pos.at++];
    value = value * 128 + (byte & 0x7f);
    if (!(byte & 0x80)) return value;
  }
  throw new Error('UIntBase128 太長');
}

/** WOFF2 解開後的 cmap 表。 @param {Buffer} buf */
function cmapTable(buf) {
  if (buf.toString('ascii', 0, 4) !== 'wOF2') throw new Error('不是 WOFF2');
  const numTables = buf.readUInt16BE(12);
  const compressedSize = buf.readUInt32BE(20);
  const pos = { at: 48 };
  let offset = 0;
  /** @type {{ offset: number, length: number } | null} */
  let cmap = null;
  for (let i = 0; i < numTables; i++) {
    const flags = buf[pos.at++];
    const index = flags & 0x3f;
    const version = flags >> 6;
    if (index === 63) pos.at += 4;
    const origLength = base128(buf, pos);
    const transformed = index === GLYF || index === LOCA ? version === 0 : version !== 0;
    const length = transformed ? base128(buf, pos) : origLength;
    if (index === 0) cmap = { offset, length };
    offset += length;
  }
  if (!cmap) throw new Error('沒有 cmap');
  const tables = brotliDecompressSync(buf.subarray(pos.at, pos.at + compressedSize));
  return tables.subarray(cmap.offset, cmap.offset + cmap.length);
}

/**
 * 字型裡有字形的字元碼。
 * @param {Buffer} woff2
 * @returns {Set<number>}
 */
export function woff2Chars(woff2) {
  const cmap = cmapTable(woff2);
  /** @type {Set<number>} */
  const chars = new Set();
  const count = cmap.readUInt16BE(2);
  for (let i = 0; i < count; i++) {
    const platform = cmap.readUInt16BE(4 + i * 8);
    const sub = cmap.subarray(cmap.readUInt32BE(8 + i * 8));
    if (platform !== 0 && platform !== 3) continue;
    const format = sub.readUInt16BE(0);
    if (format === 4) addFormat4(sub, chars);
    else if (format === 12) addFormat12(sub, chars);
  }
  return chars;
}

/**
 * cmap 格式 4（分段、16 位元）：有字形的字元碼加進 chars。
 * @param {Buffer} sub 子表 @param {Set<number>} chars
 */
function addFormat4(sub, chars) {
  const segs = sub.readUInt16BE(6) / 2;
  const ends = 14;
  const starts = ends + segs * 2 + 2;
  const deltas = starts + segs * 2;
  const ranges = deltas + segs * 2;
  for (let s = 0; s < segs; s++) {
    const end = sub.readUInt16BE(ends + s * 2);
    const start = sub.readUInt16BE(starts + s * 2);
    const delta = sub.readInt16BE(deltas + s * 2);
    const range = sub.readUInt16BE(ranges + s * 2);
    for (let c = start; c <= end && c !== 0xffff; c++) {
      let glyph;
      if (range === 0) glyph = (c + delta) & 0xffff;
      else {
        const raw = sub.readUInt16BE(ranges + s * 2 + range + (c - start) * 2);
        glyph = raw ? (raw + delta) & 0xffff : 0;
      }
      if (glyph) chars.add(c);
    }
  }
}

/**
 * cmap 格式 12（分組、32 位元）：有字形的字元碼加進 chars。
 * @param {Buffer} sub 子表 @param {Set<number>} chars
 */
function addFormat12(sub, chars) {
  const groups = sub.readUInt32BE(12);
  for (let g = 0; g < groups; g++) {
    const start = sub.readUInt32BE(16 + g * 12);
    const end = sub.readUInt32BE(20 + g * 12);
    const glyph = sub.readUInt32BE(24 + g * 12);
    for (let c = start; c <= end; c++) if (glyph + (c - start)) chars.add(c);
  }
}
