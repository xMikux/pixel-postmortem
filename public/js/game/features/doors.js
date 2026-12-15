// @ts-check
// 往下一間的門：這間房間的流程完成（拿到 flow 的證據卡）之前不畫、不顯示名牌、不能選；
// 拿到卡的那一下門「出現」：對話與卡片面板都關掉之後，在門的位置閃一下（減少動態效果時不閃）。
// 提示文字是核心 actions.js 的 afterRoomCards 發的 toast（ui.doorOpened）。回頭的門（沒有 requires）照舊。
// 做法：objects 掛鉤把鎖著的往前門從看得到的物件拿掉，所以 render.js、world.js 的點選與空白鍵都看不到它。
/** @import { Ctx, DrawView, SceneObject, Snapshot } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { objectHeight } from '../../engine/render.js';
import { viewProjector } from '../../engine/render-layout.js';

/** 閃光的長度（毫秒）。 */
export const REVEAL_MS = 1200;

/**
 * 這扇門要不要先藏起來：往下一間的門（door.requires）而且還沒開。
 * @param {SceneObject} obj @param {(obj: SceneObject) => boolean} isOpen
 */
export function concealed(obj, isOpen) {
  return Boolean(obj?.door?.requires) && !obj.devroomDoor && !isOpen(obj);
}

/**
 * 把鎖著的往前門拿掉。回傳看得到的清單與藏起來的門 id。
 * @param {SceneObject[]} list @param {(obj: SceneObject) => boolean} isOpen
 * @returns {{ list: any[], hidden: string[] }}
 */
export function hideLockedDoors(list, isOpen) {
  /** @type {string[]} */
  const hidden = [];
  const shown = list.filter((obj) => {
    if (!concealed(obj, isOpen)) return true;
    hidden.push(obj.id);
    return false;
  });
  return { list: shown, hidden };
}

/**
 * 閃光這一刻的樣子：兩圈往外擴的光環，第二圈晚 300ms。回傳 null＝已經結束。
 * @param {number} age 毫秒
 * @returns {{ rings: { r: number, alpha: number }[], glow: number } | null}
 */
export function revealFrame(age) {
  if (age < 0 || age >= REVEAL_MS) return null;
  const rings = [0, 300].map((delay) => {
    const t = Math.max(0, Math.min(1, (age - delay) / 700));
    return { r: 6 + 28 * t, alpha: t <= 0 || t >= 1 ? 0 : 1 - t };
  });
  const glow = age < 200 ? age / 200 : Math.max(0, 1 - (age - 200) / (REVEAL_MS - 200));
  return { rings, glow };
}

const st = {
  /** 上次算物件時在哪個場景、藏了哪些門 */
  sceneId: /** @type {string | null} */ (null),
  hidden: /** @type {Set<string>} */ (new Set()),
  cardCount: 0,
  /** 剛出現的門：at 是閃光開始的時間（對話、面板關掉之後才開始） */
  reveal: /** @type {{ id: string, x: number, y: number, mark: string, tint?: string, at: number | null, dy?: number } | null} */ (null),
};

const TINTS = /** @type {Record<string, string>} */ ({ gold: '#ffcd75', cyan: '#73eff7', lime: '#a7f070', rose: '#ef7d57' });

export default defineFeature({
  id: 'doors',
  last: true, // 看得到別的模組加的門

  onStart() {
    st.sceneId = null;
    st.hidden = new Set();
    st.cardCount = 0;
    st.reveal = null;
  },

  /** @param {Ctx} ctx @param {SceneObject[]} list */
  objects(ctx, list) {
    if (ctx.replaying()) return list; // 重播換成小遊戲的物件，藏著的門記著，重播完再看
    const { game } = ctx;
    const { list: shown, hidden } = hideLockedDoors(list, (obj) => game.doorOpen(obj));
    if (st.sceneId === game.sceneId) {
      const appeared = [...st.hidden].filter((id) => !hidden.includes(id));
      const door = appeared.length ? shown.find((obj) => obj.id === appeared[0]) : null;
      // dy：閃光的中心離腳底多高＝點選中心（地墊換成手繪的圖時跟著圖的高度）
      if (door) st.reveal = { id: door.id, x: door.x, y: door.y, mark: door.mark ?? '', tint: door.tint, at: null, dy: objectHeight(door, ctx.sprites, ctx.world?.spriteScale ?? 1) / 2 };
    } else {
      st.reveal = null;
    }
    st.sceneId = game.sceneId;
    st.cardCount = game.cards.length;
    st.hidden = new Set(hidden);
    return shown;
  },

  /** 藏著的門一開就重算物件（門出現）；對話、面板都關了才開始閃。 @param {Ctx} ctx @param {{ now: number, frozen: boolean }} info */
  tick(ctx, { now, frozen }) {
    const { game } = ctx;
    // 遊戲只在拿卡時增加卡片；讀檔時會重算物件。重播中的門等結束後再重算。
    if (st.hidden.size && st.cardCount !== game.cards.length && st.sceneId === game.sceneId && !ctx.replaying()) {
      st.cardCount = game.cards.length;
      const opened = game.scene.objects.some((/** @type {SceneObject} */ obj) => st.hidden.has(obj.id) && game.doorOpen(obj));
      if (opened) ctx.refreshObjects();
    }
    if (st.reveal && st.reveal.at === null && !frozen) {
      if (ctx.reduced()) st.reveal = null;
      else st.reveal.at = now;
    }
    if (st.reveal?.at != null && now - st.reveal.at >= REVEAL_MS) st.reveal = null;
  },

  /** 門出現的閃光：門的位置兩圈往外擴的光環＋一團光。 @param {Ctx} ctx @param {CanvasRenderingContext2D} g @param {DrawView} view */
  draw(ctx, g, view) {
    const reveal = st.reveal;
    if (!reveal || reveal.at === null || ctx.replaying()) return;
    const frame = revealFrame(view.now - reveal.at);
    if (!frame) return;
    const { s, x, y } = viewProjector(g, view);
    const cx = x(reveal.x);
    const cy = y(reveal.y - (reveal.dy ?? (reveal.mark === 'mat' ? 6 : 11)));
    const color = TINTS[reveal.tint ?? ''] ?? TINTS.gold;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    const glow = g.createRadialGradient(cx, cy, 0, cx, cy, 26 * s);
    glow.addColorStop(0, color);
    glow.addColorStop(1, 'rgba(255, 205, 117, 0)');
    g.globalAlpha = 0.55 * frame.glow;
    g.fillStyle = glow;
    g.fillRect(cx - 26 * s, cy - 26 * s, 52 * s, 52 * s);
    g.strokeStyle = color;
    g.lineWidth = Math.max(1, Math.round(s));
    for (const ring of frame.rings) {
      if (ring.alpha <= 0) continue;
      g.globalAlpha = ring.alpha;
      g.beginPath();
      g.ellipse(cx, cy, ring.r * s, ring.r * 0.55 * s, 0, 0, Math.PI * 2);
      g.stroke();
    }
    g.restore();
  },

  /** @param {Ctx} ctx @param {Snapshot} snap */
  snapshot(ctx, snap) {
    return { ...snap, doors: { hidden: [...st.hidden], reveal: st.reveal ? { id: st.reveal.id, playing: st.reveal.at !== null } : null } };
  },
});
