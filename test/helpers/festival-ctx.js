// 祭典廣場測試共用：場景、假 DOM、假 ctx、記字的假畫布。
import { afterEach, beforeEach, vi } from 'vitest';
import { drawScene } from '../../public/js/engine/render.js';
import festival from '../../public/js/game/features/festival.js';
import plaza from '../../public/js/game/features/plaza.js';
import { content } from './content.js';
import { baseCtx } from './fake-ctx.js';
import { fakeCanvas } from './fake-canvas.js';
import { memoryStorage } from './storage.js';

export const scene = content.scenes.plaza;
export const sanctum = content.scenes.sanctum;
export const shrineObj = (id) => sanctum.objects.find((o) => o.id === id);
export const byId = (id) => scene.objects.find((o) => o.id === id);
export const LATE = ['stall-goldfish', 'stall-shoot', 'stall-omikuji', 'taiko', 'wishpond', 'festival-vending', 'festival-bot',
  'festival-chest', 'festival-cloud', 'festival-wrench', 'ema', 'monument'];
export const KEEP = ['festival-admin', 'door-sanctum', 'door-defend'];
export const PILLARS = sanctum.objects.filter((obj) => obj.zt);

/** 很小的假 DOM（plaza 的面板只用到 createElement、append、className、textContent）。 */
function fakeDocument() {
  const node = (tag) => ({
    tag, className: '', textContent: '', children: [], href: '', target: '', rel: '',
    append(...kids) { this.children.push(...kids); },
  });
  return { createElement: node };
}

/** plaza、festival、event1208 用得到的假 ctx。 */
export function fakeCtx({ inspected = [], ext = {}, reduced = false, sceneId = 'plaza' } = {}) {
  const cards = sceneId === 'sanctum' ? Object.keys(content.cards) : [];
  const ctx = Object.assign(baseCtx({ save: { lang: 'zh-TW', scene: sceneId, inspected, cards, ext }, sceneId }), {
    keepStorage: memoryStorage(),
    canvas: new EventTarget(),
    held: new Set(),
    markInspected: (id, room = ctx.game.sceneId) => ctx.game.inspected.add(`${room}/${id}`),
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
  });
  return ctx;
}

/** 每個測試前後換上假 document，結束後還原並清掉 stub 與 spy（在測試檔最上層呼叫一次）。 */
export function useFakeDocument() {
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
}

export function arriveFromShrine(ctx, { door = true } = {}) {
  ctx.game.sceneId = 'sanctum';
  ctx.game.scene = sanctum;
  if (door) festival.onInteract(ctx, shrineObj('door-plaza'));
  ctx.game.sceneId = 'plaza';
  ctx.game.scene = scene;
  ctx.refreshObjects();
  festival.onEnterScene(ctx, { from: 'sanctum', reason: 'travel' });
}

export function draw(objects, { pos = [320, 318], name = '', room = scene, camera = {} } = {}) {
  const { g, texts } = fakeCanvas();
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
