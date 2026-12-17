// @ts-check
// 功能模組：畫面縮放的設定。
// 預設「填滿視窗」：桌機用小數倍率放大到填滿（render.js 的 layoutFor／fillScale）；
// 設定面板的「像素完美（整數倍放大）」打開時只用整數倍，每個像素一樣大，放不下下一個倍數時四周留邊。
// 手機（fit < 2，鏡頭跟著角色）兩種模式一樣，不受影響。
// 設定存在存檔的 ext.display（`{ pixelPerfect: true }`；關的時候整欄刪掉），跟特效、音量放在同一個地方。
// 切換時設 ctx.pixelPerfect，再呼叫 ctx.resize()（hud.js），立刻重算畫布大小與疊在上面的兩條列。
// 開關由這個模組的 `settings` 掛鉤加進 panels.js 的設定面板（標題畫面與遊戲中選單共用）。

/** @import { Ctx } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { switchSection } from '../../ui/panel-controls.js';
import { coarse } from '../../engine/dom.js';
import { isObject } from '../../engine/util.js';
import { layoutFor } from '../../engine/render.js';

const ID = 'display';
const hasDom = () => typeof document !== 'undefined';

/** 存檔裡的值 → 設定。看不懂的一律當「填滿」。 @param {unknown} raw
 * @internal test
 */
export function parseDisplaySetting(raw) {
  return { pixelPerfect: isObject(raw) && raw.pixelPerfect === true };
}

/** 設定 → 存檔裡的值；預設（填滿）不存。 @param {boolean} pixelPerfect
 * @internal test
 */
export function serializeDisplaySetting(pixelPerfect) {
  return pixelPerfect ? { pixelPerfect: true } : undefined;
}

/** 目前是不是像素完美（讀存檔）。 @param {Ctx} ctx
 * @internal test
 */
export function pixelPerfectOf(ctx) {
  return parseDisplaySetting(ctx.featureData?.(ID)).pixelPerfect;
}

/** 切換像素完美：存檔、立刻重算畫面。 @param {Ctx} ctx @param {boolean} on
 * @internal test
 */
export function setPixelPerfect(ctx, on) {
  const previous = Boolean(ctx.pixelPerfect);
  ctx.pixelPerfect = Boolean(on);
  ctx.setFeatureData?.(ID, serializeDisplaySetting(ctx.pixelPerfect));
  ctx.resize?.();
  if (ctx.pixelPerfect !== previous) ctx.track?.('settings_changed', { setting: 'pixel_perfect', value: ctx.pixelPerfect });
}

/**
 * 說明句後面要不要多一句。看的是「填滿模式」在這個視窗會不會整個場景（fillWhole）：
 *   不會（手機、很小的視窗）→ display.note.small：這個設定暫時沒有作用。
 *   會、但像素完美開著時現在是鏡頭模式（筆電）→ display.note.camera：關掉就能看到整個場景。
 *   其他 → 不加。
 * @param {{ on: boolean, fillWhole: boolean, nowWhole: boolean }} s @returns {string} i18n 鍵或空字串
 * @internal test
 */
export function extraNoteKey({ on, fillWhole, nowWhole }) {
  if (!fillWhole) return 'display.note.small';
  if (on && !nowWhole) return 'display.note.camera';
  return '';
}

/** 填滿模式在現在的視窗會不會整個場景（跟 hud.js 的 resize 用同一套參數）。 @param {Ctx} ctx
 * @internal test
 */
export function fillWholeNow(ctx) {
  if (!ctx.world || typeof globalThis.innerWidth !== 'number') return Boolean(ctx.layout?.whole);
  return layoutFor(globalThis.innerWidth, globalThis.innerHeight, ctx.world, { pixelPerfect: false, touch: coarse() }).whole;
}

/**
 * 設定面板裡的一段：一顆開關（role="switch"）＋一行說明。沿用特效按鈕的樣式（.fx-btn[aria-checked]）。
 * @param {Ctx} ctx
 */
function displaySection(ctx) {
  return switchSection(ctx, {
    label: 'display.label',
    displayName: 'display.pixelPerfect',
    enabled: () => Boolean(ctx.pixelPerfect),
    setEnabled: (on) => setPixelPerfect(ctx, on),
    note(on) {
      // 看填滿模式會不會整個場景，不看現在的 layout（筆電開著像素完美時，現在的 layout 是鏡頭模式）
      const extra = extraNoteKey({ on, fillWhole: fillWholeNow(ctx), nowWhole: Boolean(ctx.layout?.whole) });
      return ctx.t(on ? 'display.note.on' : 'display.note.fill') + (extra ? ` ${ctx.t(extra)}` : '');
    },
  });
}

/** 換螢幕（devicePixelRatio 變了）也要重算：填滿的倍率跟 dpr 有關。 @param {Ctx} ctx */
function watchDpr(ctx) {
  if (!hasDom() || typeof globalThis.matchMedia !== 'function') return;
  const listen = () => {
    const mq = globalThis.matchMedia(`(resolution: ${globalThis.devicePixelRatio || 1}dppx)`);
    mq.addEventListener?.('change', () => {
      ctx.resize?.();
      listen();
    }, { once: true });
  };
  listen();
}

export default defineFeature({
  id: ID,
  preferences: ['pixelPerfect'],

  /**
   * 設定面板的第二段（特效之後）：畫面縮放的開關。
   * @param {Ctx} ctx @param {import('../../../../types/feature').SettingsPanel} panel
   */
  settings(ctx, panel) {
    return { ...panel, sections: [...panel.sections, displaySection(ctx)] };
  },

  /** @param {Ctx} ctx */
  init(ctx) {
    ctx.pixelPerfect = pixelPerfectOf(ctx);
    watchDpr(ctx);
  },

  /** 進場時若存檔與裝置偏好不同，補寫回去。 @param {Ctx} ctx */
  onStart(ctx) {
    if (pixelPerfectOf(ctx) !== Boolean(ctx.pixelPerfect)) {
      ctx.setFeatureData(ID, serializeDisplaySetting(Boolean(ctx.pixelPerfect)));
    }
  },
});
