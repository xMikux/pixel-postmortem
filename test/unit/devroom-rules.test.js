// @ts-check
// 開發者小房間的規則與資料。
/** @import { Content, Rect, SaveData, SceneObject } from '../../types/ctx' */
import assert from 'node:assert/strict';
import { describe, expect, it } from 'vitest';
import * as R from '../../public/js/game/devroom.js';
import { createI18n } from '../../public/js/engine/i18n.js';
import { inWalk, isInteractable, withinReach } from '../../public/js/engine/world.js';
import { tapCenter } from '../../public/js/tools/editor/spacing.js';
import { readFileSync } from 'node:fs';
import { cleanExt, parseSave, serializeSave } from '../../public/js/game/save.js';
import { content as fixture, dicts, readJson } from '../helpers/content.js';

const content = /** @type {Content} */ (fixture);
const { devroom: room, making, achievements } = content;
const scene = content.scenes.devroom;
const entry = scene.entry;
assert.ok(room && making && achievements && entry);

/** @param {Partial<SaveData> | null} save */
function dragonInSave(save) {
  return R.isDragonSave(/** @type {SaveData} */ (save));
}
const manifest = readJson('assets/manifest.json');
const zh = createI18n(dicts, 'zh-TW');
const en = createI18n(dicts, 'en');
const heightCache = new Map();
/** manifest 裡那張圖的高（PNG 檔頭；讀過的記起來，格點取樣時會呼叫幾百萬次）。 @param {string} key */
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
    const open = R.plazaDoor(true, entry);
    assert.ok('door' in open);
    expect(open.door).toEqual({ to: 'devroom', at: entry });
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
    /** @param {{sprite?: string}} o */
    const hOf = (o) => (o.sprite === 'none' ? 22 : pngHeight(/** @type {string} */ (o.sprite)));
    /** @param {Pick<SceneObject, 'id' | 'x' | 'y' | 'sprite'>} o */
    const center = (o) => tapCenter(o, hOf);
    const eggs = (content.eggs?.list ?? []).filter((e) => e.scene === 'plaza' && !e.ref && !e.runner && !e.flag);
    const others = [...plaza.objects.filter(isInteractable), ...eggs.map((e) => ({ id: `egg-${e.id}`, x: /** @type {number} */ (e.x), y: /** @type {number} */ (e.y), sprite: /** @type {typeof e & { sprite?: string }} */ (e).sprite ?? 'egg-spot', lines: ['x'] }))];
    for (const mine of [R.lanternObject(), R.plazaDoor(true, entry)]) {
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
    expect([tx, ty]).toEqual(center(R.plazaDoor(true, entry)));
  });

  it('後台門走得到：離祭典廣場的可走範圍不遠，回來的位置在可走範圍裡', () => {
    const plaza = content.scenes.plaza;
    const back = scene.objects.find((o) => o.id === 'door-plaza');
    assert.ok(back?.door?.at);
    expect(inWalk(back.door.at, plaza)).toBe(true);
    expect(withinReach(back.door.at, R.plazaDoor(true, entry), content.world.reach)).toBe(true);
    expect(inWalk(entry, scene)).toBe(true);
    // 進門的位置離回廣場的門一小步（≤ 64）：不能在 reach 48 以內，因為門的標籤在 y 296–307，
    // 站在 48 以內一定會被角色與名牌蓋住（Task FX10 N10 把出生點往上挪到標籤上方）
    expect(withinReach(entry, back, 64)).toBe(true);
  });

  it('回廣場的門用 requires: defend，地圖不會因為小房間而提早解開廣場', () => {
    const back = scene.objects.find((o) => o.id === 'door-plaza');
    assert.ok(back?.door);
    expect(back.door.requires).toBe('defend');
  });

  it('小龍玩家：暱稱 Efina（不分大小寫、前後空白）', () => {
    expect(dragonInSave({ name: 'Efina', kind: 'robot' })).toBe(true);
    expect(dragonInSave({ name: '  efina ', kind: 'bug' })).toBe(true);
    expect(dragonInSave({ name: 'Efina2', kind: 'robot' })).toBe(false);
    expect(dragonInSave({ name: '', kind: 'robot' })).toBe(false);
    expect(dragonInSave(null)).toBe(false);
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
  const milestones = making.milestones;
  const pins = scene.objects.find((o) => o.exhibit === 'board')?.pins;
  assert.ok(pins);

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
    const [left, right] = pins.x;
    expect(R.boardSegment([left, 150], pins, n)).toBe(0);
    expect(R.boardSegment([right, 150], pins, n)).toBe(n - 1);
    expect(R.boardSegment([(left + right) / 2, 150], pins, n)).toBe(Math.floor(n / 2));
    expect(R.boardSegment([(left + right) / 2, pins.near + 1], pins, n)).toBe(-1);
    expect(R.boardSegment([left - 1, 150], pins, n)).toBe(-1);
  });

  it('每一段的圖釘都在那一段裡，由左到右排', () => {
    const n = milestones.length;
    const xs = milestones.map((_, i) => R.pinX(i, n, pins.x));
    for (let i = 0; i < n; i++) expect(R.boardSegment([xs[i], 150], pins, n)).toBe(i);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
  });

  it('告示板的圖釘在背景的告示板上（x 265–482、y 32–97），玩家走得到那一排', () => {
    expect(pins.x[0]).toBeGreaterThanOrEqual(265);
    expect(pins.x[1]).toBeLessThanOrEqual(482);
    expect(pins.y).toBeGreaterThan(32);
    expect(pins.y).toBeLessThan(97);
    for (const x of [pins.x[0], pins.x[1]]) expect(inWalk([x, 150], scene)).toBe(true);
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
      assert.ok(paper);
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
    assert.ok(easel);
    expect(easel.spot).toBe(spot.set);
    const set = easel.sets.find((s) => s.id === spot.set);
    assert.ok(set);
    expect(set.pages.find((p) => p.spot)?.img).toBe(spot.after);
    expect(set.pages.some((p) => p.img === spot.before)).toBe(true);
  });
});

describe('成就', () => {
  const ids = ['devroom-all', 'devroom-spot', 'devroom-nap', 'devroom-fed'];

  it('四項都在 achievements.json，字兩種語言都有', () => {
    for (const id of ids) {
      /** @type {NonNullable<Content['achievements']>[number] | undefined} */
      const a = achievements.find((x) => x.id === id);
      expect(a, id).toBeTruthy();
      assert.ok(a);
      expect(zh.t(a.title)).not.toBe(a.title);
      expect(en.t(a.body)).not.toBe(a.body);
    }
    expect(zh.t(achievements.find((a) => a.id === 'devroom-nap')?.title ?? '')).toBe('午睡');
    expect(zh.t(achievements.find((a) => a.id === 'devroom-fed')?.title ?? '')).toBe('吃飽了');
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
    expect(room.corner.find((c) => c.nap)?.nap?.achievement).toBe('devroom-nap');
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
    expect(by['one-day'].days).toBe(String(making.calendar.days));
    expect(zh.t(items.find((l) => l.id === 'one-day')?.truth ?? '', by['one-day'])).toContain(`${making.calendar.days} 天`);
    expect(by['one-ai'].ais).toBe(String(making.otherAgents.length + 1));
    expect(by['one-ai'].workers).toBe(R.formatNumber(making.counts.workers));
    expect(by['hand-drawn'].calls).toBe(R.formatNumber(making.counts.pixellabGenerations));
    expect(by['never-changed'].nodes).toBe(String(room.timeline.length));
    expect(by['never-changed'].revs).toBe(String(room.making.revisions.length));
    expect(zh.t(items.find((l) => l.id === 'one-day')?.lie ?? '')).toContain('一天');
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
    /** @type {string[]} */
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
    /** @type {SaveData & { v: number }} */
    const save = { v: 1, lang: 'zh-TW', scene: 'devroom', pos: [320, 318], inspected: [], kind: 'robot', name: 'Efina', cards: [],
      ext: { devroom: { eaten: ['one-day', 'one-ai'], drawn: ['drain'], spot: ['door'] } } };
    const back = parseSave(serializeSave(save), content);
    const empty = { crate: { order: [], seen: [] }, dressed: false };
    expect(R.cleanRoomData(back?.ext?.devroom)).toEqual({ eaten: ['one-day', 'one-ai'], drawn: ['drain'], spot: ['door'], ...empty });
    expect(cleanExt({ devroom: { eaten: items.map((l) => l.id) } })?.devroom.eaten).toHaveLength(4);
    expect(R.cleanRoomData({ eaten: 'x', drawn: [1, 'a', 'a'], spot: null })).toEqual({ eaten: [], drawn: ['a'], spot: [], ...empty });
    expect(R.cleanRoomData(undefined)).toEqual({ eaten: [], drawn: [], spot: [], ...empty });
    // 木箱的順序、出來過的、換上的衣服（Task FX7a）
    expect(R.cleanRoomData({ crate: { order: ['a', 'b', 'a', 3], seen: 'x' }, dressed: 'yes' })).toMatchObject({ crate: { order: ['a', 'b'], seen: [] }, dressed: false });
    expect(R.cleanRoomData({ crate: [], dressed: true })).toMatchObject({ crate: { order: [], seen: [] }, dressed: true });
  });

  it('飄：慢慢晃到目標、停一下；嚇到就快跑；減少動態效果時不動', () => {
    /** @type {Rect[]} */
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
    /** @type {Rect[]} */
    const rects = [[100, 100, 200, 100]];
    expect(R.fleeTarget([150, 150], [140, 150], 60, rects)).toEqual([210, 150]);
    expect(R.fleeTarget([290, 150], [280, 150], 60, rects)).toEqual([300, 150]);
    expect(R.fleeTarget([150, 150], [150, 150], 10, rects)).toEqual([160, 150]);
    for (let i = 0; i < 50; i++) expect(R.inAny(R.randomPoint(rects, R.seededRng(i + 1)), rects)).toBe(true);
  });
});
