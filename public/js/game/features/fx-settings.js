// @ts-check
// 設定面板裡的「特效」一段：自動加四個等級，單選（role=radiogroup），下面一句說明現在的狀態。
// 選擇存在哪、怎麼套用由呼叫端（fx.js）決定：這裡只畫 DOM、把點選轉成 pick。
/** @import { Ctx } from '../../../../types/ctx' */
/** @import { FxChoice, FxLevel } from './fx-level.js' */
import { FX_CHOICES } from './fx-level.js';
import { el } from '../../engine/dom.js';

/**
 * @param {Ctx} ctx
 * @param {{ choice: () => FxChoice, level: () => FxLevel, pick: (choice: FxChoice) => void }} opts
 *   choice：玩家選的；level：現在實際的等級（「自動」的說明用）；pick：玩家點了某一顆
 */
export function fxSettingsSection(ctx, { choice, level, pick }) {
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
    const picked = choice();
    for (const btn of group.children) btn.setAttribute('aria-checked', String(/** @type {HTMLElement} */ (btn).dataset.fx === picked));
    if (ctx.reduced?.() && picked !== 'off') note.textContent = t('fx.noteReduced');
    else if (picked === 'auto') note.textContent = t('fx.noteAuto', { level: t(`fx.choice.${level()}`) });
    else note.textContent = t(`fx.note.${picked}`);
  };
  for (const option of FX_CHOICES) {
    const btn = el('button', 'fx-btn', t(`fx.choice.${option}`));
    btn.type = 'button';
    btn.dataset.fx = option;
    btn.setAttribute('role', 'radio');
    btn.addEventListener('click', () => {
      pick(option);
      render();
    });
    group.append(btn);
  }
  box.append(label, group, note);
  render();
  return box;
}
