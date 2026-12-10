// @ts-check
// 從 zeabur-rpg 的 public/js/motion.js 複製：拿掉讀全班玩家的 motionActors，多了單人版的 look（調查）與 talk（說話）兩種動作。
/** @import { Content, Scene, SceneObject, Sprites, Vec } from '../../../types/ctx' */

/** `motion.json` 的 `motion`（`content.motion`）。 @typedef {NonNullable<Content['motion']>} MotionConfig */
/** 畫面用的動作設定：`render.js` 的 `frameFor` 在 `content.motion` 加上世界寬度與表情顯示時間。 @typedef {MotionConfig & { worldWidth: number, emoteDuration: number }} MotionView */
/**
 * 氣氛粒子的一層。schema 還沒有的欄位（`dot`、煙火的 `rays`／`phoneRays`）照原本程式讀的樣子列成選填。
 * @typedef {MotionConfig['ambient']['types'][string][number] & { dot?: number, rays?: number, phoneRays?: number }} AmbientLayer
 */
/** 大螢幕的氣氛強度（`motion.json` 的 `ambient` 目前沒有這幾個欄位，沒有就不分級）。 @typedef {{ levels?: Record<string, { count: number, size: number }>, defaultLevel?: string, screenMax?: number }} AmbientLevels */
/** @typedef {{ count: number, size: number, max: number }} AmbientScale */
/** 一個角色這一刻的位置與動作（`render.js` 的 `heroFor` 組出來給 `actorPose`）。 @typedef {{ id: string, from: Vec, to: Vec, t0: number, status?: string, bot?: boolean }} MotionActor */
/** 畫世界的座標轉換（世界座標 → 畫布像素）。 @typedef {(v: number) => number} Project */
/** `ctx.world` 之中這裡用到的兩個欄位。 @typedef {{ w: number, h: number }} WorldSize */
/** 角色的動畫記憶（`actorPose` 每幀更新）。 @typedef {{
 *   actor: MotionActor, arrived: number, face: string, segment: number | undefined, moving: boolean, landing: number | null,
 *   travel: number, position: Vec, positionAt: number, idleIntervals: number[], idlePeriod: number,
 *   effectAt: MotionAction | null, dust: boolean, seed: number, leftAt: number | null, sitting?: boolean, dx?: number, dy?: number
 * }} ActorMemory */
/** `actorPose` 算出來的姿勢。 @typedef {{ moving: boolean, face: string, offsetX: number, offsetY: number, lift: number, sx: number, sy: number, alpha: number, flash: boolean, bubble: string, bubbleAge: number }} ActorPose */

const TAU = Math.PI * 2;
/** @param {number} x */
const clamp = (x) => Math.min(1, Math.max(0, x));
/** @type {Map<string, { durations: number[], cycle: number }>} */
const fireworksSchedules = new Map();

/** @param {string} key */
export function hashMotion(key) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** @param {string} key */
function unit(key) { return hashMotion(key) / 2 ** 32; }

/** @param {string | undefined} previous @param {number} dx @param {string} [nativeFacing] */
export function facingFor(previous, dx, nativeFacing = 'left') {
  return dx > 0 ? 'right' : dx < 0 ? 'left' : previous ?? nativeFacing;
}

/**
 * 走路、落地、彩蛋的小粒子（burst 放進來，畫完過期就丟；features/fx.js 開著時會收走、換成自己的特效）。
 * @typedef {{ kind: string, x: number, y: number, at: number, lifetime: number, dx: number, dy: number }} MotionParticle
 */
/** 角色正在做的動作（調查、說話、玩玩具、撿彩蛋…）。 @typedef {{ id: string, action: string, at: number, object?: string, face?: string }} MotionAction */
/**
 * @returns {{ actors: Map<string, ActorMemory>, actions: Map<string, MotionAction>, particles: MotionParticle[], waveAt: number, scene: string | null }}
 */
export function createMotionState() {
  return { actors: new Map(), actions: new Map(), particles: [], waveAt: -Infinity, scene: null };
}

/** @param {Sprites | null | undefined} sprites @param {Pick<Content, 'emotes'>} show @param {string} face */
export function emoteFrame(sprites, show, face) {
  const index = show.emotes?.order.indexOf(face) ?? -1;
  if (index < 0) return null;
  return sprites?.frame?.('emotes', index * 1000 / (sprites.meta?.('emotes')?.fps || 1)) ?? null;
}

/**
 * 小蟲這一趟跑哪一塊可走矩形（Task FX2）。只有一塊（[x, y, w, h]）就是它；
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

/** @param {{ actions: Map<string, MotionAction> }} visual @param {MotionView} m @param {ActorMemory} memory
 * @param {Vec} position @param {number} now @returns {ActorPose} */
function seatedPose(visual, m, memory, position, now) {
  memory.sitting = true;
  memory.position = position;
  memory.positionAt = now;
  memory.moving = false;
  const scan = visual.actions.get(memory.actor.id);
  const scanAge = now - (scan?.at ?? -Infinity);
  const cycle = m.idleActMs[1];
  const idleAge = (now + memory.seed % cycle) % cycle;
  const bubble = scan?.action === 'scan' && scanAge < m.emoteDuration ? 'sweat'
    : idleAge < m.emoteDuration ? (Math.floor((now + memory.seed % cycle) / cycle) % 2 ? 'sweat' : 'dots') : '';
  return { moving: false, face: 'left', offsetX: 0, offsetY: 0, lift: 0, sx: 1, sy: 0.85,
    alpha: 1, flash: false, bubble, bubbleAge: scan?.action === 'scan' && scanAge < m.emoteDuration ? scanAge : idleAge };
}

/** @param {{ particles: MotionParticle[] }} visual @param {MotionView} m @param {ActorMemory} memory
 * @param {Vec} position @param {number} now @param {boolean} reduced @param {number} speed */
function updateWalk(visual, m, memory, position, now, reduced, speed) {
  const { actor } = memory;
  const [x, y] = position;
  const dx = actor.to[0] - actor.from[0], dy = actor.to[1] - actor.from[1];
  const length = Math.hypot(dx, dy);
  const age = Math.max(0, now - actor.t0);
  const walked = Math.min(length, age * speed / 1000);
  const moving = walked < length && memory.leftAt === null;
  if (memory.segment !== actor.t0 || memory.dx !== dx || memory.dy !== dy) {
    memory.segment = actor.t0;
    memory.dx = dx;
    memory.dy = dy;
    memory.face = facingFor(memory.face, dx, m.faces);
  }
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
  return { moving, sinceMove: Math.max(0, age - length * 1000 / speed) };
}

/** @param {{ particles: MotionParticle[] }} visual @param {MotionView} m @param {ActorMemory} memory @param {MotionAction} act
 * @param {SceneObject | null | undefined} object @param {number} effectAge @param {number} now @param {boolean} reduced */
function markActorAction(visual, m, memory, act, object, effectAge, now, reduced) {
  if (memory.effectAt === act) return;
  const [x, y] = memory.position;
  memory.effectAt = act;
  if (object && ['hit', 'empty', 'open', 'take', 'toy', 'look', 'talk'].includes(act.action)) {
    memory.face = facingFor(memory.face, object.x - x, m.faces);
  }
  if (act.action === 'toy' && object?.toy?.fx && effectAge < m.jumpMs) {
    burst(visual, m, reduced, object.toy.fx, object.x, object.y - m.hopPx, now);
  }
  if (act.action === 'hit' && object) burst(visual, m, reduced, 'impact', object.x, object.y - m.hopPx, now);
  if (act.action === 'egg') burst(visual, m, reduced, 'egg', x, y - m.hopPx, now);
  if (act.action === 'take' || act.action === 'open') burst(visual, m, reduced, 'impact', x, y - m.jumpPx, now);
}

/** @param {MotionView} m @param {ActorMemory} memory @param {boolean} moving
 * @param {number} sinceMove @param {number} now @param {boolean} reduced @returns {ActorPose} */
function restingPose(m, memory, moving, sinceMove, now, reduced) {
  let face = memory.face;
  let lift = 0;
  const { actor } = memory;
  let bubble = actor.status === 'out' ? 'no' : '';
  let bubbleAge = 0;
  if (!moving && sinceMove >= m.sleepMs && !actor.bot && !bubble) bubble = 'zz';
  const clock = now + memory.seed % memory.idlePeriod;
  let idleOffset = clock % memory.idlePeriod;
  let idleIndex = 0;
  while (idleOffset >= memory.idleIntervals[idleIndex]) {
    idleOffset -= memory.idleIntervals[idleIndex++];
  }
  const idleMove = (memory.seed + Math.floor(clock / memory.idlePeriod) + idleIndex) % 3;
  if (!moving && idleOffset >= 0 && idleOffset < m.shakeMs * 2 && sinceMove < m.sleepMs && !bubble) {
    if (idleMove === 2) { bubble = 'note'; bubbleAge = idleOffset; }
    if (!reduced && idleMove === 1) face = face === 'left' ? 'right' : 'left';
    if (!reduced && idleMove === 0 && idleOffset < m.jumpMs) lift = m.hopPx * Math.sin(Math.PI * idleOffset / m.jumpMs);
  }
  return { moving, face, offsetX: 0, offsetY: 0, lift, sx: 1, sy: 1, alpha: actor.status === 'out' ? 0.45 : 1, flash: false, bubble, bubbleAge };
}

/** @param {MotionView} m @param {Vec} position @param {ActorPose} pose @param {MotionAction} act
 * @param {number} effectAge @param {SceneObject | null | undefined} object */
function animateAction(m, position, pose, act, effectAge, object) {
  const [x, y] = position;
  const hitPhase = effectAge / m.lungeMs;
  if (object && hitPhase < 1 && ['hit', 'empty', 'open', 'take', 'toy', 'look', 'talk'].includes(act.action)) {
    const ax = object.x - x, ay = object.y - y, distance = Math.hypot(ax, ay) || 1;
    const strike = m.lungePx * Math.sin(Math.PI * hitPhase);
    pose.offsetX += strike * ax / distance;
    pose.offsetY += strike * ay / distance;
  }
  if ((act.action === 'take' || act.action === 'open') && effectAge < m.jumpMs) {
    const v = effectAge / m.jumpMs;
    pose.lift += m.jumpPx * Math.sin(Math.PI * v);
    if (act.action === 'take' && Math.floor(v * 4) % 2) pose.face = pose.face === 'left' ? 'right' : 'left';
  }
  if (act.action === 'empty' && effectAge < m.shakeMs) {
    pose.offsetX += Math.sin(TAU * 2 * effectAge / m.shakeMs) * m.shakePx;
  }
  if (act.action === 'scan' && effectAge < m.shakeMs) {
    const v = effectAge / m.shakeMs;
    pose.offsetX += (pose.face === 'left' ? 1 : -1) * m.hopPx * 2 * (1 - v);
    pose.flash = Math.floor(v * 4) % 2 === 0;
  }
}

/** @param {{ waveAt: number }} visual @param {MotionView} m @param {ActorMemory} memory @param {ActorPose} pose
 * @param {number} arrival @param {number} now @param {MotionAction | undefined} act @param {number} effectAge
 * @param {SceneObject | null | undefined} object */
function animatePose(visual, m, memory, pose, arrival, now, act, effectAge, object) {
  const [x] = memory.position;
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
  const waveAge = now - visual.waveAt - (x / m.worldWidth) * m.jumpMs * 2;
  if (waveAge >= 0 && waveAge < m.jumpMs) pose.lift += m.jumpPx * Math.sin(Math.PI * waveAge / m.jumpMs);
  if (act && effectAge >= 0) animateAction(m, memory.position, pose, act, effectAge, object);
  pose.sx = 2 - pose.sy;
  if (memory.leftAt !== null) {
    const remain = 1 - clamp((now - memory.leftAt) / m.dropMs);
    pose.alpha *= remain;
    pose.sx *= remain;
    pose.sy *= remain;
  }
}

/**
 * @param {{ actors: Map<string, ActorMemory>, actions: Map<string, MotionAction>, waveAt: number, particles: MotionParticle[] }} visual
 * @param {MotionView} m @param {MotionActor} actor @param {Vec} position @param {Scene | null} scene @param {unknown} cue
 * @param {SceneObject | null | undefined} object @param {number} now @param {boolean} reduced @param {number} speed @param {boolean} [sitting]
 * @returns {ActorPose}
 */
export function actorPose(visual, m, actor, position, scene, cue, object, now, reduced, speed, sitting = false) {
  let memory = visual.actors.get(actor.id);
  if (!memory) {
    const [shortest, longest] = m.idleActMs;
    const idleIntervals = Array.from({ length: Math.ceil(longest / shortest) }, (_, i) =>
      shortest + unit(actor.id + ':idle:' + i) * (longest - shortest));
    memory = { actor, arrived: now, face: m.faces, segment: undefined, moving: false, landing: null,
      travel: 0, position, positionAt: now, idleIntervals, idlePeriod: idleIntervals.reduce((a, b) => a + b, 0),
      effectAt: null, dust: false, seed: hashMotion(actor.id), leftAt: null };
    visual.actors.set(actor.id, memory);
  }
  memory.actor = actor;
  const [x, y] = position;
  if (sitting) {
    return seatedPose(visual, m, memory, position, now);
  }
  if (memory.sitting) {
    memory.sitting = false;
    memory.arrived = now;
    memory.dust = false;
  }
  const { moving, sinceMove } = updateWalk(visual, m, memory, position, now, reduced, speed);

  const arrival = clamp((now - memory.arrived) / m.dropMs);
  if (arrival === 1 && !memory.dust) {
    burst(visual, m, reduced, 'dust', x, y, now);
    memory.dust = true;
    if (!moving) memory.landing = now;
  }

  const act = visual.actions.get(actor.id);
  const effectAge = now - (act?.at ?? -Infinity);
  const faceEffect = act && effectAge >= 0 && effectAge < m.emoteDuration;
  if (act) markActorAction(visual, m, memory, act, object, effectAge, now, reduced);

  const pose = restingPose(m, memory, moving, sinceMove, now, reduced);
  if (faceEffect) {
    /** @type {Record<string, string | undefined>} */
    const faces = { take: 'bang', empty: 'dots', open: 'note', egg: 'star', emote: act.face, toy: object?.toy?.emote,
      look: 'ask', talk: 'note',
      scan: effectAge < m.shakeMs ? 'bang' : 'sweat' };
    const shown = faces[act.action];
    if (shown) { pose.bubble = shown; pose.bubbleAge = effectAge; }
  }
  if (!reduced) animatePose(visual, m, memory, pose, arrival, now, act, effectAge, object);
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

/** @param {number} x @param {number} y @param {number} reach @param {number} camX @param {number} camY @param {number} viewW @param {number} viewH */
const inside = (x, y, reach, camX, camY, viewW, viewH) =>
  x + reach >= camX && x - reach <= camX + viewW && y + reach >= camY && y - reach <= camY + viewH;
/** @param {number} t */
const fade = (t) => Math.min(1, Math.sin(Math.PI * t) * 3);
const RECT = 0, CIRCLE = 1, ELLIPSE = 2, LINE = 3, ZIGZAG = 4;

/**
 * Paint one shape at world point (x, y); w/h are world pixels. Always exactly one paint call.
 * @param {CanvasRenderingContext2D} ctx @param {number} shape @param {number} x @param {number} y @param {number} w @param {number} h
 * @param {number} rot @param {Project} wx @param {Project} wy @param {number} scale
 */
function paint(ctx, shape, x, y, w, h, rot, wx, wy, scale) {
  const px = Math.round(wx(x)), py = Math.round(wy(y));
  if (shape === RECT) {
    const pw = Math.max(1, Math.round(w * scale)), ph = Math.max(1, Math.round(h * scale));
    ctx.fillRect(px - (pw >> 1), py - (ph >> 1), pw, ph);
  } else if (shape === CIRCLE || shape === ELLIPSE) {
    ctx.beginPath();
    ctx.ellipse(px, py, Math.max(0.5, w * scale / 2), Math.max(0.5, h * scale / 2), rot, 0, TAU);
    ctx.fill();
  } else {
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
}

/** @param {string} kind @param {number} size @param {number} t @param {number} r4 @param {number} drift @param {number} H */
function fallingShape(kind, size, t, r4, drift, H) {
  let w = size, h = size, shape = RECT, rot = 0;
  if (kind === 'paper') {
    w = size * (0.3 + 0.7 * Math.abs(Math.cos(t * TAU * 3 + r4 * TAU)));
    h = size * 0.6;
  } else if (kind === 'petals') {
    shape = ELLIPSE;
    h = size / 2;
    rot = t * TAU * 2 + r4 * TAU;
  } else if (kind === 'confetti') {
    h = size * 2;
  } else if (kind === 'rain') {
    shape = LINE;
    w = drift / (H * 1.08) * -size;
    h = size;
  }
  return { w, h, shape, rot };
}

/** @param {CanvasRenderingContext2D} ctx @param {AmbientLayer} L @param {boolean} phone @param {Project} wx @param {Project} wy @param {number} scale
 * @param {{ x: number, y: number, w: number, h: number, rot: number, shape: number, alpha: number, color: string, size: number, trailDy: number }} particle */
function paintParticle(ctx, L, phone, wx, wy, scale, { x, y, w, h, rot, shape, alpha, color, size, trailDy }) {
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  let draws = 0;
  if (!phone && L.glow) {
    ctx.globalAlpha = alpha * 0.2;
    paint(ctx, CIRCLE, x, y, size * L.glow, size * L.glow, 0, wx, wy, scale);
    draws++;
  }
  if (!phone && L.trail) {
    for (let k = L.trail; k >= 1; k--) {
      ctx.globalAlpha = alpha * 0.4 / (k + 1);
      paint(ctx, shape, x, y + trailDy * k, w, h, rot, wx, wy, scale);
      draws++;
    }
  }
  ctx.globalAlpha = alpha;
  paint(ctx, shape, x, y, w, h, rot, wx, wy, scale);
  return draws + 1;
}

/** @param {AmbientLayer} L
 * @param {{ seed: number, i: number, now: number, period: number, size: number, W: number, H: number,
 *   r0: number, band0: number, band1: number }} particle */
function sparkShape(L, { seed, i, now, period, size, W, H, r0, band0, band1 }) {
  const cycle = now / period + r0;
  const k = Math.floor(cycle) | 0;
  const u = (cycle - Math.floor(cycle)) / (L.on ?? 0.15);
  if (u >= 1) return null;
  const at = seed ^ Math.imul(k, 0x5bd1e995);
  const x = rand(at, i, 6) * W;
  const y = H * (band0 + rand(at, i, 7) * (band1 - band0));
  const alpha = L.alpha * (1 - u);
  if (rand(at, i, 8) < 0.6) {
    const w = size * (rand(at, i, 9) < 0.5 ? -0.8 : 0.8);
    return { x, y, w, h: size, shape: ZIGZAG, alpha };
  }
  const dot = L.dot ?? 2;
  return { x, y, w: dot, h: dot, shape: RECT, alpha };
}

/** @param {AmbientLayer} L
 * @param {{ seed: number, i: number, now: number, t: number, period: number, size: number, x: number, world: WorldSize,
 *   r0: number, r2: number, r3: number, r4: number }} particle */
function atmosphereShape(L, { seed, i, now, t, period, size, x, world, r0, r2, r3, r4 }) {
  const { w: W, h: H } = world;
  const kind = L.kind;
  const band0 = L.band?.[0] ?? 0, band1 = L.band?.[1] ?? 1;
  const sway = L.sway ?? 0;
  let w = size, h = size, alpha = L.alpha;
  let shape;
  let y;
  if (kind === 'steam') {
    const grow = 0.45 + 0.55 * t;
    y = H * (band0 + r4 * (band1 - band0)) - t * (L.rise ?? 0);
    x += Math.sin(t * TAU + r4 * TAU) * sway;
    shape = ELLIPSE;
    w = size * grow * 1.3;
    h = size * grow;
    alpha *= Math.min(1, t * 5) * (1 - t);
  } else if (kind === 'fog') {
    const span = W + size * 2;
    const dir = r0 < 0.5 ? -1 : 1;
    x = ((r3 * span + dir * now * W / period) % span + span) % span - size;
    y = H * (band0 + r4 * (band1 - band0)) + Math.sin(TAU * (r0 + now / period * 4)) * 1.5;
    shape = ELLIPSE;
    h = size * (L.flat ?? 0.25);
    alpha *= 0.65 + 0.35 * Math.sin(TAU * (r2 + now / period * 3));
  } else if (kind === 'fireflies') {
    x += Math.sin(TAU * (now / period + r0)) * sway;
    y = H * (band0 + r4 * (band1 - band0)) + Math.sin(TAU * (now / (period * 1.37) + r2)) * sway * 0.6;
    shape = CIRCLE;
    alpha *= Math.max(0, Math.sin(TAU * (r2 + now / (period * 0.45))));
  } else if (kind === 'sparks') {
    return sparkShape(L, { seed, i, now, period, size, W, H, r0, band0, band1 });
  } else {
    return null;
  }
  return { x, y, w, h, shape, alpha };
}

/**
 * Draw particle i of layer L. Position is a pure function of (seed, i, now), so every device shows the
 * same field. Returns how many paint calls it made (0 when it is invisible or outside the camera).
 * @param {CanvasRenderingContext2D} ctx @param {AmbientLayer} L @param {number} seed @param {number} i @param {number} now @param {WorldSize} world
 * @param {Project} wx @param {Project} wy @param {number} scale @param {boolean} phone @param {number} camX @param {number} camY @param {number} viewW @param {number} viewH
 */
function drawParticle(ctx, L, seed, i, now, world, wx, wy, scale, phone, camX, camY, viewW, viewH) {
  const W = world.w, H = world.h, kind = L.kind;
  const r0 = rand(seed, i, 0), r2 = rand(seed, i, 2), r3 = rand(seed, i, 3), r4 = rand(seed, i, 4);
  const period = L.ms[0] + rand(seed, i, 1) * (L.ms[1] - L.ms[0]);
  const t = (r0 + now / period) % 1;
  const size = L.size[0] + r2 * (L.size[1] - L.size[0]);
  const sway = L.sway ?? 0, drift = L.drift ?? 0;
  let color = L.colors[Math.floor(rand(seed, i, 5) * L.colors.length)];
  let x = r3 * W, w = size, h = size, rot = 0, shape = RECT, alpha = L.alpha, trailDy = 0;
  /** @type {number} */
  let y;
  if (kind === 'motes' || kind === 'bits' || kind === 'embers' || kind === 'patch') {
    y = H * (1.04 - t * 1.08);
    x += Math.sin(t * TAU * 2 + r4 * TAU) * sway;
    alpha *= fade(t);
    if (kind === 'motes' || kind === 'patch') shape = CIRCLE;
    trailDy = size * 1.6;
  } else if (kind === 'paper' || kind === 'petals' || kind === 'shards' || kind === 'confetti' || kind === 'rain') {
    y = H * (-0.04 + t * 1.08);
    x += drift * t + Math.sin(t * TAU * 2 + r4 * TAU) * sway;
    x = (x % W + W) % W;
    if (kind !== 'rain') alpha *= fade(t);
    ({ w, h, shape, rot } = fallingShape(kind, size, t, r4, drift, H));
    trailDy = -size * 1.6;
  } else {
    const effect = atmosphereShape(L, { seed, i, now, t, period, size, x, world, r0, r2, r3, r4 });
    if (!effect) return 0;
    ({ x, y, w, h, shape, alpha } = effect);
  }
  if (alpha < 0.03) return 0;
  if (!inside(x, y, Math.abs(w) + h, camX, camY, viewW, viewH)) return 0;
  return paintParticle(ctx, L, phone, wx, wy, scale, { x, y, w, h, rot, shape, alpha, color, size, trailDy });
}

/**
 * @param {CanvasRenderingContext2D} ctx @param {AmbientLayer} L @param {string} sceneKey @param {number} now @param {WorldSize} world
 * @param {Project} wx @param {Project} wy @param {number} scale @param {boolean} phone @param {number} camX @param {number} camY
 * @param {number} viewW @param {number} viewH @param {number} budget
 */
function drawFireworks(ctx, L, sceneKey, now, world, wx, wy, scale, phone, camX, camY, viewW, viewH, budget) {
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
    if (!inside(x, ry, 2, camX, camY, viewW, viewH)) return 0;
    ctx.fillRect(wx(x), wy(ry), 2 * scale, 3 * scale);
    return 1;
  }
  const t = (age - 460) / 940;
  ctx.globalAlpha = 1 - t;
  const n = (phone ? L.phoneRays : L.rays) ?? 0;
  const radius = 40 * Math.sqrt(t);
  let draws = 0;
  for (let i = 0; i < n && draws < budget; i++) {
    const angle = TAU * i / n;
    const px = x + radius * Math.cos(angle), py = y + radius * Math.sin(angle) + 22 * t * t;
    if (!inside(px, py, 2, camX, camY, viewW, viewH)) continue;
    ctx.fillRect(wx(px), wy(py), 2 * scale, 2 * scale);
    draws++;
  }
  return draws;
}

/**
 * How many particles layer L keeps alive: all of n on the big screen, about `phone` per phone viewport.
 * @param {AmbientLayer} L @param {boolean} phone @param {WorldSize} world @param {number} viewW @param {number} viewH
 */
export function ambientCount(L, phone, world, viewW, viewH) {
  if (!phone) return L.n;
  return Math.min(L.n, Math.ceil(L.phone * world.w * world.h / Math.max(1, viewW * viewH)));
}

/** The big screen's ambient strength levels, in the order the host shows them. */
export const AMBIENT_LEVELS = /** @type {const} */ (['off', 'low', 'std', 'high']);

/** @param {unknown} value @returns {value is 'off' | 'low' | 'std' | 'high'} */
export function isAmbientLevel(value) {
  return typeof value === 'string' && AMBIENT_LEVELS.includes(/** @type {any} */ (value));
}

/**
 * The count and size multipliers for a big-screen level, or null (draw the base layers unchanged) when the show
 * has no levels. An unknown level falls back to the show's default.
 * @param {{ ambient?: MotionConfig['ambient'] & AmbientLevels } | null | undefined} m @param {unknown} level @returns {AmbientScale | null}
 */
export function ambientLevelScale(m, level) {
  const ambient = m?.ambient;
  const levels = ambient?.levels;
  if (!ambient || !levels) return null;
  const name = isAmbientLevel(level) && levels[level] ? level : ambient.defaultLevel;
  const scale = name === undefined ? undefined : levels[name];
  return scale ? { count: scale.count, size: scale.size, max: ambient.screenMax ?? Infinity } : null;
}

/**
 * Big-screen particle counts for each layer of one ambient type at a level: n × count, then shrunk together so the
 * scene stays within the cap. Fireworks are part of the show, not ambience, and always keep their own count.
 * @param {AmbientLayer[]} layers @param {AmbientScale | null} scale
 */
export function screenAmbientCounts(layers, scale) {
  if (!scale) return layers.map((L) => L.n);
  const wanted = layers.map((L) => (L.kind === 'fireworks' ? L.n : Math.round(L.n * scale.count)));
  const total = layers.reduce((sum, L, l) => sum + (L.kind === 'fireworks' ? 0 : wanted[l]), 0);
  const fit = total > scale.max ? scale.max / total : 1;
  return wanted.map((n, l) => (layers[l].kind === 'fireworks' ? n : Math.floor(n * fit)));
}

/** Layer L with its sizes grown by the level's size multiplier (alpha is left alone). @param {AmbientLayer} L @param {number} size @returns {AmbientLayer} */
function grownLayer(L, size) {
  if (size === 1) return L;
  return { ...L, size: /** @type {AmbientLayer['size']} */ ([L.size[0] * size, L.size[1] * size]), dot: 2 * size };
}

/**
 * Draw the scene's ambient layers whose `over` flag matches (false: under objects and players, true: above them,
 * still under names and labels). Stateless: positions come from hashes and `now`. On the phone tier glows and
 * trails are skipped, particles outside the camera are not drawn, and drawing stops after `budget` paint calls.
 * On the big screen `level` scales counts and sizes (see ambientLevelScale); omit it to draw the layers as written.
 * Returns the paint calls made (fillRect, fill or stroke).
 * @param {CanvasRenderingContext2D} ctx @param {string | null | undefined} type @param {MotionConfig} m @param {string} sceneKey @param {number} now
 * @param {WorldSize} world @param {Project} wx @param {Project} wy @param {number} scale @param {boolean} over @param {boolean} phone
 * @param {number} camX @param {number} camY @param {number} viewW @param {number} viewH @param {number} budget @param {AmbientScale | null} [level]
 */
export function drawAmbient(ctx, type, m, sceneKey, now, world, wx, wy, scale, over, phone, camX, camY, viewW, viewH, budget,
  level = null) {
  const layers = type ? m.ambient?.types?.[type] : null;
  if (!layers || !(budget > 0)) return 0;
  const seed = hashMotion(sceneKey);
  // `level` ({ count, size, max } from ambientLevelScale) only applies to the big screen; phones keep their tier.
  const strength = phone ? null : level;
  const screenCounts = phone ? null : screenAmbientCounts(layers, strength);
  let draws = 0;
  ctx.save();
  for (let l = 0; l < layers.length && draws < budget; l++) {
    let L = layers[l];
    if (Boolean(L.over) !== over) continue;
    if (L.kind === 'fireworks') {
      draws += drawFireworks(ctx, L, sceneKey, now, world, wx, wy, scale, phone, camX, camY, viewW, viewH, budget - draws);
      continue;
    }
    const count = screenCounts ? screenCounts[l] : ambientCount(L, phone, world, viewW, viewH);
    if (strength) L = grownLayer(L, strength.size);
    const layerSeed = seed ^ Math.imul(l + 1, 0x27d4eb2f);
    for (let i = 0; i < count && draws < budget; i++) {
      draws += drawParticle(ctx, L, layerSeed, i, now, world, wx, wy, scale, phone, camX, camY, viewW, viewH);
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
