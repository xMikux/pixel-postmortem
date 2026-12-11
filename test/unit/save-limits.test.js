// 功能模組資料靠近上限（EXT_MAX_CHARS）時，存檔不能整份丟掉一個模組（Task CQ-B2，B-R-02）。
// fixture：test/fixtures/defense-limit/v4-defend-near-limit.json——ext.defend 的 JSON 剛好 3,999 字，有正式進度（蓋好 m1、m4、m5，
// 試過 m1+m4+m5，wall-98 蓋到 150）與看不懂的欄位 futureField；旁邊還有 ext.eggs 與不認得的 ext.future-mod。
// 防守房間第一次寫回會補上另外兩道牆（writeDefense），拆掉 m5 之後是 4,022 字，超過上限。
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanExt, createSaveStore, decodeSave, EXT_MAX_CHARS, fitExt, fitsExt, SAVE_KEY, serializeSave,
} from '../../public/js/game/save.js';
import defenseFeature, { buildWall, toggle } from '../../public/js/game/features/defense.js';
import { doorOpen } from '../../public/js/game/progress.js';
import { content } from '../helpers/content.js';
import { memoryStorage } from '../helpers/storage.js';

const FIXTURE = readFileSync(new URL('../fixtures/defense-limit/v4-defend-near-limit.json', import.meta.url), 'utf8');
const ORIGINAL = JSON.parse(FIXTURE);

/** @param {string} tag */
function fakeNode(tag) {
  return {
    tag, className: '', textContent: '', dataset: {}, children: /** @type {unknown[]} */ ([]),
    append(/** @type {unknown[]} */ ...nodes) { this.children.push(...nodes); },
    setAttribute() {},
    addEventListener() {},
  };
}

/**
 * 從 storage 開機（跟 main.js 一樣 decodeSave → createSaveStore），ctx 的存檔服務照 game.js 接到 store。
 * @param {string} raw 存檔字串
 */
function boot(raw) {
  const storage = memoryStorage({ [SAVE_KEY]: raw });
  const { save } = decodeSave(raw, content);
  if (!save) throw new Error('fixture did not load');
  const store = createSaveStore(/** @type {any} */ (storage), save);
  const log = /** @type {unknown[]} */ ([]);
  const panels = /** @type {any[]} */ ([]);
  const game = /** @type {any} */ ({
    sceneId: 'defend', scene: content.scenes.defend, cards: [], inspected: new Set(), visual: { particles: [] }, player: { pos: [320, 268] },
  });
  game.doorOpen = (/** @type {any} */ obj) => doorOpen(content, game.cards, obj.door);
  /** @param {Record<string, unknown> | undefined} ext */
  const persist = (ext) => store.set({ ...store.get(), ...(ext ? { ext: { ...store.get().ext, ...ext } } : {}), scene: 'defend', pos: [...game.player.pos] });
  const ctx = /** @type {any} */ ({
    content, game, visible: [], keepStorage: null,
    t: (/** @type {string} */ key) => key,
    reduced: () => true,
    replaying: () => false,
    getSave: store.get,
    featureData: (/** @type {string} */ id) => store.get().ext?.[id],
    setFeatureData: (/** @type {string} */ id, /** @type {unknown} */ value) => store.set({ ...store.get(), ext: { ...store.get().ext, [id]: value } }),
    persist: vi.fn(persist),
    refreshObjects: () => { ctx.visible = defenseFeature.objects(ctx, [...game.scene.objects]); },
    clearFloats: () => {},
    addFloat: () => {},
    showToast: (/** @type {string} */ text) => log.push(`toast ${text}`),
    showBanner: () => {},
    say: (/** @type {string[]} */ lines, /** @type {unknown} */ _speaker, /** @type {(() => void) | undefined} */ then) => { log.push(['say', ...lines]); then?.(); },
    markInspected: () => {},
    sheet: { showPanel: (/** @type {any} */ opts) => panels.push(opts) },
  });
  ctx.refreshObjects();
  /** 重新整理：從 storage 再讀一次。 */
  const reload = () => decodeSave(storage.getItem(SAVE_KEY), content).save;
  return { storage, store, ctx, log, panels, reload };
}

describe('fixture 靠近上限', () => {
  it('ext.defend 剛好 3,999 字，原樣讀得進來', () => {
    expect(JSON.stringify(ORIGINAL.ext.defend)).toHaveLength(EXT_MAX_CHARS - 1);
    const { reload } = boot(FIXTURE);
    expect(reload()?.ext?.defend).toEqual(ORIGINAL.ext.defend);
  });
});

describe('B-R-02：防守資料合併後存不下', () => {
  beforeEach(() => {
    vi.stubGlobal('document', { createElement: fakeNode });
    vi.stubGlobal('performance', { now: () => 1000 });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('拆掉 m5：存不下（4,022 字）→ 什麼都不改、提示可以再試；重新整理後防守進度、看不懂的欄位、其他模組都在', () => {
    const { storage, store, ctx, log, reload } = boot(FIXTURE);
    toggle(ctx, 'm5');
    expect(log).toContain('toast update.saveFailed');
    expect(log).not.toContain('toast defense.removedToast');
    expect(storage.getItem(SAVE_KEY)).toBe(FIXTURE); // 一筆都沒寫
    expect(store.get().ext?.defend).toEqual(ORIGINAL.ext.defend); // 記憶體也還是上一次完整的
    const back = reload();
    expect(back?.ext?.defend).toEqual(ORIGINAL.ext.defend);
    expect(back?.ext?.eggs).toEqual(ORIGINAL.ext.eggs);
    expect(back?.ext?.['future-mod']).toEqual(ORIGINAL.ext['future-mod']);
  });

  it('補牆：存不下一樣不改、提示失敗；牆的磚數不變', () => {
    const { storage, ctx, log, reload } = boot(FIXTURE);
    buildWall(ctx, ctx.visible.find((/** @type {any} */ o) => o.unfinished === 'wall-83'));
    expect(log).toContain('toast update.saveFailed');
    expect(storage.getItem(SAVE_KEY)).toBe(FIXTURE);
    expect(reload()?.ext?.defend).toEqual(ORIGINAL.ext.defend);
  });

  it('影子跑完：存不下就不記這次（試過的組合不變），進度照樣存成一筆，重新整理後防守資料還在', () => {
    const { storage, ctx, log, panels, reload } = boot(FIXTURE);
    const shadow = ctx.visible.find((/** @type {any} */ o) => o.rerun);
    expect(defenseFeature.onInteract(ctx, shadow)).toBe(true);
    defenseFeature.tick(ctx, /** @type {any} */ ({ now: 1e9 }));
    expect(ctx.persist).toHaveBeenCalledTimes(1);
    expect(ctx.persist.mock.calls[0][0]).toBeUndefined(); // 沒有帶 ext.defend
    expect(log).toContain('toast update.saveFailed');
    expect(panels[0]?.kind).toBe('defense-result');
    const back = reload();
    expect(back?.ext?.defend).toEqual(ORIGINAL.ext.defend);
    expect(back?.ext?.['future-mod']).toEqual(ORIGINAL.ext['future-mod']);
    expect(JSON.parse(/** @type {string} */ (storage.getItem(SAVE_KEY))).scene).toBe('defend');
  });

  it('對照：同樣的資料小 30 字（存得下）時照常寫，看不懂的欄位也留著', () => {
    const smaller = structuredClone(ORIGINAL);
    smaller.ext.defend.futureField = smaller.ext.defend.futureField.slice(30);
    const { ctx, log, reload } = boot(JSON.stringify(smaller));
    toggle(ctx, 'm5');
    expect(log).toContain('toast defense.removedToast');
    const back = reload()?.ext?.defend;
    expect(back.built).toEqual(['m1', 'm4']);
    expect(back.tried).toEqual(['m1+m4+m5']);
    expect(back.walls).toEqual({ 'wall-98': 150, 'wall-83': 83, 'wall-147': 147 });
    expect(back.futureField).toBe(smaller.ext.defend.futureField);
  });
});

describe('B-R-02：存檔這一層（每個模組都適用）', () => {
  const base = /** @type {import('../../public/js/game/save.js').SaveData} */ ({
    lang: 'zh-TW', scene: 'lobby', pos: null, inspected: [], kind: 'robot', name: '', cards: [], ext: { eggs: { found: ['cat'] }, plaza: { run: { ms: 5 } } },
  });

  it('fitExt：存不下的模組改用上一次寫進去的值，並列在 over；上一次也沒有就只能省略', () => {
    const big = { pad: 'x'.repeat(EXT_MAX_CHARS) };
    expect(fitsExt(big)).toBe(false);
    expect(fitsExt({ ok: 1 })).toBe(true);
    expect(fitExt({ eggs: big, plaza: 1 }, { eggs: { found: ['cat'] } })).toEqual({ ext: { eggs: { found: ['cat'] }, plaza: 1 }, over: ['eggs'] });
    expect(fitExt({ eggs: big }, undefined)).toEqual({ ext: undefined, over: ['eggs'] });
    // 存得下的時候跟 cleanExt 一樣
    expect(fitExt({ a: 1, Bad: 2, b: undefined }, undefined)).toEqual({ ext: cleanExt({ a: 1, Bad: 2, b: undefined }), over: [] });
  });

  it('store.set：某個模組長到存不下 → 照樣寫（進度、其他模組都存），那個模組留著上一次完整的值，回傳 false；下次存得下就恢復', () => {
    const storage = memoryStorage({ [SAVE_KEY]: serializeSave(base) });
    const store = createSaveStore(/** @type {any} */ (storage), base);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const huge = { found: ['cat'], junk: 'x'.repeat(EXT_MAX_CHARS) };
    expect(store.set({ ...base, scene: 'services', ext: { ...base.ext, eggs: huge, plaza: { run: { ms: 9 } } } })).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    const disk = JSON.parse(/** @type {string} */ (storage.getItem(SAVE_KEY)));
    expect(disk.scene).toBe('services');
    expect(disk.ext.eggs).toEqual({ found: ['cat'] });
    expect(disk.ext.plaza).toEqual({ run: { ms: 9 } });
    expect(store.get().ext?.eggs).toBe(huge); // 記憶體照樣更新（跟其他寫入失敗一樣）
    expect(store.set({ ...base, ext: { ...base.ext, eggs: { found: ['cat', 'dog'] } } })).toBe(true);
    expect(JSON.parse(/** @type {string} */ (storage.getItem(SAVE_KEY))).ext.eggs).toEqual({ found: ['cat', 'dog'] });
    warn.mockRestore();
  });

  it('各模組現在的最大資料量都遠低於上限（量測：全部解開／全部找到時的 JSON 長度）', () => {
    const now = 1_765_000_000_000;
    const sizes = {
      achievements: JSON.stringify(Object.fromEntries(content.achievements.map((/** @type {any} */ a) => [a.id, now]))).length,
      eggs: JSON.stringify({ found: content.eggs.list.map((/** @type {any} */ e) => e.id), hat: 'x'.repeat(20), title: true }).length,
      defend: JSON.stringify({
        built: ['m1', 'm4', 'm5'], tried: Array.from({ length: 20 }, () => 'm1+m2+m3'),
        walls: Object.fromEntries(content.defense.walls.map((/** @type {any} */ w) => [w.id, w.total])), achievement: true,
      }).length,
    };
    for (const n of Object.values(sizes)) expect(n).toBeLessThan(EXT_MAX_CHARS / 2);
  });
});
