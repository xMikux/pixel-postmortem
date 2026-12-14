import { describe, expect, it } from 'vitest';
import { FX_CHOICES, FX_LEVELS } from '../../public/js/game/features/fx-level.js';
import { ambientLayers, layerCount, normalizeLayer } from '../../public/js/game/features/fx-engine.js';
import { content, dicts } from '../helpers/content.js';
import { engine, FAR, fakeCanvas, fx, run, VIEW, WORLD } from '../helpers/fx-run.js';

const offsets = (e) => e.state.layers.flatMap((L) => L.parts.map((p) => Math.hypot(p.ox, p.oy)));

describe('fx.json', () => {
  it('四個等級都有設定，顆數一級比一級多，「關」是 0', () => {
    expect(Object.keys(fx.levels)).toEqual([...FX_LEVELS]);
    expect(fx.levels.off.ambient).toBe(0);
    expect(fx.levels.off.burst).toBe(0);
    expect(fx.levels.low.ambient).toBeLessThan(fx.levels.std.ambient);
    expect(fx.levels.std.ambient).toBeLessThan(fx.levels.high.ambient);
    // 「少」沒有畫面閃光與震動（減少動態效果時用的就是這一級）
    expect(fx.levels.low.screen).toBe(0);
  });

  it('每個場景的 ambient 都有對應的氣氛粒子與腳步樣式', () => {
    for (const [id, scene] of Object.entries(content.scenes)) {
      expect(ambientLayers(fx, content.motion, scene.ambient).length, id).toBeGreaterThan(0);
      expect(fx.ambient[scene.ambient], `${id}: ${scene.ambient}`).toBeTruthy();
      expect(fx.steps[scene.ambient] ?? fx.steps.default, id).toBeTruthy();
    }
  });

  it('「換你防守」用修補光點，「祭典廣場」用煙火（比較安靜的版本：隔 4–8 秒一發，只在最上面那一帶）', () => {
    expect(content.scenes.defend.ambient).toBe('patch');
    expect(content.scenes.plaza.ambient).toBe('fireworks');
    const e = engine('std', 'fireworks', 21);
    const L = e.state.layers.find((layer) => layer.kind === 'firework');
    expect(L.every).toEqual([4, 8]);
    let launched = 0;
    let flying = false;
    let now = 0;
    for (let i = 0; i < 120 * 60; i++) {
      now += 1000 / 60;
      e.update(1 / 60, now, FAR);
      const rocket = L.fw.rocket;
      if (rocket && !flying) {
        launched += 1;
        expect(rocket.y1).toBeGreaterThanOrEqual(WORLD.h * 0.06 - 0.001);
        expect(rocket.y1).toBeLessThanOrEqual(WORLD.h * 0.2 + 0.001);
      }
      flying = Boolean(rocket);
    }
    // 兩分鐘：最密每 4.5 秒一發（26 發），最疏每 8.5 秒一發（14 發）
    expect(launched).toBeGreaterThanOrEqual(13);
    expect(launched).toBeLessThanOrEqual(27);
    // 沒設 every、band 的煙火（原版的寫法）維持原本的節奏
    expect(normalizeLayer({ kind: 'firework', n: 1 }).every).toEqual([1.5, 3]);
  });

  it('每一層的設定都讀得懂；原版 motion.json 的寫法也讀得懂', () => {
    for (const [type, layers] of Object.entries(fx.ambient)) {
      for (const raw of layers) {
        const layer = normalizeLayer(raw);
        expect(layer, `${type}/${raw.kind}`).toBeTruthy();
        if (layer.kind !== 'firework') expect(layer.n).toBeGreaterThan(0);
        for (const color of layer.colors) expect(color).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
    for (const [type, layers] of Object.entries(content.motion.ambient.types)) {
      expect(layers.map(normalizeLayer).every(Boolean), type).toBe(true);
    }
    expect(normalizeLayer({ kind: 'nope' })).toBeNull();
    // fx.json 沒有的名稱退回原版的同名設定；都沒有就是空的
    expect(ambientLayers({ ambient: {} }, content.motion, 'motes').length).toBe(1);
    expect(ambientLayers(fx, content.motion, 'nope')).toEqual([]);
    expect(ambientLayers(fx, content.motion, null)).toEqual([]);
  });

  it('文字兩個語言都有', () => {
    for (const lang of ['zh-TW', 'en']) {
      expect(dicts[lang].fx.label).toBeTruthy();
      for (const choice of FX_CHOICES) expect(dicts[lang].fx.choice[choice], `${lang} ${choice}`).toBeTruthy();
      for (const level of FX_LEVELS) expect(dicts[lang].fx.note[level], `${lang} ${level}`).toBeTruthy();
      expect(dicts[lang].fx.noteAuto).toContain('{level}');
      expect(dicts[lang].fx.noteReduced).toBeTruthy();
    }
  });
});

describe('粒子引擎：氣氛粒子', () => {
  it('顆數跟著等級：關 0 ＜ 少 ＜ 標準 ＜ 多', () => {
    for (const type of Object.keys(fx.ambient)) {
      const n = Object.fromEntries(FX_LEVELS.map((level) => [level, engine(level, type).counts().ambient]));
      expect(n.off, type).toBe(0);
      expect(n.low, type).toBeGreaterThan(0);
      expect(n.low, type).toBeLessThan(n.std);
      expect(n.std, type).toBeLessThan(n.high);
      expect(n.high, type).toBeLessThanOrEqual(420);
    }
    expect(layerCount({ kind: 'rise', n: 100 }, fx.levels.low)).toBe(40);
    expect(layerCount({ kind: 'rise', n: 100 }, fx.levels.off)).toBe(0);
  });

  it('比原版多：標準下每個場景至少一百多顆（原版大螢幕最多 120、手機一個畫面約 7 顆）', () => {
    for (const scene of Object.values(content.scenes)) {
      expect(engine('std', scene.ambient).counts().ambient).toBeGreaterThanOrEqual(130);
    }
  });

  it('換等級不用重進場景：顆數馬上調整', () => {
    const e = engine('std', 'embers');
    const std = e.counts().ambient;
    e.setLevel('low');
    expect(e.counts().ambient).toBeLessThan(std);
    e.setLevel('off');
    expect(e.counts().ambient).toBe(0);
    e.setLevel('high');
    expect(e.counts().ambient).toBeGreaterThan(std);
  });

  it('「關」完全不畫，也不會生出特效粒子', () => {
    const e = engine('off', 'motes');
    e.step(100, 100, 1, 0);
    e.inspect(100, 100);
    e.cardGet(100, 100);
    e.won(100, 100, VIEW);
    e.lost(100, 100);
    run(e, 0.5);
    const g = fakeCanvas();
    expect(e.draw(g, 'under', VIEW) + e.draw(g, 'over', VIEW)).toBe(0);
    expect(e.drawScreen(g, 500)).toBe(0);
    expect(g.calls).toBe(0);
    expect(e.counts()).toEqual({ ambient: 0, bursts: 0, tops: 0 });
    expect(e.shakeOffset(500)).toEqual([0, 0]);
  });

  it('每種氣氛在高密度下連跑 20 秒：粒子數量穩定、位置在場景附近，數值有限', () => {
    for (const type of Object.keys(fx.ambient)) {
      const e = engine('high', type, 11);
      const initialCount = e.counts().ambient;
      run(e, 20, (now) => ({ x: 320 + Math.sin(now / 700) * 200, y: 250 + Math.cos(now / 900) * 60, vx: 90, vy: 20, moving: true, stillMs: 0 }), 0, 30);
      expect(e.counts().ambient, type).toBe(initialCount);
      for (const L of e.state.layers) {
        for (const p of L.parts) {
          const x = p.bx + p.ox;
          const y = p.by + p.oy;
          expect(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(p.a), `${type}/${L.kind}`).toBe(true);
          expect(x, `${type}/${L.kind} x`).toBeGreaterThan(-140);
          expect(x, `${type}/${L.kind} x`).toBeLessThan(WORLD.w + 140);
          expect(y, `${type}/${L.kind} y`).toBeGreaterThan(-140);
          expect(y, `${type}/${L.kind} y`).toBeLessThan(WORLD.h + 140);
          expect(Math.hypot(p.ox, p.oy)).toBeLessThanOrEqual(fx.react.maxOffset + 0.001);
        }
      }
      const g = fakeCanvas();
      expect(e.draw(g, 'under', VIEW) + e.draw(g, 'over', VIEW), type).toBeGreaterThan(0);
    }
  }, 30000);

  it('手機只畫鏡頭裡的：同一個場景，小鏡頭畫的次數比整個場景少', () => {
    const e = engine('std', 'motes');
    run(e, 1);
    const whole = fakeCanvas(1280, 720);
    e.draw(whole, 'under', VIEW);
    e.draw(whole, 'over', VIEW);
    const phone = fakeCanvas(1170, 2160);
    const view = { camX: 220, camY: 0, viewW: 195, viewH: 360 };
    e.draw(phone, 'under', view);
    e.draw(phone, 'over', view);
    expect(phone.calls).toBeGreaterThan(0);
    expect(phone.calls).toBeLessThan(whole.calls * 0.6);
  });
});

describe('粒子引擎：對玩家反應', () => {
  const HERE = { x: 320, y: 200, vx: 0, vy: 0, moving: false, stillMs: 0 };
  const near = (e, cx, cy, r) => e.state.layers.flatMap((L) => L.parts)
    .filter((p) => Math.hypot(p.bx + p.ox - cx, p.by + p.oy - cy) < r).length;

  it('玩家不在附近：粒子照自己的路徑走，沒有被推開', () => {
    const e = engine('std', 'motes');
    run(e, 3);
    expect(Math.max(...offsets(e))).toBe(0);
  });

  it('靠近時散開：站著的玩家身邊的粒子比沒有玩家時少', () => {
    const count = (actor) => {
      const e = engine('std', 'fog', 3);
      run(e, 4, actor);
      return near(e, HERE.x, HERE.y - fx.react.bodyUp, fx.react.fleeR * 0.6);
    };
    expect(count(HERE)).toBeLessThan(count(FAR));
  });

  it('走過去揚起：走過的路上粒子被帶開、往上掀', () => {
    const e = engine('std', 'paper', 5);
    const walk = (now) => ({ x: 100 + now * 0.112, y: 220, vx: 112, vy: 0, moving: true, stillMs: 0 });
    run(e, 3, walk);
    const moved = e.state.layers.flatMap((L) => L.parts).filter((p) => Math.hypot(p.ox, p.oy) > 2);
    expect(moved.length).toBeGreaterThan(3);
    // 平均是往上（y 變小）
    expect(moved.reduce((sum, p) => sum + p.oy, 0) / moved.length).toBeLessThan(0);
    // 走遠之後慢慢回到原本的路徑
    const before = Math.max(...offsets(e));
    run(e, 12, FAR, 3000);
    expect(Math.max(...offsets(e))).toBeLessThan(before * 0.5);
  });

  it('調查時聚過來：物件旁的粒子變多，結束後散開', () => {
    const e = engine('std', 'motes', 9);
    let now = run(e, 2);
    const before = near(e, 320, 180, 24);
    e.gather(320, 180);
    now = run(e, 0.8, FAR, now);
    const during = near(e, 320, 180, 24);
    expect(during).toBeGreaterThan(before + 3);
    expect(e.state.gathers.length).toBe(1);
    run(e, 8, FAR, now);
    expect(e.state.gathers.length).toBe(0);
    expect(near(e, 320, 180, 24)).toBeLessThan(during);
  });

  it('螢火蟲怕人：走近會躲開；站著不動一陣子會好奇地靠過來', () => {
    const scared = engine('std', 'fireflies', 4);
    run(scared, 3, { ...HERE, stillMs: 0 });
    const curious = engine('std', 'fireflies', 4);
    run(curious, 8, (now) => ({ ...HERE, stillMs: now }));
    const r = fx.react.curiousRing + 10;
    expect(near(curious, HERE.x, HERE.y - fx.react.bodyUp, r)).toBeGreaterThan(near(scared, HERE.x, HERE.y - fx.react.bodyUp, r));
  });

  it('「少」還是會反應；雨、火花不受影響', () => {
    const e = engine('low', 'petalRain', 2);
    run(e, 3, (now) => ({ x: 100 + now * 0.112, y: 220, vx: 112, vy: 0, moving: true, stillMs: 0 }));
    const rain = e.state.layers.find((L) => L.kind === 'streak');
    const petals = e.state.layers.find((L) => L.kind === 'fall');
    expect(rain.parts.every((p) => p.ox === 0 && p.oy === 0)).toBe(true);
    expect(petals.parts.some((p) => Math.hypot(p.ox, p.oy) > 1)).toBe(true);
  });

  it('重播開始的倒帶：氣氛粒子先倒著走再恢復', () => {
    const e = engine('std', 'embers', 6);
    let now = run(e, 1);
    const p = e.state.layers.find((L) => L.kind === 'rise').parts.find((q) => q.t > 0.3 && q.t < 0.7);
    const t0 = p.t;
    e.replayStart(300, 200);
    now = run(e, 0.2, FAR, now);
    expect(p.t).toBeLessThan(t0); // 倒著走
    const t1 = p.t;
    run(e, 1.5, FAR, now);
    expect(p.t).toBeGreaterThan(t1); // 恢復往前
    expect(e.state.rewind).toBeNull();
  });
});
