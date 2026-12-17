// @ts-check
// 疊在遊戲上的面板：拿到證據卡、背包（證據分頁）、地圖、重播失敗、龍的專屬卡。
// 只有一個面板元素（#sheet），每次打開時重新填內容。字都從 i18n 讀，網址從內容檔讀。
/** @import { Content } from '../../../types/ctx' */
import { el, must, supersedePanels } from '../engine/dom.js';
import { cardElement, dragonPage, eggElement, evidencePage, mapRoomButton } from './sheet-views.js';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]';
const OPENING_TOUCH_GUARD_MS = 300;

/**
 * 面板（aria-modal）開著時，Tab 在面板裡繞圈：回傳要聚焦第幾個；回傳 -1 表示交給瀏覽器照常往下。
 * @param {number} count 面板裡可聚焦的元素數 @param {number} index 目前焦點是第幾個（不在面板裡是 -1） @param {boolean} back Shift+Tab
 */
export function trapIndex(count, index, back) {
  if (count === 0) return -1;
  if (index < 0) return back ? count - 1 : 0;
  if (back && index === 0) return count - 1;
  if (!back && index === count - 1) return 0;
  return -1;
}

/**
 * 面板關掉後要把焦點還給誰。遊戲畫面上（#app 裡：上方列、下方動作列）用滑鼠點開的按鈕不還：
 * 還回去的話按鈕一直聚焦，之後按空白鍵會再按一次那顆按鈕，而不是在遊戲裡互動（試玩回饋）。
 * 用鍵盤（Tab）移過去的（:focus-visible）照樣還，標題畫面上的按鈕也照樣還。
 * @param {HTMLElement | null} active
 */
function focusToReturn(active) {
  if (!active || active === document.body) return null;
  if (!active.closest?.('#app')) return active;
  let keyboard = false;
  try {
    keyboard = active.matches(':focus-visible');
  } catch { /* 不支援 :focus-visible：當作不是鍵盤 */ }
  return keyboard ? active : null;
}

/**
 * @param {ReturnType<typeof import('../engine/i18n.js').createI18n>} i18n
 * @param {Content} content
 */
export function createSheet(i18n, content) {
  const t = i18n.t;
  const root = must('sheet');
  const title = must('sheet-title');
  const body = must('sheet-body');
  /** 外框（.sheet-panel）：#sheet-body 的上一層 */
  const panel = /** @type {HTMLElement} */ (body.parentNode);
  const tabs = must('sheet-tabs');
  const foot = must('sheet-foot');
  const closeBtn = /** @type {HTMLButtonElement} */ (must('sheet-close'));
  /** @type {string | null} */
  let kind = null;
  /** @type {(() => void) | null} 關掉面板（Esc、關閉鈕）時做的事 */
  let onDismiss = null;
  /** @type {HTMLElement | null} */
  let returnFocus = null;
  /** @type {HTMLButtonElement | null} 空白鍵／Enter 在面板裡沒有聚焦任何控制項時按下去的按鈕（底下那排的第一顆） */
  let defaultBtn = null;
  /** 內容裡自帶出口按鈕（翻頁面板的最後一頁） */
  let bodyExit = false;
  /** @type {(() => void) | null} 目前這個面板離開時（任何方式關掉，或被下一個面板取代）要做的事 */
  let onRemoved = null;
  let openingTouchUntil = -Infinity;
  /** @type {string[]} 目前加在 #sheet 與 .sheet-panel 上的面板種類 class */
  let marks = [];

  const openingTouchGuarded = () => kind !== null && performance.now() < openingTouchUntil;

  /** 目前的面板離開了：叫它的 onRemoved（只叫一次）。 */
  function removed() {
    const fn = onRemoved;
    onRemoved = null;
    fn?.();
  }

  closeBtn.addEventListener('click', () => api.dismiss());
  root.addEventListener('pointerdown', (event) => {
    if (!blockOpeningTouch(event) && event.target === root) api.dismiss();
  }, true);
  // 觸控一開始就取消合成 click，手指留到門檻之後才放開也不會點到按鈕。
  root.addEventListener('touchstart', (event) => {
    if (openingTouchGuarded()) event.preventDefault();
  }, { capture: true, passive: false });
  root.addEventListener('click', blockOpeningTouch, true);

  /** @param {PointerEvent} event */
  function blockOpeningTouch(event) {
    if (event.pointerType !== 'touch' || !openingTouchGuarded()) return false;
    event.preventDefault();
    event.stopPropagation();
    return true;
  }

  /** 面板裡看得到、Tab 停得到的元素（照文件順序）。 */
  function focusables() {
    return /** @type {HTMLElement[]} */ ([...root.querySelectorAll(FOCUSABLE)])
      .filter((node) => node.tabIndex >= 0 && node.getClientRects().length > 0);
  }
  // 焦點圈在面板裡：最後一個再按 Tab 回到第一個，第一個按 Shift+Tab 到最後一個；焦點跑到外面時拉回來
  document.addEventListener?.('keydown', (event) => { // 測試用的假 document 沒有這個方法
    if (kind === null || event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
    const list = focusables();
    const next = trapIndex(list.length, list.indexOf(/** @type {HTMLElement} */ (document.activeElement)), event.shiftKey);
    if (next === -1 && list.length) return;
    event.preventDefault();
    list[next]?.focus();
  });

  /**
   * 面板種類的 class 加在 #sheet 與 .sheet-panel 上（`has-<名字>`），樣式表用它調整這種面板的寬高與外距。
   * 以前用 `.sheet-panel:has(.名字)` 選，Firefox 121 以前不支援 :has()，面板尺寸會錯。
   * @param {string} names 用空白隔開的名字；空字串＝清掉
   */
  function mark(names) {
    const next = names.split(/\s+/).filter(Boolean).map((name) => `has-${name}`);
    for (const node of [root, panel]) {
      if (marks.length) node.classList.remove(...marks);
      if (next.length) node.classList.add(...next);
    }
    marks = next;
  }

  /** @param {string} name @param {string} heading */
  function open(name, heading) {
    supersedePanels(); // 還在等樣式表的舊面板請求不會再蓋過這一個
    if (!kind) returnFocus = focusToReturn(/** @type {HTMLElement | null} */ (document.activeElement));
    kind = name;
    openingTouchUntil = -Infinity;
    title.textContent = heading;
    closeBtn.textContent = t('ui.close');
    closeBtn.hidden = false;
    defaultBtn = null;
    bodyExit = false;
    body.replaceChildren();
    tabs.replaceChildren();
    tabs.hidden = true;
    foot.replaceChildren();
    foot.hidden = true;
    mark('');
    root.hidden = false;
    body.scrollTop = 0;
    removed(); // 上一個面板被這個取代了
    api.onChange?.();
  }

  /**
   * 右上角 ✕ 的唯一規則（取代以前的 single／dedupeClose）：
   * 底下有按鈕（#sheet-foot），或內容裡自帶一個出口按鈕（翻頁面板最後一頁的「完成」，見 `setBodyExit`），那就是出口，✕ 藏起來；
   * 都沒有才留 ✕ 當唯一出口。每次加底下按鈕時自動算。
   */
  function syncExit() {
    closeBtn.hidden = bodyExit || [...foot.children].some((node) => node.tagName === 'BUTTON');
  }

  /** @param {string} label @param {() => void} onClick @param {boolean} [primary] */
  function button(label, onClick, primary = true) {
    const btn = el('button', primary ? 'px-btn' : 'plain-btn', label);
    btn.type = 'button';
    btn.addEventListener('click', onClick);
    foot.hidden = false;
    foot.append(btn);
    syncExit();
    return btn;
  }

  function finish() {
    root.hidden = true;
    mark('');
    kind = null;
    onDismiss = null;
    defaultBtn = null;
    const back = returnFocus;
    returnFocus = null;
    if (back?.isConnected) back.focus?.();
    else if (root.contains(document.activeElement)) /** @type {HTMLElement} */ (document.activeElement).blur();
    removed();
    api.onChange?.();
  }

  /** 第一顆底下的按鈕：記下來當預設動作，並給它焦點。 @param {HTMLButtonElement} btn */
  function focusDefault(btn) {
    defaultBtn = btn;
    btn.focus();
  }

  const api = {
    get isOpen() { return kind !== null; },
    get kind() { return kind; },
    /** 面板打開、換成另一個、關掉之後各叫一次（遊戲迴圈用：面板開著時它停著，有變就再畫一幀）。 @type {(() => void) | null} */
    onChange: null,

    /** 直接觸碰畫布而開啟的面板，留一小段時間給玩家看見畫面已換。 */
    guardOpeningTouch() {
      if (kind !== null) openingTouchUntil = performance.now() + OPENING_TOUCH_GUARD_MS;
    },

    /** 新拿到的證據卡一張一張給玩家看，最後執行 then。 @param {string[]} ids @param {() => void} then */
    showCards(ids, then) {
      if (!ids.length) {
        then();
        return;
      }
      let index = 0;
      const showOne = () => {
        open('card', t('ui.newCard'));
        body.append(cardElement(i18n, content, ids[index]));
        const next = () => {
          index += 1;
          if (index < ids.length) showOne();
          else {
            finish();
            then();
          }
        };
        onDismiss = next;
        focusDefault(button(t('ui.takeCard'), next)); // 唯一出口：Esc、點外面都等於它（收卡不能被跳過）
      };
      showOne();
    },

    /** @param {{ title: string, body: string }} card */
    showEgg(card) {
      open('egg', t('ui.eggTag'));
      body.append(eggElement(t, card.title, card.body));
      onDismiss = finish;
      focusDefault(button(t('ui.close'), finish));
    },

    /** 證據卡的元素（功能模組的面板用）。 @param {string} id */
    cardElement: (id) => cardElement(i18n, content, id),

    /**
     * 功能模組用的一般面板（零信任柱子、謝幕、成就……）：標題、內容節點、底下的按鈕。
     * 出口只有一個：有底下按鈕，右上 ✕ 就藏起來；沒有才留 ✕。
     * Esc、點外面＝「最安全的那個出口」：只有一顆按鈕時就是它；有好幾顆時是標了 `escape` 的那顆
     * （沒標而給了 onClose 就是 onClose）。所以一定要完成的動作（收進背包、繼續）不會被 Esc 跳過。
     * 按鈕被按下或面板被關掉時先關面板，再執行該做的事；第一個按鈕拿到焦點。
     * footLink：在按鈕前放入可見的連結，保留原生導覽與 Tab 順序，不關面板，也不當作出口或預設動作。
     * onRemoved：面板不管怎麼離開（Esc、按鈕、close() 直接收掉、被別的面板取代）都會叫一次。
     * className：套在內容那一層，也以 `has-<名字>` 套在 #sheet 與 .sheet-panel 上（樣式表依面板種類調整尺寸用）。
     * @param {{ kind: string, title: string, nodes: Node[], className?: string,
     *   buttons?: { label: string, onClick?: () => void, primary?: boolean, escape?: boolean }[], onClose?: () => void,
     *   footLink?: HTMLAnchorElement, onRemoved?: () => void }} opts
     */
    showPanel({ kind: name, title: heading, nodes, className = '', buttons = [], footLink, onClose, onRemoved: leave }) {
      open(name, heading);
      mark(className);
      onRemoved = leave ?? null;
      const wrap = el('div', `sheet-panel-body ${className}`.trim());
      wrap.append(...nodes);
      body.append(wrap);
      const done = (/** @type {(() => void) | undefined} */ then) => () => {
        finish();
        then?.();
      };
      const escape = buttons.find((b) => b.escape) ?? (buttons.length === 1 ? buttons[0] : undefined);
      onDismiss = done(escape ? escape.onClick : onClose);
      if (footLink && !footLink.hidden) {
        foot.hidden = false;
        foot.append(footLink);
      }
      const made = buttons.map((b) => button(b.label, done(b.onClick), b.primary ?? true));
      syncExit();
      if (made[0]) focusDefault(made[0]);
      else closeBtn.focus();
    },

    /**
     * @param {{ groups: { title: string, rooms: { id: string, name: string, unlocked: boolean, solved: boolean, here: boolean }[] }[],
     *   onPick: (room: string) => void }} opts
     */
    showMap({ groups, onPick }) {
      open('map', t('ui.mapTitle'));
      mark('map-room');
      onDismiss = finish;
      body.append(el('p', 'sheet-note', t('ui.mapNote')));
      for (const group of groups) {
        body.append(el('h3', 'map-chapter', group.title));
        for (const room of group.rooms) {
          body.append(mapRoomButton(t, room, () => {
            finish();
            onPick(room.id);
          }));
        }
      }
      closeBtn.focus();
    },

    /**
     * 背包：「證據」分頁（暱稱觸發的小龍另有一個分頁）。
     * @param {{ cards: { id: string, have: boolean, room: string }[],
     *   dragon: { card: { title: string, body: string }, clues: { label: string, body: string, found: boolean }[] } | null,
     *   pages?: { id: string, label: string, render: (body: HTMLElement) => void }[] }} opts
     */
    showBag({ cards, dragon, pages: extra = [] }) {
      open('bag', t('ui.bag'));
      onDismiss = finish;
      const pages = [{ id: 'evidence', label: t('ui.evidence') }];
      if (dragon) pages.push({ id: 'dragon', label: t('kinds.dragon') });
      pages.push(...extra); // 功能模組加的分頁（bag 掛鉤）：{ id, label, render(body) }，例如彩蛋的「道具」
      const render = (/** @type {string} */ page) => {
        body.replaceChildren();
        for (const btn of tabs.children) btn.setAttribute('aria-selected', String(/** @type {HTMLElement} */ (btn).dataset.page === page));
        const custom = extra.find((p) => p.id === page);
        if (custom) {
          custom.render(body);
          return;
        }
        body.append(...(page === 'dragon' && dragon ? dragonPage(t, dragon) : evidencePage(i18n, content, cards)));
      };
      tabs.hidden = false;
      for (const page of pages) {
        const btn = el('button', 'tab-btn', page.label);
        btn.type = 'button';
        btn.dataset.page = page.id;
        btn.setAttribute('role', 'tab');
        btn.addEventListener('click', () => render(page.id));
        tabs.append(btn);
      }
      render('evidence');
      closeBtn.focus();
    },

    /** 重播失敗：重來或先離開，不懲罰。 @param {string} reason @param {{ retry: () => void, leave: () => void }} actions */
    showLost(reason, { retry, leave }) {
      open('lost', t('ui.lostTitle'));
      body.append(el('p', 'sheet-note', reason), el('p', 'sheet-note', t('ui.lostBody')));
      onDismiss = () => { // Esc、點外面＝離開（最安全：不懲罰、不重來）
        finish();
        leave();
      };
      button(t('ui.leave'), () => {
        finish();
        leave();
      }, false);
      focusDefault(button(t('ui.retry'), () => {
        finish();
        retry();
      }));
    },

    /** 翻頁面板：最後一頁的「完成」是出口（Esc 照舊關面板），右上 ✕ 讓位；換頁時呼叫。 @param {boolean} on */
    setBodyExit(on) {
      bodyExit = on;
      syncExit();
    },

    /** Esc、關閉鈕、點外面。 */
    dismiss() {
      if (!kind) return;
      const action = onDismiss ?? finish;
      action();
    },

    close() {
      if (kind) finish();
    },

    /**
     * 空白鍵／Enter 按在面板裡、但焦點不在任何控制項上（例如點過卡片的字之後）：按下底下那排的預設按鈕。
     * 只有底下有按鈕的面板才有預設動作（地圖、背包這種只有右上關閉鈕的不算，免得按空白鍵就關掉）。回傳有沒有按。
     */
    activateDefault() {
      if (!kind || !defaultBtn?.isConnected || defaultBtn.disabled || defaultBtn.hidden) return false;
      defaultBtn.click();
      return true;
    },
  };
  return api;
}
