// 節奏調整（RV1 的 R5、R6、R14）。
// - 第四間（東京共享叢集）改成「兩個條件都要符合」：點一下看私有網路，連得到的再查資料庫憑證（原版卡 c-cleanup 的兩個條件）
// - 第二章：管理介面的偵測器轉過來看、沒反應；9 區域要先躲過一波掃描才能打節點；平台資料庫下載時畫面下緣一行字
// - R14：節點的目標列改成「還要打 N 下」
import { describe, expect, it } from 'vitest';
import pacing, {
  chipsFor, EDGE_FADE_MS, EDGE_HOLD_MS, edgeAlpha, GLANCE_RANGE, glanceOffset, LENS, sensorsToLook,
} from '../../public/js/game/features/pacing.js';
import {
  createReplay, HIT_COOLDOWN_MS, nodeLocked, replayAct, replayGoal, replayTick, seededRng, zoneAt,
} from '../../public/js/game/replay.js';
import { lookup } from '../../public/js/engine/i18n.js';
import features from '../../public/js/game/features/index.js';
import { sortFeatures } from '../../public/js/game/registry.js';

import { content, dicts } from '../helpers/content.js';

const def = (room) => content.scenes[room].replay;
const types = (events) => events.map((ev) => ev.type);
const floats = (events) => events.filter((ev) => ev.type === 'float').map((ev) => ev.key);
const mid = ([x, y, w, h]) => [x + w / 2, y + h / 2];
const both = (key) => ['zh-TW', 'en'].map((lang) => lookup(dicts[lang], key));

/** 點同一個物件 n 下（隔開冷卻），回傳每一下的事件。 */
function tap(state, id, t0, n) {
  const out = [];
  let t = t0;
  for (let i = 0; i < n; i++) {
    out.push(replayAct(state, id, t));
    t += HIT_COOLDOWN_MS;
  }
  return { events: out, now: t };
}

describe('第四間：東京共享叢集改成兩個條件（R5）', () => {
  const d = def('cluster');

  it('設定：filter、點三下（一下看網路＋兩下看憑證）；連得到私有網路的有三個，其中只有目標是對的', () => {
    expect(d.kind).toBe('search');
    expect(d.filter).toBe(true);
    expect(d.clicks).toBe(3);
    expect(d.gate).toBeUndefined();
    expect(d.hintToast).toBeUndefined();
    const targets = d.objects.filter((o) => o.target);
    expect(targets).toHaveLength(1);
    expect(targets[0].net).toBe(true);
    expect(targets[0].id).toBe('job-cleanup');
    expect(d.objects.filter((o) => o.net && !o.target)).toHaveLength(2);
    // 內部管理服務維持原本的門檻玩法，兩間不再是同一套
    expect(def('mgmt').filter).toBeUndefined();
    expect(def('mgmt').gate).toBe(4);
  });

  it('連不到私有網路的：點一下就查完、換上服務名、跳一則教學、字牌「連不到」', () => {
    const state = createReplay(d, { now: 0, rng: seededRng(1) });
    const obj = state.objects.find((o) => !o.net);
    const events = replayAct(state, obj.id, 0);
    expect(types(events)).toEqual(['hit', 'float', 'toast']);
    expect(floats(events)).toEqual(['replay.cluster.float.useless']);
    expect(obj.done).toBe(true);
    expect(obj.clearedLabel).toMatch(/^replay\.cluster\.svc\./);
    expect(chipsFor(obj, d.tags)).toEqual([{ key: d.tags.netNo, tone: 'no' }]);
    expect(floats(replayAct(state, obj.id, 1000))).toEqual(['replay.cluster.float.done']);
    expect(replayGoal(state, 0)).toEqual({ key: d.goal, vars: { n: 1, total: d.objects.length } });
  });

  it('連得到但沒有資料庫憑證的：第一下「連得到」、第二下還沒完、第三下「沒有資料庫憑證」', () => {
    const state = createReplay(d, { now: 0, rng: seededRng(2) });
    const obj = state.objects.find((o) => o.net && !o.target);
    const { events } = tap(state, obj.id, 0, 3);
    expect(floats(events[0])).toEqual(['replay.cluster.float.net']);
    expect(chipsFor(obj, d.tags)).toEqual([{ key: d.tags.netYes, tone: 'yes' }, { key: d.tags.noCred, tone: 'no' }]);
    expect(floats(events[1])).toEqual(['replay.cluster.float.still']);
    expect(floats(events[2])).toEqual(['replay.cluster.float.noCred']);
    expect(obj.done).toBe(true);
    expect(state.status).toBe('playing');
    expect(state.progress).toBe(1); // 查過幾個：點第一下才算
  });

  it('第一下還沒查完時只掛「連得到」，render.js 的進度條是 1 / 3', () => {
    const state = createReplay(d, { now: 0, rng: seededRng(2) });
    const obj = state.objects.find((o) => o.net && !o.target);
    replayAct(state, obj.id, 0);
    expect(chipsFor(obj, d.tags)).toEqual([{ key: d.tags.netYes, tone: 'yes' }]);
    expect([obj.searched, obj.done, obj.cleared]).toEqual([1, undefined, undefined]);
  });

  it('沒有門檻：第一個就點到目標，三下過關；名字換成「清理服務的定時任務」、不掛字牌', () => {
    const state = createReplay(d, { now: 0, rng: seededRng(3) });
    const target = state.objects.find((o) => o.target);
    const { events } = tap(state, target.id, 0, 3);
    expect(floats(events[0])).toEqual(['replay.cluster.float.net']);
    expect(types(events[2])).toContain('won');
    expect(target.cleared).toBe(true);
    expect(target.clearedLabel).toBe('replay.cluster.found');
    expect(chipsFor(target, d.tags)).toEqual([]);
  });

  it('照順序一個一個查（連得到的就查到底）：最多 16 下、一定過關；不同場次目標的位置不一樣', () => {
    const spots = new Set();
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const state = createReplay(d, { now: 0, rng: seededRng(seed) });
      let t = 0;
      let clicks = 0;
      const order = [...state.objects].sort((a, b) => a.y - b.y || a.x - b.x);
      for (const obj of order) {
        while (state.status === 'playing' && !obj.done) {
          replayAct(state, obj.id, t);
          t += HIT_COOLDOWN_MS;
          clicks += 1;
        }
        if (state.status !== 'playing') break;
      }
      expect(state.status).toBe('won');
      expect(clicks).toBeLessThanOrEqual(16);
      const target = state.objects.find((o) => o.target);
      spots.add(`${target.x},${target.y}`);
    }
    expect(spots.size).toBeGreaterThan(1);
  });

  it('時間到算失敗', () => {
    const state = createReplay(d, { now: 0, rng: seededRng(8) });
    expect(types(replayTick(state, 89_999, [320, 262]))).toEqual([]);
    expect(types(replayTick(state, 90_000, [320, 262]))).toEqual(['lost']);
  });

  it('說明、目標、浮字、字牌中英文都有；說明的次數跟設定一致；八月一律寫「私有網路」', () => {
    const keys = [d.goal, d.floats.net, d.floats.noCred, d.floats.useless, d.floats.still, d.floats.done,
      d.tags.netYes, d.tags.netNo, d.tags.noCred, 'replay.cluster.intro2'];
    for (const key of keys) for (const text of both(key)) expect(text, key).toBeTypeOf('string');
    const [zh, en] = both('replay.cluster.intro2');
    expect(zh).toContain('點一下');
    expect(zh).toContain('再點兩下');
    expect(zh).toContain('私有網路');
    expect(zh).toContain('資料庫憑證');
    expect(en).toMatch(/once/);
    expect(en).toMatch(/two more times/);
    for (const key of [d.goal, d.tags.netYes, d.tags.netNo, d.floats.net, 'replay.cluster.intro2']) {
      expect(lookup(dicts['zh-TW'], key)).not.toContain('私網');
    }
    const [goalZh, goalEn] = both(d.goal);
    expect(goalZh).toContain('{n} / {total}');
    expect(goalEn).toContain('{n} / {total}');
    // 拿掉的鍵不留著
    for (const key of ['replay.cluster.hint', 'replay.cluster.float.locked']) {
      for (const lang of ['zh-TW', 'en']) expect(lookup(dicts[lang], key), `${lang} ${key}`).toBeUndefined();
    }
  });

  it('字牌（世界 px）不超過兩個服務的間距：每塊字約 7 px 高、字數換算的寬度 < 最近兩個服務的距離', () => {
    const xs = [...new Set(d.objects.map((o) => o.x))].sort((a, b) => a - b);
    const gap = Math.min(...xs.slice(1).map((x, i) => x - xs[i]));
    for (const key of Object.values(d.tags)) {
      const [zh, en] = both(key);
      expect(zh.length * 8 + 4, zh).toBeLessThan(gap);
      expect(en.length * 5 + 4, en).toBeLessThan(gap);
    }
  });
});

describe('管理介面：偵測器轉過來看、沒反應（R6）', () => {
  const d = def('octgate');

  it('設定：兩個偵測器、靠近 60 px 內浮一句；字中英文都有', () => {
    expect(d.sensors).toHaveLength(2);
    expect(d.sensorLook.radius).toBe(60);
    const [zh, en] = both(d.sensorLook.float);
    expect(zh).toContain('沒有反應');
    expect(en).toMatch(/No reaction/);
  });

  it('從出生點走到門的直線，兩個偵測器至少一個會「看過來」', () => {
    const [x0, y0] = d.spawn;
    const gate = d.objects.find((o) => o.target);
    const looked = new Set();
    for (let i = 0; i <= 100; i++) {
      const p = [x0 + (gate.x - x0) * i / 100, y0 + (gate.y + 20 - y0) * i / 100];
      for (const k of sensorsToLook(d.sensors, p, d.sensorLook.radius, looked)) looked.add(k);
    }
    expect(looked.size).toBeGreaterThanOrEqual(1);
  });

  it('sensorsToLook 只回傳新進範圍、還沒看過的', () => {
    const sensors = [[100, 100], [300, 100]];
    expect(sensorsToLook(sensors, [110, 110], 60, new Set())).toEqual([0]);
    expect(sensorsToLook(sensors, [110, 110], 60, new Set([0]))).toEqual([]);
    expect(sensorsToLook(sensors, [200, 100], 60, new Set())).toEqual([]);
  });

  it('鏡頭亮點朝影子挪，不超出鏡頭；轉到一半挪得比較少；減少動態效果時直接看過去（progress 1）', () => {
    expect(glanceOffset([100, 200], [40, 180])).toEqual([-GLANCE_RANGE.left, 0]);
    expect(glanceOffset([100, 200], [200, 180])).toEqual([GLANCE_RANGE.right, 0]);
    expect(glanceOffset([100, 200], [100, 260])).toEqual([0, GLANCE_RANGE.down]);
    expect(glanceOffset([100, 200], [40, 180], 0)).toEqual([0, 0]);
    const [ix, iy, iw, ih] = LENS.iris;
    for (const p of [[0, 0], [500, 0], [0, 500], [500, 500], [100, 100]]) {
      const [dx, dy] = glanceOffset([100, 200], p);
      expect(LENS.x + dx).toBeGreaterThanOrEqual(ix);
      expect(LENS.x + dx + LENS.w).toBeLessThanOrEqual(ix + iw);
      expect(LENS.y + dy).toBeGreaterThanOrEqual(iy);
      expect(LENS.y + dy + LENS.h).toBeLessThanOrEqual(iy + ih);
    }
  });

  it('掛鉤：走近一個偵測器浮一次字（同一場不重複）；換一場重來', () => {
    const fl = [];
    const state = createReplay(d, { now: 0, rng: seededRng(1) });
    const ctx = {
      game: { replay: { room: 'octgate', state }, player: { pos: [...d.spawn] } },
      t: (key) => key,
      addFloat: (x, y, text) => fl.push([x, y, text]),
    };
    pacing.onStart(ctx);
    pacing.tick(ctx, { now: 0, frozen: false });
    expect(fl).toEqual([]);
    ctx.game.player.pos = [d.sensors[0][0] + 10, d.sensors[0][1] + 10];
    pacing.tick(ctx, { now: 100, frozen: false });
    pacing.tick(ctx, { now: 200, frozen: false });
    expect(fl).toEqual([[...d.sensors[0], d.sensorLook.float]]);
    ctx.game.replay = { room: 'octgate', state: createReplay(d, { now: 0, rng: seededRng(1) }) };
    pacing.tick(ctx, { now: 300, frozen: false });
    expect(fl).toHaveLength(2);
  });

  it('偵測器照舊不亮（sensorsOff），一走到門前調查就過關（「太容易」是重點，保留）', () => {
    expect(d.sensorsOff).toBe(true);
    const state = createReplay(d, { now: 0, rng: seededRng(1) });
    expect(types(replayAct(state, 'gate', 1000))).toEqual(['won']);
  });
});

describe('9 區域的共享叢集：先躲過一波掃描才能打節點（R6）＋目標列（R14）', () => {
  const d = def('octcluster');

  /** 讀到 865，進連線階段。 */
  function toConnect(seed) {
    const state = createReplay(d, { now: 0, rng: seededRng(seed) });
    state.counter = d.total - 1;
    replayAct(state, 'region-1', 0);
    expect(state.phase).toBe('connect');
    return state;
  }

  it('一進連線階段：節點鎖著（浮「先躲過這一波」）、沒有提示、目標列寫要先躲一波', () => {
    expect(d.nodeAfterWaves).toBe(1);
    const state = toConnect(1);
    expect(nodeLocked(state)).toBe(true);
    expect(state.hint).toBeNull();
    expect(floats(replayAct(state, 'node', 100))).toEqual(['replay.octcluster.float.wait']);
    expect(state.objects.find((o) => o.node).hp).toBe(8);
    expect(replayGoal(state, 100)).toEqual({ key: d.goalWait, vars: {} });
  });

  it('躲過第一波：跳「躲過一波了」、出提示、節點打得動，目標列換成還要打幾下', () => {
    const state = toConnect(2);
    let p = [100, 243];
    const toasts = [];
    let t = 0;
    for (; nodeLocked(state) && t < 30_000; t += 100) {
      const pending = new Set(state.scans.map((scan) => scan.zone));
      if (pending.has(zoneAt(d, p))) p = mid(d.zones.find((zone) => !pending.has(zone.id)).rect);
      toasts.push(...replayTick(state, t, p).filter((ev) => ev.type === 'toast').map((ev) => ev.key));
    }
    expect(nodeLocked(state)).toBe(false);
    expect(toasts).toEqual([d.unlockToast]);
    expect(state.hint).toBe('node');
    // 第一波在連線後 wave.at + delay 秒發動：至少要等這麼久
    expect(t).toBeGreaterThanOrEqual((d.waves[0].at * 1000) + d.waves[0].delay);
    expect(replayGoal(state, t)).toEqual({ key: d.goal2, vars: { hp: 8, max: 8 } });
    replayAct(state, 'node', t);
    expect(replayGoal(state, t).vars.hp).toBe(7);
  });

  it('第一波被掃到：回入口、節點還是鎖著，要再躲過下一波', () => {
    const state = toConnect(3);
    const events = [];
    // 一直站在第一波要掃的那一塊
    for (let t = 0; t < 30_000 && !events.some((ev) => ev.type === 'scanFire'); t += 100) {
      const target = state.scans[0]?.zone;
      const p = target ? mid(d.zones.find((zone) => zone.id === target).rect) : [100, 243];
      events.push(...replayTick(state, t, p));
    }
    expect(events.find((ev) => ev.type === 'scanFire').caught).toBe(true);
    expect(types(events)).toContain('respawn');
    expect(nodeLocked(state)).toBe(true);
    expect(state.caught).toBe(1);
  });

  it('目標列（R14）：不再是「8 / 8」，改成還要打幾下；中英文都只用 {hp}', () => {
    const [zh, en] = both(d.goal2);
    expect(zh).toContain('還要打 {hp} 下');
    expect(zh).not.toMatch(/\{hp\} \/ \{max\}/);
    expect(en).toContain('hits left: {hp}');
    expect(en).not.toContain('{max}');
    for (const key of [d.goalWait, d.unlockToast, d.floats.wait, 'replay.octcluster.intro3']) {
      for (const text of both(key)) expect(text, key).toBeTypeOf('string');
    }
    expect(lookup(dicts['zh-TW'], 'replay.octcluster.intro3')).toContain('先躲過一波掃描');
  });
});

describe('平台資料庫：下載時畫面下緣一行字（R6）', () => {
  const d = def('platformdb');

  it('字：中英文都有；用「警示」（校對規則），不說教（沒有「應該」「要記得」）', () => {
    const [zh, en] = both(d.edgeNote);
    expect(zh).toBe('（現實中，這次讀取沒有觸發任何警示）');
    expect(zh).not.toContain('告警');
    expect(zh).not.toMatch(/應該|要記得|請/);
    expect(en).toMatch(/^\(In reality, .*alerts?\.\)$/);
  });

  it('淡入、停下來後留一下再淡出；減少動態效果直接出現與消失', () => {
    expect(edgeAlpha({ onAt: null, offAt: null }, 1000, false)).toBe(0);
    expect(edgeAlpha({ onAt: 1000, offAt: null }, 1000, false)).toBe(0);
    expect(edgeAlpha({ onAt: 1000, offAt: null }, 1000 + EDGE_FADE_MS / 2, false)).toBeCloseTo(0.5);
    expect(edgeAlpha({ onAt: 1000, offAt: null }, 1000 + EDGE_FADE_MS, false)).toBe(1);
    expect(edgeAlpha({ onAt: 1000, offAt: null }, 1000, true)).toBe(1);
    expect(edgeAlpha({ onAt: 0, offAt: 5000 }, 5000 + 10, false)).toBe(1);
    expect(edgeAlpha({ onAt: 0, offAt: 5000 }, 5000 + EDGE_HOLD_MS, false)).toBe(0);
    expect(edgeAlpha({ onAt: 0, offAt: 5000 }, 5000 + EDGE_HOLD_MS - 1, true)).toBe(1);
    expect(edgeAlpha({ onAt: 0, offAt: 5000 }, 5000 + EDGE_HOLD_MS, true)).toBe(0);
  });

  it('8 秒下載的提示：站上圓台出現，走下圓台暫停並開始淡出', () => {
    expect(d.seconds).toBe(8);
    const state = createReplay(d, { now: 0, rng: seededRng(1) });
    const ctx = { game: { replay: { room: 'platformdb', state }, player: { pos: [...d.spawn] } }, t: (k) => k, addFloat: () => {} };
    const step = (now, pos) => {
      ctx.game.player.pos = pos;
      replayTick(state, now, pos);
      pacing.tick(ctx, { now, frozen: false });
    };
    pacing.onStart(ctx);
    step(0, d.spawn);
    step(100, d.spawn);
    let snap = pacing.snapshot(ctx, {}, 100).pacing.edge;
    expect(snap.onAt).toBeNull();
    step(200, mid(d.zone));
    step(300, mid(d.zone));
    snap = pacing.snapshot(ctx, {}, 300 + EDGE_FADE_MS).pacing.edge;
    expect(snap.onAt).toBe(200); // 站上去的那一幀數字就開始跳
    expect(snap.alpha).toBe(1);
    const progress = state.progress;
    expect(progress).toBeCloseTo(200 / (d.seconds * 1000));
    step(400, d.spawn);
    snap = pacing.snapshot(ctx, {}, 400).pacing.edge;
    expect(snap.offAt).toBe(400);
    expect(state.progress).toBe(progress);
  });
});

describe('接線', () => {
  it('features/index.js 有 pacing，排在 doors 前面', () => {
    // 原本讀 index.js 的原始碼比位置；順序改成模組宣告後（Task RF4），改看實際的呼叫順序
    const ids = sortFeatures(features).map((f) => f.id);
    expect(ids).toContain('pacing');
    expect(ids.indexOf('pacing')).toBeLessThan(ids.indexOf('doors'));
  });

  it('content 的 replay 設定用到的鍵都存在', () => {
    expect(content.scenes.cluster.replay.tags).toBeTruthy();
    expect(content.scenes.octgate.replay.sensorLook).toBeTruthy();
    expect(content.scenes.platformdb.replay.edgeNote).toBeTruthy();
  });
});
