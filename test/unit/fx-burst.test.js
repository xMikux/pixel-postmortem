// 特效引擎的互動特效：走路揚塵、各種特效、畫面閃光與震動、拿到卡的星星、上限。
import { describe, expect, it } from 'vitest';
import { engine, FAR, fakeCanvas, fx, run, VIEW } from '../helpers/fx-run.js';

describe('粒子引擎：互動特效', () => {
  it('走路揚塵的顆數跟著等級，每個場景有自己的樣式', () => {
    const n = (level, type = 'motes') => {
      const e = engine(level, type);
      e.step(100, 200, 1, 0);
      return e.counts().bursts;
    };
    expect(n('off')).toBe(0);
    expect(n('low')).toBeGreaterThan(0);
    expect(n('low')).toBeLessThan(n('std'));
    expect(n('std')).toBeLessThan(n('high'));
    const e = engine('std', 'embers');
    e.step(100, 200, 1, 0);
    expect(e.state.bursts.every((b) => fx.steps.embers.colors.includes(b.color))).toBe(true);
    const ghost = engine('std', 'embers');
    ghost.step(100, 200, 1, 0, { style: 'ghost' });
    expect(ghost.state.bursts.every((b) => fx.steps.ghost.colors.includes(b.color))).toBe(true);
  });

  it('每一種特效都會生出粒子，過幾秒全部消失', () => {
    const recipes = {
      step: (e) => e.step(100, 200, 0, 1, { big: true }),
      inspect: (e) => e.inspect(100, 200),
      talk: (e) => e.inspect(100, 200, true),
      doorOpen: (e) => e.doorOpen(100, 200),
      doorLocked: (e) => e.doorLocked(100, 200),
      doorUnlock: (e) => e.doorUnlock(100, 200),
      arrive: (e) => e.arrive(100, 200),
      cardGet: (e) => e.cardGet(100, 200),
      replayStart: (e) => e.replayStart(100, 200),
      replayEnd: (e) => e.replayEnd(100, 200, 200, 200),
      won: (e) => e.won(100, 200, VIEW),
      lost: (e) => e.lost(100, 200),
      hit: (e) => e.hit(100, 200),
      pop: (e) => e.pop(100, 200),
      popBad: (e) => e.pop(100, 200, false),
      egg: (e) => e.egg(100, 200),
      water: (e) => e.water(100, 200),
    };
    for (const [name, fire] of Object.entries(recipes)) {
      const e = engine('std', 'motes');
      let now = run(e, 0.1);
      fire(e);
      expect(e.counts().bursts, name).toBeGreaterThan(0);
      now = run(e, 0.1, FAR, now);
      const g = fakeCanvas();
      e.draw(g, 'over', VIEW);
      expect(g.calls, name).toBeGreaterThan(0);
      run(e, 4, FAR, now);
      expect(e.counts().bursts, name).toBe(0);
      expect(e.state.flashes.length, name).toBe(0);
    }
  });

  it('畫面閃光與震動只在「標準」以上：重播開始、過關、失敗', () => {
    const std = engine('std');
    let now = run(std, 0.1);
    std.lost(100, 200);
    expect(std.state.flashes.length).toBe(1);
    now = run(std, 0.05, FAR, now);
    const [dx, dy] = std.shakeOffset(now);
    expect(Math.abs(dx) + Math.abs(dy)).toBeGreaterThan(0);
    expect(std.drawScreen(fakeCanvas(), now)).toBe(1);
    run(std, 1, FAR, now);
    expect(std.shakeOffset(now + 1000)).toEqual([0, 0]);

    const low = engine('low');
    now = run(low, 0.1);
    low.lost(100, 200);
    low.won(100, 200, VIEW);
    low.replayStart(100, 200);
    expect(low.state.flashes.length).toBe(0);
    expect(low.state.rewind).toBeNull();
    expect(low.shakeOffset(now + 10)).toEqual([0, 0]);
    expect(low.counts().bursts).toBeGreaterThan(0); // 粒子還是有，只是少一半
  });

  it('拿到卡：面板四周的星星與飛進背包的星星畫在最上層', () => {
    const e = engine('std');
    let now = run(e, 0.1);
    e.cardShine({ left: 100, top: 100, width: 300, height: 200 }, 2);
    e.cardFly([250, 200], [600, 30], 2);
    expect(e.counts().tops).toBeGreaterThan(20);
    expect(e.counts().bursts).toBe(0);
    now = run(e, 0.3, FAR, now);
    const g = fakeCanvas(800, 600);
    expect(e.drawTop(g, 1, 2)).toBeGreaterThan(0);
    // 飛的那幾顆最後到背包按鈕
    const flyer = e.state.tops.find((b) => b.path);
    run(e, flyer.life - flyer.age - 0.02, FAR, now);
    expect(Math.hypot(flyer.x - 600, flyer.y - 30)).toBeLessThan(12);
    run(e, 3, FAR, now + 2000);
    expect(e.counts().tops).toBe(0);
  });

  it('特效粒子有上限：狂放也不會無限增加', () => {
    const e = engine('high');
    for (let i = 0; i < 200; i++) e.won(100, 200, VIEW);
    expect(e.counts().bursts).toBeLessThanOrEqual(Math.round(fx.maxBursts * fx.levels.high.burst));
  });
});
