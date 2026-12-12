// @ts-check
// 圖鑑的「道具」頁（egg-book.js）畫出來的 DOM：解開、上鎖、場景限定，點一下舉起來之後再比一次。
// 用會記下每個屬性的假 DOM，把整頁轉成文字比對。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import { eggList, loadState } from '../../public/js/game/eggs.js';
import { openBook } from '../../public/js/game/features/egg-book.js';
import { st } from '../../public/js/game/features/egg-state.js';
import { content, dicts } from '../helpers/content.js';
import { baseCtx } from '../helpers/fake-ctx.js';
import { fakeDocument, tree } from '../helpers/dom-tree.js';

/** @type {any} */
let doc;
/** @type {any} */
let saved;
beforeEach(() => {
  saved = globalThis.document;
  doc = fakeDocument();
  globalThis.document = doc;
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('removeEventListener', () => {});
});
afterEach(() => {
  globalThis.document = saved;
  vi.unstubAllGlobals();
});

/** 找到的彩蛋：大廳 3 個、別的場景 3 個（照資料的寫法放進 inspected 或 found）。 */
function someEggs() {
  const picked = [...eggList(content).filter((e) => e.scene === 'lobby').slice(0, 3), ...eggList(content).filter((e) => e.scene && e.scene !== 'lobby').slice(0, 3)];
  /** @type {string[]} */
  const inspected = [];
  /** @type {string[]} */
  const found = [];
  for (const e of picked) {
    if (e.ref) inspected.push(`${e.scene}/${e.ref}`);
    else if (e.flag) inspected.push(e.flag);
    else found.push(e.id);
  }
  return { inspected, found };
}

/** 圖鑑用的 ctx：面板記下來，小圖網址照名字。 @param {any} [data] */
function bookCtx(data = content) {
  const { inspected, found } = someEggs();
  st.state = loadState({ found, hat: null });
  const panels = /** @type {any[]} */ ([]);
  const ctx = baseCtx({ save: { inspected, cards: [], ext: {} }, sceneId: 'lobby', content: data });
  Object.assign(ctx, {
    t: createI18n(dicts, 'zh-TW').t, running: true, busy: false, held: new Set(), dialog: { open: false },
    sheet: { isOpen: false, showPanel: (/** @type {any} */ opts) => panels.push(opts), close: vi.fn() },
    sprites: { imageUrl: (/** @type {string} */ s) => `/sprites/${s}.png` },
    persist: vi.fn(() => true), track: vi.fn(),
  });
  return { ctx, panels };
}

describe('圖鑑的道具頁', () => {
  it('解開、上鎖、場景限定；點一下舉起來', () => {
    const { ctx, panels } = bookCtx();
    openBook(ctx, 'items');
    const pane = panels[0].nodes.find((/** @type {any} */ n) => n.className === 'egg-pane');
    expect(tree(pane)).toMatchInlineSnapshot(`
      "<div className="egg-pane" data-page="items">
        <p className="sheet-note">
          "點一下舉起來，再點一次收起來。"
        <h3 className="map-chapter">
          "通用"
        <div className="egg-items">
          <button className="egg-item" disabled=false type="button" [aria-pressed]="false" data-item="straw" onclick×1>
            <img alt="" src="/sprites/hat-straw.png">
            <strong>
              "草帽"
            <span>
          <button className="egg-item" disabled=false type="button" [aria-pressed]="false" data-item="candyapple" onclick×1>
            <img alt="" src="/sprites/hat-candyapple.png">
            <strong>
              "蘋果糖"
            <span>
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="party" onclick×1>
            <img alt="" src="/sprites/hat-party.png">
            <strong>
              "？？？"
            <span>
              "還差 3 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="takoyaki" onclick×1>
            <img alt="" src="/sprites/hat-takoyaki.png">
            <strong>
              "？？？"
            <span>
              "還差 7 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="headphones" onclick×1>
            <img alt="" src="/sprites/hat-headphones.png">
            <strong>
              "？？？"
            <span>
              "還差 11 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="goldfish" onclick×1>
            <img alt="" src="/sprites/hat-goldfish.png">
            <strong>
              "？？？"
            <span>
              "還差 15 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="hardhat" onclick×1>
            <img alt="" src="/sprites/hat-hardhat.png">
            <strong>
              "？？？"
            <span>
              "還差 19 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="magnifier" onclick×1>
            <img alt="" src="/sprites/hat-magnifier.png">
            <strong>
              "？？？"
            <span>
              "還差 23 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="fox" onclick×1>
            <img alt="" src="/sprites/hat-fox.png">
            <strong>
              "？？？"
            <span>
              "還差 27 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="beacon" onclick×1>
            <img alt="" src="/sprites/hat-beacon.png">
            <strong>
              "？？？"
            <span>
              "還差 31 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="crown" onclick×1>
            <img alt="" src="/sprites/hat-crown.png">
            <strong>
              "？？？"
            <span>
              "還差 36 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="trophy" onclick×1>
            <img alt="" src="/sprites/hat-trophy.png">
            <strong>
              "？？？"
            <span>
              "還差 42 個"
        <h3 className="map-chapter">
          "場景限定"
        <div className="egg-items">
          <button className="egg-item" disabled=false type="button" [aria-pressed]="false" data-item="capsule" onclick×1>
            <img alt="" src="/sprites/hat-capsule.png">
            <strong>
              "扭蛋"
            <span>
          <button className="egg-item" disabled=false type="button" [aria-pressed]="false" data-item="container" onclick×1>
            <img alt="" src="/sprites/hat-container.png">
            <strong>
              "貨櫃"
            <span>
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="ram" onclick×1>
            <img alt="" src="/sprites/hat-ram.png">
            <strong>
              "？？？"
            <span>
              "在「路由快取」再找 3 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="wrench" onclick×1>
            <img alt="" src="/sprites/hat-wrench.png">
            <strong>
              "？？？"
            <span>
              "在「內部管理服務」再找 3 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="helm" onclick×1>
            <img alt="" src="/sprites/hat-helm.png">
            <strong>
              "？？？"
            <span>
              "在「東京共享叢集」再找 3 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="database" onclick×1>
            <img alt="" src="/sprites/hat-database.png">
            <strong>
              "？？？"
            <span>
              "在「正式環境資料庫」再找 3 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="parcel" onclick×1>
            <img alt="" src="/sprites/hat-parcel.png">
            <strong>
              "？？？"
            <span>
              "在「公網：後巷」再找 3 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="keycard" onclick×1>
            <img alt="" src="/sprites/hat-keycard.png">
            <strong>
              "？？？"
            <span>
              "在「公網：叢集管理介面」再找 3 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="globe" onclick×1>
            <img alt="" src="/sprites/hat-globe.png">
            <strong>
              "？？？"
            <span>
              "在「9 個區域的共享叢集」再找 3 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="mallet" onclick×1>
            <img alt="" src="/sprites/hat-mallet.png">
            <strong>
              "？？？"
            <span>
              "在「換你防守」再找 3 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="lantern" onclick×1>
            <img alt="" src="/sprites/hat-lantern.png">
            <strong>
              "？？？"
            <span>
              "在「祭典廣場」再找 3 個""
    `);
    const btn = pane.querySelector('[data-item="capsule"]');
    btn.click();
    expect(ctx.track).toHaveBeenCalledWith('hat_raised', { id: 'capsule' });
    expect(tree(pane)).toMatchInlineSnapshot(`
      "<div className="egg-pane" data-page="items">
        <p className="sheet-note">
          "點一下舉起來，再點一次收起來。"
        <h3 className="map-chapter">
          "通用"
        <div className="egg-items">
          <button className="egg-item" disabled=false type="button" [aria-pressed]="false" data-item="straw" onclick×1>
            <img alt="" src="/sprites/hat-straw.png">
            <strong>
              "草帽"
            <span>
          <button className="egg-item" disabled=false type="button" [aria-pressed]="false" data-item="candyapple" onclick×1>
            <img alt="" src="/sprites/hat-candyapple.png">
            <strong>
              "蘋果糖"
            <span>
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="party" onclick×1>
            <img alt="" src="/sprites/hat-party.png">
            <strong>
              "？？？"
            <span>
              "還差 3 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="takoyaki" onclick×1>
            <img alt="" src="/sprites/hat-takoyaki.png">
            <strong>
              "？？？"
            <span>
              "還差 7 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="headphones" onclick×1>
            <img alt="" src="/sprites/hat-headphones.png">
            <strong>
              "？？？"
            <span>
              "還差 11 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="goldfish" onclick×1>
            <img alt="" src="/sprites/hat-goldfish.png">
            <strong>
              "？？？"
            <span>
              "還差 15 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="hardhat" onclick×1>
            <img alt="" src="/sprites/hat-hardhat.png">
            <strong>
              "？？？"
            <span>
              "還差 19 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="magnifier" onclick×1>
            <img alt="" src="/sprites/hat-magnifier.png">
            <strong>
              "？？？"
            <span>
              "還差 23 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="fox" onclick×1>
            <img alt="" src="/sprites/hat-fox.png">
            <strong>
              "？？？"
            <span>
              "還差 27 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="beacon" onclick×1>
            <img alt="" src="/sprites/hat-beacon.png">
            <strong>
              "？？？"
            <span>
              "還差 31 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="crown" onclick×1>
            <img alt="" src="/sprites/hat-crown.png">
            <strong>
              "？？？"
            <span>
              "還差 36 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="trophy" onclick×1>
            <img alt="" src="/sprites/hat-trophy.png">
            <strong>
              "？？？"
            <span>
              "還差 42 個"
        <h3 className="map-chapter">
          "場景限定"
        <div className="egg-items">
          <button className="egg-item is-worn" disabled=false type="button" [aria-pressed]="true" data-item="capsule" onclick×1>
            <img alt="" src="/sprites/hat-capsule.png">
            <strong>
              "扭蛋"
            <span>
              "舉著"
          <button className="egg-item" disabled=false type="button" [aria-pressed]="false" data-item="container" onclick×1>
            <img alt="" src="/sprites/hat-container.png">
            <strong>
              "貨櫃"
            <span>
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="ram" onclick×1>
            <img alt="" src="/sprites/hat-ram.png">
            <strong>
              "？？？"
            <span>
              "在「路由快取」再找 3 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="wrench" onclick×1>
            <img alt="" src="/sprites/hat-wrench.png">
            <strong>
              "？？？"
            <span>
              "在「內部管理服務」再找 3 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="helm" onclick×1>
            <img alt="" src="/sprites/hat-helm.png">
            <strong>
              "？？？"
            <span>
              "在「東京共享叢集」再找 3 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="database" onclick×1>
            <img alt="" src="/sprites/hat-database.png">
            <strong>
              "？？？"
            <span>
              "在「正式環境資料庫」再找 3 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="parcel" onclick×1>
            <img alt="" src="/sprites/hat-parcel.png">
            <strong>
              "？？？"
            <span>
              "在「公網：後巷」再找 3 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="keycard" onclick×1>
            <img alt="" src="/sprites/hat-keycard.png">
            <strong>
              "？？？"
            <span>
              "在「公網：叢集管理介面」再找 3 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="globe" onclick×1>
            <img alt="" src="/sprites/hat-globe.png">
            <strong>
              "？？？"
            <span>
              "在「9 個區域的共享叢集」再找 3 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="mallet" onclick×1>
            <img alt="" src="/sprites/hat-mallet.png">
            <strong>
              "？？？"
            <span>
              "在「換你防守」再找 3 個"
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="lantern" onclick×1>
            <img alt="" src="/sprites/hat-lantern.png">
            <strong>
              "？？？"
            <span>
              "在「祭典廣場」再找 3 個""
    `);
  });

  it('場景限定的道具：房間不在內容裡時用 sceneName 的字', () => {
    const data = { ...content, eggs: { ...content.eggs, items: [{ id: 'ghost', sprite: 'hat-ghost', at: 2, scene: 'nowhere' }, { id: 'straw', sprite: 'hat-straw', at: 99 }] } };
    const { ctx, panels } = bookCtx(data);
    openBook(ctx, 'items');
    expect(tree(panels[0].nodes.find((/** @type {any} */ n) => n.className === 'egg-pane'))).toMatchInlineSnapshot(`
      "<div className="egg-pane" data-page="items">
        <p className="sheet-note">
          "點一下舉起來，再點一次收起來。"
        <h3 className="map-chapter">
          "通用"
        <div className="egg-items">
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="straw" onclick×1>
            <img alt="" src="/sprites/hat-straw.png">
            <strong>
              "？？？"
            <span>
              "還差 93 個"
        <h3 className="map-chapter">
          "場景限定"
        <div className="egg-items">
          <button className="egg-item is-locked" disabled=true type="button" [aria-pressed]="false" data-item="ghost" onclick×1>
            <img alt="" src="/sprites/hat-ghost.png">
            <strong>
              "？？？"
            <span>
              "在「eggs.sceneName.nowhere」再找 2 個""
    `);
  });
});
