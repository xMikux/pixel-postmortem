// @ts-check
// 角色動作與粒子：單人角色的朝向、走路、落地、待機與表情泡泡，互動動作（調查、開門、說話、玩玩具、撿彩蛋），
// 走路揚起的小粒子，以及場景的氣氛粒子（沒有特效模組時由核心畫）。
/** @import { Content, Scene, SceneObject, Sprites, Vec } from '../../../types/ctx' */
import { clamp } from './util.js';

/** `motion.json` 的 `motion`（`content.motion`）。 @typedef {NonNullable<Content['motion']>} MotionConfig */
/** 畫面用的動作設定：`render.js` 的 `frameFor` 在 `content.motion` 加上表情顯示時間。 @typedef {MotionConfig & { emoteDuration: number }} MotionView */
/**
 * 氣氛粒子的一層。schema 還沒有的欄位（`dot`、煙火的 `rays`／`phoneRays`）照原本程式讀的樣子列成選填。
 * @typedef {MotionConfig['ambient']['types'][string][number] & { dot?: number, rays?: number, phoneRays?: number }} AmbientLayer
 */
/**
 * 玩家角色這一刻的輸入（`render.js` 的 `heroFor` 從 `game.player` 組出來給 `actorPose`）：
 * 站在哪、有沒有在走、往哪個點走（在走、而且目標不在腳下才算移動）。
 * @typedef {{ id: string, pos: Vec, moving: boolean, heading: Vec | null | undefined }} MotionActor
 */
/** 畫世界的座標轉換（世界座標 → 畫布像素）。 @typedef {(v: number) => number} Project */
/** `ctx.world` 之中這裡用到的兩個欄位。 @typedef {{ w: number, h: number }} WorldSize */
/**
 * 畫氣氛粒子用的鏡頭與投影：世界座標轉畫布像素（wx、wy）、每世界像素幾個畫布像素（scale）、是不是手機那一級（phone）、
 * 看得到的世界範圍（camX、camY、viewW、viewH），以及世界大小（world）。呼叫端每次呼叫 drawAmbient 建一個，所有粒子共用。
 * @typedef {{ wx: Project, wy: Project, scale: number, phone: boolean, camX: number, camY: number, viewW: number, viewH: number, world: WorldSize }} AmbientView
 */
/** 角色的動畫記憶（`actorPose` 每幀更新）。 @typedef {{
 *   arrived: number, face: string, moving: boolean, landing: number | null,
 *   travel: number, position: Vec, positionAt: number, idleIntervals: number[], idlePeriod: number,
 *   effectAt: MotionAction | null, dust: boolean, seed: number
 * }} ActorMemory */
/** `actorPose` 算出來的姿勢。 @typedef {{ moving: boolean, face: string, offsetX: number, offsetY: number, lift: number, sx: number, sy: number, alpha: number, bubble: string, bubbleAge: number }} ActorPose */

const TAU = Math.PI * 2;
/** @type {Map<string, { durations: number[], cycle: number }>} */
const fireworksSchedules = new Map();

/** @param {string} key */
function hashMotion(key) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** @param {string} key */
function unit(key) { return hashMotion(key) / 2 ** 32; }

/** @param {string | undefined} previous @param {number} dx @param {string} [nativeFacing] */
function facingFor(previous, dx, nativeFacing = 'left') {
  return dx > 0 ? 'right' : dx < 0 ? 'left' : previous ?? nativeFacing;
}

/**
 * 走路、落地、彩蛋的小粒子（burst 放進來，畫完過期就丟；features/fx.js 開著時會收走、換成自己的特效）。
 * @typedef {{ kind: string, x: number, y: number, at: number, lifetime: number, dx: number, dy: number }} MotionParticle
 */
/**
 * 角色正在做的動作：look（調查）、open（開門）、talk（說話）、toy（玩玩具）、egg（撿到彩蛋）。
 * @typedef {{ id: string, action: string, at: number, object?: string }} MotionAction
 */
/**
 * @returns {{ actors: Map<string, ActorMemory>, actions: Map<string, MotionAction>, particles: MotionParticle[] }}
 */
export function createMotionState() {
  return { actors: new Map(), actions: new Map(), particles: [] };
}

/** @param {Sprites | null | undefined} sprites @param {Pick<Content, 'emotes'>} show @param {string} face */
export function emoteFrame(sprites, show, face) {
  const index = show.emotes?.order.indexOf(face) ?? -1;
  if (index < 0) return null;
  return sprites?.frame?.('emotes', index * 1000 / (sprites.meta?.('emotes')?.fps || 1)) ?? null;
}

/**
 * 小蟲這一趟跑哪一塊可走矩形。只有一塊（[x, y, w, h]）就是它；
 * 多塊（[[x, y, w, h], …]）時，從寬度至少是最寬那塊一半的矩形裡，照這一趟的 key 挑一塊（同一趟永遠同一塊）。
 * @param {any} walk @param {string} key @returns {number[] | null}
 */
export function runnerLane(walk, key) {
  if (!Array.isArray(walk) || !walk.length) return null;
  if (!Array.isArray(walk[0])) return walk;
  const rects = walk.filter((r) => Array.isArray(r) && r.length >= 4 && r[2] > 0 && r[3] > 0);
  if (!rects.length) return null;
  const widest = Math.max(...rects.map((r) => r[2]));
  const lanes = rects.filter((r) => r[2] >= widest / 2);
  return lanes[Math.min(lanes.length - 1, Math.floor(unit(key + ':rect') * lanes.length))];
}

/** @param {Pick<Content, 'eggs'>} show @param {Pick<Scene, 'walk'>} scene @param {string} sceneId @param {number} now */
export function runnerAt(show, scene, sceneId, now) {
  const rules = show.eggs?.runner;
  if (!rules?.speed || !rules.everyMs || !scene.walk) return null;
  const key = sceneId + ':' + Math.floor(now / rules.everyMs);
  const lane = runnerLane(scene.walk, key);
  if (!lane) return null;
  const [left, top, width, height] = lane;
  const elapsed = now % rules.everyMs;
  const progress = elapsed * rules.speed / (1000 * width);
  if (progress > 1) return null;
  const right = unit(key + ':direction') < 0.5;
  return { x: left + width * (right ? progress : 1 - progress),
    y: top + height * unit(key + ':lane'), right, sprite: rules.sprite };
}

// 一次閃爍顯示的時間：twinkle 是 6 格、每秒 10 格，整段 600ms；閃爍間隔改短也照樣播完整段
const EGG_PULSE_MS = 600;

/** @param {Pick<Content, 'eggs'>} show @param {{ id: string }} obj @param {number} now @param {boolean} reduced */
export function eggPulse(show, obj, now, reduced) {
  const period = show.eggs?.hintEveryMs;
  if (!period) return null;
  if (reduced) return 0;
  const phase = (now + hashMotion(obj.id) % period) % period;
  return phase < Math.min(EGG_PULSE_MS, period) ? phase : null;
}

/** @param {{ particles: MotionParticle[] }} visual @param {MotionConfig} m @param {boolean} reduced @param {string} kind @param {number} x @param {number} y @param {number} at */
export function burst(visual, m, reduced, kind, x, y, at) {
  if (reduced || !m.maxParticles) return;
  const count = kind === 'dust' ? Math.round(m.stepPx / m.lungePx)
    : kind === 'egg' ? Math.round(m.stepPx / m.hopPx) * 2 : Math.round(m.stepPx / m.hopPx);
  const lifetime = kind === 'dust' ? m.dropMs : m.jumpMs;
  for (let i = 0; i < count; i++) {
    const a = TAU * i / count;
    visual.particles.push({ kind, x, y, at, lifetime, dx: Math.cos(a), dy: Math.sin(a) });
  }
  const burstBudget = m.maxParticles - 2 * Math.floor(m.maxParticles / 7);
  if (visual.particles.length > burstBudget) {
    visual.particles.splice(0, visual.particles.length - burstBudget);
  }
}

/**
 * 走路：朝向跟著水平方向，累計走過的距離（每 stepPx 揚一次灰塵），停下的那一幀記落地、揚灰塵。回傳這一幀在不在移動。
 * @param {{ particles: MotionParticle[] }} visual @param {MotionView} m @param {ActorMemory} memory
 * @param {MotionActor} actor @param {number} now @param {boolean} reduced @param {number} speed
 */
function updateWalk(visual, m, memory, actor, now, reduced, speed) {
  const position = actor.pos;
  const [x, y] = position;
  const to = actor.moving && actor.heading ? actor.heading : position;
  const dx = to[0] - x, dy = to[1] - y;
  const moving = Math.hypot(dx, dy) > 0;
  memory.face = facingFor(memory.face, dx, m.faces);
  const before = Math.floor(memory.travel / m.stepPx);
  if (moving || memory.moving) {
    const delta = Math.hypot(x - memory.position[0], y - memory.position[1]);
    const plausible = Math.max(m.stepPx, speed * (now - memory.positionAt) / 1000);
    memory.travel = delta <= plausible ? memory.travel + delta : 0;
  }
  memory.position = position;
  memory.positionAt = now;
  if (memory.moving && !moving) {
    memory.landing = now;
    burst(visual, m, reduced, 'dust', x, y, now);
  }
  memory.moving = moving;
  if (moving && Math.floor(memory.travel / m.stepPx) > before) burst(visual, m, reduced, 'dust', x, y, now);
  return moving;
}

/** 互動動作會轉身面向物件、往物件撲一下的那幾種。 */
const REACH_ACTIONS = ['open', 'toy', 'look', 'talk'];

/** 動作開始到現在幾毫秒（沒有動作時是無限大）。 @param {MotionAction | undefined} act @param {number} now */
const actionAge = (act, now) => now - (act?.at ?? -Infinity);

/** @param {{ particles: MotionParticle[] }} visual @param {MotionView} m @param {ActorMemory} memory @param {MotionAction} act
 * @param {SceneObject | null | undefined} object @param {number} now @param {boolean} reduced */
function markActorAction(visual, m, memory, act, object, now, reduced) {
  if (memory.effectAt === act) return;
  const effectAge = actionAge(act, now);
  const [x, y] = memory.position;
  memory.effectAt = act;
  if (object && REACH_ACTIONS.includes(act.action)) {
    memory.face = facingFor(memory.face, object.x - x, m.faces);
  }
  if (act.action === 'toy' && object?.toy?.fx && effectAge < m.jumpMs) {
    burst(visual, m, reduced, object.toy.fx, object.x, object.y - m.hopPx, now);
  }
  if (act.action === 'egg') burst(visual, m, reduced, 'egg', x, y - m.hopPx, now);
  if (act.action === 'open') burst(visual, m, reduced, 'impact', x, y - m.jumpPx, now);
}

/**
 * 待機：每隔 idleActMs 做一個小動作（冒音符、轉身、原地跳），由角色 id 決定節奏。
 * @param {MotionView} m @param {ActorMemory} memory @param {boolean} moving @param {number} now @param {boolean} reduced @returns {ActorPose}
 */
function restingPose(m, memory, moving, now, reduced) {
  let face = memory.face;
  let lift = 0;
  let bubble = '';
  let bubbleAge = 0;
  const clock = now + memory.seed % memory.idlePeriod;
  let idleOffset = clock % memory.idlePeriod;
  let idleIndex = 0;
  while (idleOffset >= memory.idleIntervals[idleIndex]) {
    idleOffset -= memory.idleIntervals[idleIndex++];
  }
  const idleMove = (memory.seed + Math.floor(clock / memory.idlePeriod) + idleIndex) % 3;
  if (!moving && idleOffset >= 0 && idleOffset < m.shakeMs * 2) {
    if (idleMove === 2) { bubble = 'note'; bubbleAge = idleOffset; }
    if (!reduced && idleMove === 1) face = face === 'left' ? 'right' : 'left';
    if (!reduced && idleMove === 0 && idleOffset < m.jumpMs) lift = m.hopPx * Math.sin(Math.PI * idleOffset / m.jumpMs);
  }
  return { moving, face, offsetX: 0, offsetY: 0, lift, sx: 1, sy: 1, alpha: 1, bubble, bubbleAge };
}

/** @param {MotionView} m @param {Vec} position @param {ActorPose} pose @param {MotionAction} act
 * @param {number} effectAge @param {SceneObject | null | undefined} object */
function animateAction(m, position, pose, act, effectAge, object) {
  const [x, y] = position;
  const hitPhase = effectAge / m.lungeMs;
  if (object && hitPhase < 1 && REACH_ACTIONS.includes(act.action)) {
    const ax = object.x - x, ay = object.y - y, distance = Math.hypot(ax, ay) || 1;
    const strike = m.lungePx * Math.sin(Math.PI * hitPhase);
    pose.offsetX += strike * ax / distance;
    pose.offsetY += strike * ay / distance;
  }
  if (act.action === 'open' && effectAge < m.jumpMs) {
    pose.lift += m.jumpPx * Math.sin(Math.PI * (effectAge / m.jumpMs));
  }
}

/** 剛出現時從上面落下的進度（0..1）。 @param {MotionView} m @param {ActorMemory} memory @param {number} now */
const arrivalAt = (m, memory, now) => clamp((now - memory.arrived) / m.dropMs);

/** @param {MotionView} m @param {ActorMemory} memory @param {ActorPose} pose @param {number} now
 * @param {MotionAction | undefined} act @param {SceneObject | null | undefined} object */
function animatePose(m, memory, pose, now, act, object) {
  const arrival = arrivalAt(m, memory, now);
  const effectAge = actionAge(act, now);
  const phase = memory.travel / m.stepPx % 1;
  if (pose.moving) {
    pose.lift = Math.sin(Math.PI * phase) * m.hopPx;
    pose.sy += -Math.cos(TAU * phase) * m.squash;
  } else {
    pose.sy += (1 + Math.sin(TAU * (now + memory.seed % m.breatheMs) / m.breatheMs)) * m.breathe / 2;
    const landing = (now - (memory.landing ?? -Infinity)) / m.lungeMs;
    if (landing >= 0 && landing < 1) pose.sy -= m.squash * (1 - landing) * Math.cos(TAU * landing);
  }
  if (arrival < 1) {
    pose.lift += m.dropPx * (1 - arrival * arrival);
    pose.alpha *= arrival;
  }
  if (act && effectAge >= 0) animateAction(m, memory.position, pose, act, effectAge, object);
  pose.sx = 2 - pose.sy;
}

/**
 * 角色這一幀的姿勢：剛出現時從上面落下，走路一跳一跳、停下壓扁一下，待機呼吸與小動作，互動動作的撲向與表情泡泡。
 * 動畫記憶放在 visual.actors（以角色 id 分開），動作在 visual.actions，揚起的灰塵放進 visual.particles。
 * @param {{ actors: Map<string, ActorMemory>, actions: Map<string, MotionAction>, particles: MotionParticle[] }} visual
 * @param {MotionView} m @param {MotionActor} actor @param {SceneObject | null | undefined} object 正在互動的物件
 * @param {number} now @param {boolean} reduced @param {number} speed 走路速度（世界 px／秒）
 * @returns {ActorPose}
 */
export function actorPose(visual, m, actor, object, now, reduced, speed) {
  const position = actor.pos;
  let memory = visual.actors.get(actor.id);
  if (!memory) {
    const [shortest, longest] = m.idleActMs;
    const idleIntervals = Array.from({ length: Math.ceil(longest / shortest) }, (_, i) =>
      shortest + unit(actor.id + ':idle:' + i) * (longest - shortest));
    memory = { arrived: now, face: m.faces, moving: false, landing: null,
      travel: 0, position, positionAt: now, idleIntervals, idlePeriod: idleIntervals.reduce((a, b) => a + b, 0),
      effectAt: null, dust: false, seed: hashMotion(actor.id) };
    visual.actors.set(actor.id, memory);
  }
  const [x, y] = position;
  const moving = updateWalk(visual, m, memory, actor, now, reduced, speed);

  if (arrivalAt(m, memory, now) === 1 && !memory.dust) {
    burst(visual, m, reduced, 'dust', x, y, now);
    memory.dust = true;
    if (!moving) memory.landing = now;
  }

  const act = visual.actions.get(actor.id);
  const effectAge = actionAge(act, now);
  const faceEffect = act && effectAge >= 0 && effectAge < m.emoteDuration;
  if (act) markActorAction(visual, m, memory, act, object, now, reduced);

  const pose = restingPose(m, memory, moving, now, reduced);
  if (faceEffect) {
    /** @type {Record<string, string | undefined>} */
    const faces = { open: 'note', egg: 'star', toy: object?.toy?.emote, look: 'ask', talk: 'note' };
    const shown = faces[act.action];
    if (shown) { pose.bubble = shown; pose.bubbleAge = effectAge; }
  }
  if (!reduced) animatePose(m, memory, pose, now, act, object);
  return pose;
}

/** Integer hash in [0, 1) for particle i of a layer; no strings, so nothing is allocated per frame. */
/** @param {number} seed @param {number} i @param {number} salt */
function rand(seed, i, salt) {
  let h = Math.imul(seed ^ Math.imul(i + 1, 0x9e3779b1), 0x85ebca6b) ^ Math.imul(salt + 1, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** @param {number} x @param {number} y @param {number} reach @param {AmbientView} view */
const inside = (x, y, reach, { camX, camY, viewW, viewH }) =>
  x + reach >= camX && x - reach <= camX + viewW && y + reach >= camY && y - reach <= camY + viewH;
/** @param {number} t */
const fade = (t) => Math.min(1, Math.sin(Math.PI * t) * 3);
const RECT = 0, CIRCLE = 1, ELLIPSE = 2, LINE = 3, ZIGZAG = 4;

/**
 * Fill one ellipse centred on world point (x, y); w/h are world pixels.
 * @param {CanvasRenderingContext2D} ctx @param {AmbientView} view
 * @param {number} x @param {number} y @param {number} w @param {number} h @param {number} rot
 */
function paintEllipse(ctx, { wx, wy, scale }, x, y, w, h, rot) {
  const px = Math.round(wx(x)), py = Math.round(wy(y));
  ctx.beginPath();
  ctx.ellipse(px, py, Math.max(0.5, w * scale / 2), Math.max(0.5, h * scale / 2), rot, 0, TAU);
  ctx.fill();
}

/**
 * Paint one non-ellipse particle shape (rect, line, or zigzag) at world point (x, y).
 * @param {CanvasRenderingContext2D} ctx @param {AmbientView} view
 * @param {number} shape @param {number} x @param {number} y @param {number} w @param {number} h
 */
function paintFlat(ctx, { wx, wy, scale }, shape, x, y, w, h) {
  const px = Math.round(wx(x)), py = Math.round(wy(y));
  if (shape === RECT) {
    const pw = Math.max(1, Math.round(w * scale)), ph = Math.max(1, Math.round(h * scale));
    ctx.fillRect(px - (pw >> 1), py - (ph >> 1), pw, ph);
    return;
  }
  ctx.lineWidth = Math.max(1, Math.round(scale / 2));
  ctx.beginPath();
  ctx.moveTo(px, py);
  if (shape === LINE) {
    ctx.lineTo(Math.round(wx(x + w)), Math.round(wy(y - h)));
  } else {
    ctx.lineTo(Math.round(wx(x + w * 0.6)), Math.round(wy(y + h * 0.35)));
    ctx.lineTo(Math.round(wx(x - w * 0.1)), Math.round(wy(y + h * 0.65)));
    ctx.lineTo(Math.round(wx(x + w * 0.5)), Math.round(wy(y + h)));
  }
  ctx.stroke();
}

/** @param {string} kind */
const isRisingKind = (kind) => kind === 'motes' || kind === 'bits' || kind === 'embers' || kind === 'patch';
/** @param {string} kind */
const risingShape = (kind) => (kind === 'motes' || kind === 'patch' ? CIRCLE : RECT);
/** @param {string} kind */
const isFallingKind = (kind) =>
  kind === 'paper' || kind === 'petals' || kind === 'shards' || kind === 'confetti' || kind === 'rain';
/** @param {string} kind */
const fallingShape = (kind) => (kind === 'petals' ? ELLIPSE : kind === 'rain' ? LINE : RECT);
/** @param {string} kind @param {number} t @param {number} r4 */
const fallingRot = (kind, t, r4) => (kind === 'petals' ? t * TAU * 2 + r4 * TAU : 0);

/** @param {string} kind @param {number} size @param {number} t @param {number} r4 @param {number} drift @param {number} H */
function fallingW(kind, size, t, r4, drift, H) {
  if (kind === 'paper') return size * (0.3 + 0.7 * Math.abs(Math.cos(t * TAU * 3 + r4 * TAU)));
  if (kind === 'rain') return drift / (H * 1.08) * -size;
  return size;
}

/** @param {string} kind @param {number} size */
function fallingH(kind, size) {
  if (kind === 'paper') return size * 0.6;
  if (kind === 'petals') return size / 2;
  if (kind === 'confetti') return size * 2;
  return size;
}

/** @param {AmbientLayer} L */
const swayOf = (L) => L.sway ?? 0;
/** @param {AmbientLayer} L */
const driftOf = (L) => L.drift ?? 0;

/** @param {AmbientLayer} L @param {number} H @param {number} r */
function bandY(L, H, r) {
  const band0 = L.band?.[0] ?? 0, band1 = L.band?.[1] ?? 1;
  return H * (band0 + r * (band1 - band0));
}

/** @param {AmbientLayer} L @param {number} H @param {number} r4 @param {number} t */
const steamY = (L, H, r4, t) => bandY(L, H, r4) - t * (L.rise ?? 0);
/** @param {AmbientLayer} L @param {number} size */
const fogH = (L, size) => size * (L.flat ?? 0.25);

/** @param {number} W @param {number} size @param {number} r0 @param {number} r3 @param {number} now @param {number} period */
function fogX(W, size, r0, r3, now, period) {
  const span = W + size * 2;
  const dir = r0 < 0.5 ? -1 : 1;
  return ((r3 * span + dir * now * W / period) % span + span) % span - size;
}

/** @param {AmbientLayer} L @param {number} cycle */
const sparkPhase = (L, cycle) => (cycle - Math.floor(cycle)) / (L.on ?? 0.15);
/** @param {AmbientLayer} L @param {number} at @param {number} i @param {number} size @param {boolean} zig */
const sparkW = (L, at, i, size, zig) => (zig ? size * (rand(at, i, 9) < 0.5 ? -0.8 : 0.8) : L.dot ?? 2);
/** @param {AmbientLayer} L @param {number} size @param {boolean} zig */
const sparkH = (L, size, zig) => (zig ? size : L.dot ?? 2);
/** @param {string} kind @param {number} alpha @param {number} t */
const fallingAlpha = (kind, alpha, t) => (kind === 'rain' ? alpha : alpha * fade(t));
/** @param {AmbientLayer} L @param {AmbientView} view */
const trailSteps = (L, view) => (view.phone ? 0 : L.trail ?? 0);

/** @param {CanvasRenderingContext2D} ctx @param {string} color @param {number} shape */
function setParticleColor(ctx, color, shape) {
  ctx.fillStyle = color;
  if (shape === LINE || shape === ZIGZAG) ctx.strokeStyle = color;
}

/** @param {CanvasRenderingContext2D} ctx @param {AmbientLayer} L @param {AmbientView} view
 * @param {number} size @param {number} alpha @param {number} x @param {number} y */
function paintGlow(ctx, L, view, size, alpha, x, y) {
  if (view.phone || !L.glow) return 0;
  ctx.globalAlpha = alpha * 0.2;
  paintEllipse(ctx, view, x, y, size * L.glow, size * L.glow, 0);
  return 1;
}

/**
 * @param {CanvasRenderingContext2D} ctx @param {AmbientLayer} L @param {number} seed
 * @param {number} i @param {number} now @param {AmbientView} view
 */
function drawSpark(ctx, L, seed, i, now, view) {
  const W = view.world.w, H = view.world.h;
  const r0 = rand(seed, i, 0), period = L.ms[0] + rand(seed, i, 1) * (L.ms[1] - L.ms[0]);
  const cycle = now / period + r0, u = sparkPhase(L, cycle);
  if (u >= 1) return 0;
  const size = L.size[0] + rand(seed, i, 2) * (L.size[1] - L.size[0]);
  const at = seed ^ Math.imul(Math.floor(cycle) | 0, 0x5bd1e995), zig = rand(at, i, 8) < 0.6;
  const x = rand(at, i, 6) * W, y = bandY(L, H, rand(at, i, 7));
  const alpha = L.alpha * (1 - u), shape = zig ? ZIGZAG : RECT;
  const w = sparkW(L, at, i, size, zig), h = sparkH(L, size, zig);
  if (alpha < 0.03 || !inside(x, y, Math.abs(w) + h, view)) return 0;
  setParticleColor(ctx, L.colors[Math.floor(rand(seed, i, 5) * L.colors.length)], shape);
  let draws = paintGlow(ctx, L, view, size, alpha, x, y);
  for (let k = trailSteps(L, view); k >= 0; k--) {
    ctx.globalAlpha = k ? alpha * 0.4 / (k + 1) : alpha;
    paintFlat(ctx, view, shape, x, y, w, h);
    draws++;
  }
  return draws;
}

/**
 * Draw particle i of layer L. Position is a pure function of (seed, i, now), so every device shows the
 * same field. Returns how many paint calls it made (0 when it is invisible or outside the camera).
 * @param {CanvasRenderingContext2D} ctx @param {AmbientLayer} L @param {number} seed @param {number} i @param {number} now
 * @param {AmbientView} view
 */
function drawParticle(ctx, L, seed, i, now, view) {
  const kind = L.kind;
  if (kind === 'sparks') return drawSpark(ctx, L, seed, i, now, view);
  const W = view.world.w, H = view.world.h;
  const r0 = rand(seed, i, 0), r2 = rand(seed, i, 2), r3 = rand(seed, i, 3), r4 = rand(seed, i, 4);
  const period = L.ms[0] + rand(seed, i, 1) * (L.ms[1] - L.ms[0]), t = (r0 + now / period) % 1;
  const size = L.size[0] + r2 * (L.size[1] - L.size[0]), sway = swayOf(L), drift = driftOf(L);
  let x = r3 * W, w = size, h = size, rot = 0, alpha = L.alpha, trailDy = 0;
  /** @type {number} */
  let y, shape;
  if (isRisingKind(kind)) {
    y = H * (1.04 - t * 1.08);
    x += Math.sin(t * TAU * 2 + r4 * TAU) * sway;
    alpha *= fade(t);
    shape = risingShape(kind);
    trailDy = size * 1.6;
  } else if (isFallingKind(kind)) {
    y = H * (-0.04 + t * 1.08);
    x = ((x + (drift * t + Math.sin(t * TAU * 2 + r4 * TAU) * sway)) % W + W) % W;
    alpha = fallingAlpha(kind, alpha, t);
    w = fallingW(kind, size, t, r4, drift, H);
    h = fallingH(kind, size);
    shape = fallingShape(kind);
    rot = fallingRot(kind, t, r4);
    trailDy = -size * 1.6;
  } else if (kind === 'steam') {
    const grow = 0.45 + 0.55 * t;
    y = steamY(L, H, r4, t);
    x += Math.sin(t * TAU + r4 * TAU) * sway;
    shape = ELLIPSE;
    w = size * grow * 1.3;
    h = size * grow;
    alpha *= Math.min(1, t * 5) * (1 - t);
  } else if (kind === 'fog') {
    x = fogX(W, size, r0, r3, now, period);
    y = bandY(L, H, r4) + Math.sin(TAU * (r0 + now / period * 4)) * 1.5;
    shape = ELLIPSE;
    h = fogH(L, size);
    alpha *= 0.65 + 0.35 * Math.sin(TAU * (r2 + now / period * 3));
  } else if (kind === 'fireflies') {
    x += Math.sin(TAU * (now / period + r0)) * sway;
    y = bandY(L, H, r4) + Math.sin(TAU * (now / (period * 1.37) + r2)) * sway * 0.6;
    shape = CIRCLE;
    alpha *= Math.max(0, Math.sin(TAU * (r2 + now / (period * 0.45))));
  } else {
    return 0;
  }
  if (alpha < 0.03 || !inside(x, y, Math.abs(w) + h, view)) return 0;
  setParticleColor(ctx, L.colors[Math.floor(rand(seed, i, 5) * L.colors.length)], shape);
  let draws = paintGlow(ctx, L, view, size, alpha, x, y);
  const round = shape === CIRCLE || shape === ELLIPSE;
  for (let k = trailSteps(L, view); k >= 0; k--) {
    ctx.globalAlpha = k ? alpha * 0.4 / (k + 1) : alpha;
    const ty = k ? y + trailDy * k : y;
    round ? paintEllipse(ctx, view, x, ty, w, h, rot) : paintFlat(ctx, view, shape, x, ty, w, h);
    draws++;
  }
  return draws;
}

/**
 * @param {CanvasRenderingContext2D} ctx @param {AmbientLayer} L @param {string} sceneKey @param {number} now
 * @param {AmbientView} view @param {number} budget
 */
function drawFireworks(ctx, L, sceneKey, now, view, budget) {
  const { world, wx, wy, scale } = view;
  if (!fireworksSchedules.has(sceneKey)) {
    const durations = Array.from({ length: 16 }, (_, i) => 1500 + unit(`${sceneKey}:fireworks:${i}`) * 1500);
    fireworksSchedules.set(sceneKey, { durations, cycle: durations.reduce((sum, ms) => sum + ms, 0) });
  }
  const { durations, cycle } = /** @type {{ durations: number[], cycle: number }} */ (fireworksSchedules.get(sceneKey));
  let age = now % cycle;
  let launch = 0;
  while (age >= durations[launch]) age -= durations[launch++];
  if (age >= 1400 || budget <= 0) return 0;
  const key = `${sceneKey}:${Math.floor(now / cycle)}:${launch}`;
  const x = world.w * (0.12 + unit(key + ':x') * 0.76);
  const y = world.h * (0.08 + unit(key + ':y') * 0.24);
  ctx.fillStyle = L.colors[hashMotion(key) % L.colors.length];
  ctx.globalAlpha = 1;
  if (age < 460) {
    const ry = y + world.h * 0.26 * (1 - age / 460);
    if (!inside(x, ry, 2, view)) return 0;
    ctx.fillRect(wx(x), wy(ry), 2 * scale, 3 * scale);
    return 1;
  }
  const t = (age - 460) / 940;
  ctx.globalAlpha = 1 - t;
  const n = (view.phone ? L.phoneRays : L.rays) ?? 0;
  const radius = 40 * Math.sqrt(t);
  let draws = 0;
  for (let i = 0; i < n && draws < budget; i++) {
    const angle = TAU * i / n;
    const px = x + radius * Math.cos(angle), py = y + radius * Math.sin(angle) + 22 * t * t;
    if (!inside(px, py, 2, view)) continue;
    ctx.fillRect(wx(px), wy(py), 2 * scale, 2 * scale);
    draws++;
  }
  return draws;
}

/**
 * How many particles layer L keeps alive: all of n on the big screen, about `phone` per phone viewport.
 * @param {AmbientLayer} L @param {AmbientView} view
 */
function ambientCount(L, { phone, world, viewW, viewH }) {
  if (!phone) return L.n;
  return Math.min(L.n, Math.ceil(L.phone * world.w * world.h / Math.max(1, viewW * viewH)));
}

/**
 * The ambient layers of a scene's ambient type (null when the scene has none or the type is unknown).
 * @param {MotionConfig} m @param {string | null | undefined} type @returns {AmbientLayer[] | null | undefined}
 */
export function ambientLayers(m, type) {
  return type ? m.ambient?.types?.[type] : null;
}

/**
 * Draw the ambient layers whose `over` flag matches (false: under objects and players, true: above them,
 * still under names and labels). Stateless: positions come from hashes and `now`. On the phone tier glows and
 * trails are skipped, particles outside the camera are not drawn, and drawing stops after `budget` paint calls.
 * Returns the paint calls made (fillRect, fill or stroke).
 * @param {CanvasRenderingContext2D} ctx @param {AmbientLayer[] | null | undefined} layers from ambientLayers
 * @param {string} sceneKey @param {number} now @param {boolean} over @param {AmbientView} view @param {number} budget
 */
export function drawAmbient(ctx, layers, sceneKey, now, over, view, budget) {
  if (!layers || !(budget > 0)) return 0;
  const seed = hashMotion(sceneKey);
  let draws = 0;
  ctx.save();
  for (let l = 0; l < layers.length && draws < budget; l++) {
    const L = layers[l];
    if (Boolean(L.over) !== over) continue;
    if (L.kind === 'fireworks') {
      draws += drawFireworks(ctx, L, sceneKey, now, view, budget - draws);
      continue;
    }
    const count = ambientCount(L, view);
    const layerSeed = seed ^ Math.imul(l + 1, 0x27d4eb2f);
    for (let i = 0; i < count && draws < budget; i++) {
      draws += drawParticle(ctx, L, layerSeed, i, now, view);
    }
  }
  ctx.restore();
  return draws;
}

/** @param {CanvasRenderingContext2D} ctx @param {{ particles: MotionParticle[] }} visual @param {MotionConfig} m @param {number} now @param {Project} wx @param {Project} wy @param {number} scale */
export function drawBurst(ctx, visual, m, now, wx, wy, scale) {
  ctx.save();
  let keep = 0;
  for (const p of visual.particles) {
    const t = (now - p.at) / p.lifetime;
    if (t >= 1) continue;
    visual.particles[keep++] = p;
    ctx.globalAlpha = 1 - clamp(t);
    const R = m.hopPx + t * m.jumpPx * (p.kind === 'egg' ? 2 : 1);
    const x = Math.round(wx(p.x + p.dx * R)), y = Math.round(wy(p.y + p.dy * R));
    ctx.fillStyle = p.kind === 'dust' ? '#f4e3c3' : p.kind === 'splash' ? (p.dy < 0 ? '#d8fbff' : '#73eff7') : '#ffcd75';
    const size = Math.max(1, Math.round(scale));
    if (p.kind === 'splash') {
      ctx.fillRect(x, y + Math.round(t * t * m.jumpPx * scale), size, 2 * size);
    } else if (p.kind === 'dust') {
      ctx.beginPath();
      ctx.arc(x, y, size, 0, TAU);
      ctx.fill();
    } else {
      ctx.fillRect(x - size, y, 3 * size, size);
      ctx.fillRect(x, y - size, size, 3 * size);
    }
  }
  visual.particles.length = keep;
  ctx.restore();
}
