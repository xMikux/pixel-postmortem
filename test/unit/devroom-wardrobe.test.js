// 小龍在衣櫃換上衣服後，玩家角色（站立與走路）換成 32 px 的換裝版，任何場景都穿著，只有回衣櫃換回來才恢復。
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as R from '../../public/js/game/devroom.js';
import { bindInput } from '../../public/js/engine/input.js';
import { createI18n } from '../../public/js/engine/i18n.js';
import { createSpritesFromLoaded, parseManifestEntry } from '../../public/js/engine/sprites.js';
import devroomFeature from '../../public/js/game/features/devroom.js';
import { openWardrobe } from '../../public/js/game/features/devroom/wardrobe.js';
import { createSheet } from '../../public/js/ui/sheet.js';
import { content, dicts, readJson, spriteSize } from '../helpers/content.js';
import { $, fakeDoc, FakeElement, useFakePage } from '../helpers/ui-page.js';

const zh = createI18n(dicts, 'zh-TW');
const manifest = readJson('assets/manifest.json');

function fakeCtx({ sceneId = 'lobby', name = 'Efina', dressed = false, replaying = false } = {}) {
  const save = { v: 1, lang: 'zh-TW', scene: sceneId, pos: [0, 0], inspected: [], kind: 'robot', name, cards: [], ext: dressed ? { devroom: { dressed: true } } : {} };
  return {
    content,
    game: { sceneId, inspected: new Set(), player: { pos: [200, 200] } },
    persist: vi.fn(),
    replaying: () => replaying,
    getSave: () => save,
    featureData: (id) => save.ext?.[id],
    setFeatureData: (id, value) => { save.ext = { ...save.ext, [id]: value }; },
    t: zh.t,
    say: vi.fn(),
    reduced: () => true,
  };
}
const kindIn = (ctx, now = 0) => devroomFeature.drawOptions(ctx, { now, kind: 'dragon', objects: [] }).kind;

describe('素材與登記', () => {
  it('manifest 有站立與走路兩個 key，單格 32×32、走路 4 格', () => {
    const stand = parseManifestEntry(manifest[R.DRESS_KIND]);
    const walk = parseManifestEntry(manifest[`${R.DRESS_KIND}-walk`]);
    expect(stand?.atlas).toBe('atlas/devroom.json');
    expect(walk?.atlas).toBe('atlas/devroom.json');
    expect(walk?.frames).toBe(4);
    expect(spriteSize(R.DRESS_KIND)).toEqual({ width: 32, height: 32 });
    expect(spriteSize(`${R.DRESS_KIND}-walk`)).toEqual({ width: 32, height: 32 });
  });

  it('sprites.charFrame 用 dr-efina-dress 找得到站立圖，走動時換成 -walk；char-dragon 不受影響', () => {
    const metas = Object.fromEntries(['char-dragon', 'char-dragon-walk', R.DRESS_KIND, `${R.DRESS_KIND}-walk`]
      .map((k) => [k, parseManifestEntry(manifest[k])]));
    const images = new Map(Object.keys(metas).map((k) => [k, { width: metas[k].frames * 32, height: 32 }]));
    const sprites = createSpritesFromLoaded(metas, images, (img) => img);
    expect(sprites.charFrame(R.DRESS_KIND, 0, { moving: false }).img).toBe(images.get(R.DRESS_KIND));
    expect(sprites.charFrame(R.DRESS_KIND, 0, { moving: true, now: 0 }).img).toBe(images.get(`${R.DRESS_KIND}-walk`));
    expect(sprites.charFrame('dragon', 0, { moving: false }).img).toBe(images.get('char-dragon'));
    expect(sprites.charFrame('dragon', 0, { moving: true, now: 0 }).img).toBe(images.get('char-dragon-walk'));
  });
});

describe('換裝後的玩家角色', () => {
  it('換上之後，開發者房間、祭典廣場、其他場景都是換裝版', () => {
    for (const sceneId of ['devroom', 'plaza', 'lobby', 'services', 'defend']) {
      expect(kindIn(fakeCtx({ sceneId, dressed: true })), sceneId).toBe(R.DRESS_KIND);
    }
  });

  it('沒換、或換回來：維持小龍；換回來就是把 dressed 設回 false', () => {
    for (const sceneId of ['devroom', 'plaza', 'lobby']) expect(kindIn(fakeCtx({ sceneId })), sceneId).toBe('dragon');
    const ctx = fakeCtx({ sceneId: 'lobby', dressed: true });
    expect(kindIn(ctx)).toBe(R.DRESS_KIND);
    ctx.setFeatureData('devroom', { ...ctx.featureData('devroom'), dressed: false });
    expect(kindIn(ctx)).toBe('dragon');
  });

  it('立刻生效：衣櫃面板按「換上」寫入 dressed 之後，下一幀就換圖', () => {
    const ctx = fakeCtx({ sceneId: 'devroom' });
    expect(kindIn(ctx, 0)).toBe('dragon');
    ctx.setFeatureData('devroom', { dressed: true });
    expect(kindIn(ctx, 16)).toBe(R.DRESS_KIND);
  });

  it('重新整理後（存檔讀回來）仍是換裝狀態，離開房間再回來也是', () => {
    const ctx = fakeCtx({ sceneId: 'lobby', dressed: true });
    devroomFeature.onLeaveScene(ctx);
    expect(kindIn(ctx)).toBe(R.DRESS_KIND);
    expect(R.cleanRoomData(ctx.featureData('devroom')).dressed).toBe(true);
  });

  it('一般（非小龍）玩家就算存檔裡有 dressed 也不換；重播中也不換', () => {
    const plain = fakeCtx({ sceneId: 'lobby', name: '', dressed: true });
    expect(R.isDragonSave(plain.getSave())).toBe(false);
    expect(devroomFeature.drawOptions(plain, { now: 0, kind: 'robot', objects: [] }).kind).toBe('robot');
    expect(devroomFeature.drawOptions(fakeCtx({ dressed: true, replaying: true }), { now: 0, kind: 'dragon', objects: [] }).kind).toBe('dragon');
  });

  it('不改別人的選項：其他欄位照舊', () => {
    const out = devroomFeature.drawOptions(fakeCtx({ dressed: true }), { now: 5, kind: 'dragon', murmur: 'x', playerAlpha: 0.5 });
    expect(out).toMatchObject({ now: 5, murmur: 'x', playerAlpha: 0.5, kind: R.DRESS_KIND });
  });

  it('小龍專屬互動換裝後照常：吃謊言', () => {
    const ctx = fakeCtx({ sceneId: 'devroom', dressed: true });
    ctx.markInspected = vi.fn();
    ctx.refreshObjects = vi.fn();
    devroomFeature.onLeaveScene(ctx);
    const [lie] = devroomFeature.objects(ctx, []).filter((o) => o.lie);
    expect(devroomFeature.onInteract(ctx, lie, { now: 100 })).toBe(true);
    expect(ctx.getSave().ext.devroom.eaten).toEqual([lie.lie]);
    expect(ctx.getSave().ext.devroom.dressed).toBe(true);
    expect(ctx.say.mock.calls[0][1]).toBe(zh.t('kinds.dragon'));
  });
});

describe('字串', () => {
  it('中文 worn 是新句子', () => {
    expect(zh.t('devroom.wardrobe.worn')).toBe('換上了。之後到哪裡都會是這套衣服的樣子，想換回來再回衣櫃。');
  });
});

describe('衣櫃的換圖計時器', () => {
  useFakePage();
  afterEach(() => { vi.useRealTimers(); });

  it.each(['關閉鈕', '直接關閉', 'Esc', '替換面板'])('%s 會立即停止換圖', (exit) => {
    vi.useFakeTimers();
    const keys = new FakeElement();
    vi.stubGlobal('addEventListener', keys.addEventListener.bind(keys));
    const sheet = createSheet(zh, content);
    const ctx = {
      ...fakeCtx({ sceneId: 'devroom', name: '' }), sheet, canvas: $('game'),
      held: new Set(), running: true, world: content.world, reduced: () => false,
    };
    bindInput(ctx);
    const extra = content.devroom.extras.find((item) => item.id === 'wardrobe');
    openWardrobe(ctx, extra);
    const [wrap] = $('sheet-body').children;
    const [wardrobe] = wrap.children;
    const stage = wardrobe.children.find((node) => node.className === 'dr-ward-stage');
    const [turn] = stage.children;
    const [image] = turn.children;
    expect(image.alt).toBe(zh.t(extra.dirNames[0]));
    vi.advanceTimersByTime(700);
    expect(image.alt).toBe(zh.t(extra.dirNames[1]));
    const before = image.src;

    if (exit === '關閉鈕') $('sheet-close').click();
    if (exit === '直接關閉') sheet.close();
    if (exit === 'Esc') keys.emit('keydown', { code: 'Escape' });
    if (exit === '替換面板') sheet.showPanel({ kind: 'next', title: '', nodes: [] });

    expect(sheet.kind).toBe(exit === '替換面板' ? 'next' : null);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(1400);
    expect(image.src).toBe(before);
    expect(image.alt).toBe(zh.t(extra.dirNames[1]));
  });

  /** 開衣櫃（動態效果開著），回傳轉圈的那張大圖。 */
  const openTurning = () => {
    const sheet = createSheet(zh, content);
    const ctx = { ...fakeCtx({ sceneId: 'devroom', name: '' }), sheet, reduced: () => false };
    const extra = content.devroom.extras.find((item) => item.id === 'wardrobe');
    openWardrobe(ctx, extra);
    const stage = $('sheet-body').children[0].children[0].children.find((node) => node.className === 'dr-ward-stage');
    return { sheet, extra, image: stage.children[0].children[0] };
  };

  it('分頁在背景時暫停換圖，回到前景從原本的方向接著轉', () => {
    vi.useFakeTimers();
    const { extra, image } = openTurning();
    vi.advanceTimersByTime(700);
    expect(image.alt).toBe(zh.t(extra.dirNames[1]));
    fakeDoc.visibilityState = 'hidden';
    fakeDoc.emit('visibilitychange');
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(7000);
    expect(image.alt).toBe(zh.t(extra.dirNames[1]));
    fakeDoc.visibilityState = 'visible';
    fakeDoc.emit('visibilitychange');
    fakeDoc.emit('visibilitychange'); // 重複的事件不會多開一個計時器
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(700);
    expect(image.alt).toBe(zh.t(extra.dirNames[2]));
  });

  it('在背景時打開（例如分頁切走前剛按）：先不轉，回到前景才轉', () => {
    vi.useFakeTimers();
    fakeDoc.visibilityState = 'hidden';
    const { image, extra } = openTurning();
    expect(vi.getTimerCount()).toBe(0);
    fakeDoc.visibilityState = 'visible';
    fakeDoc.emit('visibilitychange');
    vi.advanceTimersByTime(700);
    expect(image.alt).toBe(zh.t(extra.dirNames[1]));
  });

  it('開關 20 次：計時器與 document 上的 visibilitychange 監聽都不會變多', () => {
    vi.useFakeTimers();
    const before = (fakeDoc.listeners.visibilitychange ?? []).length;
    for (let i = 0; i < 20; i += 1) {
      const { sheet } = openTurning();
      expect(fakeDoc.listeners.visibilitychange.length, `第 ${i + 1} 次`).toBe(before + 1);
      sheet.close();
      expect(vi.getTimerCount(), `第 ${i + 1} 次`).toBe(0);
      expect(fakeDoc.listeners.visibilitychange.length, `第 ${i + 1} 次`).toBe(before);
    }
  });
});
