// 開發者小房間：純函式（js/devroom.js）、場景、成就、謊言小生物、木箱、暗門、走來走去的小龍，
// 以及 features/devroom.js 的掛鉤（假的 ctx）。
import { createActions } from '../../public/js/game/actions.js';
import { describe, expect, it, vi } from 'vitest';
import * as R from '../../public/js/game/devroom.js';
import { createI18n, lookup } from '../../public/js/engine/i18n.js';
import { approachPoint, blockers, canStand, inWalk, isInteractable, moveToward, nearestInteractable, withinReach } from '../../public/js/engine/world.js';
import { keyboardShare, KEY_MIN, standingPoints, TAP_MIN, tapCenter, tapShare } from '../../public/js/tools/editor/spacing.js';
import devroomFeature, { door as devroomDoor } from '../../public/js/game/features/devroom.js';
import { allFlags } from '../../public/js/game/features/devroom/ui.js';
import { createRegistry } from '../../public/js/game/registry.js';
import { content, dicts, readJson, spriteSize } from '../helpers/content.js';
import { STATS_ART_SIZE, STATS_SPRITE } from '../../public/js/game/features/devroom/stats-art.js';

const room = content.devroom;
const scene = content.scenes.devroom;
const blocks = blockers(scene);
const manifest = readJson('assets/manifest.json');
const zh = createI18n(dicts, 'zh-TW');
const en = createI18n(dicts, 'en');
/** @param {string} key */
const pngHeight = (key) => spriteSize(key)?.height ?? 0;
/** 實體物件的圖：合圖裡的，或程式畫的統計螢幕（不在 manifest）。 @param {string} key */
const propSize = (key) => (key === STATS_SPRITE ? { width: STATS_ART_SIZE.w, height: STATS_ART_SIZE.h } : spriteSize(key));

/** 從 start 每幀走 step 往 target 走（最多 800 幀），走到或卡住就停；回傳停下來的位置。 */
function walkToward(start, target, step) {
  let pos = [...start];
  for (let i = 0; i < 800; i++) {
    const r = moveToward(pos, target, step, scene, blocks);
    pos = r.pos;
    if (r.arrived || r.stuck) break;
  }
  return pos;
}

describe('場景：每個能調查的東西都是看得到的物件', () => {
  const interactables = scene.objects.filter(isInteractable);
  const hOf = (o) => (o.sprite === 'none' ? 22 : pngHeight(o.sprite));
  const center = (o) => tapCenter(o, hOf);

  it('每件展示物件都有一個物件，id 跟 devroom.json 一樣；角落三件、其他四件（衣櫃、書、草稿本、藍圖）也在', () => {
    const exhibitIds = room.exhibits.map((e) => e.id).sort();
    expect(scene.objects.filter((o) => o.exhibit).map((o) => o.exhibit).sort()).toEqual(exhibitIds);
    for (const o of scene.objects.filter((x) => x.exhibit)) expect(o.id).toBe(o.exhibit);
    expect(scene.objects.filter((o) => o.corner).map((o) => o.corner).sort()).toEqual(['candy', 'nest', 'shinies']);
    expect(room.corner.map((c) => c.id).sort()).toEqual(['candy', 'nest', 'shinies']);
    expect(scene.objects.filter((o) => o.extra).map((o) => o.extra).sort()).toEqual(room.extras.map((x) => x.id).sort());
    expect(room.extras.map((x) => x.id).sort()).toEqual(['blueprint', 'books', 'sketchbook', 'wardrobe']);
    expect(scene.bg).toBe('room-devroom');
    expect(manifest['room-devroom']).toBe('rooms/room-devroom.png'); // 房間背景在 rooms/
  });

  it('沒有圓圈熱點：除了出口，每件都是透明的點選框（dr-hit-<高>），而且有描邊（hl）或實體物件（prop）', () => {
    for (const o of interactables) {
      if (o.door) {
        expect(o.mark, o.id).toBe('exit'); // 出口：靠近時一個往下的小箭頭，不畫圓圈
        continue;
      }
      expect(o.sprite, o.id).toMatch(/^dr-hit-\d+$/);
      expect(manifest[o.sprite], o.sprite).toBeTruthy();
      expect(Boolean(o.hl) !== Boolean(o.prop), `${o.id} 只能有 hl 或 prop 其中一個`).toBe(true);
      if (o.prop) expect(manifest[o.prop.sprite] ?? (o.prop.sprite === STATS_SPRITE || undefined), o.prop.sprite).toBeTruthy();
      if (o.prop?.open) expect(manifest[o.prop.open], o.prop.open).toBeTruthy();
      if (o.hl) {
        expect(['edge', 'glow']).toContain(o.hl.mode);
        const [x, y, w, h] = o.hl.rect;
        expect(x >= 0 && y >= 0 && x + w <= 640 && y + h <= 360, o.id).toBe(true);
        // 點選中心落在描邊的範圍附近（點的就是那件東西）
        const [cx, cy] = center(o);
        expect(cx >= x - 8 && cx <= x + w + 8 && cy >= y - 8 && cy <= y + h + 8, `${o.id} (${cx}, ${cy})`).toBe(true);
      }
    }
    for (let h = 16; h <= 144; h += 16) if ([16, 24, 32, 48, 64, 80, 96, 112, 128, 144].includes(h)) expect(pngHeight(`dr-hit-${h}`)).toBe(h);
  });

  it('點選中心彼此至少隔 52 px（2 × tapRadius 26）；實體物件的圖不互相蓋到', () => {
    for (let i = 0; i < interactables.length; i++) {
      for (let j = i + 1; j < interactables.length; j++) {
        const [a, b] = [center(interactables[i]), center(interactables[j])];
        expect(Math.hypot(a[0] - b[0], a[1] - b[1]), `${interactables[i].id}–${interactables[j].id}`).toBeGreaterThanOrEqual(52);
      }
    }
    const props = scene.objects.filter((o) => o.prop).map((o) => {
      const key = o.prop.sprite;
      const { width: w, height: h } = propSize(key);
      return { id: o.id, box: [o.prop.at[0] - w / 2, o.prop.at[1] - h, w, h] };
    });
    for (let i = 0; i < props.length; i++) {
      for (let j = i + 1; j < props.length; j++) {
        const [a, b] = [props[i].box, props[j].box];
        const overlap = a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
        expect(overlap, `${props[i].id}–${props[j].id}`).toBe(false);
      }
    }
  });

  it('間距檢查：每件鍵盤 ≥ 70%、點 ≥ 90%（reach 48、tapRadius 26）；告示板的點跟著玩家左右移動也一樣', () => {
    const reach = 48;
    const tap = 26;
    const n = content.making.milestones.length;
    const board = scene.objects.find((o) => o.id === 'board');
    const [lo, hi] = board.pins.follow;
    // 遊戲裡（features/devroom.js 的 tick）：站在告示板前面那一排時，告示板的點跟著玩家的 x 走（夾在 follow 裡）
    const boardAt = (pos) => (R.boardSegment(pos, board.pins, n) >= 0 ? Math.max(lo, Math.min(hi, pos[0])) : board.x);
    const live = { ...board };
    const objs = scene.objects.map((o) => (o === board ? live : o));
    const pick = (o) => (o === board ? live : o);
    // 站得到的格點（每 2 px 一格）只算一次：跟是哪件東西無關，不必每件重算
    const stands = [...standingPoints(scene, [0, 0, 640, 360], blocks)];
    const boardXs = stands.map(boardAt);
    for (const o of scene.objects.filter(isInteractable)) {
      let i = 0;
      expect(keyboardShare(pick(o), objs, reach, stands, () => { live.x = boardXs[i++]; }), `${o.id} 鍵盤`).toBeGreaterThanOrEqual(KEY_MIN);
      // 點：告示板在兩端與原位各算一次
      for (const bx of o === board ? [board.x] : [board.x, lo, hi]) {
        live.x = bx;
        expect(tapShare(pick(o), objs, tap, hOf), `${o.id} 點（告示板在 ${bx}）`).toBeGreaterThanOrEqual(TAP_MIN);
      }
    }
  }, 120000);

  it('從門口與房間各處點每件東西都走得到（各種幀長，不會卡在牆角）', () => {
    const starts = [scene.entry, [476, 160], [140, 150], [560, 230], [570, 300], [450, 300], [200, 300]];
    for (const step of [1.2, 1.87, 3, 3.7, 5.6]) {
      for (const start of starts) {
        for (const obj of interactables) {
          const pos = walkToward(start, approachPoint(start, obj, content.world.standOff, scene), step);
          expect(withinReach(pos, obj, content.world.reach), `${obj.id} from ${start} step ${step}`).toBe(true);
        }
      }
    }
  }, 120000);

  it('點選中心落在背景裡畫的東西／房間裡擺的物件上', () => {
    // 背景上每件東西的範圍（世界座標）：點選中心要在裡面
    const spots = {
      frame: [52, 56, 32, 44], // 左上牆上釘著的那張畫
      scroll: [488, 40, 44, 48], // 右上牆上掛著的捲軸
      board: [264, 30, 220, 70], // 後牆的告示板
      orb: [500, 120, 44, 50], // 水晶球
      easel: [540, 64, 60, 134], // 畫架
      basket: [578, 208, 44, 52], // 紙簍
      nest: [535, 256, 92, 70], // 小龍的窩
      shinies: [500, 290, 44, 36], // 亮晶晶
      stain: [410, 220, 96, 80], // 地上的魔法陣
      parchment: [38, 186, 44, 36], // 桌上的紙
      candy: [44, 216, 32, 42], // 糖果罐
    };
    for (const [id, [x, y, w, h]] of Object.entries(spots)) {
      const o = scene.objects.find((it) => it.id === id);
      const [cx, cy] = center(o);
      expect(cx >= x && cx <= x + w && cy >= y && cy <= y + h, `${id} (${cx}, ${cy})`).toBe(true);
    }
    // 實體物件：點選中心在那張圖裡
    for (const o of scene.objects.filter((it) => it.prop && isInteractable(it))) {
      const { width: w, height: h } = propSize(o.prop.sprite);
      const [cx, cy] = center(o);
      const [ax, ay] = o.prop.at;
      expect(cx >= ax - w / 2 - 4 && cx <= ax + w / 2 + 4 && cy >= ay - h - 4 && cy <= ay + 4, `${o.id} (${cx}, ${cy})`).toBe(true);
    }
  });

  it('實體物件腳下擋路：衣櫃、藍圖立牌站不上去', () => {
    expect(canStand([465, 322], scene, blocks)).toBe(false);
    expect(canStand([395, 324], scene, blocks)).toBe(false);
  });

  it('標籤挪到那件東西身上（labelOffset）：站在對到它的位置時，標籤不會被角色擋住', () => {
    const W = 16; // 角色半寬（世界像素，角色圖 32×32）
    const H = 34; // 角色高（含走路的上下晃動）
    for (const o of interactables.filter((x) => x.labelOffset)) {
      const [dx, dy] = o.labelOffset;
      const ax = o.x + dx;
      const ay = o.y + 2 + dy;
      expect(ax, o.id).toBeGreaterThanOrEqual(0);
      expect(ax, o.id).toBeLessThanOrEqual(640);
      expect(ay, o.id).toBeGreaterThanOrEqual(30);
      expect(ay, o.id).toBeLessThanOrEqual(330);
      if (o.id === 'board') continue; // 告示板的點選框跟著玩家左右移動，旁邊有金色段落泡泡
      // 離這件最近、又會對到它的站位
      let best = null;
      let bd = Infinity;
      for (let x = 0; x <= 640; x += 2) {
        for (let y = 0; y <= 360; y += 2) {
          if (!canStand([x, y], scene, blocks) || nearestInteractable([x, y], scene.objects, content.world.reach) !== o) continue;
          const d = Math.hypot(x - o.x, y - o.y - 14);
          if (d < bd) { bd = d; best = [x, y]; }
        }
      }
      const [px, py] = best;
      const half = (zh.t(o.label).length * 8 + 4) / 2; // 標籤半寬：8 px 的字＋左右留白
      const inside = Math.abs(ax - px) < W + half && ay + 10 > py - H && ay < py;
      expect(inside, `${o.id} label (${ax}, ${ay}) player (${px}, ${py})`).toBe(false);
    }
  });

  it('標籤只在靠近時顯示（場景的 labels 設定）', () => {
    expect(scene.labels).toEqual({ radius: expect.any(Number), max: expect.any(Number) });
    expect(scene.labels.radius).toBeGreaterThanOrEqual(content.world.reach);
    expect(scene.labels.max).toBeLessThanOrEqual(3);
  });

  it('窩的範圍在可走範圍裡（小龍站得上去）', () => {
    const nest = scene.objects.find((o) => o.corner === 'nest');
    const [x, y, w, h] = nest.zone;
    for (const pt of [[x + 4, y + 4], [x + w - 4, y + h - 4], [x + w / 2, y + h / 2]]) expect(inWalk(pt, scene), String(pt)).toBe(true);
  });

  it('房間的短標籤、角落的字兩種語言都有', () => {
    for (const o of interactables) {
      for (const lang of ['zh-TW', 'en']) expect(lookup(dicts[lang], o.label), `${lang} ${o.label}`).toBeTypeOf('string');
    }
    for (const c of room.corner) {
      for (const key of [c.name, c.intro, c.dragonLine]) {
        expect(zh.t(key)).not.toBe(key);
        expect(en.t(key)).not.toBe(key);
      }
    }
    expect(zh.t('devroom.corner.candy.line')).toContain('小謊');
  });

  it('致敬牌寫成 LiEat（Miwashiba），註明是粉絲致敬；牌子仍寫「跟原作沒有合作關係」', () => {
    expect(zh.t('devroom.exhibit.plaque.text')).toContain('LiEat（Miwashiba）');
    expect(en.t('devroom.exhibit.plaque.text')).toContain('LiEat (Miwashiba)');
    expect(zh.t('devroom.exhibit.plaque.note')).toContain('致敬');
    expect(zh.t('devroom.exhibit.plaque.note')).toContain('跟原作沒有合作關係');
  });
});

describe('features/devroom.js 的掛鉤（假的 ctx）', () => {
  function fakeCtx({ sceneId = 'plaza', finale = false, name = '', found = false } = {}) {
    const save = { v: 1, lang: 'zh-TW', scene: sceneId, pos: [0, 0], inspected: [], kind: 'robot', name, cards: [], ext: finale ? { achievements: { finale: 1 } } : {} };
    const ctx = {
      content,
      game: { sceneId, inspected: new Set(found ? [R.DOOR_FOUND] : []), player: { pos: [424, 200] } },
      persist: vi.fn(),
      showToast: vi.fn(),
      dialog: { show: vi.fn(), open: false },
      afterDialog: null,
      keepStorage: null,
      replaying: () => false,
      getSave: () => save,
      setSave: (next) => Object.assign(save, next),
      featureData: (id) => save.ext?.[id],
      setFeatureData: (id, value) => { save.ext = { ...save.ext, [id]: value }; },
      t: zh.t,
      say: vi.fn(),
      travel: vi.fn(),
      refreshObjects: vi.fn(),
      reduced: () => true,
    };
    return Object.assign(ctx, { markInspected: vi.fn(createActions(/** @type {any} */ (ctx)).markInspected) });
  }
  /** 小房間與後台門兩個模組經過掛載點呼叫，跟遊戲一樣：哪個場景由誰處理是模組的 scenes 宣告決定的。 */
  function mounted(ctx) {
    const reg = createRegistry([devroomFeature, devroomDoor]);
    reg.setContext(ctx);
    return {
      objects: (list) => reg.pipe('objects', list),
      onInteract: (obj, info) => reg.claim('onInteract', obj, info),
      emit: (hook, ...args) => reg.emit(hook, ...args),
    };
  }

  it('謝幕前：祭典廣場什麼都不多（沒有門、沒有燈籠的線索）', () => {
    const ctx = fakeCtx();
    const list = mounted(ctx).objects([...content.scenes.plaza.objects]);
    expect(list).toHaveLength(content.scenes.plaza.objects.length);
    expect(list.some((o) => o.id === 'door-devroom' || o.id === R.LANTERN.id)).toBe(false);
  });

  it('謝幕後、還沒找到：只有石燈籠；調查它 → 兩句話 → 記下找到、存檔、出現門、跳提示', () => {
    const ctx = fakeCtx({ finale: true });
    const hooks = mounted(ctx);
    const list = hooks.objects([]);
    expect(list.map((o) => o.id)).toEqual([R.LANTERN.id]);
    const lantern = list[0];
    expect(hooks.onInteract(lantern, { now: 0 })).toBe(true);
    const [lines, speaker, then] = ctx.say.mock.calls[0];
    expect(lines).toEqual([zh.t('devroom.door.loose'), zh.t('devroom.door.push')]);
    expect(speaker).toBe('石燈籠旁的石板');
    expect(ctx.game.inspected.has(R.DOOR_FOUND)).toBe(false);
    then();
    expect(ctx.game.inspected.has(R.DOOR_FOUND)).toBe(true);
    expect(ctx.persist).toHaveBeenCalled();
    expect(ctx.refreshObjects).toHaveBeenCalled();
    expect(ctx.showToast).toHaveBeenCalledWith(zh.t('devroom.door.found'));
    const door = hooks.objects([]).find((o) => o.id === 'door-devroom');
    expect(door.door.to).toBe('devroom');
  });

  it('找到之後：門開著，交給核心進門（不接手）；標題的捷徑要謝幕＋找到才有', () => {
    const ctx = fakeCtx({ finale: true, found: true });
    const hooks = mounted(ctx);
    const list = hooks.objects([]);
    expect(list.map((o) => o.id)).toEqual(['door-devroom']);
    expect(hooks.onInteract(list[0], { now: 0 })).toBe(false);
    expect(devroomFeature.snapshot(ctx, {}).devroom).toMatchObject({ unlocked: true, door: 'open' });
    expect(devroomFeature.snapshot(fakeCtx({ finale: true }), {}).devroom).toMatchObject({ unlocked: false, door: 'clue' });
    expect(devroomFeature.snapshot(fakeCtx({ found: true }), {}).devroom).toMatchObject({ unlocked: false, door: 'hidden' });
  });

  it('提示只跳一次：廣場點燈後待一下，toast 一句燈籠的提示並記下', () => {
    const ctx = fakeCtx({ finale: true });
    ctx.game.inspected.add('sanctum/finale');
    ctx.sheet = { isOpen: false };
    ctx.visible = [];
    const hooks = mounted(ctx);
    hooks.emit('onStart');
    hooks.emit('onEnterScene', { sceneId: 'plaza' });
    hooks.objects([]);
    hooks.emit('tick', { now: performance.now() + 5000, dt: 0.016, frozen: false });
    expect(ctx.showToast).not.toHaveBeenCalled();
    ctx.game.inspected.add('plaza/festival-lit');
    hooks.emit('tick', { now: performance.now() + 6000, dt: 0.016, frozen: false });
    expect(ctx.showToast).not.toHaveBeenCalled();
    hooks.emit('tick', { now: performance.now() + 9000, dt: 0.016, frozen: false });
    expect(ctx.showToast).toHaveBeenCalledWith(zh.t('devroom.door.hint'));
    expect(ctx.game.inspected.has(R.DOOR_HINT)).toBe(true);
    hooks.emit('tick', { now: performance.now() + 14000, dt: 0.016, frozen: false });
    expect(ctx.showToast).toHaveBeenCalledTimes(1);
  });

  it('其他房間不加東西；小房間加四隻謊言（吃掉的不加）', () => {
    expect(mounted(fakeCtx({ sceneId: 'lobby' })).objects([])).toEqual([]);
    const ctx = fakeCtx({ sceneId: 'devroom', name: 'Efina' });
    ctx.setFeatureData('devroom', { eaten: ['one-day'] });
    devroomFeature.onLeaveScene(ctx);
    const lies = devroomFeature.objects(ctx, []).filter((o) => o.lie);
    expect(lies.map((l) => l.lie).sort()).toEqual(['hand-drawn', 'never-changed', 'one-ai']);
    expect(lies.every((l) => l.solid === false)).toBe(true);
  });

  it('小龍玩家點謊言：吃掉、存檔、說一句碎念與真相', () => {
    const ctx = fakeCtx({ sceneId: 'devroom', name: 'Efina' });
    devroomFeature.onLeaveScene(ctx);
    const [lie] = devroomFeature.objects(ctx, []).filter((o) => o.lie);
    expect(devroomFeature.onInteract(ctx, lie, { now: 100 })).toBe(true);
    expect(ctx.getSave().ext.devroom.eaten).toEqual([lie.lie]);
    expect(ctx.refreshObjects).toHaveBeenCalled();
    const [lines, speaker] = ctx.say.mock.calls[0];
    expect(lines[0]).toBe(zh.t('devroom.lies.eat'));
    expect(lines[1]).toMatch(/^真相：/);
    expect(speaker).toBe(zh.t('kinds.dragon'));
  });

  it('一般玩家點謊言：不吃掉，記下點了幾次', () => {
    const ctx = fakeCtx({ sceneId: 'devroom' });
    devroomFeature.onLeaveScene(ctx);
    const [lie] = devroomFeature.objects(ctx, []).filter((o) => o.lie);
    devroomFeature.onInteract(ctx, lie, { now: 100 });
    devroomFeature.onInteract(ctx, lie, { now: 200 });
    expect(lie.taps).toBe(2);
    expect(lie.bubble.truth).toMatch(/^真相：/);
    expect(ctx.getSave().ext.devroom).toBeUndefined();
  });

  it('回祭典廣場的門一律開著', () => {
    const ctx = fakeCtx({ sceneId: 'devroom' });
    const back = scene.objects.find((o) => o.id === 'door-plaza');
    expect(devroomFeature.onInteract(ctx, back, { now: 0 })).toBe(true);
    expect(ctx.travel).toHaveBeenCalledWith('plaza', back.door.at);
  });

  it('角落的物件：一般玩家一句、小龍玩家多一句碎念', () => {
    const ctx = fakeCtx({ sceneId: 'devroom', name: 'Efina' });
    const candy = scene.objects.find((o) => o.corner === 'candy');
    expect(devroomFeature.onInteract(ctx, candy, { now: 0 })).toBe(true);
    expect(ctx.markInspected).toHaveBeenCalledWith('candy');
    const [lines, speaker, then] = ctx.say.mock.calls[0];
    expect(lines).toEqual([zh.t('devroom.corner.candy.line')]);
    expect(speaker).toBe(zh.t('devroom.corner.candy.name'));
    then();
    expect(ctx.say.mock.calls[1][0]).toEqual([zh.t('devroom.corner.candy.dragon')]);

    const plain = fakeCtx({ sceneId: 'devroom' });
    devroomFeature.onInteract(plain, candy, { now: 0 });
    expect(plain.say.mock.calls[0][2]).toBeNull();
  });

  it('小房間：不是小龍的玩家會看到小龍（減少動態效果時在窩裡睡，叫不醒）；小龍玩家看不到另一隻自己', () => {
    const plain = fakeCtx({ sceneId: 'devroom' });
    devroomFeature.onLeaveScene(plain);
    const efina = devroomFeature.objects(plain, []).find((o) => o.efina);
    expect(efina).toBeTruthy();
    expect(efina.mode).toBe('sleep');
    devroomFeature.onInteract(plain, efina, { now: 0 });
    expect(plain.say.mock.calls[0][0]).toEqual([zh.t('devroom.efina.sleep')]);
    const dragon = fakeCtx({ sceneId: 'devroom', name: 'Efina' });
    devroomFeature.onLeaveScene(dragon);
    expect(devroomFeature.objects(dragon, []).some((o) => o.efina)).toBe(false);
  });

  it('跟醒著的小龍說話：先碎念＋提木箱、再提草稿本、再說告示牌釘到最後，之後只碎念', () => {
    const ctx = fakeCtx({ sceneId: 'devroom' });
    devroomFeature.onLeaveScene(ctx);
    const efina = devroomFeature.objects(ctx, []).find((o) => o.efina);
    efina.mode = 'idle';
    devroomFeature.onInteract(ctx, efina, { now: 0 });
    expect(ctx.say.mock.calls[0][0][1]).toBe(zh.t('devroom.efina.talk1'));
    ctx.say.mock.calls[0][2]();
    devroomFeature.onInteract(ctx, efina, { now: 0 });
    expect(ctx.say.mock.calls[1][0]).toEqual([zh.t('devroom.efina.talk2')]);
    devroomFeature.onInteract(ctx, efina, { now: 0 });
    expect(ctx.say.mock.calls[2][0]).toEqual([zh.t('devroom.efina.talk3')]);
    devroomFeature.onInteract(ctx, efina, { now: 0 });
    expect(ctx.say.mock.calls[3][0]).toHaveLength(1);
    expect(ctx.say.mock.calls[3][0][0]).not.toBe(zh.t('devroom.efina.talk3'));
    expect(ctx.say.mock.calls[3][1]).toBe(zh.t('kinds.dragon'));
  });

  it('打開木箱：抽一隻、存進 ext.devroom.crate、播動畫（播完才開圖鑑）', () => {
    const ctx = fakeCtx({ sceneId: 'devroom' });
    devroomFeature.onLeaveScene(ctx);
    const crate = scene.objects.find((o) => o.exhibit === 'crate');
    expect(devroomFeature.onInteract(ctx, crate, { now: 0 })).toBe(true);
    expect(ctx.markInspected).toHaveBeenCalledWith('crate');
    const data = R.cleanRoomData(ctx.getSave().ext.devroom);
    expect(data.crate.order).toHaveLength(room.crate.pool.length - (room.crate.cut ?? []).length); // 房間裡擺著的兩件不從箱子跳
    expect(data.crate.seen).toEqual([data.crate.order[0]]);
    expect(devroomFeature.freezes()).toBe(true);
    // 動畫中再點別的東西沒反應
    expect(devroomFeature.onInteract(ctx, crate, { now: 10 })).toBe(false);
    devroomFeature.onLeaveScene(ctx);
    expect(devroomFeature.freezes()).toBe(false);
  });

  it('小龍玩家換上衣櫃的衣服後，說話跟平常一樣，不換成 128 px 的半身頭像', () => {
    const ctx = fakeCtx({ sceneId: 'devroom', name: 'Efina' });
    ctx.setFeatureData('devroom', { dressed: true });
    const candy = scene.objects.find((o) => o.corner === 'candy');
    devroomFeature.onInteract(ctx, candy, { now: 0 });
    ctx.say.mock.calls[0][2]();
    expect(ctx.dialog.show).not.toHaveBeenCalled();
    const last = ctx.say.mock.calls.at(-1);
    expect(last[0]).toEqual([zh.t('devroom.corner.candy.dragon')]);
    expect(last[1]).toBe(zh.t('kinds.dragon'));
  });
});

describe('木箱：落選角色一隻一隻跳出來', () => {
  const ids = room.crate.pool;
  const rejects = new Map(room.rejects.map((r) => [r.id, r]));

  it('卡池 31 張（原本的 24 張＋公開版 7 張），都對得到落選卡，每張都有一句話與圖；箱底的紙不在卡池裡', () => {
    expect(ids).toHaveLength(31);
    expect(new Set(ids).size).toBe(31);
    for (const id of ids) {
      const r = rejects.get(id);
      expect(r, id).toBeTruthy();
      expect(zh.t(r.line), id).not.toBe(r.line);
      expect(en.t(r.line), id).not.toBe(r.line);
      expect(R.popImage(r, () => 0.5), id).toBeTruthy();
      expect(room.images[R.popImage(r, () => 0.99)], id).toBeTruthy();
    }
    for (const id of room.crate.notes) {
      expect(rejects.get(id)).toBeTruthy();
      expect(ids).not.toContain(id);
    }
    expect(ids).not.toContain('hats-worn'); // 帽子搬到衣櫃
    expect(content.achievements.find((a) => a.id === room.crate.achievement)).toBeTruthy();
  });

  it('第一次打開洗牌；照順序一隻一隻出來，不重複；全部出來之後隨便一隻（fresh: false）', () => {
    const rng = R.seededRng(7);
    let state = { order: [], seen: [] };
    const out = [];
    for (let i = 0; i < ids.length; i++) {
      const r = R.crateDraw(state, ids, rng);
      expect(r.fresh).toBe(true);
      out.push(r.id);
      state = r.state;
      expect(R.crateLeft(state, ids)).toBe(ids.length - i - 1);
    }
    expect([...out].sort()).toEqual([...ids].sort());
    expect(out).toEqual(state.order);
    expect(out).not.toEqual(ids); // 洗過牌
    const again = R.crateDraw(state, ids, rng);
    expect(again.fresh).toBe(false);
    expect(ids).toContain(again.id);
    expect(again.state.seen).toHaveLength(ids.length);
  });

  it('存檔裡的順序壞掉、卡池多了新的：不認得的丟掉，新的洗一洗接在後面', () => {
    const rng = R.seededRng(3);
    const r = R.crateDraw({ order: ['ef04', 'bogus', 'ef04', 'g01-bug'], seen: ['ef04', 'nope'] }, ids, rng);
    expect(r.id).toBe('g01-bug');
    expect(r.state.order.slice(0, 2)).toEqual(['ef04', 'g01-bug']);
    expect(r.state.order).toHaveLength(ids.length);
    expect(r.state.seen).toEqual(['ef04', 'g01-bug']);
    expect(R.crateDraw(null, [], rng).id).toBeNull();
  });

  it('動畫：開箱 → 跳出來（比箱口高）→ 走兩步 → 說話 → 走回去 → 跳進去 → 蓋上；減少動態效果只有出現、說話、結束', () => {
    const M = R.CRATE_MS;
    expect(R.crateTimeline(0, false)).toMatchObject({ phase: 'open', frame: 0, char: null });
    expect(R.crateTimeline(M.frames - 1, false).frame).toBe(4);
    expect(R.crateTimeline(M.lift, false).lift).toBe(5);
    const pops = [];
    for (let t = M.lift; t < M.pop; t += 10) pops.push(R.crateTimeline(t, false).char.dy);
    expect(Math.min(...pops)).toBeLessThanOrEqual(-4); // 跳起來（往上是負的）
    expect(R.crateTimeline(M.lift + 1, false).char.inside).toBe(true);
    const walkEnd = R.crateTimeline(M.walk - 1, false).char;
    expect(walkEnd.dx).toBeGreaterThan(R.crateTimeline(M.pop, false).char.dx);
    expect(R.crateTimeline((M.walk + M.talk) / 2, false)).toMatchObject({ phase: 'talk', bubble: true });
    expect(R.crateTimeline(M.back - 10, false).char.back).toBe(true);
    expect(R.crateTimeline(M.hop - 1, false).char.inside).toBe(true);
    expect(R.crateTimeline(M.close - 1, false).frame).toBe(0);
    expect(R.crateTimeline(M.close, false).done).toBe(true);
    const still = R.crateTimeline(10, true);
    expect(still).toMatchObject({ phase: 'talk', frame: 4, lift: 0, bubble: true });
    expect(R.crateTimeline(M.reduced - 1, true).char).toEqual(still.char);
    expect(R.crateTimeline(M.reduced, true).done).toBe(true);
  });

  it('開箱的五格圖都在 manifest', () => {
    for (let i = 0; i < 5; i++) expect(manifest[`dr-chest-${i}`]?.frame).toBe(`dr-chest-${i}`);
  });
});

describe('走來走去的小龍', () => {
  it('在幾個點之間走、停一下；偶爾回窩睡；說話時停住；減少動態效果一直在窩裡睡', () => {
    const rng = R.seededRng(11);
    const s = R.efinaStart(rng, false);
    expect(s.mode).toBe('idle');
    const seen = new Set();
    for (let i = 0; i < 20000; i++) {
      R.efinaStep(s, { dt: 0.05, rng, reduced: false });
      seen.add(s.mode);
      expect(inWalk([s.x, s.y], scene), `${s.x}, ${s.y}`).toBe(true);
    }
    expect([...seen].sort()).toEqual(['idle', 'sleep', 'walk']);
    const talk = { ...s, mode: 'walk', tx: 0, ty: 0 };
    const before = [talk.x, talk.y];
    R.efinaStep(talk, { dt: 0.5, rng, reduced: false, talking: true });
    expect([talk.x, talk.y]).toEqual(before);
    const lazy = R.efinaStart(rng, true);
    R.efinaStep(lazy, { dt: 5, rng, reduced: true });
    expect([lazy.x, lazy.y, lazy.mode]).toEqual([...R.EFINA_NEST, 'sleep']);
  });

  /** 讓小龍從 from 走到 to，回傳經過的點（每幀一個）與花的步數；超過 limit 就是卡住。 */
  function walkRoute(from, to, spot) {
    const rng = R.seededRng(5);
    const s = { x: from[0], y: from[1], tx: to[0], ty: to[1], wait: 0, mode: 'walk', right: false, spot };
    const path = [];
    let steps = 0;
    while (s.mode === 'walk' && steps < 2000) {
      R.efinaStep(s, { dt: 0.05, rng, reduced: false });
      path.push([s.x, s.y]);
      steps++;
    }
    return { s, path, steps };
  }
  const passedGate = (path) => path.some(([x, y]) => x === R.EFINA_GATE[0] && y === R.EFINA_GATE[1]);

  it('從窩出發去每一個點：限定步數內一定到，而且經過窩口（不會卡在窩口）', () => {
    // 窩口在分界線右邊（540 > 530）：以前出窩後會在 530–540 之間來回
    for (const [i, spot] of R.EFINA_SPOTS.entries()) {
      const { s, path, steps } = walkRoute(R.EFINA_NEST, spot, i);
      expect(s.mode, `去點 ${i} 走了 ${steps} 步`).toBe('idle');
      expect([s.x, s.y]).toEqual(spot);
      expect(passedGate(path), `去點 ${i} 沒經過窩口`).toBe(true);
      expect(steps).toBeLessThan(400);
    }
  });

  it('從每一個點回窩：限定步數內一定到，而且經過窩口', () => {
    for (const [i, spot] of R.EFINA_SPOTS.entries()) {
      const { s, path, steps } = walkRoute(spot, R.EFINA_NEST, -1);
      expect(s.mode, `從點 ${i} 回窩走了 ${steps} 步`).toBe('sleep');
      expect([s.x, s.y]).toEqual(R.EFINA_NEST);
      expect(passedGate(path), `從點 ${i} 回窩沒經過窩口`).toBe(true);
      expect(steps).toBeLessThan(400);
    }
  });

  it('走了很久之後（反覆出窩、回窩）不會卡在窩口那一帶', () => {
    const rng = R.seededRng(3);
    const s = R.efinaStart(rng, false);
    let stuck = 0;
    let last = [s.x, s.y];
    for (let i = 0; i < 40000; i++) {
      R.efinaStep(s, { dt: 0.05, rng, reduced: false });
      if (s.mode === 'walk' && Math.hypot(s.x - last[0], s.y - last[1]) < 0.01) stuck++;
      last = [s.x, s.y];
    }
    expect(stuck).toBe(0);
  });

  it('會去的點與窩都在可走範圍裡，窩的那一點在窩的範圍裡', () => {
    for (const pt of [...R.EFINA_SPOTS, R.EFINA_NEST]) expect(inWalk(pt, scene), String(pt)).toBe(true);
    const nest = scene.objects.find((o) => o.corner === 'nest');
    expect(R.inZone(R.EFINA_NEST, nest.zone)).toBe(true);
  });
});


describe('衣櫃、草稿本、書、藍圖', () => {
  const extras = new Map(room.extras.map((x) => [x.id, x]));

  it('衣櫃：說明文字照規格；圖都是製作者自己做的那套（devroom/efina/）；牌子不變', () => {
    const w = extras.get('wardrobe');
    expect(zh.t(w.caption)).toBe('另一套衣服：製作者自己在 PixelLab 做的 LiEat III 造型。');
    expect(w.note).toBe('devroom.exhibit.plaque.note');
    for (const key of [...w.dirs, w.run]) expect(room.images[key].file, key).toMatch(/^efina\//);
    expect(w.dirs).toHaveLength(4);
    expect(room.images[w.run].size).toEqual([160 * w.runFrames, 160]);
    expect(w.achievement).toBe('devroom-dress');
    expect(content.achievements.find((a) => a.id === 'devroom-dress')).toBeTruthy();
  });

  it('草稿本：EF02 是中性的一句（不提 AI、不放原作的圖）；EF03–EF10 是小龍的草稿；最後一頁指向衣櫃', () => {
    const pages = extras.get('sketchbook').sets[0].pages;
    const ef02 = pages.find((p) => p.id === 'ef02');
    expect(zh.t(ef02.caption)).toBe('不想直接照原作畫，所以做了一隻自己的版本。');
    expect(ef02.img).toBeNull();
    expect(ef02.quote).toBeUndefined();
    for (const p of pages.filter((pg) => /^ef(0[3-9]|10)$/.test(pg.id))) expect(room.images[p.img].file, p.id).toMatch(/^sketch\//);
    expect(pages.at(-1).img).toBe('efina-south');
    expect(zh.t(pages.find((p) => p.id === 'ef10').dragon)).toContain('綠色的龍');
  });

  it('三本書、藍圖八頁；書的封面是書架上那三本', () => {
    const books = extras.get('books');
    expect(books.sets.map((s) => s.book)).toEqual(['book-1', 'book-2', 'book-3']);
    expect(zh.t('devroom.page.names-list.caption').split('\n')).toHaveLength(7);
    expect(extras.get('blueprint').sets[0].pages).toHaveLength(8);
  });

  it('幕後花絮算 16 件：10 件展示物件＋草稿本、書、藍圖、衣櫃＋資料推車、無人機；判定跟成就規則同一份，成就說明寫 16', () => {
    const flags = allFlags(/** @type {any} */ ({ content }));
    const rule = room.achievements.find((a) => a.id === 'devroom-all').rule;
    expect(flags).toEqual(rule.flags);
    expect(flags).toHaveLength(16);
    expect(new Set(flags).size).toBe(16);
    expect(flags).toEqual(expect.arrayContaining([...room.exhibits, ...room.extras].map((e) => e.flag)));
    expect(flags).toEqual(expect.arrayContaining(['devroom/datacart', 'devroom/drone']));
    for (const f of flags) expect(f).toMatch(/^devroom\//);
    expect(zh.t('ach.devroomAll.body', { total: flags.length })).toContain('16'); // 繁中用 {total}，由進度帶入
    expect(en.t('ach.devroomAll.body', { total: flags.length })).toContain('16'); // 英文也用 {total}
  });
});
