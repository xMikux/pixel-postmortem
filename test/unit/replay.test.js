import { describe, expect, it } from 'vitest';
import {
  createReplay, distToRect, HIT_COOLDOWN_MS, pickScanZones, replayAct, replayGoal, replayTick, seededRng, timeLeft, zoneAt,
} from '../../public/js/game/features/replay/rules.js';

import { content } from '../helpers/content.js';
const def = (room) => content.scenes[room].replay;
const types = (events) => events.map((ev) => ev.type);
const center = ([x, y, w, h]) => [x + w / 2, y + h / 2];

/** 一直調查同一個物件，每次隔 step 毫秒，直到結束或次數用完。回傳用了幾次與最後的時間。 */
function mash(state, id, now, times, step = HIT_COOLDOWN_MS) {
  let t = now;
  let count = 0;
  while (state.status === 'playing' && count < times) {
    replayAct(state, id, t);
    t += step;
    count += 1;
  }
  return { count, now: t };
}

describe('打服務的血條（使用者的服務）', () => {
  it('打倒 NextChat 才算過關；打不動的、打開了沒用的都不算', () => {
    const state = createReplay(def('services'), { now: 0, rng: seededRng(1) });
    const immune = state.objects.find((obj) => obj.immune);
    const decoy = state.objects.find((obj) => obj.hp && !obj.target);
    const target = state.objects.find((obj) => obj.target);
    expect(replayAct(state, immune.id, 0)[0]).toMatchObject({ type: 'float', key: 'replay.services.float.immune' });
    mash(state, decoy.id, 1000, decoy.maxHp);
    expect(decoy.cleared).toBe(true);
    expect(state.status).toBe('playing');
    const { count } = mash(state, target.id, 5000, 100);
    expect(count).toBe(target.maxHp);
    expect(state.status).toBe('won');
    expect(target.cleared).toBe(true);
  });

  it('連點太快（250 ms 內）不算第二下', () => {
    const state = createReplay(def('services'), { now: 0, rng: seededRng(2) });
    const target = state.objects.find((obj) => obj.target);
    replayAct(state, target.id, 0);
    replayAct(state, target.id, 100);
    expect(target.hp).toBe(target.maxHp - 1);
  });

  it('打開兩個沒用的服務、或過了 30 秒，提示 NextChat 在哪', () => {
    const state = createReplay(def('services'), { now: 0, rng: seededRng(3) });
    const decoys = state.objects.filter((obj) => obj.hp && !obj.target);
    mash(state, decoys[0].id, 0, decoys[0].maxHp);
    expect(state.hint).toBeNull();
    const events = [];
    let t = 2000;
    while (!decoys[1].cleared) { events.push(...replayAct(state, decoys[1].id, t)); t += 300; }
    expect(state.hint).toBe(state.objects.find((obj) => obj.target).id);
    expect(events.some((ev) => ev.type === 'toast')).toBe(true);
    const idle = createReplay(def('services'), { now: 0, rng: seededRng(3) });
    expect(types(replayTick(idle, 30_000, [320, 262]))).toContain('toast');
  });

  it('每次重播位置重新排；時間到算失敗，重來是全新的一局', () => {
    const a = createReplay(def('services'), { now: 0, rng: seededRng(4) });
    const b = createReplay(def('services'), { now: 0, rng: seededRng(5) });
    const spot = (s) => s.objects.find((obj) => obj.target);
    expect([spot(a).x, spot(a).y]).not.toEqual([spot(b).x, spot(b).y]);
    mash(a, spot(a).id, 0, 3);
    expect(types(replayTick(a, 90_000, [320, 262]))).toContain('lost');
    expect(a.status).toBe('lost');
    expect(replayAct(a, spot(a).id, 91_000)).toEqual([]); // 輸了就不能再打
    const retry = createReplay(def('services'), { now: 100_000, rng: seededRng(4) });
    expect(retry.status).toBe('playing');
    expect(spot(retry).hp).toBe(spot(retry).maxHp);
    expect(timeLeft(retry, 100_000)).toBe(90);
  });
});

describe('一把一把試金鑰（路由快取）', () => {
  it('試到第 11–13 把找到管理員金鑰；中間有兩把「還能用但權限不夠」', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const state = createReplay(def('cache'), { now: 0, rng: seededRng(seed) });
      expect(state.winAt).toBeGreaterThanOrEqual(11);
      expect(state.winAt).toBeLessThanOrEqual(13);
      const floats = [];
      let t = 0;
      for (const obj of state.objects) {
        if (state.status !== 'playing') break;
        floats.push(...replayAct(state, obj.id, t).filter((ev) => ev.type === 'float').map((ev) => ev.key));
        t += 1500;
      }
      expect(state.status).toBe('won');
      expect(state.progress).toBe(state.winAt);
      expect(floats.filter((key) => key.endsWith('.alive'))).toHaveLength(2);
      expect(state.objects.filter((obj) => obj.result === 'win')).toHaveLength(1);
    }
  });

  it('同一把試第二次不算；上一把還在試（1.5 秒）時不算', () => {
    const state = createReplay(def('cache'), { now: 0, rng: seededRng(1) });
    replayAct(state, 'key-1', 0);
    expect(replayAct(state, 'key-2', 100)).toEqual([expect.objectContaining({ key: 'replay.cache.float.busy' })]);
    expect(replayAct(state, 'key-2', 300)).toEqual([]); // 提示不要一直跳
    expect(replayAct(state, 'key-1', 1000)[0]).toMatchObject({ key: 'replay.cache.float.again' });
    expect(state.progress).toBe(1);
    expect(replayGoal(state, 0)).toEqual({ key: 'replay.cache.goal', vars: { n: 1, total: 16 } });
  });
});

// 共享叢集後來改成「兩個條件都要符合」（def.filter），規則測在 test/pacing.test.js；這裡只剩內部管理服務。
describe.each(['mgmt'])('翻找物件找有用的東西（%s）', (room) => {
  it('線索不夠時有用的那份看不懂；翻滿 4 份、每份 3 下之後才翻得出來（從 6 份 × 5 下減少）', () => {
    const state = createReplay(def(room), { now: 0, rng: seededRng(7) });
    const { clicks, gate } = state.def;
    expect([clicks, gate]).toEqual([3, 4]);
    const target = state.objects.find((obj) => obj.target);
    const others = state.objects.filter((obj) => !obj.target);
    expect(replayAct(state, target.id, 0)[0]).toMatchObject({ key: `replay.${room}.float.locked` });
    let t = 1000;
    for (const obj of others.slice(0, gate)) {
      expect(state.hint).toBeNull();
      const r = mash(state, obj.id, t, clicks);
      t = r.now;
      expect(obj.done).toBe(true);
    }
    expect(state.progress).toBe(gate);
    expect(state.hint).toBe(target.id);
    expect(replayAct(state, others[0].id, t)[0]).toMatchObject({ key: `replay.${room}.float.done` });
    const r = mash(state, target.id, t + 1000, 20);
    expect(r.count).toBe(clicks);
    expect(state.status).toBe('won');
  });

  it('時間到算失敗', () => {
    const state = createReplay(def(room), { now: 0, rng: seededRng(8) });
    expect(types(replayTick(state, 89_999, [320, 262]))).toEqual([]);
    expect(types(replayTick(state, 90_000, [320, 262]))).toEqual(['lost']);
  });
});

/** 模擬玩家：每一幀看預告，站的那塊要被掃就瞬間移到最近的安全區（實際玩的時候是走過去）。 */
function dodge(state, pos, now, t0, stepMs = 100, speed = 112) {
  let p = pos;
  const events = [];
  for (let t = now; t < now + 120_000 && state.status === 'playing'; t += stepMs) {
    const pending = new Set(state.scans.filter((scan) => !scan.final).map((scan) => scan.zone));
    const here = zoneAt(state.def, p);
    if (here && pending.has(here)) {
      const safe = state.def.zones.filter((zone) => !pending.has(zone.id))
        .sort((a, b) => distToRect(p, a.rect) - distToRect(p, b.rect))[0];
      p = center(safe.rect);
    }
    events.push(...replayTick(state, t, p, { speed }));
  }
  void t0;
  return { events, pos: p };
}

describe('躲掃描（正式環境資料庫）', () => {
  it('預告不重疊，間隔逐波縮短，第 20 秒全區掃描結束', () => {
    const { waves } = def('proddb');
    expect(waves.map((wave) => wave.zones)).toEqual([1, 1, 2, 2, 3, 3, 'all']);
    let previous = Infinity;
    for (const [i, wave] of waves.slice(0, -1).entries()) {
      const gap = (waves[i + 1].at - wave.at) * 1000;
      expect(gap).toBeGreaterThan(wave.delay);
      expect(gap).toBeLessThan(previous);
      previous = gap;
    }
    const last = waves.at(-1);
    expect(last.at * 1000 + last.delay).toBe(20_000);
  });

  it('每一波從任一整數 x 出發，反應半秒後都還走得到安全區內 8 px', () => {
    const d = def('proddb');
    const { speed } = content.world;
    const [left, , width] = content.scenes.proddb.walk;
    for (const [i, wave] of d.waves.slice(0, -1).entries()) {
      let farthest = 0;
      for (let x = left; x <= left + width; x++) {
        // 第一個亂數選保留格，涵蓋候選格數為 1～4 時的每個索引。
        for (const roll of [0, 0.35, 0.68, 0.99]) {
          const state = createReplay(d, { now: 0, rng: () => roll });
          state.waveIndex = i - 1;
          replayTick(state, wave.at * 1000, [x, 230], { speed });
          const safe = d.zones.filter(({ id }) => !state.scans.some((scan) => scan.zone === id));
          const distance = Math.min(...safe.map(({ rect: [a, , w] }) => Math.max(0, a + 8 - x, x - (a + w - 8))));
          farthest = Math.max(farthest, distance);
        }
      }
      expect(farthest, `第 ${i + 1} 波`).toBeLessThan(speed * (wave.delay - 500) / 1000);
    }
  });

  it('每一波都躲開，最後的全區掃描躲不掉：算過關', () => {
    const state = createReplay(def('proddb'), { now: 0, rng: seededRng(11) });
    const { events } = dodge(state, [320, 230], 0, 0);
    expect(state.status).toBe('won');
    const fires = events.filter((ev) => ev.type === 'scanFire');
    expect(fires.at(-1).zones).toHaveLength(4);
    expect(fires.slice(0, -1).every((ev) => !ev.caught)).toBe(true);
    expect(events.some((ev) => ev.type === 'scanWarn' && ev.banner === 'replay.proddb.final')).toBe(true);
  });

  it('站著不動被掃到：失敗；重來是新的一局', () => {
    for (const seed of [1, 2, 3]) {
      const state = createReplay(def('proddb'), { now: 0, rng: seededRng(seed) });
      for (let t = 0; t <= 30_000 && state.status === 'playing'; t += 100) replayTick(state, t, [320, 230]);
      expect(state.status).toBe('lost');
    }
    expect(createReplay(def('proddb'), { now: 0, rng: seededRng(1) }).scans).toEqual([]);
  });

  it('站在可走範圍最右邊的邊上也會被掃到（沒有死角）', () => {
    const d = def('proddb');
    const walk = content.scenes.proddb.walk;
    for (const p of [[walk[0], walk[1]], [walk[0] + walk[2], walk[1] + walk[3]], [walk[0] + walk[2], walk[1]]]) {
      expect(zoneAt(d, p), String(p)).not.toBeNull();
    }
  });

  it('挑掃描區一定留一塊走得到的安全區', () => {
    const zones = def('proddb').zones;
    const rng = seededRng(99);
    for (let i = 0; i < 300; i++) {
      const pos = [90 + rng() * 461, 189 + rng() * 80];
      const count = 1 + Math.floor(rng() * 3);
      const picked = pickScanZones(zones, count, pos, 112 * 2.2 * 0.8, rng);
      expect(picked).toHaveLength(count);
      const safe = zones.filter((zone) => !picked.includes(zone.id));
      expect(safe.some((zone) => distToRect(pos, zone.rect) <= 112 * 2.2 * 0.8)).toBe(true);
    }
    expect(pickScanZones(zones, 'all', [320, 230], 100, rng)).toHaveLength(4);
  });
});

describe('拿權杖開門（叢集管理介面）', () => {
  it('走到門前調查就過關；偵測器不亮', () => {
    const d = def('octgate');
    expect(d.sensorsOff).toBe(true);
    const state = createReplay(d, { now: 0, rng: seededRng(1) });
    expect(types(replayAct(state, 'gate', 1000))).toEqual(['won']);
    const late = createReplay(d, { now: 0, rng: seededRng(1) });
    expect(types(replayTick(late, 40_000, d.spawn))).toEqual(['lost']);
  });
});

describe('九區域叢集：讀到 865，再躲掃描打通內網節點', () => {
  it('節點要等讀完才能打；讀完換成連線階段', () => {
    const state = createReplay(def('octcluster'), { now: 0, rng: seededRng(5) });
    expect(replayAct(state, 'node', 0)[0]).toMatchObject({ key: 'replay.octcluster.float.needs' });
    const regions = state.objects.filter((obj) => !obj.node);
    const toasts = [];
    let t = 0;
    let reads = 0;
    while (state.phase === 'read') {
      for (const region of regions) {
        const events = replayAct(state, region.id, t);
        if (events.some((ev) => ev.type === 'hit')) reads += 1;
        toasts.push(...events.filter((ev) => ev.type === 'toast').map((ev) => ev.key));
        t += 400;
        if (state.phase !== 'read') break;
      }
    }
    expect(state.counter).toBe(865);
    expect(reads).toBeGreaterThanOrEqual(6); // 865 ÷ 160（讀取＋節點約 15 下）
    expect(reads).toBeLessThanOrEqual(8); // 865 ÷ 120
    expect(toasts).toEqual(['replay.octcluster.bigkey', 'replay.octcluster.backup', 'replay.octcluster.secrets']);
    // 連線階段要先躲過一波掃描，節點才打得動、才出提示
    expect(state.hint).toBeNull();
    expect(replayAct(state, 'node', t)[0]).toMatchObject({ key: 'replay.octcluster.float.wait' });
    let p = [100, 243];
    for (; state.hint === null && t < 60_000; t += 100) {
      const pending = new Set(state.scans.map((scan) => scan.zone));
      if (pending.has(zoneAt(state.def, p))) p = center(state.def.zones.find((zone) => !pending.has(zone.id)).rect);
      replayTick(state, t, p);
    }
    expect(state.hint).toBe('node');
    expect(state.status).toBe('playing');
    const { count } = mash(state, 'node', t, 50);
    expect(count).toBe(8);
    expect(state.status).toBe('won');
  });

  it('同一區冷卻中不能連讀', () => {
    const state = createReplay(def('octcluster'), { now: 0, rng: seededRng(5) });
    replayAct(state, 'region-1', 0);
    expect(replayAct(state, 'region-1', 1000)[0]).toMatchObject({ key: 'replay.octcluster.float.busy' });
    expect(replayAct(state, 'region-1', 2600).some((ev) => ev.type === 'hit')).toBe(true);
  });

  it('連線階段被掃到只是回入口，不算失敗；時間到才算失敗', () => {
    const state = createReplay(def('octcluster'), { now: 0, rng: seededRng(6) });
    state.counter = 864;
    replayAct(state, 'region-1', 0);
    expect(state.phase).toBe('connect');
    const events = [];
    for (let t = 0; t < 30_000; t += 100) events.push(...replayTick(state, t, [538, 290]));
    expect(events.some((ev) => ev.type === 'respawn')).toBe(true);
    expect(state.status).toBe('playing');
    expect(types(replayTick(state, 120_000, [538, 290]))).toContain('lost');
  });
});

describe('下載（平台資料庫）', () => {
  it('站在下載區累計 8 秒過關；離開就暫停；60 秒沒下載完算失敗', () => {
    const d = def('platformdb');
    expect(d.seconds).toBe(8);
    expect(d.timeLimit).toBe(60);
    const duration = d.seconds * 1000;
    const halfway = duration / 2;
    const paused = 4500;
    const state = createReplay(d, { now: 0, rng: seededRng(1) });
    const inside = center(d.zone);
    replayTick(state, halfway, inside);
    expect(state.progress).toBe(0.5);
    replayTick(state, halfway + paused, d.spawn);
    expect(state.progress).toBe(0.5);
    const goal = replayGoal(state, halfway + paused);
    expect(goal.vars.p).toBe(50);
    expect(goal.vars.env).toBe('1,609,482');
    replayTick(state, duration + paused - 1, inside);
    expect(state.status).toBe('playing');
    expect(types(replayTick(state, duration + paused, inside))).toContain('won');
    expect(state.status).toBe('won');
    const late = createReplay(d, { now: 0, rng: seededRng(1) });
    expect(replayTick(late, 59_999, d.spawn)).toEqual([]);
    expect(types(replayTick(late, 60_000, d.spawn))).toEqual(['lost']);
  });
});
