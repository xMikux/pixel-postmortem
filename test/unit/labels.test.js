// 物件標籤畫哪些（render.js 的 labelsToDraw）：場景可以設「只在靠近時顯示」。
import { describe, expect, it } from 'vitest';
import { drawScene, labelsToDraw } from '../../public/js/engine/render.js';
import { replayLayers } from '../../public/js/game/features/replay-draw.js';
import { canvasLog } from '../helpers/fake-canvas.js';
import { content } from '../helpers/content.js';

const L = (id, x, y) => ({ obj: { id, x, y }, label: 'obj.' + id });
const labels = [L('a', 100, 100), L('b', 130, 100), L('c', 160, 100), L('d', 400, 100)];
const ids = (list) => list.map((l) => l.obj.id);

it('浮字、名牌和碎念共用頭頂位置，浮字畫完恢復名牌字級', () => {
  const { g, log } = canvasLog(1280);
  const game = { content: { world: { ...content.world, spriteScale: 1 }, player: content.player }, scene: {}, player: { pos: [1, 180] } };
  const view = {
    objects: [], now: 0, scale: 2, camX: 0, camY: 0, viewW: 640, viewH: 360, whole: true,
    name: 'Ada', murmur: 'Hi', floats: [{ x: 1, y: 180, text: 'Loot', at: 0 }],
  };
  drawScene(g, game, null, view);
  const labels = [];
  let font;
  for (const [op, text, x, y] of log) {
    if (op === '=' && text === 'font') font = Number.parseFloat(x);
    if (op === 'fillText') labels.push([text, x, y, font]);
  }
  // 頭頂從 290 開始，名牌高 20、間距 4、碎念高 20，浮字底邊要再往上 12。
  expect(labels).toEqual([['Loot', 26, 223, 16], ['Ada', 19, 280, 14], ['Hi', 15, 256, 14]]);
});

it('依深度畫圖，同高依序畫重播角色、原順序物件及玩家，標籤維持場景順序', () => {
  const { g, log } = canvasLog(640);
  const frame = (img) => ({ img, sx: 0, sy: 0, sw: 8, sh: 8 });
  const sprites = { frame, charFrame: () => frame('hero') };
  const game = { content: { world: content.world, player: content.player }, scene: {}, player: { pos: [90, 90] } };
  const objects = ['a', 'b', 'c'].map((id) => ({ id, sprite: id, label: id, x: 200, y: 90 }));
  const view = { objects, now: 0, scale: 1, camX: 0, camY: 0, viewW: 640, viewH: 360, whole: true, t: (key) => key };
  function draw() {
    log.length = 0;
    drawScene(g, game, sprites, view);
    expect(log.filter(([call]) => call === 'fillText').map(([, text]) => text)).toEqual(objects.map(({ label }) => label));
    return log.filter(([call]) => call === 'drawImage').map(([, img]) => img);
  }
  objects[0].y++;
  expect(draw()).toEqual(['b', 'c', 'hero', 'a']);
  objects[0].y--;
  expect(draw()).toEqual(['a', 'b', 'c', 'hero']);
  objects.reverse();
  game.player.pos[1]--;
  expect(draw()).toEqual(['hero', 'c', 'b', 'a']);
  game.player.pos[1]++;
  view.replay = { kind: 'scan', status: 'playing', def: { sensors: [[0, 90]], adminAt: [5, 90] } };
  view.layers = replayLayers;
  expect(draw()).toEqual(['detector', 'admin', 'c', 'b', 'a', 'hero']);
  view.replay = null;
  view.layers = undefined;
  expect(draw()).toEqual(['c', 'b', 'a', 'hero']);
  objects.pop();
  objects[1].door = {};
  objects[1].mark = 'mat';
  expect(draw()).toEqual(['b', 'c', 'hero']);
});

describe('labelsToDraw', () => {
  it('沒設 labels 的場景：寬螢幕全部畫，跟鏡頭時畫半徑以內的（跟原本一樣）', () => {
    expect(labelsToDraw(labels, [100, 100], { whole: true, radius: 80 })).toBe(labels);
    expect(ids(labelsToDraw(labels, [100, 100], { whole: false, radius: 80 }))).toEqual(['a', 'b', 'c']);
    // 面對的那個就算在半徑外也畫
    expect(ids(labelsToDraw(labels, [100, 100], { whole: false, radius: 80, focusId: 'd' }))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('場景設了 labels：寬螢幕也只畫半徑以內、最近的 max 個', () => {
    const near = { radius: 64, max: 2 };
    expect(ids(labelsToDraw(labels, [100, 100], { whole: true, radius: 80, near }))).toEqual(['a', 'b']);
    expect(ids(labelsToDraw(labels, [160, 100], { whole: true, radius: 80, near }))).toEqual(['b', 'c']);
    expect(ids(labelsToDraw(labels, [280, 100], { whole: true, radius: 80, near }))).toEqual([]);
    expect(ids(labelsToDraw(labels, [100, 100], { whole: false, radius: 80, near }))).toEqual(['a', 'b']);
  });

  it('面對的那個一定畫，算在 max 裡', () => {
    const near = { radius: 64, max: 2 };
    expect(ids(labelsToDraw(labels, [100, 100], { whole: true, radius: 80, near, focusId: 'c' }))).toEqual(['a', 'c']);
    expect(ids(labelsToDraw(labels, [100, 100], { whole: true, radius: 80, near: { radius: 64, max: 1 }, focusId: 'd' }))).toEqual(['d']);
  });

  it('只設 radius 沒設 max：半徑以內的都畫', () => {
    expect(ids(labelsToDraw(labels, [130, 100], { whole: true, radius: 80, near: { radius: 40 } }))).toEqual(['a', 'b', 'c']);
  });

  it('山頂神域的常駐名牌在手機上不受距離限制，也不佔用場景的標籤名額', () => {
    const door = content.scenes.plaza.objects.find((obj) => obj.id === 'door-sanctum');
    const plazaLabels = [...labels, { obj: door, label: door.label }];
    expect(ids(labelsToDraw(plazaLabels, [100, 100], { whole: false, radius: 80 }))).toEqual(['a', 'b', 'c', 'door-sanctum']);
    expect(ids(labelsToDraw(plazaLabels, [100, 100], { whole: false, radius: 80, near: { max: 1 } }))).toEqual(['a', 'door-sanctum']);
  });

  it('只有開發者小房間設了「靠近才顯示」，其他場景照舊', () => {
    for (const [id, scene] of Object.entries(content.scenes)) {
      if (id === 'devroom') {
        expect(scene.labels.radius).toBeGreaterThanOrEqual(content.world.reach);
        expect(scene.labels.max).toBeGreaterThanOrEqual(1);
      } else {
        expect(scene.labels, id).toBeUndefined();
      }
    }
  });
});
