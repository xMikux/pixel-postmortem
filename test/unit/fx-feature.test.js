// 特效模組（features/fx.js）接上遊戲：設定與存檔、減少動態、自動降級、各種時機放的特效。
import { describe, expect, it } from 'vitest';
import { FX_CHOICES, FX_LEVELS, median, screenEffects } from '../../public/js/game/features/fx-level.js';
import { createFxFeature, fxChoice, fxLevel, setFxChoice } from '../../public/js/game/features/fx.js';
import { HOOKS, validateFeatures } from '../../public/js/game/registry.js';
import features from '../../public/js/game/features/index.js';
import { content } from '../helpers/content.js';
import { fakeCanvas, fx, VIEW } from '../helpers/fx-run.js';

/** 假的 ctx：只有模組會用到的部分。 */
function fakeCtx({ save = {}, reduced = false } = {}) {
  const store = { ext: save };
  const game = {
    sceneId: 'lobby', scene: content.scenes.lobby, player: { pos: [200, 292], moving: false },
    visual: { particles: [] }, replay: null, doorOpen: () => true,
  };
  return {
    content, world: content.world, game, visible: content.scenes.lobby.objects, sprites: null,
    reducedFlag: reduced,
    reduced() { return this.reducedFlag; },
    t: (key) => key,
    featureData: (id) => store.ext[id],
    setFeatureData: (id, value) => { store.ext = { ...store.ext, [id]: value }; },
    replaying: () => Boolean(game.replay),
    sheet: { kind: null, isOpen: false }, dialog: { open: false },
    canvas: { style: {} }, layout: { scale: 2 },
    view: () => ({ ...VIEW }),
    store,
  };
}

describe('特效模組：接線、設定與存檔', () => {
  it('排在清單最前面（重播接手的調查它也看得到），介面合規，拿到卡的掛鉤在', () => {
    expect(features[0].id).toBe('fx');
    expect(validateFeatures(features)).toEqual([]);
    expect(HOOKS.onCards).toBe('emit');
    expect(typeof features[0].onCards).toBe('function');
  });

  it('給設定面板用的匯出：setFxChoice 改選擇，fxChoice 讀玩家選的，fxLevel 讀實際的等級', () => {
    expect(typeof setFxChoice).toBe('function');
    expect(FX_CHOICES).toContain(fxChoice());
    expect(typeof fxLevel()).toBe('string');
  });

  it('預設是自動；讀得到存檔裡的選擇', () => {
    const fresh = createFxFeature();
    fresh.hooks.init(fakeCtx());
    expect(fresh.state.choice).toBe('auto');
    expect(fresh.state.level).toBe('std');

    const saved = createFxFeature();
    saved.hooks.init(fakeCtx({ save: { fx: { level: 'low' } } }));
    expect(saved.state.choice).toBe('low');
    expect(saved.state.level).toBe('low');
    expect(saved.state.engine.state.level).toBe('low');
  });

  it('選了等級就存進存檔；「從頭開始」清掉 ext 之後，進遊戲時補寫回去', () => {
    const f = createFxFeature();
    const ctx = fakeCtx();
    f.hooks.init(ctx);
    f.setChoice(ctx, 'high');
    expect(ctx.store.ext.fx).toEqual({ level: 'high' });
    expect(f.state.level).toBe('high');
    ctx.store.ext = {}; // 從頭開始
    f.hooks.onStart(ctx);
    expect(ctx.store.ext.fx).toEqual({ level: 'high' });
    f.setChoice(ctx, 'nope');
    expect(f.state.choice).toBe('high');
    f.setChoice(ctx, 'auto');
    expect(ctx.store.ext.fx).toEqual({ level: 'auto' });
  });
});

describe('特效模組：prefers-reduced-motion（減少動態）', () => {
  it('prefers-reduced-motion：沒選過（自動）一開遊戲就是「關」，不畫也不量；系統設定關掉後回到裝置的等級', () => {
    const f = createFxFeature();
    const ctx = fakeCtx({ reduced: true });
    f.hooks.init(ctx);
    expect(f.state.choice).toBe('auto');
    expect(f.state.level).toBe('off');
    f.hooks.onStart(ctx);
    f.hooks.onEnterScene(ctx, { reason: 'start' });
    expect(f.state.engine.counts().ambient).toBe(0);
    // 開著「減少動態效果」時不量影格時間：再慢也不會把「少」記進存檔
    let now = 0;
    for (; now < 8000; now += 34) f.hooks.tick(ctx, { now, dt: 0.034, frozen: false });
    expect(f.state.level).toBe('off');
    expect(f.state.auto).toBe('std');
    expect(ctx.store.ext.fx?.auto).toBeUndefined();
    const g = fakeCanvas();
    const opts = f.hooks.drawOptions(ctx, { now });
    opts.fxLayer('under', g, VIEW);
    opts.fxLayer('over', g, VIEW);
    expect(g.calls).toBe(0);
    // 系統設定關掉：下一幀就回到「標準」
    ctx.reducedFlag = false;
    f.hooks.tick(ctx, { now: now + 17, dt: 1 / 60, frozen: false });
    expect(f.state.level).toBe('std');
    expect(f.state.engine.counts().ambient).toBeGreaterThan(100);
    ctx.reducedFlag = true;
    f.hooks.tick(ctx, { now: now + 34, dt: 1 / 60, frozen: false });
    expect(f.state.level).toBe('off');
    expect(f.state.engine.state.level).toBe('off');
  });

  it('prefers-reduced-motion：玩家手動選「少」以上，就照玩家選的', () => {
    for (const level of ['low', 'std', 'high']) {
      const f = createFxFeature();
      const ctx = fakeCtx({ save: { fx: { level } }, reduced: true });
      f.hooks.init(ctx);
      expect(f.state.choice).toBe(level);
      expect(f.state.level).toBe(level);
    }
    // 在標題畫面從自動（關）改選「少」，馬上生效並存檔；改回自動又是關
    const f = createFxFeature();
    const ctx = fakeCtx({ reduced: true });
    f.hooks.init(ctx);
    expect(f.state.level).toBe('off');
    f.setChoice(ctx, 'low');
    expect(f.state.level).toBe('low');
    expect(ctx.store.ext.fx).toEqual({ level: 'low' });
    f.setChoice(ctx, 'auto');
    expect(f.state.level).toBe('off');
  });

  it('prefers-reduced-motion：不管手動選哪一級，都沒有畫面閃光與震動（規則）', () => {
    for (const level of FX_LEVELS) expect(screenEffects({ level, levels: fx.levels, reduced: true }), level).toBe(false);
    expect(screenEffects({ level: 'off', levels: fx.levels })).toBe(false);
    expect(screenEffects({ level: 'low', levels: fx.levels })).toBe(false);
    expect(screenEffects({ level: 'std', levels: fx.levels })).toBe(true);
    expect(screenEffects({ level: 'high', levels: fx.levels })).toBe(true);
    expect(screenEffects({ level: 'std', levels: undefined })).toBe(false);
  });

  it('prefers-reduced-motion：手動選「標準」「多」時不閃不震，粒子照選的量；系統設定關掉後閃光與震動回來', () => {
    for (const level of ['std', 'high']) {
      const f = createFxFeature();
      const ctx = fakeCtx({ save: { fx: { level } }, reduced: true });
      f.hooks.init(ctx);
      f.hooks.onStart(ctx);
      f.hooks.onEnterScene(ctx, { reason: 'start' });
      const engine = f.state.engine;
      expect(f.state.level).toBe(level);
      // 粒子照玩家選的量
      const plain = createFxFeature();
      const plainCtx = fakeCtx({ save: { fx: { level } } });
      plain.hooks.init(plainCtx);
      plain.hooks.onEnterScene(plainCtx, { reason: 'start' });
      expect(engine.counts().ambient).toBe(plain.state.engine.counts().ambient);
      expect(engine.counts().ambient).toBeGreaterThan(0);

      // 重播失敗：引擎排了閃光與震動，但畫面上不閃、畫布不動
      engine.lost(200, 280);
      expect(engine.state.flashes.length).toBeGreaterThan(0);
      expect(engine.state.shake).not.toBeNull();
      const g = fakeCanvas();
      const now = engine.state.now + 50;
      f.hooks.drawOverlay(ctx, g, { now });
      expect(g.calls, level).toBe(0);
      expect(ctx.canvas.style.transform ?? '').toBe('');
      // 還沒放完的也清掉，系統設定關掉時不會突然補閃一下
      expect(engine.state.flashes).toHaveLength(0);
      expect(engine.state.shake).toBeNull();

      // 系統設定關掉：下一次失敗就會閃、會震
      ctx.reducedFlag = false;
      engine.lost(200, 280);
      const g2 = fakeCanvas();
      f.hooks.drawOverlay(ctx, g2, { now: engine.state.now + 50 });
      expect(g2.calls, level).toBeGreaterThan(0);
      expect(ctx.canvas.style.transform).toMatch(/^translate\(/);
    }
  });
});

describe('特效模組：自動降級與接手場景的粒子', () => {
  it('自動降級：遊戲跑不順，幾秒後降到「少」並記在存檔；玩家自己選的不會被改', () => {
    const f = createFxFeature();
    const ctx = fakeCtx();
    f.hooks.init(ctx);
    f.hooks.onStart(ctx);
    f.hooks.onEnterScene(ctx, { reason: 'start' });
    let now = 0;
    for (; now < 5000; now += 34) f.hooks.tick(ctx, { now, dt: 0.034, frozen: false });
    expect(f.state.level).toBe('low');
    expect(ctx.store.ext.fx).toEqual({ level: 'auto', auto: 'low' });

    const picked = createFxFeature();
    const ctx2 = fakeCtx({ save: { fx: { level: 'std' } } });
    picked.hooks.init(ctx2);
    picked.hooks.onStart(ctx2);
    picked.hooks.onEnterScene(ctx2, { reason: 'start' });
    for (now = 0; now < 8000; now += 34) picked.hooks.tick(ctx2, { now, dt: 0.034, frozen: false });
    expect(picked.state.level).toBe('std');
    expect(ctx2.store.ext.fx).toEqual({ level: 'std' });
  });

  it('接手場景的粒子（drawOptions 的 fxLayer），核心丟出來的灰塵收走換成自己的', () => {
    const f = createFxFeature();
    const ctx = fakeCtx();
    f.hooks.init(ctx);
    f.hooks.onStart(ctx);
    f.hooks.onEnterScene(ctx, { reason: 'start' });
    expect(f.state.engine.counts().ambient).toBeGreaterThan(100);
    const opts = f.hooks.drawOptions(ctx, { now: 0 });
    expect(typeof opts.fxLayer).toBe('function');
    ctx.game.player.moving = true;
    f.hooks.tick(ctx, { now: 5000, dt: 1 / 60, frozen: false });
    ctx.game.player.pos = [202, 292];
    f.hooks.tick(ctx, { now: 5017, dt: 1 / 60, frozen: false });
    ctx.game.visual.particles.push({ kind: 'dust', x: 202, y: 292, at: 5017 }, { kind: 'dust', x: 202, y: 292, at: 5017 });
    const g = fakeCanvas();
    opts.fxLayer('under', g, VIEW);
    opts.fxLayer('over', g, VIEW);
    expect(ctx.game.visual.particles.length).toBe(0);
    expect(f.state.engine.counts().bursts).toBe(fx.steps.default.n);
    expect(g.calls).toBeGreaterThan(0);
  });
});

describe('特效模組：各種時機放的特效與 snapshot', () => {
  it('調查、開門、拿到卡、重播開始與結束、過關都會放特效；onInteract 不接手', () => {
    const f = createFxFeature();
    const ctx = fakeCtx();
    f.hooks.init(ctx);
    f.hooks.onStart(ctx);
    f.hooks.onEnterScene(ctx, { reason: 'start' });
    const E = f.state.engine;
    const fired = (act) => {
      E.state.bursts.length = 0;
      act();
      return E.counts().bursts;
    };
    const sign = content.scenes.lobby.objects.find((o) => o.id === 'sign-cloud');
    const door = content.scenes.lobby.objects.find((o) => o.door);
    expect(fired(() => expect(f.hooks.onInteract(ctx, sign, { now: 0 })).toBe(false))).toBeGreaterThan(0);
    expect(E.state.gathers.length).toBe(1);
    expect(fired(() => expect(f.hooks.onInteract(ctx, door, { now: 0 })).toBe(false))).toBeGreaterThan(0);
    expect(fired(() => f.hooks.onCards(ctx, { fresh: ['ev-nextchat'] }))).toBeGreaterThan(0);
    expect(fired(() => f.hooks.onCards(ctx, { fresh: [] }))).toBe(0);
    expect(fired(() => f.hooks.onEnterScene(ctx, { reason: 'replay-start' }))).toBeGreaterThan(0);
    // 重播中：物件被打開、狀態變成過關
    ctx.game.replay = { state: { status: 'playing', objects: [{ id: 'a', x: 100, y: 200, sprite: 'none' }] } };
    f.hooks.tick(ctx, { now: 6000, dt: 1 / 60, frozen: false });
    ctx.game.replay.state.objects[0].cleared = true;
    expect(fired(() => f.hooks.tick(ctx, { now: 6017, dt: 1 / 60, frozen: false }))).toBeGreaterThan(0);
    ctx.game.replay.state.status = 'won';
    expect(fired(() => f.hooks.tick(ctx, { now: 6034, dt: 1 / 60, frozen: false }))).toBeGreaterThan(30);
    ctx.game.replay = null;
    expect(fired(() => f.hooks.onEnterScene(ctx, { reason: 'replay-end' }))).toBeGreaterThan(0);
  });

  it('門剛解鎖的那一下放特效（面板開著時先等）', () => {
    const f = createFxFeature();
    const ctx = fakeCtx();
    let open = false;
    ctx.game.doorOpen = () => open;
    f.hooks.init(ctx);
    f.hooks.onStart(ctx);
    f.hooks.onEnterScene(ctx, { reason: 'start' });
    const E = f.state.engine;
    f.hooks.tick(ctx, { now: 1000, dt: 1 / 60, frozen: false });
    expect(E.counts().bursts).toBe(0);
    open = true;
    ctx.sheet.isOpen = true;
    f.hooks.tick(ctx, { now: 2000, dt: 1 / 60, frozen: true });
    expect(E.counts().bursts).toBe(0);
    ctx.sheet.isOpen = false;
    f.hooks.tick(ctx, { now: 3000, dt: 1 / 60, frozen: false });
    expect(E.counts().bursts).toBeGreaterThan(10);
    E.state.bursts.length = 0;
    f.hooks.tick(ctx, { now: 4000, dt: 1 / 60, frozen: false });
    expect(E.counts().bursts).toBe(0); // 只放一次
  });

  it('snapshot 多一個 fx 欄位（等級、顆數、每幀花的時間）', () => {
    const f = createFxFeature();
    const ctx = fakeCtx();
    f.hooks.init(ctx);
    f.hooks.onEnterScene(ctx, { reason: 'start' });
    const snap = f.hooks.snapshot(ctx, { scene: 'lobby' });
    expect(snap.scene).toBe('lobby');
    expect(snap.fx).toMatchObject({ level: 'std', choice: 'auto', auto: 'std' });
    expect(snap.fx.ambient).toBeGreaterThan(100);
  });

  it('snapshot 的影格時間只算最近 240 幀（中位數與 p95），花的時間也有', () => {
    const f = createFxFeature();
    const ctx = fakeCtx({ save: { fx: { level: 'std' } } });
    f.hooks.init(ctx);
    f.hooks.onEnterScene(ctx, { reason: 'start' });
    const empty = f.hooks.snapshot(ctx, {}).fx;
    expect(empty.frameMs).toBeNull();
    expect(empty.costMs).toBeNull();
    let now = 1000;
    /** 模組記下的每一筆：這一幀的 now 減上一幀的 now */
    const gaps = [];
    for (let i = 0; i < 300; i++) {
      // 不整齊、有重複、超過 240 筆會繞回去
      const next = now + 10 + ((i * 37) % 23) * 0.5 + (i % 5 ? 0 : i * 0.001);
      if (i) gaps.push(next - now);
      now = next;
      f.hooks.tick(ctx, { now, dt: 1 / 60, frozen: false });
      f.hooks.drawOverlay(ctx, fakeCanvas(), { now });
    }
    // 跟改用環狀緩衝之前一樣：最近 240 筆排序後取中位數與第 floor(n × 0.95) 筆
    const recent = gaps.slice(-240).sort((x, y) => x - y);
    const snap = f.hooks.snapshot(ctx, {}).fx;
    expect(snap.frameMs).toBe(median(recent));
    expect(snap.frameP95).toBe(recent[Math.floor(240 * 0.95)]);
    expect(snap.costMs).toBeGreaterThanOrEqual(0);
    expect(snap.costP95).toBeGreaterThanOrEqual(snap.costMs);
  });
});
