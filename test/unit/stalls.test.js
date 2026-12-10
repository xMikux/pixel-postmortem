// Task FX8：大廳的 Zeabur 介紹、祭典廣場的攤位、小玩具的表現（toys.js、actions.js 的 playToy、features/stalls.js）。
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { content, dicts, readJson } from '../helpers/content.js';
import { lookup } from '../../public/js/engine/i18n.js';
import { createActions } from '../../public/js/game/actions.js';
import { isToy, nextToyLine, toyRandom, toyReady, toySpec, TOY_COOLDOWN_MS } from '../../public/js/game/toys.js';
import stalls, { collectLine, flyPoint, heldNow, isStallToy, loadStalls, setPrizeRandom, toyOutcome, HOLD_MS } from '../../public/js/game/features/stalls.js';
import { heightOf } from '../helpers/spacing.js';
import features from '../../public/js/game/features/index.js';
import { sortFeatures } from '../../public/js/game/registry.js';
import { sceneEggObjects } from '../../public/js/game/features/eggs.js';
import { snackObject } from '../../public/js/game/lies.js';
import { blockers, canStand, isInteractable, nearestInteractable, pickObject, walkRects } from '../../public/js/engine/world.js';

const LANGS = ['zh-TW', 'en'];
const manifest = readJson('assets/manifest.json');
const lobby = content.scenes.lobby;
const plaza = content.scenes.plaza;
const byId = (scene, id) => scene.objects.find((o) => o.id === id);

/** 這個 Task 放進大廳、廣場（或搬動）的物件。 */
const MINE = {
  lobby: ['sign-zeabur', 'sign-cloud', 'sign-container', 'sign-env', 'terminal', 'guide', 'lobby-chest', 'lobby-cloud', 'gacha', 'roomba'],
  plaza: ['stall-goldfish', 'stall-shoot', 'stall-omikuji',
    'taiko', 'wishpond', 'festival-vending', 'festival-bot', 'festival-chest', 'festival-admin', 'festival-cloud'],
};

describe('小玩具的規則（toys.js）', () => {
  it('有話可說、標了 toy 或 cycle 的才是小玩具', () => {
    expect(isToy({ lines: ['a'], toy: {} })).toBe(true);
    expect(isToy({ lines: ['a'], cycle: true })).toBe(true);
    expect(isToy({ lines: ['a'] })).toBe(false);
    expect(isToy({ lines: [], toy: {} })).toBe(false);
    expect(isToy(null)).toBe(false);
  });

  it('預設表情是 note；舊的 cycle 物件照順序說，toy 預設隨機', () => {
    expect(toySpec({ cycle: true })).toEqual({ emote: 'note' });
    expect(toySpec({ toy: { emote: 'star', fx: 'stars' } })).toEqual({ emote: 'star', fx: 'stars' });
    expect(toyRandom({ cycle: true, lines: ['a'] })).toBe(false);
    expect(toyRandom({ toy: {}, lines: ['a'] })).toBe(true);
    expect(toyRandom({ toy: { order: 'cycle' }, lines: ['a'] })).toBe(false);
  });

  it('冷卻 1.5 秒', () => {
    expect(TOY_COOLDOWN_MS).toBe(1500);
    expect(toyReady(-Infinity, 0)).toBe(true);
    expect(toyReady(1000, 2499)).toBe(false);
    expect(toyReady(1000, 2500)).toBe(true);
  });

  it('照順序：一句一句輪；隨機：不會連續說同一句，每句都抽得到', () => {
    expect([-1, 0, 1, 2, 3].map((p) => nextToyLine(4, p))).toEqual([0, 1, 2, 3, 0]);
    expect(nextToyLine(1, 0, { random: true })).toBe(0);
    const seen = new Set();
    let prev = -1;
    for (let i = 0; i < 200; i++) {
      const next = nextToyLine(5, prev, { random: true, rand: () => (i * 0.37) % 1 });
      expect(next).not.toBe(prev);
      expect(next).toBeGreaterThanOrEqual(0);
      expect(next).toBeLessThan(5);
      seen.add(next);
      prev = next;
    }
    expect(seen.size).toBe(5);
    expect(nextToyLine(4, -1, { random: true, rand: () => 0.999999 })).toBe(3);
    expect(nextToyLine(4, 3, { random: true, rand: () => 0.999999 })).toBe(2);
  });
});

describe('actions.js 的 playToy：冒字＋表情、不開對話框', () => {
  function setup() {
    const floats = [];
    const dialog = { open: false, show: vi.fn() };
    const ctx = {
      content,
      t: (key) => `T:${key}`,
      game: { sceneId: 'lobby', scene: lobby, inspected: new Set(), player: { pos: [300, 280] }, visual: { actions: new Map() } },
      sheet: { isOpen: false },
      dialog,
      busy: false,
      features: { claim: () => false, emit: () => false },
      persist: vi.fn(),
      addFloat: (x, y, text) => floats.push({ x, y, text }),
    };
    Object.assign(ctx, createActions(ctx));
    return { ctx, floats, dialog };
  }

  it('調查小玩具：浮字一句、角色做 toy 動作帶表情，不開對話框、記下調查過', () => {
    const { ctx, floats, dialog } = setup();
    const gacha = { ...byId(lobby, 'gacha') };
    ctx.interact(gacha);
    expect(dialog.show).not.toHaveBeenCalled();
    expect(floats).toHaveLength(1);
    expect(floats[0]).toMatchObject({ x: gacha.x, y: gacha.y });
    expect(gacha.lines.map((k) => `T:${k}`)).toContain(floats[0].text);
    expect(ctx.game.visual.actions.get('player')).toMatchObject({ action: 'toy', object: 'gacha' });
    expect(ctx.game.player.actObj.toy).toMatchObject({ emote: 'star', fx: 'stars' });
    expect(ctx.game.inspected.has('lobby/gacha')).toBe(true);
  });

  it('1.5 秒內再點不理，之後換一句', () => {
    const { ctx } = setup();
    const roomba = { ...byId(lobby, 'roomba') };
    expect(ctx.playToy(roomba, 1000)).not.toBeNull();
    expect(ctx.playToy(roomba, 2000)).toBeNull();
    expect(ctx.playToy(roomba, 2600)).not.toBeNull();
    const gacha = { ...byId(lobby, 'gacha') };
    const a = ctx.playToy(gacha, 10000);
    const b = ctx.playToy(gacha, 12000);
    expect(b.index).not.toBe(a.index);
  });

  it('舊的 cycle 物件（別的場景的小玩具）也改成冒字，照順序說', () => {
    const { ctx, floats, dialog } = setup();
    const obj = { id: 'gong', x: 10, y: 20, label: 'x', lines: ['a', 'b', 'c'], cycle: true };
    ctx.playToy(obj, 0);
    ctx.playToy(obj, 2000);
    ctx.playToy(obj, 4000);
    ctx.playToy(obj, 6000);
    expect(floats.map((f) => f.text)).toEqual(['T:a', 'T:b', 'T:c', 'T:a']);
    expect(ctx.game.player.actObj.toy).toEqual({ emote: 'note' });
    expect(dialog.show).not.toHaveBeenCalled();
  });

  it('一般物件（告示牌、導覽員）照舊開對話框', () => {
    const { ctx, floats, dialog } = setup();
    ctx.interact(byId(lobby, 'sign-zeabur'));
    expect(dialog.show).toHaveBeenCalledTimes(1);
    expect(floats).toHaveLength(0);
  });
});

describe('features/stalls.js 的規則', () => {
  it('撈金魚：只有撈到的那兩句才從獎池抽（Task FX12）；販賣機給罐子；補給箱播掀蓋；抽籤收集', () => {
    const fish = byId(plaza, 'stall-goldfish');
    expect(toyOutcome(fish, 0).prize).toBe('goldfish');
    expect(toyOutcome(fish, 3).prize).toBe('goldfish');
    expect(toyOutcome(fish, 1).prize).toBeNull();
    expect(toyOutcome(fish, 0).item).toBeNull();
    expect(toyOutcome(byId(plaza, 'festival-vending'), 0).hat).toBe('hat-can');
    expect(toyOutcome(byId(lobby, 'lobby-chest'), 0).anim).toBe('chest-peek');
    expect(toyOutcome(byId(plaza, 'stall-omikuji'), 2).prize).toBe('omikuji'); // Task FX15：抽籤改成獎池
    expect(toyOutcome(byId(lobby, 'gacha'), 3).prize).toBeNull(); // 扭蛋卡住那句沒有獎品
    expect(isStallToy(fish)).toBe(true);
    expect(isStallToy(byId(plaza, 'taiko'))).toBe(false); // 只冒字的交給核心
    expect(isStallToy(byId(lobby, 'guide'))).toBe(false);
  });

  it('收集：重複的不算，第五種剛好收齊', () => {
    expect(collectLine([], 2, 5)).toEqual({ list: [2], fresh: true, complete: false });
    expect(collectLine([2], 2, 5)).toEqual({ list: [2], fresh: false, complete: false });
    expect(collectLine([0, 1, 3, 4], 2, 5)).toEqual({ list: [0, 1, 2, 3, 4], fresh: true, complete: true });
    expect(collectLine([0, 1, 2, 3, 4], 2, 5).complete).toBe(false);
    expect(collectLine(['x', 9, 1], 0, 5).list).toEqual([0, 1]);
  });

  it('頭上的東西：飛到之前、過期之後都沒有', () => {
    const hold = { sprite: 'item-goldfish', from: 100, until: 100 + HOLD_MS, sink: -1, held: true };
    expect(heldNow(hold, 99)).toBeNull();
    expect(heldNow(hold, 100)).toEqual({ sprite: 'item-goldfish', sink: -1, held: true });
    expect(heldNow(hold, 100 + HOLD_MS)).toBeNull();
    expect(heldNow(null, 0)).toBeNull();
  });

  it('飛行路線：從攤位到頭上，中間比較高', () => {
    expect(flyPoint([0, 100], [100, 0], 0, 10)).toMatchObject({ x: 0, y: 100 });
    const mid = flyPoint([0, 100], [100, 100], 0.5, 10);
    expect(mid.x).toBe(50);
    expect(mid.y).toBeLessThan(100);
    expect(flyPoint([0, 0], [1, 1], 1, 10)).toBeNull();
  });

  it('存檔：壞掉的欄位用預設值', () => {
    expect(loadStalls(undefined)).toEqual({ collected: {}, prizes: {} });
    expect(loadStalls({ collected: { omikuji: [0, 'x', 2] } })).toEqual({ collected: { omikuji: [0, 2] }, prizes: {} });
    expect(loadStalls({ collected: 'bad' })).toEqual({ collected: {}, prizes: {} });
  });
});

describe('features/stalls.js 的掛鉤', () => {
  function fakeCtx() {
    let stored = { ext: {} };
    const toasts = [];
    const ctx = {
      content,
      t: (key) => key,
      game: { sceneId: 'plaza', scene: plaza, player: { pos: [300, 300] } },
      replaying: () => false,
      featureData: (id) => stored.ext[id],
      setFeatureData: (id, value) => { stored = { ...stored, ext: { ...stored.ext, [id]: value } }; },
      persist: vi.fn(),
      showToast: (text) => toasts.push(text),
      playToy: vi.fn(),
    };
    return { ctx, toasts, stored: () => stored };
  }

  it('在清單裡，排在 eggs 後面（頭上的東西蓋得過道具）', () => {
    const ids = sortFeatures(features).map((f) => f.id); // 實際的呼叫順序（模組宣告的 order，Task RF4）
    expect(ids).toContain('stalls');
    expect(ids.indexOf('stalls')).toBeGreaterThan(ids.indexOf('eggs'));
  });

  it('撈到金魚：接手、之後頭上舉著金魚；冷卻中也接手（不讓核心開對話框）', () => {
    const { ctx } = fakeCtx();
    stalls.onStart(ctx);
    setPrizeRandom(() => 0); // 獎池第一個：紅和金
    const fish = byId(plaza, 'stall-goldfish');
    ctx.playToy.mockReturnValueOnce({ index: 0, text: 'x' });
    expect(stalls.onInteract(ctx, fish, { now: 1000 })).toBe(true);
    const later = stalls.drawOptions(ctx, { now: 1000 + 1000 });
    expect(later.hat).toEqual({ sprite: 'item-goldfish-red', sink: -1, held: true });
    expect(stalls.drawOptions(ctx, { now: 1000 + 1000 + HOLD_MS }).hat).toBeUndefined();
    setPrizeRandom();
    ctx.playToy.mockReturnValueOnce(null);
    expect(stalls.onInteract(ctx, fish, { now: 1200 })).toBe(true);
    expect(stalls.onInteract(ctx, byId(plaza, 'taiko'), { now: 5000 })).toBe(false);
  });

  it('販賣機：頭上頂罐子', () => {
    const { ctx } = fakeCtx();
    stalls.onStart(ctx);
    ctx.playToy.mockReturnValueOnce({ index: 0, text: 'x' });
    stalls.onInteract(ctx, byId(plaza, 'festival-vending'), { now: 0 });
    expect(stalls.drawOptions(ctx, { now: 10 }).hat).toEqual({ sprite: 'hat-can', sink: 2, held: false });
  });

  it('toy.collect（抽到第幾句；FX15 前的抽籤）：五種都抽到時提示一次，存在 ext.stalls', () => {
    const { ctx, toasts, stored } = fakeCtx();
    stalls.onStart(ctx);
    const omikuji = { id: 'box', x: 0, y: 0, lines: ['a', 'b', 'c', 'd', 'e'], toy: { collect: 'omikuji' } };
    for (const index of [0, 1, 1, 2, 3, 4, 4]) {
      ctx.playToy.mockReturnValueOnce({ index, text: 'x' });
      stalls.onInteract(ctx, omikuji, { now: index });
    }
    expect(stored().ext.stalls).toEqual({ collected: { omikuji: [0, 1, 2, 3, 4] } });
    expect(toasts).toEqual(['stalls.omikuji.all']);
    stalls.onStart(ctx);
    expect(stalls.snapshot(ctx, {}).stalls.collected).toEqual({ omikuji: [0, 1, 2, 3, 4] });
  });

  it('重播中不接手', () => {
    const { ctx } = fakeCtx();
    ctx.replaying = () => true;
    expect(stalls.onInteract(ctx, byId(plaza, 'stall-goldfish'), { now: 0 })).toBe(false);
  });
});

describe('大廳與廣場的內容', () => {
  it('大廳：四塊告示牌（Zeabur、雲端、容器、環境變數），環境變數換回 sign-b', () => {
    const signs = ['sign-zeabur', 'sign-cloud', 'sign-container', 'sign-env'].map((id) => byId(lobby, id));
    for (const sign of signs) expect(sign, 'lobby sign').toBeTruthy();
    expect(byId(lobby, 'sign-env').sprite).toBe('sign-b');
    expect(byId(lobby, 'sign-zeabur').label).toBe('obj.signZeabur.label');
  });

  it('大廳：導覽員介紹 Zeabur、兩個日期、攻擊類型、玩家的角色，沒有主持人與全班', () => {
    const zh = byId(lobby, 'guide').lines.map((k) => lookup(dicts['zh-TW'], k)).join('');
    expect(zh).toContain('Zeabur');
    expect(zh).toContain('8 月 27 日');
    expect(zh).toContain('10 月 14 日');
    expect(zh).toContain('憑證外洩與濫用');
    expect(zh).toContain('調查員');
    expect(zh).not.toMatch(/全班|大家|主持人|各位/);
    const en = byId(lobby, 'guide').lines.map((k) => lookup(dicts.en, k)).join(' ');
    expect(en).toContain('August 27');
    expect(en).toContain('October 14');
  });

  it('大廳：補給箱、雲、扭蛋機、掃地機器人都是小玩具', () => {
    for (const id of ['lobby-chest', 'lobby-cloud', 'gacha', 'roomba']) expect(isToy(byId(lobby, id)), id).toBe(true);
  });

  it('廣場：不再擺告示牌（跟大廳四塊重複，Task FX17 拿掉 festival-signs）', () => {
    expect(byId(plaza, 'festival-signs')).toBeUndefined();
    expect(plaza.objects.filter((o) => /^sign-/.test(o.id))).toHaveLength(0);
  });

  it('廣場：攤位都在，撈金魚是獨立的金魚桶（Task FX12），抽籤對準背景籤筒', () => {
    const ids = ['stall-goldfish', 'stall-shoot', 'stall-omikuji', 'taiko', 'wishpond', 'festival-vending', 'festival-bot', 'festival-chest',
      'festival-admin', 'festival-cloud'];
    for (const id of ids) expect(byId(plaza, id), id).toBeTruthy();
    expect(byId(plaza, 'stall-omikuji').toy.prize).toBe('omikuji'); // Task FX15：十種籤在獎池裡
    // 金魚桶放在盆子前方，籤筒點選範圍對齊背景。
    const fish = byId(plaza, 'stall-goldfish');
    expect(fish.x).toBeGreaterThanOrEqual(90);
    expect(fish.x).toBeLessThanOrEqual(150);
    expect(fish).toMatchObject({ sprite: 'goldfish-tub' });
    expect(fish.hitRect).toBeUndefined();
    expect(fish.solid).not.toBe(false);
    const omikuji = byId(plaza, 'stall-omikuji');
    expect(omikuji).toMatchObject({ sprite: 'egg-spot', solid: false, hitRect: [302, 144, 36, 40] });
    // 在圖的中心和兩側都點得到金魚桶。
    const all = [...plaza.objects, ...sceneEggObjects(content, 'plaza')];
    for (const pt of [[118, 210], [104, 206], [132, 206], [118, 194], [118, 222]]) {
      expect(pickObject(pt, all, content.world.tapRadius, heightOf)?.id, JSON.stringify(pt)).toBe('stall-goldfish');
    }
    expect(pickObject([320, 164], all, content.world.tapRadius, heightOf)).toBe(omikuji);
    expect(byId(plaza, 'stall-shoot')).toMatchObject({ sprite: 'egg-spot', solid: false });
  });

  it('神域入口和籤筒在點選交界與靠近調查時各自可選', () => {
    const all = [...plaza.objects, ...sceneEggObjects(content, 'plaza')];
    const gate = byId(plaza, 'door-sanctum');
    const omikuji = byId(plaza, 'stall-omikuji');
    expect(pickObject([320, 117], all, content.world.tapRadius, heightOf)).toBe(gate);
    expect(pickObject([320, 143], all, content.world.tapRadius, heightOf)).toBe(gate);
    expect(pickObject([320, 144], all, content.world.tapRadius, heightOf)).toBe(omikuji);
    expect(canStand([320, 151], plaza, blockers({ objects: all }))).toBe(true);
    expect(canStand([320, 190], plaza, blockers({ objects: all }))).toBe(true);
    expect(nearestInteractable([320, 151], all, content.world.reach)).toBe(gate);
    expect(nearestInteractable([320, 190], all, content.world.reach)).toBe(omikuji);
  });

  it('沒有連線、全班的字（例如「謝謝大家」「你們」）', () => {
    const text = JSON.stringify(dicts['zh-TW'].stalls);
    expect(text).not.toMatch(/大家|你們|全班|各位/);
  });

  it('用到的字兩種語言都有；用到的圖都在 manifest 裡', () => {
    for (const scene of [lobby, plaza]) {
      for (const obj of scene.objects) {
        for (const key of [obj.label, ...(obj.lines ?? [])].filter(Boolean)) {
          for (const lang of LANGS) expect(typeof lookup(dicts[lang], key), `${lang} ${key}`).toBe('string');
        }
        if (obj.sprite !== 'none') expect(manifest[obj.sprite], obj.sprite).toBeTruthy();
        for (const extra of [obj.toy?.item, obj.toy?.hat, obj.toy?.anim].filter(Boolean)) expect(manifest[extra], extra).toBeTruthy();
      }
    }
    expect(lookup(dicts.en, 'prizes.omikuji.all')).toBeTypeOf('string');
  });

  it('表情與特效的名字都存在', () => {
    for (const scene of [lobby, plaza]) {
      for (const obj of scene.objects.filter(isToy)) {
        expect(content.emotes.order, obj.id).toContain(toySpec(obj).emote);
        if (obj.toy?.fx) expect(['stars', 'splash'], obj.id).toContain(obj.toy.fx);
      }
    }
  });
});

describe('物件間距（使用者 12/9 的規則；AU1 的算法 reach 48、tapRadius 26）', () => {
  const reach = content.world.reach;
  const tapR = content.world.tapRadius;
  const sizes = new Map();
  /** 圖的高度（manifest 沒有尺寸，用 PNG 檔頭）。 */
  function heightOf(obj) {
    if (!obj.sprite || obj.sprite === 'none') return 20;
    if (!sizes.has(obj.sprite)) {
      const entry = manifest[obj.sprite];
      const file = typeof entry === 'string' ? entry : entry?.file;
      const buf = readPng(file);
      sizes.set(obj.sprite, buf ? buf.readUInt32BE(20) : 20);
    }
    return sizes.get(obj.sprite);
  }
  const center = (obj) => [obj.x, obj.y - heightOf(obj) / 2];
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  /** 看得到的可互動物件；dragon＝也算只有小龍看得到的線索（間距要連它一起留）。 */
  function objectsOf(sceneId, { dragon = false } = {}) {
    const scene = content.scenes[sceneId];
    const snacks = dragon ? (content.lies?.items ?? []).filter((item) => item.scene === sceneId).map(snackObject) : [];
    return [...scene.objects.filter((o) => dragon || !o.dragon), ...sceneEggObjects(content, sceneId), ...snacks].filter(isInteractable);
  }

  function keyboardShare(sceneId, obj, objects) {
    const scene = content.scenes[sceneId];
    const blocks = blockers({ objects });
    let near = 0;
    let mine = 0;
    for (const [l, t, w, h] of walkRects(scene)) {
      for (let x = l; x <= l + w; x += 3) {
        for (let y = t; y <= t + h; y += 3) {
          if (!canStand([x, y], scene, blocks) || d([x, y], [obj.x, obj.y]) > reach) continue;
          near += 1;
          if (nearestInteractable([x, y], objects, reach) === obj) mine += 1;
        }
      }
    }
    return near ? mine / near : 1;
  }

  function tapShare(obj, objects) {
    const [cx, cy] = center(obj);
    let n = 0;
    let mine = 0;
    for (let dx = -tapR; dx <= tapR; dx += 2) {
      for (let dy = -tapR; dy <= tapR; dy += 2) {
        if (Math.hypot(dx, dy) > tapR) continue;
        n += 1;
        if (pickObject([cx + dx, cy + dy], objects, tapR, heightOf) === obj) mine += 1;
      }
    }
    return mine / n;
  }

  for (const sceneId of ['lobby', 'plaza']) {
    it(`${sceneId}：這次放的東西，點選中心離其他可互動的東西 ≥ 52 px`, () => {
      const objects = objectsOf(sceneId, { dragon: true });
      for (const id of MINE[sceneId]) {
        const obj = objects.find((o) => o.id === id);
        for (const other of objects) {
          if (other === obj) continue;
          expect(d(center(obj), center(other)), `${id} ↔ ${other.id}`).toBeGreaterThanOrEqual(52);
        }
      }
    });

    it(`${sceneId}：每個彩蛋鍵盤 ≥ 70%、點選 ≥ 90%（不算彩蛋彼此搶的）`, () => {
      const all = objectsOf(sceneId);
      for (const egg of all.filter((o) => o.eggId)) {
        // 只拿這次的東西跟彩蛋自己比（彩蛋彼此太近是 FX6 的範圍）
        const objects = all.filter((o) => o === egg || !o.eggId);
        expect(keyboardShare(sceneId, egg, objects), `${egg.id} 鍵盤`).toBeGreaterThanOrEqual(0.7);
        expect(tapShare(egg, all), `${egg.id} 點選`).toBeGreaterThanOrEqual(0.9);
      }
    });

    it(`${sceneId}：這次放的東西點選都 ≥ 90%`, () => {
      const objects = objectsOf(sceneId);
      for (const id of MINE[sceneId]) expect(tapShare(objects.find((o) => o.id === id), objects), id).toBeGreaterThanOrEqual(0.9);
    });
  }
});

/** @param {string | undefined} file */
function readPng(file) {
  if (!file) return null;
  try {
    return readFileSync(new URL(`../../public/assets/${file}`, import.meta.url));
  } catch {
    return null;
  }
}
