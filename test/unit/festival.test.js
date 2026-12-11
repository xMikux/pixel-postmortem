// 祭典廣場整理。
// 謝幕前關閉攤位與彩蛋、走下台階才點燈、柱子標籤畫在角色之上（labelOnTop）、
// 刪告示牌、紀念碑併計數石、第一次謝幕只留「下一頁」、回防守房間的門標籤不被焦點箭頭蓋住。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lookup } from '../../public/js/engine/i18n.js';
import { drawScene } from '../../public/js/engine/render.js';
import festival, { preparingObjects } from '../../public/js/game/features/festival.js';
import plaza, { pillarBreath } from '../../public/js/game/features/plaza.js';
import { FESTIVAL_LIT_FLAG, FINALE_FLAG } from '../../public/js/game/festival-state.js';
import { LIGHTUP_MS, LIGHTUP_REDUCED_MS, SKIP_ARM_MS, SKIP_FAST_MS } from '../../public/js/game/features/festival-light.js';
import { collectionProgress } from '../../public/js/game/features/collection.js';
import { sceneEggObjects } from '../../public/js/game/eggs.js';
import { savedUnlocks } from '../../public/js/game/features/feats.js';
import { snackObject } from '../../public/js/game/lies.js';
import { parseSave } from '../../public/js/game/save.js';
import { GATHER_MS, RISE_MS } from '../../public/js/game/features/plaza-effects.js';
import { blockers, canStand, nearestInteractable, pickObject } from '../../public/js/engine/world.js';
import event1208 from '../../public/js/game/features/event1208.js';
import features from '../../public/js/game/features/index.js';
import { createRegistry, sortFeatures } from '../../public/js/game/registry.js';
import { createTravel } from '../../public/js/game/travel.js';
import { KEEP_KEY } from '../../public/js/game/features/achievements.js';
import { content, dicts } from '../helpers/content.js';
import { sceneObjects, heightOf } from '../helpers/spacing.js';
import { memoryStorage } from '../helpers/storage.js';

const scene = content.scenes.plaza;
const sanctum = content.scenes.sanctum;
const shrineObj = (id) => sanctum.objects.find((o) => o.id === id);
const byId = (id) => scene.objects.find((o) => o.id === id);
const LATE = ['stall-goldfish', 'stall-shoot', 'stall-omikuji', 'taiko', 'wishpond', 'festival-vending', 'festival-bot',
  'festival-chest', 'festival-cloud', 'festival-wrench', 'ema', 'monument'];
const KEEP = ['festival-admin', 'door-sanctum', 'door-defend'];
const PILLARS = sanctum.objects.filter((obj) => obj.zt);

/** 很小的假 DOM（plaza 的面板只用到 createElement、append、className、textContent）。 */
function fakeDocument() {
  const node = (tag) => ({
    tag, className: '', textContent: '', children: [], href: '', target: '', rel: '',
    append(...kids) { this.children.push(...kids); },
  });
  return { createElement: node };
}

/** plaza、festival、event1208 用得到的假 ctx。 */
function fakeCtx({ inspected = [], ext = {}, reduced = false, sceneId = 'plaza' } = {}) {
  const cards = sceneId === 'sanctum' ? Object.keys(content.cards) : [];
  let save = { lang: 'zh-TW', scene: sceneId, inspected, cards, ext };
  const ctx = {
    content,
    keepStorage: memoryStorage(),
    t: (key, vars) => `${key}${vars ? JSON.stringify(vars) : ''}`,
    game: { sceneId, scene: content.scenes[sceneId], inspected: new Set(inspected), cards },
    visible: [],
    canvas: new EventTarget(),
    held: new Set(),
    getSave: () => save,
    featureData: (id) => save.ext?.[id],
    setFeatureData: (id, value) => { save = { ...save, ext: { ...save.ext, [id]: value } }; },
    markInspected: (id, room = ctx.game.sceneId) => ctx.game.inspected.add(`${room}/${id}`),
    replaying: () => false,
    reduced: () => reduced,
    said: /** @type {any[]} */ ([]),
    say(lines, speaker, then) { ctx.said.push({ lines, speaker }); then?.(); },
    toasts: /** @type {string[]} */ ([]),
    showToast(text) { ctx.toasts.push(text); },
    showBanner() {},
    floats: /** @type {any[]} */ ([]),
    addFloat(x, y, text) { ctx.floats.push({ x, y, text }); },
    refreshed: 0,
    refreshObjects() {
      ctx.refreshed += 1;
      const objects = [...ctx.game.scene.objects];
      ctx.visible = ctx.game.sceneId === 'sanctum' ? plaza.objects(ctx, objects) : festival.objects(ctx, objects);
    },
    panels: /** @type {any[]} */ ([]),
    sheet: {
      isOpen: false,
      cardElement: () => ({}),
      showPanel(opts) { ctx.panels.push(opts); },
    },
    dialog: { open: false },
  };
  return ctx;
}

let savedDocument;
beforeEach(() => {
  savedDocument = globalThis.document;
  globalThis.document = /** @type {any} */ (fakeDocument());
});
afterEach(() => {
  globalThis.document = savedDocument;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('場景檔：廣場與神域的物件', () => {
  it('三根柱子和結論碑的標籤畫在角色之上（labelOnTop）', () => {
    for (const obj of sanctum.objects) expect(Boolean(obj.labelOnTop), obj.id).toBe(Boolean(obj.zt || obj.id === 'conclusion-stone'));
    expect(scene.objects.some((obj) => obj.zt || obj.id === 'conclusion-stone')).toBe(false);
    expect(byId('curtain-board')).toBeUndefined();
    for (const lang of ['zh-TW', 'en']) expect(lookup(dicts[lang], 'plaza.board.label')).toBeUndefined();
  });

  it('告示牌 festival-signs 拿掉了，「逛完祭典」的清單也不再要它（10 件都還在廣場上）', () => {
    expect(byId('festival-signs')).toBeUndefined();
    expect(content.feats.plazaStalls).not.toContain('festival-signs');
    expect(content.feats.plazaStalls).toHaveLength(10);
    for (const id of content.feats.plazaStalls) expect(byId(id), id).toBeTruthy();
    for (const lang of ['zh-TW', 'en']) expect(lookup(dicts[lang], 'stalls.signboard.label'), lang).toBeUndefined();
    expect(lookup(dicts['zh-TW'], 'feats.plazaStalls.body')).toContain('十個');
    expect(lookup(dicts.en, 'feats.plazaStalls.body')).toContain('all 10');
  });

  it('計數石併進紀念碑：只剩一座紀念碑（用紀念碑的圖），碑文＋數字的由來，沒有「你這次走完主線花了」', () => {
    expect(byId('count-stone')).toBeUndefined();
    expect(scene.objects.filter((o) => o.plaza === 'monument' || o.plaza === 'stone').map((o) => o.id)).toEqual(['monument']);
    expect(byId('monument').sprite).toBe('monument');
    for (const lang of ['zh-TW', 'en']) {
      for (const key of ['label', 'l1', 'l2', 'count', 'now']) expect(lookup(dicts[lang], `plaza.monument.${key}`), `${lang} ${key}`).toBeTypeOf('string');
      expect(lookup(dicts[lang], 'plaza.monument.yours'), lang).toBeUndefined();
      expect(lookup(dicts[lang], 'plaza.stone.label'), lang).toBeUndefined();
    }
    expect(lookup(dicts['zh-TW'], 'plaza.monument.count')).toContain('34,978');
    expect(lookup(dicts.en, 'plaza.monument.count')).toContain('34,978');
    expect(lookup(dicts['zh-TW'], 'ach.stone100.body')).toContain('紀念碑');
    expect(lookup(dicts.en, 'ach.stone100.body')).toContain('monument');
  });

  it('回防守房間的門：標籤整個在焦點箭頭上面（箭頭在地墊上方、標籤下方）', () => {
    const door = byId('door-defend');
    const labelPx = content.world.labelPx ?? 8;
    const labelTop = door.y + 2 + door.labelOffset[1];
    const labelBottom = labelTop + labelPx + 3; // tagBox：字高＋上下各 1.5
    // render.js：地墊高 12，箭頭的頂端在 top − 4 − 6（上下晃 1.5）
    const arrowTop = door.y - 12 - 4 - 6 - 1.5 - 1;
    const arrowBottom = door.y - 12 - 4 - 6 + 5 + 1.5;
    expect(labelBottom).toBeLessThanOrEqual(arrowTop);
    expect(arrowBottom).toBeLessThanOrEqual(door.y - 12); // 箭頭在地墊上方
  });

  it('準備中、管理員、下山與點燈提示都有雙語', () => {
    expect(lookup(dicts['zh-TW'], 'festival.start')).toContain('祭典開始');
    expect(lookup(dicts.en, 'festival.start')).toMatch(/festival has begun/i);
    for (const lang of ['zh-TW', 'en']) for (const key of ['preparing', 'admin', 'returnBySteps', 'collectLater']) {
      expect(lookup(dicts[lang], `festival.${key}`)).toBeTypeOf('string');
    }
  });
});

function arriveFromShrine(ctx, { door = true } = {}) {
  ctx.game.sceneId = 'sanctum';
  ctx.game.scene = sanctum;
  if (door) festival.onInteract(ctx, shrineObj('door-plaza'));
  ctx.game.sceneId = 'plaza';
  ctx.game.scene = scene;
  ctx.refreshObjects();
  festival.onEnterScene(ctx, { from: 'sanctum', reason: 'travel' });
}

describe('祭典廣場的準備與點燈', () => {
  it('模組在清單裡，排在 plaza、devroom 後面（看得到它們給的物件）', () => {
    const ids = sortFeatures(features).map((f) => f.id); // 實際的呼叫順序（模組宣告的 order）
    expect(ids).toContain('festival');
    expect(ids.indexOf('festival')).toBeGreaterThan(ids.indexOf('plaza'));
    expect(ids.indexOf('festival')).toBeGreaterThan(ids.indexOf('devroom'));
  });

  it('準備中只保留管理員和兩扇門，攤位、圖鑑彩蛋、小龍線索與謊言都選不到', () => {
    const dragonSnack = snackObject(content.lies.items.find((it) => it.scene === 'plaza'));
    const list = [...sceneObjects('plaza'), dragonSnack, { ...dragonSnack, id: 'clue-example', dragon: true }];
    const visible = preparingObjects(list);
    expect(visible.map(({ id }) => id)).toEqual(KEEP);
    expect(visible.find(({ id }) => id === 'festival-admin')).toMatchObject({ verb: 'talk', toy: undefined, lines: ['festival.admin'] });
    expect(byId('festival-admin').toy).toBeDefined();
    expect(sceneEggObjects(content, 'plaza').length).toBeGreaterThan(0);
    expect(pickObject([320, 165], visible, content.world.tapRadius, heightOf)).toBeNull();
    expect(nearestInteractable([320, 218], visible, content.world.reach)).toBeNull();
    expect(canStand([320, 153], scene, blockers({ objects: visible }))).toBe(true);
    const legacy = parseSave(JSON.stringify({ v: 3, scene: 'plaza', pos: [320, 284], inspected: ['visited/plaza'] }), content);
    const ctx = fakeCtx({ inspected: legacy.inspected });
    expect(legacy.pos).toEqual([320, 284]);
    expect(festival.snapshot(ctx, {}).festival.phase).toBe('preparing');
    expect(festival.onInteract(ctx, visible[0])).toBe(true);
    expect(ctx.said[0].lines).toEqual(['festival.admin']);
    expect(ctx.game.inspected.has('plaza/festival-admin')).toBe(false);
  });

  it('物件與進場台詞只在廣場切換，點亮後回復原資料', () => {
    const ctx = fakeCtx();
    const reg = createRegistry([festival]);
    const dialogue = { id: '__enter', lines: scene.enterLines ?? [] };
    reg.setContext(ctx);
    expect(reg.pipe('objects', scene.objects)).toHaveLength(3);
    expect(reg.pipe('enterDialogue', dialogue)).toEqual({ id: '__enter-preparing', lines: ['festival.preparing'] });
    ctx.game.sceneId = 'lobby';
    expect(reg.pipe('objects', scene.objects)).toBe(scene.objects);
    expect(reg.pipe('enterDialogue', dialogue)).toBe(dialogue);
    ctx.game.sceneId = 'plaza';
    ctx.game.inspected.add(FINALE_FLAG).add(FESTIVAL_LIT_FLAG);
    expect(reg.pipe('objects', scene.objects)).toBe(scene.objects);
    expect(reg.pipe('enterDialogue', dialogue)).toEqual({ id: '__enter', lines: [] }); // 點燈後的歡迎由點燈完成時說
  });

  it('謝幕不會立刻開放；走門返回、過場結束後播點燈，完成才存旗標並開放', () => {
    const keys = new EventTarget();
    vi.stubGlobal('addEventListener', keys.addEventListener.bind(keys));
    const ctx = fakeCtx({ inspected: [FINALE_FLAG] });
    festival.onStart(ctx);
    arriveFromShrine(ctx, { door: false });
    festival.tick(ctx, { now: 0, frozen: false });
    expect(festival.snapshot(ctx, {}).festival.phase).toBe('preparing');
    arriveFromShrine(ctx);
    festival.tick(ctx, { now: 100, frozen: true });
    expect(festival.snapshot(ctx, {}).festival.phase).toBe('preparing');
    festival.tick(ctx, { now: 500, frozen: false });
    expect(festival.snapshot(ctx, {}).festival.phase).toBe('lighting');
    expect(ctx.visible.map(({ id }) => id)).toEqual(KEEP);
    expect(ctx.game.inspected.has(FESTIVAL_LIT_FLAG)).toBe(false);
    expect(ctx.toasts).toEqual([]);
    festival.tick(ctx, { now: 500 + LIGHTUP_MS, frozen: true });
    expect(ctx.busy).toBe(false);
    expect(ctx.game.inspected.has(FESTIVAL_LIT_FLAG)).toBe(true);
    expect(ctx.game.inspected.has('plaza/festival-arrival')).toBe(false);
    expect(ctx.visible).toEqual(scene.objects);
    expect(ctx.toasts).toEqual(['festival.start']);
    arriveFromShrine(ctx);
    festival.tick(ctx, { now: 5000, frozen: false });
    expect(ctx.toasts).toHaveLength(1);
    expect(ctx.said).toHaveLength(1);
  });

  it('減少動態時下山後 0.9 秒淡入才點亮；更新前已謝幕的存檔直接保留開放的廣場', () => {
    const keys = new EventTarget();
    vi.stubGlobal('addEventListener', keys.addEventListener.bind(keys));
    const ctx = fakeCtx({ inspected: [FINALE_FLAG], reduced: true });
    festival.onStart(ctx);
    arriveFromShrine(ctx);
    festival.tick(ctx, { now: 0, frozen: false });
    expect(festival.snapshot(ctx, {}).festival).toMatchObject({ phase: 'lighting', reduced: true, fast: false });
    expect(ctx.visible.map(({ id }) => id)).toEqual(KEEP);
    festival.tick(ctx, { now: LIGHTUP_REDUCED_MS - 1, frozen: false });
    expect(festival.snapshot(ctx, {}).festival.phase).toBe('lighting');
    festival.tick(ctx, { now: LIGHTUP_REDUCED_MS, frozen: false });
    expect(festival.snapshot(ctx, {}).festival.phase).toBe('lit');
    expect(ctx.game.inspected.has(FESTIVAL_LIT_FLAG)).toBe(true);
    const save = parseSave(JSON.stringify({ v: 3, scene: 'plaza', inspected: [FINALE_FLAG] }), content);
    const returning = fakeCtx({ inspected: save.inspected });
    festival.onStart(returning);
    festival.tick(returning, { now: 0, frozen: false });
    expect(festival.snapshot(returning, {}).festival.phase).toBe('lit');
    expect(returning.toasts).toEqual([]);
    expect(returning.said).toEqual([]);
    const interrupted = fakeCtx({ inspected: [FINALE_FLAG, 'plaza/festival-arrival'], reduced: true });
    festival.onStart(interrupted);
    festival.tick(interrupted, { now: 0, frozen: false });
    expect(interrupted.game.inspected.has(FESTIVAL_LIT_FLAG)).toBe(false);
    festival.tick(interrupted, { now: LIGHTUP_REDUCED_MS, frozen: false });
    expect(interrupted.game.inspected.has(FESTIVAL_LIT_FLAG)).toBe(true);
    expect(interrupted.toasts).toEqual(['festival.start']);
    expect(interrupted.said).toEqual([{ lines: ['festival.welcome'], speaker: 'scene.plaza.name' }]);
  });

  it('舊版未謝幕的玩家仍保有彩蛋、籤與成就進度，待點燈後能補齊', () => {
    const inspected = ['visited/plaza', ...content.feats.plazaStalls.slice(0, -1).map((id) => `plaza/${id}`)];
    const before = { v: 3, scene: 'plaza', inspected, cards: [], ext: {
      achievements: { finale: 1 }, eggs: { found: ['thanks'] }, stalls: { prizes: { omikuji: ['daikichi'] } },
    } };
    const save = parseSave(JSON.stringify(before), content);
    const ctx = fakeCtx({ inspected: save.inspected, ext: save.ext });
    festival.onStart(ctx);
    ctx.refreshObjects();
    expect(festival.snapshot(ctx, {}).festival.phase).toBe('preparing');
    expect(save.inspected).toEqual(inspected);
    expect(save.ext).toEqual(before.ext);
    const progress = collectionProgress(content, save);
    expect(progress.find((row) => row.id === 'omikuji')).toMatchObject({ n: 1, total: 10, rooms: ['plaza'] });
    const after = { ...save, inspected: new Set([...save.inspected, FINALE_FLAG, FESTIVAL_LIT_FLAG]) };
    expect(collectionProgress(content, after)).toEqual(progress);
    expect(savedUnlocks(content, after)).not.toContain('plaza-stalls');
    after.inspected.add(`plaza/${content.feats.plazaStalls.at(-1)}`);
    expect(savedUnlocks(content, after)).toContain('plaza-stalls');
  });
});

/** 記下 fillText 的假 2D context（drawScene 用得到的都給 no-op）。 */
function recordingCanvas() {
  const texts = /** @type {{ text: string, x: number, y: number, alpha: number, order: number }[]} */ ([]);
  const state = { globalAlpha: 1 };
  const stack = [];
  const gradient = { addColorStop() {} };
  const g = new Proxy(/** @type {any} */ ({
    canvas: { width: 1280, height: 720 },
    save() { stack.push(state.globalAlpha); },
    restore() { state.globalAlpha = stack.pop() ?? 1; },
    measureText: (text) => ({ width: String(text).length * 10 }),
    fillText(text, x, y) { texts.push({ text, x, y, alpha: state.globalAlpha, order: texts.length }); },
    createRadialGradient: () => gradient,
    createLinearGradient: () => gradient,
  }), {
    get(target, key) {
      if (key === 'globalAlpha') return state.globalAlpha;
      if (key in target) return target[key];
      return () => {};
    },
    set(target, key, value) {
      if (key === 'globalAlpha') state.globalAlpha = value;
      else target[key] = value;
      return true;
    },
  });
  return { g, texts };
}

function draw(objects, { pos = [320, 318], name = '', room = scene, camera = {} } = {}) {
  const { g, texts } = recordingCanvas();
  const game = {
    content: { ...content, motion: undefined },
    scene: room, player: { pos, moving: false }, visual: { particles: [], actions: new Map() }, sceneId: 'plaza',
  };
  drawScene(g, game, null, {
    now: 0, scale: 2, camX: 0, camY: 0, viewW: 640, viewH: 360, whole: true, reduced: true,
    t: (key) => key, focus: null, objects, name, fxLayer: () => {}, ...camera,
  });
  return texts;
}

describe('render.js：hideLabel 不畫、labelOnTop 畫在名牌之上', () => {
  it('遠處的常駐出口名牌只在鏡頭看得到時畫，沒有欄位的出口照舊', () => {
    const door = byId('door-sanctum');
    const ordinary = { ...door, id: 'ordinary', label: 'ordinary.exit', labelAlways: undefined };
    const center = { whole: false, camX: 222.5, viewW: 195 };
    expect(draw([door, ordinary]).map((tag) => tag.text)).toEqual([door.label]);
    expect(draw([door, ordinary], { camera: center }).map((tag) => tag.text)).toEqual([door.label]);
    expect(draw([door, ordinary], { pos: [70, 258], camera: { ...center, camX: 0 } })).toEqual([]);
  });

  it('柱子與門的標籤一直可見，結論碑升起時多一塊，謝幕後才顯示玩具標籤', () => {
    const ctx = fakeCtx({ sceneId: 'sanctum' });
    const stone = shrineObj('conclusion-stone');
    plaza.onStart(ctx);
    ctx.refreshObjects();
    const unread = draw(ctx.visible, { room: sanctum }).map((t) => t.text);
    expect(unread).not.toContain(stone.label);
    for (const pillar of PILLARS) expect(unread, pillar.id).toContain(pillar.label);
    for (const pillar of PILLARS) ctx.markInspected(pillar.id);
    ctx.refreshObjects();
    const revealed = draw(ctx.visible, { room: sanctum }).map((t) => t.text);
    expect(revealed).toContain(stone.label);
    const before = draw(preparingObjects(scene.objects), { pos: [320, 200] }).map((t) => t.text);
    for (const id of LATE) expect(before, id).not.toContain(byId(id).label);
    const after = draw(scene.objects, { pos: [320, 200] }).map((t) => t.text);
    for (const id of LATE) expect(after, id).toContain(byId(id).label);
  });

  it('站在柱子前：柱子的標籤挪到角色腳下（不蓋住角色）、畫在名牌之後、不調淡；一般標籤疊到角色時調淡', () => {
    const pillar = shrineObj('pillar-least');
    const feet = pillar.y + 22;
    const texts = draw([...sanctum.objects], { room: sanctum, pos: [pillar.x, feet], name: 'NAME' });
    const label = texts.find((t) => t.text === pillar.label);
    const tag = texts.find((t) => t.text === 'NAME');
    expect(label.order).toBeGreaterThan(tag.order);
    expect(label.alpha).toBe(1);
    expect(label.y).toBeGreaterThan(feet * 2); // 畫布 2 倍：字的中線在腳底下面
    // 站在柱子後面（標籤沒疊到身上）：標籤留在柱子腳下原位
    const behind = draw([...sanctum.objects], { room: sanctum, pos: [pillar.x, pillar.y - 20] }).find((t) => t.text === pillar.label);
    expect(behind.y).toBeLessThan((pillar.y + 2 + 12) * 2);
    expect(behind.y).toBeGreaterThan((pillar.y + 2) * 2);
    // 對照：同一個位置，拿掉 labelOnTop 就會被調淡、畫在名牌之前
    const plain = draw(sanctum.objects.map((o) => (o === pillar ? { ...o, labelOnTop: undefined } : o)), { room: sanctum, pos: [pillar.x, pillar.y + 22], name: 'NAME' });
    const faded = plain.find((t) => t.text === pillar.label);
    expect(faded.order).toBeLessThan(plain.find((t) => t.text === 'NAME').order);
    expect(faded.alpha).toBeLessThan(1);
  });
});

describe('features/plaza.js：紀念碑、第一次謝幕', () => {
  it('紀念碑第一次：念碑文與數字的由來（四句），沒有主線時間；之後只加一、冒 +1；100 下解開成就', () => {
    const ctx = fakeCtx({ ext: { plaza: { run: { ms: 600_000, done: true } } } });
    plaza.onStart(ctx);
    const monument = byId('monument');
    expect(plaza.onInteract(ctx, monument)).toBe(true);
    expect(ctx.said).toHaveLength(1);
    const lines = ctx.said[0].lines;
    expect(lines).toHaveLength(4);
    expect(lines[2]).toBe('plaza.monument.count');
    expect(lines[3]).toBe('plaza.monument.now{"n":"34,979"}');
    expect(lines.join(' ')).not.toMatch(/yours|credits\.time|plaza\.fast/);
    for (let i = 0; i < 99; i += 1) plaza.onInteract(ctx, monument);
    expect(ctx.said).toHaveLength(1);
    expect(ctx.floats).toHaveLength(100);
    expect(JSON.parse(ctx.keepStorage.getItem(KEEP_KEY)).stone).toBe(100);
    expect(Object.keys(ctx.getSave().ext.achievements ?? {})).toContain('stone-100');
    expect(plaza.snapshot(ctx, {}).plaza.stone).toBe(34978 + 100);
  });

  it('「紀錄在繪馬架上」只在第一次調查紀念碑時提示', () => {
    const ctx = fakeCtx();
    event1208.onStart(ctx);
    const monument = byId('monument');
    const visit = () => {
      event1208.onInteract(ctx, monument);
      plaza.onInteract(ctx, monument);
      ctx.dialog.open = true;
      event1208.tick(ctx);
      ctx.dialog.open = false;
      for (let i = 0; i < 5; i += 1) event1208.tick(ctx);
    };
    visit();
    expect(ctx.toasts).toEqual(['event1208.hint']);
    visit();
    visit();
    expect(ctx.toasts).toEqual(['event1208.hint']);
  });

  it('結論、反思題：每頁只有底下一顆「下一頁」（Esc＝按它，沒有 onClose 捷徑），最後到謝幕', () => {
    const ctx = fakeCtx({ sceneId: 'sanctum', inspected: ['sanctum/pillar-verify', 'sanctum/pillar-least'], reduced: true });
    plaza.onStart(ctx);
    plaza.onInteract(ctx, shrineObj('pillar-assume'));
    const pillarPanel = ctx.panels.at(-1);
    expect(pillarPanel.kind).toBe('pillar');
    expect(pillarPanel.buttons).toHaveLength(1);
    pillarPanel.buttons[0].onClick();
    expect(ctx.panels.at(-1)).toBe(pillarPanel);
    expect(ctx.visible).toContain(shrineObj('conclusion-stone'));
    expect(ctx.toasts).toEqual(['scene.sanctum.stoneRaised']);
    plaza.onInteract(ctx, shrineObj('conclusion-stone'));
    const conclusion = ctx.panels.at(-1);
    expect(conclusion.kind).toBe('conclusion');
    expect(conclusion.buttons.map((b) => b.label)).toEqual(['plaza.next']);
    expect(conclusion.onClose).toBeUndefined();
    conclusion.buttons[0].onClick();
    const reflection = ctx.panels.at(-1);
    expect(reflection.kind).toBe('reflection');
    expect(reflection.buttons.map((b) => b.label)).toEqual(['plaza.next']);
    reflection.buttons[0].onClick();
    const credits = ctx.panels.at(-1);
    expect(credits.kind).toBe('credits');
    credits.buttons[0].onClick();
    expect(ctx.game.inspected.has(FINALE_FLAG)).toBe(true);
  });

  it('載入謝幕存檔時三根柱子全亮，從結論碑重看也一路到謝幕', () => {
    const ctx = fakeCtx({ sceneId: 'sanctum', inspected: [FINALE_FLAG] });
    plaza.onStart(ctx);
    ctx.refreshObjects();
    expect(plaza.snapshot(ctx, {}).sanctum).toMatchObject({ pillars: 3, conclusion: 'ready', finale: true });
    expect(ctx.visible).toContain(shrineObj('conclusion-stone'));
    plaza.onInteract(ctx, shrineObj('conclusion-stone'));
    const conclusion = ctx.panels.at(-1);
    expect(conclusion.kind).toBe('conclusion');
    expect(conclusion.buttons).toHaveLength(1);
    conclusion.buttons[0].onClick();
    ctx.panels.at(-1).buttons[0].onClick();
    expect(ctx.panels.at(-1).kind).toBe('credits');
    ctx.panels.at(-1).buttons[0].onClick();
    expect(ctx.getSave().ext.achievements).toBeUndefined();
  });

  it('收起最後一根柱子的面板才匯光，升完才加入點選與碰撞', () => {
    const ctx = fakeCtx({ sceneId: 'sanctum', inspected: ['sanctum/pillar-verify', 'sanctum/pillar-least'] });
    const stone = shrineObj('conclusion-stone');
    plaza.onStart(ctx);
    const getObjects = () => plaza.objects(ctx, [...sanctum.objects]);
    const checkStone = (present) => {
      const objects = getObjects();
      expect(objects.includes(stone)).toBe(present);
      expect(canStand([stone.x, stone.y - 4], sanctum, blockers({ objects }))).toBe(!present);
      expect(pickObject([stone.x, stone.y - 32], objects, 26, (obj) => obj === stone ? 64 : 39) === stone).toBe(present);
    };
    checkStone(false);
    plaza.onInteract(ctx, shrineObj('pillar-assume'));
    checkStone(false);
    ctx.panels.at(-1).buttons[0].onClick();
    const now = performance.now();
    expect(plaza.snapshot(ctx, {}, now).sanctum.conclusion).toBe('gathering');
    checkStone(false);
    plaza.tick(ctx, { now: now + GATHER_MS + 100, dt: 0 });
    expect(plaza.snapshot(ctx, {}, now + GATHER_MS + 100).sanctum.conclusion).toBe('rising');
    checkStone(false);
    plaza.tick(ctx, { now: now + GATHER_MS + RISE_MS, dt: 0 });
    checkStone(true);
    expect(ctx.panels.map(({ kind }) => kind)).toEqual(['pillar']);
    expect(ctx.toasts).toEqual(['scene.sanctum.stoneRaised']);
    expect(ctx.game.inspected.has(FINALE_FLAG)).toBe(false);
  });

  it('柱子腳下的光慢慢呼吸（約 5.6 秒一次），減少動態效果時是固定的亮度', () => {
    expect(pillarBreath(0, true)).toBe(0.5);
    expect(pillarBreath(123456, true)).toBe(0.5);
    const values = Array.from({ length: 60 }, (_, i) => pillarBreath(i * 100, false));
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThanOrEqual(1);
    // 半個週期約 2.8 秒：相隔 100 ms 變化很小（不是閃爍）
    for (let i = 1; i < values.length; i += 1) expect(Math.abs(values[i] - values[i - 1])).toBeLessThan(0.06);
  });
});

describe('點燈完成時廣場說一次歡迎的話', () => {
  const WELCOME = {
    'zh-TW': '攻擊者走了，祭典還在。這裡是祭典廣場，好好享受祭典吧！',
    en: 'The attacker is gone, but the festival goes on. Welcome to the Festival Plaza. Enjoy the festival!',
  };

  /** 用真的掛載點與換場景：只裝 festival 和一個立刻換過去的過場；記下對話與提示條的先後。 */
  function travelCtx(opts) {
    if (!globalThis.addEventListener) vi.stubGlobal('addEventListener', () => {});
    const ctx = /** @type {any} */ (fakeCtx(opts));
    ctx.busy = false;
    ctx.order = /** @type {string[]} */ ([]);
    ctx.say = (lines, speaker) => { ctx.said.push({ lines, speaker }); ctx.order.push('say'); };
    ctx.showToast = (text) => { ctx.toasts.push(text); ctx.order.push('toast'); };
    ctx.features = createRegistry([festival, { id: 'walk', transition: async (c, info) => { info.swap(); } }]);
    ctx.setScene = (id, pos, reason) => {
      const from = ctx.game.sceneId;
      ctx.game.sceneId = id;
      ctx.game.scene = content.scenes[id];
      ctx.refreshObjects();
      ctx.features.emit('onEnterScene', { sceneId: id, from, reason });
    };
    ctx.persist = () => {};
    ctx.dialog = { open: false, show: vi.fn() };
    ctx.features.setContext(ctx);
    Object.assign(ctx, createTravel(ctx));
    festival.onStart(ctx);
    return ctx;
  }

  /** 從神域走下山的門。 */
  async function walkDown(ctx) {
    ctx.features.claim('onInteract', shrineObj('door-plaza'));
    await ctx.travel('plaza', [320, 200]);
  }

  /** 之後從後台門、地圖、台階回廣場：都不該再有進場對話。 */
  async function comeBackAll(ctx) {
    for (const from of ['devroom', 'lobby', 'sanctum']) {
      ctx.setScene(from, [320, 300], 'travel');
      if (from === 'sanctum') await walkDown(ctx);
      else await ctx.travel('plaza', [420, 198]);
      expect(ctx.game.sceneId, from).toBe('plaza');
      festival.tick(ctx, { now: 99_000, frozen: false });
    }
    ctx.maybeEnterLines(); // 回標題再「繼續」
  }

  it('字典：新的歡迎話，舊的 enter1、enter2 拿掉；廣場沒有 enterLines', () => {
    for (const lang of ['zh-TW', 'en']) {
      expect(lookup(dicts[lang], 'festival.welcome'), lang).toBe(WELCOME[lang]);
      expect(lookup(dicts[lang], 'scene.plaza.enter1'), lang).toBeUndefined();
      expect(lookup(dicts[lang], 'scene.plaza.enter2'), lang).toBeUndefined();
    }
    expect(scene.enterLines).toBeUndefined();
  });

  it('點燈跑完：名牌是場景名、只說一次，對話先、提示條跟著；之後從後台門、地圖、台階回來都不再說', async () => {
    const ctx = travelCtx({ inspected: [FINALE_FLAG], sceneId: 'sanctum' });
    await walkDown(ctx);
    expect(ctx.dialog.show).not.toHaveBeenCalled(); // 下山那一刻不說，等點燈
    festival.tick(ctx, { now: 0, frozen: false });
    expect(festival.snapshot(ctx, {}).festival.phase).toBe('lighting');
    expect(ctx.said).toEqual([]);
    festival.tick(ctx, { now: LIGHTUP_MS, frozen: false });
    expect(ctx.said).toEqual([{ lines: ['festival.welcome'], speaker: 'scene.plaza.name' }]);
    expect(ctx.order).toEqual(['say', 'toast']);
    expect(ctx.toasts).toEqual(['festival.start']);
    expect(ctx.game.inspected.has('plaza/__enter')).toBe(true);
    await comeBackAll(ctx);
    expect(ctx.said).toHaveLength(1);
    expect(ctx.toasts).toHaveLength(1);
    expect(ctx.dialog.show).not.toHaveBeenCalled();
  });

  it('點燈中跳過（點畫面）：快轉完也說一次', async () => {
    const keys = new EventTarget();
    vi.stubGlobal('addEventListener', keys.addEventListener.bind(keys));
    const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
    const ctx = travelCtx({ inspected: [FINALE_FLAG], sceneId: 'sanctum' });
    await walkDown(ctx);
    festival.tick(ctx, { now: 0, frozen: false });
    clock.mockReturnValue(SKIP_ARM_MS + 100);
    ctx.canvas.dispatchEvent(new Event('pointerdown'));
    expect(festival.snapshot(ctx, {}).festival).toMatchObject({ phase: 'lighting', fast: true });
    festival.tick(ctx, { now: SKIP_ARM_MS + 100 + SKIP_FAST_MS, frozen: false });
    expect(festival.snapshot(ctx, {}).festival.phase).toBe('lit');
    expect(ctx.said).toHaveLength(1);
    festival.tick(ctx, { now: LIGHTUP_MS, frozen: false });
    expect(ctx.said).toHaveLength(1);
  });

  it('減少動態：0.9 秒淡入後完成，也說一次；之後不再說', async () => {
    const ctx = travelCtx({ inspected: [FINALE_FLAG], sceneId: 'sanctum', reduced: true });
    await walkDown(ctx);
    festival.tick(ctx, { now: 0, frozen: false });
    expect(festival.snapshot(ctx, {}).festival.phase).toBe('lighting');
    expect(ctx.said).toEqual([]);
    festival.tick(ctx, { now: LIGHTUP_REDUCED_MS, frozen: false });
    expect(festival.snapshot(ctx, {}).festival.phase).toBe('lit');
    expect(ctx.said).toEqual([{ lines: ['festival.welcome'], speaker: 'scene.plaza.name' }]);
    expect(ctx.order).toEqual(['say', 'toast']);
    await comeBackAll(ctx);
    expect(ctx.said).toHaveLength(1);
    expect(ctx.dialog.show).not.toHaveBeenCalled();
  });

  it('剛到廣場的保護時間內點燈就完成（減少動態）：等保護時間過了才說，提示條一起等', async () => {
    const ctx = travelCtx({ inspected: [FINALE_FLAG], sceneId: 'sanctum', reduced: true });
    await walkDown(ctx);
    let guarded = true;
    ctx.arrivalGuarded = () => guarded;
    festival.tick(ctx, { now: 0, frozen: false });
    festival.tick(ctx, { now: LIGHTUP_REDUCED_MS, frozen: false });
    expect(festival.snapshot(ctx, {}).festival.phase).toBe('lit');
    expect(ctx.said).toEqual([]);
    expect(ctx.toasts).toEqual([]);
    expect(ctx.game.inspected.has('plaza/__enter')).toBe(false);
    festival.tick(ctx, { now: 950, frozen: false });
    expect(ctx.said).toEqual([]);
    guarded = false;
    festival.tick(ctx, { now: 1000, frozen: false });
    expect(ctx.said).toEqual([{ lines: ['festival.welcome'], speaker: 'scene.plaza.name' }]);
    expect(ctx.order).toEqual(['say', 'toast']);
    expect(ctx.game.inspected.has('plaza/__enter')).toBe(true);
    festival.tick(ctx, { now: 2000, frozen: false });
    expect(ctx.said).toHaveLength(1);
  });

  it('已經點過燈、沒看過這段的舊存檔：不補說，進廣場與「繼續」都沒有對話', async () => {
    for (const before of [
      { v: 3, scene: 'devroom', inspected: ['visited/plaza', FINALE_FLAG] },
      { v: 4, scene: 'devroom', inspected: ['visited/plaza', FINALE_FLAG, FESTIVAL_LIT_FLAG] },
    ]) {
      const save = parseSave(JSON.stringify(before), content);
      expect(save.inspected).toContain(FESTIVAL_LIT_FLAG);
      expect(save.inspected).not.toContain('plaza/__enter');
      const ctx = travelCtx({ inspected: save.inspected, sceneId: 'devroom' });
      await comeBackAll(ctx);
      expect(ctx.said).toEqual([]);
      expect(ctx.toasts).toEqual([]);
      expect(ctx.dialog.show).not.toHaveBeenCalled();
    }
  });
});

describe('點燈的跳過：開頭只吃掉、之後快轉、快轉中再按立刻結束', () => {
  /** 開始點燈（performance.now 與 tick 的 now 用同一個假時鐘）。 */
  function lighting({ reduced = false } = {}) {
    const keys = new EventTarget();
    vi.stubGlobal('addEventListener', keys.addEventListener.bind(keys));
    const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
    const ctx = fakeCtx({ inspected: [FINALE_FLAG], reduced });
    ctx.busy = false;
    festival.onStart(ctx);
    arriveFromShrine(ctx);
    festival.tick(ctx, { now: 0, frozen: false });
    /** @param {number} now */
    const at = (now) => { clock.mockReturnValue(now); };
    /** @param {Event} event */
    const spied = (event) => {
      const prevent = vi.spyOn(event, 'preventDefault');
      const stop = vi.spyOn(event, 'stopImmediatePropagation');
      return { event, prevent, stop };
    };
    const pointer = () => {
      const s = spied(new Event('pointerdown', { cancelable: true }));
      ctx.canvas.dispatchEvent(s.event);
      return s;
    };
    const key = (repeat = false) => {
      const s = spied(Object.assign(new Event('keydown', { cancelable: true }), { key: ' ', repeat }));
      keys.dispatchEvent(s.event);
      return s;
    };
    const state = () => festival.snapshot(ctx, {}).festival;
    return { ctx, at, pointer, key, state };
  }

  it('開頭 0.5 秒內的點擊與按鍵只被吃掉：攔下、不往下傳，仍在點燈、沒有快轉', () => {
    const { ctx, at, pointer, key, state } = lighting();
    at(100);
    for (const press of [pointer(), key()]) {
      expect(press.prevent).toHaveBeenCalled();
      expect(press.stop).toHaveBeenCalled();
    }
    at(SKIP_ARM_MS - 1);
    pointer();
    expect(state()).toMatchObject({ phase: 'lighting', fast: false });
    expect(ctx.busy).toBe(true);
    expect(ctx.said).toEqual([]);
  });

  it('保護時間過後按一下：還在點燈但快轉；過 0.4 秒的 tick 就完成，歡迎的話說一次', () => {
    const { ctx, at, pointer, state } = lighting();
    at(1000);
    const press = pointer();
    expect(press.prevent).toHaveBeenCalled();
    expect(press.stop).toHaveBeenCalled();
    expect(state()).toMatchObject({ phase: 'lighting', fast: true });
    festival.tick(ctx, { now: 1000 + SKIP_FAST_MS - 1, frozen: false });
    expect(state().phase).toBe('lighting');
    festival.tick(ctx, { now: 1000 + SKIP_FAST_MS, frozen: false });
    expect(state().phase).toBe('lit');
    expect(ctx.busy).toBe(false);
    expect(ctx.said).toEqual([{ lines: ['festival.welcome'], speaker: 'scene.plaza.name' }]);
    expect(ctx.toasts).toEqual(['festival.start']);
  });

  it('快轉中再按一下：立刻完成（鍵盤也一樣）', () => {
    const { ctx, at, key, state } = lighting();
    at(700);
    key();
    expect(state().fast).toBe(true);
    at(750);
    key();
    expect(state().phase).toBe('lit');
    expect(ctx.said).toHaveLength(1);
  });

  it('快轉時播到哪是連續的：開始快轉前後不往回跳，之後一路往前到 1', () => {
    const { at, pointer, state } = lighting();
    at(1200);
    const before = state().progress;
    expect(before).toBeCloseTo(1200 / LIGHTUP_MS);
    pointer();
    const after = state().progress;
    expect(after).toBeCloseTo(before);
    let prev = after;
    for (let t = 1200; t <= 1200 + SKIP_FAST_MS; t += 50) {
      at(t);
      const p = state().progress;
      expect(p).toBeGreaterThanOrEqual(prev);
      prev = p;
    }
    expect(prev).toBe(1);
  });

  it('減少動態：保護時間過後按一下直接完成', () => {
    const { at, pointer, state } = lighting({ reduced: true });
    at(300);
    pointer();
    expect(state()).toMatchObject({ phase: 'lighting', reduced: true });
    at(SKIP_ARM_MS + 1);
    pointer();
    expect(state().phase).toBe('lit');
  });

  it('按住不放的重複按鍵不算第二下（但一樣被吃掉）', () => {
    const { at, key, state } = lighting();
    at(800);
    key();
    expect(state().fast).toBe(true);
    at(850);
    const held = key(true);
    expect(held.prevent).toHaveBeenCalled();
    expect(held.stop).toHaveBeenCalled();
    expect(state()).toMatchObject({ phase: 'lighting', fast: true });
  });

  it('點燈中回標題再繼續：從頭播，busy 放開，沒有殘留的監聽與快轉', () => {
    const { ctx, at, pointer, state } = lighting();
    at(900);
    pointer();
    expect(state().fast).toBe(true);
    festival.onStop(ctx);
    expect(ctx.busy).toBe(false);
    expect(state().phase).toBe('preparing');
    expect(state()).toMatchObject({ fast: false, progress: null });
    at(950);
    pointer();
    expect(state().phase).toBe('preparing');
    festival.onStart(ctx);
    festival.tick(ctx, { now: 2000, frozen: false });
    at(2000);
    expect(state()).toMatchObject({ phase: 'lighting', fast: false, progress: 0 });
    at(2100);
    pointer();
    expect(state().fast).toBe(false);
  });

  it('點燈中物件不在互動清單與碰撞裡，完成後才加回去；畫出來的攤位都不帶名牌，光圈碰到才浮現', () => {
    const { ctx, at, state } = lighting();
    const view = (now) => festival.drawOptions(ctx, /** @type {any} */ ({ now, objects: undefined, focus: null }));
    expect(ctx.visible.map(({ id }) => id)).toEqual(KEEP);
    expect(view(500).objects.map(({ id }) => id)).toEqual(KEEP);
    const mid = view(1300).objects.filter(({ id }) => !KEEP.includes(id));
    expect(mid.length).toBeGreaterThan(0);
    expect(mid.every((obj) => obj.hideLabel)).toBe(true);
    expect(mid.map(({ id }) => id)).toContain('stall-omikuji');
    expect(mid.map(({ id }) => id)).not.toContain('festival-bot');
    const late = view(3300).objects.filter(({ id }) => !KEEP.includes(id));
    expect(late.map(({ id }) => id).sort()).toEqual(LATE.slice().sort());
    expect(late.every((obj) => obj.alpha === 1 && obj.hideLabel)).toBe(true);
    at(LIGHTUP_MS);
    festival.tick(ctx, { now: LIGHTUP_MS, frozen: false });
    expect(state().phase).toBe('lit');
    expect(ctx.visible).toEqual(scene.objects);
  });
});
