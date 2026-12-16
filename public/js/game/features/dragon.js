// @ts-check
// 功能模組：暱稱觸發的小龍（暱稱 Efina）。線索大家都看得到、小龍多一句話；第一次進來的專屬卡、碎念、背包裡龍的分頁。謊言與真相在 lies.js。
/** @import { BagData, Ctx, DrawView, Scene, SceneObject } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { DRAGON_KIND, playerKind } from '../progress.js';
import { inspectKey } from '../save.js';
import { dist } from '../../engine/geom.js';

const ARRIVED = 'dragon/arrived';

/** @param {Ctx} ctx */
const isDragon = (ctx) => playerKind(ctx.getSave()) === DRAGON_KIND;
/** dragon.json 的內容（玩家選得到龍，這份資料就一定在）。 @param {Ctx} ctx */
const dragonData = (ctx) => /** @type {NonNullable<Ctx['content']['dragon']>} */ (ctx.content.dragon);

/**
 * 龍的碎念：靠近線索時「聞到謊言」，不然每 murmurEveryMs 說一句、說 murmurMs 那麼久。回傳鍵名或空字串。
 * @param {any} dragon content.dragon
 * @param {SceneObject[]} objects 這個場景看得到的物件
 * @param {[number, number]} pos
 * @param {number} now
 * @param {(id: string) => boolean} [found] 線索已經調查過了就不再聞
 */
function dragonMurmur(dragon, objects, pos, now, found = () => false) {
  if (!dragon) return '';
  if (dragon.sniff && dragon.sniffRadius > 0) {
    for (const obj of objects) {
      if (obj.dragon && !found(obj.id) && dist(pos, [obj.x, obj.y]) <= dragon.sniffRadius) return dragon.sniff;
    }
  }
  const { murmurs, murmurEveryMs, murmurMs } = dragon;
  if (!murmurs?.length || !(murmurEveryMs > 0) || !(murmurMs > 0)) return '';
  const slot = Math.floor(now / murmurEveryMs);
  if (now % murmurEveryMs >= murmurMs) return '';
  return murmurs[slot % murmurs.length];
}

export default defineFeature({
  id: 'dragon',

  /**
   * 線索（鱗片、便條、叉子）大家都點得到（回到原版）；小龍玩家點到時多一句自己的話（lies.json 的 clueLines）。
   * @param {Ctx} ctx @param {SceneObject[]} list
   */
  objects(ctx, list) {
    const extra = ctx.content?.lies?.clueLines;
    if (!extra || !isDragon(ctx)) return list;
    return list.map((obj) => (obj.dragon && extra[obj.id] && Array.isArray(obj.lines) ? { ...obj, lines: [...obj.lines, extra[obj.id]] } : obj));
  },

  /** 第一次以龍的身分進來：給一張專屬卡（回傳 true，核心就不播場景的進場對話）。 @param {Ctx} ctx */
  onReady(ctx) {
    if (!isDragon(ctx) || ctx.game.inspected.has(ARRIVED)) return false;
    ctx.markInspected('arrived', 'dragon');
    ctx.track?.('egg_found', { id: 'dragon' });
    ctx.sheet.showEgg(dragonData(ctx).card);
    return true;
  },

  /** 頭上的碎念（重播中不念）。 @param {Ctx} ctx @param {DrawView} opts */
  drawOptions(ctx, opts) {
    if (ctx.replaying() || !isDragon(ctx)) return opts;
    const { game } = ctx;
    const key = dragonMurmur(ctx.content.dragon, ctx.visible, game.player.pos, opts.now,
      (/** @type {string} */ id) => game.inspected.has(inspectKey(game.sceneId, id)));
    const murmur = ctx.t(key) || '';
    return murmur === opts.murmur ? opts : { ...opts, murmur };
  },

  /** 背包多一個龍的分頁：專屬卡與三個線索找到了沒。 @param {Ctx} ctx @param {BagData} bag */
  bag(ctx, bag) {
    if (!isDragon(ctx)) return bag;
    const { content, game } = ctx;
    const clues = Object.values(content.scenes).flatMap((/** @type {Scene} */ scene) => scene.objects.filter((/** @type {SceneObject} */ obj) => obj.dragon));
    return {
      ...bag,
      dragon: {
        card: dragonData(ctx).card,
        // 線索物件（dragon: true）都有名字與台詞
        clues: clues.map((obj) => ({
          label: /** @type {string} */ (obj.label),
          body: /** @type {string[]} */ (obj.lines)[0],
          found: Object.keys(content.scenes).some((scene) => game.inspected.has(inspectKey(scene, obj.id))),
        })),
      },
    };
  },
});
