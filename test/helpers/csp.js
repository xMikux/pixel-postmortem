// @ts-check
// 讀 _headers 的 Content-Security-Policy、算入口頁行內腳本的 sha256（security-headers.test.js 與 build.test.js 共用）。
import { createHash } from 'node:crypto';

/**
 * `/*` 規則裡的 CSP，拆成「指令 → 來源」。
 * @param {string} headers _headers 的內容 @returns {Map<string, string[]>}
 */
export function cspOf(headers) {
  const value = headers.match(/^\/\*\n(?: {2}.+\n)*? {2}Content-Security-Policy: (.+)$/m)?.[1];
  if (!value) throw new Error('_headers 的 /* 規則沒有 Content-Security-Policy');
  return new Map(value.split(';').map((part) => part.trim().split(/\s+/)).filter((words) => words[0])
    .map(([directive, ...sources]) => [directive, sources]));
}

/**
 * 頁面裡每一段行內腳本（沒有 src 的 <script>）內容的 sha256（base64），照出現的順序。
 * @param {string} html @returns {string[]}
 */
export function inlineScriptHashes(html) {
  return [...html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)]
    .map((match) => createHash('sha256').update(match[1]).digest('base64'));
}
