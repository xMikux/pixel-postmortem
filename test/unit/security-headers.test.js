// @ts-check
// public/_headers 的安全標頭：CSP 放行的行內腳本雜湊要跟入口頁裡的行內腳本一致（改了 sa_event 那段，這裡會擋下來）；
// 沒有行內樣式，style-src 不開 'unsafe-inline'；不允許被嵌入。建置後的入口頁在 build.test.js 比對。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cspOf, inlineScriptHashes } from '../helpers/csp.js';

const read = (/** @type {string} */ file) => readFileSync(new URL(`../../public/${file}`, import.meta.url), 'utf8');
const headers = read('_headers');
const csp = cspOf(headers);

describe('public/_headers 的安全標頭', () => {
  it('套在每一頁（/*），而且排在最上面', () => {
    const firstRule = headers.split('\n').find((line) => line && !line.startsWith('#'));
    expect(firstRule).toBe('/*');
    for (const header of ['X-Content-Type-Options: nosniff', 'Referrer-Policy: strict-origin-when-cross-origin', 'X-Frame-Options: DENY']) {
      expect(headers).toContain(`\n  ${header}\n`);
    }
  });

  it('script-src 放行的雜湊正好是 index.html 裡每一段行內腳本', () => {
    const hashes = inlineScriptHashes(read('index.html'));
    expect(hashes.length).toBeGreaterThan(0);
    const allowed = csp.get('script-src')?.filter((source) => source.startsWith("'sha256-")) ?? [];
    expect([...allowed].sort()).toEqual(hashes.map((hash) => `'sha256-${hash}'`).sort());
  });

  it("不開 'unsafe-inline'、'unsafe-eval'，不允許被嵌入，也不加 upgrade-insecure-requests", () => {
    for (const [directive, sources] of csp) {
      expect(sources, directive).not.toContain("'unsafe-inline'");
      expect(sources, directive).not.toContain("'unsafe-eval'");
    }
    expect(csp.get('style-src')).toEqual(["'self'"]);
    expect(csp.get('frame-ancestors')).toEqual(["'none'"]);
    expect(csp.has('upgrade-insecure-requests')).toBe(false);
  });

  it('頁面沒有行內樣式：<style> 與 style= 屬性都沒有', () => {
    for (const page of ['index.html', '404.html']) {
      const html = read(page);
      expect(html, page).not.toMatch(/<style\b/i);
      expect(html, page).not.toMatch(/\sstyle=/i);
    }
    expect(read('404.html')).toContain('<link rel="stylesheet" href="/404.css">');
  });
});
