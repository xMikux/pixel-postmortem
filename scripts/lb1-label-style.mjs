// @ts-check
// 由比較圖腳本當成瀏覽器模組供應。物件分類沿用內容欄位，補列沒有專屬欄位的選讀物件。

const optional = new Map(Object.entries({
  lobby: ['terminal'],
  services: ['forklift', 'barrel', 'crate-1', 'crate-2'],
  cache: ['router', 'rack', 'ups', 'cables'],
  mgmt: ['plant', 'coffee', 'shredder'],
  cluster: ['vend-1', 'vend-2', 'maneki'],
  interlude: ['mailbox', 'box'],
  octgate: ['gong', 'scarecrow'],
  octcluster: ['wetsign', 'holo'],
  defend: ['wall-98', 'wall-83', 'wall-147'],
  plaza: ['monument', 'ema'],
}));

/** @typedef {Parameters<typeof import('../public/js/engine/render.js').drawScene>[4]} Styler */

/** @param {import('../types/ctx').SceneObject} obj @param {string} sceneName */
function isToy(obj, sceneName) {
  // Scene.name 是場景 i18n 鍵（例如 scene.services.name）。
  const sceneId = sceneName.split('.')[1];
  return !obj.door && Boolean(obj.toy || obj.eggId || obj.dragon || sceneId === 'devroom' || optional.get(sceneId)?.includes(obj.id));
}

/** @param {string | null} mode @param {string} mist @returns {Styler} */
export function styleFor(mode, mist) {
  if (mode !== 'a' && mode !== 'b' && mode !== 'c' && mode !== 'd') return;
  const fade = mode === 'a' || mode === 'c';
  const shrink = mode === 'b' || mode === 'c';
  return (obj, normallyShown, { scene, player, view }) => {
    const toy = isToy(obj, scene.name);
    if (mode !== 'd') {
      if (!normallyShown) return null;
      return toy ? { fg: fade ? mist : undefined, fontDelta: shrink ? -1 : 0 } : {};
    }
    if (view.focus?.id === obj.id) return {};
    const [dx, dy] = obj.labelOffset ?? [0, 0];
    const x = obj.x + dx;
    const y = obj.y + dy;
    if (x < view.camX || x > view.camX + view.viewW || y < view.camY || y > view.camY + view.viewH) return null;
    if (!toy) return {};
    return Math.hypot(obj.x - player.pos[0], obj.y - player.pos[1]) <= 64 ? {} : null;
  };
}
