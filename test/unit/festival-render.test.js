// 祭典廣場：標籤繪製（hideLabel 不畫、labelOnTop 畫在名牌之上、柱子標籤挪到角色腳下）。

import { describe, expect, it } from 'vitest';
import { preparingObjects } from '../../public/js/game/features/festival.js';
import plaza from '../../public/js/game/features/plaza.js';
import { scene, sanctum, shrineObj, byId, LATE, PILLARS, fakeCtx, draw, useFakeDocument } from '../helpers/festival-ctx.js';

useFakeDocument();

describe('render.js：hideLabel 不畫、labelOnTop 畫在名牌之上', () => {
  it('遠處的常駐出口名牌只在鏡頭看得到時畫，沒有欄位的出口照舊', () => {
    const door = byId('door-sanctum');
    const ordinary = { ...door, id: 'ordinary', label: 'ordinary.exit', labelAlways: undefined };
    const center = { whole: false, camX: 222.5, viewW: 195 };
    expect(draw([door, ordinary]).map((tag) => tag.text)).toEqual([door.label]);
    expect(draw([door, ordinary], { camera: center }).map((tag) => tag.text)).toEqual([door.label]);
    expect(draw([door, ordinary], { pos: [70, 258], camera: { ...center, camX: 0 } })).toEqual([]);
  });

  it('柱子與門的標籤一直可見，結論碑升起時多一塊，謝幕後才顯示玩具標籤', () => {
    const ctx = fakeCtx({ sceneId: 'sanctum' });
    const stone = shrineObj('conclusion-stone');
    plaza.onStart(ctx);
    ctx.refreshObjects();
    const unread = draw(ctx.visible, { room: sanctum }).map((t) => t.text);
    expect(unread).not.toContain(stone.label);
    for (const pillar of PILLARS) expect(unread, pillar.id).toContain(pillar.label);
    for (const pillar of PILLARS) ctx.markInspected(pillar.id);
    ctx.refreshObjects();
    const revealed = draw(ctx.visible, { room: sanctum }).map((t) => t.text);
    expect(revealed).toContain(stone.label);
    const before = draw(preparingObjects(scene.objects), { pos: [320, 200] }).map((t) => t.text);
    for (const id of LATE) expect(before, id).not.toContain(byId(id).label);
    const after = draw(scene.objects, { pos: [320, 200] }).map((t) => t.text);
    for (const id of LATE) expect(after, id).toContain(byId(id).label);
  });

  it('站在柱子前：柱子的標籤挪到角色腳下（不蓋住角色）、畫在名牌之後、不調淡；一般標籤疊到角色時調淡', () => {
    const pillar = shrineObj('pillar-least');
    const feet = pillar.y + 22;
    const texts = draw([...sanctum.objects], { room: sanctum, pos: [pillar.x, feet], name: 'NAME' });
    const label = texts.find((t) => t.text === pillar.label);
    const tag = texts.find((t) => t.text === 'NAME');
    expect(label.order).toBeGreaterThan(tag.order);
    expect(label.alpha).toBe(1);
    expect(label.y).toBeGreaterThan(feet * 2); // 畫布 2 倍：字的中線在腳底下面
    // 站在柱子後面（標籤沒疊到身上）：標籤留在柱子腳下原位
    const behind = draw([...sanctum.objects], { room: sanctum, pos: [pillar.x, pillar.y - 20] }).find((t) => t.text === pillar.label);
    expect(behind.y).toBeLessThan((pillar.y + 2 + 12) * 2);
    expect(behind.y).toBeGreaterThan((pillar.y + 2) * 2);
    // 對照：同一個位置，拿掉 labelOnTop 就會被調淡、畫在名牌之前
    const plain = draw(sanctum.objects.map((o) => (o === pillar ? { ...o, labelOnTop: undefined } : o)), { room: sanctum, pos: [pillar.x, pillar.y + 22], name: 'NAME' });
    const faded = plain.find((t) => t.text === pillar.label);
    expect(faded.order).toBeLessThan(plain.find((t) => t.text === 'NAME').order);
    expect(faded.alpha).toBeLessThan(1);
  });

  it('標籤疊到角色時調淡，但目前選中（金色）的標籤不調淡', () => {
    const pillar = shrineObj('pillar-least');
    const objects = sanctum.objects.map((o) => (o === pillar ? { ...o, labelOnTop: undefined } : o));
    const pos = [pillar.x, pillar.y + 22];
    const idle = draw(objects, { room: sanctum, pos }).find((t) => t.text === pillar.label);
    const focused = draw(objects, { room: sanctum, pos, camera: { focus: { id: pillar.id } } }).find((t) => t.text === pillar.label);
    expect(idle.alpha).toBeLessThan(1);
    expect(focused.alpha).toBe(1);
  });
});
