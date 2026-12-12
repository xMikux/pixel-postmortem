// @ts-check
/** @import { Content, Ctx } from '../../../../types/ctx' */
import { defineFeature } from '../registry.js';
import { DRAGON_KIND, KINDS, playerKind, roomSolved } from '../progress.js';
import { el } from '../../engine/dom.js';
import { KEY_DIRS } from '../../engine/input.js';
import { unlockedOf } from './achievements.js';
import { foundIds, loadState } from '../eggs.js';
import { FEATS_ID, loadFeats } from './feats.js';

/** @typedef {NonNullable<Content['analytics']>} Config */
/** @typedef {Record<string, unknown>} Fields */
/** @typedef {Window & typeof globalThis & { sa_event?: (name: string, data: Record<string, string | boolean>) => unknown }} Browser */

const ID = 'analytics';
/** @type {WeakSet<Ctx>} */
const optedOut = new WeakSet();

/** 玩家在設定裡關掉匿名統計了沒（設定開關按下去就生效）。 @param {Ctx} ctx */
export function analyticsOptedOut(ctx) {
  return optedOut.has(ctx) || ctx.featureData(ID)?.enabled === false;
}

/** @param {Pick<Location, 'hostname' | 'protocol' | 'search'>} location @param {boolean} webdriver @param {boolean} [enabled] */
export function trackingAllowed(location, webdriver, enabled = true) {
  const { hostname, protocol, search } = location;
  if (!enabled || webdriver || (protocol !== 'https:' && protocol !== 'http:')) return false;
  const host = hostname.replace(/\.$/, '');
  if (host === 'localhost' || host.endsWith('.localhost') || /^127(?:\.\d+){3}$/.test(host) || host === '[::1]') return false;
  const params = new URLSearchParams(search);
  return params.get('track') !== '0' && !['mute', 'test', 'edit'].some((key) => params.get(key) === '1');
}

/** @param {Ctx} ctx */
function savePreference(ctx) {
  const disabled = optedOut.has(ctx);
  if ((ctx.featureData(ID)?.enabled === false) !== disabled) {
    ctx.setFeatureData(ID, disabled ? { enabled: false } : undefined);
  }
}

/** @param {Ctx} ctx */
function settingsSection(ctx) {
  const section = el('section', 'menu-section');
  const heading = el('p', 'menu-heading', ctx.t('analytics.label'));
  const button = el('button', 'fx-btn');
  button.type = 'button';
  button.setAttribute('role', 'switch');
  button.setAttribute('aria-label', ctx.t('analytics.label'));
  button.setAttribute('aria-describedby', 'analytics-note');
  const note = el('p', 'menu-note', ctx.t('analytics.note'));
  note.id = 'analytics-note';
  function render() {
    const on = !optedOut.has(ctx);
    button.setAttribute('aria-checked', String(on));
    button.textContent = ctx.t(on ? 'display.on' : 'display.off');
  }
  button.addEventListener('click', () => {
    if (optedOut.has(ctx)) optedOut.delete(ctx);
    else optedOut.add(ctx);
    savePreference(ctx);
    render();
  });
  section.append(heading, button, note);
  render();
  return section;
}

/** @param {Content} content */
function contentIds(content) {
  const { devroom, eggs, prizes } = content;
  const exhibits = devroom?.extras ?? [];
  const mainLies = (content.lies?.items ?? []).filter(({ kind }) => kind === 'lie');
  const devroomLies = devroom?.lies?.items ?? [];
  const prizeIds = (/** @type {string} */ pool) => (prizes?.[pool]?.items ?? []).map(({ id }) => id);
  return {
    kind: new Set(KINDS),
    flowRoom: new Set(content.flow.map(({ room }) => room)),
    replayRoom: new Set(Object.entries(content.scenes).filter(([, scene]) => scene.replay).map(([id]) => id)),
    achievement: new Set(content.achievements?.map(({ id }) => id)),
    egg: new Set(eggs?.list.map(({ id }) => id)),
    lie: new Set([...mainLies, ...devroomLies].map(({ id }) => id)),
    track: new Set(devroom?.jukebox?.groups.flatMap(({ tracks }) => tracks.map(({ id }) => id))),
    card: new Set(Object.keys(content.cards)),
    gacha: new Set(['jammed', ...prizeIds('gacha')]),
    omikuji: new Set(prizeIds('omikuji')),
    outfit: new Set(['default', ...exhibits.filter(({ kind }) => kind === 'wardrobe').map(({ id }) => id)]),
    hat: new Set(eggs?.items.map(({ id }) => id)),
  };
}

/** @param {unknown} raw @returns {raw is number} */
function isCount(raw) {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0;
}

/** @param {Config['collectionBuckets']} buckets @param {number} total @param {unknown} raw */
function collectionBucket(buckets, total, raw) {
  if (!isCount(raw)) return;
  if (raw === 0) return '0';
  if (total > 0) return buckets.findLast(([min]) => raw * 100 >= min * total)?.[1];
}

/** @param {Config} config @param {ReturnType<typeof contentIds>} ids @param {string[]} measures */
function createPayloadBuilder(config, ids, measures) {
  /** @type {Map<string, (raw: unknown, fields: Fields) => string | boolean | undefined>} */
  const convert = new Map();
  for (const [name, values] of Object.entries(ids)) {
    convert.set(name, (raw) => typeof raw === 'string' && /** @type {Set<string>} */ (values).has(raw) ? raw : undefined);
  }
  for (const [name, bucket] of Object.entries(config.buckets)) {
    convert.set(name, (raw) => {
      if (isCount(raw)) return bucket.findLast(([min]) => min <= raw)?.[1];
      if (raw === undefined && ['duration', 'load', 'fps'].includes(name)) return config.unmeasured;
    });
  }
  convert.set('achievements', (raw) => collectionBucket(config.collectionBuckets, ids.achievement.size, raw));
  convert.set('eggs', (raw) => collectionBucket(config.collectionBuckets, ids.egg.size, raw));
  convert.set('boolean', (raw) => typeof raw === 'boolean' ? raw : undefined);
  convert.set('setting', (raw) => typeof raw === 'string' && Object.hasOwn(config.settings, raw) ? raw : undefined);
  convert.set('settingValue', (raw, { setting }) => {
    if (typeof setting === 'string' && Object.hasOwn(config.settings, setting)
      && (typeof raw === 'boolean' || typeof raw === 'string') && config.settings[setting].includes(raw)) return raw;
  });
  convert.set('defenseCombo', (raw) => {
    if (Array.isArray(raw) && raw.length === 3 && new Set(raw).size === 3 && raw.every((id) => measures.includes(id))) {
      return [...raw].sort().join('-');
    }
  });

  /** @param {string} name @param {Fields} fields */
  return (name, fields) => {
    if (!Object.hasOwn(config.events, name)) return null;
    /** @type {Record<string, string | boolean>} */
    const payload = {};
    for (const [key, rule] of Object.entries(config.events[name])) {
      const raw = Object.hasOwn(fields, key) ? fields[key] : undefined;
      const optional = typeof rule === 'string' && rule.endsWith('?');
      if (optional && raw === undefined) continue;
      const value = typeof rule === 'string'
        ? convert.get(optional ? rule.slice(0, -1) : rule)?.(raw, fields)
        : (typeof raw === 'string' && rule.includes(raw) ? raw : undefined);
      if (value === undefined) return null;
      payload[key] = value;
    }
    return payload;
  };
}

/** @param {Browser} browser @param {Config} config @param {NonNullable<Ctx['track']>} emit */
function trackPerformance(browser, config, emit) {
  const { document, performance } = browser;
  /** @type {number | undefined} */
  let load;
  let end = 0;
  let frames = 0;
  let raf = 0;
  let sent = false;

  /** @param {number} [fps] */
  function finish(fps) {
    if (sent) return;
    sent = true;
    browser.cancelAnimationFrame(raf);
    document.removeEventListener('visibilitychange', onVisibility);
    emit('load_perf_measured', { load, fps });
  }

  function onVisibility() {
    if (document.visibilityState === 'hidden' && load !== undefined) finish();
  }

  /** @param {number} now */
  function frame(now) {
    if (now >= end) finish(Math.round(1000 * frames / config.fpsSampleMs));
    else {
      frames += 1;
      raf = browser.requestAnimationFrame(frame);
    }
  }

  document.addEventListener('visibilitychange', onVisibility);
  return {
    titleReady() {
      load ??= performance.now();
      onVisibility();
    },
    start() {
      if (sent || end) return;
      end = performance.now() + config.fpsSampleMs;
      raf = browser.requestAnimationFrame(frame);
    },
  };
}

/** @param {Element} target @param {Content} content @param {string} lang */
function evidenceSource(target, content, lang) {
  const link = target.closest('.ev-card[data-card] .ev-sources a[href]');
  const card = link?.closest('.ev-card')?.getAttribute('data-card');
  const href = link?.getAttribute('href');
  if (!card || !href || !Object.hasOwn(content.cards, card)) return null;
  for (const key of content.cards[card].sources) {
    const source = content.sources[key];
    const links = lang === 'en' && source?.en ? source.en : source;
    if (href === links?.url) return { card, type: 'original' };
    if (href === links?.archive) return { card, type: 'wayback' };
  }
  return null;
}

const PLAY_KEYS = new Set([...Object.keys(KEY_DIRS), 'Space', 'Enter', 'NumpadEnter', 'Escape', 'KeyM', 'KeyB', 'KeyI']);
const EDITABLE = 'input, textarea, select, [contenteditable]';

/** @param {Config['pageLimits']} limits */
function pageFrequency(limits) {
  const values = new Map(Object.entries(limits).map(([event, limit]) => [event, { limit, seen: new Set() }]));
  /** @param {string} event @param {Record<string, string | boolean>} payload */
  return (event, payload) => {
    const rule = values.get(event);
    if (!rule) return true;
    const key = JSON.stringify(payload);
    if (rule.seen.size >= rule.limit || rule.seen.has(key)) return false;
    rule.seen.add(key);
    return true;
  };
}

/** @param {Ctx} ctx @param {Browser} browser @param {Config} config */
function attach(ctx, browser, config) {
  const { content } = ctx;
  const { document } = browser;
  const ids = contentIds(content);
  const payloadFor = createPayloadBuilder(config, ids, content.defense?.measures ?? []);
  const allowFrequency = pageFrequency(config.pageLimits);
  const rooms = new Set();
  let playing = false;
  let started = false;
  let summarySent = false;
  let inputs = 0;
  let distance = 0;
  let lang = ctx.i18n.lang;

  /** @param {string} event @param {Fields} [fields] */
  function emit(event, fields = {}) {
    if (!trackingAllowed(browser.location, browser.navigator.webdriver, !optedOut.has(ctx))) return false;
    const payload = payloadFor(event, fields);
    if (!payload || !allowFrequency(event, payload)) return false;
    try {
      if (typeof browser.sa_event === 'function') {
        void Promise.resolve(browser.sa_event(event, payload)).catch(() => {});
      }
    } catch { /* 記錄服務被阻擋時，遊戲照常運作。 */ }
    return true;
  }

  const perf = trackPerformance(browser, config, emit);
  ctx.markTitleReady = perf.titleReady;

  /** @param {'finale' | 'hidden'} end */
  function summary(end) {
    if (!started || summarySent) return;
    summarySent = true;
    emit('play_summarized', { inputs, distance, rooms: rooms.size, end });
  }

  /** @param {unknown} achievements */
  function finale(achievements) {
    const run = ctx.featureData('plaza')?.run;
    const eggs = foundIds(content, loadState(ctx.featureData('eggs')), ctx.game.inspected);
    emit('finale_reached', { time: run?.done && !run.untimed ? run.ms : undefined, ach: achievements, eggs: eggs.size });
    summary('finale');
  }

  /** @param {string} event @param {Fields} [fields] */
  ctx.track = (event, fields = {}) => {
    if (event === 'game_started') {
      if (playing) return;
      const kind = playerKind(ctx.getSave());
      playing = started = true;
      if (emit(event, { mode: fields.mode, lang: ctx.i18n.lang, kind: kind === DRAGON_KIND ? undefined : kind })) perf.start();
    } else if (event === 'game_reset') {
      if (!playing) emit(event, { ach: Object.keys(unlockedOf(ctx)).length });
    } else if (event === 'replay_won' && typeof fields.room === 'string') {
      const room = fields.room;
      const first = !roomSolved(content, ctx.game.cards, room);
      const fails = first ? loadFeats(ctx.featureData(FEATS_ID)).lost[room] ?? 0 : undefined;
      emit(event, { room, fails });
    } else if (emit(event, fields) && event === 'achievement_unlocked' && fields.id === 'finale') {
      finale(fields.ach);
    }
  };

  const counting = () => playing && !summarySent && !optedOut.has(ctx);
  document.addEventListener('pointerdown', (event) => {
    if (counting() && event.isTrusted && event.isPrimary && event.button === 0 && event.target instanceof browser.Element
      && event.target.closest('#game, #dialogue')) inputs += 1;
  }, true);
  document.addEventListener('keydown', (event) => {
    if (counting() && event.isTrusted && !event.repeat && !event.isComposing
      && !event.ctrlKey && !event.metaKey && !event.altKey && PLAY_KEYS.has(event.code)
      && !(event.target instanceof browser.Element && event.target.closest(EDITABLE))) inputs += 1;
  }, true);
  /** @param {MouseEvent} event */
  function onClick(event) {
    if (!event.isTrusted || !(event.target instanceof browser.Element)) return;
    if (counting() && event.detail > 0 && !event.target.closest('#game, #dialogue, ' + EDITABLE)) inputs += 1;
    const source = evidenceSource(event.target, content, ctx.i18n.lang);
    if (source) emit('source_opened', source);
  }
  document.addEventListener('click', onClick, true);
  document.addEventListener('auxclick', (event) => {
    if (event.button === 1) onClick(event);
  }, true);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') summary('hidden');
  });

  const touch = browser.navigator.maxTouchPoints > 0 || Boolean(browser.matchMedia?.('(pointer: coarse)').matches);
  const pixelPerfect = Boolean(ctx.pixelPerfect);
  emit('play_language_detected', { lang });
  emit('viewport_measured', {
    orientation: browser.innerWidth > browser.innerHeight ? 'landscape' : 'portrait',
    pixel_perfect: pixelPerfect, touch,
  });

  return {
    /** @param {string} room */
    enter(room) { if (counting() && Object.hasOwn(content.scenes, room)) rooms.add(room); },
    /** @param {number} pixels */
    move(pixels) { if (counting()) distance += pixels; },
    stop() { playing = false; },
    updateLanguage() {
      if (lang === ctx.i18n.lang) return;
      lang = ctx.i18n.lang;
      emit('language_switched', { lang });
    },
  };
}

/** @type {WeakMap<Ctx, ReturnType<typeof attach>>} */
const pages = new WeakMap();

export default defineFeature({
  id: ID,
  order: { after: ['display'] },
  init(ctx) {
    if (ctx.featureData(ID)?.enabled === false) optedOut.add(ctx);
    if (pages.has(ctx) || !ctx.content.analytics || typeof window === 'undefined'
      || !trackingAllowed(window.location, window.navigator.webdriver)) return;
    pages.set(ctx, attach(ctx, window, ctx.content.analytics));
  },
  settings(ctx, panel) {
    return { ...panel, sections: [...panel.sections, settingsSection(ctx)] };
  },
  onStart(ctx) { savePreference(ctx); },
  onRenderText(ctx) { pages.get(ctx)?.updateLanguage(); },
  onEnterScene(ctx, { sceneId, replaying }) {
    if (!replaying) pages.get(ctx)?.enter(sceneId);
  },
  onStop(ctx) { pages.get(ctx)?.stop(); },
  tick(ctx, { distance }) {
    if (distance) pages.get(ctx)?.move(distance);
  },
  onCards(ctx, { fresh }) {
    if (!ctx.track) return;
    const added = new Set(fresh);
    const previous = ctx.game.cards.filter((id) => !added.has(id));
    for (const { room } of ctx.content.flow) {
      if (!roomSolved(ctx.content, previous, room) && roomSolved(ctx.content, ctx.game.cards, room)) {
        ctx.track('room_solved', { room });
      }
    }
  },
});
