// 物件標籤畫哪些（render.js 的 labelsToDraw，Task FX2）：場景可以設「只在靠近時顯示」。
import { describe, expect, it } from 'vitest';
import { labelsToDraw } from '../../public/js/engine/render.js';
import { content } from '../helpers/content.js';

const L = (id, x, y) => ({ obj: { id, x, y }, label: 'obj.' + id });
const labels = [L('a', 100, 100), L('b', 130, 100), L('c', 160, 100), L('d', 400, 100)];
const ids = (list) => list.map((l) => l.obj.id);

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
