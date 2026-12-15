// @ts-check
// 圖鑑的「祭典獎品」頁（collection.js 的 renderPrizes）畫出來的 DOM：拿過的、沒拿過的、有沒有圖、點燈前後。
// 用會記下每個屬性的假 DOM，把整頁轉成文字比對。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import { FESTIVAL_LIT_FLAG } from '../../public/js/game/festival-state.js';
import { renderPrizes } from '../../public/js/game/features/collection.js';
import { dicts } from '../helpers/content.js';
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

describe('圖鑑的祭典獎品頁', () => {
  /** @param {string[]} inspected */
  const prizes = (inspected) => {
    const ctx = baseCtx({ save: { inspected, cards: [], ext: { stalls: { prizes: { gacha: ['padlock', 'oldcert'], shoot: ['dragon', 'cat'], omikuji: ['daikichi'] } } } } });
    Object.assign(ctx, { t: createI18n(dicts, 'zh-TW').t, sprites: { imageUrl: (/** @type {string} */ s) => `/sprites/${s}.png` } });
    const body = doc.createElement('div');
    renderPrizes(ctx, body);
    return tree(body);
  };

  it('還沒點燈：多一句「點燈後才收得到」', () => {
    expect(prizes([])).toMatchInlineSnapshot(`
      "<div>
        <p className="sheet-note">
          "在攤位和扭蛋機拿到的東西。拿過的點一下，看它附的那一句。"
        <p className="sheet-note">
          "廣場的收藏品會在祭典點燈後開放。"
        <section className="prize-group" data-pool="gacha">
          <h3 className="map-chapter">
            "扭蛋\\u30002 / 8"
          <p className="prize-where">
            "地點：公網大廳"
          <ul className="prize-grid">
            <li className="prize-cell is-found" data-prize="padlock">
              <details className="book-detail">
                <summary>
                  <img alt="" src="/sprites/gacha-padlock.png">
                  <strong>
                    "鎖頭吊飾"
                <span className="book-detail-text">
                  "附贈強密碼一組，長到吊飾上刻不下。"
            <li className="prize-cell is-found" data-prize="oldcert">
              <details className="book-detail">
                <summary>
                  <img alt="" src="/sprites/gacha-oldcert.png">
                  <strong>
                    "過期的憑證"
                <span className="book-detail-text">
                  "去年就過期了……瀏覽器已經在尖叫。"
            <li className="prize-cell" data-prize="mfa">
              <img alt="" src="/sprites/gacha-mfa.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="hwkey">
              <img alt="" src="/sprites/gacha-hwkey.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="firewall">
              <img alt="" src="/sprites/gacha-firewall.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="floppy">
              <img alt="" src="/sprites/gacha-floppy.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="shadow">
              <img alt="" src="/sprites/gacha-shadow.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="golden">
              <img alt="" src="/sprites/gacha-golden.png">
              <strong>
                "？？？"
        <section className="prize-group" data-pool="goldfish">
          <h3 className="map-chapter">
            "撈金魚\\u30000 / 9"
          <p className="prize-where">
            "地點：祭典廣場"
          <ul className="prize-grid">
            <li className="prize-cell" data-prize="red">
              <img alt="" src="/sprites/item-goldfish-red.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="black">
              <img alt="" src="/sprites/item-goldfish-black.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="redwhite">
              <img alt="" src="/sprites/item-goldfish-redwhite.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="calico">
              <img alt="" src="/sprites/item-goldfish-calico.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="gold">
              <img alt="" src="/sprites/item-goldfish-gold.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="yoyo">
              <img alt="" src="/sprites/prize-yoyo.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="duck">
              <img alt="" src="/sprites/prize-duck.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="usb">
              <img alt="" src="/sprites/prize-usb.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="sock">
              <img alt="" src="/sprites/prize-sock.png">
              <strong>
                "？？？"
        <section className="prize-group" data-pool="shoot">
          <h3 className="map-chapter">
            "射擊攤獎品\\u30002 / 6"
          <p className="prize-where">
            "地點：祭典廣場"
          <ul className="prize-grid">
            <li className="prize-cell is-found" data-prize="dragon">
              <details className="book-detail">
                <summary>
                  <img alt="" src="/sprites/prize-dragon.png">
                  <strong>
                    "小龍娃娃"
                <span className="book-detail-text">
                  "大獎！老闆依依不捨地遞過來。"
            <li className="prize-cell is-found" data-prize="cat">
              <img alt="" src="/sprites/prize-cat.png">
              <strong>
                "招財貓"
            <li className="prize-cell" data-prize="daruma">
              <img alt="" src="/sprites/prize-daruma.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="candy">
              <img alt="" src="/sprites/prize-candy.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="robot">
              <img alt="" src="/sprites/prize-robot.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="ramune">
              <img alt="" src="/sprites/prize-ramune.png">
              <strong>
                "？？？"
        <section className="prize-group" data-pool="omikuji">
          <h3 className="map-chapter">
            "抽籤\\u30001 / 10"
          <p className="prize-where">
            "地點：祭典廣場"
          <ul className="prize-grid">
            <li className="prize-cell is-found no-art" data-prize="daikichi">
              <details className="book-detail">
                <summary>
                  <strong>
                    "大吉"
                <span className="book-detail-text">
                  "今天不會點到釣魚信。"
            <li className="prize-cell no-art" data-prize="kichi">
              <strong>
                "？？？"
            <li className="prize-cell no-art" data-prize="chukichi">
              <strong>
                "？？？"
            <li className="prize-cell no-art" data-prize="shokichi">
              <strong>
                "？？？"
            <li className="prize-cell no-art" data-prize="hankichi">
              <strong>
                "？？？"
            <li className="prize-cell no-art" data-prize="suekichi">
              <strong>
                "？？？"
            <li className="prize-cell no-art" data-prize="sueshokichi">
              <strong>
                "？？？"
            <li className="prize-cell no-art" data-prize="kyo">
              <strong>
                "？？？"
            <li className="prize-cell no-art" data-prize="shokyo">
              <strong>
                "？？？"
            <li className="prize-cell no-art" data-prize="daikyo">
              <strong>
                "？？？""
    `);
  });

  it('點過燈', () => {
    expect(prizes(['sanctum/finale', FESTIVAL_LIT_FLAG])).toMatchInlineSnapshot(`
      "<div>
        <p className="sheet-note">
          "在攤位和扭蛋機拿到的東西。拿過的點一下，看它附的那一句。"
        <section className="prize-group" data-pool="gacha">
          <h3 className="map-chapter">
            "扭蛋\\u30002 / 8"
          <p className="prize-where">
            "地點：公網大廳"
          <ul className="prize-grid">
            <li className="prize-cell is-found" data-prize="padlock">
              <details className="book-detail">
                <summary>
                  <img alt="" src="/sprites/gacha-padlock.png">
                  <strong>
                    "鎖頭吊飾"
                <span className="book-detail-text">
                  "附贈強密碼一組，長到吊飾上刻不下。"
            <li className="prize-cell is-found" data-prize="oldcert">
              <details className="book-detail">
                <summary>
                  <img alt="" src="/sprites/gacha-oldcert.png">
                  <strong>
                    "過期的憑證"
                <span className="book-detail-text">
                  "去年就過期了……瀏覽器已經在尖叫。"
            <li className="prize-cell" data-prize="mfa">
              <img alt="" src="/sprites/gacha-mfa.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="hwkey">
              <img alt="" src="/sprites/gacha-hwkey.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="firewall">
              <img alt="" src="/sprites/gacha-firewall.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="floppy">
              <img alt="" src="/sprites/gacha-floppy.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="shadow">
              <img alt="" src="/sprites/gacha-shadow.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="golden">
              <img alt="" src="/sprites/gacha-golden.png">
              <strong>
                "？？？"
        <section className="prize-group" data-pool="goldfish">
          <h3 className="map-chapter">
            "撈金魚\\u30000 / 9"
          <p className="prize-where">
            "地點：祭典廣場"
          <ul className="prize-grid">
            <li className="prize-cell" data-prize="red">
              <img alt="" src="/sprites/item-goldfish-red.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="black">
              <img alt="" src="/sprites/item-goldfish-black.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="redwhite">
              <img alt="" src="/sprites/item-goldfish-redwhite.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="calico">
              <img alt="" src="/sprites/item-goldfish-calico.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="gold">
              <img alt="" src="/sprites/item-goldfish-gold.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="yoyo">
              <img alt="" src="/sprites/prize-yoyo.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="duck">
              <img alt="" src="/sprites/prize-duck.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="usb">
              <img alt="" src="/sprites/prize-usb.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="sock">
              <img alt="" src="/sprites/prize-sock.png">
              <strong>
                "？？？"
        <section className="prize-group" data-pool="shoot">
          <h3 className="map-chapter">
            "射擊攤獎品\\u30002 / 6"
          <p className="prize-where">
            "地點：祭典廣場"
          <ul className="prize-grid">
            <li className="prize-cell is-found" data-prize="dragon">
              <details className="book-detail">
                <summary>
                  <img alt="" src="/sprites/prize-dragon.png">
                  <strong>
                    "小龍娃娃"
                <span className="book-detail-text">
                  "大獎！老闆依依不捨地遞過來。"
            <li className="prize-cell is-found" data-prize="cat">
              <img alt="" src="/sprites/prize-cat.png">
              <strong>
                "招財貓"
            <li className="prize-cell" data-prize="daruma">
              <img alt="" src="/sprites/prize-daruma.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="candy">
              <img alt="" src="/sprites/prize-candy.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="robot">
              <img alt="" src="/sprites/prize-robot.png">
              <strong>
                "？？？"
            <li className="prize-cell" data-prize="ramune">
              <img alt="" src="/sprites/prize-ramune.png">
              <strong>
                "？？？"
        <section className="prize-group" data-pool="omikuji">
          <h3 className="map-chapter">
            "抽籤\\u30001 / 10"
          <p className="prize-where">
            "地點：祭典廣場"
          <ul className="prize-grid">
            <li className="prize-cell is-found no-art" data-prize="daikichi">
              <details className="book-detail">
                <summary>
                  <strong>
                    "大吉"
                <span className="book-detail-text">
                  "今天不會點到釣魚信。"
            <li className="prize-cell no-art" data-prize="kichi">
              <strong>
                "？？？"
            <li className="prize-cell no-art" data-prize="chukichi">
              <strong>
                "？？？"
            <li className="prize-cell no-art" data-prize="shokichi">
              <strong>
                "？？？"
            <li className="prize-cell no-art" data-prize="hankichi">
              <strong>
                "？？？"
            <li className="prize-cell no-art" data-prize="suekichi">
              <strong>
                "？？？"
            <li className="prize-cell no-art" data-prize="sueshokichi">
              <strong>
                "？？？"
            <li className="prize-cell no-art" data-prize="kyo">
              <strong>
                "？？？"
            <li className="prize-cell no-art" data-prize="shokyo">
              <strong>
                "？？？"
            <li className="prize-cell no-art" data-prize="daikyo">
              <strong>
                "？？？""
    `);
  });
});
