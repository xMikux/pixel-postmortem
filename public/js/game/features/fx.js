// @ts-check
// 功能模組：粒子與特效。氣氛粒子（每個場景一種，會對玩家反應）、互動特效（走路揚塵、調查閃光、拿到證據卡、
// 重播開始與結束、小遊戲過關／失敗、開門）。「特效」設定（自動、關、少、標準、多）的按鈕由這個模組的 `settings` 掛鉤
// 加進 panels.js 的設定面板（Task RF7，標題畫面與遊戲中選單共用），按下去呼叫這裡匯出的 setFxChoice。
// 這個檔只做接線：粒子在 fx-engine.js，等級的規則在 fx-level.js，數值在 content/shared/data/fx.json。
// 宣告 first（排在所有模組前面），這樣重播接手的調查它也看得到（onInteract 一律回傳 false，不搶別人的）。
/** @import { Ctx, SceneObject, Snapshot } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { createFxEngine } from './fx-engine.js';
import {
  createGovernor, effectiveLevel, FX_CHOICES, initialAutoLevel, isFxChoice, median, parseFxSetting, screenEffects,
  serializeFxSetting,
} from './fx-level.js';
import { el } from '../../engine/dom.js';
import { objectHeight } from '../../engine/render.js';
import { festivalLit, PLAZA } from './plaza.js';

const ID = 'fx';
const DOOR_CHECK_MS = 300;
const STATS = 240;
const hasDom = () => typeof document !== 'undefined';

/** 每個遊戲一份狀態；測試可以自己建一份。回傳 hooks（放進 features/index.js 的模組物件）、setChoice、state。 */
export function createFxFeature() {
  const S = {
    engine: /** @type {ReturnType<typeof createFxEngine> | null} */ (null),
    choice: /** @type {import('./fx-level.js').FxChoice} */ ('auto'),
    auto: /** @type {import('./fx-level.js').FxLevel} */ ('std'),
    level: /** @type {import('./fx-level.js').FxLevel} */ ('std'),
    governor: /** @type {ReturnType<typeof createGovernor> | null} */ (null),
    measured: false,
    last: /** @type {[number, number] | null} */ (null),
    actor: { x: 0, y: 0, vx: 0, vy: 0, moving: false, stillMs: 0 },
    sceneAt: 0,
    ambient: /** @type {string | undefined} */ (undefined),
    doorAt: 0,
    doors: /** @type {Map<string, boolean>} */ (new Map()),
    replayStatus: /** @type {string | null} */ (null),
    replayObjects: /** @type {Map<string, string>} */ (new Map()),
    ghost: /** @type {[number, number] | null} */ (null),
    card: { shown: /** @type {string | null} */ (null), rect: /** @type {any} */ (null) },
    top: /** @type {HTMLCanvasElement | null} */ (null),
    topDirty: false,
    shaking: false,
    lastFrame: 0,
    cost: 0,
    costs: /** @type {number[]} */ ([]),
    frames: /** @type {number[]} */ ([]),
    draws: 0,
    lastDraws: 0,
    ctx: /** @type {any} */ (null),
  };

  /** @param {Ctx} ctx */
  const reducedNow = (ctx) => Boolean(ctx.reduced?.());

  /** @param {Ctx} ctx */
  function ambientFor(ctx) {
    if (ctx.game.sceneId === PLAZA && !festivalLit(ctx.game.inspected)) return undefined;
    return ctx.game.scene.ambient;
  }

  /** 算出現在的等級並套用。 @param {Ctx} ctx */
  function apply(ctx) {
    const level = effectiveLevel({ choice: S.choice, auto: S.auto, reduced: reducedNow(ctx) });
    if (level === S.level && S.engine?.state.level === level) return;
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

  /** 設定面板裡的「特效」一段：四個等級加自動，單選（role=radiogroup）。 @param {Ctx} ctx */
  function settingsSection(ctx) {
    const t = ctx.t;
    const box = el('section', 'menu-section menu-fx');
    const label = el('p', 'menu-heading', t('fx.label'));
    label.id = 'menu-fx-label';
    const group = el('div', 'fx-choices');
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-labelledby', label.id);
    const note = el('p', 'menu-note');
    note.setAttribute('aria-live', 'polite');
    const render = () => {
      for (const btn of group.children) btn.setAttribute('aria-checked', String(/** @type {HTMLElement} */ (btn).dataset.fx === S.choice));
      if (reducedNow(ctx) && S.choice !== 'off') note.textContent = t('fx.noteReduced');
      else if (S.choice === 'auto') note.textContent = t('fx.noteAuto', { level: t(`fx.choice.${S.level}`) });
      else note.textContent = t(`fx.note.${S.choice}`);
    };
    for (const choice of FX_CHOICES) {
      const btn = el('button', 'fx-btn', t(`fx.choice.${choice}`));
      btn.type = 'button';
      btn.dataset.fx = choice;
      btn.setAttribute('role', 'radio');
      btn.addEventListener('click', () => {
        setChoice(ctx, choice);
        render();
      });
      group.append(btn);
    }
    box.append(label, group, note);
    render();
    return box;
  }

  // ── 疊在面板上面的那張畫布（拿到卡的星星） ──

  function ensureTop() {
    if (S.top || !hasDom()) return S.top;
    const canvas = document.createElement('canvas');
    canvas.id = 'fx-top';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.append(canvas);
    S.top = canvas;
    return canvas;
  }

  /** @param {Ctx} ctx */
  function drawTop(ctx) {
    const engine = S.engine;
    if (!engine) return;
    const live = engine.state.tops.length > 0;
    if (!live && !S.topDirty) return;
    const canvas = ensureTop();
    const g = canvas?.getContext('2d');
    if (!canvas || !g) return;
    if (canvas.width !== innerWidth || canvas.height !== innerHeight) {
      canvas.width = innerWidth;
      canvas.height = innerHeight;
    }
    g.clearRect(0, 0, canvas.width, canvas.height);
    S.topDirty = live;
    if (live) engine.drawTop(g, 1, Math.max(2, Math.round(ctx.layout?.scale ?? 2)));
  }

  /** 拿到卡的面板：每出現一張就在四周冒星星；收下之後星星飛進背包。 @param {Ctx} ctx */
  function watchCard(ctx) {
    const engine = S.engine;
    if (!engine || !hasDom()) return;
    const open = ctx.sheet.kind === 'card';
    if (!open && S.card.shown === null) return;
    const unit = Math.max(2, Math.round(ctx.layout?.scale ?? 2));
    if (open) {
      const id = /** @type {HTMLElement | null} */ (document.querySelector('#sheet-body .ev-card'))?.dataset.card ?? '';
      if (id === S.card.shown) return;
      const panel = document.querySelector('#sheet .sheet-panel');
      if (!panel) return;
      if (S.card.shown !== null && S.card.rect) flyToBag(S.card.rect, unit);
      S.card.shown = id;
      S.card.rect = panel.getBoundingClientRect();
      engine.cardShine(S.card.rect, unit);
      return;
    }
    if (S.card.rect) flyToBag(S.card.rect, unit);
    S.card.shown = null;
    S.card.rect = null;
  }

  /** @param {{ left: number, top: number, width: number, height: number }} rect @param {number} unit */
  function flyToBag(rect, unit) {
    const bag = document.getElementById('bag-btn')?.getBoundingClientRect();
    if (!bag || !bag.width) return;
    S.engine?.cardFly([rect.left + rect.width / 2, rect.top + rect.height / 2],
      [bag.left + bag.width / 2, bag.top + bag.height / 2], unit);
  }

  // ── 從核心接事件 ──

  /** 物件看起來的中心（世界座標）。 @param {Ctx} ctx @param {SceneObject} obj @returns {[number, number]} */
  function centerOf(ctx, obj) {
    const h = objectHeight(obj, ctx.sprites, ctx.world.spriteScale ?? 1);
    return [obj.x, obj.y - Math.min(h * 0.55, 24)];
  }

  /** @param {Ctx} ctx @param {ReturnType<typeof createFxEngine>} engine @param {{ x: number, y: number }} p */
  function drawStepDust(ctx, engine, p) {
    const a = S.actor;
    const speed = Math.hypot(a.vx, a.vy);
    const style = ctx.replaying() ? 'ghost' : undefined;
    if (performance.now() - S.sceneAt < 700 && !a.moving) engine.arrive(p.x, p.y);
    else if (a.moving && speed > 1) engine.step(p.x, p.y, a.vx / speed, a.vy / speed, { style });
    else engine.step(p.x, p.y, 0, 0, { style });
  }

  /**
   * 核心（motion.js）在走路、落地、打到東西時會把灰塵丟進 game.visual.particles；這裡把它們收走，換成自己的特效。
   * @param {Ctx} ctx
   */
  function drainCore(ctx) {
    const list = ctx.game.visual?.particles;
    if (!list?.length) return;
    const engine = S.engine;
    const [px, py] = ctx.game.player.pos;
    let lastKey = '';
    for (const p of list) {
      const key = `${p.kind}|${p.x}|${p.y}|${p.at}`;
      if (key === lastKey) continue;
      lastKey = key;
      if (!engine) continue;
      const near = Math.abs(p.x - px) < 10 && Math.abs(p.y - py) < 10;
      if (p.kind === 'dust' && near) {
        drawStepDust(ctx, engine, p);
      } else if (p.kind === 'dust' || p.kind === 'impact') {
        if (!near && Math.abs(p.y - (py - 8)) > 4) engine.hit(p.x, p.y);
      } else if (p.kind === 'egg') {
        engine.egg(p.x, p.y);
      } else if (p.kind === 'splash') {
        engine.water(p.x, p.y);
      }
    }
    list.length = 0;
  }

  /** 交給 render.js 的 drawScene：在場景裡畫兩層粒子。 */
  function fxLayer(/** @type {'under' | 'over'} */ pass, /** @type {CanvasRenderingContext2D} */ g, /** @type {any} */ view) {
    const engine = S.engine;
    if (!engine) return;
    const t0 = performance.now();
    if (pass === 'over' && S.ctx) drainCore(S.ctx);
    S.draws += engine.draw(g, pass, view);
    S.cost += performance.now() - t0;
  }
  /** 重播的物件被打開、試完、翻完時放特效（看狀態有沒有變，不改重播模組）。 @param {Ctx} ctx */
  function watchReplay(ctx) {
    const engine = S.engine;
    const rp = ctx.game.replay;
    if (!engine) return;
    if (!rp) {
      S.replayStatus = null;
      return;
    }
    const state = rp.state;
    const [px, py] = ctx.game.player.pos;
    S.ghost = [px, py];
    for (const obj of state.objects) {
      const sig = `${Boolean(obj.cleared)}|${Boolean(obj.done)}|${obj.result ?? ''}`;
      const before = S.replayObjects.get(obj.id);
      S.replayObjects.set(obj.id, sig);
      if (before === undefined || before === sig) continue;
      const [x, y] = centerOf(ctx, obj);
      engine.pop(x, y, obj.result !== 'dead');
    }
    if (S.replayStatus === 'playing' && state.status === 'won') engine.won(px, py, ctx.view());
    if (S.replayStatus === 'playing' && state.status === 'lost') engine.lost(px, py);
    S.replayStatus = state.status;
  }

  /** 門剛解鎖的那一下（面板與對話都關掉之後才放，免得被擋住）。 @param {Ctx} ctx @param {number} now */
  function watchDoors(ctx, now) {
    if (now - S.doorAt < DOOR_CHECK_MS || ctx.sheet.isOpen || ctx.dialog.open || ctx.replaying()) return;
    S.doorAt = now;
    for (const obj of ctx.visible) {
      if (!obj.door || obj.door.soon) continue;
      const key = `${ctx.game.sceneId}/${obj.id}`;
      const open = Boolean(ctx.game.doorOpen(obj));
      const before = S.doors.get(key);
      S.doors.set(key, open);
      if (before === false && open) S.engine?.doorUnlock(obj.x, obj.y - 11);
    }
  }

  /** @param {number[]} list @param {number} value */
  function record(list, value) {
    list.push(value);
    if (list.length > STATS) list.shift();
  }

  const hooks = defineFeature({
    id: ID,
    first: true, // 只看不接手，要排在會接手調查的模組之前

    /** @param {Ctx} ctx */
    init(ctx) {
      S.ctx = ctx;
      S.engine = createFxEngine(ctx.content.fx, { motion: ctx.content.motion });
      const saved = parseFxSetting(ctx.featureData(ID));
      S.choice = saved.choice;
      S.measured = saved.auto !== null;
      const nav = /** @type {any} */ (globalThis.navigator ?? {});
      S.auto = initialAutoLevel({ cores: nav.hardwareConcurrency, memory: nav.deviceMemory, saved: saved.auto });
      S.governor = createGovernor(S.auto, { ...ctx.content.fx?.auto, upgrade: saved.auto === null });
      S.level = /** @type {any} */ ('');
      apply(ctx);
    },

    /** 「從頭開始」會清掉 ext；特效是這台裝置的偏好，不是進度，所以補寫回去。 @param {Ctx} ctx */
    onStart(ctx) {
      const saved = parseFxSetting(ctx.featureData(ID));
      if (saved.choice !== S.choice) saveSetting(ctx);
      S.governor?.reset();
      S.last = null;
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
      drawTop(ctx);
    },

    /** @param {Ctx} ctx @param {{ reason: string }} info */
    onEnterScene(ctx, { reason }) {
      const engine = S.engine;
      if (!engine) return;
      const [x, y] = ctx.game.player.pos;
      if (reason === 'replay-start') {
        S.replayObjects.clear();
        S.replayStatus = 'playing';
        S.last = null;
        engine.replayStart(x, y);
        return;
      }
      if (reason === 'replay-end') {
        const [gx, gy] = S.ghost ?? [x, y];
        S.last = null;
        engine.replayEnd(gx, gy, x, y);
        return;
      }
      S.ambient = ambientFor(ctx);
      engine.setScene(S.ambient, ctx.world);
      S.sceneAt = performance.now();
      S.last = null;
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
      const jumped = !S.last || Math.hypot(x - S.last[0], y - S.last[1]) > 40;
      a.vx = jumped || dt <= 0 ? 0 : (x - /** @type {[number, number]} */ (S.last)[0]) / dt;
      a.vy = jumped || dt <= 0 ? 0 : (y - /** @type {[number, number]} */ (S.last)[1]) / dt;
      a.x = x;
      a.y = y;
      a.moving = Boolean(ctx.game.player.moving);
      a.stillMs = a.moving ? 0 : a.stillMs + dt * 1000;
      S.last = [x, y];

      watchReplay(ctx);
      watchDoors(ctx, now);
      engine.update(dt, now, a);
      S.cost += performance.now() - t0;
    },

    /**
     * 設定面板的第一段（這個模組 first，所以排在最前面）；打開時鍵盤焦點放在現在選的那顆。
     * @param {Ctx} ctx @param {import('../../../../types/feature').SettingsPanel} panel
     */
    settings(ctx, panel) {
      const section = settingsSection(ctx);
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
      watchCard(ctx);
      drawTop(ctx);
      record(S.costs, S.cost + performance.now() - t0);
      S.cost = 0;
      S.lastDraws = S.draws;
      S.draws = 0;
    },

    /** 自動化測試與量效能用。 @param {Ctx} _ctx @param {Snapshot} snap */
    snapshot(_ctx, snap) {
      const sorted = [...S.costs].sort((a, b) => a - b);
      const frames = [...S.frames].sort((a, b) => a - b);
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

/** 測試與除錯用：整份狀態（state.engine 是粒子引擎）。 */
export const fxInstance = instance;

export default instance.hooks;
