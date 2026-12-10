// Task RF9：manifest 的合圖欄位與從合圖找格子（sprites.js 的 parseManifestEntry、atlasCells）。
import { describe, expect, it } from 'vitest';
import { atlasCells, parseManifestEntry } from '../../public/js/engine/sprites.js';

const cell = (x, w = 4, h = 3) => ({ frame: { x, y: 0, w, h }, spriteSourceSize: { x: 0, y: 0, w, h }, sourceSize: { w: 4, h: 3 } });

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
