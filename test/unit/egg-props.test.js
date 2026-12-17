// 彩蛋還原（快取 5 個、製作名單、平台資料庫新彩蛋）、寶箱圖、小蟲多矩形換邊、重播 toast 排隊、九區域叢集點擊數。
import { describe, expect, it } from 'vitest';
import { content, readJson } from '../helpers/content.js';
import { lookOf as objectLook } from '../../public/js/engine/render.js';
import { CHEST_LOOK, chestLook } from '../../public/js/game/features/replay/draw.js';
import { runnerFor } from '../../public/js/game/features/eggs.js';
import { sceneEggObjects } from '../../public/js/game/eggs.js';
import { toastSlot, TOAST_GAP_MS } from '../../public/js/game/features/replay.js';
import { runnerAt, runnerLane } from '../../public/js/game/features/egg-hints.js';
import { createReplay, replayAct, seededRng } from '../../public/js/game/features/replay/rules.js';
import { canStand, nearestInteractable, walkRects } from '../../public/js/engine/world.js';
import { dist } from '../../public/js/engine/geom.js';

/** 重播裡的寶箱：通用的物件樣子（engine）加上重播的寶箱畫法（features/replay/draw.js）。 */
const lookOf = (obj, now, meta = null) => objectLook(obj, now, meta, chestLook);

const manifest = readJson('assets/manifest.json');
const metaOf = (name) => {
  const entry = manifest[name];
  return typeof entry === 'object' ? { frames: entry.frames, fps: entry.fps } : { frames: 1, fps: 0 };
};

describe('寶箱圖（試玩回饋）：跟 chest 同一套，不再用 chest-open', () => {
  const chest = { id: 'key-1', act: true, sprite: 'chest', label: 'replay.cache.key' };

  it('還沒試：關著的 chest', () => {
    expect(lookOf(chest, 1000, metaOf)).toEqual({ sprite: 'chest', label: chest.label, alpha: 1 });
  });

  it('試過（失效／還能用）：點下去播 chest-peek，停在蓋子掀開那一格；失效的播完才變半透明', () => {
    const fps = metaOf('chest-peek').fps;
    for (const result of ['dead', 'alive']) {
      const obj = { ...chest, result, hitAt: 1000 };
      const playing = lookOf(obj, 1100, metaOf);
      expect(playing.sprite).toBe('chest-peek');
      expect(playing.clock).toBe(100);
      expect(playing.alpha).toBe(1);
      const rest = lookOf(obj, 9000, metaOf);
      expect(rest.sprite).toBe('chest-peek');
      expect(Math.floor((rest.clock * fps) / 1000)).toBe(CHEST_LOOK.peekHold); // 一直停在第 4 格
      expect(rest.alpha).toBe(result === 'dead' ? 0.5 : 1);
      expect(rest.sprite).not.toBe('chest-open');
    }
    // 舊存檔或沒有記到 hitAt：直接停在掀開那格
    expect(Math.floor((lookOf({ ...chest, result: 'alive' }, 0, metaOf).clock * fps) / 1000)).toBe(CHEST_LOOK.peekHold);
  });

  it('中獎：先播 chest-opening，播完停在 chest-glow', () => {
    const obj = { ...chest, result: 'win', hitAt: 1000 };
    const m = metaOf('chest-opening');
    expect(lookOf(obj, 1200, metaOf)).toMatchObject({ sprite: 'chest-opening', clock: 200 });
    expect(lookOf(obj, 1000 + (m.frames * 1000) / m.fps + 1, metaOf).sprite).toBe('chest-glow');
    expect(lookOf({ ...chest, result: 'win' }, 0, metaOf).sprite).toBe('chest-glow');
  });

  it('沒有 sprites.meta（測試或圖還沒載入）也照預設的格數算', () => {
    expect(lookOf({ ...chest, result: 'dead', hitAt: 0 }, 100).sprite).toBe('chest-peek');
    expect(CHEST_LOOK.peekFps).toBe(metaOf('chest-peek').fps);
    expect(CHEST_LOOK.openingFps).toBe(metaOf('chest-opening').fps);
    expect(CHEST_LOOK.openingFrames).toBe(metaOf('chest-opening').frames);
  });
});

describe('小蟲：好幾個長方形的場景也會換邊', () => {
  const scene = content.scenes.platformdb;
  const every = content.eggs.runner.everyMs;

  it('平台資料庫（兩個長方形）：玩家站在出發點旁邊，小蟲從另一邊出發', () => {
    expect(Array.isArray(scene.walk[0])).toBe(true);
    let checked = 0;
    for (let pass = 1; pass < 12; pass++) {
      const now = pass * every + 300;
      const base = runnerAt(content, scene, 'platformdb', now);
      if (!base) continue;
      const [left, , width] = runnerLane(scene.walk, `platformdb:${pass}`);
      const start = [base.right ? left : left + width, base.y];
      const moved = runnerFor(content, scene, 'platformdb', now, [start[0] + (base.right ? 10 : -10), start[1]]);
      expect(moved.right).toBe(!base.right);
      expect(moved.x).toBeCloseTo(left + width - (base.x - left));
      expect(dist([moved.x, moved.y], start)).toBeGreaterThan(dist([base.x, base.y], start));
      // 玩家站在中間：不換
      expect(runnerFor(content, scene, 'platformdb', now, [left + width / 2, base.y])).toEqual(base);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('重播的 toast 排隊（共享叢集第 4 則教學不再被「查得夠多了」蓋掉）', () => {
  it('同時來的兩則：第一則馬上出現，第二則等 gap', () => {
    let freeAt = 0;
    const a = toastSlot(1000, freeAt);
    expect(a.wait).toBe(0);
    freeAt = a.freeAt;
    const b = toastSlot(1000, freeAt);
    expect(b.wait).toBe(TOAST_GAP_MS);
    const c = toastSlot(1000 + TOAST_GAP_MS * 3, b.freeAt);
    expect(c.wait).toBe(0);
  });

  it('共享叢集：每查完一個沒用的服務跳一則教學，間隔設成跟一則 toast 顯示的時間一樣長（已經沒有「查得夠多了」）', () => {
    const def = content.scenes.cluster.replay;
    expect(def.toastGapMs).toBeGreaterThanOrEqual(3200);
    expect(def.hintToast).toBeUndefined();
    const state = createReplay(def, { now: 0, rng: seededRng(3) });
    const useless = state.objects.filter((o) => !o.target && !o.net).slice(0, 4);
    const toasts = [];
    let t = 0;
    for (const obj of useless) {
      t += 300;
      toasts.push(...replayAct(state, obj.id, t).filter((ev) => ev.type === 'toast').map((ev) => ev.key));
    }
    expect(toasts).toHaveLength(4);
    for (const key of toasts) expect(key).toMatch(/^replay\.cluster\.tip\./);
  });
});

describe('九區域叢集：點擊數降到約 15 下', () => {
  it('讀取次數＋節點血量 在 14～16', () => {
    const def = content.scenes.octcluster.replay;
    const node = def.objects.find((o) => o.node);
    const [lo, hi] = def.readStep;
    const min = Math.ceil(def.total / hi) + node.hp;
    const max = Math.ceil(def.total / lo) + node.hp;
    expect(min).toBeGreaterThanOrEqual(13);
    expect(max).toBeLessThanOrEqual(16);
  });
});

describe('彩蛋位置：拿得到、不被別的東西搶走', () => {
  const reach = content.world.reach;

  /** 站在可走範圍裡、離彩蛋 reach 以內的位置中，按空白鍵選到它的比例（間距檢查的算法）。 */
  function keyboardShare(sceneId, eggId) {
    const scene = content.scenes[sceneId];
    const objects = [...scene.objects.filter((o) => !o.dragon), ...sceneEggObjects(content, sceneId)];
    const egg = objects.find((o) => o.eggId === eggId);
    let near = 0;
    let mine = 0;
    for (const [l, tp, w, h] of walkRects(scene)) {
      for (let x = l; x <= l + w; x += 2) {
        for (let y = tp; y <= tp + h; y += 2) {
          if (!canStand([x, y], scene) || dist([x, y], [egg.x, egg.y]) > reach) continue;
          near += 1;
          if (nearestInteractable([x, y], objects, reach) === egg) mine += 1;
        }
      }
    }
    return near ? mine / near : 0;
  }

  // 大廳、廣場的製作名單（team、teamend）跟後來新加的告示牌、攤位互擋，移物件後用同一個算法重算過，這裡不測
  it('快取放回的、平台資料庫新的 3 個、木柵欄、木箱：鍵盤選得到的比例都夠高', () => {
    const cases = [
      ['cache', 'rack'], ['cache', 'graffiti'], ['cache', 'conn'],
      ['platformdb', 'readonly'], ['platformdb', 'drawers'], ['platformdb', 'plinth'],
      ['octgate', 'fence'], ['defend', 'crate'], ['octcluster', 'window'], ['octcluster', 'roster'],
      ['interlude', 'bin'], ['services', 'drain'],
    ];
    for (const [sceneId, eggId] of cases) expect(keyboardShare(sceneId, eggId), `${sceneId}/${eggId}`).toBeGreaterThanOrEqual(0.7);
  });

  it('換你防守的木箱跟沒蓋完的牆拉開了（原本 55%）', () => {
    expect(keyboardShare('defend', 'crate')).toBeGreaterThan(0.7);
  });

  it('平台資料庫的新彩蛋不在下載區裡', () => {
    const [zx, zy, zw, zh] = content.scenes.platformdb.replay.zone;
    for (const egg of content.eggs.list.filter((e) => e.scene === 'platformdb' && !e.ref)) {
      const inside = egg.x >= zx && egg.x <= zx + zw && egg.y >= zy && egg.y <= zy + zh;
      expect(inside, egg.id).toBe(false);
    }
  });

  it('木柵欄彩蛋對準重畫過的缺口（背景 138,307,24,32）', () => {
    const fence = content.eggs.list.find((e) => e.id === 'fence');
    expect(fence.x).toBeGreaterThanOrEqual(138);
    expect(fence.x).toBeLessThanOrEqual(162);
    expect(fence.y).toBeGreaterThanOrEqual(307);
    expect(fence.y).toBeLessThanOrEqual(339);
  });
});
