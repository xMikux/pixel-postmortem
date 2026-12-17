// @ts-check
// manifest 的合圖欄位與從合圖找格子（sprites.js 的 parseManifestEntry、atlasCells）。
import { describe, expect, it } from 'vitest';
import { atlasCells, createSpritesFromLoaded, parseManifestEntry } from '../../public/js/engine/sprites.js';

describe('共用畫格', () => {
  it('循環與單次播放各自快取，保留開始前、結束與格數邊界', () => {
    const img = { naturalWidth: 33, naturalHeight: 7, width: 1, height: 1 };
    const sprites = createSpritesFromLoaded({ flash: { frames: 2, fps: 4 } }, new Map([['flash', img], ['still', img]]));
    const first = sprites.frame('flash', -10);
    const next = sprites.frame('flash', 250);
    expect(first).toEqual({ img, sx: 0, sy: 0, sw: 16, sh: 7, frame: 0, frames: 2 });
    expect(next).toEqual({ ...first, sx: 16, frame: 1 });
    expect(sprites.frame('flash', 500)).toBe(first);
    expect(sprites.frame('flash', 999)).toBe(next);
    expect(sprites.frame('missing')).toBeNull();
    expect(sprites.oneShot('flash', 1, 0)).toBeNull();
    expect(sprites.oneShot('flash', 1, 251)).toEqual({ ...next, done: false });
    expect(sprites.oneShot('flash', 1, 251)).toBe(sprites.oneShot('flash', 1, 500));
    expect(sprites.oneShot('flash', 1, 501)).toBeNull();
    expect(sprites.oneShot('still', 0, 124)).toMatchObject({ frame: 0, sw: 33 });
    expect(sprites.oneShot('still', 0, 125)).toBeNull();
  });

  it('角色依種類、走動與色相選圖，保留每一格的頭頂位置和無走路圖時的退路', () => {
    const standing = { width: 16, height: 16 };
    const walking = { width: 32, height: 16 };
    const images = new Map([['char-a', standing], ['char-a-walk', walking], ['b', standing]]);
    const sprites = createSpritesFromLoaded({ 'char-a-walk': { frames: 2, fps: 2, headTop: [2, 3] } },
      images, (img, hue) => ({ ...img, hue }));
    const first = sprites.charFrame('a', -10, { moving: true });
    expect(first).toMatchObject({ isWalk: true, headTop: 2, img: { hue: 350 } });
    expect(sprites.charFrame('a', 350.2, { moving: true, now: 1000 })).toBe(first);
    expect(sprites.charFrame('a', -10, { moving: true, now: 500 })).toMatchObject({ sx: 16, headTop: 3 });
    expect(sprites.charFrame('a', 0, { moving: true })).not.toBe(first);
    expect(sprites.charFrame('a', 0)?.img).toBe(sprites.char('a'));
    expect(sprites.charFrame('b', 0, { moving: true })).toBe(sprites.charFrame('b', 0));
    expect(sprites.charFrame('b', 0)).toMatchObject({ isWalk: false, headTop: 0 });
  });
});

const cell = (/** @type {number} */ x, w = 4, h = 3) => ({ frame: { x, y: 0, w, h }, spriteSourceSize: { x: 0, y: 0, w, h }, sourceSize: { w: 4, h: 3 } });

describe('parseManifestEntry：合圖欄位', () => {
  it('有 atlas 才留 atlas／frame；字串條目照舊', () => {
    expect(parseManifestEntry('rooms/room-lobby.png')).toEqual({ file: 'rooms/room-lobby.png', frames: 1, fps: 0 });
    expect(parseManifestEntry({ file: 'props/sign.png', atlas: 'atlas/props.json', frame: 'sign' }))
      .toEqual({ file: 'props/sign.png', frames: 1, fps: 0, atlas: 'atlas/props.json', frame: 'sign' });
    expect(parseManifestEntry({ atlas: 'atlas/props.json', frame: 'sign' }))
      .toEqual({ frames: 1, fps: 0, atlas: 'atlas/props.json', frame: 'sign' });
    expect(parseManifestEntry({ file: 'a.png', frame: 'a' })).toEqual({ file: 'a.png', frames: 1, fps: 0 });
    expect(parseManifestEntry({ file: 'a.png', atlas: '', frame: 'a' })).toEqual({ file: 'a.png', frames: 1, fps: 0 });
    expect(parseManifestEntry({ file: 'w.png', atlas: 'atlas/c.json', frame: 'w', frames: 2, fps: 8, headTop: [1, 2] }))
      .toEqual({ file: 'w.png', frames: 2, fps: 8, headTop: [1, 2], atlas: 'atlas/c.json', frame: 'w' });
  });
});

describe('atlasCells', () => {
  const atlas = { frames: { one: cell(0), 'walk#0': cell(5), 'walk#1': cell(10), 'odd#0': cell(0), 'odd#1': { ...cell(5), sourceSize: { w: 5, h: 3 } } } };

  it('單張用鍵本身，連續圖用「鍵#第幾格」', () => {
    expect(atlasCells(atlas, 'one', 1)).toEqual([atlas.frames.one]);
    expect(atlasCells(atlas, 'walk', 2)).toEqual([atlas.frames['walk#0'], atlas.frames['walk#1']]);
  });

  it('少一格、各格大小不同、沒有合圖都回 null（載入時退回單張圖）', () => {
    expect(atlasCells(atlas, 'walk', 3)).toBeNull();
    expect(atlasCells(atlas, 'odd', 2)).toBeNull();
    expect(atlasCells(atlas, 'missing', 1)).toBeNull();
    expect(atlasCells(null, 'one', 1)).toBeNull();
    expect(atlasCells({}, 'one', 1)).toBeNull();
  });
});
