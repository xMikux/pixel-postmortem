// 介面與輸入修正（試玩回饋）：手機虛擬搖桿、調查按鈕推進對話。
import { describe, expect, it, vi } from 'vitest';
import { content, dicts } from '../helpers/content.js';
import { createI18n } from '../../public/js/engine/i18n.js';
import { bindInput } from '../../public/js/engine/input.js';
import { createDialogBox } from '../../public/js/ui/dialog.js';
import { createHud } from '../../public/js/ui/hud.js';
import joystickSettings from '../../public/js/game/features/joystick-settings.js';
import { createGame } from '../../public/js/game.js';
import { createSaveStore, emptySave, SAVE_KEY } from '../../public/js/game/save.js';
import { createSheet } from '../../public/js/ui/sheet.js';
import { fakeCanvas } from '../helpers/fake-canvas.js';
import { memoryStorage } from '../helpers/storage.js';
import { $, add, fakeDoc, FakeElement, useFakePage, zh } from '../helpers/ui-page.js';

useFakePage();

it('createGame 從存檔開始、畫一幀、用 HUD 開關背包，再回標題', async () => {
  for (const id of ['scene-name', 'tip', 'hud-tag', 'hud-quit', 'toast', 'banner']) add($('app'), 'span', id);
  const canvas = $('game');
  const log = [];
  canvas.context = fakeCanvas({ canvas, log }).g;
  const events = new FakeElement();
  vi.stubGlobal('addEventListener', events.addEventListener);
  vi.stubGlobal('innerWidth', 1280);
  vi.stubGlobal('innerHeight', 800);
  const frames = new Map();
  let frameId = 0;
  vi.stubGlobal('requestAnimationFrame', (fn) => { frames.set(++frameId, fn); return frameId; });
  vi.stubGlobal('cancelAnimationFrame', (id) => frames.delete(id));
  const save = { ...emptySave('zh-TW'), scene: 'lobby', pos: [320, 308], inspected: ['lobby/__enter'] };
  const storage = memoryStorage();
  const i18n = zh();
  const sheet = createSheet(i18n, content);
  const onStop = vi.fn();
  const game = createGame({ content, i18n, sheet, store: createSaveStore(storage, save), features: [{ id: 'probe', onStop }] });
  game.onMenu = vi.fn();
  await game.ready(null, save);
  game.start(null, save);
  try {
    expect(game.snapshot()).toMatchObject({ running: true, scene: 'lobby', pos: [320, 308], dialog: false });
    expect(fakeDoc.activeElement).toBe(canvas);
    expect(JSON.parse(storage.getItem(SAVE_KEY))).toMatchObject({ scene: 'lobby', pos: [320, 308] });
    expect(frames.size).toBe(1);
    const [[id, draw]] = frames;
    frames.delete(id);
    draw(performance.now() + 16);
    expect(log.some(([method]) => method === 'fillRect')).toBe(true);
    expect(frames.size).toBe(1);
    $('bag-btn').click();
    expect(game.snapshot().sheet).toBe('bag');
    expect($('sheet-title').textContent).toBe(i18n.t('ui.bag'));
    events.emit('keydown', { code: 'Escape' });
    expect(sheet.isOpen).toBe(false);
  } finally {
    game.ctx.quitToMenu();
  }
  expect(game.snapshot().running).toBe(false);
  expect(frames.size).toBe(0);
  expect(onStop).toHaveBeenCalledOnce();
  expect(game.onMenu).toHaveBeenCalledOnce();
});

function mobileInput(lang = 'zh-TW') {
  const i18n = createI18n(dicts, lang);
  const canvas = $('game');
  const keys = new FakeElement();
  vi.stubGlobal('addEventListener', keys.addEventListener.bind(keys));
  const dialog = createDialogBox({
    root: $('dialogue'), speaker: $('speaker'), portrait: $('portrait'), text: $('dialogue-text'), next: $('dialogue-next'),
  }, { reduced: () => false, onClose: () => {} });
  const scene = content.scenes.lobby;
  const player = { pos: [320, 268], target: null, targetObj: null, marker: null };
  const ctx = {
    canvas, dialog, i18n, t: i18n.t, world: content.world, game: { scene, player },
    held: new Set(), sheet: { isOpen: false }, running: true, busy: false, focus: null, visible: [],
    replaying: () => false, view: () => ({ camX: 120, camY: 0, viewW: 400, viewH: 360 }),
    interact: vi.fn(), persist: vi.fn(),
  };
  ctx.resize = vi.fn();
  const sample = bindInput(ctx);
  const point = (type, x, y, id = 1, pointerType = 'touch') => canvas.emit(type, {
    clientX: x, clientY: y, pointerId: id, pointerType, preventDefault() {},
  });
  const activateKey = (code) => keys.emit('keydown', { code, target: fakeDoc.body, preventDefault() {} });
  return { ctx, player, sample, point, activateKey, keys, updateDock: createHud(ctx).updateDock };
}

describe('手機虛擬搖桿', () => {
  it('左半邊不在按下時點地板，10 px 內放開才點，右半邊照常直接點', () => {
    const { point, player, sample } = mobileInput();
    point('pointerdown', 160, 600);
    point('pointermove', 166, 608);
    expect(player.target).toBeNull();
    expect(sample(false)).toBeNull();
    expect($('joystick').hidden).toBe(true);
    point('pointerup', 166, 608);
    expect(player.target).toEqual([280, 270]);
    point('pointerdown', 250, 600);
    expect(player.target).toEqual([370, 270]);
    point('pointermove', 280, 600);
    expect($('joystick').hidden).toBe(true);
  });

  it('放開時才超過門檻也不會誤點地板，滑鼠與關閉搖桿的手指仍立即點地板', () => {
    const { ctx, point, player } = mobileInput();
    point('pointerdown', 160, 600);
    point('pointerup', 171, 600);
    expect(player.target).toBeNull();
    point('pointerdown', 160, 600, 1, 'mouse');
    expect(player.target).toEqual([280, 270]);
    Object.assign(ctx, { joystickEnabled: false });
    point('pointerdown', 165, 600);
    expect(player.target).toEqual([285, 270]);
    expect($('joystick').hidden).toBe(true);
  });

  it('超過 10 px 才拖曳，方向連續、速度至多 100%，回中心停下且放開不點地板', () => {
    const { point, player, sample } = mobileInput();
    point('pointerdown', 250, 600);
    expect(player.marker).not.toBeNull();
    point('pointerdown', 160, 600);
    point('pointermove', 171, 600);
    expect(player.target).toBeNull();
    expect(player.marker).toBeNull();
    expect($('joystick').hidden).toBe(false);
    expect(sample(false)).toEqual([11 / 36, 0]);
    point('pointermove', 172, 616);
    expect(sample(false)).toEqual([12 / 36, 16 / 36]);
    point('pointermove', 190, 640);
    expect(sample(false)).toEqual([0.6, 0.8]);
    point('pointermove', 160, 600);
    expect(sample(false)).toEqual([0, 0]);
    point('pointerup', 160, 600);
    expect(sample(false)).toBeNull();
    expect(player.target).toBeNull();
    expect($('joystick').hidden).toBe(true);
  });

  it('其他手指不會改變方向或結束搖桿，原先手指取消時收起', () => {
    const { point, sample } = mobileInput();
    point('pointerdown', 160, 600);
    point('pointermove', 178, 600);
    point('pointerdown', 175, 600, 2);
    point('pointermove', 140, 612, 2);
    point('pointerup', 140, 612, 2);
    expect(sample(false)).toEqual([0.5, 0]);
    point('pointercancel', 178, 600);
    expect(sample(false)).toBeNull();
    expect($('joystick').hidden).toBe(true);
  });

  it.each(['dialog', 'sheet', 'busy', 'disabled', 'freeze'])('%s 時拖曳不會顯示搖桿或送出方向', (blocked) => {
    const { ctx, point, sample } = mobileInput();
    const frozen = blocked === 'freeze';
    if (blocked === 'dialog') ctx.dialog.show({ speaker: '', portrait: null, lines: ['第一句', '第二句'] }, performance.now());
    if (blocked === 'sheet') ctx.sheet.isOpen = true;
    if (blocked === 'busy') ctx.busy = true;
    if (blocked === 'disabled') Object.assign(ctx, { joystickEnabled: false });
    sample(frozen);
    point('pointerdown', 160, 600);
    point('pointermove', 190, 600);
    expect(sample(frozen)).toBeNull();
    expect($('joystick').hidden).toBe(true);
  });

  it('重播進行中可用搖桿，也可輕點地板', () => {
    const { ctx, player, point, sample } = mobileInput();
    ctx.replaying = () => true;
    point('pointerdown', 160, 600);
    point('pointerup', 160, 600);
    expect(player.target).toEqual([280, 270]);
    point('pointerdown', 160, 600);
    point('pointermove', 178, 600);
    expect(sample(false)).toEqual([0.5, 0]);
    expect($('joystick').hidden).toBe(false);
    expect(player.target).toBeNull();
  });

  it.each(['結算', '面板'])('重播%s會收起搖桿並停止送出方向', (blocked) => {
    const { ctx, point, sample } = mobileInput();
    ctx.replaying = () => true;
    point('pointerdown', 160, 600);
    point('pointermove', 178, 600);
    expect(sample(false)).toEqual([0.5, 0]);
    ctx.sheet.isOpen = blocked === '面板';
    expect(sample(true)).toBeNull();
    expect($('joystick').hidden).toBe(true);
    point('pointerdown', 160, 600);
    point('pointermove', 195, 600);
    expect(sample(true)).toBeNull();
    expect($('joystick').hidden).toBe(true);
  });

  it('打開面板會中止已啟動的搖桿，即使在放開前關掉面板也不觸發輕點', () => {
    const { ctx, player, point, sample } = mobileInput();
    point('pointerdown', 160, 600);
    point('pointermove', 178, 600);
    ctx.sheet.isOpen = true;
    expect(sample(true)).toBeNull();
    expect($('joystick').hidden).toBe(true);
    ctx.sheet.isOpen = false;
    point('pointerup', 160, 600);
    expect(player.target).toBeNull();
  });

  it('開關只給觸控裝置，預設開並在清除進度後保留本機偏好', () => {
    const { ctx } = mobileInput();
    let ext;
    Object.assign(ctx, { featureData: () => ext, setFeatureData: (_id, value) => { ext = value; } });
    const panel = { sections: [], footer: [], focus: null };
    vi.stubGlobal('navigator', { maxTouchPoints: 0 });
    expect(joystickSettings.settings(ctx, panel)).toBe(panel);
    vi.stubGlobal('navigator', { maxTouchPoints: 2 });
    joystickSettings.init(ctx);
    const [box] = joystickSettings.settings(ctx, panel).sections;
    const [, button] = box.children;
    expect(button.attrs['aria-label']).toBe('虛擬搖桿');
    expect(button.attrs['aria-checked']).toBe('true');
    button.click();
    expect(button.attrs['aria-checked']).toBe('false');
    expect(ext).toEqual({ enabled: false });
    const reloaded = { ...ctx };
    joystickSettings.init(reloaded);
    expect(reloaded.joystickEnabled).toBe(false);
    ext = undefined;
    joystickSettings.onStart(ctx);
    expect(ext).toEqual({ enabled: false });
    button.click();
    expect(ext).toBeUndefined();
  });
});

describe('畫布點選與游標', () => {
  it('點下去用最新的畫布位置與滑鼠座標，與原本相同', () => {
    const { ctx, point } = mobileInput();
    const first = { id: 'first', x: 320, y: 268, lines: ['first'] };
    const second = { id: 'second', x: 360, y: 268, lines: ['second'] };
    ctx.visible = [first, second];
    const rect = { left: 0, top: 60, width: 400, height: 720 };
    vi.spyOn(ctx.canvas, 'getBoundingClientRect').mockImplementation(() => ({ ...rect }));
    let hover;
    vi.stubGlobal('requestAnimationFrame', (fn) => { hover = fn; return 1; });
    point('pointermove', 240, 576, 1, 'mouse');
    hover?.();
    point('pointerdown', 240, 576, 1, 'mouse');
    expect(ctx.interact).toHaveBeenLastCalledWith(second, false);
    rect.left = 40;
    point('pointerdown', 240, 576, 1, 'mouse');
    expect(ctx.interact).toHaveBeenLastCalledWith(first, false);
  });

  it('每幀只檢查最後一筆移動，視窗或排版變動後更新快取', () => {
    let observer;
    class ResizeObserver {
      constructor(fn) { observer = fn; }
      observe() {}
    }
    vi.stubGlobal('ResizeObserver', ResizeObserver);
    const viewport = new FakeElement();
    vi.stubGlobal('visualViewport', viewport);
    const callbacks = [];
    const raf = vi.fn((fn) => callbacks.push(fn));
    vi.stubGlobal('requestAnimationFrame', raf);
    const { ctx, point, keys } = mobileInput();
    ctx.visible = [{ id: 'first', x: 320, y: 268, lines: ['first'] }];
    const rect = { left: 0, top: 60, width: 400, height: 720 };
    const measure = vi.spyOn(ctx.canvas, 'getBoundingClientRect').mockImplementation(() => ({ ...rect }));
    const move = (x) => point('pointermove', x, 576, 1, 'mouse');
    move(100);
    move(200);
    expect(raf).toHaveBeenCalledTimes(1);
    expect(measure).not.toHaveBeenCalled();
    callbacks.shift()();
    expect(ctx.canvas.classList.contains('is-pointer')).toBe(true);
    move(100);
    callbacks.shift()();
    expect(ctx.canvas.classList.contains('is-pointer')).toBe(false);
    expect(measure).toHaveBeenCalledTimes(1);

    const invalidate = [
      () => keys.emit('resize'), () => keys.emit('orientationchange'), () => keys.emit('scroll'),
      () => viewport.emit('resize'), () => viewport.emit('scroll'), () => observer(),
      () => { ctx.layout = {}; },
    ];
    for (const [i, notify] of invalidate.entries()) {
      rect.left += 40;
      notify();
      move(200 + rect.left);
      callbacks.shift()();
      expect(ctx.canvas.classList.contains('is-pointer')).toBe(true);
      expect(measure).toHaveBeenCalledTimes(i + 2);
    }

    move(200 + rect.left);
    point('pointerleave', 0, 0, 1, 'mouse');
    callbacks.shift()();
    expect(ctx.canvas.classList.contains('is-pointer')).toBe(false);
  });
});

describe('調查按鈕推進對話', () => {
  it.each([['zh-TW', '下一句', '關閉'], ['en', 'Next', 'Close']])('%s：補完字、用空白鍵換到最後一句、再關閉', (lang, next, close) => {
    const { ctx, updateDock, activateKey } = mobileInput(lang);
    const lines = ['The first line is still being typed.', 'The final line.'];
    const act = $('act-btn');
    vi.spyOn(performance, 'now').mockReturnValue(100);
    try {
      ctx.dialog.show({ speaker: '', portrait: null, lines }, 100);
      updateDock();
      expect(act.disabled).toBe(false);
      expect(act.textContent).toBe(next);
      act.click();
      expect($('dialogue-text').textContent).toBe(lines[0]);
      activateKey('Space');
      updateDock();
      expect(act.textContent).toBe(close);
      expect(ctx.dialog.lastLine).toBe(true);
      activateKey('Enter');
      expect($('dialogue-text').textContent).toBe(lines[1]);
      act.click();
      updateDock();
      expect(ctx.dialog.open).toBe(false);
      expect(act.disabled).toBe(true);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('對話時拖曳不換句，左半邊輕點才推進；面板開著時停用調查按鈕', () => {
    const { ctx, updateDock, point } = mobileInput();
    ctx.dialog.show({ speaker: '', portrait: null, lines: ['一', '二'] }, performance.now() - 1000);
    point('pointerdown', 160, 600);
    point('pointermove', 180, 600);
    point('pointerup', 180, 600);
    expect(ctx.dialog.lastLine).toBe(false);
    point('pointerdown', 160, 600);
    expect(ctx.dialog.lastLine).toBe(false);
    point('pointerup', 160, 600);
    expect(ctx.dialog.lastLine).toBe(true);
    updateDock();
    expect($('act-btn').disabled).toBe(false);
    ctx.sheet.isOpen = true;
    updateDock();
    expect($('act-btn').disabled).toBe(true);
  });
});
