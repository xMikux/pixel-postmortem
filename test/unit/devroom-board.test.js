// T2 走查的新問題（N1 爆雷、N2 告示板、N3 幕後花絮 14 件、N7 浮字、N8 謊言分開、N9 一個出口、N10 出生點）。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import * as R from '../../public/js/game/devroom.js';
import { pickObject } from '../../public/js/engine/world.js';
import { stackFloatY, FLOAT_GAP } from '../../public/js/ui/hud.js';
import { FLOAT_MS, FLOAT_RISE } from '../../public/js/engine/render.js';
import { achievementCounts, customClue, progressOf, visibleAchievements } from '../../public/js/game/features/achievements.js';
import {
  collectedAll, collectionProgress, collectionTotal, cratePool, registerAll, toyCollections, visibleRows,
} from '../../public/js/game/features/collection.js';
import { dragonOnlyIds, eggList } from '../../public/js/game/features/eggs.js';
import { PAGES } from '../../public/js/game/features/event1208.js';
import plaza from '../../public/js/game/features/plaza.js';
import { prizePools } from '../../public/js/game/prizes.js';
import { content, dicts } from '../helpers/content.js';
import { flagsFromV1 } from '../helpers/old-save.js';

const manifest = JSON.parse(readFileSync(new URL('../../public/assets/manifest.json', import.meta.url), 'utf8'));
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
const hOf = (o) => (o.sprite === 'none' ? 22 : pngHeight(o.sprite));

const zh = createI18n(dicts, 'zh-TW');
const en = createI18n(dicts, 'en');

function fakeCtx(save, t = zh.t) {
  const current = { lang: 'zh-TW', scene: 'lobby', kind: 'robot', name: '', inspected: [], cards: [], ext: {}, ...save };
  const map = new Map();
  return {
    content,
    keepStorage: { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => { map.set(k, String(v)); } },
    running: false,
    t,
    getSave: () => current,
    featureData: (id) => current.ext?.[id],
    setFeatureData: () => {},
  };
}

/** 一般的每一類都收齊的存檔（小房間兩類可以選要不要收）。 */
function fullSave({ devroom = true } = {}) {
  const only = dragonOnlyIds(content);
  const inspected = [];
  const found = [];
  for (const e of eggList(content).filter((x) => !only.has(x.id))) {
    if (e.ref) inspected.push(`${e.scene}/${e.ref}`);
    else if (e.flag) inspected.push(e.flag);
    else found.push(e.id);
  }
  const collected = Object.fromEntries(toyCollections(content).map((c) => [c.key, Array.from({ length: c.total }, (_, i) => i)]));
  return {
    inspected,
    cards: content.flow.flatMap((e) => e.cards),
    ext: {
      eggs: { found },
      stalls: { collected, prizes: Object.fromEntries(prizePools(content).map((p) => [p.key, p.items.map((i) => i.id)])) }, // 攤位獎品（Task FX12）
      event1208: { seen: [...PAGES] },
      ...(devroom ? { devroom: { crate: { order: cratePool(content), seen: cratePool(content) }, drawn: content.devroom.papers.map((p) => p.id) } } : {}),
    },
  };
}

registerAll();

describe('N1：還沒進過開發者的小房間，成就面板不提它', () => {
  it('進房間的旗標；舊存檔有房間裡的旗標或 ext.devroom 資料也算進過；只有門的旗標不算', () => {
    expect(R.ENTERED).toBe('devroom/entered');
    expect(R.roomVisited([])).toBe(false);
    expect(R.roomVisited(flagsFromV1([R.DOOR_FOUND, R.DOOR_HINT, R.DOOR_SEEN, 'plaza/ema'], {}))).toBe(false);
    expect(R.roomVisited([R.ENTERED])).toBe(true);
    // 舊存檔（第 1 版）讀檔時由 save.js 的轉換步驟補上 ENTERED（Task RF12）
    expect(R.roomVisited(flagsFromV1(['devroom/easel']))).toBe(true);
    expect(R.roomVisited(flagsFromV1([], { drawn: ['p1'] }))).toBe(true);
    expect(R.roomVisited(flagsFromV1([], { crate: { seen: ['x'] } }))).toBe(true);
    expect(R.roomVisited(flagsFromV1([], { dressed: true }))).toBe(true);
  });

  it('收集：沒進過房間時不顯示「小房間」兩類，合計 186 → 138；進過之後照舊 186（Task FX15：扭蛋 8、籤 10；Task FX13：木箱 31、紙簍 17）', () => {
    const rows = collectionProgress(content, { inspected: [], cards: [], ext: {} });
    expect(rows.filter((r) => r.secret === 'devroom').map((r) => r.id)).toEqual(['crate', 'papers']);
    const hidden = visibleRows(rows, false);
    expect(hidden.map((r) => r.id)).toEqual(['cards', 'eggs', 'items', 'gacha', 'goldfish', 'shoot', 'omikuji', 'record']);
    expect(collectionTotal(hidden)).toEqual({ n: 0, total: 138 });
    expect(collectionTotal(visibleRows(rows, true))).toEqual({ n: 0, total: 186 });
    // 顯示的類別名稱裡沒有小房間
    for (const r of hidden) {
      expect(zh.t(`collection.cat.${r.id}`)).not.toMatch(/小房間/);
      expect(en.t(`collection.cat.${r.id}`)).not.toMatch(/Backroom|back room|\bDen\b/i);
    }
  });

  it('收藏家：沒進過房間時其他類收齊也不會解開（仍要兩類）；進度照樣 n / 186，線索不點名房間', () => {
    const almost = fullSave({ devroom: false });
    expect(collectedAll(collectionProgress(content, almost))).toBe(false);
    expect(collectedAll(collectionProgress(content, fullSave()))).toBe(true);
    const ctx = fakeCtx(almost);
    expect(progressOf(ctx, 'collect-all')).toEqual({ n: 138, total: 186 });
    for (const i18n of [zh, en]) {
      const clue = customClue(fakeCtx(almost, i18n.t), 'collect-all');
      expect(clue).toBe(i18n.t('collection.ach.all.clue'));
      expect(clue).not.toMatch(/小房間|開發者|Backroom|\bDen\b|Developer/);
    }
    // 進過房間：線索回到原本的（任一關都算）
    expect(customClue(fakeCtx({ inspected: [R.ENTERED] }), 'collect-all')).toBeNull();
  });

  it('成就：沒進過房間時 room 是 devroom 的整個不顯示，也不算進分母；進過之後全部顯示', () => {
    const all = content.achievements;
    const devroomIds = all.filter((a) => a.room === 'devroom').map((a) => a.id);
    expect(devroomIds).toEqual(expect.arrayContaining(['devroom-all', 'devroom-spot', 'devroom-crate', 'devroom-nap', 'devroom-fed', 'devroom-dress']));
    const fresh = visibleAchievements(fakeCtx({}), all);
    expect(fresh.some((a) => a.room === 'devroom')).toBe(false);
    expect(fresh).toHaveLength(all.length - devroomIds.length);
    const before = achievementCounts(fresh, {});
    const after = achievementCounts(visibleAchievements(fakeCtx({ inspected: [R.ENTERED] }), all), {});
    expect(after.total - before.total).toBe(all.filter((a) => a.room === 'devroom' && !a.dragon).length);
    expect(after.dragonTotal - before.dragonTotal).toBe(all.filter((a) => a.room === 'devroom' && a.dragon).length);
    expect(visibleAchievements(fakeCtx({ inspected: [R.ENTERED] }), all)).toHaveLength(all.length);
    // 舊存檔：只要房間裡調查過東西就算進過
    expect(visibleAchievements(fakeCtx({ inspected: flagsFromV1(['devroom/board']) }), all)).toHaveLength(all.length);
  });

  it('英文統一叫 The Developer\'s Den（收集類別、成就說明；PE-fix 從 Backroom 改名）', () => {
    expect(en.t('scene.devroom.name')).toBe("The Developer's Den");
    for (const key of ['collection.cat.crate', 'collection.cat.papers', 'collection.cat.dragon-devroom']) {
      expect(en.t(key)).toMatch(/The Developer's Den|the Developer's Den/);
      expect(en.t(key)).not.toMatch(/back ?room/i);
    }
  });
});

describe('N3：幕後花絮的條件是 16 件（Task FX13 加上資料推車、無人機）', () => {
  it('rule.flags 是 10 件展示物件＋草稿本、書架、藍圖、衣櫃＋兩件被砍的小物；進度 x / 16', () => {
    const rule = content.devroom.achievements.find((a) => a.id === 'devroom-all').rule;
    expect(rule.flags).toHaveLength(16);
    const cuts = content.scenes.devroom.objects.filter((o) => o.cut).map((o) => `devroom/${o.id}`);
    expect(rule.flags).toEqual([...[...content.devroom.exhibits, ...content.devroom.extras].map((e) => e.flag), ...cuts]);
    const ctx = fakeCtx({ inspected: [R.ENTERED, 'devroom/sketchbook', 'devroom/wardrobe', 'devroom/easel'] });
    expect(progressOf(ctx, 'devroom-all')).toEqual({ n: 3, total: 16 });
    expect(zh.t('ach.devroomAll.body', progressOf(ctx, 'devroom-all'))).toMatch(/16/); // 繁中用 {total}，由進度帶入（PZ-fix）
    expect(en.t('ach.devroomAll.body', progressOf(ctx, 'devroom-all'))).toMatch(/16/); // 英文也用 {total}（PE-fix）
  });
});

describe('N2：告示板整塊都點得到', () => {
  const scene = content.scenes.devroom;
  const board = scene.objects.find((o) => o.exhibit === 'board');
  const objs = scene.objects.map((o) => ({ ...o }));
  const live = objs.find((o) => o.exhibit === 'board');

  it('hitRect 蓋住告示板（描金邊的範圍，右邊留給捲軸的點選圈）', () => {
    const [x, y, w, h] = board.hitRect;
    const [hx, hy, hw, hh] = board.hl.rect;
    expect(x).toBeLessThanOrEqual(hx);
    expect(y).toBeLessThanOrEqual(hy);
    expect(y + h).toBeGreaterThanOrEqual(hy + hh);
    expect(x + w).toBeGreaterThanOrEqual(hx + hw - 8);
    // 跟其他東西的點選圈（半徑 26）不重疊
    for (const o of scene.objects) {
      if (o === board || !(o.lines || o.door)) continue;
      const [cx, cy] = [o.x, o.y - hOf(o) / 2];
      const dx = Math.max(x - cx, 0, cx - (x + w));
      const dy = Math.max(y - cy, 0, cy - (y + h));
      expect(Math.hypot(dx, dy), o.id).toBeGreaterThanOrEqual(26);
    }
  });

  it('不管 pins.follow 把點選中心移到哪裡，點告示板上任何一點都選到告示板（含 T2 的 290、372、460）', () => {
    const [lo, hi] = board.pins.follow;
    const [x, y, w, h] = board.hitRect;
    for (const bx of [board.x, lo, hi, 300, 431 > hi ? hi : 431]) {
      live.x = bx;
      for (let px = x; px <= x + w; px += 3) {
        for (let py = y; py <= y + h; py += 3) {
          expect(pickObject([px, py], objs, 26, hOf)?.id, `告示板在 ${bx}，點 (${px}, ${py})`).toBe('board');
        }
      }
      for (const px of [290, 372, 460]) expect(pickObject([px, 66], objs, 26, hOf)?.id).toBe('board');
    }
  }, 30000); // PNG 高度記起來之後單跑不到 1 秒；留 30 秒的餘裕給高負載（預設 5 秒在整套一起跑時不夠）
});

describe('N8：小謊言走來走去也彼此隔開', () => {
  const WANDER = [[130, 190, 280, 86], [160, 292, 100, 22]];
  const minGap = (lies) => {
    let m = Infinity;
    for (let i = 0; i < lies.length; i++) for (let j = i + 1; j < lies.length; j++) m = Math.min(m, Math.hypot(lies[i].x - lies[j].x, lies[i].y - lies[j].y));
    return m;
  };

  it('apartPoint 挑得到離其他點 ≥ 間距的點', () => {
    const rng = R.seededRng(7);
    const spots = [];
    for (let i = 0; i < 4; i++) spots.push(R.apartPoint(WANDER, rng, spots, R.LIE_GAP, 60));
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) expect(Math.hypot(spots[i][0] - spots[j][0], spots[i][1] - spots[j][1])).toBeGreaterThanOrEqual(R.LIE_GAP);
    expect(R.LIE_GAP).toBeGreaterThanOrEqual(52);
  });

  for (const seed of [1, 2, 3, 11, 42]) {
    it(`四隻走 3 分鐘（含被嚇跑），點選中心一直 ≥ 52 px（seed ${seed}）`, () => {
      const rng = R.seededRng(seed);
      const spots = [];
      for (let i = 0; i < 4; i++) spots.push(R.apartPoint(WANDER, rng, spots, R.LIE_GAP, 60));
      const lies = spots.map(([x, y]) => {
        const [tx, ty] = R.apartPoint(WANDER, rng, spots);
        return { x, y, tx, ty, wait: rng() * 2, fleeing: false };
      });
      expect(minGap(lies)).toBeGreaterThanOrEqual(52);
      let worst = Infinity;
      const dt = 1 / 60;
      for (let f = 0; f < 60 * 180; f++) {
        if (f % 600 === 300) { // 每 10 秒嚇一隻
          const lie = lies[((f / 600) | 0) % 4];
          lie.fleeing = true;
          [lie.tx, lie.ty] = R.fleeTarget([lie.x, lie.y], [lie.x - 10, lie.y], 64, WANDER);
        }
        for (const lie of lies) R.wanderStep(lie, { dt, rng, rects: WANDER, reduced: false, others: lies.filter((l) => l !== lie) });
        worst = Math.min(worst, minGap(lies));
      }
      expect(worst).toBeGreaterThanOrEqual(52);
      // 還是會動（不是被擋到全部停住）
      expect(lies.some((l) => l.wait < 3)).toBe(true);
    });
  }

  it('點哪隻就選哪隻：隔開之後，點一隻的點選中心選到的就是牠', () => {
    const rng = R.seededRng(5);
    const spots = [];
    for (let i = 0; i < 4; i++) spots.push(R.apartPoint(WANDER, rng, spots, R.LIE_GAP, 60));
    const lies = spots.map(([x, y], i) => ({ id: `lie-${i}`, x, y, sprite: 'lie-blob', lines: ['x'] }));
    for (const lie of lies) expect(pickObject([lie.x, lie.y - 16], lies, 26, () => 32)?.id).toBe(lie.id);
  });
});

describe('N7：同一個位置連續冒的浮字不疊在一起', () => {
  it('第二句疊在第一句的上方，之後一起往上飄、間距不變', () => {
    const first = { x: 320, y: 262, at: 1000 };
    const y2 = stackFloatY([first], 320, 262, 1250);
    const firstNow = first.y - (250 / FLOAT_MS) * FLOAT_RISE;
    expect(firstNow - y2).toBeGreaterThanOrEqual(FLOAT_GAP);
    // 別的位置、已經消失的不影響
    expect(stackFloatY([first], 500, 262, 1250)).toBe(262);
    expect(stackFloatY([first], 320, 262, 1000 + FLOAT_MS + 1)).toBe(262);
    // 一直狂點也最多往上疊三行
    const many = [first, { x: 320, y: y2, at: 1250 }];
    expect(stackFloatY(many, 320, 262, 1300)).toBeGreaterThanOrEqual(262 - 3 * FLOAT_GAP);
  });
});

describe('N10：出生點不站在物件標籤上、在可走格、不擋門', () => {
  // 標籤的位置照 render.js（物件 (x + dx, y + 2 + dy)，高 11）；寬度用中英文較寬的估算（中文 8 px、英數 5 px）
  const width = (t) => [...t].reduce((s, c) => s + (/[⺀-￯]/.test(c) ? 8 : 5), 0) + 4;
  const labelBoxes = (scene) => scene.objects.filter((o) => o.label).flatMap((o) => [zh, en].map((i18n) => {
    const w = width(i18n.t(o.label));
    const [dx, dy] = o.labelOffset ?? [0, 0];
    return { id: o.id, x: o.x + dx - w / 2, y: o.y + 2 + dy, w, h: 11 };
  }));
  const inWalk = (p, scene) => {
    const rects = Array.isArray(scene.walk[0]) ? scene.walk : [scene.walk];
    return rects.some(([x, y, w, h]) => p[0] >= x && p[0] <= x + w && p[1] >= y && p[1] <= y + h);
  };
  const points = [
    ['lobby', content.start.at],
    ['lobby', content.scenes.services.objects.find((o) => o.door?.to === 'lobby').door.at],
    ['services', content.scenes.lobby.objects.find((o) => o.door?.to === 'services').door.at],
    ['services', content.scenes.services.entry],
    ['services', content.scenes.cache.objects.find((o) => o.door?.to === 'services').door.at],
    ['defend', content.scenes.causes.objects.find((o) => o.door?.to === 'defend').door.at],
    ['defend', content.scenes.plaza.objects.find((o) => o.door?.to === 'defend').door.at],
    ['defend', content.scenes.defend.entry],
    ['devroom', content.scenes.devroom.entry],
  ];
  for (const [id, p] of points) {
    it(`${id} ${JSON.stringify(p)}`, () => {
      const scene = content.scenes[id];
      expect(inWalk(p, scene)).toBe(true);
      const body = { x: p[0] - 15, y: p[1] - 52, w: 30, h: 53 }; // 角色＋頭上名牌
      for (const b of labelBoxes(scene)) {
        const hit = body.x < b.x + b.w && b.x < body.x + body.w && body.y < b.y + b.h && b.y < body.y + body.h;
        expect(hit, `蓋到 ${b.id} 的標籤`).toBe(false);
      }
      for (const o of scene.objects) {
        expect(Math.hypot(p[0] - o.x, p[1] - o.y), `站在 ${o.id} 上`).toBeGreaterThanOrEqual(o.door ? 30 : 22);
        // 角色的身體（24 × 30）也不疊在物件的圖上（不會一進場就躲在告示牌後面）
        const m = manifest[o.sprite];
        if (!m || String(o.sprite).startsWith('dr-hit')) continue;
        const bytes = readFileSync(new URL(`../../public/assets/${typeof m === 'string' ? m : m.file}`, import.meta.url));
        let [w, h] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
        if (typeof m === 'object' && m.frames) w /= m.frames;
        if (typeof m === 'object' && m.frameW) w = m.frameW;
        if (typeof m === 'object' && m.frameH) h = m.frameH;
        const box = { x: o.x - w / 2, y: o.y - h, w, h };
        const me = { x: p[0] - 12, y: p[1] - 30, w: 24, h: 30 };
        const hit = me.x < box.x + box.w && box.x < me.x + me.w && me.y < box.y + box.h && box.y < me.y + me.h;
        expect(hit, `站在 ${o.id} 的圖上`).toBe(false);
      }
    });
  }
});

describe('N9：柱子面板、證據卡面板只有底下一個出口', async () => {
  // 很小的假 DOM：只做 sheet.js 用得到的部分
  class El {
    constructor(tag = 'div') { this.tagName = tag.toUpperCase(); this.id = ''; this.className = ''; this.hidden = false; this.children = []; this.parentNode = null; this.dataset = {}; this.listeners = {}; this._t = ''; this.scrollTop = 0; }
    get textContent() { return this._t + this.children.map((c) => c.textContent).join(''); }
    set textContent(v) { this.children = []; this._t = String(v); }
    get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === doc.body; }
    append(...nodes) { for (const n of nodes) { n.parentNode = this; this.children.push(n); } }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    setAttribute() {}
    addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
    click() { for (const fn of this.listeners.click ?? []) fn({ target: this }); }
    focus() { doc.activeElement = this; }
    blur() {}
    contains(node) { for (let n = node; n; n = n.parentNode) if (n === this) return true; return false; }
    closest() { return null; }
    matches() { return false; }
  }
  const doc = {
    body: new El('body'), activeElement: null, createElement: (tag) => new El(tag),
    getElementById(id) { const walk = (n) => (n.id === id ? n : n.children.map(walk).find(Boolean) ?? null); return walk(doc.body); },
  };
  const mk = (parent, tag, id) => { const n = new El(tag); n.id = id; parent.append(n); return n; };
  const saved = globalThis.document;
  globalThis.document = /** @type {any} */ (doc);
  const sheetEl = mk(doc.body, 'div', 'sheet');
  for (const [tag, id] of [['h2', 'sheet-title'], ['button', 'sheet-close'], ['div', 'sheet-tabs'], ['div', 'sheet-body'], ['footer', 'sheet-foot']]) mk(sheetEl, tag, id);
  const { createSheet } = await import('../../public/js/ui/sheet.js');
  const $ = (id) => doc.getElementById(id);

  it('柱子（一顆按鈕）：右上關閉藏起來、焦點在「知道了」、Esc（dismiss）＝按它', () => {
    globalThis.document = /** @type {any} */ (doc);
    const sheet = createSheet(zh, content);
    let after = 0;
    sheet.showPanel({ kind: 'pillar', title: '柱子', nodes: [], buttons: [{ label: zh.t('plaza.pillar.ok'), onClick: () => { after += 1; } }] });
    expect($('sheet-close').hidden).toBe(true);
    expect($('sheet-foot').children).toHaveLength(1);
    expect(doc.activeElement).toBe($('sheet-foot').children[0]);
    sheet.dismiss();
    expect(sheet.isOpen).toBe(false);
    expect(after).toBe(1);
    // 沒有底下按鈕的面板右上關閉照舊（FX26：有底下按鈕的一律藏，見 sheet-exit.test.js）
    sheet.showPanel({ kind: 'settings', title: '設定', nodes: [] });
    expect($('sheet-close').hidden).toBe(false);
    sheet.close();
  });

  it('證據卡（showCards）：右上關閉藏起來、焦點在「收進背包」、Esc 收下一張', () => {
    globalThis.document = /** @type {any} */ (doc);
    const sheet = createSheet(zh, content);
    const ids = Object.keys(content.cards).slice(0, 2);
    let done = false;
    sheet.showCards(ids, () => { done = true; });
    expect($('sheet-close').hidden).toBe(true);
    expect($('sheet-foot').children.map((b) => b.textContent)).toEqual([zh.t('ui.takeCard')]);
    expect(doc.activeElement).toBe($('sheet-foot').children[0]);
    sheet.dismiss();
    expect($('sheet-close').hidden).toBe(true); // 第二張也一樣
    sheet.dismiss();
    expect(done).toBe(true);
    globalThis.document = saved;
  });

  it('山頂神域調查柱子時，柱子面板只有「知道了」一顆按鈕（✕ 由 sheet 依按鈕自動藏）', () => {
    globalThis.document = /** @type {any} */ (doc);
    const pillar = content.scenes.sanctum.objects.find((o) => o.zt);
    const shown = [];
    const ctx = {
      t: zh.t, content, game: { inspected: new Set(), cards: Object.keys(content.cards), sceneId: 'sanctum' },
      replaying: () => false, markInspected() {}, featureData: () => undefined, setFeatureData() {},
      sheet: { showPanel: (opts) => shown.push(opts) },
    };
    expect(plaza.onInteract(/** @type {any} */ (ctx), pillar, { now: 0 })).toBe(true);
    expect(shown).toHaveLength(1);
    expect(shown[0].kind).toBe('pillar');
    expect(shown[0].buttons).toHaveLength(1);
    expect(shown[0].single).toBeUndefined();
    globalThis.document = saved;
  });
});

describe('N4：英文路徑沒有寫死的全形標點', () => {
  it('lies、devroom、eggs、plaza、defense、music、intro 的組字用 i18n，英文是半形', () => {
    expect(en.t('lies.head', { kind: 'Lie', taste: 'sweet' })).toBe('Lie (sweet)');
    expect(en.t('lies.headClaim', { head: 'Lie (sweet)', claim: 'x' })).toBe('Lie (sweet): "x"');
    expect(en.t('devroom.room.drawnCount', { n: 3, total: 15 })).toBe("Papers you've drawn (3 / 15)");
    expect(en.t('eggs.sep')).toBe(', ');
    expect(en.t('plaza.credits.track', { name: 'A', license: 'CC BY 4.0' })).toBe('A (CC BY 4.0)');
    expect(en.t('defense.mineRow', { name: 'A', verdict: 'B' })).toBe('A: B');
    expect(en.t('music.rowLabel', { kind: 'Music', action: 'Mute' })).toBe('Music: Mute');
    expect(en.t('intro.spoken', { title: 'T', subtitle: 'S', start: 'GO' })).toBe('T: S. GO');
    for (const key of ['lies.head', 'lies.headClaim', 'devroom.room.drawnCount', 'plaza.credits.track', 'defense.mineRow', 'music.rowLabel', 'intro.spoken']) {
      expect(en.t(key), key).not.toMatch(/[（）「」、：。]/);
      expect(zh.t(key), key).not.toBe(key);
    }
  });
});
