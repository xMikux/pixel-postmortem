// 自製 8-bit 音樂產生器：純程式合成（方波、三角波、NES 式 LFSR 雜訊），不取樣任何現成音源，內容固定（沒有亂數）。
// 用法：node scripts/chiptune.mjs [輸出資料夾，預設 audio-source/original]
// 網站音檔請用 python3 scripts/audio-optimize.py 重產。
// 選定的版本：開場用 C（偵探感）＋「繼續」短版；過場（走地圖）用 steps（偵探步伐）；
// 過關選 solved（破案），失敗另做一個跟它成對的；
// 其他候選（開場 A、B，過場 tick、hop，過關 fanfare、chime）落選，放開發者小房間。
// 開發者小房間用 C（燭光與草稿），A、B 留給點唱機。
// 祭典廣場點燈做了 A、B、C 三個候選，選定 A（含最後一亮的短音）；B、C 落選，放開發者小房間（只留整段，檔名 reject-lantern-*）。
// 授權：這支程式是程式碼（MIT）；它產生的音檔跟自製美術一樣 All rights reserved（見 ASSETS-LICENSE.md）。
//
// 開場的時間點對齊 introTimeline([5,10])（public/js/game/features/intro/rules.js，PIXEL／POSTMORTEM）：改那邊的時間表或標題字數要回來一起改。
//   字掉落 450..1641（第一行 61ms、第二行 83ms 一個），落地 894、1841
//   標籤 1951、副標 2101、影子 2241（800ms）、角色 2841（600ms）、CASE OPEN 3541、淡出 4641..5041
// 過場的時間點照 travelTimeline（public/js/game/travelmap.js、content/shared/data/travelmap.json）：
//   循環段從 walkFrom 播到 arriveAt，抵達收尾在 arriveAt；走多遠、有沒有跳過都由遊戲決定，這裡只產生素材。
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';


const SR = 44100;
const LETTERS = [450, 511, 572, 633, 694, 894, 977, 1060, 1143, 1226, 1309, 1392, 1475, 1558, 1641];
const LAND = [894, 1841];
const T = { tag: 1951, subtitle: 2101, shadow: 2241, hero: 2841, start: 3541, end: 4641, total: 5041 };

const midi = (n) => 440 * 2 ** ((n - 69) / 12);
const NOTE = (name) => {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]];
  return 12 * (Number(m[3]) + 1) + base + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
};

function makeBuf(ms) { return new Float32Array(Math.ceil((ms / 1000) * SR)); }

function envelope(tms, a, d, s, dur, r) {
  if (tms < a) return tms / a;
  if (tms < a + d) return 1 - (1 - s) * ((tms - a) / d);
  if (tms < dur) return s;
  return s * Math.max(0, 1 - (tms - dur) / r);
}

/** 一個音：wave = 'pulse' | 'tri' | 'noise'；env = {a,d,s,r} ms／比例 */
function tone(buf, { at, dur, freq, wave = 'pulse', duty = 0.5, vol = 0.2, a = 4, d = 60, s = 0.6, r = 60,
  slide = 0, vib = 0, vibTiming = { hz: 6, attack: 200 }, noisePeriod = 1 }) {
  const start = Math.floor((at / 1000) * SR);
  const len = Math.floor(((dur + r) / 1000) * SR);
  let phase = 0; let lfsr = 1; let noiseVal = 1; let noiseCount = 0;
  for (let i = 0; i < len; i++) {
    const idx = start + i; if (idx >= buf.length) break;
    const tms = (i / SR) * 1000;
    const env = envelope(tms, a, d, s, dur, r);
    let f = freq * 2 ** ((slide * Math.min(1, tms / Math.max(1, dur))) / 12);
    if (vib) f *= 2 ** ((vib * Math.sin(2 * Math.PI * vibTiming.hz * (tms / 1000)) * Math.min(1, tms / vibTiming.attack)) / 12);
    phase = (phase + f / SR) % 1;
    let v;
    if (wave === 'pulse') v = phase < duty ? 1 : -1;
    else if (wave === 'tri') v = 4 * Math.abs(phase - 0.5) - 1;
    else { // NES 式 15-bit LFSR 雜訊
      noiseCount++;
      if (noiseCount >= noisePeriod) { noiseCount = 0; const bit = (lfsr ^ (lfsr >> 1)) & 1; lfsr = (lfsr >> 1) | (bit << 14); noiseVal = (lfsr & 1) ? 1 : -1; }
      v = noiseVal;
    }
    // 量化成 4-bit 音量，聽起來更像晶片
    const q = Math.round(env * 15) / 15;
    buf[idx] += v * vol * q;
  }
}

const blip = (buf, at, n, o = {}) => tone(buf, { at, dur: 45, freq: midi(n), duty: 0.125, vol: 0.13, a: 1, d: 30, s: 0.35, r: 25, ...o });
const thump = (buf, at, n, o = {}) => {
  tone(buf, { at, dur: 90, freq: midi(n), wave: 'tri', vol: 0.45, a: 1, d: 80, s: 0.2, r: 50, slide: -12 });
  tone(buf, { at, dur: 40, freq: 1, wave: 'noise', noisePeriod: 6, vol: 0.12, a: 1, d: 35, s: 0, r: 10, ...o });
};
const hat = (buf, at, vol = 0.05) => tone(buf, { at, dur: 18, freq: 1, wave: 'noise', noisePeriod: 1, vol, a: 1, d: 15, s: 0, r: 8 });
const whoosh = (buf, at, dur, vol = 0.07) => {
  // 雜訊週期從細到粗：像東西掃過
  const steps = 8;
  for (let k = 0; k < steps; k++) {
    const p = Math.sin((Math.PI * (k + 0.5)) / steps);
    tone(buf, { at: at + (dur * k) / steps, dur: dur / steps, freq: 1, wave: 'noise', noisePeriod: 2 + k * 2, vol: vol * p, a: 2, d: 5, s: 1, r: 10 });
  }
};
const chord = (buf, at, dur, notes, o = {}) => notes.forEach((n, i) =>
  tone(buf, { at: at + i * 0, dur, freq: midi(n), duty: i === 0 ? 0.5 : 0.25, vol: 0.1, a: 3, d: 120, s: 0.55, r: 220, ...o }));

// ── A：調查開始（A 小調 → 結尾轉亮的 C 大調） ──
function versionA() {
  const b = makeBuf(T.total + 300);
  const scale1 = ['A4', 'C5', 'D5', 'E5', 'G5'];                          // PIXEL：五聲音階往上
  const scale2 = ['A4', 'B4', 'C5', 'D5', 'E5', 'F5', 'G5', 'A5', 'B5', 'C6']; // POSTMORTEM：十個字一路爬上去
  LETTERS.forEach((at, i) => blip(b, at, NOTE(i < 5 ? scale1[i] : scale2[i - 5])));
  thump(b, LAND[0], NOTE('A2'));
  thump(b, LAND[1], NOTE('A2'));
  chord(b, LAND[1] + 10, 420, [NOTE('A3'), NOTE('C4'), NOTE('E4'), NOTE('B4')]); // Am(add9) 懸著
  blip(b, T.tag, NOTE('E6'), { duty: 0.25 });
  blip(b, T.subtitle, NOTE('A6'), { duty: 0.25, vol: 0.08 });
  // 影子：低音三角波走路＋掃過
  whoosh(b, T.shadow, 800);
  ['A2', 'A2', 'G2', 'E2'].forEach((n, i) => tone(b, { at: T.shadow + i * 200, dur: 150, freq: midi(NOTE(n)), wave: 'tri', vol: 0.35, a: 2, d: 40, s: 0.6, r: 30 }));
  // 角色追進來：快速上行琶音
  ['C5', 'E5', 'G5', 'C6', 'E6', 'G6'].forEach((n, i) => blip(b, T.hero + i * 70, NOTE(n), { duty: 0.25, vol: 0.1, dur: 60 }));
  for (let k = 0; k < 6; k++) hat(b, T.hero + k * 100);
  // CASE OPEN：F → G → C 的小號角
  chord(b, T.start - 300, 140, [NOTE('F3'), NOTE('A4'), NOTE('C5')], { r: 40 });
  chord(b, T.start - 150, 140, [NOTE('G3'), NOTE('B4'), NOTE('D5')], { r: 40 });
  thump(b, T.start, NOTE('C3'));
  chord(b, T.start, 700, [NOTE('C3'), NOTE('E5'), NOTE('G5'), NOTE('C6')], { vib: 0.15, r: 600 });
  tone(b, { at: T.start, dur: 700, freq: midi(NOTE('C3')), wave: 'tri', vol: 0.35, a: 2, d: 100, s: 0.7, r: 500 });
  return b;
}

// ── B：極簡（只有掉字聲、落地、結尾兩音） ──
function versionB() {
  const b = makeBuf(T.total + 300);
  LETTERS.forEach((at, i) => blip(b, at, NOTE(i < 5 ? 'E5' : 'A5') + (i % 2 ? 0 : 12), { vol: 0.09 }));
  thump(b, LAND[0], NOTE('E2'));
  thump(b, LAND[1], NOTE('A2'));
  whoosh(b, T.shadow, 800, 0.05);
  // 結尾：G → C 兩個音「叮—咚」
  tone(b, { at: T.start - 140, dur: 110, freq: midi(NOTE('G5')), duty: 0.25, vol: 0.14, a: 2, d: 60, s: 0.5, r: 40 });
  tone(b, { at: T.start, dur: 500, freq: midi(NOTE('C6')), duty: 0.25, vol: 0.14, a: 2, d: 150, s: 0.5, r: 500, vib: 0.12 });
  tone(b, { at: T.start, dur: 500, freq: midi(NOTE('C3')), wave: 'tri', vol: 0.3, a: 2, d: 120, s: 0.5, r: 400 });
  return b;
}

// ── C：偵探感（低音一路走、小調收在懸疑的和弦） ──
function versionC() {
  const b = makeBuf(T.total + 300);
  LETTERS.forEach((at, i) => blip(b, at, NOTE(['E5', 'G5', 'A5', 'B5', 'D6'][i % 5]) - (i < 5 ? 0 : 0), { duty: 0.25, vol: 0.09 }));
  thump(b, LAND[0], NOTE('E2'));
  thump(b, LAND[1], NOTE('A1'));
  // 落地後：八分音符的行走低音（約 145 BPM，一拍 ≈ 207ms 的一半）
  const step = 207;
  const walk = ['A2', 'A2', 'C3', 'A2', 'D3', 'D#3', 'E3', 'G3', 'A2', 'A2', 'C3', 'A2', 'E3', 'D3', 'C3', 'B2'];
  walk.forEach((n, i) => {
    const at = LAND[1] + 100 + i * step / 2 * 1;
    if (at < T.start - 50) tone(b, { at, dur: 80, freq: midi(NOTE(n)), wave: 'tri', vol: 0.32, a: 2, d: 30, s: 0.6, r: 20 });
  });
  for (let at = LAND[1] + 100; at < T.start - 50; at += step) hat(b, at + step / 2, 0.04);
  // 旋律（影子時）
  [['A4', 0], ['C5', 1], ['E5', 2], ['D#5', 3], ['E5', 4], ['B4', 6]].forEach(([n, k]) =>
    tone(b, { at: T.shadow + k * step / 1.5, dur: 120, freq: midi(NOTE(n)), duty: 0.5, vol: 0.09, a: 3, d: 50, s: 0.6, r: 60 }));
  whoosh(b, T.shadow, 800, 0.04);
  // 角色：短琶音
  ['A5', 'C6', 'E6'].forEach((n, i) => blip(b, T.hero + i * 90, NOTE(n), { duty: 0.25, vol: 0.09 }));
  // CASE OPEN：Am(maj7) 懸著（調查才剛開始）
  thump(b, T.start, NOTE('A1'));
  chord(b, T.start, 800, [NOTE('A3'), NOTE('C5'), NOTE('E5'), NOTE('G#5')], { vib: 0.12, r: 700, vol: 0.09 });
  tone(b, { at: T.start, dur: 800, freq: midi(NOTE('A2')), wave: 'tri', vol: 0.35, a: 2, d: 100, s: 0.7, r: 600 });
  return b;
}

// 短版（「繼續」1.4 秒）：一個音階上行＋叮
function versionShort() {
  const b = makeBuf(1700);
  ['C5', 'E5', 'G5'].forEach((n, i) => blip(b, 60 + i * 60, NOTE(n), { duty: 0.25, vol: 0.1 }));
  tone(b, { at: 240, dur: 300, freq: midi(NOTE('C6')), duty: 0.25, vol: 0.12, a: 2, d: 100, s: 0.5, r: 400, vib: 0.1 });
  tone(b, { at: 240, dur: 300, freq: midi(NOTE('C3')), wave: 'tri', vol: 0.3, a: 2, d: 100, s: 0.5, r: 300 });
  return b;
}

/** gain 不給就正規化到 -1 dBFS；給了就用固定增益（同一組要一起播的素材用同一個增益，音量才對得上）。 */
function toWav(buf, gain) {
  let peak = 0; for (const v of buf) peak = Math.max(peak, Math.abs(v));
  const g = gain ?? (peak > 0 ? 0.89 / peak : 1);
  const n = buf.length; const out = Buffer.alloc(44 + n * 2);
  out.write('RIFF', 0); out.writeUInt32LE(36 + n * 2, 4); out.write('WAVE', 8);
  out.write('fmt ', 12); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(SR, 24); out.writeUInt32LE(SR * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34);
  out.write('data', 36); out.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, buf[i] * g)) * 32767), 44 + i * 2);
  return out;
}
/** 末端 20ms 淡出（一次性的音樂用；循環段不能淡，否則接縫會掉一下）。 */
function tailFade(buf) { const t = Math.floor(0.02 * SR); for (let i = 0; i < t; i++) buf[buf.length - 1 - i] *= i / t; return buf; }
const peakOf = (buf) => { let p = 0; for (const v of buf) p = Math.max(p, Math.abs(v)); return p; };
// ── 過場（走地圖）：循環段＋抵達收尾 ──
// 完整版 1 站：地圖淡入 0–250、走 400–2200、抵達 2200、停到 4200、淡出到 4450
// 短版：走 250–1150、抵達 1150、停到 2250、淡出到 2450
const BEAT = 414;            // 145 BPM，跟開場 C 的行走低音同速
const BAR = BEAT * 4;        // 循環一小節 1656ms

/** 把一小節畫三次、取中間那次：前一次的尾音會接進開頭，循環沒有接縫。 */
function loopOf(drawBar) {
  const tmp = makeBuf(BAR * 3 + 50);
  for (let k = 0; k < 3; k++) drawBar(tmp, k * BAR);
  const s = Math.floor((BAR / 1000) * SR); const n = Math.floor((BAR / 1000) * SR);
  return tmp.slice(s, s + n);
}

const V = {
  // 1：偵探步伐（A 小調，接開場 C 的行走低音；抵達停在 E，懸著）
  steps: {
    bar(b, t0) {
      ['A2', 'C3', 'E3', 'C3', 'D3', 'D#3', 'E3', 'G2'].forEach((n, i) =>
        tone(b, { at: t0 + i * BEAT / 2, dur: 90, freq: midi(NOTE(n)), wave: 'tri', vol: 0.32, a: 2, d: 30, s: 0.6, r: 25 }));
      for (let i = 0; i < 4; i++) hat(b, t0 + i * BEAT + BEAT / 2, 0.035);
      tone(b, { at: t0 + BEAT * 2, dur: 40, freq: midi(NOTE('E5')), duty: 0.125, vol: 0.06, a: 1, d: 30, s: 0.3, r: 20 });
    },
    arrive(b, at) {
      thump(b, at, NOTE('E2'));
      tone(b, { at, dur: 70, freq: midi(NOTE('B4')), duty: 0.25, vol: 0.11, a: 1, d: 40, s: 0.5, r: 30 });
      tone(b, { at: at + 90, dur: 420, freq: midi(NOTE('E5')), duty: 0.25, vol: 0.11, a: 2, d: 120, s: 0.5, r: 500, vib: 0.12 });
      tone(b, { at: at + 90, dur: 420, freq: midi(NOTE('G#4')), duty: 0.5, vol: 0.06, a: 2, d: 120, s: 0.5, r: 500 });
    },
  },
  // 2：地圖滴答（像時鐘與雷達；抵達三音上行）
  tick: {
    bar(b, t0) {
      for (let i = 0; i < 8; i++) tone(b, { at: t0 + i * BEAT / 2, dur: 12, freq: 1, wave: 'noise', noisePeriod: i % 2 ? 1 : 3, vol: i % 2 ? 0.03 : 0.06, a: 1, d: 10, s: 0, r: 5 });
      ['A4', 'E5', 'C5', 'E5'].forEach((n, i) => tone(b, { at: t0 + i * BEAT, dur: 60, freq: midi(NOTE(n)), duty: 0.125, vol: 0.07, a: 1, d: 40, s: 0.3, r: 40 }));
      tone(b, { at: t0, dur: BEAT * 2 - 40, freq: midi(NOTE('A2')), wave: 'tri', vol: 0.22, a: 10, d: 100, s: 0.5, r: 40 });
      tone(b, { at: t0 + BEAT * 2, dur: BEAT * 2 - 40, freq: midi(NOTE('F2')), wave: 'tri', vol: 0.22, a: 10, d: 100, s: 0.5, r: 40 });
    },
    arrive(b, at) {
      ['E5', 'A5', 'C6'].forEach((n, i) => tone(b, { at: at + i * 70, dur: i === 2 ? 400 : 60, freq: midi(NOTE(n)), duty: 0.25, vol: 0.11, a: 1, d: 60, s: 0.5, r: i === 2 ? 450 : 30, vib: i === 2 ? 0.1 : 0 }));
      tone(b, { at, dur: 300, freq: midi(NOTE('A2')), wave: 'tri', vol: 0.3, a: 2, d: 100, s: 0.5, r: 300 });
    },
  },
  // 3：輕快小跑（C 大調、跳音；抵達亮的叮咚）
  hop: {
    bar(b, t0) {
      ['C3', 'G3', 'A2', 'E3', 'F2', 'C3', 'G2', 'D3'].forEach((n, i) =>
        tone(b, { at: t0 + i * BEAT / 2, dur: 80, freq: midi(NOTE(n)), wave: 'tri', vol: 0.3, a: 2, d: 30, s: 0.5, r: 20 }));
      [['E5', 0], ['G5', 1], ['A5', 2.5], ['G5', 3]].forEach(([n, k]) =>
        tone(b, { at: t0 + k * BEAT, dur: 110, freq: midi(NOTE(n)), duty: 0.25, vol: 0.08, a: 2, d: 50, s: 0.5, r: 40 }));
      for (let i = 0; i < 8; i++) hat(b, t0 + i * BEAT / 2, i % 2 ? 0.025 : 0.04);
    },
    arrive(b, at) {
      tone(b, { at, dur: 90, freq: midi(NOTE('G5')), duty: 0.25, vol: 0.12, a: 1, d: 50, s: 0.5, r: 30 });
      tone(b, { at: at + 110, dur: 380, freq: midi(NOTE('C6')), duty: 0.25, vol: 0.12, a: 1, d: 120, s: 0.5, r: 450, vib: 0.1 });
      tone(b, { at: at + 110, dur: 380, freq: midi(NOTE('C3')), wave: 'tri', vol: 0.3, a: 2, d: 100, s: 0.5, r: 350 });
    },
  },
};

/** 模擬一次過場：循環段從 walkFrom 播到抵達，淡出 60ms；抵達收尾；地圖淡出時整段跟著淡出。 */
function demo(v, { walkFrom, arriveAt, total, fadeMs }) {
  const loop = loopOf(v.bar);
  const b = makeBuf(total + 100);
  const s0 = Math.floor((walkFrom / 1000) * SR); const s1 = Math.floor((arriveAt / 1000) * SR);
  const fade = Math.floor(0.06 * SR);
  for (let i = s0; i < s1 + fade && i < b.length; i++) {
    const g = i < s0 + 200 ? (i - s0) / 200 : i > s1 ? 1 - (i - s1) / fade : 1;
    b[i] += loop[(i - s0) % loop.length] * g;
  }
  v.arrive(b, arriveAt);
  const f0 = Math.floor(((total - fadeMs) / 1000) * SR);
  for (let i = f0; i < b.length; i++) b[i] *= Math.max(0, 1 - (i - f0) / ((fadeMs / 1000) * SR));
  return b;
}

// ── 過關／失敗（重演關卡贏了、輸了）──
// 過關選 solved（破案）；fanfare、chime 落選。失敗跟 solved 成對：同一串琶音往下走，收在低音的小調，往下滑一點。
const P = (b, at, n, dur, o = {}) => tone(b, { at, dur, freq: midi(NOTE(n)), duty: 0.25, vol: 0.12, a: 1, d: 60, s: 0.55, r: 60, ...o });
const B = (b, at, n, dur, o = {}) => tone(b, { at, dur, freq: midi(NOTE(n)), wave: 'tri', vol: 0.32, a: 2, d: 60, s: 0.6, r: 80, ...o });

const C = {
  // 1：破案（開場的 A 小調往上爬，最後一下翻成 A 大調：謎團解開）
  solved() {
    const b = makeBuf(2100);
    ['A4', 'C5', 'E5', 'A5'].forEach((n, i) => P(b, i * 85, n, 70, { duty: 0.125 }));
    B(b, 0, 'A2', 300);
    P(b, 400, 'B5', 90); P(b, 500, 'C#6', 90);
    thump(b, 640, NOTE('A2'));
    chord(b, 640, 650, [NOTE('A3'), NOTE('C#5'), NOTE('E5'), NOTE('A5')], { vib: 0.12, r: 700, vol: 0.1 });
    B(b, 640, 'A2', 650, { r: 600 });
    return b;
  },
  // 2：號角（經典 8-bit 過關：G–C–E–G、三連音、C 大調收）
  fanfare() {
    const b = makeBuf(2100);
    const n = [['G4', 0, 110], ['C5', 120, 110], ['E5', 240, 110], ['G5', 360, 220], ['E5', 600, 100], ['G5', 700, 100], ['C6', 800, 650]];
    n.forEach(([x, at, d], i) => P(b, at, x, d, { duty: i === n.length - 1 ? 0.5 : 0.25, vib: i === n.length - 1 ? 0.12 : 0, r: i === n.length - 1 ? 600 : 40 }));
    // eslint-disable-next-line no-unused-vars -- 只加註解（不改產生器內容）
    n.forEach(([x, at, d], i) => tone(b, { at, dur: d, freq: midi(NOTE(x) - 4), duty: 0.125, vol: 0.05, a: 1, d: 60, s: 0.5, r: 40 }));
    [['C3', 0, 340], ['G2', 360, 220], ['C3', 600, 180]].forEach(([x, at, d]) => B(b, at, x, d));
    thump(b, 800, NOTE('C3'));
    B(b, 800, 'C3', 650, { r: 600 });
    for (let k = 0; k < 6; k++) hat(b, k * 120, 0.04);
    return b;
  },
  // 3：亮晶晶（快速上行琶音＋一聲鈴，最短）
  chime() {
    const b = makeBuf(1700);
    ['C5', 'E5', 'G5', 'C6', 'E6', 'G6'].forEach((n, i) => P(b, i * 55, n, 50, { duty: 0.125, vol: 0.1 }));
    P(b, 360, 'C7', 500, { duty: 0.5, vol: 0.08, vib: 0.1, r: 700 });
    P(b, 360, 'E6', 500, { duty: 0.25, vol: 0.08, r: 700 });
    B(b, 360, 'C3', 400, { r: 500 });
    return b;
  },
};

/** 失敗：跟 solved 成對（同樣的琶音反過來往下），收在低音、往下滑，不刺耳。 */
function failJingle() {
  const b = makeBuf(1500);
  ['A5', 'E5', 'C5', 'A4'].forEach((n, i) => P(b, i * 95, n, 75, { duty: 0.125, vol: 0.1 }));
  tone(b, { at: 420, dur: 420, freq: midi(NOTE('G#4')), duty: 0.25, vol: 0.1, a: 2, d: 80, s: 0.55, r: 380, slide: -2, vib: 0.1 });
  tone(b, { at: 420, dur: 420, freq: midi(NOTE('D4')), duty: 0.5, vol: 0.05, a: 2, d: 80, s: 0.5, r: 380, slide: -2 });
  B(b, 420, 'A2', 450, { slide: -2, r: 400 });
  return b;
}

const hz = (name) => midi(NOTE(name));

/** 畫一段循環：draw(buf) 在 [0, loopMs) 內放音，尾巴（release）繞回開頭，所以接縫無縫。 */
function foldLoop(loopMs, draw) {
  const n = Math.round((loopMs / 1000) * SR);
  const big = new Float32Array(n + SR * 3);
  draw(big);
  const folded = big.slice(0, n);
  for (let i = n; i < big.length; i++) folded[i % n] += big[i];
  return folded;
}

// ── A 深夜工作室：84 BPM 搖擺爵士，開場偵探低音的慢速版 ──
function themeA() {
  const beat = 60000 / 84; const bar = beat * 4; const bars = 16;
  const sw = (b) => { const i = Math.floor(b); const f = b - i; return (i + (f === 0.5 ? 2 / 3 : f)) * beat; }; // 八分音符搖擺
  const chords = [['A3', 'C4', 'E4', 'G4'], ['D3', 'F3', 'A3', 'C4'], ['G3', 'B3', 'D4', 'F4'], ['C3', 'E3', 'G3', 'B3'],
    ['F3', 'A3', 'C4', 'E4'], ['B2', 'D3', 'F3', 'A3'], ['E3', 'G#3', 'B3', 'D4'], ['A3', 'C4', 'E4', 'G4']];
  const walk = [['A2', 'B2', 'C3', 'C#3'], ['D3', 'F3', 'A2', 'F#2'], ['G2', 'B2', 'D3', 'B2'], ['C3', 'G2', 'A2', 'E2'],
    ['F2', 'A2', 'C3', 'A#2'], ['B2', 'D3', 'F3', 'F2'], ['E2', 'G#2', 'B2', 'G#2'], ['A2', 'C3', 'D3', 'D#3']];
  const mel1 = [
    [[0, 'E4', 1], [1, 'G4', 1], [2, 'A4', 1.5], [3.5, 'G4', 0.5]], [[0, 'F4', 2], [2, 'E4', 1], [3, 'D4', 1]],
    [[0, 'B3', 1], [1, 'D4', 1], [2, 'F4', 1.5], [3.5, 'E4', 0.5]], [[0, 'E4', 3]],
    [[0, 'A4', 1], [1, 'C5', 1], [2, 'B4', 1], [3, 'A4', 1]], [[0, 'F4', 1.5], [1.5, 'D4', 0.5], [2, 'F4', 1], [3, 'A4', 1]],
    [[0, 'G#4', 2], [2, 'B4', 1], [3, 'D5', 1]], [[0, 'C5', 1], [1, 'B4', 0.5], [1.5, 'A4', 2.5]]];
  const mel2 = [
    [[0.5, 'A4', 0.5], [1, 'C5', 1], [2, 'E5', 2]], [[0, 'D5', 1], [1, 'C5', 0.5], [1.5, 'A4', 2.5]],
    [[0.5, 'G4', 0.5], [1, 'B4', 1], [2, 'D5', 1], [3, 'F5', 1]], [[0, 'E5', 2], [2, 'D5', 0.5], [2.5, 'C5', 1.5]],
    [[0, 'C5', 1], [1, 'A4', 1], [2, 'F4', 1], [3, 'E4', 1]], [[0, 'D4', 1], [1, 'F4', 1], [2, 'A4', 1], [3, 'C5', 1]],
    [[0, 'B4', 1.5], [1.5, 'G#4', 0.5], [2, 'E4', 2]], [[0, 'A4', 2], [2, 'C5', 0.5], [2.5, 'D5', 0.5], [3, 'D#5', 0.5], [3.5, 'E5', 0.5]]];
  return foldLoop(bar * bars, (b) => {
    for (let k = 0; k < bars; k++) {
      const t0 = k * bar; const c = k % 8;
      walk[c].forEach((n, i) => tone(b, { at: t0 + i * beat, dur: beat * 0.8, freq: hz(n), wave: 'tri', vol: 0.34, a: 3, d: 90, s: 0.55, r: 70 }));
      // 和弦墊：3、7 音，很輕的 50% 方波
      [chords[c][1], chords[c][3]].forEach((n) => tone(b, { at: t0, dur: bar * 0.9, freq: hz(n), duty: 0.5, vol: 0.028, a: 120, d: 400, s: 0.7, r: 200 }));
      // 爵士鼓刷：搖擺的反拍 hat、2／4 拍的輕擊
      for (let q = 0; q < 4; q++) {
        tone(b, { at: t0 + sw(q + 0.5), dur: 15, freq: 1, wave: 'noise', vol: 0.035, a: 1, d: 12, s: 0, r: 8 });
        tone(b, { at: t0 + q * beat, dur: 22, freq: 1, wave: 'noise', vol: q % 2 ? 0.05 : 0.025, a: 1, d: 20, s: 0, r: 10, noisePeriod: q % 2 ? 3 : 1 });
      }
      const mel = k < 8 ? mel1[c] : mel2[c];
      const duty = k < 8 ? 0.25 : 0.125;
      mel.forEach(([at, n, len]) => tone(b, { at: t0 + sw(at), dur: len * beat * 0.92, freq: hz(n), duty, vol: 0.1, a: 6, d: 120, s: 0.6, r: 140,
        vib: len >= 1.5 ? 0.18 : 0, vibTiming: { hz: 5, attack: 300 } }));
    }
  });
}

// ── B 小龍的音樂盒：3/4 華爾茲 100 BPM，C 大調，高音分解和弦像八音盒 ──
function themeB() {
  const beat = 600; const bar = beat * 3; const bars = 16;
  const prog = [['C3', ['C5', 'E5', 'G5']], ['A2', ['A4', 'C5', 'E5']], ['F2', ['F4', 'A4', 'C5']], ['G2', ['G4', 'B4', 'D5']],
    ['C3', ['C5', 'E5', 'G5']], ['E2', ['E4', 'G4', 'B4']], ['F2', ['F4', 'A4', 'C5']], ['G2', ['G4', 'B4', 'D5']],
    ['A2', ['A4', 'C5', 'E5']], ['E2', ['E4', 'G4', 'B4']], ['F2', ['F4', 'A4', 'C5']], ['C3', ['C5', 'E5', 'G5']],
    ['D3', ['D5', 'F5', 'A5']], ['G2', ['G4', 'B4', 'D5']], ['C3', ['C5', 'E5', 'G5']], ['G2', ['G4', 'B4', 'F5']]];
  const mel = [
    [[0, 'E6', 2], [2, 'D6', 1]], [[0, 'C6', 2], [2, 'E6', 1]], [[0, 'A5', 2], [2, 'C6', 1]], [[0, 'B5', 3]],
    [[0, 'G5', 1], [1, 'C6', 1], [2, 'E6', 1]], [[0, 'D6', 2], [2, 'B5', 1]], [[0, 'C6', 1], [1, 'A5', 1], [2, 'F5', 1]], [[0, 'G5', 3]],
    [[0, 'C6', 1], [1, 'E6', 1], [2, 'A6', 1]], [[0, 'G6', 2], [2, 'E6', 1]], [[0, 'F6', 1], [1, 'E6', 1], [2, 'C6', 1]], [[0, 'E6', 3]],
    [[0, 'D6', 1], [1, 'F6', 1], [2, 'A6', 1]], [[0, 'G6', 1], [1, 'F6', 1], [2, 'D6', 1]], [[0, 'E6', 2], [2, 'C6', 1]], [[0, 'D6', 2], [2, 'B5', 1]]];
  const pluck = (b, at, n, vol) => tone(b, { at, dur: 60, freq: hz(n), duty: 0.125, vol, a: 1, d: 260, s: 0, r: 200 });
  return foldLoop(bar * bars, (b) => {
    prog.forEach(([root, arp], k) => {
      const t0 = k * bar;
      tone(b, { at: t0, dur: beat * 1.6, freq: hz(root), wave: 'tri', vol: 0.3, a: 3, d: 200, s: 0.45, r: 150 });
      tone(b, { at: t0 + beat, dur: beat * 0.6, freq: hz(root) * 1.5, wave: 'tri', vol: 0.14, a: 3, d: 120, s: 0.3, r: 100 });
      tone(b, { at: t0 + beat * 2, dur: beat * 0.6, freq: hz(root) * 2, wave: 'tri', vol: 0.12, a: 3, d: 120, s: 0.3, r: 100 });
      [0, 1, 2, 1, 2, 1].forEach((i, j) => pluck(b, t0 + j * beat / 2, arp[i], 0.045));
      mel[k].forEach(([at, n, len]) => {
        pluck(b, t0 + at * beat, n, 0.12);
        if (len >= 2) pluck(b, t0 + (at + 1) * beat, n, 0.05); // 長音用第二下輕敲撐著，像八音盒
      });
    });
  });
}

// ── C 燭光與草稿：72 BPM 氛圍，帶回聲的分解和弦，旋律取開場的偵探動機 ──
function themeC() {
  const beat = 60000 / 72; const bar = beat * 4; const bars = 12;
  const prog = [['A2', ['A3', 'E4', 'B4', 'C5']], ['F2', ['F3', 'C4', 'E4', 'A4']], ['D2', ['D3', 'A3', 'E4', 'F4']], ['E2', ['E3', 'B3', 'D4', 'G#4']]];
  const order = [0, 1, 2, 3, 2, 1, 3, 2];
  const mel = {
    1: [[0, 'E5', 2], [2, 'C5', 1], [3, 'B4', 1]], 2: [[0, 'A4', 3]],
    5: [[0, 'C5', 1], [1, 'E5', 1], [2, 'A5', 2]], 6: [[0, 'G5', 1.5], [1.5, 'E5', 0.5], [2, 'F5', 2]],
    7: [[0, 'E5', 4]],
    9: [[0, 'A4', 0.5], [0.5, 'C5', 0.5], [1, 'D5', 0.5], [1.5, 'D#5', 0.5], [2, 'E5', 2]], 10: [[0, 'D5', 1], [1, 'C5', 1], [2, 'B4', 2]],
    11: [[0, 'G#4', 2], [2, 'B4', 2]],
  };
  return foldLoop(bar * bars, (b) => {
    for (let k = 0; k < bars; k++) {
      const t0 = k * bar; const [root, arp] = prog[k % 4];
      tone(b, { at: t0, dur: bar * 0.95, freq: hz(root), wave: 'tri', vol: 0.26, a: 200, d: 800, s: 0.6, r: 400 });
      order.forEach((i, j) => {
        const at = t0 + j * beat / 2;
        tone(b, { at, dur: beat * 0.4, freq: hz(arp[i]), duty: 0.25, vol: 0.06, a: 2, d: 180, s: 0.2, r: 160 });
        tone(b, { at: at + beat * 0.75, dur: beat * 0.4, freq: hz(arp[i]), duty: 0.25, vol: 0.022, a: 2, d: 180, s: 0.2, r: 160 }); // 回聲
      });
      // 燭火：偶爾一下很輕的爆裂聲
      if (k % 3 === 1) tone(b, { at: t0 + beat * 2.6, dur: 10, freq: 1, wave: 'noise', vol: 0.02, a: 1, d: 8, s: 0, r: 6 });
      (mel[k] ?? []).forEach(([at, n, len]) => {
        tone(b, { at: t0 + at * beat, dur: len * beat * 0.9, freq: hz(n), duty: 0.5, vol: 0.07, a: 30, d: 300, s: 0.55, r: 300,
          vib: 0.15, vibTiming: { hz: 5, attack: 300 } });
        tone(b, { at: t0 + at * beat + beat * 0.75, dur: len * beat * 0.9, freq: hz(n), duty: 0.5, vol: 0.022, a: 30, d: 300, s: 0.55, r: 300 });
      });
    }
  });
}

// ── 祭典廣場點燈（三個候選）──
// 時間點照 lightupFrame（public/js/game/features/festival-light.js）：改那邊的時間軸要回來一起改。
//   石燈 150ms 起每 120ms 一盞（4 盞）；紙燈籠 700ms 起每 150ms 一對（9 對）；光圈 1000..3200；最後一亮 3200..3600。
// 每個候選分成「整段」與「最後一亮」兩份：整段在點燈開始時播；快轉、減少動態只放最後一亮（-end）。兩份用同一個增益。
const LIT = {
  stones: [0, 1, 2, 3].map((i) => 150 + i * 120),
  pairs: [0, 1, 2, 3, 4, 5, 6, 7, 8].map((j) => 700 + j * 150),
  wave: [1000, 3200],
  pulse: 3200,
};
// C 大調五聲音階（C D E G A），祭典的明亮感
const PENTA = ['C', 'D', 'E', 'G', 'A'];
/** 五聲音階上第 k 個音（從 base 八度的 C 起算）。 */
const penta = (k, base = 4) => `${PENTA[((k % 5) + 5) % 5]}${base + Math.floor(k / 5)}`;

/** 小鈴：三角波的本音＋很輕的高八度細方波，快起、先掉一截再慢慢收。 */
function bell(b, at, n, { vol = 0.3, ring = 380, shimmer = 0.035 } = {}) {
  tone(b, { at, dur: 90, freq: hz(n), wave: 'tri', vol, a: 2, d: 80, s: 0.45, r: ring });
  tone(b, { at, dur: 40, freq: hz(n) * 2, duty: 0.125, vol: shimmer, a: 1, d: 35, s: 0.3, r: ring * 0.5 });
}

/** 慢慢浮上來的長音（給光圈漫開的那一段墊底）。 */
const swell = (b, at, dur, n, vol, o = {}) =>
  tone(b, { at, dur, freq: hz(n), wave: 'tri', vol, a: dur * 0.8, d: 1, s: 1, r: 160, ...o });

const LANTERN = {
  // A：每盞石燈、每對燈籠一聲小鈴，沿五聲音階往上走（帶一聲很輕的回音）；最後一亮時一個和弦
  a: {
    body(b) {
      const notes = [...LIT.stones, ...LIT.pairs].map((at, k) => [at, penta(k, 4)]);
      notes.forEach(([at, n], k) => {
        bell(b, at, n, { vol: k < 4 ? 0.26 : 0.22 });
        bell(b, at + 330, n, { vol: 0.07, shimmer: 0.01 });
      });
      swell(b, 1900, 1300, 'G3', 0.12);
      swell(b, 2300, 900, 'E4', 0.06);
    },
    end(b, at) {
      thump(b, at, NOTE('C3'), { vol: 0.05 });
      chord(b, at, 380, [NOTE('C4'), NOTE('G4'), NOTE('E5'), NOTE('C6')], { vib: 0.1, vol: 0.055, r: 560, duty: 0.25 });
      bell(b, at, 'G5', { vol: 0.22, ring: 600 });
      bell(b, at + 60, 'C6', { vol: 0.16, ring: 600 });
      tone(b, { at, dur: 380, freq: hz('C3'), wave: 'tri', vol: 0.26, a: 2, d: 100, s: 0.6, r: 520 });
    },
  },
  // B：石燈四聲很輕；光圈漫開時一條連續上升的柔和琶音（越往上越亮）；最後一個長音
  b: {
    body(b) {
      LIT.stones.forEach((at, i) => bell(b, at, penta(i, 4), { vol: 0.16, ring: 260, shimmer: 0.015 }));
      const [from, to] = LIT.wave;
      // 22 個音、每 100ms 一個，兩步上一步下地往上滾：C4 一路到 E6
      const steps = 22;
      for (let k = 0; k < steps; k++) {
        const at = from + (k * (to - from)) / steps;
        const p = k / (steps - 1);
        const n = penta(Math.floor(k / 2) + (k % 2) * 2, 4);
        tone(b, { at, dur: 70, freq: hz(n), duty: 0.25, vol: 0.03 + 0.035 * p, a: 6, d: 60, s: 0.4, r: 160 });
        tone(b, { at, dur: 70, freq: hz(n), wave: 'tri', vol: 0.12 + 0.08 * p, a: 6, d: 60, s: 0.5, r: 160 });
      }
      swell(b, from, to - from, 'C3', 0.18);
    },
    end(b, at) {
      tone(b, { at, dur: 520, freq: hz('C6'), duty: 0.25, vol: 0.075, a: 4, d: 120, s: 0.6, r: 420, vib: 0.12, vibTiming: { hz: 5, attack: 250 } });
      tone(b, { at, dur: 520, freq: hz('C5'), wave: 'tri', vol: 0.3, a: 4, d: 120, s: 0.6, r: 420 });
      tone(b, { at, dur: 520, freq: hz('C3'), wave: 'tri', vol: 0.24, a: 4, d: 120, s: 0.6, r: 420 });
    },
  },
  // C：音最少：石燈四聲，光圈漫開時一陣很輕的風，最後一亮時一聲像鐘的長音
  c: {
    body(b) {
      ['E5', 'G5', 'A5', 'C6'].forEach((n, i) => bell(b, LIT.stones[i], n, { vol: 0.24, ring: 500 }));
      const [from, to] = LIT.wave;
      whoosh(b, from, to - from, 0.018);
    },
    end(b, at) {
      // 鐘：低音三角波稍微往下沉，上面疊五度與高八度的細方波，慢慢散掉
      tone(b, { at, dur: 30, freq: hz('C4'), wave: 'tri', vol: 0.36, a: 2, d: 25, s: 0.8, r: 880, slide: 0 });
      tone(b, { at, dur: 30, freq: hz('C3'), wave: 'tri', vol: 0.22, a: 2, d: 25, s: 0.8, r: 860, slide: -0.3 });
      tone(b, { at, dur: 30, freq: hz('G5'), duty: 0.125, vol: 0.045, a: 1, d: 25, s: 0.6, r: 600, vib: 0.08 });
      tone(b, { at, dur: 30, freq: hz('C6'), duty: 0.125, vol: 0.035, a: 1, d: 25, s: 0.6, r: 500 });
      tone(b, { at, dur: 12, freq: 1, wave: 'noise', noisePeriod: 3, vol: 0.05, a: 1, d: 10, s: 0, r: 8 });
    },
  },
};
const LANTERN_END_MS = 950;

/** 去掉方波帶來的直流偏移（一階高通，約 20 Hz）。 */
function dcBlock(buf) {
  const k = Math.exp((-2 * Math.PI * 20) / SR);
  let x1 = 0; let y1 = 0;
  for (let i = 0; i < buf.length; i++) { const x = buf[i]; const y = x - x1 + k * y1; x1 = x; y1 = y; buf[i] = y; }
  return buf;
}

/** 最響的一段（ms 長的視窗）的 RMS。 */
function loudestRms(buf, ms) {
  const w = Math.round((ms / 1000) * SR);
  let acc = 0; let best = 0;
  for (let i = 0; i < buf.length; i++) {
    acc += buf[i] * buf[i];
    if (i >= w) acc -= buf[i - w] * buf[i - w];
    best = Math.max(best, acc);
  }
  return Math.sqrt(best / w);
}

function lanternFull(v) {
  const b = makeBuf(LIT.pulse + LANTERN_END_MS);
  v.body(b);
  v.end(b, LIT.pulse);
  return tailFade(dcBlock(b));
}
function lanternEnd(v) {
  const b = makeBuf(LANTERN_END_MS);
  v.end(b, 0);
  return tailFade(dcBlock(b));
}

const dir = process.argv[2] ?? 'audio-source/original';
mkdirSync(dir, { recursive: true });
const out = (name, data) => { writeFileSync(join(dir, `${name}.wav`), data); console.log(join(dir, `${name}.wav`)); };

// 開場（各自正規化）
out('intro-noir', toWav(tailFade(versionC())));                       // 開場完整版
out('intro-resume', toWav(tailFade(versionShort())));                 // 開場「繼續」短版
out('reject-intro-a-investigation', toWav(tailFade(versionA())));     // 落選：開發者小房間
out('reject-intro-b-minimal', toWav(tailFade(versionB())));           // 落選：開發者小房間

// 過場 steps：循環段＋抵達收尾，用同一個增益（以完整過場示範的峰值為準）
const FULL = { walkFrom: 400, arriveAt: 2200, total: 4450, fadeMs: 250 };
const steps = V.steps;
const gain = 0.89 / peakOf(demo(steps, FULL));
out('travel-loop', toWav(loopOf(steps.bar), gain));                   // 一小節 1656ms，無縫循環（不要剪靜音、不要轉 MP3）
const arrive = makeBuf(1400); steps.arrive(arrive, 0);
out('travel-arrive', toWav(tailFade(arrive), gain));                  // 抵達時播一次
// 落選的過場：完整過場示範，開發者小房間播
out('reject-travel-tick', toWav(tailFade(demo(V.tick, FULL))));
out('reject-travel-hop', toWav(tailFade(demo(V.hop, FULL))));

// 過關與失敗（事件音效，各自正規化）
out('jingle-clear', toWav(tailFade(C.solved())));
out('jingle-fail', toWav(tailFade(failJingle())));
out('reject-clear-fanfare', toWav(tailFade(C.fanfare())));
out('reject-clear-chime', toWav(tailFade(C.chime())));

// 房間主題與兩個候選的完整循環段。採用曲以雙聲道播放的響度約為 -13 LUFS。
const candle = themeC();
const workshop = themeA();
const musicbox = themeB();
out('devroom-candle', toWav(candle, 0.66 / peakOf(candle)));
out('reject-devroom-workshop', toWav(workshop, 0.8 / peakOf(workshop)));
out('reject-devroom-musicbox', toWav(musicbox, 0.8 / peakOf(musicbox)));

// 祭典廣場點燈：網站接 A；B、C 落選放點唱機。每個候選的整段與最後一亮用同一個增益：
// 最響的 400ms 對齊約 -17 dBFS RMS（過關音效約 -16 dBFS，但它會壓低背景音樂，點燈不壓），峰值最多 -1 dBFS。
for (const [key, v] of Object.entries(LANTERN)) {
  const full = lanternFull(v);
  const end = lanternEnd(v);
  const lanternGain = Math.min(0.141 / loudestRms(full, 400), 0.89 / peakOf(full), 0.89 / peakOf(end));
  out(key === 'a' ? 'lantern-a' : `reject-lantern-${key}`, toWav(full, lanternGain));
  if (key === 'a') out('lantern-a-end', toWav(end, lanternGain));
}
