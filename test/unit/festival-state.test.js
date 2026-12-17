// @ts-check
// 祭典狀態不放在廣場 UI 模組：字面值、點燈判斷、舊存檔遷移，以及讀祭典狀態的模組不再 import plaza.js。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as state from '../../public/js/game/festival-state.js';
import * as plaza from '../../public/js/game/features/plaza.js';
import { parseSave } from '../../public/js/game/save.js';
import { content } from '../helpers/content.js';
import { fixtureText } from '../helpers/save-progress.js';

const { FESTIVAL_LIT, FESTIVAL_LIT_FLAG, FINALE, FINALE_FLAG, festivalLit, PLAZA, SANCTUM } = state;

describe('festival-state', () => {
  it('場景 id 與旗標的字面值不變（存檔與 save.js 的 v3→v4 遷移靠這些字）', () => {
    expect([PLAZA, SANCTUM, FINALE, FESTIVAL_LIT]).toEqual(['plaza', 'sanctum', 'finale', 'festival-lit']);
    expect(FINALE_FLAG).toBe('sanctum/finale');
    expect(FESTIVAL_LIT_FLAG).toBe('plaza/festival-lit');
  });

  it('看完謝幕而且點過燈才算點燈', () => {
    expect(festivalLit(new Set())).toBe(false);
    expect(festivalLit(new Set([FINALE_FLAG]))).toBe(false);
    expect(festivalLit(new Set([FESTIVAL_LIT_FLAG]))).toBe(false);
    expect(festivalLit(new Set([FINALE_FLAG, FESTIVAL_LIT_FLAG]))).toBe(true);
  });

  it('plaza.js 不再轉出祭典狀態（大家都直接從 festival-state.js 讀）', () => {
    for (const name of ['festivalLit', 'PLAZA', 'SANCTUM', 'FINALE_FLAG', 'FESTIVAL_LIT', 'FESTIVAL_LIT_FLAG']) {
      expect(name in plaza, name).toBe(false);
    }
  });

  it('v3 謝幕存檔遷移後算點燈；v4 下山前的存檔還沒點燈', () => {
    const v3 = parseSave(fixtureText('v3-finale.json'), content);
    expect(festivalLit(new Set(v3?.inspected))).toBe(true);
    const v4 = parseSave(fixtureText('v4-festival-pending.json'), content);
    expect(festivalLit(new Set(v4?.inspected))).toBe(false);
  });

  it('祭典、特效、彩蛋、收集、旅行地圖、開發者房間的門只從 festival-state.js 讀祭典狀態，不 import 廣場 UI 模組', () => {
    for (const file of ['festival.js', 'fx.js', 'eggs.js', 'collection.js', 'travelmap.js', 'devroom/door.js']) {
      const source = readFileSync(new URL(`../../public/js/game/features/${file}`, import.meta.url), 'utf8');
      expect(source, file).not.toMatch(/from '\.\.?\/plaza\.js'/);
      expect(source, file).toMatch(/from '(\.\.\/)+festival-state\.js'/);
    }
  });
});
