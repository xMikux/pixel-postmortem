// @ts-check
// 功能模組「開場動畫」：接 intro 掛鉤。標題按「開始」→ 完整版；「繼續」→ 這次開網頁第一次播短版，之後不播。
// 規則（播哪一版、時間表、版面）在 intro/rules.js，像素字的畫法在 intro/logo.js；這裡只做接線：
// 建一層蓋住整個視窗的畫面、每一幀照規則畫、處理跳過，播完把自己拆掉。
/** @import { Ctx, SaveData } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { coarse } from '../../engine/dom.js';
import { playerKind, roomUnlocked } from '../progress.js';
import {
  canSkip, introBackground, introFrame, introLayout, introMode, introTimeline, introView, keyAction, layerOpacity, moteAt, moteCount,
  REDUCED_HOLD, resumeScene, SHORT, shortFrame, SKIP_FADE_MS, SMALL_STYLE, START_STYLE, wrapText,
} from './intro/rules.js';
import { drawSweep, letterPieces, linePiece, lineSize, logoPalette, textWidth } from './intro/logo.js';
import { musicCues } from './music.js';

/** 背景完全暗下來時，暗幕的不透明度（底下是調暗過的場景背景：從頭開始是大廳，「繼續」是存檔所在的場景）。 */
const SHADE_MAX = 0.74;

/** 開場音樂（content/shared/data/audio.json 的 cues；自己合成的，見 scripts/chiptune.mjs）。 */
export const INTRO_CUES = /** @type {const} */ ({ full: 'intro', short: 'introResume' });
/** 開場一開始，標題的背景音樂在這麼久內淡掉，讓位給開場音樂。 */
const TITLE_MUSIC_FADE_MS = 300;
/** 看門狗：自然播完（含淡出）之後再等多久，還沒收掉就強制收掉。 */
const WATCHDOG_SLACK_MS = 1500;

/**
 * 開場音樂：跟動畫同一個起點（startAt）。場景的背景音樂一直壓著，到動畫「開始淡出」那一刻才放開
 * （完整版是 CASE OPEN 閃完之後，短版是 SHORT.end），開場音樂的尾巴跟場景音樂的淡入交叉。
 * 減少動態效果只影響畫面：音樂與放開的時間照常。
 * @param {'full' | 'short'} mode @param {number} startAt performance.now() @param {number} releaseAt 從 startAt 算的 ms
 * @param {Pick<typeof musicCues, 'play' | 'hold' | 'release'>} [cues] 測試時換成假的
 */
export function startMusic(mode, startAt, releaseAt, cues = musicCues) {
  cues.hold('intro', TITLE_MUSIC_FADE_MS);
  const cue = cues.play(INTRO_CUES[mode], { since: startAt });
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    clearTimeout(timer);
    cues.release('intro');
  };
  const timer = setTimeout(release, Math.max(0, releaseAt - (performance.now() - startAt)));
  return {
    release,
    /** 跳過或被中斷：音樂跟畫面一起在 SKIP_FADE_MS 內淡出，場景音樂馬上開始淡入。 */
    cut() {
      cue.stop(SKIP_FADE_MS);
      release();
    },
  };
}

/** 這次開網頁有沒有播過開場（不存檔：重新整理之後「繼續」會再看到一次短版）。 */
let played = false;
/** 正在播的那一場；新的一場開始時先把舊的拆掉。 @type {{ stop: () => void, mode: string } | null} */
let current = null;

/**
 * 把這次要畫的東西準備好：字塊、版面、時間表。視窗大小變了就重做一次。
 * @param {Ctx} ctx @param {'full' | 'short'} mode @param {{ title: string, stacked: string, tag: string, subtitle: string, start: string }} text
 * @param {number} vw 這一層的寬（CSS px） @param {number} vh
 */
function buildScene(ctx, mode, text, vw, vh) {
  const view = introView(vw, vh);
  const palette = logoPalette();
  // Pixel Postmortem（範本 A）：橫式、直式都疊成兩行，POSTMORTEM 比 PIXEL 長很多，一行放不大
  const titleLines = (text.stacked || text.title).split('\n').map((line) => line.trim()).filter(Boolean);
  const maxLine = view.W - 12;
  const subLines = wrapText(text.subtitle, maxLine, textWidth);
  const startLines = wrapText(text.start, maxLine, textWidth);
  const layout = introLayout(view, {
    title: titleLines.map((line) => lineSize(line)),
    tag: text.tag ? lineSize(text.tag, true) : null,
    subtitle: subLines.map((line) => lineSize(line, true)),
    start: startLines.map((line) => lineSize(line, true)),
    stage: Boolean(ctx.sprites),
  });
  /** @type {{ back: HTMLCanvasElement, face: HTMLCanvasElement, w: number, h: number, x: number, y: number }[]} */
  const letters = [];
  /** @type {number[]} */
  const counts = [];
  titleLines.forEach((line, i) => {
    const pieces = letterPieces(line, layout.style, palette);
    counts.push(pieces.length);
    for (const piece of pieces) letters.push({ ...piece, x: layout.title[i].x + piece.x, y: layout.title[i].y });
  });
  /**
   * @param {string[]} lines @param {{ x: number, y: number }[]} rects
   * @param {{ zoom: number, outline: number, depth: number }} style @param {[string, string]} bands
   */
  const small = (lines, rects, style, bands) => lines.map((line, i) => ({ ...linePiece(line, style, bands, palette), x: rects[i].x, y: rects[i].y }));
  return {
    view, layout, palette, letters,
    tag: layout.tag && text.tag ? { ...linePiece(text.tag, SMALL_STYLE, [palette.gold, palette.gold], palette), x: layout.tag.x, y: layout.tag.y } : null,
    subtitle: small(subLines, layout.subtitle, SMALL_STYLE, [palette.paper, palette.mist]),
    start: small(startLines, layout.start, START_STYLE, [palette.paper, palette.gold]),
    timeline: introTimeline(counts),
    titleBox: {
      x0: Math.min(...layout.title.map((t) => t.x)), x1: Math.max(...layout.title.map((t) => t.x + t.w)),
      y0: layout.title[0]?.y ?? 0, y1: Math.max(0, ...layout.title.map((t) => t.y + t.h)),
    },
  };
}

/**
 * 畫一張圖的一格，可以左右翻、半透明。cx 是中心，bottom 是腳底。
 * @param {CanvasRenderingContext2D} g @param {{ img: CanvasImageSource, sx: number, sy: number, sw: number, sh: number } | null | undefined} fr
 * @param {number} cx @param {number} bottom @param {{ flip?: boolean, alpha?: number }} [opts]
 */
function drawSprite(g, fr, cx, bottom, { flip = false, alpha = 1 } = {}) {
  if (!fr) return;
  const x = Math.round(cx - fr.sw / 2);
  const y = Math.round(bottom - fr.sh);
  g.save();
  g.globalAlpha = alpha;
  if (flip) {
    g.translate(x + fr.sw, y);
    g.scale(-1, 1);
    g.drawImage(fr.img, fr.sx, fr.sy, fr.sw, fr.sh, 0, 0, fr.sw, fr.sh);
  } else {
    g.drawImage(fr.img, fr.sx, fr.sy, fr.sw, fr.sh, x, y, fr.sw, fr.sh);
  }
  g.restore();
}

/** @param {CanvasRenderingContext2D} g @param {ReturnType<typeof buildScene>} scene
 * @param {ReturnType<typeof introFrame>} f @param {Parameters<typeof drawFrame>[4]} info */
function drawStage(g, scene, f, { ctx, mode, elapsed, kind, reduced }) {
  const { layout, palette, view: { W } } = scene;
  const sprites = ctx.sprites;
  // 舞台：地上的虛線、碎片、影子、角色
  const stage = layout.stage;
  if (stage && sprites) {
    const facesLeft = (ctx.content.motion?.faces ?? 'left') === 'left';
    const width = stage.x1 - stage.x0;
    const hue = ctx.content.player?.hue ?? 0;
    if (mode === 'short') {
      const cx = Math.round(W / 2);
      g.fillStyle = palette.steel;
      for (let x = cx - 30; x < cx + 30; x += 6) g.fillRect(x, stage.ground, 3, 1);
      drawSprite(g, sprites.charFrame(kind, hue, { moving: false, now: elapsed }), cx, stage.ground + (f.drops[0] ?? 0), { flip: facesLeft, alpha: f.tag });
    } else {
      g.fillStyle = palette.steel;
      const reach = stage.x0 + width * f.subtitle;
      for (let x = stage.x0; x < reach; x += 6) g.fillRect(x, stage.ground, 3, 1);
      f.fragments.forEach((frag, i) => {
        if (!frag) return;
        const fr = sprites.frame(sprites.has('fragment') ? 'fragment' : 'item-data', reduced ? 0 : elapsed + i * 170);
        if (!fr) return;
        const cx = stage.fragments[i];
        drawSprite(g, fr, cx, stage.ground - 2 + frag.dy + frag.bob);
        const twinkle = sprites.oneShot('twinkle', 0, frag.age);
        if (twinkle) drawSprite(g, twinkle, cx + 8, stage.ground - fr.sh + 8 + frag.dy);
      });
      if (f.shadow) {
        const fr = sprites.charFrame(ctx.content.ghost?.kind ?? 'ghost', 0, { moving: true, now: elapsed });
        drawSprite(g, fr, stage.x0 + width * f.shadow.x, stage.ground + f.shadow.bob, { flip: facesLeft, alpha: f.shadow.alpha });
      }
      if (f.hero) {
        const from = Math.min(-20, stage.x0 - 44);
        const cx = Math.round(from + (stage.hero - from) * f.hero.x);
        drawSprite(g, sprites.charFrame(kind, hue, { moving: f.hero.moving, now: elapsed }), cx, stage.ground + f.hero.dy, { flip: facesLeft });
      }
    }
  }
}

/**
 * 畫一格。
 * @param {CanvasRenderingContext2D} g @param {CanvasRenderingContext2D} facesG 只放大字字面的圖層（掃光用）
 * @param {ReturnType<typeof buildScene>} scene @param {ReturnType<typeof introFrame>} f
 * @param {{ ctx: any, mode: 'full' | 'short', elapsed: number, kind: string, reduced: boolean }} info
 */
function drawFrame(g, facesG, scene, f, { ctx, mode, elapsed, kind, reduced }) {
  const { view, layout, palette } = scene;
  const { W, H } = view;
  g.clearRect(0, 0, W, H);

  // 背景的光點
  const tones = [palette.gold, palette.paper, palette.cyan];
  const n = moteCount(view);
  for (let i = 0; i < n; i++) {
    const mote = moteAt(i, reduced ? 0 : elapsed, W, H);
    g.globalAlpha = mote.alpha * f.shade;
    g.fillStyle = tones[mote.tone];
    g.fillRect(mote.x, mote.y, mote.size, mote.size);
  }
  g.globalAlpha = 1;

  drawStage(g, scene, f, { ctx, mode, elapsed, kind, reduced });

  // 小字：標籤從上面滑下來、副標由左往右擦出來、「調查開始」閃
  const drawPiece = (/** @type {{ back: HTMLCanvasElement, face: HTMLCanvasElement, w: number, h: number, x: number, y: number }} */ piece, dy = 0, clip = 1) => {
    const w = Math.round(piece.w * clip);
    if (w <= 0) return;
    g.drawImage(piece.back, 0, 0, w, piece.h, piece.x, piece.y + dy, w, piece.h);
    g.drawImage(piece.face, 0, 0, w, piece.h, piece.x, piece.y + dy, w, piece.h);
  };
  if (scene.tag && f.tag > 0) {
    g.globalAlpha = mode === 'short' ? f.tag : 1;
    drawPiece(scene.tag, Math.round((1 - f.tag) * -6));
    g.globalAlpha = 1;
  }
  if (f.subtitle > 0) for (const piece of scene.subtitle) drawPiece(piece, 0, f.subtitle);
  if (f.start) for (const piece of scene.start) drawPiece(piece);

  // 大字：先畫全部的外框，再畫字面，字面才不會被隔壁的外框蓋到
  const shown = /** @type {{ piece: typeof scene.letters[number], dy: number }[]} */ (
    scene.letters.map((piece, i) => ({ piece, dy: f.drops[i] })).filter((item) => item.dy != null));
  g.globalAlpha = mode === 'short' ? Math.max(f.tag, 0.01) : 1;
  for (const pass of /** @type {const} */ (['back', 'face'])) {
    for (const { piece, dy } of shown) g.drawImage(piece[pass], piece.x, piece.y + dy + f.shake);
  }
  g.globalAlpha = 1;
  if (f.sweep != null) {
    const box = scene.titleBox;
    facesG.clearRect(0, 0, W, H);
    for (const { piece, dy } of shown) facesG.drawImage(piece.face, piece.x, piece.y + dy + f.shake);
    const band = Math.max(4, layout.zoom * 3);
    const span = box.x1 - box.x0 + (box.y1 - box.y0) / 2 + band * 2;
    drawSweep(facesG, box.x0 - band + span * f.sweep, box.y0 + f.shake, box.y1 - box.y0, band, palette.paper);
    g.drawImage(facesG.canvas, 0, 0);
  }
}

/**
 * 建開場這一層（背景、暗幕、畫布、閃光、給螢幕閱讀器的字、跳過的提示），加到 body 上。
 * @param {Ctx} ctx @param {'full' | 'short'} mode @param {string} sceneId 背景用哪個場景
 * @param {{ title: string, subtitle: string, start: string }} text
 */
function buildLayer(ctx, mode, sceneId, text) {
  const t = ctx.t;
  const layer = document.createElement('div');
  layer.id = 'intro';
  layer.dataset.mode = mode;
  const bg = document.createElement('img');
  bg.className = 'intro-bg';
  bg.alt = '';
  bg.src = introBackground(ctx.content, sceneId); // 「繼續」時是存檔所在場景的背景，不是固定的大廳
  const shade = document.createElement('div');
  shade.className = 'intro-shade';
  const canvas = document.createElement('canvas');
  canvas.className = 'intro-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  const flash = document.createElement('div');
  flash.className = 'intro-flash';
  const spoken = document.createElement('p');
  spoken.className = 'sr-only';
  spoken.textContent = t('intro.spoken', { title: text.title.replace('\n', ' '), subtitle: text.subtitle, start: text.start });
  const skipBtn = document.createElement('button');
  skipBtn.type = 'button';
  skipBtn.className = 'intro-skip';
  skipBtn.textContent = t(coarse() ? 'intro.skipTouch' : 'intro.skipKeys');
  layer.append(bg, shade, canvas, flash, spoken, skipBtn);
  document.body.append(layer);
  return { layer, shade, canvas, flash, skipBtn };
}

/**
 * 建這一層，再拿兩張畫布的 context。拿 context 出錯時把已經加到 body 的這一層拆掉再往外丟（不留下全螢幕的遮罩）。
 * @param {Ctx} ctx @param {'full' | 'short'} mode @param {string} sceneId @param {{ title: string, subtitle: string, start: string }} text
 */
function buildParts(ctx, mode, sceneId, text) {
  const parts = buildLayer(ctx, mode, sceneId, text);
  try {
    const g = /** @type {CanvasRenderingContext2D | null} */ (parts.canvas.getContext('2d'));
    const faces = document.createElement('canvas');
    const facesG = /** @type {CanvasRenderingContext2D | null} */ (faces.getContext('2d'));
    return { ...parts, g, faces, facesG };
  } catch (error) {
    parts.layer.remove();
    throw error;
  }
}

/**
 * 這一層上的點擊不往外傳：遊戲在按下跳過的同一刻就開始了，別的功能掛在 document 上的監聽不該收到這一下。
 * 點一下就是跳過。
 * @param {HTMLElement} layer @param {() => void} skip
 */
function guardPointer(layer, skip) {
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend']) {
    layer.addEventListener(type, (event) => event.stopPropagation());
  }
  layer.addEventListener('click', (event) => {
    event.stopPropagation();
    skip();
  });
}

/**
 * 播一場開場。回傳的 Promise 在「開始淡出」的那一刻結束（遊戲在淡出的畫面底下開始），不是等畫面完全消失。
 * @param {Ctx} ctx @param {'full' | 'short'} mode @param {SaveData} save
 */
function play(ctx, mode, save) {
  current?.stop();
  return new Promise((resolve) => {
    const t = ctx.t;
    const reduced = ctx.reduced();
    const kind = playerKind(save);
    const sceneId = resumeScene(ctx.content, save, (id) => roomUnlocked(ctx.content, save?.cards ?? [], id));
    const text = {
      title: t('intro.logo.title'), stacked: t('intro.logo.titleStacked'), tag: t('intro.logo.tag'),
      subtitle: t('game.subtitle'),
      start: mode === 'short' ? t('intro.resume', { room: t(`scene.${sceneId}.name`) }) : t('intro.start'),
    };

    /** @type {ReturnType<typeof buildParts>} */
    let parts;
    try {
      parts = buildParts(ctx, mode, sceneId, text);
    } catch (error) {
      // 這一層還沒建好（或已經拆掉）：沒有東西要收，直接交還給遊戲
      console.error('feature intro.build', error);
      resolve(undefined);
      return;
    }
    const { layer, shade, canvas, flash, skipBtn, g, faces, facesG } = parts;

    const startAt = performance.now();
    /** @type {ReturnType<typeof startMusic> | null} */
    let music = null;
    /** @type {ReturnType<typeof buildScene> | null} */
    let scene = null;
    /** @type {number | null} 按下跳過的時間 */
    let skippedAt = null;
    let handedOver = false;
    let raf = 0;
    let stopped = false;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let watchdog;

    function rebuild() {
      scene = buildScene(ctx, mode, text, layer.clientWidth || globalThis.innerWidth, layer.clientHeight || globalThis.innerHeight);
      const { W, H, px, variant } = scene.view;
      canvas.width = faces.width = W;
      canvas.height = faces.height = H;
      canvas.style.width = `${W * px}px`;
      canvas.style.height = `${H * px}px`;
      layer.dataset.variant = variant;
      if (g) g.imageSmoothingEnabled = false;
      if (facesG) facesG.imageSmoothingEnabled = false;
    }

    /** 自然播完的時間與淡出長度。 */
    function ending() {
      if (skippedAt != null) return { endAt: skippedAt, fadeMs: reduced ? 0 : SKIP_FADE_MS };
      if (reduced) return { endAt: REDUCED_HOLD[mode], fadeMs: 0 };
      if (mode === 'short') return { endAt: SHORT.end, fadeMs: SHORT.fade };
      return { endAt: scene?.timeline.end ?? 0, fadeMs: scene?.timeline.fade ?? 0 };
    }

    /** 把遊戲交還給核心：之後這一層只是淡出，不再擋輸入。 */
    function handOver() {
      if (handedOver) return;
      handedOver = true;
      layer.classList.add('is-leaving');
      removeEventListener('keydown', onKey, true);
      if (document.activeElement === skipBtn) skipBtn.blur();
      resolve(undefined);
    }

    /** @param {boolean} [interrupted] 被中斷（回標題、新的一場）：音樂也停；自然播完的話音樂自己收尾 */
    function stop(interrupted = true) {
      if (stopped) return;
      stopped = true;
      if (interrupted) music?.cut();
      cancelAnimationFrame(raf);
      clearTimeout(watchdog);
      removeEventListener('resize', rebuild);
      layer.remove();
      if (current === handle) current = null;
      handOver();
    }

    function skip() {
      const elapsed = performance.now() - startAt;
      if (handedOver || !canSkip(elapsed)) return;
      skippedAt = elapsed;
      ctx.track?.('intro_skipped');
      music?.cut();
      handOver();
    }

    /** @param {KeyboardEvent} event */
    function onKey(event) {
      const action = keyAction(event);
      if (action === 'pass') return;
      // 攔下來，免得這一下同時被剛開始的遊戲當成「調查」
      event.preventDefault();
      event.stopImmediatePropagation();
      if (action === 'skip') skip();
    }

    function tick() {
      if (stopped) return;
      const elapsed = performance.now() - startAt;
      const { endAt, fadeMs } = ending();
      try {
        if (!scene || !g || !facesG) throw new Error('intro: no canvas');
        const f = mode === 'short' ? shortFrame(elapsed, scene.letters.length, { reduced })
          : introFrame(elapsed, scene.timeline, { reduced });
        shade.style.opacity = String(SHADE_MAX * f.shade);
        flash.style.opacity = String(f.flash);
        drawFrame(g, facesG, scene, f, { ctx, mode, elapsed, kind, reduced });
      } catch (error) {
        console.error('feature intro.draw', error);
        stop();
        return;
      }
      const opacity = layerOpacity(elapsed, endAt, fadeMs);
      layer.style.opacity = String(opacity);
      if (elapsed >= endAt) handOver();
      if (opacity <= 0) {
        stop(false);
        return;
      }
      raf = requestAnimationFrame(tick);
    }

    const handle = { stop, mode };
    current = handle;
    try {
      rebuild();
      // 音樂在畫面建好之後才開始（要用這次的時間表），起點仍是 startAt：中間花的時間會跳過，不會晚半拍
      music = startMusic(mode, startAt, mode === 'short' ? SHORT.end : (/** @type {ReturnType<typeof buildScene> | null} */ (scene)?.timeline.end ?? 0));
      addEventListener('resize', rebuild);
      addEventListener('keydown', onKey, true);
      guardPointer(layer, skip);
      skipBtn.focus({ preventScroll: true });
      // 分頁被藏起來時 requestAnimationFrame 會停，tick 也可能因為別的原因不再跑：時間到了照樣收掉，不讓遮罩擋住遊戲
      const { endAt, fadeMs } = ending();
      watchdog = setTimeout(() => stop(false), endAt + fadeMs + WATCHDOG_SLACK_MS);
    } catch (error) {
      console.error('feature intro.build', error);
      stop();
      return;
    }
    tick();
  });
}

export default defineFeature({
  id: 'intro',
  /** @param {Ctx} ctx @param {{ fresh: boolean, save: any }} info */
  intro(ctx, { fresh, save }) {
    const mode = introMode({ fresh, played });
    if (mode === 'none') return undefined;
    played = true;
    return play(ctx, mode, save);
  },
  /** 回標題：萬一開場還在淡出，直接拆掉。 */
  onStop() {
    current?.stop();
  },
  snapshot(ctx, snap) {
    return { ...snap, intro: current ? { mode: current.mode } : null };
  },
});
