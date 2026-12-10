// 開發者小房間（Task DR-2；FX7a 重做）：純函式（js/devroom.js）、場景、成就、謊言小生物、木箱、暗門、走來走去的小龍，
// 以及 features/devroom.js 的掛鉤（假的 ctx）。
import { describe, expect, it, vi } from 'vitest';
import * as R from '../../public/js/game/devroom.js';
import { createI18n, lookup } from '../../public/js/engine/i18n.js';
import { approachPoint, blockers, canStand, clearPathCache, inWalk, isInteractable, moveToward, nearestInteractable, withinReach } from '../../public/js/engine/world.js';
import { keyboardShare, KEY_MIN, standingPoints, TAP_MIN, tapCenter, tapShare } from '../../public/js/tools/editor/spacing.js';
import { readFileSync } from 'node:fs';
import { cleanExt, parseSave, serializeSave } from '../../public/js/game/save.js';
import devroomFeature, { door as devroomDoor } from '../../public/js/game/features/devroom.js';
import { createRegistry } from '../../public/js/game/registry.js';
import { content, dicts, readJson } from '../helpers/content.js';

const room = content.devroom;
const scene = content.scenes.devroom;
const manifest = readJson('assets/manifest.json');
const zh = createI18n(dicts, 'zh-TW');
const en = createI18n(dicts, 'en');
/** manifest 裡那張圖的高（PNG 檔頭；讀過的記起來，格點取樣時會呼叫幾百萬次）。 @param {string} key */
const heightCache = new Map();
function pngHeight(key) {
  if (!heightCache.has(key)) {
    const m = manifest[key];
    const file = typeof m === 'string' ? m : m.file;
    heightCache.set(key, readFileSync(new URL(`../../public/assets/${file}`, import.meta.url)).readUInt32BE(20));
  }
  return heightCache.get(key);
}

describe('解鎖與入口', () => {
  it('謝幕（finale）解開才開門；其他成就不算', () => {
    expect(R.roomUnlocked({}, room.unlock)).toBe(false);
    expect(R.roomUnlocked(null, room.unlock)).toBe(false);
    expect(R.roomUnlocked({ walls: 5 }, room.unlock)).toBe(false);
    expect(R.roomUnlocked({ finale: 1765000000000 }, room.unlock)).toBe(true);
    expect(R.roomUnlocked({ finale: 1 }, undefined)).toBe(true);
  });

  it('祭典廣場的後台門：謝幕前沒有；謝幕後只有石燈籠的線索；調查燈籠找到之後才是一扇門（Task FX7a）', () => {
    expect(R.doorState(false, false)).toBe('hidden');
    expect(R.doorState(false, true)).toBe('hidden');
    expect(R.doorState(true, false)).toBe('clue');
    expect(R.doorState(true, true)).toBe('open');
    const open = R.plazaDoor(true, scene.entry);
    expect(open.door).toEqual({ to: 'devroom', at: scene.entry });
    expect(open.sprite).toBe('door-open');
    expect(manifest['door-open']).toBeTruthy();
    const lantern = R.lanternObject();
    expect(lantern.label).toBe(''); // 畫面上沒有標籤（寬螢幕會洩漏位置）
    expect(zh.t(lantern.focusLabel)).toBe('石燈籠旁的石板');
    expect(lantern.lines).toEqual(['devroom.door.loose']);
    expect(lantern.solid).toBe(false);
    expect(manifest[lantern.sprite]).toBeTruthy();
    expect(R.DOOR_FOUND).toBe('devroom/door-found');
    for (const key of ['loose', 'push', 'found', 'hint']) {
      expect(zh.t(`devroom.door.${key}`)).not.toBe(`devroom.door.${key}`);
      expect(en.t(`devroom.door.${key}`)).not.toBe(`devroom.door.${key}`);
    }
  });

  it('石板的點選框在兩座石燈籠中間（之後門出現的地方），跟旁邊的東西（繪馬架、鳥居彩蛋）隔 52 px 以上；門也是', () => {
    const plaza = content.scenes.plaza;
    const hOf = (o) => (o.sprite === 'none' ? 22 : pngHeight(o.sprite));
    const center = (o) => tapCenter(o, hOf);
    const eggs = (content.eggs?.list ?? []).filter((e) => e.scene === 'plaza' && !e.ref && !e.runner && !e.flag);
    const others = [...plaza.objects.filter(isInteractable), ...eggs.map((e) => ({ id: `egg-${e.id}`, x: e.x, y: e.y, sprite: e.sprite ?? 'egg-spot', lines: ['x'] }))];
    for (const mine of [R.lanternObject(), R.plazaDoor(true, scene.entry)]) {
      const c = center(mine);
      for (const o of others) {
        const d = Math.hypot(c[0] - center(o)[0], c[1] - center(o)[1]);
        expect(d, `${mine.id}–${o.id}`).toBeGreaterThanOrEqual(52);
      }
      expect(inWalk([mine.x, mine.y + 2], plaza) || inWalk([mine.x, 186], plaza), mine.id).toBe(true);
    }
    // 左邊燈籠的火光在 (400, 140)、右邊在 (447, 128)：點選中心在兩座中間，跟門一樣
    const [tx, ty] = center(R.lanternObject());
    expect(tx).toBeGreaterThan(R.LANTERN.flame[0]);
    expect(tx).toBeLessThan(447);
    expect([tx, ty]).toEqual(center(R.plazaDoor(true, scene.entry)));
  });

  it('後台門走得到：離祭典廣場的可走範圍不遠，回來的位置在可走範圍裡', () => {
    const plaza = content.scenes.plaza;
    const back = scene.objects.find((o) => o.id === 'door-plaza');
    expect(inWalk(back.door.at, plaza)).toBe(true);
    expect(withinReach(back.door.at, R.plazaDoor(true, scene.entry), content.world.reach)).toBe(true);
    expect(inWalk(scene.entry, scene)).toBe(true);
    // 進門的位置離回廣場的門一小步（≤ 64）：不能在 reach 48 以內，因為門的標籤在 y 296–307，
    // 站在 48 以內一定會被角色與名牌蓋住（Task FX10 N10 把出生點往上挪到標籤上方）
    expect(withinReach(scene.entry, back, 64)).toBe(true);
  });

  it('回廣場的門用 requires: defend，地圖不會因為小房間而提早解開廣場', () => {
    const back = scene.objects.find((o) => o.id === 'door-plaza');
    expect(back.door.requires).toBe('defend');
  });

  it('小龍玩家：暱稱 Efina（不分大小寫、前後空白）', () => {
    expect(R.isDragonSave({ name: 'Efina', kind: 'robot' })).toBe(true);
    expect(R.isDragonSave({ name: '  efina ', kind: 'bug' })).toBe(true);
    expect(R.isDragonSave({ name: 'Efina2', kind: 'robot' })).toBe(false);
    expect(R.isDragonSave({ name: '', kind: 'robot' })).toBe(false);
    expect(R.isDragonSave(null)).toBe(false);
  });
});

describe('翻頁、按住看前一版、滑動', () => {
  it('左右切換到頭就停住', () => {
    expect(R.stepIndex(0, -1, 3)).toBe(0);
    expect(R.stepIndex(0, 1, 3)).toBe(1);
    expect(R.stepIndex(2, 1, 3)).toBe(2);
    expect(R.clampIndex(9, 0)).toBe(0);
  });

  it('按住空白鍵看前一版；第一版沒有前一版', () => {
    expect(R.holdTarget(0)).toBeNull();
    expect(R.holdTarget(2)).toBe(1);
  });

  it('滑動：橫向夠長才算，往左滑是下一張', () => {
    expect(R.swipeDir(-80, 5)).toBe(1);
    expect(R.swipeDir(80, 5)).toBe(-1);
    expect(R.swipeDir(20, 0)).toBe(0);
    expect(R.swipeDir(60, 90)).toBe(0);
  });

  it('日期拆成月、日', () => {
    expect(R.splitDate('2026-12-07')).toEqual({ y: 2026, m: 12, d: 7 });
    expect(R.splitDate('nope')).toBeNull();
  });
});

describe('告示板：時間軸', () => {
  const milestones = content.making.milestones;
  const board = scene.objects.find((o) => o.exhibit === 'board');

  it('節點依 making.json 的 15 段里程碑（加上告示板另加的公開版段落，Task FX13）分組，順序一樣，一個都沒漏', () => {
    const all = R.boardMilestones(milestones, room.boardSegments);
    const groups = R.timelineGroups(room.timeline, all);
    expect(groups.map((g) => g.id)).toEqual(all.map((m) => m.id));
    expect(groups.flatMap((g) => g.nodes).length).toBe(room.timeline.length);
    for (const g of groups) for (const n of g.nodes) expect(n.milestone).toBe(g.id);
  });

  it('沒有對應里程碑的節點放最後一組', () => {
    const groups = R.timelineGroups([{ id: 'x', milestone: 'nope' }], milestones.slice(0, 2));
    expect(groups.at(-1)).toMatchObject({ id: null, nodes: [{ id: 'x' }] });
  });

  it('站在告示板前哪一段：左端第 0 段、右端最後一段，離牆太遠就沒有', () => {
    const n = milestones.length;
    const [left, right] = board.pins.x;
    expect(R.boardSegment([left, 150], board.pins, n)).toBe(0);
    expect(R.boardSegment([right, 150], board.pins, n)).toBe(n - 1);
    expect(R.boardSegment([(left + right) / 2, 150], board.pins, n)).toBe(Math.floor(n / 2));
    expect(R.boardSegment([(left + right) / 2, board.pins.near + 1], board.pins, n)).toBe(-1);
    expect(R.boardSegment([left - 1, 150], board.pins, n)).toBe(-1);
  });

  it('每一段的圖釘都在那一段裡，由左到右排', () => {
    const n = milestones.length;
    const xs = milestones.map((_, i) => R.pinX(i, n, board.pins.x));
    for (let i = 0; i < n; i++) expect(R.boardSegment([xs[i], 150], board.pins, n)).toBe(i);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
  });

  it('告示板的圖釘在背景的告示板上（x 265–482、y 32–97），玩家走得到那一排', () => {
    expect(board.pins.x[0]).toBeGreaterThanOrEqual(265);
    expect(board.pins.x[1]).toBeLessThanOrEqual(482);
    expect(board.pins.y).toBeGreaterThan(32);
    expect(board.pins.y).toBeLessThan(97);
    for (const x of [board.pins.x[0], board.pins.x[1]]) expect(inWalk([x, 150], scene)).toBe(true);
  });
});

describe('紙簍：抽紙團', () => {
  it('每次抽一張沒抽過的，15 張抽完就空了', () => {
    const rng = R.seededRng(42);
    const drawn = [];
    for (let i = 0; i < room.papers.length; i++) {
      expect(R.basketEmpty(room.papers, drawn)).toBe(false);
      const paper = R.drawPaper(room.papers, drawn, rng);
      expect(paper).not.toBeNull();
      expect(drawn).not.toContain(paper.id);
      drawn.push(paper.id);
    }
    expect(new Set(drawn).size).toBe(room.papers.length);
    expect(R.drawPaper(room.papers, drawn, rng)).toBeNull();
    expect(R.basketEmpty(room.papers, drawn)).toBe(true);
    expect(zh.t('devroom.exhibit.basket.empty')).toBe('紙簍空了。');
  });

  it('亂數剛好是 1 也不會超出範圍', () => {
    expect(R.drawPaper(room.papers, [], () => 0.999999)).toBe(room.papers.at(-1));
  });
});

describe('木箱：探頭', () => {
  it('只挑有走路圖的落選角色', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const pick = R.pickPeek(room.rejects, R.seededRng(seed));
      expect(pick.peek).toBe(true);
      expect(room.images[pick.walk]).toBeTruthy();
    }
    expect(R.pickPeek([{ id: 'x', peek: false }], Math.random)).toBeNull();
  });

  it('探頭的動畫：走出去、停一下、走回來、結束就不畫', () => {
    expect(R.peekOffset(0).show).toBe(true);
    expect(R.peekOffset(900).out).toBe(1);
    expect(R.peekOffset(1799).out).toBeLessThan(0.01);
    expect(R.peekOffset(1800).show).toBe(false);
    expect(R.peekOffset(-1).show).toBe(false);
  });
});

describe('畫架：找不同', () => {
  const spot = room.spot;

  it('點在兩處的中心算找到；中性的小差異不算；別的地方沒有', () => {
    for (const s of spot.spots) expect(R.spotHit(s.center, spot)).toBe(s.id);
    const [nx, ny, nw, nh] = spot.neutral[0];
    expect(R.spotHit([nx + nw / 2, ny + nh / 2], spot)).toBe('neutral');
    expect(R.spotHit([5, 5], spot)).toBeNull();
  });

  it('兩處都找到才算完成；點錯、重複點不影響', () => {
    let state = R.spotProgress([], null, spot);
    expect(state).toEqual({ found: [], fresh: false, done: false });
    state = R.spotProgress(state.found, 'door', spot);
    expect(state).toMatchObject({ found: ['door'], fresh: true, done: false });
    state = R.spotProgress(state.found, 'door', spot);
    expect(state).toMatchObject({ found: ['door'], fresh: false, done: false });
    state = R.spotProgress(state.found, 'neutral', spot);
    expect(state.found).toEqual(['door']);
    state = R.spotProgress(state.found, 'torch', spot);
    expect(state).toMatchObject({ found: ['door', 'torch'], fresh: true, done: true });
  });

  it('畫面上點的位置換成圖的像素（object-fit: contain 的上下黑邊要扣掉）', () => {
    expect(R.toImagePoint(320, 180, 640, 360, [640, 360])).toEqual([320, 180]);
    // 640×400 的框，圖上下各留 20 px
    expect(R.toImagePoint(0, 20, 640, 400, [640, 360])).toEqual([0, 0]);
    // 縮成一半
    expect(R.toImagePoint(64, 109.5, 320, 180, [640, 360])).toEqual([128, 219]);
  });

  it('找不同那一組就是畫架的城牆，第三版那頁可以開始', () => {
    const easel = room.exhibits.find((e) => e.id === 'easel');
    expect(easel.spot).toBe(spot.set);
    const set = easel.sets.find((s) => s.id === spot.set);
    expect(set.pages.find((p) => p.spot)?.img).toBe(spot.after);
    expect(set.pages.some((p) => p.img === spot.before)).toBe(true);
  });
});

describe('場景：每個能調查的東西都是看得到的物件（Task FX7a）', () => {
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
    expect(manifest['room-devroom']).toBe('rooms/room-devroom.png'); // 房間背景在 rooms/（Task RF9）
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
      if (o.prop) expect(manifest[o.prop.sprite], o.prop.sprite).toBeTruthy();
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
      const m = manifest[key];
      const file = typeof m === 'string' ? m : m.file;
      const bytes = readFileSync(new URL(`../../public/assets/${file}`, import.meta.url));
      const [w, h] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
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

  it('AU1 的檢查：每件鍵盤 ≥ 70%、點 ≥ 90%（reach 48、tapRadius 26）；告示板的點跟著玩家左右移動也一樣', () => {
    const reach = 48;
    const tap = 26;
    const n = content.making.milestones.length;
    const board = scene.objects.find((o) => o.id === 'board');
    const [lo, hi] = board.pins.follow;
    // 遊戲裡（features/devroom.js 的 tick）：站在告示板前面那一排時，告示板的點跟著玩家的 x 走（夾在 follow 裡）
    const boardAt = (pos) => (R.boardSegment(pos, board.pins, n) >= 0 ? Math.max(lo, Math.min(hi, pos[0])) : board.x);
    const blocks = blockers(scene);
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
          clearPathCache();
          const target = approachPoint(start, obj, content.world.standOff, scene);
          let pos = [...start];
          for (let i = 0; i < 800; i++) {
            const r = moveToward(pos, target, step, scene, []);
            pos = r.pos;
            if (r.arrived || r.stuck) break;
          }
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
      const m = manifest[o.prop.sprite];
      const bytes = readFileSync(new URL(`../../public/assets/${typeof m === 'string' ? m : m.file}`, import.meta.url));
      const [w, h] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
      const [cx, cy] = center(o);
      const [ax, ay] = o.prop.at;
      expect(cx >= ax - w / 2 - 4 && cx <= ax + w / 2 + 4 && cy >= ay - h - 4 && cy <= ay + 4, `${o.id} (${cx}, ${cy})`).toBe(true);
    }
  });

  it('實體物件腳下擋路：衣櫃、藍圖立牌站不上去', () => {
    const blocks = blockers(scene);
    expect(canStand([465, 322], scene, blocks)).toBe(false);
    expect(canStand([395, 324], scene, blocks)).toBe(false);
  });

  it('標籤挪到那件東西身上（labelOffset）：站在對到它的位置時，標籤不會被角色擋住', () => {
    const W = 16; // 角色半寬（世界像素，角色圖 32×32）
    const H = 34; // 角色高（含走路的上下晃動）
    const blocks = blockers(scene);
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

describe('成就', () => {
  const ids = ['devroom-all', 'devroom-spot', 'devroom-nap', 'devroom-fed'];

  it('四項都在 achievements.json，字兩種語言都有', () => {
    for (const id of ids) {
      const a = content.achievements.find((x) => x.id === id);
      expect(a, id).toBeTruthy();
      expect(zh.t(a.title)).not.toBe(a.title);
      expect(en.t(a.body)).not.toBe(a.body);
    }
    expect(zh.t(content.achievements.find((a) => a.id === 'devroom-nap').title)).toBe('午睡');
    expect(zh.t(content.achievements.find((a) => a.id === 'devroom-fed').title)).toBe('吃飽了');
  });

  it('幕後花絮：10 件展示物件都看過（角落三件不算）', () => {
    const flags = room.exhibits.map((e) => e.flag);
    expect(flags).toHaveLength(10);
    expect(R.seenAll(flags.slice(0, 9), flags)).toBe(false);
    expect(R.seenAll([...flags.slice(0, 9), 'devroom/nest', 'devroom/candy', 'devroom/shinies'], flags)).toBe(false);
    expect(R.seenAll(flags, flags)).toBe(true);
    expect(R.seenCount(['devroom/easel', 'lobby/guide'], flags)).toBe(1);
    expect(R.seenAll([], [])).toBe(false);
  });

  it('角落的午睡與謊言的成就 id 跟資料對得上', () => {
    expect(room.corner.find((c) => c.nap).nap.achievement).toBe('devroom-nap');
    expect(room.lies.achievement).toBe('devroom-fed');
  });
});

describe('小龍的窩：午睡', () => {
  const still = { dragon: true, inNest: true, moving: false, busy: false, dt: 0.5 };

  it('小龍玩家在窩上不動 3 秒睡著，一動就醒（醒來那一下給成就）', () => {
    let s = { still: 0, napping: false };
    const events = [];
    for (let i = 0; i < 6; i++) {
      const r = R.napStep(s, still);
      s = r.state;
      events.push(r.event);
    }
    expect(events).toEqual([null, null, null, null, null, 'sleep']);
    expect(s.napping).toBe(true);
    expect(R.napStep(s, still).event).toBeNull();
    const woke = R.napStep(s, { ...still, moving: true });
    expect(woke).toEqual({ state: { still: 0, napping: false }, event: 'wake' });
  });

  it('一般玩家、不在窩裡、走動中、對話中都不會睡著', () => {
    for (const patch of [{ dragon: false }, { inNest: false }, { moving: true }, { busy: true }]) {
      let s = { still: 0, napping: false };
      for (let i = 0; i < 20; i++) s = R.napStep(s, { ...still, ...patch }).state;
      expect(s.napping, JSON.stringify(patch)).toBe(false);
    }
  });
});

describe('謊言小生物', () => {
  const items = room.lies.items;

  it('四隻，各有自己的圖（在 manifest）、謊話與真相', () => {
    expect(items).toHaveLength(4);
    expect(new Set(items.map((l) => l.sprite)).size).toBe(4);
    for (const l of items) {
      expect(manifest[l.sprite], l.sprite).toBeTruthy();
      for (const i18n of [zh, en]) {
        expect(i18n.t(l.lie)).not.toBe(l.lie);
        expect(i18n.t(l.truth)).not.toBe(l.truth);
      }
    }
  });

  it('真相的數字從 making.json／devroom.json 讀，填完沒有剩下的 {…}', () => {
    for (const l of items) {
      const vars = R.lieVars(l, content);
      for (const value of Object.values(vars)) expect(value, l.id).not.toBe('?');
      for (const i18n of [zh, en]) expect(i18n.t(l.truth, vars), `${l.id}`).not.toMatch(/[{}]/);
    }
  });

  it('謊話與真相對得上：天數、AI 種類、PixelLab 次數、改動與謝幕的改版次數', () => {
    const by = Object.fromEntries(items.map((l) => [l.id, R.lieVars(l, content)]));
    expect(by['one-day'].days).toBe(String(content.making.calendar.days));
    expect(zh.t(items.find((l) => l.id === 'one-day').truth, by['one-day'])).toContain(`${content.making.calendar.days} 天`);
    expect(by['one-ai'].ais).toBe(String(content.making.otherAgents.length + 1));
    expect(by['one-ai'].workers).toBe(R.formatNumber(content.making.counts.workers));
    expect(by['hand-drawn'].calls).toBe(R.formatNumber(content.making.counts.pixellabGenerations));
    expect(by['never-changed'].nodes).toBe(String(room.timeline.length));
    expect(by['never-changed'].revs).toBe(String(room.making.revisions.length));
    expect(zh.t(items.find((l) => l.id === 'one-day').lie)).toContain('一天');
  });

  it('數字格式：千分位、小數一位、讀不到是 ?', () => {
    expect(R.formatNumber(1234567)).toBe('1,234,567');
    expect(R.formatNumber(36)).toBe('36');
    expect(R.formatNumber(73.6)).toBe('73.6');
    expect(R.formatNumber(36.04)).toBe('36');
    expect(R.formatNumber(undefined)).toBe('?');
    expect(R.readPath({ a: [1, 2, 3] }, ['a', 'length'])).toBe(3);
    expect(R.readPath({ a: null }, ['a', 'b'])).toBeUndefined();
  });

  it('點牠：小龍吃掉；一般玩家第一次嚇跑、第二次看到真相', () => {
    expect(R.lieReaction({ dragon: true, taps: 0 })).toMatchObject({ action: 'eat' });
    expect(R.lieReaction({ dragon: false, taps: 0 })).toEqual({ action: 'flee', showTruth: false, flee: true });
    expect(R.lieReaction({ dragon: false, taps: 1 })).toEqual({ action: 'truth', showTruth: true, flee: false });
    expect(R.lieReaction({ dragon: false, taps: 5 }).action).toBe('truth');
  });

  it('吃掉的記下來；四隻都吃掉才算吃飽；不認得的不收', () => {
    let eaten = [];
    for (const l of items.slice(0, 3)) eaten = R.eatLie(eaten, l.id, items);
    expect(R.allEaten(items, eaten)).toBe(false);
    expect(R.liesLeft(items, eaten).map((l) => l.id)).toEqual([items[3].id]);
    expect(R.eatLie(eaten, items[0].id, items)).toBe(eaten);
    expect(R.eatLie(eaten, 'bogus', items)).toBe(eaten);
    eaten = R.eatLie(eaten, items[3].id, items);
    expect(R.allEaten(items, eaten)).toBe(true);
    expect(R.liesLeft(items, eaten)).toEqual([]);
  });

  it('吃掉的狀態存在 ext.devroom，存檔讀回來還在；壞掉的欄位被丟掉', () => {
    const save = { v: 1, lang: 'zh-TW', scene: 'devroom', pos: [320, 318], inspected: [], kind: 'robot', name: 'Efina', cards: [],
      ext: { devroom: { eaten: ['one-day', 'one-ai'], drawn: ['drain'], spot: ['door'] } } };
    const back = parseSave(serializeSave(save), content);
    const empty = { crate: { order: [], seen: [] }, dressed: false };
    expect(R.cleanRoomData(back.ext.devroom)).toEqual({ eaten: ['one-day', 'one-ai'], drawn: ['drain'], spot: ['door'], ...empty });
    expect(cleanExt({ devroom: { eaten: items.map((l) => l.id) } }).devroom.eaten).toHaveLength(4);
    expect(R.cleanRoomData({ eaten: 'x', drawn: [1, 'a', 'a'], spot: null })).toEqual({ eaten: [], drawn: ['a'], spot: [], ...empty });
    expect(R.cleanRoomData(undefined)).toEqual({ eaten: [], drawn: [], spot: [], ...empty });
    // 木箱的順序、出來過的、換上的衣服（Task FX7a）
    expect(R.cleanRoomData({ crate: { order: ['a', 'b', 'a', 3], seen: 'x' }, dressed: 'yes' })).toMatchObject({ crate: { order: ['a', 'b'], seen: [] }, dressed: false });
    expect(R.cleanRoomData({ crate: [], dressed: true })).toMatchObject({ crate: { order: [], seen: [] }, dressed: true });
  });

  it('飄：慢慢晃到目標、停一下；嚇到就快跑；減少動態效果時不動', () => {
    const rects = [[100, 100, 200, 100]];
    const s = { x: 150, y: 150, tx: 250, ty: 150, wait: 0, fleeing: false };
    R.wanderStep(s, { dt: 1, rng: () => 0.5, rects, reduced: false, speed: 10 });
    expect(s.x).toBeCloseTo(160);
    const frozen = { x: 150, y: 150, tx: 250, ty: 150, wait: 0, fleeing: true };
    R.wanderStep(frozen, { dt: 1, rng: () => 0.5, rects, reduced: true });
    expect([frozen.x, frozen.y, frozen.fleeing]).toEqual([150, 150, false]);
    const fast = { x: 150, y: 150, tx: 250, ty: 150, wait: 5, fleeing: true };
    R.wanderStep(fast, { dt: 0.5, rng: () => 0.5, rects, reduced: false, speed: 10, fleeSpeed: 100 });
    expect(fast.x).toBeCloseTo(200);
    const arrive = { x: 248, y: 150, tx: 250, ty: 150, wait: 0, fleeing: true };
    R.wanderStep(arrive, { dt: 1, rng: () => 0.5, rects, reduced: false });
    expect(arrive.fleeing).toBe(false);
    expect(arrive.wait).toBeGreaterThan(0);
    expect(R.inAny([arrive.tx, arrive.ty], rects)).toBe(true);
  });

  it('嚇跑的方向離開玩家，落點夾回能晃的範圍', () => {
    const rects = [[100, 100, 200, 100]];
    expect(R.fleeTarget([150, 150], [140, 150], 60, rects)).toEqual([210, 150]);
    expect(R.fleeTarget([290, 150], [280, 150], 60, rects)).toEqual([300, 150]);
    expect(R.fleeTarget([150, 150], [150, 150], 10, rects)).toEqual([160, 150]);
    for (let i = 0; i < 50; i++) expect(R.inAny(R.randomPoint(rects, R.seededRng(i + 1)), rects)).toBe(true);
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
      markInspected: vi.fn(),
      reduced: () => true,
    };
    return ctx;
  }
  /** 小房間與後台門兩個模組（Task RF6a 拆開）經過掛載點呼叫，跟遊戲一樣：哪個場景由誰處理是模組的 scenes 宣告決定的。 */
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

  it('提示只跳一次：謝幕後在廣場待一下，toast 一句燈籠的提示並記下', () => {
    const ctx = fakeCtx({ finale: true });
    ctx.sheet = { isOpen: false };
    ctx.visible = [];
    const hooks = mounted(ctx);
    hooks.emit('onStart');
    hooks.emit('onEnterScene', { sceneId: 'plaza' });
    hooks.objects([]);
    hooks.emit('tick', { now: performance.now() + 600, dt: 0.016, frozen: false });
    expect(ctx.showToast).not.toHaveBeenCalled(); // 剛進來還不跳
    hooks.emit('tick', { now: performance.now() + 5000, dt: 0.016, frozen: false });
    expect(ctx.showToast).toHaveBeenCalledWith(zh.t('devroom.door.hint'));
    expect(ctx.game.inspected.has(R.DOOR_HINT)).toBe(true);
    hooks.emit('tick', { now: performance.now() + 9000, dt: 0.016, frozen: false });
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

  it('跟醒著的小龍說話：先碎念＋提木箱、再提草稿本，之後只碎念', () => {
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
    expect(ctx.say.mock.calls[2][0]).toHaveLength(1);
    expect(ctx.say.mock.calls[2][1]).toBe(zh.t('kinds.dragon'));
  });

  it('打開木箱：抽一隻、存進 ext.devroom.crate、播動畫（播完才開圖鑑）', () => {
    const ctx = fakeCtx({ sceneId: 'devroom' });
    devroomFeature.onLeaveScene(ctx);
    const crate = scene.objects.find((o) => o.exhibit === 'crate');
    expect(devroomFeature.onInteract(ctx, crate, { now: 0 })).toBe(true);
    expect(ctx.markInspected).toHaveBeenCalledWith('crate');
    const data = R.cleanRoomData(ctx.getSave().ext.devroom);
    expect(data.crate.order).toHaveLength(room.crate.pool.length - (room.crate.cut ?? []).length); // 房間裡擺著的兩件不從箱子跳（Task FX13）
    expect(data.crate.seen).toEqual([data.crate.order[0]]);
    expect(devroomFeature.freezes()).toBe(true);
    // 動畫中再點別的東西沒反應
    expect(devroomFeature.onInteract(ctx, crate, { now: 10 })).toBe(false);
    devroomFeature.onLeaveScene(ctx);
    expect(devroomFeature.freezes()).toBe(false);
  });

  it('小龍玩家換上衣櫃的衣服後，說話跟平常一樣，不換成 128 px 的半身頭像（Task FX10，使用者 12/9）', () => {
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

describe('木箱：落選角色一隻一隻跳出來（Task FX7a）', () => {
  const ids = room.crate.pool;
  const rejects = new Map(room.rejects.map((r) => [r.id, r]));

  it('卡池 31 張（DR-5 §3.4 的 24 張＋公開版 7 張，Task FX13），都對得到落選卡，每張都有一句話與圖；箱底的紙不在卡池裡', () => {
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
    for (let i = 0; i < 5; i++) expect(manifest[`dr-chest-${i}`]?.file).toBe(`devroom/props/chest-${i}.png`); // 打包進合圖後條目是物件（Task RF9）
  });
});

describe('走來走去的小龍（Task FX7a）', () => {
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

  it('從窩出發去每一個點：限定步數內一定到，而且經過窩口（FX25：不會卡在窩口）', () => {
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


describe('衣櫃、草稿本、書、藍圖（Task FX7a）', () => {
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

  it('幕後花絮算 14 件：10 件展示物件＋草稿本、書、藍圖、衣櫃；成就說明寫 14', () => {
    const flags = [...room.exhibits, ...room.extras].map((e) => e.flag);
    expect(flags).toHaveLength(14);
    expect(new Set(flags).size).toBe(14);
    for (const f of flags) expect(f).toMatch(/^devroom\//);
    expect(zh.t('ach.devroomAll.body', { total: flags.length })).toContain('14'); // 繁中用 {total}，由進度帶入（PZ-fix）
    expect(en.t('ach.devroomAll.body', { total: flags.length })).toContain('14'); // 英文也用 {total}（PE-fix）
  });
});
