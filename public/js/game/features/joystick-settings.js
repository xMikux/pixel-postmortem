// @ts-check
/** @import { Ctx } from '../../../../types/ctx' */
import { coarse } from '../../engine/dom.js';
import { saveDisabledSwitch, switchSection } from '../../ui/panel-controls.js';
import { defineFeature } from '../registry.js';
import { asObject } from '../../engine/util.js';

const ID = 'joystick';

/** @param {Ctx} ctx */
function savePreference(ctx) {
  saveDisabledSwitch(ctx, ID, ctx.joystickEnabled === false);
}

/** @param {Ctx} ctx */
function settingsSection(ctx) {
  return switchSection(ctx, {
    label: 'ui.virtualJoystick',
    enabled: () => ctx.joystickEnabled !== false,
    setEnabled(on) {
      ctx.joystickEnabled = on;
      savePreference(ctx);
    },
    note: () => ctx.t('ui.virtualJoystickNote'),
    noteId: 'joystick-settings-note',
  });
}

export default defineFeature({
  id: ID,
  preferences: ['enabled'],
  init(ctx) { ctx.joystickEnabled = asObject(ctx.featureData(ID)).enabled !== false; },
  onStart(ctx) { savePreference(ctx); }, // 「從頭開始」清除進度時保留本機偏好。
  settings(ctx, panel) {
    if (!coarse() && !globalThis.navigator?.maxTouchPoints) return panel;
    return { ...panel, sections: [...panel.sections, settingsSection(ctx)] };
  },
});
