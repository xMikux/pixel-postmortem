// @ts-check
// 鍵盤操作（FX28 B5、B6）：面板開著時 Tab 在面板裡繞圈；標題畫面的角色格是標準 radiogroup，方向鍵換角色。
import { describe, expect, it } from 'vitest';
import { trapIndex } from '../../public/js/ui/sheet.js';
import { radioStep } from '../../public/js/ui/title.js';

describe('trapIndex：面板的焦點圈（aria-modal）', () => {
  it('焦點在面板外：Tab 到第一個、Shift+Tab 到最後一個', () => {
    expect(trapIndex(4, -1, false)).toBe(0);
    expect(trapIndex(4, -1, true)).toBe(3);
  });

  it('最後一個按 Tab 回到第一個；第一個按 Shift+Tab 到最後一個', () => {
    expect(trapIndex(4, 3, false)).toBe(0);
    expect(trapIndex(4, 0, true)).toBe(3);
    expect(trapIndex(1, 0, false)).toBe(0);
    expect(trapIndex(1, 0, true)).toBe(0);
  });

  it('中間的照常交給瀏覽器；面板裡沒有可聚焦的東西也不處理', () => {
    expect(trapIndex(4, 1, false)).toBe(-1);
    expect(trapIndex(4, 2, true)).toBe(-1);
    expect(trapIndex(0, -1, false)).toBe(-1);
  });
});

describe('radioStep：角色格的方向鍵', () => {
  it('右、下往後；左、上往前；頭尾相接', () => {
    expect(radioStep(12, 0, 'ArrowRight')).toBe(1);
    expect(radioStep(12, 0, 'ArrowDown')).toBe(1);
    expect(radioStep(12, 11, 'ArrowRight')).toBe(0);
    expect(radioStep(12, 0, 'ArrowLeft')).toBe(11);
    expect(radioStep(12, 5, 'ArrowUp')).toBe(4);
  });

  it('Home、End 到頭尾；其他鍵不管', () => {
    expect(radioStep(12, 5, 'Home')).toBe(0);
    expect(radioStep(12, 5, 'End')).toBe(11);
    expect(radioStep(12, 5, 'Tab')).toBeNull();
    expect(radioStep(12, 5, ' ')).toBeNull();
    expect(radioStep(0, 0, 'ArrowRight')).toBeNull();
  });
});
