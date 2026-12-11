// @ts-check
// 功能模組：每一關的成就（Task ACH2，提案 docs/achievements-proposal.md §2）。
// 只看不接手：onInteract 永遠回傳 false，所以宣告 order.before replay（replay 會接手重播中的調查）。
// 門檻在 content/shared/data/feats.json（content.feats），字在 i18n 的 feats.*，解開的成就照舊交給 achievements.js 的 unlock。
// 自己的存檔 ext.feats：
//   best   { 房間: 最好成績（毫秒） }      重播過關花的時間（startedAt 已經扣掉對話、面板暫停的時間）
//   lost   { 房間: 失敗次數 }              重播失敗（被掃到、時間到）
//   svc    [物件 id]                       使用者的服務：重播中打過的服務（可以分好幾次）
//   tips   [i18n 鍵]                       東京共享叢集：重播裡翻開過的服務說明（revealOne 抽到的）
//   flags  [成就 id]                       小玩具說到某一句（紙箱的貓、警鑼）
// 兩種判斷：
//   - 「這一場」的（services-nohint、proddb-clean、octo-unseen、gate-wave、pdb-still、mgmt-note、lobby-homework）在當下判斷，不能事後補發。
//   - 看存檔就知道的（savedUnlocks）在開始遊戲後的第一次檢查與之後每秒檢查時補發。
// 要顯示進度的（countdown、cluster-tour、services-all）：featProgress(content, data) 回傳 { n, total }，給成就面板（ACH3）用。
/** @import { Content, Ctx, ReplayRun, SceneObject, Snapshot } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { inspectKey } from '../save.js';
import { dist, inRectInclusive } from '../../engine/geom.js';
import { unlock } from './achievements.js';
import { foundIds, loadState as loadEggs } from '../eggs.js';
import { allLit, cleanPlaced } from './causes.js';
import { comboKey, EXT_ID as DEFENSE_EXT, readDefense } from '../defense-progress.js';
import { poolItems, savedPrizes } from '../prizes.js';

export const FEATS_ID = 'feats';
const CHECK_MS = 1000;

// ── 純函式 ──

/** @param {any} v */
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
/** @param {any} v @returns {string[]} */
const strings = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string'))] : []);
/** @param {any} v @param {(n: number) => boolean} ok @returns {Record<string, number>} */
function numbers(v, ok) {
  /** @type {Record<string, number>} */
  const out = {};
  if (!isObject(v)) return out;
  for (const [k, n] of Object.entries(v)) if (typeof n === 'number' && Number.isFinite(n) && ok(n)) out[k] = n;
  return out;
}

/**
 * 存檔裡 ext.feats 整理乾淨（型別不對的欄位用預設值，不丟掉整份）。
 * @param {any} raw
 * @returns {{ best: Record<string, number>, lost: Record<string, number>, svc: string[], tips: string[], flags: string[] }}
 */
export function loadFeats(raw) {
  const r = isObject(raw) ? raw : {};
  return {
    best: numbers(r.best, (n) => n > 0),
    lost: numbers(r.lost, (n) => n >= 0),
    svc: strings(r.svc),
    tips: strings(r.tips),
    flags: strings(r.flags),
  };
}

/** 記最好成績（毫秒，越小越好）。 @param {Record<string, number>} best @param {string} room @param {number} ms */
export function recordBest(best, room, ms) {
  if (!(ms > 0) || (room in best && best[room] <= ms)) return best;
  return { ...best, [room]: Math.round(ms) };
}

/** 清單併進去；有新的才回傳新陣列（沒變回傳 null）。 @param {string[]} list @param {Iterable<string>} add */
export function union(list, add) {
  const have = new Set(list);
  const fresh = [...add].filter((id) => typeof id === 'string' && !have.has(id));
  return fresh.length ? [...list, ...new Set(fresh)] : null;
}

/**
 * 「跟上台上的倒數」：有倒數的六關裡，幾關的最好成績在 12/8 台上的倒數內。
 * @param {Record<string, number> | undefined} limits content.feats.countdown（秒） @param {Record<string, number>} best 毫秒
 */
export function countdownProgress(limits, best) {
  const secs = limits ?? {};
  const rooms = Object.keys(secs);
  const n = rooms.filter((room) => room in best && best[room] <= secs[room] * 1000).length;
  return { n, total: rooms.length };
}

/** 使用者的服務：重播裡全部的服務 id。 @param {Content} content */
export const serviceIds = (content) => (content.scenes?.services?.replay?.objects ?? []).map((/** @type {SceneObject} */ o) => o.id);
/** 東京共享叢集：翻得到的服務說明（i18n 鍵）。 @param {Content} content */
export const clusterTips = (content) => (content.scenes?.cluster?.replay?.reveal ?? []).map((/** @type {any} */ r) => r.label);

/**
 * 要顯示進度的成就：{ n, total }；其他回傳 null。給成就面板（ACH3 的 registerProgress）用。
 * @param {Content} content @param {any} raw ext.feats @param {string} id
 */
export function featProgress(content, raw, id) {
  const data = loadFeats(raw);
  if (id === 'countdown') return countdownProgress(content.feats?.countdown, data.best);
  /** @param {string[]} all @param {string[]} have */
  const count = (all, have) => ({ n: all.filter((x) => have.includes(x)).length, total: all.length });
  if (id === 'cluster-tour') return count(clusterTips(content), data.tips);
  if (id === 'services-all') return count(serviceIds(content), data.svc);
  return null;
}

/** 有進度可以顯示的成就 id。 */
export const PROGRESS_IDS = /** @type {const} */ (['countdown', 'cluster-tour', 'services-all']);

/** 收集了幾種（ext.stalls.collected 的一組）。 @param {any} stalls @param {string} key */
export function collectedCount(stalls, key) {
  const list = stalls?.collected?.[key];
  return Array.isArray(list) ? new Set(list.filter((n) => Number.isInteger(n) && n >= 0)).size : 0;
}

/** 影響與根因：flow 裡這幾間房間給的證據卡。 @param {Content} content @param {string[]} rooms */
export function roomCards(content, rooms) {
  return new Set((content.flow ?? []).filter((/** @type {any} */ e) => rooms.includes(e.room)).flatMap((/** @type {any} */ e) => e.cards ?? []));
}

/** @typedef {Partial<NonNullable<Content['feats']>>} FeatsConfig */

/** @param {Content} content @param {Parameters<typeof savedUnlocks>[1]} s @param {Record<string, any>} ext @param {FeatsConfig} cfg @param {string[]} out */
function addCollectibleUnlocks(content, s, ext, cfg, out) {
  const feats = loadFeats(ext.feats);
  // 收集：{ prize: 獎池 } 是獎池的全部種類（扭蛋、抽籤，Task FX15，種數從 content.prizes 算）；{ key, total } 是舊的 toy.collect
  const prizes = savedPrizes(content, ext.stalls);
  for (const [id, c] of Object.entries(cfg.collect ?? {})) {
    const rule = /** @type {any} */ (c);
    if (typeof rule.prize === 'string') {
      const all = poolItems(content.prizes?.[rule.prize]).map((it) => it.id);
      if (all.length && all.every((x) => (prizes[rule.prize] ?? []).includes(x))) out.push(id);
    } else if (collectedCount(ext.stalls, rule.key) >= rule.total) out.push(id);
  }
  // 彩蛋：路由快取的兩個、後巷八個、平台資料庫的叉子
  const eggs = foundIds(content, loadEggs(ext.eggs), s.inspected);
  for (const [id, list] of Object.entries(cfg.eggs ?? {})) {
    if (/** @type {string[]} */ (list).every((egg) => eggs.has(egg))) out.push(id);
  }
  // 小玩具說到某一句（紙箱的貓還要找到巷口的貓）
  for (const [id, toy] of Object.entries(cfg.toys ?? {})) {
    if (feats.flags.includes(id) && (!(/** @type {any} */ (toy).egg) || eggs.has(/** @type {any} */ (toy).egg))) out.push(id);
  }
}

/** @param {Content} content @param {Parameters<typeof savedUnlocks>[1]} s @param {Record<string, any>} ext @param {FeatsConfig} cfg @param {string[]} out */
function addChapterUnlocks(content, s, ext, cfg, out) {
  // 影響與根因
  const causes = content.causes;
  if (causes) {
    const placed = cleanPlaced(causes, ext.causes?.placed, s.cards);
    if (allLit(causes, placed)) {
      if (ext.causes?.wrong === 0) out.push('causes-perfect');
      const october = roomCards(content, cfg.octoberRooms ?? []);
      if (Object.values(placed).every((card) => october.has(card))) out.push('causes-october');
    }
  }
  // 換你防守：第一次就是唯一全擋的組合；蓋過 12/8 那天的三道。進度照 game/defense-progress.js 讀（跟防守房間、成就同一套，CQ-B2）
  const defense = content.defense;
  const tried = readDefense(defense, ext[DEFENSE_EXT]).tried;
  if (defense && tried.length) {
    if (Array.isArray(defense.best) && tried[0] === comboKey(defense, defense.best)) out.push('defend-first');
    const day = content.event1208?.built;
    if (Array.isArray(day) && tried.includes(comboKey(defense, day))) out.push('defend-1208');
  }
}

/**
 * 看存檔就知道該解開的（可以事後補發）。
 * @param {Content} content
 * @param {{ inspected: Set<string>, cards: Iterable<string>, ext: Record<string, any> }} s
 * @returns {string[]}
 */
export function savedUnlocks(content, s) {
  const cfg = /** @type {FeatsConfig} */ (content.feats ?? {});
  const ext = s.ext ?? {};
  /** @type {string[]} */
  const out = [];
  addCollectibleUnlocks(content, s, ext, cfg, out);
  addChapterUnlocks(content, s, ext, cfg, out);
  // 祭典的攤位都玩過
  const stalls = cfg.plazaStalls ?? [];
  if (stalls.length && stalls.every((/** @type {string} */ id) => s.inspected.has(inspectKey('plaza', id)))) out.push('plaza-stalls');
  // 有進度的三個
  for (const id of PROGRESS_IDS) {
    const p = featProgress(content, ext.feats, id);
    if (p && p.total > 0 && p.n >= p.total) out.push(id);
  }
  return out;
}

/**
 * 大廳的功課：離開大廳時，手上還沒有證據卡、導覽員與四塊告示、公用終端機都調查過。
 * @param {Content} content @param {Set<string>} inspected @param {number} cardCount
 */
export function homeworkDone(content, inspected, cardCount) {
  const hw = content.feats?.homework;
  if (!hw || cardCount > 0) return false;
  return hw.objects.every((/** @type {string} */ id) => inspected.has(inspectKey(hw.scene, id)));
}

/** 一場重播裡要邊玩邊記的。 @param {ReplayRun} rp ctx.game.replay */
export function newRun(rp) {
  return { rp, sensors: /** @type {number[]} */ ([]), downloading: false, left: false, done: false };
}

/**
 * 每一幀看一次重播（只在 playing 時）：城門的偵測器有沒有走到正前方、平台資料庫下載開始後有沒有離開圓台。
 * @param {ReturnType<typeof newRun>} run @param {[number, number]} pos 影子的位置 @param {number} radius 偵測器多近才算
 */
export function observeRun(run, pos, radius) {
  const st = run.rp.state;
  const def = st.def;
  if (st.kind === 'reach' && Array.isArray(def.sensors)) {
    def.sensors.forEach((/** @type {[number, number]} */ s, /** @type {number} */ i) => {
      if (!run.sensors.includes(i) && dist(pos, s) <= radius) run.sensors.push(i);
    });
  }
  if (st.kind === 'download' && def.zone) {
    if (st.progress > 0) run.downloading = true;
    if (run.downloading && !inRectInclusive(pos, def.zone)) run.left = true;
  }
  return run;
}

/**
 * 過關的那一場，解開哪幾個「這一場」的成就。
 * @param {string} room
 * @param {{ hint?: string | null, lostBefore?: number, caught?: number, sensorsHit?: number, sensorsTotal?: number, downloading?: boolean, left?: boolean }} info
 * @returns {string[]}
 */
export function wonUnlocks(room, info) {
  /** @type {string[]} */
  const out = [];
  if (room === 'services' && info.hint === null) out.push('services-nohint');
  if (room === 'proddb' && (info.lostBefore ?? 0) === 0) out.push('proddb-clean');
  if (room === 'octcluster' && (info.caught ?? 0) === 0) out.push('octo-unseen');
  if (room === 'octgate' && (info.sensorsTotal ?? 0) > 0 && info.sensorsHit === info.sensorsTotal) out.push('gate-wave');
  if (room === 'platformdb' && info.downloading && !info.left) out.push('pdb-still');
  return out;
}

// ── 接上遊戲 ──

const st = {
  /** @type {ReturnType<typeof newRun> | null} */
  run: null,
  /** 剛調查的小玩具（下一幀看它說到第幾句）。 @type {{ obj: any, id: string, line: number } | null} */
  toy: null,
  lastCheck: -Infinity,
};

/** @param {Ctx} ctx */
const load = (ctx) => loadFeats(ctx.featureData(FEATS_ID));
/** @param {Ctx} ctx @param {Partial<ReturnType<typeof loadFeats>>} patch */
function save(ctx, patch) {
  ctx.setFeatureData(FEATS_ID, { ...load(ctx), ...patch });
}

/** @param {Ctx} ctx @param {string[]} ids */
function unlockAll(ctx, ids) {
  for (const id of ids) unlock(ctx, id);
}

/** @param {Ctx} ctx */
function checkSaved(ctx) {
  const game = ctx.game;
  unlockAll(ctx, savedUnlocks(ctx.content, { inspected: game.inspected, cards: game.cards, ext: ctx.getSave().ext ?? {} }));
}

/** 這一場結束了：過關記成績、解開「這一場」的成就；失敗記一次。 @param {Ctx} ctx @param {ReturnType<typeof newRun>} run */
function settle(ctx, run) {
  if (run.done) return;
  const rp = run.rp;
  const state = rp.state;
  if (state.status === 'playing') return;
  run.done = true;
  const room = rp.room;
  const tips = room === 'cluster' && Array.isArray(state.revealed) ? union(load(ctx).tips, state.revealed) : null;
  if (tips) save(ctx, { tips });
  const data = load(ctx);
  if (state.status === 'lost') {
    save(ctx, { lost: { ...data.lost, [room]: (data.lost[room] ?? 0) + 1 } });
    return;
  }
  if (state.status !== 'won') return;
  const ms = (Number.isFinite(rp.wonAt) ? /** @type {number} */ (rp.wonAt) : performance.now()) - state.startedAt;
  const limits = ctx.content.feats?.countdown ?? {};
  if (room in limits) save(ctx, { best: recordBest(data.best, room, ms) });
  unlockAll(ctx, wonUnlocks(room, {
    hint: state.hint,
    lostBefore: data.lost[room] ?? 0,
    caught: state.caught ?? 0,
    sensorsHit: run.sensors.length,
    sensorsTotal: state.def.sensors?.length ?? 0,
    downloading: run.downloading,
    left: run.left,
  }));
  checkSaved(ctx); // 倒數這一關剛好湊滿
}

export default defineFeature({
  id: FEATS_ID,
  order: { before: ['replay'] }, // 只看不接手，排在 replay 前面才看得到重播中的調查

  /** @param {Ctx} ctx */
  onStart(ctx) {
    st.run = null;
    st.toy = null;
    st.lastCheck = -Infinity;
    if (!ctx.content.feats) return;
    checkSaved(ctx); // 舊存檔：看存檔就知道的先補發
  },

  /** 重播結束（過關後、失敗離開、按離開）：把那一場收尾。 @param {Ctx} ctx @param {{ reason: string }} info */
  onEnterScene(ctx, { reason }) {
    if (reason !== 'replay-end' || !st.run) return;
    settle(ctx, st.run);
    st.run = null;
  },

  /** 離開大廳時看功課做了沒；換場景時重播結束（沒有 replay-end）。 @param {Ctx} ctx @param {{ sceneId: string }} info */
  onLeaveScene(ctx, { sceneId }) {
    if (st.run) settle(ctx, st.run);
    st.run = null;
    st.toy = null;
    const hw = ctx.content.feats?.homework;
    const cards = /** @type {{ size?: number, length?: number }} */ (ctx.game.cards); // 測試的假 ctx 可能放 Set
    const count = typeof cards?.size === 'number' ? cards.size : (cards?.length ?? 0);
    if (hw && sceneId === hw.scene && homeworkDone(ctx.content, ctx.game.inspected, count)) unlock(ctx, 'lobby-homework');
  },

  /** 只看不接手：重播中打過的服務、會照順序說的小玩具。 @param {Ctx} ctx @param {SceneObject} obj */
  onInteract(ctx, obj) {
    const cfg = ctx.content.feats;
    if (!cfg || !obj) return false;
    const rp = ctx.game.replay;
    if (rp) {
      if (rp.room === 'services' && obj.act && typeof obj.id === 'string') {
        const data = load(ctx);
        const svc = union(data.svc, [obj.id]);
        if (svc) save(ctx, { svc });
      }
      return false;
    }
    for (const [id, toy] of Object.entries(cfg.toys ?? {})) {
      const spec = /** @type {any} */ (toy);
      if (ctx.game.sceneId === spec.scene && obj.id === spec.object) st.toy = { obj, id, line: spec.line };
    }
    return false;
  },

  /** 拿到新證據卡的那一下：內部管理服務的 root 金鑰，便條（主管的椅子）已經先找到了。 @param {Ctx} ctx @param {{ fresh: string[] }} info */
  onCards(ctx, { fresh }) {
    for (const [id, spec] of Object.entries(ctx.content.feats?.cards ?? {})) {
      const c = /** @type {any} */ (spec);
      if (!fresh.includes(c.card)) continue;
      const eggs = foundIds(ctx.content, loadEggs(ctx.featureData('eggs')), ctx.game.inspected);
      if (eggs.has(c.egg)) unlock(ctx, id);
    }
  },

  /** @param {Ctx} ctx @param {{ now: number }} info */
  tick(ctx, { now }) {
    const cfg = ctx.content.feats;
    if (!cfg) return;
    const rp = ctx.game.replay;
    if (rp && st.run?.rp !== rp) {
      if (st.run) settle(ctx, st.run);
      st.run = newRun(rp);
    }
    if (st.run && rp === st.run.rp) {
      if (rp.state.status === 'playing') {
        observeRun(st.run, ctx.game.player.pos, cfg.sensorRadius ?? 32);
        if (rp.room === 'cluster' && Array.isArray(rp.state.revealed)) {
          const tips = union(load(ctx).tips, rp.state.revealed);
          if (tips) save(ctx, { tips });
        }
      } else {
        settle(ctx, st.run);
      }
    }
    if (st.toy && st.toy.obj.cycleAt === st.toy.line) {
      const flags = union(load(ctx).flags, [st.toy.id]);
      if (flags) save(ctx, { flags });
      st.toy = null;
      st.lastCheck = -Infinity;
    }
    if (now - st.lastCheck < CHECK_MS) return;
    st.lastCheck = now;
    checkSaved(ctx);
  },

  /** 測試用：pixelRpg.state.feats。 @param {Ctx} ctx @param {Snapshot} snap */
  snapshot(ctx, snap) {
    const run = st.run;
    return {
      ...snap,
      feats: {
        ...load(ctx),
        run: run ? { room: run.rp.room, sensors: [...run.sensors], downloading: run.downloading, left: run.left, caught: run.rp.state.caught ?? 0 } : null,
      },
    };
  },
});
