// 小龍在衣櫃換上衣服後，玩家角色（站立與走路）換成 32 px 的換裝版，任何場景都穿著，只有回衣櫃換回來才恢復。
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import * as R from '../../public/js/game/devroom.js';
import { createI18n } from '../../public/js/engine/i18n.js';
import { createSpritesFromLoaded, parseManifestEntry } from '../../public/js/engine/sprites.js';
import devroomFeature from '../../public/js/game/features/devroom.js';
import { content, dicts, readJson } from '../helpers/content.js';

const zh = createI18n(dicts, 'zh-TW');
const manifest = readJson('assets/manifest.json');
const png = (file) => readFileSync(new URL(`../../public/assets/${file}`, import.meta.url));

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
  it('manifest 有站立與走路兩個 key，尺寸 32×32 與 128×32、走路 4 格', () => {
    const stand = parseManifestEntry(manifest[R.DRESS_KIND]);
    const walk = parseManifestEntry(manifest[`${R.DRESS_KIND}-walk`]);
    expect(stand?.file).toBe('devroom/efina/dress-32.png');
    expect(walk?.file).toBe('devroom/efina/dress-32-walk.png');
    expect(walk?.frames).toBe(4);
    const size = (f) => ({ w: png(f).readUInt32BE(16), h: png(f).readUInt32BE(20) });
    expect(size(stand.file)).toEqual({ w: 32, h: 32 });
    expect(size(walk.file)).toEqual({ w: 128, h: 32 });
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
