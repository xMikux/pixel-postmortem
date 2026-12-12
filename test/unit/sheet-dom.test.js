// @ts-check
// 疊在遊戲上的面板（ui/sheet.js）畫出來的 DOM：拿卡、彩蛋卡、一般面板、地圖、背包三種分頁、重播失敗。
// 用會記下每個屬性的假 DOM 跑真的 createSheet，把整個 #sheet 轉成文字比對，焦點落在哪也一起記。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import { createSheet } from '../../public/js/ui/sheet.js';
import { content, dicts } from '../helpers/content.js';
import { dump, fakeDocument } from '../helpers/dom-tree.js';

/** @type {any} */
let doc;
/** @type {any} */
let saved;
beforeEach(() => {
  saved = globalThis.document;
  doc = fakeDocument();
  globalThis.document = doc;
  const root = doc.createElement('div');
  root.id = 'sheet';
  root.hidden = true;
  doc.body.append(root);
  for (const [tag, id] of [['h2', 'sheet-title'], ['button', 'sheet-close'], ['div', 'sheet-tabs'], ['div', 'sheet-body'], ['footer', 'sheet-foot']]) {
    const n = doc.createElement(tag);
    n.id = id;
    root.append(n);
  }
  const opener = doc.createElement('button');
  opener.id = 'opener';
  doc.body.append(opener);
  opener.focus();
});
afterEach(() => {
  vi.restoreAllMocks();
  globalThis.document = saved;
});

/** 整個 #sheet，加上焦點在誰身上。 */
function view() {
  const focus = doc.activeElement;
  const where = focus?.id || focus?.dataset?.page || focus?.dataset?.room || focus?.textContent || '(none)';
  return [...dump(doc.getElementById('sheet')), `focus: ${where}`].join('\n');
}

const cardIds = Object.keys(content.cards);
const sheetOf = (lang = 'zh-TW') => createSheet(createI18n(dicts, lang), content);

describe('直接觸碰畫布開啟面板的保護', () => {
  it('前 300 ms 攔截觸控啟動及背景觸控，滑鼠和鍵盤可立即啟動', () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const sheet = sheetOf();
    const root = doc.getElementById('sheet');
    const preventDefault = vi.fn();
    const stopPropagation = vi.fn();
    const click = (/** @type {string} */ pointerType) => root.fire('click', { pointerType, preventDefault, stopPropagation });
    sheet.showPanel({ kind: 'demo', title: 'Demo', nodes: [] });
    sheet.guardOpeningTouch();

    click('mouse');
    click(''); // 鍵盤產生的 click 沒有 pointerType
    expect(preventDefault).not.toHaveBeenCalled();
    expect(stopPropagation).not.toHaveBeenCalled();

    clock.mockReturnValue(1299);
    root.fire('touchstart', { preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    click('touch');
    expect(preventDefault).toHaveBeenCalledTimes(2);
    expect(stopPropagation).toHaveBeenCalledOnce();
    root.fire('pointerdown', { pointerType: 'touch', preventDefault, stopPropagation });
    expect(preventDefault).toHaveBeenCalledTimes(3);
    expect(stopPropagation).toHaveBeenCalledTimes(2);
    expect(sheet.isOpen).toBe(true);

    clock.mockReturnValue(1300);
    root.fire('touchstart', { preventDefault });
    click('touch');
    expect(preventDefault).toHaveBeenCalledTimes(3);
    expect(stopPropagation).toHaveBeenCalledTimes(2);
    root.fire('pointerdown', { pointerType: 'touch' });
    expect(sheet.isOpen).toBe(false);
  });

  it('關著時啟用保護不會影響下次開啟，換面板也會重置', () => {
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    const sheet = sheetOf();
    const root = doc.getElementById('sheet');
    const preventDefault = vi.fn();
    const open = () => sheet.showPanel({ kind: 'demo', title: 'Demo', nodes: [] });
    sheet.guardOpeningTouch();
    open();
    root.fire('touchstart', { preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
    sheet.guardOpeningTouch();
    open();
    root.fire('touchstart', { preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
  });
});

describe('面板的 DOM', () => {
  it('底部連結加入 Tab 循環，預設動作與 Esc 仍是原本的按鈕', () => {
    const sheet = sheetOf();
    const foot = doc.getElementById('sheet-foot');
    const footLink = doc.createElement('a');
    footLink.href = 'https://example.org/';
    const back = vi.fn();
    const open = () => sheet.showPanel({ kind: 'demo', title: '', nodes: [], footLink, buttons: [{ label: '返回', onClick: back }] });
    open();
    const button = foot.querySelector('button');
    expect(foot.children).toEqual([footLink, button]);
    expect(doc.getElementById('sheet-close').hidden).toBe(true);
    expect(doc.activeElement).toBe(button);
    // 假 DOM 沒有瀏覽器內建的 tabIndex。
    button.tabIndex = footLink.tabIndex = 0;
    const tab = (/** @type {boolean} */ shiftKey) => doc.listeners.keydown[0]({ key: 'Tab', shiftKey, preventDefault() {} });
    tab(false);
    expect(doc.activeElement).toBe(footLink);
    tab(true);
    expect(doc.activeElement).toBe(button);
    sheet.dismiss();
    expect(back).toHaveBeenCalledOnce();
    open();
    expect(sheet.activateDefault()).toBe(true);
    expect(back).toHaveBeenCalledTimes(2);
  });

  it('底部只有連結時仍保留右上關閉鈕', () => {
    const sheet = sheetOf();
    const footLink = doc.createElement('a');
    footLink.href = 'https://example.org/';
    sheet.showPanel({ kind: 'demo', title: '', nodes: [], footLink });
    const close = doc.getElementById('sheet-close');
    expect(doc.getElementById('sheet-foot').hidden).toBe(false);
    expect(close.hidden).toBe(false);
    expect(doc.activeElement).toBe(close);
    expect(sheet.activateDefault()).toBe(false);
  });

  it('拿到兩張證據卡：一張一張看，收完執行 then', () => {
    const sheet = sheetOf();
    const then = vi.fn();
    sheet.showCards(cardIds.slice(0, 2), then);
    expect(view()).toMatchInlineSnapshot(`
      "<div hidden=false id="sheet" onclick×1 onpointerdown×1 ontouchstart×1>
        <h2 id="sheet-title">
          "拿到證據卡"
        <button hidden=true id="sheet-close" onclick×1>
          "關閉"
        <div hidden=true id="sheet-tabs">
        <div id="sheet-body" scrollTop=0>
          <article className="ev-card" data-card="ev-nextchat">
            <h3>
              "NextChat 被打通了"
            <p>
              "攻擊者的入口，是使用者部署在東京共享叢集、還在運作的舊版 NextChat v2.16.1。CVE-2026-7644 是 MCP 功能的授權不當，攻擊者藉此在容器裡取得程式執行權。"
            <ul className="ev-sources" [aria-label]="來源">
              <li>
                "Zeabur〈Zeabur 2026 年八月資安事件〉（2026-09-07） "
                <a href="https://zeabur.com/zh-TW/blogs/august-2026-security-incident" rel="noopener noreferrer" target="_blank">
                  "原文"
                <a href="https://web.archive.org/web/20261203054405/https://zeabur.com/zh-TW/blogs/august-2026-security-incident" rel="noopener noreferrer" target="_blank">
                  "Wayback 備份"
              <li>
                "NVD〈CVE-2026-7644 Detail〉（NIST） "
                <a href="https://nvd.nist.gov/vuln/detail/CVE-2026-7644" rel="noopener noreferrer" target="_blank">
                  "原文"
                <a href="https://web.archive.org/web/20260614051422/https://nvd.nist.gov/vuln/detail/CVE-2026-7644" rel="noopener noreferrer" target="_blank">
                  "Wayback 備份"
        <footer hidden=false id="sheet-foot">
          <button className="px-btn" type="button" onclick×1>
            "收進背包"
      focus: 收進背包"
    `);
    doc.getElementById('sheet-foot').children[0].click();
    expect(view()).toMatchInlineSnapshot(`
      "<div hidden=false id="sheet" onclick×1 onpointerdown×1 ontouchstart×1>
        <h2 id="sheet-title">
          "拿到證據卡"
        <button hidden=true id="sheet-close" onclick×1>
          "關閉"
        <div hidden=true id="sheet-tabs">
        <div id="sheet-body" scrollTop=0>
          <article className="ev-card" data-card="ev-adminkey">
            <h3>
              "團隊管理員的 Legacy API Key"
            <p>
              "共享叢集允許跨專案的私有網路連線，攻擊者從容器連到平台的路由快取，裡面同時存著很多把 Legacy API Key。批次測試後，篩出一把還有效的團隊管理員金鑰：不支援 scope（權限範圍），也沒有到期日。事後 Zeabur 已清除舊快取中的憑證。"
            <ul className="ev-sources" [aria-label]="來源">
              <li>
                "Zeabur〈Zeabur 2026 年八月資安事件〉（2026-09-07） "
                <a href="https://zeabur.com/zh-TW/blogs/august-2026-security-incident" rel="noopener noreferrer" target="_blank">
                  "原文"
                <a href="https://web.archive.org/web/20261203054405/https://zeabur.com/zh-TW/blogs/august-2026-security-incident" rel="noopener noreferrer" target="_blank">
                  "Wayback 備份"
        <footer hidden=false id="sheet-foot">
          <button className="px-btn" type="button" onclick×1>
            "收進背包"
      focus: 收進背包"
    `);
    doc.getElementById('sheet-foot').children[0].click();
    expect(then).toHaveBeenCalledTimes(1);
    expect(view()).toMatchInlineSnapshot(`
      "<div hidden=true id="sheet" onclick×1 onpointerdown×1 ontouchstart×1>
        <h2 id="sheet-title">
          "拿到證據卡"
        <button hidden=true id="sheet-close" onclick×1>
          "關閉"
        <div hidden=true id="sheet-tabs">
        <div id="sheet-body" scrollTop=0>
          <article className="ev-card" data-card="ev-adminkey">
            <h3>
              "團隊管理員的 Legacy API Key"
            <p>
              "共享叢集允許跨專案的私有網路連線，攻擊者從容器連到平台的路由快取，裡面同時存著很多把 Legacy API Key。批次測試後，篩出一把還有效的團隊管理員金鑰：不支援 scope（權限範圍），也沒有到期日。事後 Zeabur 已清除舊快取中的憑證。"
            <ul className="ev-sources" [aria-label]="來源">
              <li>
                "Zeabur〈Zeabur 2026 年八月資安事件〉（2026-09-07） "
                <a href="https://zeabur.com/zh-TW/blogs/august-2026-security-incident" rel="noopener noreferrer" target="_blank">
                  "原文"
                <a href="https://web.archive.org/web/20261203054405/https://zeabur.com/zh-TW/blogs/august-2026-security-incident" rel="noopener noreferrer" target="_blank">
                  "Wayback 備份"
        <footer hidden=false id="sheet-foot">
          <button className="px-btn" type="button" onclick×1>
            "收進背包"
      focus: opener"
    `);
  });

  it('英文的證據卡（來源有英文版就用英文版）', () => {
    const sheet = sheetOf('en');
    const withEn = cardIds.find((id) => content.cards[id].sources.some((/** @type {string} */ k) => content.sources[k].en)) ?? cardIds[0];
    expect(dump(sheet.cardElement(withEn)).join('\n')).toMatchInlineSnapshot(`
      "<article className="ev-card" data-card="ev-nextchat">
        <h3>
          "NextChat breached"
        <p>
          "The way in was an old NextChat v2.16.1 that a user had deployed on the Tokyo shared cluster and left running. CVE-2026-7644 is an improper authorization flaw in its MCP feature, which let the attacker run their own code inside the container."
        <ul className="ev-sources" [aria-label]="Sources">
          <li>
            "Zeabur, August 2026 security incident report (Sep 7, 2026) "
            <a href="https://zeabur.com/blogs/august-2026-security-incident" rel="noopener noreferrer" target="_blank">
              "Original"
            <a href="https://web.archive.org/web/20261202033916/https://zeabur.com/blogs/august-2026-security-incident" rel="noopener noreferrer" target="_blank">
              "Wayback copy"
          <li>
            "NVD, \\"CVE-2026-7644 Detail\\" (NIST) "
            <a href="https://nvd.nist.gov/vuln/detail/CVE-2026-7644" rel="noopener noreferrer" target="_blank">
              "Original"
            <a href="https://web.archive.org/web/20260614051422/https://nvd.nist.gov/vuln/detail/CVE-2026-7644" rel="noopener noreferrer" target="_blank">
              "Wayback copy""
    `);
  });

  it('彩蛋卡、一般面板（兩顆按鈕）、重播失敗', () => {
    const sheet = sheetOf();
    sheet.showEgg({ title: 'ui.eggTag', body: 'ui.mapNote' });
    expect(view()).toMatchInlineSnapshot(`
      "<div hidden=false id="sheet" onclick×1 onpointerdown×1 ontouchstart×1>
        <h2 id="sheet-title">
          "彩蛋"
        <button hidden=true id="sheet-close" onclick×1>
          "關閉"
        <div hidden=true id="sheet-tabs">
        <div id="sheet-body" scrollTop=0>
          <article className="ev-card is-egg">
            <h3>
              "彩蛋"
            <p>
              "解開的房間可以直接過去。"
        <footer hidden=false id="sheet-foot">
          <button className="px-btn" type="button" onclick×1>
            "關閉"
      focus: 關閉"
    `);
    const node = doc.createElement('p');
    node.textContent = 'panel body';
    sheet.showPanel({ kind: 'demo', title: 'Demo', nodes: [node], className: 'demo-body', buttons: [{ label: 'A' }, { label: 'B', primary: false, escape: true }] });
    expect(view()).toMatchInlineSnapshot(`
      "<div hidden=false id="sheet" onclick×1 onpointerdown×1 ontouchstart×1>
        <h2 id="sheet-title">
          "Demo"
        <button hidden=true id="sheet-close" onclick×1>
          "關閉"
        <div hidden=true id="sheet-tabs">
        <div id="sheet-body" scrollTop=0>
          <div className="sheet-panel-body demo-body">
            <p>
              "panel body"
        <footer hidden=false id="sheet-foot">
          <button className="px-btn" type="button" onclick×1>
            "A"
          <button className="plain-btn" type="button" onclick×1>
            "B"
      focus: A"
    `);
    sheet.showLost('reason text', { retry: vi.fn(), leave: vi.fn() });
    expect(view()).toMatchInlineSnapshot(`
      "<div hidden=false id="sheet" onclick×1 onpointerdown×1 ontouchstart×1>
        <h2 id="sheet-title">
          "重播中斷"
        <button hidden=true id="sheet-close" onclick×1>
          "關閉"
        <div hidden=true id="sheet-tabs">
        <div id="sheet-body" scrollTop=0>
          <p className="sheet-note">
            "reason text"
          <p className="sheet-note">
            "已拿到的證據卡都會保留，隨時可以重來。"
        <footer hidden=false id="sheet-foot">
          <button className="plain-btn" type="button" onclick×1>
            "先離開"
          <button className="px-btn" type="button" onclick×1>
            "重來"
      focus: 重來"
    `);
  });

  it('地圖：上鎖、解開、這裡、解完', () => {
    const sheet = sheetOf();
    sheet.showMap({
      groups: [
        { title: 'Chapter 1', rooms: [
          { id: 'r1', name: 'Room 1', unlocked: true, solved: true, here: false },
          { id: 'r2', name: 'Room 2', unlocked: true, solved: false, here: true },
        ] },
        { title: 'Chapter 2', rooms: [
          { id: 'r3', name: 'Room 3', unlocked: true, solved: false, here: false },
          { id: 'r4', name: 'Room 4', unlocked: false, solved: false, here: false },
        ] },
      ],
      onPick: vi.fn(),
    });
    expect(view()).toMatchInlineSnapshot(`
      "<div hidden=false id="sheet" onclick×1 onpointerdown×1 ontouchstart×1>
        <h2 id="sheet-title">
          "地圖"
        <button hidden=false id="sheet-close" onclick×1>
          "關閉"
        <div hidden=true id="sheet-tabs">
        <div id="sheet-body" scrollTop=0>
          <p className="sheet-note">
            "解開的房間可以直接過去。"
          <h3 className="map-chapter">
            "Chapter 1"
          <button className="map-room" disabled=false type="button" data-room="r1" onclick×1>
            <span>
              "Room 1"
            <span className="map-state is-solved">
              "已解開"
          <button className="map-room is-here" disabled=true type="button" data-room="r2" onclick×1>
            <span>
              "Room 2"
            <span className="map-state">
              "你在這裡"
          <h3 className="map-chapter">
            "Chapter 2"
          <button className="map-room" disabled=false type="button" data-room="r3" onclick×1>
            <span>
              "Room 3"
            <span className="map-state">
          <button className="map-room" disabled=true type="button" data-room="r4" onclick×1>
            <span>
              "🔒 Room 4"
            <span className="map-state">
              "還沒解開"
        <footer hidden=true id="sheet-foot">
      focus: sheet-close"
    `);
  });

  it('地圖：點可選的房間，先關面板、還焦點，再把房間 ID 交給 onPick', () => {
    const sheet = sheetOf();
    /** @type {{ room: string, hidden: boolean, focus: unknown }[]} */
    const seen = [];
    const onPick = vi.fn((/** @type {string} */ room) => seen.push({ room, hidden: doc.getElementById('sheet').hidden, focus: doc.activeElement }));
    sheet.showMap({ groups: [{ title: 'C', rooms: [
      { id: 'r1', name: 'Room 1', unlocked: true, solved: false, here: false },
      { id: 'r2', name: 'Room 2', unlocked: false, solved: false, here: false },
    ] }], onPick });
    const rooms = doc.getElementById('sheet-body').children.filter((/** @type {any} */ n) => n.dataset?.room);
    rooms.find((/** @type {any} */ n) => n.dataset.room === 'r2').click();
    expect(onPick).not.toHaveBeenCalled();
    rooms.find((/** @type {any} */ n) => n.dataset.room === 'r1').click();
    expect(seen).toEqual([{ room: 'r1', hidden: true, focus: doc.getElementById('opener') }]);
  });

  it('建好之後切語言：公開的 cardElement 用現在的語言取來源連結', () => {
    const i18n = createI18n(dicts, 'zh-TW');
    const sheet = createSheet(i18n, content);
    const withEn = cardIds.find((id) => content.cards[id].sources.some((/** @type {string} */ k) => content.sources[k].en)) ?? cardIds[0];
    const source = content.sources[content.cards[withEn].sources.find((/** @type {string} */ k) => content.sources[k].en)];
    const href = () => dump(sheet.cardElement(withEn)).join('\n').match(/<a href="([^"]+)"/)?.[1];
    expect(href()).toBe(source.url);
    i18n.setLang('en');
    expect(href()).toBe(source.en.url);
    expect(source.en.url).not.toBe(source.url);
  });

  it('背包：證據、小龍、功能模組加的分頁', () => {
    const sheet = sheetOf();
    const render = vi.fn((/** @type {any} */ body) => body.append('custom page'));
    sheet.showBag({
      cards: [{ id: cardIds[0], have: true, room: 'Lobby' }, { id: cardIds[1], have: false, room: 'Cache' }],
      dragon: { card: { title: 'ui.eggTag', body: 'ui.mapNote' }, clues: [{ label: 'ui.here', body: 'ui.solved', found: true }, { label: 'ui.leave', body: 'ui.retry', found: false }] },
      pages: [{ id: 'extra', label: 'Extra', render }],
    });
    expect(view()).toMatchInlineSnapshot(`
      "<div hidden=false id="sheet" onclick×1 onpointerdown×1 ontouchstart×1>
        <h2 id="sheet-title">
          "背包"
        <button hidden=false id="sheet-close" onclick×1>
          "關閉"
        <div hidden=false id="sheet-tabs">
          <button className="tab-btn" type="button" [aria-selected]="true" [role]="tab" data-page="evidence" onclick×1>
            "證據"
          <button className="tab-btn" type="button" [aria-selected]="false" [role]="tab" data-page="dragon" onclick×1>
            "小龍"
          <button className="tab-btn" type="button" [aria-selected]="false" [role]="tab" data-page="extra" onclick×1>
            "Extra"
        <div id="sheet-body" scrollTop=0>
          <p className="sheet-note">
            "收集了 1 / 2 張"
          <article className="ev-card" data-card="ev-nextchat">
            <h3>
              "NextChat 被打通了"
            <p>
              "攻擊者的入口，是使用者部署在東京共享叢集、還在運作的舊版 NextChat v2.16.1。CVE-2026-7644 是 MCP 功能的授權不當，攻擊者藉此在容器裡取得程式執行權。"
            <ul className="ev-sources" [aria-label]="來源">
              <li>
                "Zeabur〈Zeabur 2026 年八月資安事件〉（2026-09-07） "
                <a href="https://zeabur.com/zh-TW/blogs/august-2026-security-incident" rel="noopener noreferrer" target="_blank">
                  "原文"
                <a href="https://web.archive.org/web/20261203054405/https://zeabur.com/zh-TW/blogs/august-2026-security-incident" rel="noopener noreferrer" target="_blank">
                  "Wayback 備份"
              <li>
                "NVD〈CVE-2026-7644 Detail〉（NIST） "
                <a href="https://nvd.nist.gov/vuln/detail/CVE-2026-7644" rel="noopener noreferrer" target="_blank">
                  "原文"
                <a href="https://web.archive.org/web/20260614051422/https://nvd.nist.gov/vuln/detail/CVE-2026-7644" rel="noopener noreferrer" target="_blank">
                  "Wayback 備份"
          <article className="ev-card is-missing">
            <h3>
              "？？？"
            <span className="ev-room">
              "線索在「Cache」"
        <footer hidden=true id="sheet-foot">
      focus: sheet-close"
    `);
    const tabs = doc.getElementById('sheet-tabs').children;
    tabs[1].click();
    expect(view()).toMatchInlineSnapshot(`
      "<div hidden=false id="sheet" onclick×1 onpointerdown×1 ontouchstart×1>
        <h2 id="sheet-title">
          "背包"
        <button hidden=false id="sheet-close" onclick×1>
          "關閉"
        <div hidden=false id="sheet-tabs">
          <button className="tab-btn" type="button" [aria-selected]="false" [role]="tab" data-page="evidence" onclick×1>
            "證據"
          <button className="tab-btn" type="button" [aria-selected]="true" [role]="tab" data-page="dragon" onclick×1>
            "小龍"
          <button className="tab-btn" type="button" [aria-selected]="false" [role]="tab" data-page="extra" onclick×1>
            "Extra"
        <div id="sheet-body" scrollTop=0>
          <article className="ev-card is-egg">
            <h3>
              "彩蛋"
            <p>
              "解開的房間可以直接過去。"
          <article className="ev-card is-egg">
            <h3>
              "你在這裡"
            <p>
              "已解開"
          <article className="ev-card is-egg is-missing">
            <h3>
              "？？？"
        <footer hidden=true id="sheet-foot">
      focus: sheet-close"
    `);
    tabs[2].click();
    expect(view()).toMatchInlineSnapshot(`
      "<div hidden=false id="sheet" onclick×1 onpointerdown×1 ontouchstart×1>
        <h2 id="sheet-title">
          "背包"
        <button hidden=false id="sheet-close" onclick×1>
          "關閉"
        <div hidden=false id="sheet-tabs">
          <button className="tab-btn" type="button" [aria-selected]="false" [role]="tab" data-page="evidence" onclick×1>
            "證據"
          <button className="tab-btn" type="button" [aria-selected]="false" [role]="tab" data-page="dragon" onclick×1>
            "小龍"
          <button className="tab-btn" type="button" [aria-selected]="true" [role]="tab" data-page="extra" onclick×1>
            "Extra"
        <div id="sheet-body" scrollTop=0>
          "custom page"
        <footer hidden=true id="sheet-foot">
      focus: sheet-close"
    `);
  });

  it('背包：沒有小龍分頁', () => {
    const sheet = sheetOf('en');
    sheet.showBag({ cards: [{ id: cardIds[2], have: false, room: 'Lobby' }], dragon: null });
    expect(view()).toMatchInlineSnapshot(`
      "<div hidden=false id="sheet" onclick×1 onpointerdown×1 ontouchstart×1>
        <h2 id="sheet-title">
          "Bag"
        <button hidden=false id="sheet-close" onclick×1>
          "Close"
        <div hidden=false id="sheet-tabs">
          <button className="tab-btn" type="button" [aria-selected]="true" [role]="tab" data-page="evidence" onclick×1>
            "Evidence"
        <div id="sheet-body" scrollTop=0>
          <p className="sheet-note">
            "0 / 1 collected"
          <article className="ev-card is-missing">
            <h3>
              "???"
            <span className="ev-room">
              "Look in Lobby"
        <footer hidden=true id="sheet-foot">
      focus: sheet-close"
    `);
  });
});
