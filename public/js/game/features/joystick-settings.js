// @ts-check
/** @import { Ctx } from '../../../../types/ctx' */
import { coarse, el } from '../../engine/dom.js';
import { defineFeature } from '../registry.js';

const ID = 'joystick';

/** @param {Ctx} ctx */
function savePreference(ctx) {
  const disabled = ctx.joystickEnabled === false;
  if ((ctx.featureData(ID)?.enabled === false) !== disabled) {
    ctx.setFeatureData(ID, disabled ? { enabled: false } : undefined);
  }
}

/** @param {Ctx} ctx */
function settingsSection(ctx) {
  const box = el('section', 'menu-section');
  const label = ctx.t('ui.virtualJoystick');
  const heading = el('p', 'menu-heading', label);
  const button = el('button', 'fx-btn');
  button.type = 'button';
  button.setAttribute('role', 'switch');
  button.setAttribute('aria-label', label);
  const note = el('p', 'menu-note', ctx.t('ui.virtualJoystickNote'));
  note.id = 'joystick-settings-note';
  button.setAttribute('aria-describedby', note.id);

  function render() {
    const on = ctx.joystickEnabled !== false;
    button.setAttribute('aria-checked', String(on));
    button.textContent = ctx.t(on ? 'display.on' : 'display.off');
  }

  button.addEventListener('click', () => {
    ctx.joystickEnabled = ctx.joystickEnabled === false;
    savePreference(ctx);
    render();
  });
  box.append(heading, button, note);
  render();
  return box;
}

export default defineFeature({
  id: ID,
  init(ctx) { ctx.joystickEnabled = ctx.featureData(ID)?.enabled !== false; },
  onStart(ctx) { savePreference(ctx); }, // 「從頭開始」清除進度時保留本機偏好。
  settings(ctx, panel) {
    if (!coarse() && !globalThis.navigator?.maxTouchPoints) return panel;
    return { ...panel, sections: [...panel.sections, settingsSection(ctx)] };
  },
});
