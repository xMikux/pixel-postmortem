// @ts-check
// 開發者小房間（features/devroom.js 拆出來的）：常數、執行中的狀態 S（不存檔）、小工具。
// 小房間的模組（room.js）、開機就在的薄殼（shell.js）與祭典廣場的後台門（door.js）共用同一份 S。
// 這個檔跟 shell.js、door.js、about.js 留在主程式（房間以外也要用）；其他的檔進房間前才載，所以這裡不能 import 它們。
/** @import { Ctx } from '../../../../../types/ctx' */
import { unlock, unlockedOf } from '../achievements.js';
import * as R from '../../devroom.js';

export const ID = 'devroom';
export const ACH = { all: 'devroom-all', spot: 'devroom-spot', nap: 'devroom-nap', fed: 'devroom-fed', crate: 'devroom-crate', dress: 'devroom-dress' };
/** 謊言能晃的地方：房間中間的地板，避開家具、門口、草稿本、藍圖立牌、衣櫃與牆邊的展示物件（門左邊那塊地板放了資料推車與無人機，後來拿掉）。
 * 左邊 x 130–180 讓給點唱機（街機圖 x 134–170，謊言不飄到它身上）。 */
export const WANDER = /** @type {R.Rect[]} */ ([[180, 190, 230, 86]]);
/** 第一次進房間時小龍的導覽，等開場的對話關掉多久才說（毫秒）。 */
export const GUIDE_MS = 700;
export const PRE_MS = { stain: 1100 };
/** 描邊／發光：玩家離物件多近才亮（跟 labels.radius 一樣）。 */
export const HL_RADIUS = 64;
export const HINT_MS = 2600;
export const REVEAL_MS = 900;
export const LANTERN_FLICKER_MS = 3200;
export const ENTER_MURMUR_MS = 4500;
export const BUBBLE_MS = 3400;
export const TRUTH_MS = 5600;
export const SHAKE_MS = 480;
export const EAT_MS = 760;
export const UNLOCK_CHECK_MS = 500;
export const ABOUT_BTN = 'btn-devroom';

/** 小房間裡才用的暗色（筆記本內頁的字色），不在共用調色盤裡。 */
export const BODY_INK = '#26232e';

// ── 執行中的狀態（不存檔） ──
export const S = {
  /** @type {any[] | null} 這次進房間的謊言物件（objects 掛鉤第一次被呼叫時產生） */
  lies: null,
  /** @type {{ def: any, x: number, y: number, at: number }[]} 吃掉的動畫 */
  eating: [],
  nap: { still: 0, napping: false },
  napAt: 0,
  segment: -1,
  enterAt: -Infinity,
  /** @type {{ kind: 'stain', at: number, ms: number, then: () => void } | null} 開面板前在房間裡播的小動畫 */
  pre: null,
  /** @type {{ at: number, id: string, reject: any, img: string | null, fresh: boolean, obj: any, fromCanvasTouch: boolean } | null} 木箱打開、一隻落選角色跳出來 */
  crate: null,
  /** @type {any} 房間裡走來走去的小龍（物件；不是小龍的玩家才有） */
  efina: null,
  efinaTalks: 0,
  /** 這次進房間，小龍說過「收齊了」那句沒（收藏家解開後才說） */
  efinaComplete: false,
  /** @type {any} 抽到小龍當焦點（自己畫箭頭） */
  efinaFocus: null,
  /** 衣櫃開著（面板開著的時候，衣櫃的圖換成打開的） */
  wardrobeOpen: false,
  /** @type {number} 暗門露出來的時間 */
  revealAt: -Infinity,
  /** @type {number} 進祭典廣場的時間（謝幕後的燈籠提示等玩家站穩了才跳） */
  plazaAt: Infinity,
  /** @type {Map<string, HTMLCanvasElement | null>} 描邊用的預先算好的金色像素 */
  hl: new Map(),
  /** @type {any[]} 擋住玩家的前排物件（這一幀自己畫成半透明） */
  faded: [],
  /** @type {any} 給 snapshot 看的面板狀態 */
  panel: null,
  /** @type {'hidden' | 'clue' | 'open' | null} 祭典廣場的後台門現在的樣子 */
  door: null,
  lastUnlockCheck: 0,
  /** @type {number | null} 第一次進房間的時間（小龍的導覽還沒說） */
  guideAt: null,
  /** @type {any} 抽到的焦點（謊言自己畫箭頭） */
  lieFocus: null,
  rng: Math.random,
  /** @type {Map<string, [number, number][]>} 每張謊言圖的亮點（眼睛、眼淚），眨眼時蓋掉 */
  shine: new Map(),
  /** @type {Map<string, HTMLImageElement>} */
  imgs: new Map(),
  /** @type {((e: KeyboardEvent) => void) | null} */
  keys: null,
};

/**
 * devroom.json 的內容。開發者小房間的模組只在有這份資料時才會跑（小房間的場景、物件都從這裡來），所以當成一定有。
 * @param {Ctx} ctx @returns {NonNullable<Ctx['content']['devroom']>}
 */
export const room = (ctx) => /** @type {NonNullable<Ctx['content']['devroom']>} */ (ctx.content.devroom);
/** @param {Ctx} ctx */
export const isDragon = (ctx) => R.isDragonSave(ctx.getSave());
/** 謝幕了沒。 @param {Ctx} ctx */
export const finale = (ctx) => R.roomUnlocked(unlockedOf(ctx), room(ctx)?.unlock);
/** 找到後台門了沒（遊戲中看 game.inspected；標題畫面還沒載入時看存檔）。 @param {Ctx} ctx */
export const doorFound = (ctx) => Boolean(ctx.game?.inspected?.has?.(R.DOOR_FOUND) || ctx.getSave?.()?.inspected?.includes?.(R.DOOR_FOUND));
/** @param {Ctx} ctx */
export const doorState = (ctx) => R.doorState(finale(ctx), doorFound(ctx));
/** 告示板的分段：making.json 的里程碑＋devroom.json 的 boardSegments。 @param {Ctx} ctx */
export const boardMs = (ctx) => R.boardMilestones(ctx.content.making?.milestones ?? [], room(ctx)?.boardSegments);
/** @param {Ctx} ctx */
export const stored = (ctx) => R.cleanRoomData(ctx.featureData(ID));
/** @param {Ctx} ctx @param {Partial<ReturnType<typeof R.cleanRoomData>>} patch */
export const store = (ctx, patch) => ctx.setFeatureData(ID, { ...stored(ctx), ...patch });
export const now = () => performance.now();

/** 小房間的四隻謊言（devroom.json 的 lies.items）。 @param {Ctx} ctx @returns {any[]} */
export function lieDefs(ctx) {
  return room(ctx).lies?.items ?? [];
}

/** 落選名冊的卡池（devroom.json 的 crate.pool 對到 rejects；含房間裡擺著的落選展品 crate.cut）。 @param {Ctx} ctx */
export function cratePool(ctx) {
  const byId = new Map(room(ctx).rejects.map((/** @type {any} */ r) => [r.id, r]));
  return /** @type {any[]} */ ((room(ctx).crate?.pool ?? []).map((/** @type {string} */ id) => byId.get(id)).filter(Boolean));
}

/**
 * 「幕後花絮」要看過的東西：devroom.json 成就規則的 flags（10 件展示物件、草稿本、書、藍圖、衣櫃、資料推車、無人機），
 * 跟成就面板的進度同一份。規則沒寫 flags 時退回展示物件＋其他東西。
 * @param {Ctx} ctx @returns {string[]}
 */
export function allFlags(ctx) {
  const rule = (room(ctx).achievements ?? []).find((/** @type {any} */ a) => a.id === ACH.all)?.rule;
  if (Array.isArray(rule?.flags) && rule.flags.length) return rule.flags.filter((/** @type {any} */ f) => typeof f === 'string');
  return [...room(ctx).exhibits, ...(room(ctx).extras ?? [])].map((/** @type {any} */ e) => e.flag);
}

/**
 * 規則裡的東西都看過：解開「幕後花絮」。已經解開的 unlock 會略過，不會再跳提示。
 * @param {Ctx} ctx @param {Iterable<string>} [inspected] 預設看 game.inspected；剛讀檔、場景還沒進時傳存檔的 inspected
 */
export function checkAll(ctx, inspected = ctx.game.inspected) {
  const flags = allFlags(ctx);
  if (R.seenAll(inspected, flags)) unlock(ctx, ACH.all);
}

export { dist } from '../../../engine/geom.js';
