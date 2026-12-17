// @ts-check
// 玩家做的事：調查物件、說話、進門、收證據卡。重播與小龍這些功能模組透過 onInteract 掛鉤接手自己的物件。
/** @import { CtxCore, SceneObject } from '../../../types/ctx' */
/** @import { ActionsApi, HudApi, TravelApi } from '../../../types/ui' */
import { must } from '../engine/dom.js';
import { inspectKey } from './save.js';
import { enterDoor } from '../engine/world.js';
import { addCard, roomSolved } from './progress.js';
import { isToy, nextToyLine, toyRandom, toyReady, toySpec } from './toys.js';

/** createGame 在 hud、travel 之後建它。 @param {CtxCore & HudApi & TravelApi} ctx @returns {ActionsApi} */
export function createActions(ctx) {
  const { content, game, sheet } = ctx;
  const t = ctx.t;

  /** 開一段沒有頭像的對話；看完執行 then。 @param {string[]} lines 已經翻好的字 @param {string} [speaker] @param {(() => void) | null} [then] */
  function say(lines, speaker = '', then = null) {
    ctx.afterDialog = then;
    ctx.dialog.show({ speaker, portrait: null, lines }, performance.now());
  }

  /** 記下「調查過」並存檔。 @param {string} objId @param {string} [sceneId] */
  function markInspected(objId, sceneId = game.sceneId) {
    const key = inspectKey(sceneId, objId);
    if (game.inspected.has(key)) return;
    game.inspected.add(key);
    ctx.persist();
  }

  /**
   * 收卡；新拿到的一張一張跳出來，全部看完再執行 then(新拿到的卡)。
   * @param {string[]} ids @param {(fresh: string[]) => void} [then]
   */
  function grantCards(ids, then) {
    /** @type {string[]} */
    const fresh = [];
    for (const id of ids) {
      const result = addCard(content, game.cards, id);
      if (result.added) {
        game.cards = result.cards;
        fresh.push(id);
      }
    }
    ctx.persist();
    if (fresh.length) must('bag-btn').classList.add('has-new');
    if (fresh.length) ctx.features.emit('onCards', { fresh }); // 拿到新卡的那一下（特效、音效接這裡）
    sheet.showCards(fresh, () => then?.(fresh));
  }

  /** 收完卡之後：這間房間剛好解完，就提示下一扇門開了。 @param {string[]} fresh */
  function afterRoomCards(fresh) {
    if (!fresh.length || !roomSolved(content, game.cards, game.sceneId)) return;
    const door = game.scene.objects.find((/** @type {SceneObject} */ obj) => obj.door?.requires === game.sceneId);
    if (door?.door) ctx.showToast(t('ui.doorOpened', { room: t(content.scenes[door.door.to].name) }));
  }

  /** @param {SceneObject} obj @param {NonNullable<SceneObject['door']>} door @param {string[]} keys @param {string} label */
  function useDoor(obj, door, keys, label) {
    if (door.soon) {
      say(keys.map((k) => t(k)), t(label));
      return;
    }
    if (!game.doorOpen(obj)) {
      say([t(game.scene.replay ? 'ui.doorLocked' : 'ui.doorLockedInterlude')], t(label));
      return;
    }
    const next = enterDoor(obj, content);
    if (next) ctx.travel(next.scene, next.pos);
    return;
  }

  /** 調查（或說話、進門）。 @param {SceneObject | null} obj @param {boolean} [fromCanvasTouch] */
  function interact(obj, fromCanvasTouch = false) {
    if (!obj || ctx.busy || ctx.dialog.open || sheet.isOpen) return;
    if (ctx.arrivalGuarded?.()) return; // 剛換完場景、還沒動過：連按的第二下不算
    // 會走到對話框的物件（門、一般物件）內容裡都有 label 與 lines
    const label = /** @type {string} */ (obj.label);
    const keys = /** @type {string[]} */ (obj.lines);
    const now = performance.now();
    const player = game.player;
    player.target = null;
    player.targetObj = null;
    player.marker = null;
    player.actObj = obj;
    game.visual.actions.set('player', {
      id: 'player', action: obj.door ? 'open' : obj.verb === 'talk' ? 'talk' : 'look', at: now, object: obj.id,
    });

    // 功能模組先看（重播中的物件、紀錄碎片……），有人接手就到此為止
    if (ctx.features.claim('onInteract', obj, { now, fromCanvasTouch })) {
      if (fromCanvasTouch) sheet.guardOpeningTouch();
      return;
    }

    if (obj.door) {
      useDoor(obj, obj.door, keys, label);
      return;
    }

    // 小玩具（toy、cycle）：冒一句字＋表情＋小特效，不開對話框（原版的表現）
    if (isToy(obj)) {
      playToy(obj, now);
      return;
    }

    markInspected(obj.id);

    const lines = keys.map((k) => t(k));
    const portrait = obj.portrait ? ctx.sprites?.imageUrl?.(obj.portrait) : null;
    const card = obj.card;
    ctx.afterDialog = card ? () => grantCards([card], (fresh) => afterRoomCards(fresh)) : null;
    ctx.dialog.show({ speaker: t(obj.speaker ?? label), portrait: portrait || null, lines }, now);
  }

  /**
   * 玩一下小玩具：頭上冒一句字（浮字約 1.4 秒）、角色冒表情、物件冒小特效。冷卻中（1.5 秒）不理，回傳 null。
   * 攤位選擇自己存檔時，調查旗標會跟獎品一起存。
   * @param {SceneObject} obj @param {number} [now] @param {boolean} [saveInspection]
   * @returns {{ index: number, text: string, newInspection?: boolean } | null}
   */
  function playToy(obj, now = performance.now(), saveInspection = true) {
    if (!obj || !isToy(obj) || !toyReady(obj.toyAt ?? -Infinity, now)) return null;
    obj.toyAt = now;
    const lines = /** @type {string[]} */ (obj.lines); // isToy 確認過有台詞
    const spec = toySpec(obj);
    const index = nextToyLine(lines.length, obj.cycleAt ?? -1, { random: toyRandom(obj) });
    obj.cycleAt = index;
    const text = t(lines[index]);
    game.player.actObj = { ...obj, toy: spec };
    game.visual.actions.set('player', { id: 'player', action: 'toy', at: now, object: obj.id });
    ctx.addFloat(obj.x, obj.y, text);
    if (saveInspection) {
      markInspected(obj.id);
      return { index, text };
    }
    const key = inspectKey(game.sceneId, obj.id);
    const newInspection = !game.inspected.has(key);
    game.inspected.add(key);
    return { index, text, newInspection };
  }

  return { say, markInspected, grantCards, afterRoomCards, interact, playToy };
}
