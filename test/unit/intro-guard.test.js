// 開場出錯時不能留下全螢幕的 #intro 遮罩：建元素、拿畫布、開始音樂、加監聽、移焦點，任何一步丟錯都要拆掉這一層、交還給遊戲。
// 另有看門狗：tick 沒在跑（分頁藏起來、requestAnimationFrame 停了）時，時間到了照樣收掉。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import { content, dicts } from '../helpers/content.js';

/** @type {{ body: FakeNode, listeners: Record<string, Function[]>, frame: Function | null, fail: Record<string, boolean> }} */
const dom = { body: /** @type {any} */ (null), listeners: {}, frame: null, fail: {} };

class FakeNode {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.className = '';
    this.children = [];
    this.dataset = {};
    this.style = {};
    this.listeners = {};
    this.parent = null;
    this.width = 300;
    this.height = 150;
    this.classList = { add: (name) => { this.className = `${this.className} ${name}`.trim(); } };
  }
  append(...nodes) { for (const node of nodes) node.parent = this; this.children.push(...nodes); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; }
  setAttribute() {}
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  focus() { if (dom.fail.focus) throw new Error('focus boom'); }
  blur() {}
  getContext() {
    if (dom.fail.getContext) throw new Error('getContext boom');
    const record = () => {};
    return new Proxy({ canvas: this }, {
      get: (target, key) => (key in target ? target[key]
        : key === 'measureText' ? (text) => ({ width: [...text].length * 7 })
          : key === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) })
            : record),
      set: () => true,
    });
  }
  get clientWidth() { return 0; }
  get clientHeight() { return 0; }
}

function introCtx() {
  const i18n = createI18n(dicts, 'zh-TW');
  const frame = () => ({ img: {}, sx: 0, sy: 0, sw: 16, sh: 20 });
  return {
    content, i18n, t: i18n.t, reduced: () => false, track: () => {},
    sprites: { charFrame: frame, frame, has: () => false, oneShot: () => null },
  };
}

/** @type {any} */
let intro;
/** @type {any} 這次載入的 music.js 的 musicCues（每個測試重新載入模組） */
let musicCues;
let clock = 1000;

beforeEach(async () => {
  dom.body = new FakeNode('body');
  dom.listeners = {};
  dom.frame = null;
  dom.fail = {};
  clock = 1000;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.stubGlobal('document', {
    createElement: (tag) => {
      if (dom.fail.createElement && tag === 'button') throw new Error('createElement boom');
      return new FakeNode(tag);
    },
    body: dom.body, activeElement: null, documentElement: null,
  });
  vi.stubGlobal('innerWidth', 1280);
  vi.stubGlobal('innerHeight', 800);
  vi.stubGlobal('requestAnimationFrame', (fn) => { dom.frame = fn; return 1; });
  vi.stubGlobal('cancelAnimationFrame', () => { dom.frame = null; });
  vi.stubGlobal('addEventListener', (type, fn) => {
    if (dom.fail.listen) throw new Error('listen boom');
    (dom.listeners[type] ??= []).push(fn);
  });
  vi.stubGlobal('removeEventListener', (type, fn) => { dom.listeners[type] = (dom.listeners[type] ?? []).filter((f) => f !== fn); });
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  vi.resetModules();
  ({ musicCues } = await import('../../public/js/game/features/music.js'));
  vi.spyOn(musicCues, 'hold').mockImplementation(() => {});
  vi.spyOn(musicCues, 'release').mockImplementation(() => {});
  vi.spyOn(musicCues, 'play').mockImplementation(() => ({ stop() {} }));
  ({ default: intro } = await import('../../public/js/game/features/intro.js'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** 這一層還在 body 上嗎。 */
const overlay = () => dom.body.children.find((c) => c.dataset.mode);
const windowListeners = () => Object.fromEntries(Object.entries(dom.listeners).map(([k, v]) => [k, v.length]));

/** 開一場完整版，回傳它的 Promise 有沒有結束（交還給遊戲）。 */
async function play() {
  const ctx = introCtx();
  let done = false;
  const promise = intro.intro(ctx, { fresh: true, save: null });
  void promise.then(() => { done = true; });
  await Promise.resolve();
  await Promise.resolve();
  return { ctx, promise, done: () => done };
}

describe('開場出錯時拆掉遮罩、交還給遊戲', () => {
  /** @type {[string, () => void][]} */
  const parts = [
    ['建元素', () => { dom.fail.createElement = true; }],
    ['拿畫布的 context', () => { dom.fail.getContext = true; }],
    ['開始音樂', () => { vi.mocked(musicCues.hold).mockImplementation(() => { throw new Error('music boom'); }); }],
    ['加監聽', () => { dom.fail.listen = true; }],
    ['移焦點到「跳過」', () => { dom.fail.focus = true; }],
  ];
  for (const [part, arrange] of parts) {
    it(`${part}丟錯：沒有留下 #intro、監聽都拆掉、Promise 結束、snapshot 沒有開場，錯誤印到主控台`, async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      arrange();
      const { ctx, done } = await play();
      expect(done()).toBe(true);
      expect(overlay()).toBeUndefined();
      expect(dom.body.children).toEqual([]);
      for (const count of Object.values(windowListeners())) expect(count).toBe(0);
      expect(intro.snapshot(ctx, {}).intro).toBeNull();
      expect(dom.frame).toBeNull();
      expect(vi.getTimerCount()).toBe(0);
      expect(error).toHaveBeenCalledWith('feature intro.build', expect.objectContaining({ message: expect.stringMatching(/boom/) }));
      // 之後再開一場照常（例如回標題再進）
      for (const key of Object.keys(dom.fail)) dom.fail[key] = false;
      vi.mocked(musicCues.hold).mockImplementation(() => {});
      await play();
      expect(overlay()).toBeDefined();
      intro.onStop();
      expect(overlay()).toBeUndefined();
    });
  }

  it('正常開始：有遮罩、在等下一幀、看門狗排好了', async () => {
    const { done } = await play();
    expect(overlay()).toBeDefined();
    expect(done()).toBe(false);
    expect(dom.frame).toBeTypeOf('function');
    expect(vi.getTimerCount()).toBeGreaterThanOrEqual(1);
  });
});

describe('看門狗', () => {
  it('requestAnimationFrame 停了（分頁藏起來）：自然播完加淡出再 1.5 秒，照樣拆掉遮罩、交還給遊戲', async () => {
    const { done, ctx } = await play();
    expect(overlay()).toBeDefined();
    dom.frame = null; // 之後一幀都沒有跑
    await vi.advanceTimersByTimeAsync(4000);
    expect(overlay()).toBeDefined();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(overlay()).toBeUndefined();
    expect(done()).toBe(true);
    expect(intro.snapshot(ctx, {}).intro).toBeNull();
    for (const count of Object.values(windowListeners())) expect(count).toBe(0);
  });

  it('自然播完：看門狗跟著拆掉，不會再觸發', async () => {
    await play();
    for (let i = 0; i < 400 && dom.frame; i += 1) {
      clock += 50;
      const tick = dom.frame;
      dom.frame = null;
      tick(clock);
    }
    expect(overlay()).toBeUndefined();
    expect(vi.getTimerCount()).toBe(1); // 只剩開場音樂放開的計時（startMusic 自己的）
  });
});
