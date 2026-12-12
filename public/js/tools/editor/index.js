// @ts-check
import { $, el } from '../../engine/dom.js';
import { createI18n, guessLang, loadDicts } from '../../engine/i18n.js';
import { ensurePixelFont, toWorldPoint } from '../../engine/render.js';
import { loadSprites } from '../../engine/sprites.js';
import { dictionaryPaths, fetchJson } from '../../game/content.js';
import { changesBetween, handlePosition, moveHandle, objectsIn, patchJson, roomFile, sceneJson } from './model.js';
import { messages } from './messages.js';
import { inspectSpacing, KEY_MIN, TAP_MIN } from './spacing.js';
import { createStage, ink } from './stage.js';

/** @import { ContentIndex, Scene, SceneObject, Vec } from '../../../../types/content' */
/** @import { Translate } from '../../../../types/ui' */
/** @import { Handle, Layer } from './model.js' */

/** @param {string} text @param {string} [className] */
function button(text, className) {
  const node = el('button', className, text);
  node.type = 'button';
  return node;
}

/** @param {HTMLSelectElement} node @param {string} text @param {string} [className] */
function selectLabel(node, text, className) {
  const label = el('label', className);
  label.append(el('span', undefined, text), node);
  return label;
}

/** @param {string} value @param {string} text */
const option = (value, text) => new Option(text, value);

/** 標題列：標題與回到遊戲的連結（網址拿掉 edit）。 @param {Translate} t */
function makeHeader(t) {
  const header = el('header', 'editor-header');
  const play = el('a', undefined, t('play'));
  const url = new URL(location.href);
  url.searchParams.delete('edit');
  play.href = url.href;
  header.append(el('h1', undefined, t('title')), play);
  return header;
}

/** 工具列：選房間與選圖層。 @param {Translate} t */
function makeToolbar(t) {
  const room = el('select');
  const layer = el('select');
  layer.append(option('objects', t('main')), option('replay', t('replay')));
  const toolbar = el('div', 'editor-toolbar');
  toolbar.append(selectLabel(room, t('room')), selectLabel(layer, t('layer')));
  return { toolbar, room, layer };
}

/** 畫布、圖例與操作說明。 @param {Translate} t */
function makeBoard(t) {
  const canvas = el('canvas');
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', t('canvas'));
  canvas.setAttribute('aria-describedby', 'editor-help');
  const legend = el('ul', 'editor-legend');
  for (const key of /** @type {const} */ (['center', 'radius', 'hit', 'foot', 'walk', 'label'])) {
    const item = el('li', undefined, t(key));
    item.dataset.kind = key;
    item.style.setProperty('--legend', ink[key]);
    legend.append(item);
  }
  const help = el('p', 'editor-help', t('help'));
  help.id = 'editor-help';
  const board = el('div', 'editor-board');
  board.append(canvas, legend, help);
  return { board, canvas };
}

/** 右側面板：選物件、拖曳模式、座標，以及間距檢查。 @param {Translate} t */
function makePanel(t) {
  const object = el('select');
  const position = button(t('position'));
  const label = button(t('offset'));
  const modes = el('div', 'editor-modes');
  modes.append(position, label);
  const coordinates = el('p', 'editor-coordinates');
  const panel = el('section', 'editor-panel');
  panel.append(el('h2', undefined, t('inspector')), selectLabel(object, t('select'), 'editor-object-label'), modes, coordinates);

  const checks = el('div', 'editor-rules');
  const rules = el('p', 'editor-subtle');
  const reach = el('p', 'editor-subtle');
  const metrics = el('p', 'editor-metrics');
  const issues = el('ul', 'editor-issues');
  checks.append(el('h2', undefined, t('spacing')), rules, reach, metrics, issues);
  panel.append(checks);
  return { panel, object, position, label, coordinates, rules, reach, metrics, issues };
}

/** 改動區：檔案路徑、改動清單、複製與下載、狀態訊息、複製用的文字框。 @param {Translate} t */
function makeDiff(t) {
  const diff = el('section', 'editor-diff');
  const path = el('p', 'editor-path');
  const changes = el('ul', 'editor-change-list');
  const copy = button(t('copy'));
  const download = button(t('download'));
  const actions = el('div', 'editor-exports');
  actions.append(copy, download);
  const diffHead = el('div', 'editor-diff-head');
  diffHead.append(el('h2', undefined, t('diff')), actions);
  const status = el('p', 'editor-status');
  status.setAttribute('role', 'status');
  const fragment = el('textarea', 'editor-fragment');
  fragment.readOnly = true;
  fragment.hidden = true;
  fragment.setAttribute('aria-label', t('copy'));
  diff.append(diffHead, path, changes, status, fragment);
  return { diff, path, changes, copy, download, status, fragment };
}

/** @param {Translate} t */
function makeInterface(t) {
  const root = el('main', 'scene-editor');
  const wrap = el('div', 'editor-wrap');
  const { toolbar, room, layer } = makeToolbar(t);
  const { board, canvas } = makeBoard(t);
  const { panel, object, position, label, coordinates, rules, reach, metrics, issues } = makePanel(t);
  const grid = el('div', 'editor-grid');
  grid.append(board, panel);
  const { diff, path, changes, copy, download, status, fragment } = makeDiff(t);

  wrap.append(makeHeader(t), toolbar, grid, diff);
  root.append(wrap);
  return { root, room, layer, canvas, object, position, label, coordinates, rules, reach, metrics, issues, path, changes, copy, download, status, fragment };
}

/** @param {number} n */
const px = (n) => `${Number(n.toFixed(2))} px`;

/** @param {number | null} n @param {Translate} t */
const percent = (n, t) => n === null ? t('noStand') : `${Number((n * 100).toFixed(2))}%`;

/** @param {ReturnType<typeof makeInterface>} ui @param {Translate} t @param {ReturnType<typeof changesBetween>} changes */
function renderChanges(ui, t, changes) {
  ui.copy.disabled = changes.length === 0;
  const rows = changes.map(({ layer, from, patch }) => {
    const row = el('li');
    const { id, ...fields } = patch;
    const name = layer === 'replay' ? `replay.objects / ${id}` : id;
    const details = Object.entries(fields).map(([key, value]) => {
      const field = /** @type {'x' | 'y' | 'labelOffset'} */ (key);
      return `${field}  ${JSON.stringify(from[field] ?? [0, 0])} → ${JSON.stringify(value)}`;
    });
    row.append(el('b', undefined, name), ` · ${details.join('  ·  ')}`);
    return row;
  });
  ui.changes.replaceChildren(el('li', 'editor-subtle', changes.length ? t('changed', { n: changes.length }) : t('clean')), ...rows);
}

/** @param {ReturnType<typeof makeInterface>} ui @param {Translate} t @param {ReturnType<typeof inspectSpacing>} rows @param {SceneObject | null} selected @param {number} minGap @param {(obj: SceneObject) => void} choose */
function renderChecks(ui, t, rows, selected, minGap, choose) {
  /** @type {Set<string>} */
  const invalid = new Set();
  const examined = rows.find(({ obj }) => obj === selected);
  ui.metrics.textContent = examined ? [
    `${t('near')} ${examined.neighbors.length ? px(examined.neighbors[0].gap) : '—'}`,
    `${t('keyboard')} ${percent(examined.key, t)}`, `${t('tap')} ${percent(examined.tap, t)}`,
  ].join(' · ') : '';

  const items = rows.flatMap(({ obj, neighbors, key, tap }) => {
    const issues = neighbors.flatMap((neighbor) => {
      const { id, gap, overlaps, pixels } = neighbor;
      const problems = [];
      if (gap < minGap && overlaps) problems.push(t('pair', { id, gap: Number(gap.toFixed(2)) }));
      if (pixels > 0) problems.push(t('images', { id, pixels }));
      return problems;
    });
    if (key === null || key < KEY_MIN) issues.push(`${t('keyboard')} ${percent(key, t)}`);
    if (tap < TAP_MIN) issues.push(`${t('tap')} ${percent(tap, t)}`);
    if (!issues.length) return [];
    invalid.add(obj.id);
    const row = el('li', 'editor-issue');
    const jump = button(obj.id);
    jump.addEventListener('click', () => choose(obj));
    row.append(jump, el('div', undefined, issues.join(' · ')));
    return [row];
  });
  ui.issues.replaceChildren(...(items.length ? items : [el('li', undefined, t('passed'))]));
  return invalid;
}

/** @param {ReturnType<typeof makeInterface>} ui @param {Translate} t @param {ReturnType<typeof changesBetween>} changes */
async function copyPatch(ui, t, changes) {
  const text = patchJson(changes);
  try {
    await navigator.clipboard.writeText(text);
    ui.status.textContent = t('copied');
  } catch {
    ui.fragment.hidden = false;
    ui.fragment.value = text;
    ui.fragment.select();
    ui.status.textContent = t('copyFallback');
  }
}

/** @param {string} text */
function downloadScene(text) {
  const href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = el('a');
  link.href = href;
  link.download = 'scene.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

/** @param {Map<string, Scene>} scenes @param {string} id */
function getScene(scenes, id) {
  const scene = scenes.get(id);
  if (!scene) throw new Error(`Missing editor scene: ${id}`);
  return scene;
}

/** @param {ContentIndex} index @param {Map<string, Scene>} originals @param {NonNullable<Awaited<ReturnType<typeof loadSprites>>>} sprites @param {Translate} t */
function mountEditor(index, originals, sprites, t) {
  const { world } = index;
  const drafts = new Map([...originals].map(([id, scene]) => [id, structuredClone(scene)]));
  const ui = makeInterface(t);
  const stage = createStage(ui.canvas, world, sprites, t);
  const minGap = 2 * world.tapRadius;
  for (const [id, scene] of drafts) ui.room.append(option(id, `${t(scene.name)} · ${id}`));
  ui.room.value = index.start.scene;
  ui.rules.textContent = t('rules', { gap: minGap, key: KEY_MIN * 100, tap: TAP_MIN * 100 });
  ui.reach.textContent = t('reach', { reach: world.reach, radius: world.tapRadius });

  let scene = getScene(drafts, index.start.scene);
  /** @type {Layer} */
  let layer = 'objects';
  let objects = scene.objects;
  /** @type {SceneObject | null} */
  let selected = objects[0] ?? null;
  /** @type {Handle} */
  let handle = 'position';
  /** @type {{ pointer: number, obj: SceneObject, handle: Handle, point: Vec, start: Vec } | null} */
  let drag = null;
  /** @type {ReturnType<typeof inspectSpacing> | null} */
  let report = null;
  let frame = 0;
  const worldView = { camX: 0, camY: 0, viewW: world.w, viewH: world.h };

  /** @param {SceneObject | null} obj @param {Handle} [next] */
  function choose(obj, next = 'position') {
    selected = obj;
    handle = next;
    ui.object.value = obj?.id ?? '';
    render();
    ui.canvas.focus({ preventScroll: true });
  }

  function render() {
    ui.label.disabled = !selected?.label;
    ui.position.disabled = !selected;
    ui.position.setAttribute('aria-pressed', String(handle === 'position'));
    ui.label.setAttribute('aria-pressed', String(handle === 'label'));
    ui.coordinates.textContent = selected
      ? `${selected.id} · x ${selected.x}, y ${selected.y} · labelOffset [${(selected.labelOffset ?? [0, 0]).join(', ')}]`
      : t('empty');
    report ??= inspectSpacing(scene, objects, world.reach, world.tapRadius, stage.heightOf, { imageOf: stage.imageOf });
    const invalid = renderChecks(ui, t, report, selected, minGap, choose);
    stage.draw(scene, objects, selected, handle, invalid);
    renderChanges(ui, t, getChanges());
  }

  const getOriginal = () => getScene(originals, ui.room.value);
  const getChanges = () => changesBetween(getOriginal(), scene);

  function refreshObjects() {
    report = null;
    objects = objectsIn(scene, layer);
    selected = objects[0] ?? null;
    handle = 'position';
    ui.object.replaceChildren(...objects.map((obj) => option(obj.id, obj.label ? `${t(obj.label)} · ${obj.id}` : obj.id)));
    ui.object.disabled = objects.length === 0;
    ui.path.textContent = `public/${roomFile(ui.room.value)}`;
    changed();
    render();
  }

  function changed() {
    ui.status.textContent = '';
    ui.fragment.hidden = true;
  }

  function refreshRoom() {
    scene = getScene(drafts, ui.room.value);
    ui.layer.options[1].disabled = !scene.replay;
    if (!scene.replay) ui.layer.value = 'objects';
    layer = ui.layer.value === 'replay' ? 'replay' : 'objects';
    refreshObjects();
  }

  /** @param {PointerEvent} event */
  function point(event) {
    return toWorldPoint(event.clientX, event.clientY, ui.canvas.getBoundingClientRect(), worldView);
  }

  function scheduleRender() {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; render(); });
  }

  ui.room.addEventListener('change', refreshRoom);
  ui.layer.addEventListener('change', refreshRoom);
  ui.object.addEventListener('change', () => choose(objects.find((obj) => obj.id === ui.object.value) ?? null));
  ui.position.addEventListener('click', () => choose(selected));
  ui.label.addEventListener('click', () => choose(selected, 'label'));
  ui.canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || drag) return;
    const at = point(event);
    const hit = stage.hit(at, objects);
    if (!hit) return;
    event.preventDefault();
    choose(hit.obj, hit.handle);
    drag = { ...hit, pointer: event.pointerId, point: at, start: handlePosition(hit.obj, hit.handle) };
    ui.canvas.setPointerCapture(event.pointerId);
  });
  ui.canvas.addEventListener('pointermove', (event) => {
    if (!drag || drag.pointer !== event.pointerId) return;
    const [x, y] = point(event);
    moveHandle(drag.obj, drag.handle, drag.start, [x - drag.point[0], y - drag.point[1]], world);
    if (drag.handle === 'position') report = null;
    changed();
    scheduleRender();
  });
  ui.canvas.addEventListener('lostpointercapture', () => { drag = null; });
  ui.canvas.addEventListener('keydown', (event) => {
    if (!selected || drag || event.altKey || event.ctrlKey || event.metaKey) return;
    const delta = arrows.get(event.key);
    if (!delta) return;
    event.preventDefault();
    const step = event.shiftKey ? 10 : 1;
    moveHandle(selected, handle, handlePosition(selected, handle), [delta[0] * step, delta[1] * step], world);
    if (handle === 'position') report = null;
    changed();
    scheduleRender();
  });
  ui.copy.addEventListener('click', () => { void copyPatch(ui, t, getChanges()); });
  ui.download.addEventListener('click', () => {
    downloadScene(sceneJson(getOriginal(), getChanges()));
    ui.status.textContent = t('downloaded');
  });
  $('title').hidden = true;
  document.body.append(ui.root);
  refreshRoom();
}

const arrows = new Map(/** @type {[string, Vec][]} */ ([['ArrowLeft', [-1, 0]], ['ArrowRight', [1, 0]], ['ArrowUp', [0, -1]], ['ArrowDown', [0, 1]]]));

export async function openEditor() {
  const base = '/content/';
  /** @type {ContentIndex} */
  const index = await fetchJson(`${base}index.json`);
  const lang = guessLang(navigator.languages?.length ? navigator.languages : navigator.language);
  const sheet = el('link');
  sheet.rel = 'stylesheet';
  sheet.href = new URL('./editor.css', import.meta.url).href;
  const styled = new Promise((resolve, reject) => {
    sheet.addEventListener('load', resolve, { once: true });
    sheet.addEventListener('error', reject, { once: true });
    document.head.append(sheet);
  });
  const [pairs, dicts, sprites] = await Promise.all([
    Promise.all(index.rooms.map(async (id) => /** @type {[string, Scene]} */ ([id, await fetchJson(`/${roomFile(id)}`)]))),
    loadDicts(base, fetch, (language) => dictionaryPaths(index, language)),
    loadSprites('/assets/manifest.json'),
    ensurePixelFont(), styled,
  ]);
  const game = createI18n(dicts, lang);
  const editor = createI18n(messages, lang);
  document.documentElement.lang = lang;
  document.title = `${editor.t('title')} · ${document.title}`;
  mountEditor(index, new Map(pairs), sprites, (key, vars) => editor.has(key) ? editor.t(key, vars) : game.t(key, vars));
}
