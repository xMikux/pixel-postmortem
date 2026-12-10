// Task FX24：成就提示不要蓋住畫面上的字。面板開著先排隊、關掉才出現；連續解開照順序；
// 頂部提示條先出完；提示往下挪的算法；浮字夾在畫面內（系統管理員那句台詞不會被右邊切掉）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import achievements, {
  pendingToasts, registerToastBlocker, resetToasts, toastBlocker, TOAST_RETRY_MS, unlock,
} from '../../public/js/game/features/achievements.js';
import { shiftBelow } from '../../public/js/game/features/achicons.js';
import { floatBox } from '../../public/js/engine/render.js';
import { content } from '../helpers/content.js';

const list = content.achievements;

/** 假的 ctx：存檔在記憶體，提示記下來；sheet／busy 由測試改。 */
function fakeCtx() {
  let current = { lang: 'zh-TW', scene: 'lobby', inspected: [], cards: [], ext: {} };
  const toasts = [];
  return {
    content,
    t: (key, vars) => `${key}${vars ? JSON.stringify(vars) : ''}`,
    getSave: () => current,
    featureData: (id) => current.ext?.[id],
    setFeatureData: (id, value) => { current = { ...current, ext: { ...current.ext, [id]: value } }; },
    showToast: (text) => toasts.push(text),
    game: { sceneId: 'lobby', inspected: new Set(), cards: [], player: { pos: [0, 0] } },
    sheet: { isOpen: false, kind: null },
    busy: false,
    toasts,
    unlocked: () => Object.keys(current.ext.achievements ?? {}),
  };
}
const [A, B] = list.filter((a) => !a.platinum && !a.dragon).map((a) => a.id);
const name = (id, ctx) => ctx.t('ach.toast', { name: ctx.t(list.find((a) => a.id === id).title) });

beforeEach(() => { vi.useFakeTimers(); resetToasts(); });
afterEach(() => { resetToasts(); vi.useRealTimers(); });

describe('面板開著時，成就提示先排隊', () => {
  it('沒有東西擋著：馬上出現', () => {
    const ctx = fakeCtx();
    expect(toastBlocker(ctx)).toBeNull();
    unlock(ctx, A);
    expect(ctx.toasts).toEqual([name(A, ctx)]);
  });

  it('面板（例如謝幕卡片）開著：解開與存檔照常、提示不出現；關掉後才出現', () => {
    const ctx = fakeCtx();
    ctx.sheet = { isOpen: true, kind: 'credits' };
    expect(toastBlocker(ctx)).toBe('sheet');
    expect(unlock(ctx, A)).toBe(true);
    expect(ctx.unlocked()).toContain(A); // 存檔的時間點不變
    vi.advanceTimersByTime(10 * 60 * 1000); // 等很久也不會被丟掉
    expect(ctx.toasts).toEqual([]);
    expect(pendingToasts()).toBe(1);
    ctx.sheet = { isOpen: false, kind: null };
    vi.advanceTimersByTime(TOAST_RETRY_MS);
    expect(ctx.toasts).toEqual([name(A, ctx)]);
    expect(pendingToasts()).toBe(0);
  });

  it('換場景的過場中（busy）也先排隊', () => {
    const ctx = fakeCtx();
    ctx.busy = true;
    unlock(ctx, A);
    vi.advanceTimersByTime(5000);
    expect(ctx.toasts).toEqual([]);
    ctx.busy = false;
    vi.advanceTimersByTime(TOAST_RETRY_MS);
    expect(ctx.toasts).toEqual([name(A, ctx)]);
  });

  it('連續解開兩個：關掉後照順序一個一個跳，不同時、不漏', () => {
    const ctx = fakeCtx();
    ctx.sheet = { isOpen: true, kind: 'bag' };
    unlock(ctx, A);
    unlock(ctx, B);
    expect(pendingToasts()).toBe(2);
    ctx.sheet = { isOpen: false, kind: null };
    vi.advanceTimersByTime(TOAST_RETRY_MS);
    expect(ctx.toasts).toEqual([name(A, ctx)]); // 第二個還在排隊
    vi.advanceTimersByTime(5000);
    expect(ctx.toasts).toEqual([name(A, ctx), name(B, ctx)]);
  });

  it('第一個出來後面板又打開：第二個等到再關掉', () => {
    const ctx = fakeCtx();
    unlock(ctx, A);
    unlock(ctx, B);
    expect(ctx.toasts).toEqual([name(A, ctx)]);
    ctx.sheet = { isOpen: true, kind: 'map' };
    vi.advanceTimersByTime(60_000);
    expect(ctx.toasts).toEqual([name(A, ctx)]);
    ctx.sheet = { isOpen: false, kind: null };
    vi.advanceTimersByTime(TOAST_RETRY_MS);
    expect(ctx.toasts).toEqual([name(A, ctx), name(B, ctx)]);
  });
});

describe('登記的規則：下一幀才會跳的提示條先出完', () => {
  it('registerToastBlocker 回傳 true 就先等；丟錯當作不擋', () => {
    const ctx = fakeCtx();
    let wait = true;
    registerToastBlocker(() => wait);
    registerToastBlocker(() => { throw new Error('壞掉的規則'); });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(toastBlocker(ctx)).toMatch(/^custom-/);
    unlock(ctx, A);
    vi.advanceTimersByTime(2000);
    expect(ctx.toasts).toEqual([]);
    wait = false;
    vi.advanceTimersByTime(TOAST_RETRY_MS);
    expect(ctx.toasts).toEqual([name(A, ctx)]);
    spy.mockRestore();
  });
});

describe('頂部提示條顯示著時也先等（DOM）', () => {
  it('#toast、#egg-toast、#banner、#intro、#travelmap 其中一個沒隱藏就擋住', () => {
    const nodes = {};
    vi.stubGlobal('document', { getElementById: (id) => nodes[id] ?? null });
    try {
      const ctx = fakeCtx();
      for (const id of ['toast', 'egg-toast', 'banner', 'intro', 'travelmap']) {
        nodes[id] = { hidden: false };
        expect(toastBlocker(ctx), id).toBe(id);
        nodes[id] = { hidden: true };
        expect(toastBlocker(ctx), `${id} 隱藏後`).not.toBe(id);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('shiftBelow：提示疊到別的提示條就挪到它下面', () => {
  const self = { left: 500, top: 160, right: 780, bottom: 248 };
  it('沒有重疊就不動', () => {
    expect(shiftBelow(self, [])).toBe(0);
    expect(shiftBelow(self, [{ left: 0, top: 160, right: 400, bottom: 190 }])).toBe(0); // 左右不重疊
    expect(shiftBelow(self, [{ left: 500, top: 60, right: 780, bottom: 100 }])).toBe(0); // 在上面很遠
  });
  it('疊到了：挪到那個框的下面，留 8', () => {
    expect(shiftBelow(self, [{ left: 440, top: 160, right: 840, bottom: 191 }])).toBe(191 + 8 - 160);
  });
  it('兩層都疊：一路挪到最下面', () => {
    const a = { left: 440, top: 160, right: 840, bottom: 191 };
    const b = { left: 440, top: 200, right: 840, bottom: 240 };
    expect(shiftBelow(self, [b, a])).toBe(240 + 8 - 160);
  });
});

describe('浮字夾在畫面內（系統管理員的台詞不再被右邊切掉）', () => {
  /** 假的畫面：畫布 1120 寬、倍率 s = 1.75，每個字寬 = 字級。 */
  const frame = () => ({
    ctx: {
      canvas: { width: 1120 },
      font: '',
      measureText(text) { return { width: text.length * Number(/^(\d+)px/.exec(this.font)?.[1] ?? 8) }; },
    },
    view: { whole: true, scale: 1.75 },
    s: 1.75,
    camY: 0,
    wx: (x) => x * 1.75,
    wy: (y) => y * 1.75,
  });
  const text = '謝謝你整理經過，下次會更早發現';

  it('站在右邊緣的人說長的話：框整個在畫布裡', () => {
    const box = floatBox(frame(), { x: 612, y: 319, text }, 14);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.w).toBeLessThanOrEqual(1120);
  });
  it('站在左邊緣也一樣', () => {
    const box = floatBox(frame(), { x: 8, y: 300, text }, 14);
    expect(box.x).toBeGreaterThanOrEqual(0);
  });
  it('寬螢幕時不鑽進上方的條列底下', () => {
    const box = floatBox(frame(), { x: 300, y: 40, text: '短' }, 14);
    expect(box.y).toBeGreaterThanOrEqual(60); // 上方那條 60px
  });
  it('置中的短字不被挪動', () => {
    const box = floatBox(frame(), { x: 320, y: 200, text: '短' }, 14);
    expect(Math.abs(box.x + box.w / 2 - 320 * 1.75)).toBeLessThanOrEqual(1);
  });
});

describe('模組仍是功能模組', () => {
  it('achievements 還是 id=achievements，有 tick', () => {
    expect(achievements.id).toBe('achievements');
    expect(typeof achievements.tick).toBe('function');
  });
});
