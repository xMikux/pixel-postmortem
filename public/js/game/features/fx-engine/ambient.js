// @ts-check
// 氣氛粒子（從 fx-engine.js 拆出來）：每個場景一組，照自己的路徑飄（往上、往下、冒煙、霧、螢火蟲……），
// 另外有一個「被推開的位移」，玩家走過會揚起、靠近會散開、調查時聚過去，之後慢慢回到原本的路徑。
// 煙火在 firework.js，畫在 draw.js。

/** @import { Fx } from './state.js' */
import { count } from './levels.js';
import { TAU, emit, inCam, lerp, mod, splash } from './pool.js';
import { COLORS } from '../../../engine/palette.js';

/** 原版 motion.json 的畫法名稱 → 這裡的路徑與形狀，場景用了舊的氣氛名稱也畫得出來。 */
const LEGACY = /** @type {Record<string, { kind: string, shape: string, blink?: boolean }>} */ ({
  motes: { kind: 'rise', shape: 'px' },
  bits: { kind: 'rise', shape: 'px' },
  embers: { kind: 'rise', shape: 'px' },
  patch: { kind: 'rise', shape: 'px' },
  paper: { kind: 'fall', shape: 'sheet' },
  petals: { kind: 'fall', shape: 'petal' },
  shards: { kind: 'fall', shape: 'shard' },
  confetti: { kind: 'fall', shape: 'bar' },
  rain: { kind: 'streak', shape: 'line' },
  steam: { kind: 'puff', shape: 'blob' },
  fireflies: { kind: 'wander', shape: 'px', blink: true },
  sparks: { kind: 'spark', shape: 'bolt' },
  fireworks: { kind: 'firework', shape: 'px' },
});

const KINDS = ['rise', 'fall', 'streak', 'puff', 'fog', 'wander', 'drift', 'slide', 'spark', 'firework'];
/** 不受玩家影響的路徑：雨太快、火花是一閃、煙火在天上。 */
const INERT = new Set(['streak', 'spark', 'firework']);

/** @param {any} raw */
function decoration(raw) {
  return {
    flat: raw.flat ?? 0.25,
    glow: raw.glow ?? 0,
    trail: raw.trail ?? 0,
    twinkle: raw.twinkle ?? 0,
    add: Boolean(raw.add),
    shadow: raw.shadow ?? null,
  };
}

/** @param {any} raw @param {{ shape: string, blink?: boolean } | undefined} legacy @param {string} kind */
function appearance(raw, legacy, kind) {
  return {
    shape: raw.shape ?? legacy?.shape ?? (kind === 'fog' || kind === 'puff' ? 'blob' : 'px'),
    n: raw.n ?? 0,
    size: raw.size ?? [1, 2],
    alpha: raw.alpha ?? 0.7,
    colors: raw.colors ?? [COLORS.paper],
    ms: raw.ms ?? [8000, 12000],
    over: Boolean(raw.over),
    sway: raw.sway ?? 0,
    drift: raw.drift ?? 0,
    rise: raw.rise ?? 0,
    band: raw.band ?? null,
    ...decoration(raw),
    blink: Boolean(raw.blink ?? legacy?.blink),
  };
}

/** @param {any} raw */
function reactionOptions(raw) {
  return {
    curious: Boolean(raw.curious),
    flee: raw.flee ?? 1,
    wake: raw.wake ?? 1,
    gather: raw.gather ?? 1,
    home: raw.home ?? null,
  };
}

/**
 * 把一層的設定補齊（也接受原版 motion.json 的寫法）。
 * @param {any} raw
 */
export function normalizeLayer(raw) {
  const legacy = LEGACY[raw.kind];
  const kind = legacy ? legacy.kind : raw.kind;
  if (!KINDS.includes(kind)) return null;
  return {
    kind,
    ...appearance(raw, legacy, kind),
    on: raw.on ?? 0.15,
    speed: raw.speed ?? 3,
    land: raw.land ?? [0.5, 1],
    splash: raw.splash ?? 0,
    drops: raw.drops ?? 0,
    rays: raw.rays ?? 22,
    every: raw.every ?? [1.5, 3], // 煙火：兩發之間隔幾秒
    ...reactionOptions(raw),
    inert: INERT.has(kind),
  };
}

/**
 * 這個氣氛名稱的每一層：先找 fx.json，沒有就用原版 motion.json 的同名設定，都沒有就是空的。
 * @param {any} fxConfig content.fx @param {any} motion content.motion @param {string | null | undefined} type
 */
export function ambientLayers(fxConfig, motion, type) {
  if (!type) return [];
  const raw = fxConfig?.ambient?.[type] ?? motion?.ambient?.types?.[type] ?? [];
  return raw.map(normalizeLayer).filter(Boolean);
}

/** @param {Fx} fx @param {any} L @param {any} p @param {boolean} prewarm 一開始就散在整條路徑上，進場景時不用等它們飄進來 */
export function seed(fx, L, p, prewarm) {
  const { st, rng } = fx;
  const { w: W, h: H } = st.world;
  const band = L.band;
  p.r = rng();
  p.r2 = rng();
  p.t = prewarm ? rng() : 0;
  p.age = rng() * 100;
  p.period = lerp(L.ms[0], L.ms[1], rng()) / 1000;
  p.size = Math.round(lerp(L.size[0], L.size[1], rng()) * 2) / 2;
  p.color = L.colors[Math.floor(rng() * L.colors.length) % L.colors.length];
  p.x0 = rng() * W;
  p.y0 = band ? H * lerp(band[0], band[1], rng()) : rng() * H;
  p.ox = 0; p.oy = 0; p.vx = 0; p.vy = 0;
  p.ex = 0; p.a = 0; p.bx = p.x0; p.by = p.y0; p.on = true;
  p.dir = rng() < 0.5 ? -1 : 1;
  if (L.kind === 'fog') p.x0 = rng() * (W + p.size * 2) - p.size;
  if (L.kind === 'drift') p.th = rng() * TAU;
  if (L.kind === 'streak') p.land = lerp(L.land[0], L.land[1], rng());
  if (L.kind === 'spark') strike(fx, L, p, false);
  return p;
}

/** 火花換一個地方閃：不落在玩家身上（靠近時散開）。 @param {Fx} fx @param {any} L @param {any} p @param {boolean} live */
function strike(fx, L, p, live) {
  const { st, rng, R } = fx;
  const { w: W, h: H } = st.world;
  const band = L.band ?? [0, 1];
  p.bx = rng() * W;
  p.by = H * lerp(band[0], band[1], rng());
  const a = st.actor;
  const dx = p.bx - a.x;
  const dy = p.by - (a.y - R.bodyUp);
  const d = Math.hypot(dx, dy);
  if (d < R.fleeR && st.lv.react) {
    const k = R.fleeR / (d || 1);
    p.bx = a.x + (dx || 1) * k;
    p.by = a.y - R.bodyUp + dy * k;
  }
  p.zig = rng() < 0.6;
  p.w = p.size * (rng() < 0.5 ? -0.8 : 0.8);
  if (live && L.drops && st.lv.burst > 0 && inCam(fx, p.bx, p.by, 8)) {
    const n = count(fx, L.drops);
    for (let i = 0; i < n; i++) {
      emit(fx, { x: p.bx, y: p.by + p.size * 0.5, vx: (rng() - 0.5) * 26, vy: -8 - rng() * 14, g: 130, drag: 0.6,
        life: 0.32 + rng() * 0.3, size: 1, color: p.color, alpha: 0.9, add: true });
    }
  }
}

/** @param {Fx} fx @param {any} L @param {any} p @param {number} dt */
function riseOrFall(fx, L, p, dt) {
  const { rng, st: { world: { w: W, h: H } } } = fx;
  p.t += dt / p.period;
  if (p.t >= 1 || p.t < 0) {
    p.t = mod(p.t, 1);
    p.x0 = rng() * W;
    p.ox = 0; p.oy = 0; p.vx = 0; p.vy = 0; p.ex = 0;
  }
  const b0 = L.band ? L.band[0] : -0.04;
  const b1 = L.band ? L.band[1] : 1.04;
  p.by = L.kind === 'rise' ? H * lerp(b1, b0, p.t) : H * lerp(b0, b1, p.t);
  p.bx = mod(p.x0 + L.drift * p.t + Math.sin(p.t * TAU * 2 + p.r * TAU) * L.sway, W);
  return Math.min(1, Math.sin(Math.PI * p.t) * 3);
}

/** @param {Fx} fx @param {any} L @param {any} p @param {number} dt */
function streakPath(fx, L, p, dt) {
  const { rng, st } = fx;
  const { w: W, h: H } = st.world;
  p.t += dt / p.period;
  if (p.t >= 1 || p.t < 0) {
    if (p.t >= 1 && L.splash && rng() < L.splash && st.lv.burst > 0 && inCam(fx, p.bx, p.by, 4)) splash(fx, p.bx, p.by, p.color);
    p.t = mod(p.t, 1);
    p.x0 = rng() * W;
    p.land = lerp(L.land[0], L.land[1], rng());
  }
  p.by = H * lerp(-0.04, p.land, p.t);
  p.bx = mod(p.x0 + L.drift * p.t * p.land, W);
}

/** @param {Fx} fx @param {any} L @param {any} p @param {number} dt */
function puffPath(fx, L, p, dt) {
  const { rng, st: { world: { w: W, h: H } } } = fx;
  p.t += dt / p.period;
  if (p.t >= 1 || p.t < 0) {
    p.t = mod(p.t, 1);
    p.x0 = rng() * W;
    p.y0 = H * lerp(L.band?.[0] ?? 0.5, L.band?.[1] ?? 1, rng());
    p.ox = 0; p.oy = 0; p.vx = 0; p.vy = 0;
  }
  p.by = p.y0 - p.t * L.rise;
  p.bx = p.x0 + Math.sin(p.t * TAU + p.r2 * TAU) * L.sway;
  return Math.min(1, p.t * 5) * (1 - p.t);
}

/** 氣氛粒子照自己的路徑走一步。 @param {Fx} fx @param {any} L @param {any} p @param {number} dt 秒（倒帶時是負的） */
export function path(fx, L, p, dt) {
  const { st } = fx;
  const { w: W, h: H } = st.world;
  p.age += dt;
  let alpha = L.alpha;
  switch (L.kind) {
    case 'rise':
    case 'fall':
      alpha *= riseOrFall(fx, L, p, dt);
      break;
    case 'streak':
      streakPath(fx, L, p, dt);
      break;
    case 'puff':
      alpha *= puffPath(fx, L, p, dt);
      break;
    case 'fog': {
      const span = W + p.size * 2;
      p.x0 = mod(p.x0 + p.size + p.dir * W / p.period * dt, span) - p.size;
      p.bx = p.x0;
      p.by = p.y0 + Math.sin(TAU * (p.r + p.age / p.period * 4)) * 1.5;
      alpha *= 0.65 + 0.35 * Math.sin(TAU * (p.r2 + p.age / p.period * 3));
      break;
    }
    case 'wander': {
      p.bx = p.x0 + Math.sin(TAU * (p.age / p.period + p.r)) * L.sway;
      p.by = p.y0 + Math.sin(TAU * (p.age / (p.period * 1.37) + p.r2)) * L.sway * 0.6;
      break;
    }
    case 'drift': {
      p.th += (p.r2 - 0.5) * dt * 0.5;
      p.x0 = mod(p.x0 + Math.cos(p.th) * L.speed * dt, W);
      const b0 = H * (L.band?.[0] ?? 0);
      const span = H * ((L.band?.[1] ?? 1) - (L.band?.[0] ?? 0));
      p.y0 = b0 + mod(p.y0 - b0 + Math.sin(p.th) * L.speed * 0.6 * dt, span);
      p.bx = p.x0;
      p.by = p.y0;
      break;
    }
    case 'slide': {
      p.x0 = mod(p.x0 + W / p.period * dt, W);
      p.bx = p.x0;
      p.by = p.y0 + Math.sin(TAU * (p.age / p.period * 3 + p.r)) * L.sway;
      break;
    }
    case 'spark': {
      p.t += Math.abs(dt) / p.period;
      if (p.t >= 1) {
        p.t -= Math.floor(p.t);
        strike(fx, L, p, true);
      }
      const u = p.t / L.on;
      p.on = u < 1;
      alpha *= 1 - u;
      break;
    }
    default:
      break;
  }
  // 螢火蟲的明滅：亮的時間比暗的長一點（全暗太久整個場景會像沒有東西）
  if (L.blink) alpha *= Math.max(0, Math.min(1, 0.3 + 0.9 * Math.sin(TAU * (p.r2 + p.age / (p.period * 0.45)))));
  if (L.twinkle) alpha *= 1 - L.twinkle * (0.5 + 0.5 * Math.sin(TAU * (p.age * (0.5 + p.r2) + p.r * 7)));
  p.a = alpha;
}

/** actorReaction 的結果：每顆粒子每幀都重用這一個，不配新物件（呼叫端馬上讀走）。 */
const force = { ax: 0, ay: 0, excite: 0 };

/** @param {Fx} fx @param {any} L @param {number} x @param {number} y @returns {typeof force} */
function actorReaction(fx, L, x, y) {
  const { st: { actor: a }, R } = fx;
  let ax = 0;
  let ay = 0;
  let excite = 0;

  const dx = x - a.x;
  const dy = y - (a.y - R.bodyUp);
  const reach = Math.max(R.wakeR, R.fleeR, L.curious ? R.curiousR : 0);
  if (dx < reach && dx > -reach && dy < reach && dy > -reach) {
    const d = Math.hypot(dx, dy) || 0.001;
    const nx = dx / d;
    const ny = dy / d;
    const curious = L.curious && !a.moving && a.stillMs > R.curiousAfterMs;
    if (curious && d < R.curiousR) {
      // 站著不動一陣子，螢火蟲會好奇地靠過來，在身邊慢慢繞
      const pull = (d - R.curiousRing) * R.curiousK;
      ax += -nx * pull + -ny * 14;
      ay += -ny * pull + nx * 14;
      excite = 0.5 * (1 - d / R.curiousR);
    } else if (d < R.fleeR) {
      const f = (1 - d / R.fleeR) * R.fleeK * L.flee * (a.moving ? 1 : R.fleeIdle);
      ax += nx * f;
      ay += ny * f;
    }
    if (a.moving && d < R.wakeR) {
      // 走過去揚起：順著走的方向帶一下、往上掀、往兩邊捲
      const speed = Math.hypot(a.vx, a.vy) || 1;
      const hx = a.vx / speed;
      const hy = a.vy / speed;
      const side = hx * dy - hy * dx >= 0 ? 1 : -1;
      const f = (1 - d / R.wakeR) ** 2 * R.wakeK * L.wake;
      ax += (hx * 0.55 + -hy * side * R.wakeCurl) * f;
      ay += (hy * 0.55 + hx * side * R.wakeCurl - R.wakeLift) * f;
    }
  }
  force.ax = ax;
  force.ay = ay;
  force.excite = excite;
  return force;
}

/** @param {Fx['st']['impulses']} impulses @param {any} p @param {number} x @param {number} y */
function applyImpulses(impulses, p, x, y) {
  for (let i = 0; i < impulses.length; i++) {
    const I = impulses[i];
    const ix = x - I.x;
    const iy = y - I.y;
    if (ix > I.R || ix < -I.R || iy > I.R || iy < -I.R) continue;
    const d = Math.hypot(ix, iy) || 0.001;
    if (d > I.R) continue;
    const f = (1 - d / I.R) * I.K;
    p.vx += ix / d * f;
    p.vy += iy / d * f - f * 0.25;
  }
}

/**
 * 玩家對氣氛粒子的影響：散開、揚起、聚過去。
 * 靜止的粒子（速度、位移都是 0）在角色、聚集、衝擊的範圍外時，上面三種力都只做方框比較，速度與位移的長度直接是 0，
 * 不呼叫 Math.hypot（Math.hypot(±0, ±0) 本來就是 +0，結果逐位元相同）。
 * @param {Fx} fx @param {any} L @param {any} p @param {number} dt 秒 @param {number} now
 * @param {number} [damp] Math.exp(-R.damp * dt)：整幀都一樣，schedule.js 的 update() 算一次傳進來
 */
export function react(fx, L, p, dt, now, damp = Math.exp(-fx.R.damp * dt)) {
  const { st, R } = fx;
  const x = p.bx + p.ox;
  const y = p.by + p.oy;
  const f = actorReaction(fx, L, x, y);
  let ax = f.ax;
  let ay = f.ay;
  let excite = f.excite;

  const gathers = st.gathers;
  for (let i = 0; i < gathers.length; i++) {
    const G = gathers[i];
    const gx = G.x - x;
    const gy = G.y - y;
    if (gx > G.R || gx < -G.R || gy > G.R || gy < -G.R) continue;
    const d = Math.hypot(gx, gy) || 0.001;
    if (d > G.R) continue;
    const u = (now - G.at) / G.ms;
    const env = Math.min(1, u * 6) * Math.min(1, (1 - u) * 4);
    if (env <= 0) continue;
    const nx = gx / d;
    const ny = gy / d;
    const pull = (d - G.ring) * R.gatherK * L.gather * env;
    const swirl = R.gatherSwirl * env * (1 - d / G.R) * L.gather;
    ax += nx * pull - ny * swirl;
    ay += ny * pull + nx * swirl;
    excite = Math.max(excite, env * (1 - d / G.R));
  }

  applyImpulses(st.impulses, p, x, y);

  const home = L.home ?? R.home;
  p.vx += (ax - p.ox * home) * dt;
  p.vy += (ay - p.oy * home) * dt;
  p.vx *= damp;
  p.vy *= damp;
  const v = p.vx === 0 && p.vy === 0 ? 0 : Math.hypot(p.vx, p.vy);
  if (v > R.maxSpeed) {
    p.vx *= R.maxSpeed / v;
    p.vy *= R.maxSpeed / v;
  }
  p.ox += p.vx * dt;
  p.oy += p.vy * dt;
  const o = p.ox === 0 && p.oy === 0 ? 0 : Math.hypot(p.ox, p.oy);
  if (o > R.maxOffset) {
    p.ox *= R.maxOffset / o;
    p.oy *= R.maxOffset / o;
  }
  p.ex += (excite - p.ex) * Math.min(1, dt * 8);
  // 被吸引過來的螢火蟲（好奇靠近、調查時聚過來）保持亮著，不然剛好暗掉就看不出牠們來了
  if (L.blink && p.ex > 0.02) p.a = Math.max(p.a, L.alpha * Math.min(1, p.ex * 3));
}

/** 把附近的氣氛粒子往外推一下（進門、拿到卡）。 @param {Fx} fx @param {number} x @param {number} y */
export function push(fx, x, y, radius = 70, strength = 120) {
  const { st } = fx;
  if (st.lv.react) st.impulses.push({ x, y, R: radius, K: strength });
}

/** 調查時讓附近的氣氛粒子聚過來、繞一圈、再散開。 @param {Fx} fx @param {number} x @param {number} y */
export function gather(fx, x, y, ms = fx.R.gatherMs, radius = fx.R.gatherR, ring = fx.R.gatherRing) {
  const { st } = fx;
  if (!st.lv.react) return;
  st.gathers.push({ x, y, at: st.now, ms, R: radius, ring });
  if (st.gathers.length > 3) st.gathers.shift();
}
