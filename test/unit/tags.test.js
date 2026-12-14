// 字牌（engine/render.js 的 measureTag、tagBox、paintTag、drawChip）：根因的台座編號、「可以避免」，
// 防守的「已蓋」、牆的磚數牌，以及核心的標籤，共用同一份字型與量法，各自的定位照舊。
// 固定的輸入（中英文、桌機 2 倍、手機、小數倍率、鏡頭貼左右邊）給假的畫布畫，以雜湊固定繪製呼叫
// （防守的字牌在物件整個出了畫面時不畫，手機那兩組因此少了幾塊）。
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import causes from '../../public/js/game/features/causes.js';
import defense from '../../public/js/game/features/defense.js';
import { drawChip, measureTag, paintTag, PIXEL_FONT_STACK, tagBox } from '../../public/js/engine/render.js';
import { createI18n } from '../../public/js/engine/i18n.js';
import { content, dicts } from '../helpers/content.js';
import { canvasLog } from '../helpers/canvas-log.js';

const sha = (/** @type {unknown} */ value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

describe('字牌', () => {
  it('載入遊戲字型、補載其他字和切換語言後，重查字典並重新量同一段字', async () => {
    const fonts = new EventTarget();
    const loading = Promise.withResolvers();
    vi.stubGlobal('document', { fonts: Object.assign(fonts, { load: () => loading.promise }) });
    vi.resetModules();
    try {
      const tags = await import('../../public/js/engine/render-tags.js');
      const { createI18n } = await import('../../public/js/engine/i18n.js');
      const read = vi.fn(() => 'A');
      const i18n = createI18n({ 'zh-TW': { get a() { return read(); } }, en: { a: 'A' } }, 'zh-TW');
      let width = 10;
      const ctx = { measureText: vi.fn(() => ({ width })) };
      const measure = () => tags.measureTag(ctx, i18n.t('a'), 14, 2).textW;
      const ready = tags.ensurePixelFont();
      expect(measure()).toBe(10);
      width = 18;
      expect(measure()).toBe(10);
      expect(read).toHaveBeenCalledTimes(1);
      loading.resolve([]);
      await ready;
      expect(measure()).toBe(18);
      expect(read).toHaveBeenCalledTimes(2);
      width = 22;
      fonts.dispatchEvent(new Event('loadingdone'));
      expect(measure()).toBe(22);
      expect(read).toHaveBeenCalledTimes(3);
      width = 24;
      i18n.setLang('en');
      expect(measure()).toBe(24);
      expect(ctx.measureText).toHaveBeenCalledTimes(4);
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });

  it('進遊戲最多等字型 2 秒：逾時印一次警告、照樣進；字型之後才到，量字快取照樣清空', async () => {
    const fonts = new EventTarget();
    const loading = Promise.withResolvers();
    const load = vi.fn(() => loading.promise);
    vi.stubGlobal('document', { fonts: Object.assign(fonts, { load }) });
    vi.useFakeTimers();
    vi.resetModules();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const tags = await import('../../public/js/engine/render-tags.js');
      let width = 10;
      const ctx = { measureText: vi.fn(() => ({ width })) };
      const measure = () => tags.measureTag(ctx, 'abc', 14, 2).textW;
      // 標題畫面：開始載，但不等
      void tags.ensurePixelFont();
      expect(measure()).toBe(10);
      let entered = false;
      const waiting = tags.waitPixelFont().then(() => { entered = true; });
      await vi.advanceTimersByTimeAsync(tags.PIXEL_FONT_WAIT_MS - 1);
      expect(entered).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await waiting;
      expect(entered).toBe(true);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toMatch(/俐方體 2000 ms 內沒有載完/);
      // 已經進遊戲了，再等一次（例如回標題再進）也只印過那一次
      const again = tags.waitPixelFont();
      await vi.advanceTimersByTimeAsync(tags.PIXEL_FONT_WAIT_MS);
      await again;
      expect(warn).toHaveBeenCalledTimes(1);
      expect(load).toHaveBeenCalledTimes(1);
      // 字型在畫面出現之後才到：瀏覽器發 loadingdone，同一段字重新量
      width = 18;
      expect(measure()).toBe(10);
      fonts.dispatchEvent(new Event('loadingdone'));
      expect(measure()).toBe(18);
      loading.resolve([]);
      await tags.ensurePixelFont();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      vi.resetModules();
      warn.mockRestore();
    }
  });

  it('字型載不到：印一次警告、清空量字快取，等字型的一方不會卡住也不會 reject', async () => {
    const fonts = new EventTarget();
    vi.stubGlobal('document', { fonts: Object.assign(fonts, { load: () => Promise.reject(new DOMException('A network error occurred.', 'NetworkError')) }) });
    vi.resetModules();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const tags = await import('../../public/js/engine/render-tags.js');
      const { textRevision: before } = await import('../../public/js/engine/i18n.js');
      await tags.waitPixelFont();
      await tags.waitPixelFont();
      const { textRevision: after } = await import('../../public/js/engine/i18n.js');
      expect(after).toBe(before + 1);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toMatch(/俐方體載不到（A network error occurred\.）/);
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
      warn.mockRestore();
    }
  });

  it('字級相同時仍按縮放倍率計算留白，各畫布獨立量字', () => {
    const { g } = canvasLog(800);
    expect(measureTag(g, 'a', 12, 1).padX).toBe(2);
    expect(measureTag(g, 'a', 12, 2).padX).toBe(4);
    expect(measureTag({ measureText: () => ({ width: 40 }) }, 'a', 12, 2).w).toBe(48);
  });

  it('量法：像素字型、左右至少 2、上下至少 1 的留白', () => {
    const { g } = canvasLog(800);
    expect(measureTag(g, 'ab', 14, 2)).toEqual({ w: 26, h: 20, padX: 4, padY: 3, textW: 2 * 14 * 0.6 + 0.3 });
    expect(g.font).toBe(`14px ${PIXEL_FONT_STACK}`);
    expect(measureTag(g, '', 8, 0.5)).toMatchObject({ padX: 2, padY: 1, h: 10 });
  });

  it('drawChip 以中心定位：框與字各自取整', () => {
    const { g, log } = canvasLog(800);
    drawChip(g, 'ab', 10.3, 20.5, 10, 1, { bg: '#000', fg: '#fff' });
    expect(log.filter((call) => call[0] === 'fillRect' || call[0] === 'fillText')).toEqual([
      ['fillRect', 2, 14, 17, 14], // 字寬 12.3＋左右各 2 → 17；字 10＋上下各 2 → 14
      ['fillText', 'ab', 10, 21],
    ]);
  });

  it('核心標籤（tagBox＋paintTag）畫出來跟原本一樣', () => {
    const { g, log } = canvasLog(800);
    for (const s of [1, 1.5, 2, 2.37, 3]) for (const text of ['門', 'Door', '可以避免的錯誤', '']) for (const cx of [10.3, 200.5, 333.7]) {
      const box = tagBox(g, text, cx, 50.6, Math.max(8, Math.round(7 * s)), s);
      log.push(['box', box]);
      paintTag(g, text, box, s > 2 ? { bg: '#111', fg: '#eee' } : undefined);
    }
    expect(sha(log)).toBe('8d690d241f69c6ceb677de516eb85ec8db9437739bb001526bd19576a1fce9cf');
  });

  it('根因與防守的字牌（含牆的磚數牌、手機貼邊）畫出來跟原本一樣', () => {
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const lang of ['zh-TW', 'en']) {
      const { t } = createI18n(dicts, lang);
      for (const [w, viewW, camX] of [[1280, 640, 0], [390, 195, 0], [390, 195, 445], [999, 640, 3.3], [1500, 640, -7]]) {
        const view = /** @type {any} */ ({ viewW, camX, camY: 4.5, now: 1234, reduced: true });
        const a = canvasLog(w);
        const pedestals = [1, 2, 3, 4, 5].map((n) => ({ id: `p${n}`, pedestal: n, x: 40 + n * 110, y: 230, lit: n % 2 === 1 }));
        causes.draw?.(/** @type {any} */ ({ replaying: () => false, game: { inspected: new Set(['causes/revealed']) }, content, visible: pedestals, t }), a.g, view);
        const b = canvasLog(w);
        const walls = [
          { id: 'm1', measure: true, built: true, x: 10, y: 200 },
          { id: 'm2', measure: true, built: true, x: 620, y: 220 },
          { id: 'w1', unfinished: true, x: 5, y: 240, hp: 3, maxHp: 12 },
          { id: 'w2', unfinished: true, x: 630, y: 240, hp: 12, maxHp: 12, cleared: true },
          { id: 'w3', unfinished: true, x: 300, y: 240, hp: 0, maxHp: 7 },
        ];
        defense.draw?.(/** @type {any} */ ({ visible: walls, t }), b.g, view);
        out[`${lang} ${w}`] = { causes: a.log, defense: b.log };
      }
    }
    // 防守只設一次字型。手機的兩組（390 寬、鏡頭在 0 與 445）仍略過整個在畫面外的字牌。
    expect(sha(out)).toBe('6c3031dde407989f48dfafe1a86d99c02159bfe95d7afb8ed97b498b6cd3a3cb');
  });

  it('根因與防守沿用引擎的字牌量法', () => {
    const read = (/** @type {string} */ file) => readFileSync(new URL(`../../public/js/game/features/${file}`, import.meta.url), 'utf8');
    const defenseSource = read('defense.js');
    const causesSource = read('causes.js');
    expect(defenseSource).not.toMatch(/from '\.\/causes\.js'/);
    expect(defenseSource).toMatch(/import \{[^}]*measureTag[^}]*\} from '\.\.\/\.\.\/engine\/render\.js'/);
    expect(causesSource).toMatch(/import \{[^}]*drawChip[^}]*\} from '\.\.\/\.\.\/engine\/render\.js'/);
    expect(defenseSource).not.toMatch(/Cubic 11/);
    expect(causesSource).not.toMatch(/Cubic 11/);
  });
});
