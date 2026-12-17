// @ts-check
// 重播的小遊戲（純邏輯，不碰畫面）：玩家操控攻擊者的影子，做原版那一步的事，改成一個人做得完的數值。
// 每種玩法都是同一組介面：createReplay → replayAct（調查某個物件）→ replayTick（每一幀，給影子的位置）。
// 回傳的事件只帶 i18n 鍵名，由畫面翻譯：
//   { type: 'float', at: [x, y], key, vars? }  物件上方浮起一句話
//   { type: 'toast', key, vars? }              畫面上方的提示
//   { type: 'hit', id }                        打到／翻到某個物件（畫面晃一下）
//   { type: 'scanWarn', zones, banner? }       掃描預告（地板閃紅、倒數）
//   { type: 'scanFire', zones, caught }        掃描發動
//   { type: 'respawn', pos }                   被掃到，影子回到入口
//   { type: 'phase', phase }                   換階段（九區域叢集：讀取 → 連線）
//   { type: 'won' } / { type: 'lost', reason } 結束
/** @import { ReplayDef, ReplayEvent, ReplayScan, ReplayState, SceneObject } from '../../../../../types/ctx' */
import { inRectInclusive, seededRng } from '../../../engine/geom.js';

export const HIT_COOLDOWN_MS = 250;

/** @typedef {[number, number]} Vec */
/** @typedef {[number, number, number, number]} Rect */

// 種子亂數搬到 geom.js 了；這裡轉出去，測試與舊的呼叫端照舊從 replay.js 拿。
export { seededRng };

/** @typedef {NonNullable<ReplayDef['floats']>} Floats */
/** 抽獎（lottery）玩法：createReplay 會寫好 winAt、aliveAt。 @typedef {ReplayState & { winAt: number, aliveAt: number[] }} LotteryState */
/** 九區域叢集（octo）玩法：createReplay 會寫好 counter、milestones。 @typedef {ReplayState & { counter: number, milestones: number }} OctoState */

/** 浮字的鍵。每種玩法用到的 floats 內容裡都有寫，玩法的函式裡當成一定有。 @param {ReplayDef} def */
const floatsOf = (def) => /** @type {Floats} */ (def.floats);

/** @param {() => number} rng @param {number} lo @param {number} hi 含兩端 */
function randInt(rng, lo, hi) {
  return lo + Math.floor(rng() * (hi - lo + 1));
}

/** @template T @param {T[]} list @param {() => number} rng @returns {T[]} */
function shuffled(list, rng) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** 點到長方形的距離（在裡面是 0）。 @param {Vec} p @param {Rect} r */
export function distToRect([x, y], [left, top, w, h]) {
  const dx = Math.max(left - x, 0, x - (left + w));
  const dy = Math.max(top - y, 0, y - (top + h));
  return Math.hypot(dx, dy);
}

/**
 * @param {ReplayDef} def 場景的 replay 設定（content/rooms/<場景>/scene.json）
 * @param {{ now: number, rng?: () => number }} opts
 * @returns {ReplayState}
 */
export function createReplay(def, { now, rng = Math.random }) {
  const objects = (def.objects ?? []).map((/** @type {SceneObject} */ obj) => ({ ...obj, act: true }));
  if (def.shuffle) {
    // 每一次重播，物件的位置重新排（原版每場也會重排）。
    const spots = shuffled(objects.map((/** @type {SceneObject} */ obj) => [obj.x, obj.y]), rng);
    objects.forEach((/** @type {SceneObject} */ obj, i) => { [obj.x, obj.y] = spots[i]; });
  }
  /** @type {ReplayState} */
  const state = {
    kind: def.kind,
    def,
    rng,
    status: 'playing',
    startedAt: now,
    deadline: def.timeLimit ? now + def.timeLimit * 1000 : null,
    objects,
    hitUntil: 0,
    hint: null,
    progress: 0,
    scans: [],
    waveIndex: -1,
    lastWave: null,
    phase: def.kind === 'octo' ? 'read' : null,
    phaseAt: now,
    lastTick: now,
  };
  for (const obj of objects) {
    if (Number.isFinite(obj.hp)) obj.maxHp = obj.hp;
  }
  if (def.kind === 'lottery') {
    const [lo, hi] = def.winAt ?? [7, 9];
    const winAt = Math.min(objects.length, randInt(rng, lo, hi));
    state.winAt = winAt;
    state.aliveAt = (def.aliveAt ?? []).map((/** @type {number} */ f) => Math.max(1, Math.floor(winAt * f)));
  }
  if (def.kind === 'octo') {
    state.counter = 0;
    state.milestones = 0;
  }
  return state;
}

/** @param {ReplayState} state @param {string} id */
function replayObject(state, id) {
  return state.objects.find((/** @type {SceneObject} */ obj) => obj.id === id) ?? null;
}

/**
 * 記下物件第一次被擊中的時間（寶箱從這一刻開始播打開的動畫，見 replay/draw.js 的 chestLook）。再擊中不覆蓋。
 * @param {ReplayState} state @param {string} id @param {number} now
 * @returns {SceneObject | null} 被擊中的物件（找不到回傳 null）
 */
export function markHit(state, id, now) {
  const obj = replayObject(state, id);
  if (obj && !Number.isFinite(obj.hitAt)) obj.hitAt = now;
  return obj;
}

/**
 * 重播的時鐘整個往後推 ms 毫秒：上一幀、期限（有的話）、開始、階段與每一筆掃描的發動時間。
 * @param {ReplayState} state @param {number} ms
 */
export function shiftReplay(state, ms) {
  state.lastTick += ms;
  if (state.deadline !== null) state.deadline += ms;
  state.startedAt += ms;
  state.phaseAt += ms;
  for (const scan of state.scans) scan.fireAt += ms;
}

/**
 * 暫停中的一幀（對話、面板開著）：上一幀到 now 之間的時間不算進重播，倒數與掃描都不會偷跑。
 * @param {ReplayState} state @param {number} now
 */
export function pauseReplay(state, now) {
  shiftReplay(state, now - state.lastTick);
}

/** 剩幾秒（沒有時間限制回傳 null）。 @param {ReplayState} state @param {number} now */
export function timeLeft(state, now) {
  if (state.deadline === null) return null;
  return Math.max(0, Math.ceil((state.deadline - now) / 1000));
}

/** @param {ReplayState} state @param {ReplayEvent[]} events */
function win(state, events) {
  state.status = 'won';
  events.push({ type: 'won' });
  return events;
}

/** @param {ReplayState} state @param {ReplayEvent[]} events @param {string} reason */
function lose(state, events, reason) {
  state.status = 'lost';
  events.push({ type: 'lost', reason });
  return events;
}

/** @param {SceneObject} obj @param {string | undefined} key 內容的 floats 裡的鍵（每種玩法用到的都有寫） @param {Record<string, string | number>} [vars] @returns {ReplayEvent} */
function float(obj, key, vars) {
  return { type: 'float', at: [obj.x, obj.y], key, ...(vars && { vars }) };
}

/**
 * 調查（打、試、翻）一個重播物件。
 * @param {ReplayState} state @param {string} id @param {number} now
 * @returns {ReplayEvent[]} events
 */
export function replayAct(state, id, now) {
  /** @type {ReplayEvent[]} */
  const events = [];
  if (state.status !== 'playing') return events;
  const obj = replayObject(state, id);
  if (!obj) return events;
  switch (state.kind) {
    case 'hp': return actHp(state, obj, now, events);
    case 'lottery': return actLottery(/** @type {LotteryState} */ (state), obj, now, events);
    case 'search': return actSearch(state, obj, now, events);
    case 'reach': return obj.target ? win(state, events) : events;
    case 'octo': return actOcto(/** @type {OctoState} */ (state), obj, now, events);
    default: return events;
  }
}

// ── 打服務的血條（使用者的服務）──
/** @param {ReplayState} state @param {SceneObject} obj @param {number} now @param {ReplayEvent[]} events */
function actHp(state, obj, now, events) {
  if (now < state.hitUntil) return events;
  state.hitUntil = now + HIT_COOLDOWN_MS;
  if (obj.immune) {
    events.push(float(obj, floatsOf(state.def).immune));
    return events;
  }
  if (obj.cleared) {
    events.push(float(obj, floatsOf(state.def).noexec));
    return events;
  }
  obj.hp = /** @type {number} */ (obj.hp) - 1; // hp 玩法的物件都有 hp
  events.push({ type: 'hit', id: obj.id });
  if (obj.hp > 0) return events;
  obj.cleared = true;
  if (obj.target) return win(state, events);
  state.progress += 1; // 打開了但沒用的服務
  events.push(float(obj, floatsOf(state.def).noexec));
  if (state.progress >= (state.def.hintAfter ?? 2)) giveHint(state, events);
  return events;
}

/** @param {ReplayState} state @param {ReplayEvent[]} events */
function giveHint(state, events) {
  if (state.hint) return;
  const target = state.objects.find((/** @type {SceneObject} */ obj) => obj.target);
  if (!target) return;
  state.hint = target.id;
  events.push({ type: 'toast', key: state.def.hintToast });
}

// ── 一把一把試金鑰（路由快取）──
/** @param {LotteryState} state @param {SceneObject} obj @param {number} now @param {ReplayEvent[]} events */
function actLottery(state, obj, now, events) {
  if (obj.tested) {
    events.push(float(obj, floatsOf(state.def).again));
    return events;
  }
  if (now < state.hitUntil) {
    // 一次只能試一把：上一把還在試
    if (now >= (state.busyFloatUntil ?? 0)) {
      state.busyFloatUntil = now + 600;
      events.push(float(obj, floatsOf(state.def).busy));
    }
    return events;
  }
  state.hitUntil = now + (state.def.cooldownMs ?? 600);
  obj.tested = true;
  state.progress += 1;
  events.push({ type: 'hit', id: obj.id });
  if (state.progress >= state.winAt) {
    obj.result = 'win';
    return win(state, events);
  }
  if (state.aliveAt.includes(state.progress)) {
    obj.result = 'alive';
    events.push(float(obj, floatsOf(state.def).alive));
  } else {
    obj.result = 'dead';
    events.push(float(obj, floatsOf(state.def).dead));
  }
  return events;
}

// ── 翻找物件找有用的東西（內部管理服務、共享叢集）──
/** @param {ReplayState} state @param {SceneObject} obj @param {number} now @param {ReplayEvent[]} events */
function actSearch(state, obj, now, events) {
  if (now < state.hitUntil) return events;
  state.hitUntil = now + HIT_COOLDOWN_MS;
  if (state.def.filter) return actFilter(state, obj, events);
  const { clicks = 3, gate = 4 } = state.def;
  const floats = floatsOf(state.def);
  if (obj.target) {
    if (state.progress < gate) {
      events.push(float(obj, floats.locked));
      return events;
    }
    obj.searched = (obj.searched ?? 0) + 1;
    events.push({ type: 'hit', id: obj.id });
    if (obj.searched >= clicks) {
      obj.cleared = true;
      return win(state, events);
    }
    events.push(float(obj, floats.still));
    return events;
  }
  if (obj.done) {
    events.push(float(obj, floats.done));
    return events;
  }
  obj.searched = (obj.searched ?? 0) + 1;
  events.push({ type: 'hit', id: obj.id });
  if (obj.searched < clicks) {
    events.push(float(obj, floats.still));
    return events;
  }
  obj.done = true;
  state.progress += 1;
  events.push(float(obj, floats.useless));
  const shown = revealOne(state, obj);
  if (shown?.toast) events.push({ type: 'toast', key: shown.toast });
  if (state.progress === gate) giveHint(state, events);
  return events;
}

/**
 * 共享叢集（def.filter）：要找「連得到私有網路」又「有資料庫憑證」的服務（原版卡 c-cleanup 的兩個條件）。
 * 點第一下就看得出連不連得到私有網路（obj.net）：連不到的到此查完；連得到的再點到 clicks 下查憑證，
 * 只有目標兩個都有（過關），其餘標「沒有資料庫憑證」。沒有門檻、沒有提示，progress 是查過（點過第一下）幾個。
 * @param {ReplayState} state @param {SceneObject} obj @param {ReplayEvent[]} events
 */
function actFilter(state, obj, events) {
  const { clicks = 3 } = state.def;
  const floats = floatsOf(state.def);
  if (obj.done) {
    events.push(float(obj, floats.done));
    return events;
  }
  obj.searched = (obj.searched ?? 0) + 1;
  events.push({ type: 'hit', id: obj.id });
  if (obj.searched === 1) {
    obj.scanned = true;
    state.progress += 1;
    if (obj.net) {
      events.push(float(obj, floats.net));
      return events;
    }
  } else if (obj.searched < clicks) {
    events.push(float(obj, floats.still));
    return events;
  } else if (obj.target) {
    obj.cleared = true;
    return win(state, events);
  } else {
    obj.noCred = true;
  }
  obj.done = true;
  events.push(float(obj, obj.noCred ? floats.noCred : floats.useless));
  const shown = revealOne(state, obj);
  if (shown?.toast) events.push({ type: 'toast', key: shown.toast });
  return events;
}

/**
 * 查完一個沒用的物件之後，從 def.reveal 隨機抽一個名字換上（同一場不重複；抽完就不換）。
 * @param {ReplayState} state @param {SceneObject} obj
 * @returns {{ label: string, toast?: string } | null}
 */
export function revealOne(state, obj) {
  const pool = state.def.reveal;
  if (!Array.isArray(pool) || pool.length === 0) return null;
  const revealed = (state.revealed ??= []);
  const left = pool.filter((r) => !revealed.includes(r.label));
  if (!left.length) return null;
  const pick = left[Math.floor(state.rng() * left.length)];
  revealed.push(pick.label);
  // 用 clearedLabel＋cleared（而不是改 label）：畫面標籤（render.js lookOf）和動作列（hud.js labelOf，看 cleared 變了才重畫）都會換成新名字
  obj.clearedLabel = pick.label;
  obj.cleared = true;
  return pick;
}

// ── 九區域叢集：先讀取到 865，再躲掃描打通內網節點 ──
/** @param {OctoState} state @param {SceneObject} obj @param {number} now @param {ReplayEvent[]} events */
function actOcto(state, obj, now, events) {
  const def = state.def;
  if (obj.node) {
    if (state.phase !== 'connect') {
      events.push(float(obj, floatsOf(def).needs));
      return events;
    }
    if (nodeLocked(state)) {
      events.push(float(obj, floatsOf(def).wait)); // 先躲過一波掃描
      return events;
    }
    if (now < state.hitUntil) return events;
    state.hitUntil = now + HIT_COOLDOWN_MS;
    obj.hp = /** @type {number} */ (obj.hp) - 1; // 內網節點都有 hp
    events.push({ type: 'hit', id: obj.id });
    if (obj.hp <= 0) {
      obj.cleared = true;
      return win(state, events);
    }
    return events;
  }
  if (state.phase !== 'read') {
    events.push(float(obj, floatsOf(def).done));
    return events;
  }
  if ((obj.busyUntil ?? 0) > now) {
    events.push(float(obj, floatsOf(def).busy));
    return events;
  }
  obj.busyUntil = now + (def.regionCooldownMs ?? 1500);
  const [lo, hi] = def.readStep ?? [80, 120];
  const total = /** @type {number} */ (def.total); // octo 的 def 都有 total
  state.counter = Math.min(total, state.counter + randInt(state.rng, lo, hi));
  events.push({ type: 'hit', id: obj.id });
  const reads = /** @type {string[]} */ (floatsOf(def).reads);
  events.push(float(obj, reads[Math.floor(state.rng() * reads.length)]));
  const milestones = def.milestones ?? [];
  while (state.milestones < milestones.length && state.counter >= milestones[state.milestones].at * total) {
    events.push({ type: 'toast', key: milestones[state.milestones].toast });
    state.milestones += 1;
  }
  if (state.counter >= total) {
    state.phase = 'connect';
    state.phaseAt = now;
    state.waveIndex = -1;
    state.hint = nodeLocked(state) ? null : state.objects.find((/** @type {SceneObject} */ o) => o.node)?.id ?? null;
    events.push({ type: 'phase', phase: 'connect' }, { type: 'toast', key: def.connectToast });
  }
  return events;
}

/**
 * 九區域叢集的連線階段：還沒躲過 def.nodeAfterWaves 波掃描，內網節點打不動（讓玩家感覺到管理員在掃）。
 * @param {ReplayState} state
 */
export function nodeLocked(state) {
  return state.kind === 'octo' && state.phase === 'connect' && (state.dodged ?? 0) < (state.def.nodeAfterWaves ?? 0);
}

/**
 * 掃描的區域怎麼挑（單人版要公平）：一定留一塊影子在預告時間內走得到的安全區，其餘隨機挑。
 * @param {{ id: string, rect: Rect }[]} zones
 * @param {number | 'all'} count
 * @param {Vec} pos 影子的位置
 * @param {number} reachPx 預告時間內走得到的距離
 * @param {() => number} rng
 * @param {string[] | null} [previous] 上一波挑的區域（避免連續兩波一模一樣）
 * @returns {string[]}
 */
export function pickScanZones(zones, count, pos, reachPx, rng, previous = null) {
  if (count === 'all') return zones.map((zone) => zone.id);
  const near = zones.filter((zone) => distToRect(pos, zone.rect) <= reachPx);
  const pool = near.length ? near : [...zones].sort((a, b) => distToRect(pos, a.rect) - distToRect(pos, b.rect)).slice(0, 1);
  const safe = pool[Math.floor(rng() * pool.length)];
  const rest = shuffled(zones.filter((zone) => zone !== safe), rng);
  const n = Math.max(0, Math.min(count, zones.length - 1));
  let picked = rest.slice(0, n).map((zone) => zone.id);
  if (previous && picked.length && picked.length < rest.length
    && picked.length === previous.length && picked.every((id) => previous.includes(id))) {
    picked = [...picked.slice(0, -1), rest[n].id];
  }
  return picked;
}

/** 影子在哪一塊掃描區（不在任何一塊回傳 null）。 @param {Pick<ReplayDef, 'zones'>} def @param {Vec} pos */
export function zoneAt(def, pos) {
  return (def.zones ?? []).find((zone) => inRectInclusive(pos, zone.rect))?.id ?? null;
}

/** @param {ReplayState} state @param {number} now @param {Vec} pos @param {number} t0 @param {ReplayEvent[]} events @param {number} speed */
function warnScanWaves(state, now, pos, t0, events, speed) {
  const def = state.def;
  const waves = def.waves ?? [];
  while (state.waveIndex + 1 < waves.length && now >= t0 + waves[state.waveIndex + 1].at * 1000) {
    state.waveIndex += 1;
    const wave = waves[state.waveIndex];
    const delay = wave.delay ?? 2000;
    const busy = new Set(state.scans.map((/** @type {ReplayScan} */ scan) => scan.zone));
    const zoneDefs = /** @type {NonNullable<ReplayDef['zones']>} */ (def.zones); // 有掃描（waves）的玩法都有 zones
    const free = zoneDefs.filter((zone) => !busy.has(zone.id));
    // 一掃到就失敗的玩法，留 0.5 秒給判斷與起步，再留 0.1 秒跨過安全區邊界。
    const travelMs = state.kind === 'scan' ? Math.max(0, delay - 600) : delay * 0.8;
    const reachPx = speed * travelMs / 1000;
    const zones = wave.zones === 'all'
      ? zoneDefs.map((zone) => zone.id)
      : pickScanZones(free, wave.zones, pos, reachPx, state.rng, state.lastWave);
    if (wave.zones === 'all') state.scans = [];
    state.lastWave = zones;
    const fireAt = now + delay;
    for (const zone of zones) state.scans.push({ zone, fireAt, final: wave.zones === 'all' });
    events.push({ type: 'scanWarn', zones, ...(wave.banner && { banner: wave.banner }) });
  }
}

/**
 * 掃描的進度：時間到了就預告下一波，預告的時間到了就發動。
 * @param {ReplayState} state @param {number} now @param {Vec} pos @param {number} t0 這段掃描的起點
 * @param {ReplayEvent[]} events
 * @param {number} speed 影子的速度（世界像素／秒）
 */
function tickScans(state, now, pos, t0, events, speed) {
  warnScanWaves(state, now, pos, t0, events, speed);
  /** @type {string[] | undefined} */
  let zones;
  let final = false;
  let pending = 0;
  const scans = state.scans;
  // 保留預告順序。有些波次的延遲較短，會比更早預告的掃描先發動。
  for (let i = 0; i < scans.length; i++) {
    const scan = scans[i];
    if (scan.fireAt <= now) {
      (zones ??= []).push(scan.zone);
      final ||= scan.final;
    } else {
      if (pending !== i) scans[pending] = scan;
      pending++;
    }
  }
  if (!zones) return;
  scans.length = pending;
  const def = state.def;
  const here = zoneAt(def, pos);
  const caught = here !== null && zones.includes(here);
  events.push({ type: 'scanFire', zones, caught });
  if (final) {
    // 全區掃描：躲不掉了，這一段到此結束（原版就是這樣演的）。
    win(state, events);
    return;
  }
  if (!caught) {
    const locked = nodeLocked(state);
    state.dodged = (state.dodged ?? 0) + 1; // 躲過幾波
    if (locked && !nodeLocked(state)) {
      state.hint = state.objects.find((/** @type {SceneObject} */ o) => o.node)?.id ?? null;
      if (def.unlockToast) events.push({ type: 'toast', key: def.unlockToast });
    }
    return;
  }
  state.caught = (state.caught ?? 0) + 1; // 被掃到幾次（成就 octo-unseen）
  if (def.onCaught === 'respawn') {
    events.push({ type: 'respawn', pos: [...def.spawn] }, { type: 'toast', key: floatsOf(def).caught });
  } else {
    lose(state, events, 'caught');
  }
}

/**
 * 下載：在下載區裡的時間累計成進度。回傳下載完了沒。download 玩法的 def 都有 zone 與 seconds。
 * 跨過期限的那一段（crossing）要上一次與這一次都在區內才算：中間沒有更新，只有兩頭都在才知道真的待在裡面。
 * @param {ReplayState} state @param {Vec} pos @param {number} dt 毫秒，已經只算到期限為止 @param {boolean} crossing
 */
function tickDownload(state, pos, dt, crossing) {
  const inside = inRectInclusive(pos, /** @type {Rect} */ (state.def.zone));
  const wasInside = state.inZone ?? false;
  state.inZone = inside;
  if (!inside || (crossing && !wasInside)) return false;
  state.progress = Math.min(1, state.progress + dt / (/** @type {number} */ (state.def.seconds) * 1000));
  return state.progress >= 1;
}

/**
 * 每一幀：時間限制、掃描、下載。
 * @param {ReplayState} state @param {number} now @param {Vec} pos 影子的位置
 * @param {{ speed?: number }} [opts]
 * @returns {ReplayEvent[]} events
 */
export function replayTick(state, now, pos, opts = {}) {
  /** @type {ReplayEvent[]} */
  const events = [];
  if (state.status !== 'playing') return events;
  const speed = opts.speed ?? 112;
  const crossing = state.deadline !== null && now > state.deadline && state.lastTick < state.deadline;
  // 跨過期限的那一段只算到期限為止
  const dt = Math.max(0, Math.min(now, state.deadline ?? now) - state.lastTick);
  state.lastTick = now;
  if (state.kind === 'scan') tickScans(state, now, pos, state.startedAt, events, speed);
  if (state.kind === 'octo' && state.phase === 'connect') tickScans(state, now, pos, state.phaseAt, events, speed);
  if (state.kind === 'download' && tickDownload(state, pos, dt, crossing)) return win(state, events);
  if (state.kind === 'hp' && !state.hint && state.def.hintAfterMs && now - state.startedAt >= state.def.hintAfterMs) {
    giveHint(state, events);
  }
  if (state.status === 'playing' && state.deadline !== null && now >= state.deadline) lose(state, events, 'time');
  return events;
}

/** @typedef {{ key: string, vars: Record<string, string | number> }} ReplayGoal */
const HP_FIELDS = ['hp', 'max'];
const TOTAL_FIELDS = ['n', 'total'];
const GATE_FIELDS = ['n', 'gate'];
const DOWNLOAD_FIELDS = ['p', 'env', 'accounts'];
const SCAN_FIELDS = ['s'];
const NO_FIELDS = /** @type {string[]} */ ([]);

/** @type {WeakMap<ReplayState, { fields: string[], a: number, b: number, c: number, goal: ReplayGoal }>} */
const goals = new WeakMap();

/** 比對畫面上實際用到的整數，只有改變的下載數字才重新加分隔符。
 * @param {ReplayState} state @param {string} key @param {string[]} fields
 * @param {number} [a] @param {number} [b] @param {number} [c]
 */
function goalValues(state, key, fields, a = 0, b = 0, c = 0) {
  const previous = goals.get(state);
  if (previous?.fields === fields && previous.goal.key === key && previous.a === a && previous.b === b && previous.c === c) return previous.goal;
  /** @type {ReplayGoal['vars']} */
  const vars = {};
  if (fields === DOWNLOAD_FIELDS) {
    vars.p = a;
    vars.env = previous?.b === b ? previous.goal.vars.env : b.toLocaleString('en-US');
    vars.accounts = previous?.c === c ? previous.goal.vars.accounts : c.toLocaleString('en-US');
  } else {
    if (fields.length) vars[fields[0]] = a;
    if (fields.length > 1) vars[fields[1]] = b;
  }
  const goal = { key, vars };
  goals.set(state, { fields, a, b, c, goal });
  return goal;
}

/** @param {ReplayState} state @returns {ReturnType<typeof replayGoal>} */
function octoGoal(state) {
  const def = state.def;
  const octo = /** @type {OctoState} */ (state);
  if (state.phase === 'read') return goalValues(state, def.goal, TOTAL_FIELDS, octo.counter, def.total);
  if (nodeLocked(state) && def.goalWait) return goalValues(state, def.goalWait, NO_FIELDS);
  const node = state.objects.find((/** @type {SceneObject} */ obj) => obj.node);
  return goalValues(state, /** @type {string} */ (def.goal2), HP_FIELDS, node?.hp ?? 0, node?.maxHp ?? 0);
}

/**
 * HUD 要顯示的進度（鍵名＋數字），畫面自己翻譯。
 * @param {ReplayState} state @param {number} now
 * @returns {ReplayGoal} 進度相同時重用，呼叫端不修改回傳值。
 */
export function replayGoal(state, now) {
  const def = state.def;
  switch (state.kind) {
    case 'hp': {
      const target = state.objects.find((/** @type {SceneObject} */ obj) => obj.target);
      return goalValues(state, def.goal, HP_FIELDS, target?.hp ?? 0, target?.maxHp ?? 0);
    }
    case 'lottery': return goalValues(state, def.goal, TOTAL_FIELDS, state.progress, state.objects.length);
    case 'search':
      if (def.filter) return goalValues(state, def.goal, TOTAL_FIELDS, state.progress, state.objects.length);
      return goalValues(state, def.goal, GATE_FIELDS, Math.min(state.progress, /** @type {number} */ (def.gate)), def.gate);
    case 'octo': {
      return octoGoal(state);
    }
    case 'download': {
      const [env, accounts] = /** @type {number[]} */ (def.counts);
      const p = state.progress;
      // 累加的浮點誤差不要讓 50% 變成 49%。
      return goalValues(state, def.goal, DOWNLOAD_FIELDS, Math.floor(100 * p + 1e-6),
        Math.floor(env * p + 1e-6), Math.floor(accounts * p + 1e-6));
    }
    case 'scan': {
      const end = state.startedAt + ((def.waves?.at(-1)?.at ?? 0) * 1000) + (def.waves?.at(-1)?.delay ?? 0);
      return goalValues(state, def.goal, SCAN_FIELDS, Math.max(0, Math.ceil((end - now) / 1000)));
    }
    default: return goalValues(state, def.goal, NO_FIELDS);
  }
}
