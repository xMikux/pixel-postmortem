// @ts-check
// 現成的一次性特效（Task RF6c 從 fx-engine.js 拆出來）：調查閃光、門、重播、小遊戲過關與失敗、打到東西、彩蛋。
// 腳步揚塵與落地在 steps.js，拿到卡在 cards.js。

/** @import { Fx } from './state.js' */
import { gather, push } from './ambient.js';
import { count, flash, shake } from './levels.js';
import { TAU, emit } from './pool.js';

/** 一圈往外噴的小點。 @param {Fx} fx @param {number} x @param {number} y @param {number} n @param {any} [o] */
export function spray(fx, x, y, n, o = {}) {
  const { rng, colors } = fx;
  const total = count(fx, n);
  const palette = o.colors ?? [colors.gold, colors.paper];
  const speed = o.speed ?? 40;
  for (let i = 0; i < total; i++) {
    const angle = (o.from ?? 0) + (o.arc ?? TAU) * (i + rng() * 0.6) / total;
    const v = speed * (0.55 + rng() * 0.6);
    emit(fx, { shape: o.shape ?? 'px', x, y, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v * (o.squash ?? 1) - (o.up ?? 0),
      g: o.g ?? 0, drag: o.drag ?? 3, life: (o.life ?? 0.4) * (0.7 + rng() * 0.6), size: o.size ?? 1, size1: o.size1 ?? o.size ?? 1,
      color: palette[i % palette.length], alpha: o.alpha ?? 1, add: o.add ?? true, over: o.over ?? true });
  }
}

/** 調查閃光：四芒星、一圈光、幾顆小星，附近的氣氛粒子聚過來。 @param {Fx} fx @param {number} x @param {number} y */
export function inspect(fx, x, y, talk = false) {
  const { rng, colors } = fx;
  const color = talk ? colors.lime : colors.gold;
  emit(fx, { shape: 'glint', x, y, life: 0.34, size: 7, color: colors.paper, alpha: 0.95, add: true });
  emit(fx, { shape: 'ring', x, y, life: 0.36, size: 4, size1: 15, color, alpha: 0.85, add: true });
  if (talk) {
    const n = count(fx, 3);
    for (let i = 0; i < n; i++) {
      emit(fx, { x: x + (i - 1) * 5, y: y - 4, vx: (rng() - 0.5) * 8, vy: -22 - rng() * 10, drag: 1.2, delay: i * 0.07,
        life: 0.55, size: 1.5, size1: 1, color: i % 2 ? colors.paper : colors.lime, alpha: 0.9, add: true });
    }
  } else {
    spray(fx, x, y, 6, { speed: 46, life: 0.34, colors: [colors.gold, colors.paper] });
  }
  gather(fx, x, y);
}

/** 開門：門口一圈金光往外擴、光點往上飄。 @param {Fx} fx @param {number} x @param {number} y */
export function doorOpen(fx, x, y) {
  const { rng, colors } = fx;
  emit(fx, { shape: 'ring', x, y, life: 0.42, size: 9, size1: 22, flat: 0.55, color: colors.gold, alpha: 0.95, add: true });
  emit(fx, { shape: 'ring', x, y, life: 0.5, delay: 0.08, size: 6, size1: 28, flat: 0.55, color: colors.paper, alpha: 0.5, add: true });
  emit(fx, { shape: 'glint', x, y, life: 0.3, size: 8, color: colors.paper, alpha: 0.9, add: true });
  const n = count(fx, 12);
  for (let i = 0; i < n; i++) {
    const a = TAU * i / n;
    emit(fx, { x: x + Math.cos(a) * 10, y: y + Math.sin(a) * 5, vx: Math.cos(a) * 8, vy: -26 - rng() * 22, drag: 1,
      life: 0.4 + rng() * 0.25, size: 1.5, size1: 1, color: i % 3 ? colors.gold : colors.paper, alpha: 0.95, add: true });
  }
  push(fx, x, y, 60, 110);
}

/** 門還鎖著：幾顆灰色小點掉下來。 @param {Fx} fx @param {number} x @param {number} y */
export function doorLocked(fx, x, y) {
  const { colors } = fx;
  emit(fx, { shape: 'ring', x, y, life: 0.26, size: 8, size1: 12, flat: 0.55, color: colors.steel, alpha: 0.7 });
  spray(fx, x, y, 5, { speed: 26, g: 130, drag: 1, life: 0.34, colors: [colors.mist, colors.steel], add: false });
}

/** 門剛解鎖（這間房間的證據拿齊了）：光柱、兩圈金光、往上噴的光點。 @param {Fx} fx @param {number} x @param {number} y */
export function doorUnlock(fx, x, y) {
  const { rng, colors } = fx;
  emit(fx, { shape: 'beam', x, y: y + 5, life: 1, size: 16, h: 52, color: colors.gold, alpha: 0.9, add: true, over: false });
  emit(fx, { shape: 'ring', x, y, life: 0.6, size: 8, size1: 30, flat: 0.55, color: colors.gold, alpha: 0.95, add: true });
  emit(fx, { shape: 'ring', x, y, life: 0.7, delay: 0.18, size: 8, size1: 38, flat: 0.55, color: colors.paper, alpha: 0.6, add: true });
  emit(fx, { shape: 'glint', x, y: y - 8, life: 0.5, size: 11, color: colors.paper, alpha: 1, add: true });
  const n = count(fx, 20);
  for (let i = 0; i < n; i++) {
    emit(fx, { shape: i % 4 ? 'px' : 'plus', x: x + (rng() - 0.5) * 20, y, vx: (rng() - 0.5) * 44, vy: -50 - rng() * 60, g: 120, drag: 0.8,
      delay: rng() * 0.25, life: 0.6 + rng() * 0.5, size: i % 4 ? 1.5 : 2, size1: 1, color: i % 3 ? colors.gold : colors.paper,
      alpha: 1, add: true });
  }
  gather(fx, x, y - 6, 1100, 120, 16);
  flash(fx, colors.gold, 380, 0.12);
}

/** 重播開始：氣氛粒子倒帶、畫面閃一下紫色、影子在起點凝聚成形。 @param {Fx} fx @param {number} x @param {number} y */
export function replayStart(fx, x, y) {
  const { st, rng, R, colors } = fx;
  st.rewind = st.lv.screen ? { at: st.now, ms: 750 } : null;
  flash(fx, colors.plum, 420, 0.5);
  const cy = y - R.bodyUp;
  emit(fx, { shape: 'ring', x, y: cy, life: 0.5, size: 30, size1: 4, color: colors.violet, alpha: 0.9, add: true, spin: 2 });
  emit(fx, { shape: 'ring', x, y: cy, life: 0.5, delay: 0.1, size: 20, size1: 3, color: colors.paper, alpha: 0.6, add: true, spin: -2 });
  const n = count(fx, 16);
  for (let i = 0; i < n; i++) {
    const a = TAU * i / n;
    const r = 26 + rng() * 10;
    const life = 0.4 + rng() * 0.15;
    emit(fx, { x: x + Math.cos(a) * r, y: cy + Math.sin(a) * r, vx: -Math.cos(a) * r / life, vy: -Math.sin(a) * r / life,
      life, size: 1.5, size1: 1, color: i % 2 ? colors.violet : colors.paper, alpha: 0.9, add: true });
  }
  emit(fx, { shape: 'glint', x, y: cy, delay: 0.4, life: 0.3, size: 8, color: colors.paper, alpha: 0.9, add: true });
}

/**
 * 重播結束：影子散成往上飄的光點，調查員回到紀錄碎片旁。
 * @param {Fx} fx @param {number} gx @param {number} gy @param {number} x @param {number} y
 */
export function replayEnd(fx, gx, gy, x, y) {
  const { rng, R, colors } = fx;
  flash(fx, colors.paper, 300, 0.22);
  const n = count(fx, 16);
  for (let i = 0; i < n; i++) {
    emit(fx, { x: gx + (rng() - 0.5) * 12, y: gy - rng() * 22, vx: (rng() - 0.5) * 16, vy: -16 - rng() * 26, drag: 0.8,
      delay: rng() * 0.12, life: 0.6 + rng() * 0.4, size: 1.5, size1: 1, color: i % 2 ? colors.violet : colors.paper, alpha: 0.75, add: true });
  }
  emit(fx, { shape: 'ring', x: gx, y: gy - R.bodyUp, life: 0.45, size: 4, size1: 22, color: colors.violet, alpha: 0.7, add: true });
  emit(fx, { shape: 'ring', x, y: y - R.bodyUp, delay: 0.1, life: 0.4, size: 18, size1: 4, color: colors.lime, alpha: 0.8, add: true });
  push(fx, gx, gy - R.bodyUp, 70, 100);
}

/**
 * 小遊戲過關：鏡頭上方撒彩紙、角色身上一圈金色星星。
 * @param {Fx} fx @param {number} x @param {number} y @param {{ camX: number, camY: number, viewW: number }} view
 */
export function won(fx, x, y, view) {
  const { cfg, rng, R, colors } = fx;
  flash(fx, colors.gold, 460, 0.24);
  const cy = y - R.bodyUp;
  emit(fx, { shape: 'ring', x, y: cy, life: 0.6, size: 6, size1: 40, color: colors.gold, alpha: 0.95, add: true });
  emit(fx, { shape: 'glint', x, y: cy, life: 0.5, size: 12, color: colors.paper, alpha: 1, add: true });
  spray(fx, x, cy, 14, { speed: 90, life: 0.7, drag: 2.2, shape: 'plus', size: 2, size1: 1 });
  const n = count(fx, 60);
  for (let i = 0; i < n; i++) {
    emit(fx, { shape: 'bar', x: view.camX + view.viewW * (i + rng()) / n, y: view.camY - 6 - rng() * 90, vx: (rng() - 0.5) * 40,
      vy: 130 + rng() * 90, drag: 0.25, g: 20, delay: rng() * 0.3, life: 1.7 + rng() * 0.8, size: 2 + (i % 3 === 0 ? 1 : 0),
      spin: 6 + rng() * 8, color: cfg.confetti[i % cfg.confetti.length], alpha: 1 });
  }
  push(fx, x, cy, 120, 160);
}

/** 小遊戲失敗：畫面閃紅、震一下、影子碎掉。 @param {Fx} fx @param {number} x @param {number} y */
export function lost(fx, x, y) {
  const { R, colors } = fx;
  flash(fx, colors.red, 480, 0.4);
  shake(fx, 3, 340);
  const cy = y - R.bodyUp;
  emit(fx, { shape: 'ring', x, y: cy, life: 0.4, size: 4, size1: 24, color: colors.red, alpha: 0.9 });
  emit(fx, { shape: 'ring', x, y: cy, life: 0.55, delay: 0.08, size: 4, size1: 36, color: colors.paper, alpha: 0.6 });
  spray(fx, x, cy, 20, { speed: 80, g: 220, drag: 0.6, up: 40, life: 0.7, size: 3, size1: 1,
    colors: [colors.red, colors.mist, colors.paper, colors.red] });
  push(fx, x, cy, 90, 140);
}

/** 打到、翻到東西：幾顆火花。 @param {Fx} fx @param {number} x @param {number} y */
export function hit(fx, x, y) {
  const { colors } = fx;
  emit(fx, { shape: 'glint', x, y, life: 0.2, size: 5, color: colors.paper, alpha: 0.95, add: true });
  spray(fx, x, y, 6, { speed: 60, life: 0.26, drag: 4, colors: [colors.gold, colors.paper, colors.orange] });
}

/** 東西被打開、打掉了：一圈光加碎屑。good＝找到了（金色），不然是灰的。 @param {Fx} fx @param {number} x @param {number} y */
export function pop(fx, x, y, good = true) {
  const { colors } = fx;
  if (good) {
    emit(fx, { shape: 'ring', x, y, life: 0.45, size: 4, size1: 22, color: colors.gold, alpha: 0.95, add: true });
    emit(fx, { shape: 'glint', x, y, life: 0.4, size: 10, color: colors.paper, alpha: 1, add: true });
    spray(fx, x, y, 12, { speed: 70, g: 120, drag: 1.4, up: 20, life: 0.5, colors: [colors.gold, colors.paper] });
  } else {
    spray(fx, x, y, 7, { speed: 26, drag: 2, up: 8, life: 0.5, size: 2, size1: 1, add: false, colors: [colors.mist, colors.steel] });
  }
}

/** 找到彩蛋：一圈金色十字星。 @param {Fx} fx @param {number} x @param {number} y */
export function egg(fx, x, y) {
  const { colors } = fx;
  emit(fx, { shape: 'ring', x, y, life: 0.5, size: 4, size1: 26, color: colors.gold, alpha: 0.9, add: true });
  spray(fx, x, y, 10, { speed: 70, life: 0.6, drag: 2.4, shape: 'plus', size: 2, size1: 1 });
}
