// 祭典廣場：紀念碑計數、第一次謝幕的結論與反思題、柱子光暈。

import { describe, expect, it, vi } from 'vitest';
import plaza, { pillarBreath } from '../../public/js/game/features/plaza.js';
import { FINALE_FLAG } from '../../public/js/game/festival-state.js';
import { GATHER_MS, RISE_MS } from '../../public/js/game/features/plaza-effects.js';
import { blockers, canStand, pickObject } from '../../public/js/engine/world.js';
import event1208 from '../../public/js/game/features/event1208.js';
import { KEEP_KEY } from '../../public/js/game/features/achievements.js';
import { sanctum, shrineObj, byId, fakeCtx, useFakeDocument } from '../helpers/festival-ctx.js';

useFakeDocument();

describe('features/plaza.js：紀念碑、第一次謝幕', () => {
  it('紀念碑第一次：念碑文與數字的由來（四句），沒有主線時間；之後只加一、冒 +1；100 下解開成就', () => {
    const ctx = fakeCtx({ ext: { plaza: { run: { ms: 600_000, done: true } } } });
    plaza.onStart(ctx);
    const monument = byId('monument');
    expect(plaza.onInteract(ctx, monument)).toBe(true);
    expect(ctx.said).toHaveLength(1);
    const lines = ctx.said[0].lines;
    expect(lines).toHaveLength(4);
    expect(lines[2]).toBe('plaza.monument.count');
    expect(lines[3]).toBe('plaza.monument.now{"n":"34,979"}');
    expect(lines.join(' ')).not.toMatch(/yours|credits\.time|plaza\.fast/);
    for (let i = 0; i < 99; i += 1) plaza.onInteract(ctx, monument);
    expect(ctx.said).toHaveLength(1);
    expect(ctx.floats).toHaveLength(100);
    expect(JSON.parse(ctx.keepStorage.getItem(KEEP_KEY)).stone).toBe(100);
    expect(Object.keys(ctx.getSave().ext.achievements ?? {})).toContain('stone-100');
    expect(plaza.snapshot(ctx, {}).plaza.stone).toBe(34978 + 100);
  });

  it('「紀錄在繪馬架上」只在第一次調查紀念碑時提示', () => {
    const ctx = fakeCtx();
    event1208.onStart(ctx);
    const monument = byId('monument');
    const visit = () => {
      event1208.onInteract(ctx, monument);
      plaza.onInteract(ctx, monument);
      ctx.dialog.open = true;
      event1208.tick(ctx);
      ctx.dialog.open = false;
      for (let i = 0; i < 5; i += 1) event1208.tick(ctx);
    };
    visit();
    expect(ctx.toasts).toEqual(['event1208.hint']);
    visit();
    visit();
    expect(ctx.toasts).toEqual(['event1208.hint']);
  });

  it('結論、反思題：每頁只有底下一顆「下一頁」（Esc＝按它，沒有 onClose 捷徑），最後到謝幕', () => {
    const ctx = fakeCtx({ sceneId: 'sanctum', inspected: ['sanctum/pillar-verify', 'sanctum/pillar-least'], reduced: true });
    plaza.onStart(ctx);
    plaza.onInteract(ctx, shrineObj('pillar-assume'));
    const pillarPanel = ctx.panels.at(-1);
    expect(pillarPanel.kind).toBe('pillar');
    expect(pillarPanel.buttons).toHaveLength(1);
    pillarPanel.buttons[0].onClick();
    expect(ctx.panels.at(-1)).toBe(pillarPanel);
    expect(ctx.visible).toContain(shrineObj('conclusion-stone'));
    expect(ctx.toasts).toEqual(['scene.sanctum.stoneRaised']);
    plaza.onInteract(ctx, shrineObj('conclusion-stone'));
    const conclusion = ctx.panels.at(-1);
    expect(conclusion.kind).toBe('conclusion');
    expect(conclusion.buttons.map((b) => b.label)).toEqual(['plaza.next']);
    expect(conclusion.onClose).toBeUndefined();
    conclusion.buttons[0].onClick();
    const reflection = ctx.panels.at(-1);
    expect(reflection.kind).toBe('reflection');
    expect(reflection.buttons.map((b) => b.label)).toEqual(['plaza.next']);
    reflection.buttons[0].onClick();
    const credits = ctx.panels.at(-1);
    expect(credits.kind).toBe('credits');
    credits.buttons[0].onClick();
    expect(ctx.game.inspected.has(FINALE_FLAG)).toBe(true);
  });

  it('載入謝幕存檔時三根柱子全亮，從結論碑重看也一路到謝幕', () => {
    const ctx = fakeCtx({ sceneId: 'sanctum', inspected: [FINALE_FLAG] });
    plaza.onStart(ctx);
    ctx.refreshObjects();
    expect(plaza.snapshot(ctx, {}).sanctum).toMatchObject({ pillars: 3, conclusion: 'ready', finale: true });
    expect(ctx.visible).toContain(shrineObj('conclusion-stone'));
    plaza.onInteract(ctx, shrineObj('conclusion-stone'));
    const conclusion = ctx.panels.at(-1);
    expect(conclusion.kind).toBe('conclusion');
    expect(conclusion.buttons).toHaveLength(1);
    conclusion.buttons[0].onClick();
    ctx.panels.at(-1).buttons[0].onClick();
    expect(ctx.panels.at(-1).kind).toBe('credits');
    ctx.panels.at(-1).buttons[0].onClick();
    expect(ctx.getSave().ext.achievements).toBeUndefined();
  });

  it('收起最後一根柱子的面板才匯光，升完才加入點選與碰撞', () => {
    const now = 1000;
    vi.spyOn(performance, 'now').mockReturnValue(now);
    const ctx = fakeCtx({ sceneId: 'sanctum', inspected: ['sanctum/pillar-verify', 'sanctum/pillar-least'] });
    const stone = shrineObj('conclusion-stone');
    plaza.onStart(ctx);
    const getObjects = () => plaza.objects(ctx, [...sanctum.objects]);
    const checkStone = (present) => {
      const objects = getObjects();
      expect(objects.includes(stone)).toBe(present);
      expect(canStand([stone.x, stone.y - 4], sanctum, blockers({ objects }))).toBe(!present);
      expect(pickObject([stone.x, stone.y - 32], objects, 26, (obj) => obj === stone ? 64 : 39) === stone).toBe(present);
    };
    checkStone(false);
    plaza.onInteract(ctx, shrineObj('pillar-assume'));
    checkStone(false);
    ctx.panels.at(-1).buttons[0].onClick();
    expect(plaza.snapshot(ctx, {}, now).sanctum.conclusion).toBe('gathering');
    checkStone(false);
    plaza.tick(ctx, { now: now + GATHER_MS + 100, dt: 0 });
    expect(plaza.snapshot(ctx, {}, now + GATHER_MS + 100).sanctum.conclusion).toBe('rising');
    checkStone(false);
    plaza.tick(ctx, { now: now + GATHER_MS + RISE_MS, dt: 0 });
    checkStone(true);
    expect(ctx.panels.map(({ kind }) => kind)).toEqual(['pillar']);
    expect(ctx.toasts).toEqual(['scene.sanctum.stoneRaised']);
    expect(ctx.game.inspected.has(FINALE_FLAG)).toBe(false);
  });

  it('柱子腳下的光慢慢呼吸（約 5.6 秒一次），減少動態效果時是固定的亮度', () => {
    expect(pillarBreath(0, true)).toBe(0.5);
    expect(pillarBreath(123456, true)).toBe(0.5);
    const values = Array.from({ length: 60 }, (_, i) => pillarBreath(i * 100, false));
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThanOrEqual(1);
    // 半個週期約 2.8 秒：相隔 100 ms 變化很小（不是閃爍）
    for (let i = 1; i < values.length; i += 1) expect(Math.abs(values[i] - values[i - 1])).toBeLessThan(0.06);
  });
});
