// 關卡手感修正（使用者 12/9 試玩回饋第 6、9、11、17、18、19、20、21 項）。
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { createReplay, HIT_COOLDOWN_MS, replayAct, replayTick, revealOne, seededRng } from '../../public/js/game/replay.js';
import { AVOID_DY, FOCUS_ARROW_SPAN, NUMBER_DY } from '../../public/js/game/features/causes.js';
import defenseFeature, { buildWall, WALL_PLATE_BOTTOM_DY, wallRatio } from '../../public/js/game/features/defense.js';
import { lookup } from '../../public/js/engine/i18n.js';
import { inWalk } from '../../public/js/engine/world.js';

import { content, dicts } from '../helpers/content.js';

const def = (room) => content.scenes[room].replay;
const inRect = ([x, y], [rx, ry, rw, rh]) => x >= rx && x <= rx + rw && y >= ry && y <= ry + rh;

/**
 * 各關「最少要點幾下」與「一般會點幾下」。
 * - hp（使用者的服務）：一般＝先打開提示門檻數量的沒用服務，再打 NextChat；最少＝第一下就找到 NextChat
 * - search（內部管理、共享叢集）：先翻滿 gate 份，再翻有用的那份；沒有捷徑
 * - lottery（路由快取）：第 winAt 把才中，取最多的那個
 * @param {string} room
 */
function clicksFor(room) {
  const d = def(room);
  if (d.kind === 'hp') {
    const target = d.objects.find((o) => o.target);
    const decoys = d.objects.filter((o) => Number.isFinite(o.hp) && !o.target);
    const typical = decoys.slice(0, d.hintAfter ?? 2).reduce((n, o) => n + o.hp, 0) + target.hp;
    return { min: target.hp, typical };
  }
  if (d.kind === 'search' && d.filter) {
    // Task FX20：每個點一下看私有網路，連得到的再點到 clicks 下；照隨機順序查，期望值四捨五入
    const n = d.objects.length;
    const netDecoys = d.objects.filter((o) => o.net && !o.target).length;
    return { min: d.clicks, typical: Math.round((n + 1) / 2 + (netDecoys / 2) * (d.clicks - 1) + (d.clicks - 1)) };
  }
  if (d.kind === 'search') {
    const n = d.gate * d.clicks + d.clicks;
    return { min: n, typical: n };
  }
  if (d.kind === 'lottery') return { min: d.winAt[0], typical: d.winAt[1] };
  return null;
}

describe('第 6、9 項：各關點擊數', () => {
  it('改後：內部管理 15 下，共享叢集一般 10 下（Task FX20 改成兩個條件），路由快取最多 13 下', () => {
    expect(clicksFor('mgmt')).toEqual({ min: 15, typical: 15 });
    expect(clicksFor('cluster')).toEqual({ min: 3, typical: 10 });
    expect(clicksFor('cache')).toEqual({ min: 11, typical: 13 });
  });

  it('使用者的服務只比其他關多一點（N+2～N+3），NextChat 的血也只比其他服務多一點', () => {
    const others = Math.max(...['cache', 'mgmt', 'cluster'].map((room) => clicksFor(room).typical));
    const services = clicksFor('services');
    expect(services.typical - others).toBeGreaterThanOrEqual(2);
    expect(services.typical - others).toBeLessThanOrEqual(3);
    const d = def('services');
    const target = d.objects.find((o) => o.target);
    const decoys = d.objects.filter((o) => Number.isFinite(o.hp) && !o.target);
    for (const decoy of decoys) {
      expect(target.hp).toBeGreaterThan(decoy.hp);
      expect(target.hp - decoy.hp).toBeLessThanOrEqual(3);
    }
  });

  it('實際照規則打一遍：打開兩個沒用的服務再打 NextChat，總共 18 下', () => {
    const state = createReplay(def('services'), { now: 0, rng: seededRng(11) });
    const decoys = state.objects.filter((o) => o.hp && !o.target).slice(0, 2);
    const target = state.objects.find((o) => o.target);
    let t = 0;
    let clicks = 0;
    for (const obj of [...decoys, target]) {
      while (!obj.cleared) { replayAct(state, obj.id, t); t += HIT_COOLDOWN_MS; clicks += 1; }
    }
    expect(state.status).toBe('won');
    expect(clicks).toBe(18);
  });

  it('說明文字的次數跟設定一致（中英文）', () => {
    const zhNum = { 3: '三', 4: '四' };
    const enNum = { 3: 'three', 4: 'four' };
    for (const room of ['mgmt']) { // 共享叢集的說明在 test/pacing.test.js 檢查（Task FX20）
      const { clicks, gate } = def(room);
      const zh = lookup(dicts['zh-TW'], `replay.${room}.intro2`);
      const en = lookup(dicts.en, `replay.${room}.intro2`);
      expect(zh, room).toContain(`點${zhNum[clicks]}下`);
      expect(zh, room).toContain(`${zhNum[gate]}`);
      expect(en.toLowerCase(), room).toMatch(new RegExp(`${enNum[clicks]} (taps|times)`));
      expect(en.toLowerCase(), room).toContain(enNum[gate]);
      expect(zh).not.toContain('多點幾下');
    }
  });
});

describe('第 11 項：共享叢集查完的服務換成隨機的常見服務名', () => {
  const pool = def('cluster').reveal;

  it('名字與教學句中英文都有；名字夠沒用的服務每個都分到一個', () => {
    const decoys = def('cluster').objects.filter((o) => !o.target);
    expect(pool.length).toBeGreaterThanOrEqual(decoys.length);
    expect(new Set(pool.map((r) => r.label)).size).toBe(pool.length);
    for (const r of pool) {
      for (const lang of ['zh-TW', 'en']) {
        expect(lookup(dicts[lang], r.label), `${lang} ${r.label}`).toBeTypeOf('string');
        expect(lookup(dicts[lang], r.toast), `${lang} ${r.toast}`).toBeTypeOf('string');
      }
      // 教學句以服務名開頭（玩家知道在說哪一個）
      expect(lookup(dicts['zh-TW'], r.toast).startsWith(lookup(dicts['zh-TW'], r.label))).toBe(true);
      expect(lookup(dicts.en, r.toast).startsWith(lookup(dicts.en, r.label))).toBe(true);
    }
  });

  it('全部查完：每個沒用的服務換上不重複的名字、跳一句教學；有用的那個照舊是「清理服務的定時任務」', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const state = createReplay(def('cluster'), { now: 0, rng: seededRng(seed) });
      const decoys = state.objects.filter((o) => !o.target);
      const target = state.objects.find((o) => o.target);
      let t = 0;
      const toasts = [];
      for (const obj of decoys) {
        while (!obj.done) {
          toasts.push(...replayAct(state, obj.id, t).filter((ev) => ev.type === 'toast').map((ev) => ev.key));
          t += HIT_COOLDOWN_MS;
        }
      }
      const labels = decoys.map((o) => o.clearedLabel);
      for (const obj of decoys) expect([obj.cleared, obj.label]).toEqual([true, 'replay.cluster.job']);
      expect(new Set(labels).size).toBe(decoys.length);
      for (const label of labels) expect(pool.map((r) => r.label)).toContain(label);
      for (const obj of decoys) expect(toasts).toContain(pool.find((r) => r.label === obj.clearedLabel).toast);
      expect(target.label).toBe('replay.cluster.job');
      while (state.status === 'playing') { replayAct(state, target.id, t); t += HIT_COOLDOWN_MS; }
      expect(target.clearedLabel).toBe('replay.cluster.found');
    }
  });

  it('不同場次抽到的順序不一樣；名字抽完就不再換', () => {
    const firstPick = (seed) => {
      const state = createReplay(def('cluster'), { now: 0, rng: seededRng(seed) });
      return revealOne(state, state.objects[0])?.label;
    };
    expect(new Set([1, 2, 3, 4, 5, 6, 7, 8].map(firstPick)).size).toBeGreaterThan(1);
    const state = createReplay({ ...def('cluster'), reveal: pool.slice(0, 1) }, { now: 0, rng: seededRng(1) });
    expect(revealOne(state, state.objects[0])?.label).toBe(pool[0].label);
    const second = state.objects[1];
    expect(revealOne(state, second)).toBeNull();
    expect(second.clearedLabel).toBeUndefined();
    expect(second.cleared).toBeUndefined();
  });

  it('沒有 reveal 的關（內部管理）不換名字', () => {
    const state = createReplay(def('mgmt'), { now: 0, rng: seededRng(1) });
    expect(revealOne(state, state.objects[0])).toBeNull();
  });
});

describe('第 17 項：平台資料庫的下載區對齊背景上的圓台', () => {
  // 背景 room-platformdb.png 的圓台（量像素）：頂面 x 276..364、y 194..245，側邊到 y 255
  const DISC = { cx: 320, cy: 220, bottom: 255 };
  const zone = def('platformdb').zone;
  const scene = content.scenes.platformdb;

  it('台子中央在範圍內、走得到；台子下方一格（16 px）之外不在範圍內', () => {
    expect(inRect([DISC.cx, DISC.cy], zone)).toBe(true);
    expect(inWalk([DISC.cx, DISC.cy], scene)).toBe(true);
    expect(inRect([DISC.cx, DISC.bottom + 16], zone)).toBe(false);
    expect(inRect([DISC.cx, DISC.bottom + 1], zone)).toBe(false);
    expect(zone[0]).toBeGreaterThanOrEqual(276);
    expect(zone[0] + zone[2]).toBeLessThanOrEqual(364);
    expect(zone[1]).toBeGreaterThanOrEqual(194);
  });

  it('站在台子中央會下載，站在台子下方不會', () => {
    const on = createReplay(def('platformdb'), { now: 0 });
    replayTick(on, 0, [DISC.cx, DISC.cy]);
    replayTick(on, 1000, [DISC.cx, DISC.cy]);
    expect(on.progress).toBeGreaterThan(0);
    const below = createReplay(def('platformdb'), { now: 0 });
    replayTick(below, 0, [DISC.cx, DISC.bottom + 16]);
    replayTick(below, 1000, [DISC.cx, DISC.bottom + 16]);
    expect(below.progress).toBe(0);
  });

  it('整塊頂面（含上半部）都走得到', () => {
    for (const p of [[300, 204], [340, 204], [290, 236], [350, 236]]) expect(inWalk(p, scene), String(p)).toBe(true);
  });
});

describe('第 18 項：影響與根因的編號不跟面對時的箭頭疊在一起', () => {
  // 字牌高度：字 7 px＋上下各 1.5 px，一半約 5 px（世界像素）
  const span = (dy) => [dy - 5, dy + 5];
  const overlap = ([a0, a1], [b0, b1]) => a0 < b1 && b0 < a1;

  it('編號在台座正面，「可以避免」在箭頭上面，三者都不重疊', () => {
    expect(overlap(span(NUMBER_DY), FOCUS_ARROW_SPAN)).toBe(false);
    expect(overlap(span(AVOID_DY), FOCUS_ARROW_SPAN)).toBe(false);
    expect(overlap(span(NUMBER_DY), span(AVOID_DY))).toBe(false);
    // 台座圖看得到的部分是 y−41..y−8，編號整塊在裡面
    expect(span(NUMBER_DY)[0]).toBeGreaterThanOrEqual(-41);
    expect(span(NUMBER_DY)[1]).toBeLessThanOrEqual(-8);
  });
});

/** 假的 ctx（defense 模組用得到的部分）。 */
function fakeDefenseCtx() {
  let saveData = { v: 1, ext: {} };
  const game = { sceneId: 'defend', scene: content.scenes.defend, cards: [], inspected: new Set(), visual: { particles: [] } };
  game.doorOpen = () => false;
  const ctx = {
    content, game, visible: [],
    t: (key, vars) => (vars ? `${key} ${JSON.stringify(vars)}` : key),
    reduced: () => true,
    replaying: () => false,
    featureData: (id) => saveData.ext?.[id],
    setFeatureData: (id, value) => { saveData = { ...saveData, ext: { ...saveData.ext, [id]: value } }; },
    refreshObjects: () => { ctx.visible = defenseFeature.objects(ctx, [...game.scene.objects]); },
    addFloat: () => {}, showToast: () => {}, showBanner: () => {}, say: () => {}, markInspected: () => {},
  };
  ctx.refreshObjects();
  return ctx;
}

describe('第 19 項：沒蓋完的牆的進度', () => {
  it('牆不再當成重播物件（render.js 不會另外畫一條血條），每面牆只帶自己的磚數', () => {
    const ctx = fakeDefenseCtx();
    buildWall(ctx, ctx.visible.find((o) => o.unfinished === 'wall-98'));
    const walls = ctx.visible.filter((o) => o.unfinished);
    expect(walls.map((o) => [o.unfinished, o.hp, o.maxHp])).toEqual([
      ['wall-98', 98 + content.defense.brick, 200], ['wall-83', 83, 200], ['wall-147', 147, 200],
    ]);
    for (const wall of walls) {
      expect(wall.act).toBeUndefined();
      expect(wall.target).toBeUndefined();
    }
  });

  it('進度比例夾在 0..1；壞掉的值當 0', () => {
    expect(wallRatio(98, 200)).toBeCloseTo(0.49);
    expect(wallRatio(250, 200)).toBe(1);
    expect(wallRatio(-5, 200)).toBe(0);
    expect(wallRatio(Number.NaN, 200)).toBe(0);
    expect(wallRatio(10, 0)).toBe(0);
  });

  it('磚數牌整塊在面對時的箭頭上面', () => {
    expect(WALL_PLATE_BOTTOM_DY).toBeLessThan(FOCUS_ARROW_SPAN[0]);
  });
});

describe('第 20 項：換你防守的資料庫入口有一張圖', () => {
  it('三條路線的終點旁邊有伺服器櫃（rack），在畫面內、調查得到', () => {
    const scene = content.scenes.defend;
    const db = scene.objects.find((o) => o.id === 'db-entry');
    expect(db.sprite).toBe('rack');
    expect(content.manifest?.rack ?? readManifest().rack).toBeTruthy();
    const ends = content.defense.lanes.map((lane) => lane.path.at(-1));
    for (const [x, y] of ends) expect(Math.hypot(db.x - x, db.y - y)).toBeLessThanOrEqual(24);
    expect(db.x + 29 / 2).toBeLessThanOrEqual(640);
    for (const lang of ['zh-TW', 'en']) {
      expect(lookup(dicts[lang], db.focusLabel)).toBeTypeOf('string');
      expect(lookup(dicts[lang], db.lines[0])).toBeTypeOf('string');
    }
  });
});

function readManifest() {
  return JSON.parse(readFileSync(new URL('../../public/assets/manifest.json', import.meta.url), 'utf8'));
}

/** 最小的 PNG 解碼（8 位元、RGB／RGBA、不交錯），只給這個測試讀背景像素用。 */
function decodePng(buf) {
  let pos = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      channels = { 2: 3, 6: 4 }[data[9]];
      if (data[8] !== 8 || !channels || data[12] !== 0) throw new Error('unsupported png');
    } else if (type === 'IDAT') idat.push(data);
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= channels ? out[y * stride + x - channels] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= channels && y > 0 ? out[(y - 1) * stride + x - channels] : 0;
      let pred = 0;
      if (filter === 1) pred = a;
      else if (filter === 2) pred = b;
      else if (filter === 3) pred = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[y * stride + x] = (v + pred) & 0xff;
    }
  }
  return { width, height, px: (x, y) => [...out.subarray((y * width + x) * channels, (y * width + x) * channels + 3)] };
}

describe('第 21 項：換你防守背景上的藥水瓶底有外框（不再是被遮罩切平的一條）', () => {
  const img = decodePng(readFileSync(new URL('../../public/assets/rooms/room-defend.png', import.meta.url)));
  const dark = ([r, g, b]) => r + g + b < 40;
  const orange = ([r, g, b]) => r > 150 && g > 50 && b < 80;

  it('瓶身最下面一排（y 148）是深色外框，外框底下沒有橘色', () => {
    expect([img.width, img.height]).toEqual([640, 360]);
    for (let x = 541; x <= 554; x++) expect(dark(img.px(x, 148)), `x ${x}`).toBe(true);
    for (let x = 536; x <= 559; x++) {
      expect(orange(img.px(x, 148)), `x ${x}`).toBe(false);
      expect(orange(img.px(x, 149)), `x ${x}`).toBe(false);
    }
  });

  it('瓶底兩角往內收（圓的），不是直角', () => {
    expect(dark(img.px(539, 147))).toBe(false);
    expect(dark(img.px(556, 147))).toBe(false);
    expect(dark(img.px(540, 147))).toBe(true);
    expect(dark(img.px(555, 147))).toBe(true);
  });
});
