// @ts-check
// 畫場景。從 zeabur-rpg 的 public/js/draw.js 與 phone.js 拆出單人用得到的部分：
// 背景 → 氣氛粒子（下層）→ 掃描區 → 目標框 → 物件、偵測器、管理員與角色依 y 排前後 → 氣氛粒子（上層）→ 灰塵星星
// → 血條 → 標籤 → 掃描倒數 → 提示箭頭 → 浮字 → 暱稱、碎念 → 表情泡泡。
// 拿掉了魔法陣、別的玩家、帽子。
// drawScene 照上面的步驟拆成具名函式（drawBackground、collectObjects、heroFor、labelPainter…），重播專用的步驟在 render-replay.js。
// 字牌的量法與畫法在 render-tags.js，縮放、鏡頭與座標換算在 render-layout.js。
/** @import { DrawView, Game, SceneObject, Sprites } from '../../../types/ctx' */
import { actorPose, ambientLayers, drawAmbient, drawBurst, emoteFrame } from './motion.js';
import { drawBackgroundEffects } from './background-effects.js';
import { dist } from './geom.js';
import { DOOR_MAT_W, DOOR_MAT_H, drawDoorMark } from './render-doors.js';
import { COLORS } from './palette.js';
import { drawDownloadZone, drawHintTwinkle, drawScanNumbers, drawScanZones, lookOf, pushReplayActors, scanning } from './render-replay.js';
import { clampSpan, overlayInsets, rectsOverlap } from './render-layout.js';
import { drawTag, LABEL_OFFSET_Y, paintTag, PIXEL_FONT_STACK, tagBox } from './render-tags.js';

// 重播專用的畫法搬到 render-replay.js；這三個名字照舊可以從 render.js 匯入
export { CHEST_LOOK, lookOf, scanning } from './render-replay.js';
// 字牌與版面拆到 render-tags.js、render-layout.js；原本從 render.js 匯入的名字照舊可以從這裡匯入
export { drawChip, ensurePixelFont, LABEL_OFFSET_Y, measureTag, paintTag, PIXEL_FONT_STACK, tagBox } from './render-tags.js';
export {
  cameraFor, clampSpan, compactBars, fillScale, fitCanvas, LAPTOP_MIN_RAW, layoutFor, overlayInsets, rectsOverlap, toWorldPoint, viewProjector,
} from './render-layout.js';

const HP_BAR_W = 40;
const HP_BAR_H = 6;
export const FLOAT_MS = 1400;
/** 浮字往上飄的總距離（世界 px）。 */
export const FLOAT_RISE = 14;

const NONE_ELLIPSE_OFFSET_Y = 11;
const NONE_ELLIPSE_W = 22;
const NONE_ELLIPSE_H = 12;
// 門的標記：`mark: "exit"` 背景本來就畫了門或出口，不畫東西，只在靠近時顯示名牌與小箭頭；
// `mark: "mat"` 背景沒有門，畫一塊發光的地墊＋箭頭（`dir` 指出口方向，`tint` 換顏色）。沒有 mark 的照舊畫金色圓圈。
const DOOR_HINT_RADIUS = 80;

/** 標籤跟角色重疊時的不透明度（標籤調淡，看得到底下的角色）。 */
const LABEL_BEHIND_ALPHA = 0.35;
const ZERO_OFFSET = [0, 0];

/**
 * 物件的圖高（世界像素），點選用。`sprite: "none"` 的視覺中心在 (x, y − 11)。
 * @param {SceneObject} obj @param {Sprites | null | undefined} sprites @param {number} [spriteScale]
 */
export function objectHeight(obj, sprites, spriteScale = 1) {
  if (obj.sprite === 'none') return obj.mark === 'mat' ? matSize(obj, sprites, spriteScale)[1] : NONE_ELLIPSE_OFFSET_Y * 2;
  const fr = sprites?.frame?.(/** @type {string} */ (obj.sprite), 0);
  return (fr ? fr.sh : 20) * spriteScale;
}

/**
 * 地墊的大小（世界像素）：有 `markSprite`（手繪的門標記圖）就用圖的寬高，沒有就是程式畫的 28×12。
 * @param {SceneObject} obj @param {Sprites | null | undefined} sprites @param {number} [spriteScale] @returns {[number, number]}
 */
function matSize(obj, sprites, spriteScale = 1) {
  const fr = obj.markSprite ? sprites?.frame?.(obj.markSprite, 0) : null;
  return fr ? [fr.sw * spriteScale, fr.sh * spriteScale] : [DOOR_MAT_W, DOOR_MAT_H];
}

/** 浮字要在角色頭上那一疊（名牌、碎念、表情泡泡）上方多少（世界 px；2 倍時 12 px）。 */
export const FLOAT_HEAD_GAP = 6;

/** 浮字離頭上那一疊的間距（畫布像素）：`FLOAT_HEAD_GAP` 世界 px × 倍率，至少 12。 @param {number} s 倍率 */
export const floatGap = (s) => Math.max(12, Math.round(FLOAT_HEAD_GAP * s));

/**
 * 角色頭上那一疊的框（畫布像素）：上緣＝名牌、碎念、表情泡泡最上面，下緣＝腳底；寬＝其中最寬的。
 * 算法跟 drawScene 第 7、8 步畫名牌與泡泡的位置一樣。
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ name?: string, murmur?: string }} view
 * @param {{ cx: number, top: number, feet: number, cw: number, s: number, bubble?: { sw: number, sh: number } | null }} o
 */
export function headStackBox(ctx, view, { cx, top, feet, cw, s, bubble }) {
  const tagPx = Math.max(8, Math.round(7 * s));
  const tagH = tagPx + Math.max(1, Math.round(1.5 * s)) * 2;
  let y = top;
  let w = cw * s;
  if (view.name) { y -= tagH; w = Math.max(w, tagBox(ctx, view.name, cx, y, tagPx, s).w); }
  if (view.murmur) { y -= tagH + Math.round(2 * s); w = Math.max(w, tagBox(ctx, view.murmur, cx, y, tagPx, s).w); }
  if (bubble) { y -= Math.round(bubble.sh * s); w = Math.max(w, Math.round(bubble.sw * s)); }
  return { x: Math.round(cx - w / 2), y, w: Math.ceil(w), h: Math.max(0, feet - y) };
}

/**
 * 浮字要整組往上推多少（畫布像素，≥ 0）。boxes 是還沒往上飄時的框；
 * 跟 avoid 左右重疊、又不是整個在 avoid 下面的，標上 lifted，推到底邊比 avoid 上緣高 gap。同一組一起推，疊好的行距不變。
 * @param {{ x: number, y: number, w: number, h: number, lifted?: boolean }[]} boxes
 * @param {{ x: number, y: number, w: number, h: number }} avoid @param {number} gap
 */
export function floatLift(boxes, avoid, gap) {
  let dy = 0;
  for (const box of boxes) {
    box.lifted = box.x < avoid.x + avoid.w && box.x + box.w > avoid.x && box.y < avoid.y + avoid.h;
    if (box.lifted) dy = Math.max(dy, box.y + box.h - (avoid.y - gap));
  }
  return dy;
}

/**
 * 這一幀要畫哪些標籤。寬螢幕全部畫；跟鏡頭時只畫離玩家 radius 以內的。
 * 場景設了 `labels: { radius, max }` 時，不管寬窄都只畫 radius 以內、最近的 max 個（面對的那個一定畫）。
 * `labelAlways` 不受距離和名額限制。
 * @param {{ obj: SceneObject, label: string }[]} labels @param {import('./geom.js').Vec} pos 玩家位置
 * @param {{ whole: boolean, focusId?: string, radius: number, near?: { radius?: number, max?: number } }} opts
 */
export function labelsToDraw(labels, pos, { whole, focusId, radius, near }) {
  if (whole && !near) return labels;
  const r = near?.radius ?? radius;
  if (!near?.max) return labels.filter(({ obj }) => obj.labelAlways || obj.id === focusId || dist(pos, [obj.x, obj.y]) <= r);
  const close = labels.map((l) => ({ l, d: dist(pos, [l.obj.x, l.obj.y]) }))
    .filter(({ l, d }) => !l.obj.labelAlways && (l.obj.id === focusId || d <= r));
  close.sort((a, b) => Number(b.l.obj.id === focusId) - Number(a.l.obj.id === focusId) || a.d - b.d);
  const keep = new Set(close.slice(0, near.max).map(({ l }) => l));
  return labels.filter((l) => l.obj.labelAlways || keep.has(l));
}

function prefersReducedMotion() {
  return Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
}

/** 物件 `gray: true` 用的灰階圖，每張圖只轉一次。 @type {WeakMap<object, any>} */
const grayCache = new WeakMap();

/**
 * 把圖轉成灰階（亮度 0.299 R + 0.587 G + 0.114 B，透明度不變）。不能讀像素時（沒有 DOM、跨來源）回傳原圖。
 * @param {any} img
 */
export function grayImage(img) {
  if (!img || typeof document === 'undefined') return img;
  const hit = grayCache.get(img);
  if (hit) return hit;
  let out;
  try {
    const c = document.createElement('canvas');
    c.width = img.naturalWidth || img.width;
    c.height = img.naturalHeight || img.height;
    const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    g.drawImage(img, 0, 0);
    const data = g.getImageData(0, 0, c.width, c.height);
    const px = data.data;
    for (let i = 0; i < px.length; i += 4) {
      const v = Math.round(px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114);
      px[i] = v;
      px[i + 1] = v;
      px[i + 2] = v;
    }
    g.putImageData(data, 0, 0);
    out = c;
  } catch {
    out = img;
  }
  grayCache.set(img, out);
  return out;
}

export { arrowPixels } from './render-doors.js';

/** 背景出口（mark: exit）的名牌只在靠近或面對時畫，除非設了 labelAlways。 @param {SceneObject} obj @param {import('./geom.js').Vec} pos @param {string | undefined} focusId */
export function doorLabelShown(obj, pos, focusId) {
  if (!obj?.door || obj.mark !== 'exit' || obj.labelAlways) return true;
  return obj.id === focusId || dist(pos, [obj.x, obj.y]) <= DOOR_HINT_RADIUS;
}

/**
 * 這一幀畫場景要用的東西（drawScene 開頭算好，傳給每一步）。wx／wy 把世界座標換成畫布像素（s 是一個世界像素佔幾個畫布像素）。
 * ambient 記氣氛粒子這一幀畫了幾顆（下層、上層共用手機的額度）。
 * @typedef {{
 *   ctx: CanvasRenderingContext2D, game: Game, sprites: Sprites | null, view: DrawView,
 *   content: Game['content'], scene: Game['scene'], player: Game['player'], world: Game['content']['world'],
 *   spriteScale: number, now: number, s: number, camX: number, camY: number, viewW: number, viewH: number,
 *   reduced: boolean, objects: SceneObject[], replay: any, rdef: any, scanOn: boolean, motion: any,
 *   wx: (x: number) => number, wy: (y: number) => number,
 *   fxLayer: DrawView['fxLayer'] | null, ambient: { phone: boolean, budget: number, draws: number },
 * }} Frame
 */
/** @typedef {{ y: number, tie: number, draw: () => void }} ReplayActor */
/** @typedef {{ y: number, tie: number, obj: SceneObject, label: string, ring: boolean, alpha: number,
 * fr: ReturnType<Sprites['frame']>, w: number, h: number, topY: number }} Display */
/** @typedef {{ slots: Display[], entities: (Display | ReplayActor)[], actors: ReplayActor[], labels: Display[],
 * tops: Map<string, number>, bars: { x: number, topY: number, ratio: number, color: string }[] }} DrawList */
/** @type {WeakMap<CanvasRenderingContext2D, DrawList>} */
const drawLists = new WeakMap();
/** @typedef {{ fg?: string, fontDelta?: number }} LabelStyle 字級差以世界像素計。 */
/** @typedef {(obj: SceneObject, normallyShown: boolean, frame: Pick<Frame, 'view' | 'player' | 'scene'>) => LabelStyle | null} LabelStyler 回傳 null 隱藏標籤。 */
/**
 * 自己的角色這一幀的位置與姿勢（標籤、浮字、名牌、表情泡泡都要用）。
 * @typedef {{ px: number, py: number, pose: any, cw: number, ch: number, charTop: number, headY: number, hatHeight: number }} Hero
 */

/**
 * 算出這一幀的 Frame。
 * @param {CanvasRenderingContext2D} ctx @param {Game} game @param {Sprites | null} sprites @param {DrawView} view
 * @returns {Frame}
 */
function frameFor(ctx, game, sprites, view) {
  const { content, scene, player } = game;
  const world = content.world;
  const { now, scale, camX, camY, viewW, viewH } = view;
  const dpr = ctx.canvas.width / (viewW * scale) || 1;
  const s = scale * dpr;
  const replay = view.replay ?? null;
  const motion = content.motion
    ? { ...content.motion, emoteDuration: content.emotes?.showMs ?? content.motion.breatheMs }
    : null;
  // 氣氛粒子：寬螢幕畫整個場景的顆數，手機只畫鏡頭裡的幾顆
  const phone = !view.whole;
  return {
    ctx, game, sprites, view, content, scene, player, world, now, s, camX, camY, viewW, viewH, replay, motion,
    spriteScale: world.spriteScale ?? 1,
    reduced: view.reduced ?? prefersReducedMotion(),
    objects: view.objects ?? scene.objects,
    rdef: replay?.def ?? null,
    scanOn: scanning(replay),
    wx: (x) => (x - camX) * s,
    wy: (y) => (y - camY) * s,
    // 特效模組（features/fx.js）給了 view.fxLayer，就由它畫氣氛粒子與灰塵，核心這兩段不畫
    fxLayer: typeof view.fxLayer === 'function' ? view.fxLayer : null,
    ambient: { phone, budget: phone ? motion?.ambient?.phoneDraws ?? 12 : Infinity, draws: 0 },
  };
}

/**
 * 畫場景（每一幀）。步驟的順序就是前後層次，拆成具名函式之前是一整段；重播專用的步驟在 render-replay.js。
 * @param {CanvasRenderingContext2D} ctx
 * @param {Game} game 執行中的遊戲狀態（game.js 的 game）
 * @param {Sprites | null} sprites 圖還沒載好或載不到時是 null
 * @param {DrawView} view 每一幀的選項（game.js 組好、經過 drawOptions 掛鉤；欄位見 types/ui.d.ts）
 * @param {LabelStyler} [styleLabel] 截圖工具可傳入比較用的標籤畫法。
 */
export function drawScene(ctx, game, sprites, view, styleLabel) {
  const f = frameFor(ctx, game, sprites, view);
  drawBackground(f); //                              1. 背景
  drawAmbientPass(f, 'under'); //                       氣氛粒子（下層）
  const scanNumbers = drawScanZones(f); //            1b. 掃描區（重播）
  drawDownloadZone(f); //                             1c. 下載區（重播）
  drawMarker(f); //                                   2. 點地板的目標框
  const { entities, labels, tops, bars } = collectObjects(f, Boolean(styleLabel)); // 3. 物件、偵測器、管理員與角色依 y 排前後
  const hero = heroFor(f);
  drawEntities(f, entities, hero);
  drawAmbientPass(f, 'over'); //                        氣氛粒子（上層）與灰塵星星
  drawBars(f, bars); //                               4a. 血條與翻找進度
  const painter = labelPainter(f, hero, labels, styleLabel); // 4b. 標籤（labelOnTop 的留到第 9 步）
  for (const { obj, label } of painter.shown) if (!obj.labelOnTop) painter.paint(obj, label, false);
  drawScanNumbers(f, scanNumbers); //                 4c. 掃描倒數（重播）
  drawHintTwinkle(f, tops); //                        5. 重播的提示目標閃星星
  drawFocusArrow(f, tops); //                            走得到的那個東西頭上的箭頭
  drawFloats(f, hero); //                             6. 浮字
  const tagTop = drawHeadTags(f, hero); //            7. 暱稱與龍的碎念
  drawBubble(f, hero, tagTop); //                     8. 表情泡泡
  // 9. labelOnTop 的標籤（例如神域的三根柱子）：畫在角色、名牌、舉著的道具之上，不調淡
  for (const { obj, label } of painter.shown) if (obj.labelOnTop) painter.paint(obj, label, true);
}

/** 1. 清畫布、畫背景（沒有背景圖就畫一塊石板色）。 @param {Frame} f */
function drawBackground(f) {
  const { ctx, scene, sprites, now, world, wx, wy } = f;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = 1;
  ctx.fillStyle = COLORS.ink;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const bg = scene.bg ? sprites?.frame?.(scene.bg, now) : null;
  const bx0 = Math.round(wx(0));
  const by0 = Math.round(wy(0));
  const bw = Math.round(wx(world.w)) - bx0;
  const bh = Math.round(wy(world.h)) - by0;
  if (bg) {
    ctx.drawImage(bg.img, bg.sx, bg.sy, bg.sw, bg.sh, bx0, by0, bw, bh);
    f.view.backgroundLayer?.(ctx, bg, [bx0, by0, bw, bh]);
    if (scene.bgFx?.length) drawBackgroundEffects(ctx, scene.bgFx, bg, [bx0, by0, bw, bh], f);
  } else {
    ctx.fillStyle = COLORS.slate;
    ctx.fillRect(bx0, by0, bw, bh);
  }
}

/**
 * 氣氛粒子：'under' 畫在物件與角色之下，'over' 畫在之上（再加互動的灰塵星星）。
 * 有 fxLayer 就交給特效模組；沒有時核心自己畫（減少動態效果時不畫），兩層共用手機的顆數額度。
 * @param {Frame} f @param {'under' | 'over'} pass
 */
function drawAmbientPass(f, pass) {
  const { ctx, view, motion, reduced, scene, game, now, world, wx, wy, s, camX, camY, viewW, viewH, ambient } = f;
  if (f.fxLayer) { f.fxLayer(pass, ctx, view); return; }
  if (!motion || reduced || (pass === 'under' && !scene.ambient)) return;
  const cam = { wx, wy, scale: s, phone: ambient.phone, camX, camY, viewW, viewH, world };
  ambient.draws += drawAmbient(ctx, ambientLayers(motion, scene.ambient), game.sceneId, now, pass === 'over', cam, ambient.budget - ambient.draws);
  if (pass === 'over') drawBurst(ctx, game.visual, motion, now, wx, wy, s);
}

/** 2. 點地板的目標框（白色方框，走到就消失）。 @param {Frame} f */
function drawMarker(f) {
  const { ctx, player, s, wx, wy } = f;
  if (!player.marker) return;
  const [tx, ty] = player.marker;
  const size = Math.round(12 * s);
  ctx.save();
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = COLORS.paper;
  ctx.lineWidth = Math.max(1, Math.round(s));
  ctx.strokeRect(Math.round(wx(tx) - size / 2), Math.round(wy(ty) - size / 2), size, size);
  ctx.restore();
}

/**
 * 3. 場景物件：算出每件的圖、圖頂（tops，給箭頭與星星用）、要畫的標籤、血條，並排進 entities。
 * @param {Frame} f
 */
function collectObjects(f, includeFarDoors = false) {
  const { objects, rdef } = f;
  let list = drawLists.get(f.ctx);
  if (!list) {
    list = { slots: [], entities: [], actors: [], labels: [], tops: new Map(), bars: [] };
    drawLists.set(f.ctx, list);
  }
  const { slots, entities, actors, labels, tops, bars } = list;
  let reorder = slots.length !== objects.length || actors.length > 0;
  slots.length = objects.length;
  actors.length = labels.length = bars.length = 0;
  if (tops.size) tops.clear();
  for (let i = 0; i < objects.length; i++) {
    const obj = objects[i];
    const item = slots[i] ??= { obj, y: NaN, tie: 1, label: '', ring: false, alpha: 1, fr: null, w: 0, h: 0, topY: 0 };
    const y = obj.door && obj.mark === 'mat' ? -Infinity : obj.y;
    if (item.y !== y) reorder = true;
    item.y = y;
    objectDisplay(f, obj, item);
    collectLabel(f, list, item, includeFarDoors);
    const bar = objectBar(obj, item.topY, rdef?.clicks);
    if (bar) bars.push(bar);
  }
  if (rdef) pushReplayActors(f, actors);
  if (reorder || actors.length) {
    // 每次重排都從原本的物件順序開始，避免同 y 時沿用上一幀的前後關係。
    entities.length = 0;
    entities.push(...slots, ...actors);
    entities.sort((a, b) => a.y - b.y || a.tie - b.tie);
  }
  return list;
}

/** 只有箭頭與提示目標會查圖頂。 @param {Frame} f @param {DrawList} list @param {Display} item @param {boolean} includeFarDoors */
function collectLabel({ view, player, replay }, { tops, labels }, item, includeFarDoors) {
  const { obj } = item;
  const focusId = view.focus?.id;
  if (obj.id === focusId || obj.id === replay?.hint) tops.set(obj.id, item.topY);
  if (item.label && !obj.hideLabel && (includeFarDoors || doorLabelShown(obj, player.pos, focusId))) labels.push(item);
}

/** @param {Frame} f @param {SceneObject} obj @param {Display} item */
function objectDisplay({ sprites, spriteScale, now }, obj, item) {
  const look = obj.act ? lookOf(obj, now, sprites?.meta) : null;
  const sprite = look ? look.sprite : obj.sprite;
  item.obj = obj;
  item.label = (look ? look.label : obj.label) ?? '';
  item.alpha = look?.alpha ?? obj.alpha ?? 1;
  item.ring = sprite === 'none';
  if (item.ring) {
    item.fr = null;
    if (obj.mark === 'mat') [item.w, item.h] = matSize(obj, sprites, spriteScale);
    else {
      item.w = NONE_ELLIPSE_W;
      item.h = NONE_ELLIPSE_OFFSET_Y + NONE_ELLIPSE_H / 2;
    }
  } else {
    const fr = item.fr = sprites?.frame?.(/** @type {string} */ (sprite), look?.clock ?? now) ?? null;
    item.w = (fr ? fr.sw : 20) * spriteScale;
    item.h = (fr ? fr.sh : 20) * spriteScale;
  }
  item.topY = obj.y - item.h;
}

/** @param {SceneObject} obj @param {number} topY @param {number} [clicks] */
function objectBar(obj, topY, clicks) {
  if (!obj.act || obj.cleared) return null;
  if (Number.isFinite(obj.maxHp)) {
    const ratio = /** @type {number} */ (obj.hp) / /** @type {number} */ (obj.maxHp);
    return { x: obj.x, topY, ratio, color: ratio < 0.5 ? COLORS.gold : COLORS.lime };
  }
  if (obj.searched && !obj.done && clicks) return { x: obj.x, topY, ratio: obj.searched / clicks, color: COLORS.gold };
  return null;
}

/**
 * 畫一件物件：`sprite: "none"` 畫門的標記；有圖畫圖（alpha、gray）；圖還沒載好畫一塊鋼灰色。
 * @param {Frame} f @param {Display} item
 */
function drawObject(f, { obj, ring, alpha, fr, w, h, topY }) {
  const { ctx, s, wx, wy } = f;
  if (ring) {
    drawDoorRing(f, obj);
  } else if (fr) {
    if (alpha !== 1) {
      ctx.save();
      ctx.globalAlpha = alpha;
    }
    ctx.drawImage(obj.gray ? grayImage(fr.img) : fr.img, fr.sx, fr.sy, fr.sw, fr.sh, // gray：灰階
      Math.round(wx(obj.x - w / 2)), Math.round(wy(topY)), Math.round(w * s), Math.round(h * s));
    if (alpha !== 1) ctx.restore();
  } else {
    ctx.fillStyle = COLORS.steel;
    ctx.fillRect(Math.round(wx(obj.x - w / 2)), Math.round(wy(topY)), Math.round(w * s), Math.round(h * s));
  }
}

/** `sprite: "none"` 的物件：門有 mark 就畫門的標記；沒有 mark 的畫金色橢圓環。 @param {Frame} f @param {SceneObject} obj */
function drawDoorRing(f, obj) {
  const { ctx, game, player, view, s, now, reduced, wx, wy, sprites, spriteScale } = f;
  const locked = obj.door && game.doorOpen && !game.doorOpen(obj);
  const near = obj.id === view.focus?.id || dist(player.pos, [obj.x, obj.y]) <= DOOR_HINT_RADIUS;
  if (obj.door && drawDoorMark(ctx, obj, { wx, wy, s, now, reduced, locked, near, sprites, spriteScale })) return;
  // 沒有 mark 的門：在 (x, y − 11) 畫金色橢圓環，每 600 ms 明暗交替；鎖著的門畫灰色
  const bright = reduced || Math.floor(now / 600) % 2 === 0;
  ctx.save();
  ctx.globalAlpha = locked ? 0.6 : bright ? 1 : 0.35;
  ctx.strokeStyle = locked ? COLORS.steel : COLORS.gold;
  ctx.lineWidth = Math.max(1, Math.round(s));
  ctx.beginPath();
  ctx.ellipse(Math.round(wx(obj.x)), Math.round(wy(obj.y - NONE_ELLIPSE_OFFSET_Y)),
    Math.round(NONE_ELLIPSE_W / 2 * s), Math.round(NONE_ELLIPSE_H / 2 * s), 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/**
 * 3. 自己的角色（重播時是半透明的攻擊者影子）：算姿勢、圖、頭頂與舉著的道具，供依深度插入。
 * @param {Frame} f @returns {Hero & { charFr: ReturnType<Sprites['charFrame']>, hatFr: ReturnType<Sprites['frame']> }}
 */
function heroFor(f) {
  const { content, player, game, view, motion, sprites, spriteScale, now, reduced, world } = f;
  const [px, py] = player.pos;
  const object = player.actObj ?? null;
  const actor = { id: 'player', pos: player.pos, moving: player.moving, heading: player.heading };
  const pose = motion
    ? actorPose(game.visual, motion, actor, object, now, reduced, world.speed)
    : { face: 'left', sx: 1, sy: 1, offsetX: 0, offsetY: 0, lift: 0, alpha: 1, bubble: '', bubbleAge: 0, moving: player.moving };
  const kind = view.kind ?? content.player.kind;
  const charFr = sprites?.charFrame?.(kind, content.player.hue ?? 0, { moving: player.moving, now }) ?? null;
  const cw = (charFr ? charFr.sw : 32) * spriteScale;
  const ch = (charFr ? charFr.sh : 32) * spriteScale;
  const charTop = py + pose.offsetY - pose.lift - ch * pose.sy;
  const headY = charTop + (charFr?.headTop ?? 0) * spriteScale * pose.sy;
  // 舉在頭上的道具（features/eggs.js 的 drawOptions 給 view.hat）：sink 是底部壓進頭頂多少（負的＝浮在頭上）
  const hatFr = view.hat ? sprites?.frame?.(view.hat.sprite, now) ?? null : null;
  const hatHeight = hatFr ? (hatFr.sh - (view.hat?.sink ?? 0)) * spriteScale : 0;
  return { px, py, pose, cw, ch, charTop, headY, hatHeight, charFr, hatFr };
}

/** 玩家原為 tie 2，接在同 y 的重播角色（0）與場景物件（1）之後。
 * @param {Frame} f @param {DrawList['entities']} entities @param {ReturnType<typeof heroFor>} hero */
function drawEntities(f, entities, hero) {
  let i = 0;
  for (; i < entities.length && entities[i].y <= hero.py; i++) drawEntity(f, entities[i]);
  drawHeroSprite(f, hero, hero.charFr);
  if (hero.hatFr) drawHat(f, hero, hero.hatFr);
  for (; i < entities.length; i++) drawEntity(f, entities[i]);
}

/** @param {Frame} f @param {Display | ReplayActor} entity */
function drawEntity(f, entity) {
  if ('draw' in entity) entity.draw();
  else drawObject(f, entity);
}

/** 角色的影子與圖（朝向跟圖相反時左右翻）。 @param {Frame} f @param {Hero} hero @param {any} charFr */
function drawHeroSprite(f, { px, py, pose, cw, ch, charTop }, charFr) {
  const { ctx, view, motion, reduced, content, s, wx, wy } = f;
  const flipX = pose.face !== (content.motion?.faces ?? 'left');
  const alpha = pose.alpha * (view.playerAlpha ?? 1);
  const shadow = motion && !reduced;
  const save = alpha !== 1 || flipX || shadow || !charFr;
  if (save) ctx.save();
  if (alpha !== 1) ctx.globalAlpha = alpha;
  if (shadow) {
    const shrink = 1 - Math.min(0.55, pose.lift / (motion.dropPx * 2));
    ctx.fillStyle = 'rgba(0, 0, 0, 0.27)';
    ctx.beginPath();
    ctx.ellipse(wx(px), wy(py), cw * s * 0.3 * shrink, cw * s * 0.08 * shrink, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const destW = Math.round(cw * pose.sx * s);
  const destH = Math.round(ch * pose.sy * s);
  const destY = Math.round(wy(charTop));
  if (charFr) {
    if (flipX) {
      ctx.translate(Math.round(wx(px + pose.offsetX)), 0);
      ctx.scale(-1, 1);
      ctx.drawImage(charFr.img, charFr.sx, charFr.sy, charFr.sw, charFr.sh, Math.round(-destW / 2), destY, destW, destH);
    } else {
      ctx.drawImage(charFr.img, charFr.sx, charFr.sy, charFr.sw, charFr.sh,
        Math.round(wx(px + pose.offsetX - cw * pose.sx / 2)), destY, destW, destH);
    }
  } else {
    ctx.fillStyle = COLORS.lime;
    ctx.fillRect(Math.round(wx(px - cw / 2)), destY, destW, destH);
  }
  if (save) ctx.restore();
}

/** 舉在頭上的道具（舉著時慢慢上下晃）。 @param {Frame} f @param {Hero} hero @param {any} hatFr */
function drawHat(f, { px, pose, headY, hatHeight }, hatFr) {
  const { ctx, view, reduced, now, spriteScale, s, wx, wy } = f;
  const w = hatFr.sw * spriteScale * s;
  const bob = view.hat?.held && !reduced ? Math.round(0.5 + 0.5 * Math.sin(now / 420)) : 0;
  const alpha = pose.alpha * (view.playerAlpha ?? 1);
  if (alpha !== 1) {
    ctx.save();
    ctx.globalAlpha = alpha;
  }
  ctx.drawImage(hatFr.img, hatFr.sx, hatFr.sy, hatFr.sw, hatFr.sh, Math.round(wx(px + pose.offsetX) - w / 2),
    Math.round(wy(headY - hatHeight - bob)), Math.round(w), Math.round(hatFr.sh * spriteScale * s));
  if (alpha !== 1) ctx.restore();
}

/**
 * 4a. 血條與翻找進度（原版的血條：深色底、綠色，剩一半以下變金色）。
 * @param {Frame} f @param {{ x: number, topY: number, ratio: number, color: string }[]} bars
 */
function drawBars(f, bars) {
  const { ctx, s, wx, wy } = f;
  for (const bar of bars) {
    const bwPx = Math.round(HP_BAR_W * s);
    const bhPx = Math.round(HP_BAR_H * s);
    const border = Math.max(1, Math.round(s));
    const x0 = Math.round(wx(bar.x) - bwPx / 2);
    const y0 = Math.round(wy(bar.topY - (HP_BAR_H + 2)));
    ctx.fillStyle = COLORS.ink;
    ctx.fillRect(x0, y0, bwPx, bhPx);
    ctx.fillStyle = bar.color;
    ctx.fillRect(x0 + border, y0 + border, Math.round(Math.max(0, bwPx - border * 2) * Math.max(0, Math.min(1, bar.ratio))),
      Math.max(1, bhPx - border * 2));
  }
}

/**
 * 4b、9. 標籤：寬螢幕全部畫；跟鏡頭時只畫離自己 labelRadius 以內的（免得疊在一起）。場景設了 labels 時只畫靠近的（labelsToDraw）。
 * 標籤夾在看得到的範圍裡（寬螢幕時躲開疊在場景上下緣的兩條列），跟角色重疊時調淡。
 * 回傳這一幀要畫的標籤（shown）與畫一個標籤的函式（paint）。
 * @param {Frame} f @param {Hero} hero @param {{ obj: SceneObject, label: string }[]} labels
 * @param {LabelStyler} [styleLabel]
 */
function labelPainter(f, { px, py, pose, cw, charTop }, labels, styleLabel) {
  const { ctx, content, view, player, scene, camY, viewH, s, wx, wy } = f;
  const baseFont = content.world.labelPx ?? 8;
  const labelRadius = content.world.labelRadius ?? 80;
  const inset = overlayInsets(view);
  const edge = Math.max(1, Math.round(s));
  const labelMinY = Math.round(wy(camY + inset.top)) + edge;
  const labelMaxY = Math.round(wy(camY + viewH - inset.bottom)) - edge;
  const playerBox = { x: wx(px + pose.offsetX - cw / 2), y: wy(charTop), w: cw * s, h: (py - charTop) * s };
  const candidates = styleLabel ? labels.filter(({ obj }) => doorLabelShown(obj, player.pos, view.focus?.id)) : labels;
  const shown = labelsToDraw(candidates, player.pos, { whole: view.whole, focusId: view.focus?.id, radius: labelRadius, near: scene.labels });
  const styles = styleLabel && new Map(labels.map((item) => [item.obj, styleLabel(item.obj, shown.includes(item), f)]));
  const paint = (/** @type {SceneObject} */ obj, /** @type {string} */ label, /** @type {boolean} */ onTop) => {
    const focused = view.focus?.id === obj.id;
    const style = styles?.get(obj);
    const labelFontPx = Math.max(8, Math.round((baseFont + (style?.fontDelta ?? 0)) * s));
    const text = view.t(label);
    const [ldx, ldy] = obj.labelOffset ?? ZERO_OFFSET; // 場景可把標籤挪到背景裡那件東西身上
    const x = wx(obj.x + ldx);
    const y = wy(obj.y + LABEL_OFFSET_Y + ldy);
    // 常駐名牌跟著場景捲出畫面，避免入口在鏡頭外時名牌黏在畫布邊緣。
    if (obj.labelAlways && !view.whole && (x < 0 || x >= ctx.canvas.width || y < 0 || y >= ctx.canvas.height)) return;
    const box = tagBox(ctx, text, x, y, labelFontPx, s);
    box.x = clampSpan(box.x, box.w, edge, ctx.canvas.width - edge);
    box.y = clampSpan(box.y, box.h, labelMinY, labelMaxY);
    // labelOnTop 疊到角色身上時挪到腳下（不蓋住角色、也不調淡）；其他標籤照舊調淡
    if (onTop && rectsOverlap(box, playerBox)) box.y = clampSpan(Math.round(playerBox.y + playerBox.h) + edge, box.h, labelMinY, labelMaxY);
    // 選中（金色）的標籤是玩家最需要讀的，重疊時也不調淡
    const faded = !onTop && !focused && rectsOverlap(box, playerBox);
    if (faded) {
      ctx.save();
      ctx.globalAlpha = LABEL_BEHIND_ALPHA;
    }
    paintTag(ctx, text, box, focused ? { bg: COLORS.gold, fg: COLORS.ink } : style ?? undefined);
    if (faded) ctx.restore();
  };
  return { shown: styles ? labels.filter(({ obj }) => styles.get(obj)) : shown, paint };
}

/** 5. 走得到的那個東西：頭上一個上下跳的金色箭頭（深色外框）。 @param {Frame} f @param {Map<string, number>} tops */
function drawFocusArrow(f, tops) {
  const { ctx, view, reduced, now, s, wx, wy } = f;
  if (!view.focus) return;
  const top = tops.get(view.focus.id) ?? view.focus.y - 20;
  const bob = reduced ? 0 : Math.round(Math.sin(now / 180) * 1.5);
  const ax = Math.round(wx(view.focus.x));
  const u = Math.max(1, Math.round(s));
  const y0 = Math.round(wy(top - 4 + bob)) - 6 * u;
  ctx.fillStyle = COLORS.ink;
  ctx.fillRect(ax - 5 * u, y0 - u, 10 * u, u);
  for (let row = 0; row < 4; row++) ctx.fillRect(ax - (5 - row) * u, y0 + row * u, (5 - row) * 2 * u, u);
  ctx.fillRect(ax - u, y0 + 4 * u, 2 * u, u);
  ctx.fillStyle = COLORS.gold;
  for (let row = 0; row < 4; row++) ctx.fillRect(ax - (4 - row) * u, y0 + row * u, (4 - row) * 2 * u, u);
}

/** 角色頭上的表情泡泡圖（沒有就是 null）。 @param {Frame} f @param {Hero} hero */
function bubbleFrame(f, hero) {
  return hero.pose.bubble && f.motion ? emoteFrame(f.sprites, f.content, hero.pose.bubble) : null;
}

/**
 * 一個浮字的框，夾進畫面看得到的範圍：長的台詞（例如系統管理員的「謝謝你整理經過，下次會更早發現」）站在畫面邊緣時
 * 不會被右邊或左邊切掉，寬螢幕時也不會鑽進上方的條列底下。
 * @param {Frame} f @param {{ x: number, y: number, text: string }} fl @param {number} floatPx
 */
export function floatBox(f, fl, floatPx) {
  const { ctx, view, s, wx, wy, camY } = f;
  const box = tagBox(ctx, fl.text, wx(fl.x), wy(fl.y - 46), floatPx, s);
  const edge = Math.max(1, Math.round(s));
  box.x = clampSpan(box.x, box.w, edge, ctx.canvas.width - edge);
  box.y = Math.max(box.y, Math.round(wy(camY + overlayInsets(view).top)) + edge + Math.round(FLOAT_RISE * s));
  return box;
}

/**
 * 6. 浮字：從物件上方往上飄，慢慢淡出。
 * 跟角色（含頭上的名牌、碎念、表情泡泡）左右重疊的浮字，整組推到最上面那一個的上方 FLOAT_HEAD_GAP。
 * @param {Frame} f @param {Hero} hero
 */
function drawFloats(f, hero) {
  const { ctx, view, now, reduced, s, wx, wy } = f;
  if (!view.floats?.length) return;
  const { px, py, cw, headY, hatHeight } = hero;
  const floatPx = Math.max(8, Math.round(8 * s));
  const floatBoxes = view.floats.filter((fl) => now - fl.at >= 0 && now - fl.at <= FLOAT_MS)
    .map((fl) => ({ fl, box: floatBox(f, fl, floatPx) }));
  const floatDy = floatBoxes.length
    ? floatLift(floatBoxes.map((b) => b.box), headStackBox(ctx, view, { cx: wx(px), top: wy(headY - 3 - hatHeight), feet: wy(py), cw, s,
      bubble: bubbleFrame(f, hero) }), floatGap(s))
    : 0;
  for (const { fl, box } of floatBoxes) {
    const age = now - fl.at;
    const rise = reduced ? 0 : age / FLOAT_MS * FLOAT_RISE;
    ctx.font = `${floatPx}px ${PIXEL_FONT_STACK}`;
    const alpha = Math.min(1, (FLOAT_MS - age) / 400);
    if (alpha !== 1) {
      ctx.save();
      ctx.globalAlpha = alpha;
    }
    paintTag(ctx, fl.text, { ...box, y: Math.round(box.y - (box.lifted ? floatDy : 0) - rise * s) },
      { bg: 'rgba(26, 28, 44, 0.88)', fg: fl.color ?? COLORS.paper });
    if (alpha !== 1) ctx.restore();
  }
}

/** 7. 暱稱（淺綠名牌）與龍的碎念（金色字），由下往上疊。回傳最上面的上緣（畫布 y，表情泡泡疊在它上面）。 @param {Frame} f @param {Hero} hero */
function drawHeadTags(f, { px, headY, hatHeight }) {
  const { ctx, view, s, wx, wy } = f;
  const tagPx = Math.max(8, Math.round(7 * s));
  let tagTop = wy(headY - 3 - hatHeight);
  if (view.name) {
    const tagH = tagPx + Math.max(1, Math.round(1.5 * s)) * 2;
    tagTop -= tagH;
    drawTag(ctx, view.name, wx(px), tagTop, tagPx, s, { bg: COLORS.lime, fg: COLORS.ink });
  }
  if (view.murmur) {
    const tagH = tagPx + Math.max(1, Math.round(1.5 * s)) * 2;
    tagTop -= tagH + Math.round(2 * s);
    drawTag(ctx, view.murmur, wx(px), tagTop, tagPx, s, { fg: COLORS.gold });
  }
  return tagTop;
}

/** 8. 表情泡泡（從小長大、快結束時淡出；zz 一直在）。 @param {Frame} f @param {Hero} hero @param {number} tagTop */
function drawBubble(f, hero, tagTop) {
  const { ctx, motion, reduced, s, wx } = f;
  const { px, pose } = hero;
  const bubble = bubbleFrame(f, hero);
  if (!bubble) return;
  const persistent = pose.bubble === 'zz';
  const fraction = persistent || reduced ? 1 : Math.min(1, 0.4 + pose.bubbleAge / motion.lungeMs);
  const w = Math.round(bubble.sw * s * fraction);
  const h = Math.round(bubble.sh * s * fraction);
  const alpha = persistent ? 1 : Math.min(1, Math.max(0, (motion.emoteDuration - pose.bubbleAge) / motion.shakeMs));
  if (alpha !== 1) {
    ctx.save();
    ctx.globalAlpha = alpha;
  }
  ctx.drawImage(bubble.img, bubble.sx, bubble.sy, bubble.sw, bubble.sh,
    Math.round(wx(px) - w / 2), Math.round(tagTop - h), w, h);
  if (alpha !== 1) ctx.restore();
}

/**
 * 龍的碎念：靠近線索時「聞到謊言」，不然每 murmurEveryMs 說一句、說 murmurMs 那麼久。回傳鍵名或空字串。
 * @param {any} dragon content.dragon
 * @param {SceneObject[]} objects 這個場景看得到的物件
 * @param {[number, number]} pos
 * @param {number} now
 * @param {(id: string) => boolean} [found] 線索已經調查過了就不再聞
 */
export function dragonMurmur(dragon, objects, pos, now, found = () => false) {
  if (!dragon) return '';
  if (dragon.sniff && dragon.sniffRadius > 0) {
    for (const obj of objects) {
      if (obj.dragon && !found(obj.id) && dist(pos, [obj.x, obj.y]) <= dragon.sniffRadius) return dragon.sniff;
    }
  }
  const { murmurs, murmurEveryMs, murmurMs } = dragon;
  if (!murmurs?.length || !(murmurEveryMs > 0) || !(murmurMs > 0)) return '';
  const slot = Math.floor(now / murmurEveryMs);
  if (now % murmurEveryMs >= murmurMs) return '';
  return murmurs[slot % murmurs.length];
}
