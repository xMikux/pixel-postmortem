// 介面修正（試玩回饋）：對話框打字、面板的關閉鈕與焦點、新道具列、預設名牌。
import { describe, expect, it } from 'vitest';
import { content, dicts } from '../helpers/content.js';
import { createI18n } from '../../public/js/engine/i18n.js';
import { KINDS, DRAGON_KIND } from '../../public/js/game/progress.js';
import { createDialogBox } from '../../public/js/ui/dialog.js';
import { $, add, en, fakeDoc, FakeElement, footLabels, useFakePage, zh } from '../helpers/ui-page.js';

useFakePage();

// ── 打字機不先露出上一段的全文 ──
describe('對話框一打開就從第一個字開始打', () => {
  const els = () => ({
    root: new FakeElement(), speaker: new FakeElement(), portrait: new FakeElement('img'),
    text: new FakeElement('p'), next: new FakeElement(),
  });

  it('第二次打開時，第一幀不會留著上一段的字', () => {
    const e = els();
    const box = createDialogBox(e, { reduced: () => false, onClose: () => {} });
    box.show({ speaker: 'A', portrait: null, lines: ['第一段對話的全文'] }, 0);
    box.render(10_000); // 打完
    expect(e.text.textContent).toBe('第一段對話的全文');
    box.close();
    expect(e.text.textContent).toBe('');
    box.show({ speaker: 'A', portrait: null, lines: ['第一段對話的全文'] }, 20_000);
    expect(e.root.hidden).toBe(false);
    expect(e.text.textContent).toBe(''); // 修之前這裡是整段全文
    box.render(20_000 + 100); // 0.1 秒＝3 個字
    expect(e.text.textContent).toBe('第一段');
  });

  it('還開著的時候換一段新的（afterDialog 接下一段）也從頭打', () => {
    const e = els();
    const box = createDialogBox(e, { reduced: () => false, onClose: () => {} });
    box.show({ speaker: '', portrait: null, lines: ['很長很長的一句'] }, 0);
    box.render(5_000);
    box.show({ speaker: '', portrait: null, lines: ['下一句'] }, 6_000);
    expect(e.text.textContent).toBe('');
  });

  it('減少動態效果時一打開就是全文', () => {
    const e = els();
    const box = createDialogBox(e, { reduced: () => true, onClose: () => {} });
    box.show({ speaker: '', portrait: null, lines: ['全文'] }, 0);
    expect(e.text.textContent).toBe('全文');
  });
});

// ── 一個面板只有一個關閉鈕；空白鍵／Esc／點擊都能關 ──
describe('彩蛋面板只有一個關閉鈕', async () => {
  const { createSheet } = await import('../../public/js/ui/sheet.js');

  it('底下有「關閉」時藏起右上角的關閉鈕，焦點在底下那顆', () => {
    const i18n = zh();
    const sheet = createSheet(i18n, content);
    sheet.showPanel({ kind: 'egg', title: '彩蛋', nodes: [], buttons: [{ label: i18n.t('ui.close') }] });
    expect($('sheet-close').hidden).toBe(true);
    expect(footLabels()).toEqual([i18n.t('ui.close')]);
    expect(fakeDoc.activeElement).toBe($('sheet-foot').children[0]);
  });

  it('龍的專屬卡（showEgg）也只有一個關閉', () => {
    const sheet = createSheet(zh(), content);
    sheet.showEgg(content.dragon?.card ?? { title: 'x', body: 'y' });
    expect($('sheet-close').hidden).toBe(true);
    expect($('sheet-foot').children).toHaveLength(1);
  });

  it('底下有按鈕（不管叫什麼，例如設定的「回選單」）右上角的關閉鈕就藏起來；只有右上關閉的面板（地圖）照舊有，換面板時也會再出現', () => {
    const i18n = zh();
    const sheet = createSheet(i18n, content);
    sheet.showPanel({ kind: 'egg', title: '彩蛋', nodes: [], buttons: [{ label: i18n.t('ui.close') }] });
    sheet.close();
    sheet.showPanel({ kind: 'settings', title: '設定', nodes: [], buttons: [{ label: i18n.t('ui.backToMenu'), onClick: () => {} }] });
    expect($('sheet-close').hidden).toBe(true);
    sheet.close();
    sheet.showMap({ groups: [], onPick: () => {} });
    expect($('sheet-close').hidden).toBe(false);
  });

  it('點底下的關閉、Esc（dismiss）、空白鍵（沒有聚焦控制項時按預設按鈕）都會關', () => {
    const i18n = zh();
    const sheet = createSheet(i18n, content);
    const open = () => sheet.showPanel({ kind: 'egg', title: '彩蛋', nodes: [], buttons: [{ label: i18n.t('ui.close') }] });
    open();
    $('sheet-foot').children[0].click();
    expect(sheet.isOpen).toBe(false);
    open();
    sheet.dismiss();
    expect(sheet.isOpen).toBe(false);
    open();
    fakeDoc.activeElement = fakeDoc.body; // 點過卡片的字，焦點離開按鈕
    expect(sheet.activateDefault()).toBe(true);
    expect(sheet.isOpen).toBe(false);
  });

  it('只有右上關閉鈕的面板（地圖）沒有預設動作，空白鍵不會把它關掉', () => {
    const sheet = createSheet(zh(), content);
    sheet.showMap({ groups: [], onPick: () => {} });
    expect(sheet.activateDefault()).toBe(false);
    expect(sheet.isOpen).toBe(true);
  });
});

// ── 滑鼠點過的 HUD 按鈕不留焦點 ──
describe('面板關掉後焦點不還給滑鼠點過的 HUD 按鈕', async () => {
  const { createSheet } = await import('../../public/js/ui/sheet.js');
  const { keyBelongsToControl } = await import('../../public/js/engine/input.js');

  it('滑鼠點「地圖」→ 關掉：焦點不回到地圖按鈕', () => {
    const sheet = createSheet(zh(), content);
    const btn = $('map-btn');
    btn.focus();
    btn.focusVisible = false; // 滑鼠點的
    sheet.showMap({ groups: [], onPick: () => {} });
    sheet.dismiss();
    expect(fakeDoc.activeElement).not.toBe(btn);
  });

  it('用鍵盤 Tab 過去再按的：關掉後焦點照樣還回去', () => {
    const sheet = createSheet(zh(), content);
    const btn = $('map-btn');
    btn.focus();
    btn.focusVisible = true;
    sheet.showMap({ groups: [], onPick: () => {} });
    sheet.dismiss();
    expect(fakeDoc.activeElement).toBe(btn);
  });

  it('標題畫面上的按鈕（不在 #app 裡）照樣還焦點', () => {
    const sheet = createSheet(zh(), content);
    const btn = $('btn-settings');
    btn.focus();
    sheet.showPanel({ kind: 'settings', title: '設定', nodes: [] });
    sheet.dismiss();
    expect(fakeDoc.activeElement).toBe(btn);
  });

  it('空白鍵：滑鼠點過的 HUD 按鈕交給遊戲；用鍵盤移過去的、面板裡的按鈕、文字欄位交給元素自己', () => {
    const btn = $('map-btn');
    btn.focus();
    btn.focusVisible = false;
    expect(keyBelongsToControl(btn)).toBe(false);
    btn.focusVisible = true;
    expect(keyBelongsToControl(btn)).toBe(true);
    expect(keyBelongsToControl(add($('sheet-foot'), 'button'))).toBe(true);
    expect(keyBelongsToControl(add($('sheet-body'), 'input'))).toBe(true);
    expect(keyBelongsToControl(add($('app'), 'textarea'))).toBe(true);
    expect(keyBelongsToControl(fakeDoc.body)).toBe(false);
    expect(keyBelongsToControl(null)).toBe(false);
  });
});

// ── 新道具列 ──
describe('找到彩蛋時的新道具列', async () => {
  const { unlockList } = await import('../../public/js/game/features/eggs.js');
  const items = content.eggs.items;
  const pick = (...ids) => ids.map((id) => items.find((it) => it.id === id));
  const texts = (node) => typeof node === 'string' ? [node] : node.childNodes.flatMap(texts); // 每個節點自己的字（不含子節點）

  for (const make of [zh, en]) {
    it(`兩樣：標題寫一次數量、每樣一格、只有自動舉起的那樣標「舉著」、說明只出現一次（${make().lang}）`, () => {
      const i18n = make();
      const ctx = { t: i18n.t, sprites: null };
      const box = unlockList(ctx, pick('candyapple', 'capsule'), 'capsule');
      const [head, list, note] = box.children;
      expect(head.textContent).toBe(i18n.t('eggs.unlock.headMany', { n: 2 }));
      expect(list.children.map((li) => li.dataset.item)).toEqual(['candyapple', 'capsule']);
      expect(list.children[0].children.map((c) => c.textContent)).toEqual(['', i18n.t('eggs.item.candyapple')]);
      expect(list.children[1].children.at(-1).textContent).toBe(i18n.t('eggs.items.holding'));
      expect(note.textContent).toBe(i18n.t('eggs.unlock.note'));
      const own = texts(box);
      expect(own.filter((x) => x === i18n.t('eggs.unlock.note'))).toHaveLength(1); // 說明只有一次
      expect(own.filter((x) => x === i18n.t('eggs.items.holding'))).toHaveLength(1); // 「舉著」只有一樣
    });

    it(`一樣：標題不寫數量（${make().lang}）`, () => {
      const i18n = make();
      const box = unlockList({ t: i18n.t, sprites: null }, pick('straw'), 'straw');
      expect(box.children[0].textContent).toBe(i18n.t('eggs.unlock.head'));
      expect(box.children[1].children).toHaveLength(1);
    });
  }

  it('舊的長句（每樣都重複「拿到道具……」）已經拿掉，新字串中英都有', () => {
    for (const lang of ['zh-TW', 'en']) {
      const i18n = createI18n(dicts, lang);
      expect(i18n.has('eggs.itemUnlocked')).toBe(false);
      for (const key of ['eggs.unlock.head', 'eggs.unlock.headMany', 'eggs.unlock.note']) expect(i18n.has(key)).toBe(true);
    }
  });
});

// ── 沒取名就用角色的預設名 ──
describe('沒取名時頭上名牌用角色的預設名', async () => {
  const { playerName } = await import('../../public/js/ui/title.js');

  it('每個可選角色（含小龍）中英文都有預設名，而且不重複、不超過暱稱長度', () => {
    for (const lang of ['zh-TW', 'en']) {
      const i18n = createI18n(dicts, lang);
      const names = [...KINDS, DRAGON_KIND].map((kind) => {
        expect(i18n.has(`title.defaultName.${kind}`)).toBe(true);
        return i18n.t(`title.defaultName.${kind}`);
      });
      expect(new Set(names).size).toBe(names.length);
      for (const n of names) expect(Array.from(n).length).toBeLessThanOrEqual(12);
    }
    expect(zh().t('title.defaultName.dragon')).toBe('Efina');
    expect(en().t('title.defaultName.dragon')).toBe('Efina');
  });

  it('沒填暱稱用角色的預設名；有填就用暱稱；空白不算有填', () => {
    const t = zh().t;
    expect(playerName({ kind: 'octopus', name: '' }, t)).toBe(t('title.defaultName.octopus'));
    expect(playerName({ kind: 'octopus', name: '   ' }, t)).toBe(t('title.defaultName.octopus'));
    expect(playerName({ kind: 'nope', name: '' }, t)).toBe(t('title.defaultName.robot'));
    expect(playerName({ kind: 'octopus', name: '小明' }, t)).toBe('小明');
    expect(playerName({ kind: 'cloud', name: 'efina' }, t)).toBe('efina');
    expect(playerName({ kind: 'cloud', name: '' }, en().t)).toBe('Puff');
  });

  it('標題畫面的暱稱欄提示有預設名', () => {
    expect(zh().t('title.nicknameDefault', { name: '葡萄' })).toContain('葡萄');
    expect(en().t('title.nicknameDefault', { name: 'Grape' })).toContain('Grape');
  });
});
