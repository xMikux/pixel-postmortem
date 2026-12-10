import { describe, expect, it } from 'vitest';
import {
  createGovernor, effectiveLevel, FX_CHOICES, FX_LEVELS, initialAutoLevel, isFxChoice, isFxLevel, median, parseFxSetting,
  screenEffects, serializeFxSetting, stepDown, weaker,
} from '../../public/js/game/features/fx-level.js';
import { ambientLayers, createFxEngine, layerCount, normalizeLayer } from '../../public/js/game/features/fx-engine.js';
import { createFxFeature, fxChoice, fxLevel, setFxChoice } from '../../public/js/game/features/fx.js';
import { HOOKS, validateFeatures } from '../../public/js/game/registry.js';
import features from '../../public/js/game/features/index.js';
import { seededRng } from '../../public/js/game/replay.js';
import { cleanExt } from '../../public/js/game/save.js';
import { content, dicts } from '../helpers/content.js';

const fx = content.fx;
const WORLD = { w: content.world.w, h: content.world.h };
const VIEW = { camX: 0, camY: 0, viewW: WORLD.w, viewH: WORLD.h };
const FAR = { x: -999, y: -999, vx: 0, vy: 0, moving: false, stillMs: 0 };

/** 只數畫了幾次的假畫布。 */
function fakeCanvas(width = 1280, height = 720) {
  const g = {
    canvas: { width, height },
    calls: 0,
    fillStyle: '', strokeStyle: '', globalAlpha: 1, globalCompositeOperation: 'source-over', lineWidth: 1,
    save() {}, restore() {}, setTransform() {}, beginPath() {}, moveTo() {}, lineTo() {}, clearRect() {},
    fillRect() { g.calls += 1; },
    stroke() { g.calls += 1; },
  };
  return g;
}

function engine(level = 'std', type = 'motes', seed = 7) {
  const e = createFxEngine(fx, { rng: seededRng(seed), motion: content.motion });
  e.setLevel(level);
  e.setScene(type, WORLD);
  return e;
}

/** 跑 seconds 秒（每幀 1/60）。 */
function run(e, seconds, actor = FAR, from = 0) {
  let now = from;
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    now += 1000 / 60;
    e.update(1 / 60, now, typeof actor === 'function' ? actor(now) : actor);
  }
  return now;
}

const offsets = (e) => e.state.layers.flatMap((L) => L.parts.map((p) => Math.hypot(p.ox, p.oy)));

describe('特效等級：選擇', () => {
  it('四個等級由弱到強，選單多一個「自動」', () => {
    expect(FX_LEVELS).toEqual(['off', 'low', 'std', 'high']);
    expect(FX_CHOICES).toEqual(['auto', 'off', 'low', 'std', 'high']);
    expect(isFxLevel('std')).toBe(true);
    expect(isFxLevel('auto')).toBe(false);
    expect(isFxChoice('auto')).toBe(true);
    expect(isFxChoice('ultra')).toBe(false);
    expect(weaker('high', 'low')).toBe('low');
    expect(stepDown('high')).toBe('std');
    expect(stepDown('std')).toBe('low');
    expect(stepDown('low')).toBe('low');
    expect(stepDown('off')).toBe('off');
  });

  it('玩家選了就用玩家的；沒選（自動）用量到的', () => {
    expect(effectiveLevel({ choice: 'high', auto: 'low' })).toBe('high');
    expect(effectiveLevel({ choice: 'off', auto: 'std' })).toBe('off');
    expect(effectiveLevel({ choice: 'auto', auto: 'low' })).toBe('low');
    expect(effectiveLevel({ choice: 'auto', auto: 'std' })).toBe('std');
  });

  it('prefers-reduced-motion：自動就是「關」；玩家自己選的照玩家選的', () => {
    expect(effectiveLevel({ choice: 'auto', auto: 'std', reduced: true })).toBe('off');
    expect(effectiveLevel({ choice: 'auto', auto: 'low', reduced: true })).toBe('off');
    expect(effectiveLevel({ choice: 'off', auto: 'std', reduced: true })).toBe('off');
    expect(effectiveLevel({ choice: 'low', auto: 'std', reduced: true })).toBe('low');
    expect(effectiveLevel({ choice: 'std', auto: 'low', reduced: true })).toBe('std');
    expect(effectiveLevel({ choice: 'high', auto: 'std', reduced: true })).toBe('high');
  });

  it('存檔裡的設定：壞掉或沒有就當作自動，寫出去再讀回來一樣', () => {
    expect(parseFxSetting(undefined)).toEqual({ choice: 'auto', auto: null });
    expect(parseFxSetting('std')).toEqual({ choice: 'auto', auto: null });
    expect(parseFxSetting({ level: 'ultra', auto: 'high' })).toEqual({ choice: 'auto', auto: null });
    expect(parseFxSetting({ level: 'low' })).toEqual({ choice: 'low', auto: null });
    expect(parseFxSetting(serializeFxSetting('auto', 'low'))).toEqual({ choice: 'auto', auto: 'low' });
    expect(serializeFxSetting('high', null)).toEqual({ level: 'high' });
    // 放得進存檔的 ext
    expect(cleanExt({ fx: serializeFxSetting('auto', 'std') })).toEqual({ fx: { level: 'auto', auto: 'std' } });
  });
});

describe('特效等級：依裝置自動選', () => {
  it('還沒量之前的猜測：弱的裝置從「少」開始，其他從「標準」；上次量到的優先；不會自己選「多」', () => {
    expect(initialAutoLevel({})).toBe('std');
    expect(initialAutoLevel({ cores: 8, memory: 8 })).toBe('std');
    expect(initialAutoLevel({ cores: 2 })).toBe('low');
    expect(initialAutoLevel({ cores: 8, memory: 2 })).toBe('low');
    expect(initialAutoLevel({ cores: 2, saved: 'std' })).toBe('std');
    expect(initialAutoLevel({ cores: 16, saved: 'low' })).toBe('low');
    expect(initialAutoLevel({ cores: 64, memory: 64 })).not.toBe('high');
    // 「減少動態效果」不影響這個猜測（它只記裝置跑得動哪一級；自動要不要關是 effectiveLevel 決定）
    expect(initialAutoLevel({ reduced: true, cores: 16, memory: 8 })).toBe('std');
  });

  /** 用固定的影格時間餵 seconds 秒，回傳過程中換過的等級。 */
  function feed(gov, frameMs, seconds, from = 0) {
    const changes = [];
    let now = from;
    const end = from + seconds * 1000;
    while (now < end) {
      const next = gov.push(now);
      if (next) changes.push(next);
      now += frameMs;
    }
    return { changes, now };
  }

  it('前幾秒很順（60 FPS）：維持標準', () => {
    const gov = createGovernor('std', fx.auto);
    expect(feed(gov, 16.7, 20).changes).toEqual([]);
    expect(gov.level).toBe('std');
    expect(gov.frameMs).toBeCloseTo(16.7, 1);
    expect(gov.windows).toBeGreaterThan(3);
  });

  it('前幾秒就慢（30 FPS）：第一個視窗量完馬上降到「少」，之後不再往下降', () => {
    const gov = createGovernor('std', fx.auto);
    const { changes } = feed(gov, 33.3, 4);
    expect(changes).toEqual(['low']);
    expect(feed(gov, 33.3, 30, 4000).changes).toEqual([]);
    expect(gov.level).toBe('low');
  });

  it('暖機那段（剛進遊戲）不算', () => {
    const gov = createGovernor('std', fx.auto);
    let now = 0;
    for (; now < fx.auto.warmupMs; now += 60) expect(gov.push(now)).toBeNull();
    expect(feed(gov, 16.7, 6, now).changes).toEqual([]);
    expect(gov.level).toBe('std');
  });

  it('玩到一半變慢：要連續兩個視窗都慢才降，只慢一下不降', () => {
    const gov = createGovernor('std', fx.auto);
    let { now } = feed(gov, 16.7, 6);
    // 一個視窗慢，下一個又順了
    ({ now } = feed(gov, 30, 2.6, now));
    expect(gov.level).toBe('std');
    ({ now } = feed(gov, 16.7, 6, now));
    expect(gov.level).toBe('std');
    // 一直慢
    const { changes } = feed(gov, 30, 8, now);
    expect(changes).toEqual(['low']);
  });

  it('分頁切到背景或卡住的長間隔不算慢', () => {
    const gov = createGovernor('std', fx.auto);
    let { now } = feed(gov, 16.7, 2);
    for (let i = 0; i < 6; i++) {
      now += 5000; // 切走五秒
      expect(gov.push(now)).toBeNull();
      ({ now } = feed(gov, 16.7, 1, now + 16.7));
    }
    expect(gov.level).toBe('std');
  });

  it('從「少」猜起、實際很順：升回「標準」一次；上次是量出來的「少」就不升', () => {
    const hinted = createGovernor('low', { ...fx.auto, upgrade: true });
    expect(feed(hinted, 16.7, 5).changes).toEqual(['std']);
    const measured = createGovernor('low', { ...fx.auto, upgrade: false });
    expect(feed(measured, 16.7, 20).changes).toEqual([]);
    expect(measured.level).toBe('low');
  });

  it('自動不會選「多」或「關」', () => {
    expect(createGovernor('high', fx.auto).level).toBe('std');
    expect(createGovernor('off', fx.auto).level).toBe('std');
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });
});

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

  it('每一種氣氛跑一分鐘：粒子都還在場景附近，數值沒有壞掉', () => {
    for (const type of Object.keys(fx.ambient)) {
      const e = engine('high', type, 11);
      run(e, 60, (now) => ({ x: 320 + Math.sin(now / 700) * 200, y: 250 + Math.cos(now / 900) * 60, vx: 90, vy: 20, moving: true, stillMs: 0 }));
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
  }, 30000); // 單跑約 2 秒；整套一起跑、高負載時會超過預設的 5 秒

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

describe('特效模組的接線', () => {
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
});
