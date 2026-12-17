// @ts-check
// 功能模組：粒子與特效。氣氛粒子（每個場景一種，會對玩家反應）、互動特效（走路揚塵、調查閃光、拿到證據卡、
// 重播開始與結束、小遊戲過關／失敗、開門）。「特效」設定（自動、關、少、標準、多）的按鈕由這個模組的 `settings` 掛鉤
// 加進 panels.js 的設定面板（標題畫面與遊戲中選單共用），按下去呼叫這裡匯出的 setFxChoice。
// 這個檔只做接線：粒子在 fx-engine.js，等級的規則在 fx-level.js，數值在 content/shared/data/fx.json；
// 設定面板的那一段在 fx-settings.js，拿到卡的星星在 fx-card.js，從核心接事件（灰塵、重播、門）的比對在 fx-watch.js。
// 宣告 first（排在所有模組前面），這樣重播接手的調查它也看得到（onInteract 一律回傳 false，不搶別人的）。
/** @import { Ctx, DrawView, SceneObject, Snapshot } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { createFxEngine } from './fx-engine.js';
import {
  createGovernor, effectiveLevel, initialAutoLevel, isFxChoice, median, parseFxSetting, screenEffects, serializeFxSetting,
} from './fx-level.js';
import { festivalLit, PLAZA } from '../festival-state.js';
import { drawTop, watchCard } from './fx-card.js';
import { fxSettingsSection } from './fx-settings.js';
import { centerOf, drainCore, watchDoors, watchReplay } from './fx-watch.js';

const ID = 'fx';
const STATS = 240;

/** 只留最近 STATS 筆的環狀緩衝（除錯量測用，每幀記一筆，不配新陣列）。 */
function createStats() {
  return { buf: new Float64Array(STATS), next: 0, size: 0 };
}

/** @typedef {ReturnType<typeof createStats>} Stats */

/** @param {Stats} list @param {number} value */
function record(list, value) {
  list.buf[list.next] = value;
  list.next = (list.next + 1) % STATS;
  if (list.size < STATS) list.size += 1;
}

/** 由小到大排好的一份（snapshot 用；順序跟記錄的先後無關）。 @param {Stats} list */
function sortedStats(list) {
  return Array.from(list.buf.subarray(0, list.size)).sort((a, b) => a - b);
}

/** 特效模組的全部狀態（一個遊戲一份）；fx-card.js、fx-watch.js 的函式也讀寫這一份。 @typedef {ReturnType<typeof createFxState>} FxState */
function createFxState() {
  return {
    engine: /** @type {ReturnType<typeof createFxEngine> | null} */ (null),
    choice: /** @type {import('./fx-level.js').FxChoice} */ ('auto'),
    auto: /** @type {import('./fx-level.js').FxLevel} */ ('std'),
    level: /** @type {import('./fx-level.js').FxLevel} */ ('std'),
    governor: /** @type {ReturnType<typeof createGovernor> | null} */ (null),
    measured: false,
    /** 上一幀玩家的位置（算速度用）；hasLast 為 false 時是剛換場景或重播，不算速度 */
    hasLast: false,
    lastX: 0,
    lastY: 0,
    actor: { x: 0, y: 0, vx: 0, vy: 0, moving: false, stillMs: 0 },
    sceneAt: 0,
    ambient: /** @type {string | undefined} */ (undefined),
    doorAt: 0,
    doors: /** @type {Map<string, boolean>} */ (new Map()),
    replayStatus: /** @type {string | null} */ (null),
    replayObjects: /** @type {Map<string, string>} */ (new Map()),
    ghost: /** @type {[number, number] | null} */ (null),
    card: { shown: /** @type {string | null} */ (null), rect: /** @type {DOMRect | null} */ (null) },
    top: /** @type {HTMLCanvasElement | null} */ (null),
    topDirty: false,
    shaking: false,
    lastFrame: 0,
    cost: 0,
    costs: createStats(),
    frames: createStats(),
    draws: 0,
    lastDraws: 0,
    ctx: /** @type {Ctx | null} */ (null),
  };
}

/** 每個遊戲一份狀態；測試可以自己建一份。回傳 hooks（放進 features/index.js 的模組物件）、setChoice、state。 */
export function createFxFeature() {
  const S = createFxState();

  /** @param {Ctx} ctx */
  const reducedNow = (ctx) => Boolean(ctx.reduced?.());

  /** @param {Ctx} ctx */
  function ambientFor(ctx) {
    if (ctx.game.sceneId === PLAZA && !festivalLit(ctx.game.inspected)) return undefined;
    return ctx.game.scene.ambient;
  }

  /** 算出現在的等級並套用。force：跟現在的一樣也照樣套用（init 時引擎剛建好）。 @param {Ctx} ctx @param {boolean} [force] */
  function apply(ctx, force = false) {
    const level = effectiveLevel({ choice: S.choice, auto: S.auto, reduced: reducedNow(ctx) });
    if (!force && level === S.level && S.engine?.state.level === level) return;
    S.level = level;
    S.engine?.setLevel(level);
  }

  /** @param {Ctx} ctx */
  function saveSetting(ctx) {
    ctx.setFeatureData(ID, serializeFxSetting(S.choice, S.measured ? S.auto : null));
  }

  /**
   * 玩家在選單選了等級（或選回自動）。
   * @param {Ctx} ctx @param {import('./fx-level.js').FxChoice} choice
   */
  function setChoice(ctx, choice) {
    if (!isFxChoice(choice)) return;
    const previous = S.choice;
    S.choice = choice;
    saveSetting(ctx);
    apply(ctx);
    if (choice !== previous) ctx.track?.('settings_changed', { setting: 'effects', value: choice });
  }

  /** 交給 render.js 的 drawScene：在場景裡畫兩層粒子。 */
  function fxLayer(/** @type {'under' | 'over'} */ pass, /** @type {CanvasRenderingContext2D} */ g, /** @type {DrawView} */ view) {
    const engine = S.engine;
    if (!engine) return;
    const t0 = performance.now();
    if (pass === 'over' && S.ctx) drainCore(S, S.ctx);
    S.draws += engine.draw(g, pass, view);
    S.cost += performance.now() - t0;
  }

  const hooks = defineFeature({
    id: ID,
    preferences: ['level', 'auto'],
    first: true, // 只看不接手，要排在會接手調查的模組之前

    /** @param {Ctx} ctx */
    init(ctx) {
      S.ctx = ctx;
      S.engine = createFxEngine(ctx.content.fx, { motion: ctx.content.motion });
      const saved = parseFxSetting(ctx.featureData(ID));
      S.choice = saved.choice;
      S.measured = saved.auto !== null;
      /** @type {{ hardwareConcurrency?: number, deviceMemory?: number }} */
      const nav = globalThis.navigator ?? {};
      S.auto = initialAutoLevel({ cores: nav.hardwareConcurrency, memory: nav.deviceMemory, saved: saved.auto });
      S.governor = createGovernor(S.auto, { ...ctx.content.fx?.auto, upgrade: saved.auto === null });
      apply(ctx, true);
    },

    /** 進場時若存檔與裝置偏好不同，補寫回去。 @param {Ctx} ctx */
    onStart(ctx) {
      const saved = parseFxSetting(ctx.featureData(ID));
      if (saved.choice !== S.choice) saveSetting(ctx);
      S.governor?.reset();
      S.hasLast = false;
      S.replayStatus = null;
      S.replayObjects.clear();
      S.doors.clear();
      apply(ctx);
    },

    /** @param {Ctx} ctx */
    onStop(ctx) {
      S.governor?.reset();
      if (S.shaking) ctx.canvas.style.transform = '';
      S.shaking = false;
      if (S.engine) S.engine.state.tops.length = 0;
      drawTop(S, ctx);
    },

    /** @param {Ctx} ctx @param {{ reason: string }} info */
    onEnterScene(ctx, { reason }) {
      const engine = S.engine;
      if (!engine) return;
      const [x, y] = ctx.game.player.pos;
      if (reason === 'replay-start') {
        S.replayObjects.clear();
        S.replayStatus = 'playing';
        S.hasLast = false;
        engine.replayStart(x, y);
        return;
      }
      if (reason === 'replay-end') {
        const [gx, gy] = S.ghost ?? [x, y];
        S.hasLast = false;
        engine.replayEnd(gx, gy, x, y);
        return;
      }
      S.ambient = ambientFor(ctx);
      engine.setScene(S.ambient, ctx.world);
      S.sceneAt = performance.now();
      S.hasLast = false;
      S.doorAt = 0;
      S.doors.clear();
      for (const obj of ctx.visible) {
        if (obj.door && !obj.door.soon) S.doors.set(`${ctx.game.sceneId}/${obj.id}`, Boolean(ctx.game.doorOpen(obj)));
      }
      if (reason === 'travel') engine.push(x, y - 10, 90, 150);
    },

    /** 調查、說話、進門的那一下。永遠回傳 false，讓後面的模組與核心照常處理。 @param {Ctx} ctx @param {SceneObject} obj */
    onInteract(ctx, obj) {
      const engine = S.engine;
      if (!engine || ctx.replaying()) return false;
      const [x, y] = centerOf(ctx, obj);
      if (obj.door) {
        if (obj.door.soon || !ctx.game.doorOpen(obj)) engine.doorLocked(x, y);
        else engine.doorOpen(x, y);
      } else {
        engine.inspect(x, y, obj.verb === 'talk');
      }
      return false;
    },

    /** 拿到新的證據卡（核心的 grantCards 發的）。 @param {Ctx} ctx @param {{ fresh: string[] }} info */
    onCards(ctx, { fresh }) {
      if (!fresh?.length || !S.engine) return;
      const [x, y] = ctx.game.player.pos;
      S.engine.cardGet(x, y - 12);
    },

    /** @param {Ctx} ctx @param {{ now: number, dt: number }} info */
    tick(ctx, { now, dt }) {
      const engine = S.engine;
      if (!engine) return;
      if (ctx.game.sceneId === PLAZA && ambientFor(ctx) !== S.ambient) {
        S.ambient = ambientFor(ctx);
        engine.setScene(S.ambient, ctx.world);
      }
      const t0 = performance.now();
      if (S.lastFrame && now > S.lastFrame) record(S.frames, now - S.lastFrame);
      S.lastFrame = now;

      if (S.choice === 'auto' && !reducedNow(ctx)) {
        const next = S.governor?.push(now);
        if (next) {
          S.auto = next;
          S.measured = true;
          saveSetting(ctx);
        }
      }
      apply(ctx);

      const [x, y] = ctx.game.player.pos;
      const a = S.actor;
      const jumped = !S.hasLast || Math.hypot(x - S.lastX, y - S.lastY) > 40;
      a.vx = jumped || dt <= 0 ? 0 : (x - S.lastX) / dt;
      a.vy = jumped || dt <= 0 ? 0 : (y - S.lastY) / dt;
      a.x = x;
      a.y = y;
      a.moving = Boolean(ctx.game.player.moving);
      a.stillMs = a.moving ? 0 : a.stillMs + dt * 1000;
      S.hasLast = true;
      S.lastX = x;
      S.lastY = y;

      watchReplay(S, ctx);
      watchDoors(S, ctx, now);
      engine.update(dt, now, a);
      S.cost += performance.now() - t0;
    },

    /**
     * 面板開著時迴圈先不要停：證據卡面板（每換一張就在四周冒星星）、面板上面還有星星或還沒清掉，
     * 畫面還在閃或震（停在一半會把半透明的閃光或移開的畫布留在面板後面）。
     * @param {Ctx} ctx
     */
    animates(ctx) {
      const state = S.engine?.state;
      if (!state) return false;
      return ctx.sheet.kind === 'card' || state.tops.length > 0 || S.topDirty || state.flashes.length > 0 || Boolean(state.shake) || S.shaking;
    },

    /**
     * 設定面板的第一段（這個模組 first，所以排在最前面）；打開時鍵盤焦點放在現在選的那顆。
     * @param {Ctx} ctx @param {import('../../../../types/feature').SettingsPanel} panel
     */
    settings(ctx, panel) {
      const section = fxSettingsSection(ctx, { choice: () => S.choice, level: () => S.level, pick: (choice) => setChoice(ctx, choice) });
      return {
        ...panel,
        sections: [...panel.sections, section],
        focus: panel.focus ?? section.querySelector('.fx-btn[aria-checked="true"]'),
      };
    },

    /** 接手場景裡的氣氛粒子與灰塵（render.js 的 fxLayer 選項）。 @param {Ctx} ctx @param {import('../../../../types/ui').DrawView} opts */
    drawOptions(ctx, opts) {
      if (S.level === 'off' && ctx.game.scene.bgFx?.length) return { ...opts, fxLayer, bgFxOff: true };
      return S.engine ? { ...opts, fxLayer } : opts;
    },

    /**
     * 畫面閃光、震動、面板上面的星星。系統開了「減少動態效果」時不閃也不震（不管選哪一級），還沒放完的也一起清掉。
     * @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {{ now: number }} view
     */
    drawOverlay(ctx, g, { now }) {
      const engine = S.engine;
      if (!engine) return;
      const t0 = performance.now();
      const screen = screenEffects({ level: S.level, levels: ctx.content.fx?.levels, reduced: reducedNow(ctx) });
      if (screen) engine.drawScreen(g, now);
      else if (engine.state.flashes.length || engine.state.shake) {
        engine.state.flashes.length = 0;
        engine.state.shake = null;
      }
      const [dx, dy] = screen ? engine.shakeOffset(now) : [0, 0];
      const shaking = dx !== 0 || dy !== 0;
      if (shaking || S.shaking) ctx.canvas.style.transform = shaking ? `translate(${dx}px, ${dy}px)` : '';
      S.shaking = shaking;
      watchCard(S, ctx);
      drawTop(S, ctx);
      record(S.costs, S.cost + performance.now() - t0);
      S.cost = 0;
      S.lastDraws = S.draws;
      S.draws = 0;
    },

    /** 自動化測試與量效能用。 @param {Ctx} _ctx @param {Snapshot} snap */
    snapshot(_ctx, snap) {
      const sorted = sortedStats(S.costs);
      const frames = sortedStats(S.frames);
      const at = (/** @type {number[]} */ list, /** @type {number} */ q) => (list.length ? list[Math.min(list.length - 1, Math.floor(list.length * q))] : null);
      return {
        ...snap,
        fx: {
          level: S.level, choice: S.choice, auto: S.auto, measured: S.measured,
          ...(S.engine?.counts() ?? {}),
          draws: S.lastDraws,
          costMs: sorted.length ? median(sorted) : null, costP95: at(sorted, 0.95),
          frameMs: frames.length ? median(frames) : null, frameP95: at(frames, 0.95),
          windows: S.governor?.windows ?? 0,
        },
      };
    },
  });

  return { hooks, setChoice, state: S };
}

const instance = createFxFeature();

/** 別的模組要改特效等級時用（例如之後的設定面板）：setFxChoice(ctx, 'low')；'auto' 是交回自動。 */
export const setFxChoice = instance.setChoice;
/** 現在實際的等級：'off' | 'low' | 'std' | 'high'。 */
export const fxLevel = () => instance.state.level;
/** 玩家選的是什麼（'auto' 或四個等級之一）；設定面板要標出目前選項時用。 */
export const fxChoice = () => instance.state.choice;

export default instance.hooks;
