// @ts-check
/* global __ASSETS__:readonly */
// 直接讀的單張圖（房間背景、小房間展品、成就圖示、合照、介面外框）在發行版改名成內容雜湊。
// 建置時把對照表放進 __ASSETS__：鍵是 public/assets/ 底下的原路徑，值是「雜湊」或「雜湊.副檔名」
// （沒寫副檔名就是 .webp，轉了反而變大的圖保留 .png）；內容跟另一張完全相同的圖寫「=另一張的原路徑」，共用同一個檔。
// 開發版沒有對照表，網址照原樣。

/** @type {Record<string, string> | null} */
const table = typeof __ASSETS__ === 'undefined' ? null : __ASSETS__;

const PREFIX = '/assets/';

/**
 * 原圖網址 → 發行版的網址；不在對照表裡（或開發版）就照原樣。
 * `/assets/rooms/room-lobby.png` → `/assets/hashed/rooms/room-lobby-<雜湊>.webp`
 * @param {string} url
 */
export function assetUrl(url) {
  return hashedAsset(table, url);
}

/**
 * assetUrl 的規則本身（測試用）。
 * @param {Record<string, string> | null} map @param {string} url
 */
export function hashedAsset(map, url) {
  if (!map || !url.startsWith(PREFIX)) return url;
  const path = url.slice(PREFIX.length);
  const entry = map[path];
  if (!entry) return url;
  if (entry.startsWith('=')) return hashedAsset(map, `${PREFIX}${entry.slice(1)}`);
  const dot = entry.indexOf('.');
  const hash = dot < 0 ? entry : entry.slice(0, dot);
  const ext = dot < 0 ? '.webp' : entry.slice(dot);
  return `${PREFIX}hashed/${path.replace(/\.png$/, '')}-${hash}${ext}`;
}
