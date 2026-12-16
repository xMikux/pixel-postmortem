// 彩蛋的掛鉤（features/eggs.js）接上假的 ctx：找到 → 存檔 → 解鎖 → 稱號 → 舉道具；名字、減少動態、小蟲的保護時間；準備中的廣場不出小蟲。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { content, dicts } from '../helpers/content.js';
import { baseCtx } from '../helpers/fake-ctx.js';
import { lookup } from '../../public/js/engine/i18n.js';
import { inspectKey } from '../../public/js/game/save.js';
import { dist } from '../../public/js/engine/geom.js';
import { labelOf } from '../../public/js/ui/hud.js';
import { sceneEggObjects, HIDDEN_LABEL } from '../../public/js/game/eggs.js';
import eggs, { hintFrame, runnerArmed, runnerFor, runnerPaused } from '../../public/js/game/features/eggs.js';
import { found, counts, st, worn } from '../../public/js/game/features/egg-state.js';
import { eggPulse, runnerAt } from '../../public/js/game/features/egg-hints.js';
import { FESTIVAL_LIT_FLAG, FINALE_FLAG } from '../../public/js/game/festival-state.js';
import achievements, { deferredUnlocks, KEEP_KEY, resetToasts } from '../../public/js/game/features/achievements.js';
import { memoryStorage } from '../helpers/storage.js';

const data = content.eggs;
const LANGS = ['zh-TW', 'en'];

// ── 掛鉤：用假的 ctx 與最小的 DOM 走一遍「找到 → 存檔 → 解鎖 → 稱號 → 舉道具」 ──

/** 夠 eggs.js 用的假節點。 */
function fakeNode(tag) {
  return {
    tag, className: '', textContent: '', dataset: {}, children: [], attrs: {},
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = nodes; },
    setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener() {},
    querySelector() { return null; },
    before() {},
  };
}

function fakeCtx(save = {}) {
  const panels = [];
  const toasts = [];
  const dialogs = [];
  const ctx = baseCtx({ save: { ext: {}, ...save }, sceneId: 'interlude' });
  ctx.game = { sceneId: 'interlude', scene: content.scenes.interlude, inspected: new Set(), player: { pos: [0, 0] }, visual: { actions: new Map() } };
  Object.assign(ctx, {
    sheet: { isOpen: false, showPanel: (opts) => panels.push(opts) },
    sprites: null,
    // 跟 game.js 一樣：persist(ext) 把功能模組的資料跟進度一起寫一次
    persist: vi.fn((ext) => {
      if (ext) ctx.setSave({ ...ctx.getSave(), ext: { ...ctx.getSave().ext, ...ext } });
      return true;
    }),
    showToast: (text) => toasts.push(text),
    // 自己放的彩蛋改成對話框說一句；假的對話框馬上「看完」，接著做 then（拿到新道具或稱號時開面板）
    say: (lines, speaker, then) => { dialogs.push({ lines, speaker }); then?.(); },
    features: { get: () => null },
    keepStorage: null,
  });
  return { ctx, panels, toasts, dialogs, stored: ctx.getSave };
}

describe('掛鉤（假的 ctx）', () => {
  beforeEach(() => {
    vi.stubGlobal('document', { createElement: fakeNode, querySelector: () => null, getElementById: () => null, head: fakeNode('head') });
    vi.stubGlobal('performance', { now: () => 1000 });
  });
  afterEach(() => vi.unstubAllGlobals());

  const objOf = (id) => sceneEggObjects(content, content.eggs.list.find((e) => e.id === id).scene).find((o) => o.eggId === id);

  it('重用找到的彩蛋與數量，調查物件及找到自有彩蛋後各更新一次', () => {
    const { ctx } = fakeCtx();
    eggs.onStart(ctx);
    const empty = found(ctx);
    const emptyCounts = counts(ctx);
    expect(found(ctx)).toBe(empty);
    expect(counts(ctx)).toBe(emptyCounts);
    const ref = data.list.find((entry) => entry.ref);
    ctx.game.inspected.add(inspectKey(ref.scene, ref.ref));
    expect(found(ctx)).toEqual(new Set([ref.id]));
    expect(counts(ctx).n).toBe(1);
    eggs.onInteract(ctx, objOf('cat'));
    expect(found(ctx)).toEqual(new Set([ref.id, 'cat']));
    expect(counts(ctx).n).toBe(2);
    expect(empty.size).toBe(0);
  });

  it('開始新遊戲與繼續存檔清空上一局快取，即使調查數量相同', () => {
    const { ctx, stored } = fakeCtx({ ext: { eggs: { found: ['cat', 'bin'], hat: 'straw' } } });
    const start = (save, inspected) => {
      ctx.setSave(save);
      eggs.onStart(ctx);
      ctx.game.inspected = new Set(inspected); // game.js 在 onStart 後才換這個 Set
      eggs.tick(ctx, { now: 1000, frozen: true });
    };
    const saved = stored();
    start(saved, ['dragon/arrived']);
    expect(found(ctx).has('cat')).toBe(true);
    expect(worn(ctx)?.id).toBe('straw');
    start({ ext: {} }, ['test/other']);
    expect(counts(ctx).n).toBe(0);
    expect(worn(ctx)).toBeNull();
    start(saved, ['dragon/arrived']);
    expect(found(ctx).has('cat')).toBe(true);
    expect(worn(ctx)?.id).toBe('straw');
  });

  it('換掉或收起頭上的道具時，沿用數量並更新戴著的道具', () => {
    const { ctx } = fakeCtx({ ext: { eggs: { found: ['cat', 'bin'], hat: 'straw' } } });
    eggs.onStart(ctx);
    const currentCounts = counts(ctx);
    expect(worn(ctx)?.id).toBe('straw');
    st.state.hat = 'unknown';
    expect(worn(ctx)).toBeNull();
    st.state.hat = null;
    const opts = { now: 1000 };
    expect(eggs.drawOptions(ctx, opts)).toBe(opts);
    expect(counts(ctx)).toBe(currentCounts);
  });

  it('調查看不見的彩蛋：接手、存進 ext.eggs、說一句＋提示（沒有新道具就不開面板）', () => {
    const { ctx, panels, toasts, dialogs, stored } = fakeCtx();
    eggs.onStart(ctx);
    expect(eggs.onInteract(ctx, { id: 'mailbox', lines: ['x'] })).toBe(false); // 不是彩蛋物件就不接手
    expect(eggs.onInteract(ctx, objOf('cat'))).toBe(true);
    expect(stored().ext.eggs.found).toEqual(['cat']);
    // 找到彩蛋只存一次：ext.eggs 跟著 persist 一起寫，不另外先 setFeatureData
    expect(ctx.persist).toHaveBeenCalledTimes(1);
    expect(ctx.persist.mock.calls[0][0].eggs.found).toEqual(['cat']);
    expect(panels).toHaveLength(0);
    expect(dialogs).toHaveLength(1);
    expect(dialogs[0].lines).toEqual(['eggs.list.cat.body']);
    expect(toasts).toHaveLength(1);
    expect(toasts[0].startsWith('eggs.toastFound')).toBe(true);
    // 再看一次不會多算
    eggs.onInteract(ctx, objOf('cat'));
    expect(stored().ext.eggs.found).toEqual(['cat']);
  });

  it('找到第 2 個：解鎖草帽並自動舉起來；drawOptions 畫在頭上', () => {
    const { ctx, stored } = fakeCtx();
    eggs.onStart(ctx);
    eggs.onInteract(ctx, objOf('cat'));
    expect(eggs.drawOptions(ctx, { now: 0 }).hat).toBeUndefined();
    eggs.onInteract(ctx, objOf('bin'));
    expect(stored().ext.eggs.hat).toBe('straw');
    expect(eggs.drawOptions(ctx, { now: 0 }).hat).toEqual({ sprite: 'hat-straw', sink: -1, held: true });
  });

  it('販賣機掉出來的罐子暫時蓋過道具', () => {
    const { ctx } = fakeCtx({ ext: { eggs: { found: ['cat', 'bin'], hat: 'straw' } } });
    eggs.onStart(ctx);
    eggs.onInteract(ctx, objOf('vending'));
    expect(eggs.drawOptions(ctx, { now: 2000 }).hat.sprite).toBe('hat-can');
    expect(eggs.drawOptions(ctx, { now: 1000 + content.eggs.toys.can.ms + 1 }).hat.sprite).toBe('hat-straw');
  });

  it('存檔讀回來：找到的、舉著的都還在', () => {
    const { ctx } = fakeCtx({ ext: { eggs: { found: ['cat', 'bin'], hat: 'straw' } } });
    eggs.onStart(ctx);
    const snap = eggs.snapshot(ctx, {});
    expect(snap.eggs).toMatchObject({ n: 2, total: 59, hat: 'straw', title: false });
  });

  it('ref 彩蛋（後巷的郵筒）：核心記下調查過，下一幀提示', () => {
    const { ctx, toasts } = fakeCtx();
    eggs.onStart(ctx);
    eggs.tick(ctx, { now: 0, frozen: false }); // 第一幀：記下基準
    ctx.game.inspected.add(inspectKey('interlude', 'mailbox'));
    eggs.tick(ctx, { now: 16, frozen: false });
    expect(toasts.some((t) => t.startsWith('eggs.toastFound'))).toBe(true);
    expect(eggs.snapshot(ctx, {}).eggs.found).toContain('mailbox');
  });

  it('存檔裡已經找到的 ref 不會再提示一次', () => {
    const { ctx, toasts } = fakeCtx();
    ctx.game.inspected.add(inspectKey('interlude', 'mailbox'));
    eggs.onStart(ctx);
    eggs.tick(ctx, { now: 0, frozen: false });
    eggs.tick(ctx, { now: 16, frozen: false });
    expect(toasts).toEqual([]);
  });

  it('第 37 種：給稱號（記在 ext.eggs.title），成就模組的 unlock 也被呼叫', () => {
    const own = content.eggs.list.filter((e) => !e.ref && !e.flag && !e.runner && content.scenes[e.scene]);
    expect(own.length).toBeGreaterThanOrEqual(37);
    const { ctx, panels, stored } = fakeCtx({ ext: { eggs: { found: own.slice(0, 36).map((e) => e.id) } } });
    ctx.content = { ...content, achievements: [{ id: 'eggs-37', title: 'x', body: 'y' }] };
    eggs.onStart(ctx);
    expect(eggs.snapshot(ctx, {}).eggs.title).toBe(false);
    eggs.onInteract(ctx, objOf(own[36].id));
    expect(stored().ext.eggs.title).toBe(true);
    expect(stored().ext.achievements?.['eggs-37']).toBeGreaterThan(0);
    const last = panels.at(-1);
    expect(last.nodes.some((n) => n.className?.includes('egg-title'))).toBe(true);
  });

  it('第 37 種：彩蛋、稱號成就是同一次 persist；主存檔寫成功之後才抄到本機那份', () => {
    const own = content.eggs.list.filter((e) => !e.ref && !e.flag && !e.runner && content.scenes[e.scene]);
    const keep = memoryStorage();
    const { ctx } = fakeCtx({ ext: { eggs: { found: own.slice(0, 36).map((e) => e.id) } } });
    ctx.content = { ...content, achievements: [{ id: 'eggs-37', title: 'x', body: 'y' }] };
    ctx.keepStorage = keep;
    eggs.onStart(ctx);
    ctx.persist.mockClear();
    let keepAtPersist = 'unset';
    ctx.persist.mockImplementationOnce((ext) => {
      keepAtPersist = keep.getItem(KEEP_KEY); // 寫主存檔的這一刻，本機那份還沒動
      return ctx.setSave({ ...ctx.getSave(), ext: { ...ctx.getSave().ext, ...ext } }) ?? true;
    });
    eggs.onInteract(ctx, objOf(own[36].id));
    expect(ctx.persist).toHaveBeenCalledTimes(1);
    const ext = ctx.persist.mock.calls[0][0];
    expect(ext.eggs.found).toContain(own[36].id);
    expect(ext.eggs.title).toBe(true);
    expect(ext.achievements['eggs-37']).toBeGreaterThan(0);
    expect(keepAtPersist).toBeNull();
    expect(JSON.parse(keep.getItem(KEEP_KEY)).achievements['eggs-37']).toBeGreaterThan(0);
  });

  it('第 37 種：主存檔寫失敗時不抄本機那份、不跳成就提示；之後每秒的檢查再存一次，成功了才補上', () => {
    const own = content.eggs.list.filter((e) => !e.ref && !e.flag && !e.runner && content.scenes[e.scene]);
    const keep = memoryStorage();
    const { ctx, toasts } = fakeCtx({ ext: { eggs: { found: own.slice(0, 36).map((e) => e.id) } } });
    ctx.content = { ...content, achievements: [{ id: 'eggs-37', title: 'x', body: 'y' }] };
    ctx.keepStorage = keep;
    eggs.onStart(ctx);
    ctx.persist.mockImplementationOnce((ext) => { ctx.setSave({ ...ctx.getSave(), ext: { ...ctx.getSave().ext, ...ext } }); return false; });
    resetToasts();
    vi.useFakeTimers();
    try {
      eggs.onInteract(ctx, objOf(own[36].id));
      vi.advanceTimersByTime(5000);
      expect(keep.getItem(KEEP_KEY)).toBeNull();
      expect(toasts.some((t) => t.startsWith('ach.toast'))).toBe(false);
      expect(deferredUnlocks()).toBe(1);
      achievements.tick(ctx, { now: 1e9 }); // 再存一次（假的 persist 這次成功）
      vi.advanceTimersByTime(5000);
      expect(deferredUnlocks()).toBe(0);
      expect(JSON.parse(keep.getItem(KEEP_KEY)).achievements['eggs-37']).toBeGreaterThan(0);
      expect(toasts.some((t) => t.startsWith('ach.toast'))).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('背包不再有「道具」分頁（換道具只在圖鑑）', () => {
    expect(eggs.bag).toBeUndefined();
  });
});

describe('整合修正：名字、減少動態、小蟲的保護時間', () => {
  it('看不見的彩蛋：畫面上沒有標籤，下方動作列有不爆雷的名字（繁中＋英文）', () => {
    const hidden = sceneEggObjects(content, 'interlude').filter((o) => o.hidden);
    for (const obj of hidden) {
      expect(obj.label).toBe('');
      expect(obj.focusLabel).toBe(HIDDEN_LABEL);
    }
    for (const lang of LANGS) expect(lookup(dicts[lang], HIDDEN_LABEL), lang).toBeTruthy();
    // 有 sprite 而且有 label 的彩蛋，標籤照樣畫（資料裡目前沒有這種）
    for (const egg of data.list.filter((e) => e.sprite && e.label)) {
      for (const lang of LANGS) expect(lookup(dicts[lang], egg.label), `${lang} ${egg.id}`).toBeTruthy();
    }
  });

  it('閃光：一般照原版閃；減少動態效果時不閃，只有走近才顯示靜止的第一格', () => {
    const obj = sceneEggObjects(content, 'interlude').find((o) => o.hidden && o.hint !== 'none');
    for (const now of [0, 250, 1200, 2999, 4500]) {
      expect(hintFrame(content, obj, now, false, 999)).toBe(eggPulse(content, obj, now, false));
      expect(hintFrame(content, obj, now, true, 999)).toBe(null);
      expect(hintFrame(content, obj, now, true, 10)).toBe(0);
    }
    expect(hintFrame(content, obj, 0, true, data.reducedHintPx)).toBe(0);
    expect(hintFrame(content, obj, 0, true, data.reducedHintPx + 1)).toBe(null);
    expect(hintFrame(content, { ...obj, hint: 'none' }, 0, true, 0)).toBe(null);
    expect(hintFrame(content, { ...obj, hint: 'none' }, 0, false, 0)).toBe(null);
  });

  it('小蟲出發的那一邊離玩家進場的位置太近時，從另一邊出發', () => {
    const scene = content.scenes.lobby;
    const [left, , width] = scene.walk;
    const every = data.runner.everyMs;
    let checked = 0;
    for (let pass = 1; pass < 12; pass++) {
      const now = pass * every + 300;
      const base = runnerAt(content, scene, 'lobby', now);
      const start = [base.right ? left : left + width, base.y];
      // 玩家站在中間：不換
      expect(runnerFor(content, scene, 'lobby', now, [left + width / 2, base.y])).toEqual(base);
      // 玩家站在出發點旁邊：左右對調
      const moved = runnerFor(content, scene, 'lobby', now, [start[0] + (base.right ? 10 : -10), start[1]]);
      expect(moved.right).toBe(!base.right);
      expect(moved.x).toBeCloseTo(left + width - (base.x - left));
      expect(moved.y).toBe(base.y);
      expect(dist([moved.x, moved.y], start)).toBeGreaterThan(dist([base.x, base.y], start));
      checked += 1;
    }
    expect(checked).toBeGreaterThan(0);
    // 不知道進場位置、或沒有設定 clearPx：照原版
    expect(runnerFor(content, scene, 'lobby', every + 300, null)).toEqual(runnerAt(content, scene, 'lobby', every + 300));
  });

  it('進場景後 graceMs 內碰到小蟲不算', () => {
    expect(data.runner.graceMs).toBeGreaterThanOrEqual(1000);
    expect(runnerArmed(content, 1000, null)).toBe(false);
    expect(runnerArmed(content, 1000 + data.runner.graceMs - 1, 1000)).toBe(false);
    expect(runnerArmed(content, 1000 + data.runner.graceMs, 1000)).toBe(true);
  });

  describe('掛鉤', () => {
    /** @type {{ textContent: string }} */
    let dock;
    beforeEach(() => {
      dock = { textContent: '' };
      vi.stubGlobal('document', {
        createElement: fakeNode, querySelector: () => null, getElementById: (id) => (id === 'dock-focus' ? dock : null), head: fakeNode('head'),
      });
      vi.stubGlobal('performance', { now: () => 1000 });
    });
    afterEach(() => vi.unstubAllGlobals());

    it('一進場景就碰到小蟲不會跳面板；保護時間過了碰到才抓到', () => {
      const { ctx, panels, dialogs, stored } = fakeCtx();
      const scene = ctx.game.scene;
      const [left, top, width, height] = scene.walk;
      const base = 3 * data.runner.everyMs;
      ctx.game.player.pos = [left + width / 2, top + height / 2];
      eggs.onStart(ctx);
      eggs.onEnterScene(ctx, { sceneId: 'interlude', reason: 'start' });
      eggs.tick(ctx, { now: base + 100, frozen: false }); // 進場景的第一幀
      const at = (now) => runnerFor(content, scene, 'interlude', now, ctx.game.player.pos);
      const early = at(base + 1000);
      ctx.game.player.pos = [early.x, early.y];
      eggs.tick(ctx, { now: base + 1000, frozen: false });
      expect(panels).toHaveLength(0);
      expect(stored().ext.eggs?.found ?? []).not.toContain('bug');
      const later = base + 100 + data.runner.graceMs + 200;
      const r = at(later);
      ctx.game.player.pos = [r.x, r.y];
      eggs.tick(ctx, { now: later, frozen: false });
      expect(stored().ext.eggs.found).toContain('bug');
      expect(panels).toHaveLength(0); // 第一個彩蛋沒有新道具，只說一句＋提示
      expect(dialogs).toHaveLength(1);
    });

    it('下方動作列（hud.js 的 labelOf）：看不見的彩蛋用 focusLabel，其他東西照舊用 label', () => {
      const hidden = sceneEggObjects(content, 'interlude').find((o) => o.hidden);
      expect(hidden.label).toBe('');
      expect(labelOf(hidden)).toBe(HIDDEN_LABEL);
      const shown = sceneEggObjects(content, 'interlude').find((o) => !o.hidden && o.label);
      if (shown) expect(labelOf(shown)).toBe(shown.label);
      expect(labelOf({ id: 'mailbox', label: 'x', lines: ['y'] })).toBe('x');
      expect(labelOf({ id: 'gate', act: true, cleared: true, label: 'a', clearedLabel: 'b' })).toBe('b');
      expect(eggs.drawOverlay).toBeUndefined(); // 以前的暫補拿掉了，名字只由 hud.js 寫
    });
  });
});

describe('runnerPaused：準備中的廣場不出小蟲', () => {
  it('廣場還沒點燈時暫停，點燈後恢復；其他場景不受影響', () => {
    expect(runnerPaused('plaza', new Set())).toBe(true);
    expect(runnerPaused('plaza', new Set([FINALE_FLAG]))).toBe(true);
    expect(runnerPaused('plaza', new Set([FINALE_FLAG, FESTIVAL_LIT_FLAG]))).toBe(false);
    expect(runnerPaused('lobby', new Set())).toBe(false);
  });
});
