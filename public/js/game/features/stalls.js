// @ts-check
// 大廳與祭典廣場的小玩具裡，會「給你東西」的那幾個（原版 show.json 的 toys）。
// 冒字、表情、小特效是核心 actions.js 的 playToy 做的；這裡只加上 toy 物件多出來的欄位：
//   toy.item     撈到東西：從攤位飛到頭上，之後舉著 HOLD_MS。toy.win 列出哪幾句才算撈到，沒寫就每次都有
//   toy.prize    跟 toy.item 一樣飛到頭上，但從獎池（content.prizes.<名稱>，js/prizes.js）照權重抽一個（撈金魚、射擊攤）。
//                toy.win 一樣決定哪幾句才算拿到；toy.jackpot 列出大獎的那幾句（只抽 jackpot 的品項）。拿過的存在 ext.stalls.prizes
//                扭蛋（8 種，「卡住了」那句不在 toy.win 裡）、抽籤（10 種，品項沒有 sprite，只出提示）也改用獎池
//   toy.hat      頭上頂一個東西 HOLD_MS（販賣機的罐子 hat-can），跟 features/eggs.js 的罐子一樣
//   toy.anim     物件自己播一次動畫（大廳補給箱的 chest-peek）
//   toy.collect  收集抽到的是第幾句，存在 ext.stalls.collected，全部抽過提示一次（扭蛋、抽籤改用獎池之後場景裡沒有用到；舊存檔的扭蛋、抽籤由 prizes.js 的 savedPrizes 換算）
// 規則是純函式（下面 export 的），掛鉤只做接線。
/** @import { Ctx, DrawView, SceneObject, Snapshot } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { cleanPrizes, drawPrize, poolItems, prizeToast, recordPrize, savedPrizes } from '../prizes.js';

const DATA_ID = 'stalls';
/** 拿到的東西舉多久（原版 toys.hatMs）。 */
export const HOLD_MS = 60000;
/** 東西從攤位飛到頭上要多久（沒有 motion.jumpMs 時用）。 */
const FLY_MS = 420;

/**
 * 這次玩出來的結果：要給什麼、要播什麼。
 * @param {SceneObject} obj 場景物件（有 toy）
 * @param {number} index 這次說的是第幾句
 * @returns {{ item: string | null, prize: string | null, hat: string | null, anim: string | null, collect: string | null }}
 */
export function toyOutcome(obj, index) {
  const toy = obj?.toy && typeof obj.toy === 'object' ? obj.toy : {};
  const won = !Array.isArray(toy.win) || toy.win.includes(index);
  return {
    item: typeof toy.item === 'string' && won ? toy.item : null,
    prize: typeof toy.prize === 'string' && won ? toy.prize : null,
    hat: typeof toy.hat === 'string' ? toy.hat : null,
    anim: typeof toy.anim === 'string' ? toy.anim : null,
    collect: typeof toy.collect === 'string' ? toy.collect : null,
  };
}

/** 這個物件歸不歸這個模組管（有任何一個多出來的欄位）。 @param {SceneObject} obj */
export function isStallToy(obj) {
  if (!obj?.toy || typeof obj.toy !== 'object' || obj.eggId || obj.door) return false;
  const toy = /** @type {Record<string, unknown>} */ (obj.toy);
  return ['item', 'prize', 'hat', 'anim', 'collect'].some((key) => typeof toy[key] === 'string');
}

/**
 * 收集：把這次抽到的加進清單。
 * @param {number[]} list 已經抽過的
 * @param {number} index 這次的
 * @param {number} total 一共幾種
 * @returns {{ list: number[], fresh: boolean, complete: boolean }} complete＝這一次剛好收齊
 */
export function collectLine(list, index, total) {
  const have = Array.isArray(list) ? list.filter((n) => Number.isInteger(n) && n >= 0 && n < total) : [];
  if (have.includes(index)) return { list: have, fresh: false, complete: false };
  const next = [...have, index].sort((a, b) => a - b);
  return { list: next, fresh: true, complete: next.length === total && total > 0 };
}

/**
 * 現在頭上舉著什麼（還沒飛到、過期都是 null）。
 * @param {{ sprite: string, from: number, until: number, sink: number, held: boolean } | null} hold
 * @param {number} now
 */
export function heldNow(hold, now) {
  if (!hold || now < hold.from || now >= hold.until) return null;
  return { sprite: hold.sprite, sink: hold.sink, held: hold.held };
}

/**
 * 飛到頭上的路線：直線加一個拋物線，越飛越小。t 在 0..1 以外回傳 null。
 * @param {[number, number]} from @param {[number, number]} to @param {number} t @param {number} arc 拋物線最高多高
 */
export function flyPoint(from, to, t, arc) {
  if (!(t >= 0 && t < 1)) return null;
  return {
    x: from[0] + (to[0] - from[0]) * t,
    y: from[1] + (to[1] - from[1]) * t - Math.sin(Math.PI * t) * arc,
    scale: 1 - t * t * 0.3,
  };
}

/** 存檔裡 ext.stalls：抽過的籤（依 collect 名稱分組）、拿過的獎品（依獎池分組）。壞掉的欄位用預設值。 @param {any} data */
export function loadStalls(data) {
  /** @type {Record<string, number[]>} */
  const collected = {};
  const raw = data && typeof data === 'object' && data.collected && typeof data.collected === 'object' ? data.collected : {};
  for (const [key, list] of Object.entries(raw)) {
    if (Array.isArray(list)) collected[key] = list.filter((n) => Number.isInteger(n) && n >= 0 && n < 100);
  }
  return { collected, prizes: cleanPrizes(data?.prizes) };
}

/** 要寫進存檔的 ext.stalls（沒拿過獎品就不寫 prizes，舊存檔的樣子不變）。 @param {{ collected: Record<string, number[]>, prizes: Record<string, string[]> }} state */
export function stallsData(state) {
  return Object.keys(state.prizes).length ? { collected: state.collected, prizes: state.prizes } : { collected: state.collected };
}

const st = {
  state: loadStalls(undefined),
  /** @type {{ sprite: string, from: number, until: number, sink: number, held: boolean } | null} */
  hold: null,
  /** @type {{ sprite: string, from: [number, number], at: number } | null} */
  fly: null,
  /** @type {{ sprite: string, x: number, y: number, at: number } | null} */
  anim: null,
  /** 抽獎品用的亂數（測試可以換掉）。 */
  random: Math.random,
  /** @type {{ pool: string, id: string } | null} 最後拿到的獎品（snapshot 用） */
  last: null,
};

/** 測試用：換掉抽獎品的亂數（不給就換回 Math.random）。 @param {() => number} [fn] */
export function setPrizeRandom(fn) {
  st.random = typeof fn === 'function' ? fn : Math.random;
}

/**
 * 把攤位的資料跟遊戲進度（位置、旗標）寫成同一筆存檔。ctx 沒有 persist（測試的假 ctx）時只寫模組資料。
 * @param {Ctx} ctx
 */
function saveStalls(ctx) {
  if (typeof ctx.persist === 'function') ctx.persist({ [DATA_ID]: stallsData(st.state) });
  else ctx.setFeatureData(DATA_ID, stallsData(st.state));
}

/**
 * 從獎池抽一個、記進存檔、出提示。回傳抽到的品項（獎池是空的就是 null）。
 * @param {Ctx} ctx @param {SceneObject} obj @param {string} pool @param {number} index
 */
function givePrize(ctx, obj, pool, index) {
  const items = poolItems(ctx.content?.prizes?.[pool]);
  const item = drawPrize(items, index, obj.toy, st.random);
  if (!item) return null;
  const result = recordPrize(st.state.prizes[pool], item.id, items);
  if (result.fresh) {
    st.state.prizes = { ...st.state.prizes, [pool]: result.list };
    saveStalls(ctx);
  }
  if (typeof ctx.t === 'function') {
    let text = prizeToast(ctx.t, pool, item, result);
    if (result.complete) text = ctx.t('prizes.withQuip', { got: text, quip: ctx.t(`prizes.${pool}.all`, { total: result.total }) });
    ctx.showToast?.(text);
  }
  st.last = { pool, id: item.id };
  if (result.fresh && pool === 'gacha') ctx.track?.('gacha_resolved', { result: item.id });
  if (result.fresh && pool === 'omikuji') ctx.track?.('omikuji_drawn', { result: item.id });
  return item;
}

/** @param {Ctx} ctx */
function flyMs(ctx) {
  return ctx.content?.motion?.jumpMs ?? FLY_MS;
}

/** 頭頂大概在哪（畫飛過去的東西用）。 @param {Ctx} ctx */
function headOf(ctx) {
  const [x, y] = ctx.game.player.pos;
  return /** @type {[number, number]} */ ([x, y - 34 * (ctx.content?.world?.spriteScale ?? 1)]);
}

/** @param {Ctx} ctx @param {SceneObject} obj @param {string} key @param {number} index */
function recordToyCollection(ctx, obj, key, index) {
  const result = collectLine(st.state.collected[key] ?? [], index, /** @type {string[]} */ (obj.lines).length);
  if (result.fresh) {
    st.state.collected = { ...st.state.collected, [key]: result.list };
    saveStalls(ctx);
  }
  if (result.complete) ctx.showToast?.(ctx.t(`stalls.${key}.all`));
}

/** @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view @param {NonNullable<Ctx['sprites']>} sprites
 * @param {{ s: number, wx: (x: number) => number, wy: (y: number) => number }} projection */
function drawCrateLid(ctx, g, view, sprites, { s, wx, wy }) {
  if (st.anim) {
    const fr = sprites.oneShot?.(st.anim.sprite, st.anim.at, view.now) ?? null;
    // 角色站在箱子前面時不畫（這一層蓋在角色上面），只留冒字與表情
    if (!fr || view.reduced) st.anim = null;
    else if (ctx.game.player.pos[1] <= st.anim.y) {
      g.drawImage(fr.img, fr.sx, fr.sy, fr.sw, fr.sh, Math.round(wx(st.anim.x - fr.sw / 2)), Math.round(wy(st.anim.y - fr.sh)),
        Math.round(fr.sw * s), Math.round(fr.sh * s));
    }
  }
}

export default defineFeature({
  id: 'stalls',
  order: { after: ['eggs'] }, // 頭上的東西（drawOptions）才蓋得過彩蛋的道具

  /** @param {Ctx} ctx */
  onStart(ctx) {
    const raw = ctx.featureData(DATA_ID);
    st.state = loadStalls(raw);
    st.state.prizes = savedPrizes(ctx.content, raw); // 舊存檔的扭蛋、抽籤（toy.collect）算成拿過
    st.hold = null;
    st.fly = null;
    st.anim = null;
    st.last = null;
  },

  /** 換場景：還在播的動畫收掉；舉著的東西照舊（跟販賣機的罐子一樣跟著走）。 */
  onEnterScene() {
    st.fly = null;
    st.anim = null;
  },

  /** @param {Ctx} ctx @param {SceneObject} obj @param {{ now: number }} info */
  onInteract(ctx, obj, { now }) {
    if (ctx.replaying?.() || !isStallToy(obj) || typeof ctx.playToy !== 'function') return false;
    const played = ctx.playToy(obj, now);
    if (!played) return true; // 冷卻中：不理，也不要讓核心開對話框
    const out = toyOutcome(obj, played.index);
    if (!out.prize && typeof obj.toy === 'object' && obj.toy.prize === 'gacha') {
      ctx.track?.('gacha_resolved', { result: 'jammed' });
    }
    const item = out.prize ? givePrize(ctx, obj, out.prize, played.index)?.sprite ?? null : out.item;
    if (item) {
      const land = now + flyMs(ctx);
      st.fly = { sprite: item, from: [obj.x, obj.y - 10], at: now };
      st.hold = { sprite: item, from: land, until: land + HOLD_MS, sink: -1, held: true };
    }
    if (out.hat) st.hold = { sprite: out.hat, from: now, until: now + HOLD_MS, sink: 2, held: false };
    if (out.anim) st.anim = { sprite: out.anim, x: obj.x, y: obj.y, at: now };
    if (out.collect) recordToyCollection(ctx, obj, out.collect, played.index);
    return true;
  },

  /** 頭上的東西：撈到的金魚、販賣機的罐子，蓋過彩蛋的道具（排在 eggs 後面）。 @param {Ctx} ctx @param {DrawView} opts */
  drawOptions(ctx, opts) {
    const hat = heldNow(st.hold, opts.now);
    return hat ? { ...opts, hat } : opts;
  },

  /** 飛到頭上的金魚、補給箱掀蓋。 @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view */
  draw(ctx, g, view) {
    const sprites = ctx.sprites;
    if (!sprites || (!st.fly && !st.anim)) return;
    const s = g.canvas.width / view.viewW;
    const wx = (/** @type {number} */ x) => (x - view.camX) * s;
    const wy = (/** @type {number} */ y) => (y - view.camY) * s;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingEnabled = false;
    drawCrateLid(ctx, g, view, sprites, { s, wx, wy });
    if (st.fly) {
      const t = (view.now - st.fly.at) / flyMs(ctx);
      const p = view.reduced ? null : flyPoint(st.fly.from, headOf(ctx), t, ctx.content?.motion?.jumpPx ?? 10);
      const fr = p ? sprites.frame?.(st.fly.sprite, view.now) : null;
      if (!p || !fr) {
        if (t >= 1 || view.reduced) st.fly = null;
        return;
      }
      const w = fr.sw * s * p.scale;
      const h = fr.sh * s * p.scale;
      g.drawImage(fr.img, fr.sx, fr.sy, fr.sw, fr.sh, Math.round(wx(p.x) - w / 2), Math.round(wy(p.y) - h / 2), Math.round(w), Math.round(h));
    }
  },

  /** @param {Ctx} ctx @param {Snapshot} snap */
  snapshot(ctx, snap) {
    const now = performance.now();
    return { ...snap, stalls: { holding: heldNow(st.hold, now)?.sprite ?? null, collected: st.state.collected, prizes: st.state.prizes, last: st.last } };
  },
});
