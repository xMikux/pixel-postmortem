// @ts-check
// 面板（ui/sheet.js）裡的純 DOM 產生器：證據卡、彩蛋卡、背包的「證據」頁與小龍頁、地圖的房間按鈕。
// 不碰面板的狀態：字（i18n.t）、語言（i18n.lang）、內容檔都由呼叫端傳進來。
/** @import { Content, Translate } from '../../../types/ctx' */
import { el } from '../engine/dom.js';

/** @typedef {{ t: Translate, readonly lang: string }} SheetI18n */

/**
 * 一張證據卡：標題、2–3 句事實、來源（原文＋Wayback 備份）。英文介面時來源有英文版就用英文版。
 * @param {SheetI18n} i18n @param {Content} content @param {string} id
 */
export function cardElement(i18n, content, id) {
  const t = i18n.t;
  const card = content.cards[id];
  const box = el('article', 'ev-card');
  box.dataset.card = id;
  box.append(el('h3', '', t(card.title)), el('p', '', t(card.body)));
  const list = el('ul', 'ev-sources');
  list.setAttribute('aria-label', t('ui.sources'));
  for (const key of card.sources) {
    const source = content.sources[key];
    const links = i18n.lang === 'en' && source.en ? source.en : source;
    const item = el('li', '', `${t(source.name)} `);
    const original = el('a', '', t('ui.original'));
    original.href = /** @type {string} */ (links.url); // 證據卡的來源（含英文版）都有網址與 Wayback 備份
    const archive = el('a', '', t('ui.archive'));
    archive.href = /** @type {string} */ (links.archive);
    for (const a of [original, archive]) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
    item.append(original, archive);
    list.append(item);
  }
  box.append(list);
  return box;
}

/** 彩蛋卡（龍的專屬卡、線索）：沒有來源；還沒找到的只寫「還沒找到」。 @param {Translate} t @param {string} titleKey @param {string} bodyKey */
export function eggElement(t, titleKey, bodyKey, found = true) {
  const box = el('article', `ev-card is-egg${found ? '' : ' is-missing'}`);
  box.append(el('h3', '', found ? t(titleKey) : t('ui.cardMissing')));
  if (found) box.append(el('p', '', t(bodyKey)));
  return box;
}

/**
 * 背包的「證據」頁：張數，再來是每張卡（拿到的整張、沒拿到的只寫在哪個房間找得到）。
 * @param {SheetI18n} i18n @param {Content} content @param {{ id: string, have: boolean, room: string }[]} cards
 */
export function evidencePage(i18n, content, cards) {
  const t = i18n.t;
  const have = cards.filter((card) => card.have).length;
  /** @type {HTMLElement[]} */
  const nodes = [el('p', 'sheet-note', t('ui.cardsCount', { n: have, total: cards.length }))];
  for (const card of cards) {
    if (card.have) {
      nodes.push(cardElement(i18n, content, card.id));
    } else {
      const box = el('article', 'ev-card is-missing');
      box.append(el('h3', '', t('ui.cardMissing')), el('span', 'ev-room', t('ui.foundIn', { room: card.room })));
      nodes.push(box);
    }
  }
  return nodes;
}

/**
 * 背包的小龍頁：專屬卡，再來是每一條線索。
 * @param {Translate} t @param {{ card: { title: string, body: string }, clues: { label: string, body: string, found: boolean }[] }} dragon
 */
export function dragonPage(t, dragon) {
  return [eggElement(t, dragon.card.title, dragon.card.body), ...dragon.clues.map((clue) => eggElement(t, clue.label, clue.body, clue.found))];
}

/**
 * 地圖上的一個房間按鈕：名字（上鎖的前面加鎖頭）與狀態（這裡、解完、上鎖）。按下去執行 pick。
 * @param {Translate} t @param {{ id: string, name: string, unlocked: boolean, solved: boolean, here: boolean }} room @param {() => void} pick
 */
export function mapRoomButton(t, room, pick) {
  const btn = el('button', `map-room${room.here ? ' is-here' : ''}`);
  btn.type = 'button';
  btn.dataset.room = room.id;
  btn.disabled = !room.unlocked || room.here;
  btn.append(el('span', '', room.unlocked ? room.name : `🔒 ${room.name}`));
  const state = room.here ? t('ui.here') : room.solved ? t('ui.solved') : room.unlocked ? '' : t('ui.lockedRoom');
  btn.append(el('span', `map-state${room.solved && !room.here ? ' is-solved' : ''}`, state));
  btn.addEventListener('click', pick);
  return btn;
}
