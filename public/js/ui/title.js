// @ts-check
// 標題畫面：選語言、選角色、填暱稱、開始／繼續、設定、關於。
// 「設定」打開跟遊戲中選單同一個設定面板（panels.js 的 openSettings：特效＋音量），標題上不另外放音量與特效。
/** @import { Translate } from '../../../types/ctx' */
import { $, el, supersedePanels } from '../engine/dom.js';
import { isLang, LANG_NAMES } from '../engine/i18n.js';
import { buildInfo } from '../game/build-info.js';
import { renderFeedbackLink } from '../game/feedback-link.js';
import { clearHudMessages } from './hud.js';
import { cleanName, DRAGON_KIND, KINDS, playerKind } from '../game/progress.js';

/** 標題畫面要的圖（manifest 的鍵）：每個角色的小圖，加上證據卡圖示（main.js 設成 CSS 變數）。開機只載它們所在的合圖。 */
export const TITLE_SPRITES = [...KINDS.map((kind) => `char-${kind}`), `char-${DRAGON_KIND}`, 'icon-evidence'];

/**
 * 角色格（radiogroup）的方向鍵：回傳下一個要選的索引；不是方向鍵、Home、End 就回傳 null。
 * 左、上往前，右、下往後，頭尾相接。
 * @param {number} count @param {number} index @param {string} key `KeyboardEvent.key`
 * @returns {number | null}
 */
export function radioStep(count, index, key) {
  if (count <= 0) return null;
  if (key === 'ArrowRight' || key === 'ArrowDown') return (index + 1) % count;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (index - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

/**
 * 原始碼連結：網址是空字串或沒有設定時，連結藏起來。回傳有沒有顯示。
 * @param {Pick<HTMLAnchorElement, 'href' | 'textContent' | 'hidden' | 'target' | 'rel'>} link
 * @param {Pick<HTMLElement, 'hidden'> | null} box 包著連結、要一起藏起來的元素（沒有就給 null）
 * @param {unknown} url `content.credits.sourceUrl` @param {string} label
 */
export function renderSourceLink(link, box, url, label) {
  const href = typeof url === 'string' ? url.trim() : '';
  const show = href !== '';
  link.hidden = !show;
  if (box) box.hidden = !show;
  if (show) {
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
  link.textContent = label;
  return show;
}

/**
 * 開始／繼續只啟動一次。進場要等圖檔載完，這段時間再按（連按、或先按開始再按繼續）都不理：
 * 第一個 await 之前就鎖住並同步停用按鈕（`setBusy(true)`）。進場跑完才放開鎖，按鈕維持停用，回標題時由畫面還原；
 * 進場出錯就放開鎖、還原按鈕，錯誤照樣往外丟。
 * @template T
 * @param {(fresh: boolean) => T | Promise<T>} enter
 * @param {(busy: boolean) => void} setBusy
 * @returns {(fresh: boolean) => Promise<T | undefined>} 這一下被擋掉時回傳 undefined
 */
export function entryGuard(enter, setBusy) {
  let entering = false;
  return async (fresh) => {
    if (entering) return undefined;
    entering = true;
    setBusy(true);
    try {
      return await enter(fresh);
    } catch (error) {
      setBusy(false);
      throw error;
    } finally {
      entering = false;
    }
  };
}

/**
 * 頭上名牌顯示的名字：有填暱稱就用暱稱；沒填就用所選角色的預設名（title.defaultName.<角色>，試玩回饋）。
 * @param {{ kind?: string, name?: string }} save @param {Translate} t
 */
export function playerName(save, t) {
  const name = cleanName(save?.name);
  if (name) return name;
  const key = `title.defaultName.${playerKind(save)}`;
  const fallback = t(key);
  return fallback === key ? '' : fallback;
}

/** @param {Translate} t */
function renderVersion(t) {
  const { commit, short, date } = buildInfo;
  const row = $('about-version');
  if (short === 'dev' || short === 'unknown') {
    row.textContent = t('title.aboutVersion', { short });
    return;
  }
  const [before, after] = t('title.aboutVersionDated', { date }).split('{short}');
  const link = el('a', undefined, short);
  link.href = `https://github.com/xMikux/pixel-postmortem/commit/${encodeURIComponent(commit)}`;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  row.replaceChildren(before, link, after);
}

/**
 * @param {{ i18n: ReturnType<typeof import('../engine/i18n.js').createI18n>, dicts: Record<string, any>,
 *   store: { get: () => import('../game/save.js').SaveData, set: (save: import('../game/save.js').SaveData) => void, readOnly?: boolean, writeFailed?: boolean, stale?: false | 'tab' | 'read' },
 *   game: { renderText: () => void, renderSaveNotice: (key: string) => void, ctx?: any }, sprites: Promise<import('../../../types/ctx').Sprites | null>,
 *   onEnter: (fresh: boolean) => void, notice?: string,
 *   changeLanguage?: (lang: keyof typeof LANG_NAMES) => Promise<void> }} opts
 * notice：標題畫面下方要一直顯示的提示（i18n 鍵）。
 * store.readOnly（存檔來自比較新的版本；開機之後才被別的分頁升級也算）時一律顯示 save.newer；
 * store.stale（別的分頁更新了進度，或開機時讀不到的存檔後來讀到了）時顯示 save.otherTab／save.readFailed，
 * 每次 render 都重讀；store 剛轉成唯讀時由 main.js 呼叫 renderNotice。
 */
export function createTitle({ i18n, dicts, store, game, sprites, onEnter, notice = '', changeLanguage }) {
  // ── 選角色 ──
  const grid = $('kind-grid');
  /** @type {import('../../../types/ctx').Sprites | null} */ let loaded = null;
  const preview = /** @type {HTMLImageElement} */ ($('who-preview'));
  /** 圖到了：角色格的小圖與預覽換上去（標題的圖逾時之後才到時，main.js 經由 refreshSprites 再叫一次）。 @param {import('../../../types/ctx').Sprites | null} assets */
  function applySprites(assets) {
    loaded = assets;
    for (const btn of grid.querySelectorAll('.kind-btn')) {
      const kind = /** @type {HTMLElement} */ (btn).dataset.kind;
      const img = btn.querySelector('img');
      const url = loaded?.imageUrl(`char-${kind}`);
      // 沒有圖就拿掉 src：設成空字串會讓瀏覽器再抓一次目前的頁面
      if (img && url) img.src = url;
      else img?.removeAttribute('src');
    }
    renderWho();
  }
  void sprites.then(applySprites);
  for (const kind of KINDS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'kind-btn';
    btn.dataset.kind = kind;
    btn.setAttribute('role', 'radio');
    const img = document.createElement('img');
    img.alt = '';
    btn.append(img);
    btn.addEventListener('click', () => {
      store.set({ ...store.get(), kind });
      renderWho();
    });
    grid.append(btn);
  }
  // 標準的 radiogroup：只有選中的那個在 Tab 順序裡，方向鍵換角色
  grid.addEventListener('keydown', (event) => {
    const buttons = /** @type {HTMLButtonElement[]} */ ([...grid.querySelectorAll('.kind-btn')]);
    const index = buttons.indexOf(/** @type {HTMLButtonElement} */ (event.target));
    const next = index < 0 ? null : radioStep(buttons.length, index, event.key);
    if (next === null) return;
    event.preventDefault();
    buttons[next].click();
    buttons[next].focus();
  });
  const nickname = /** @type {HTMLInputElement} */ ($('nickname'));
  nickname.value = store.get().name;
  // 打字時只更新畫面（預覽、說明），不存檔；離開欄位、按 Enter、按開始或繼續、分頁切到背景或關掉時才存
  nickname.addEventListener('input', renderWho);
  nickname.addEventListener('change', saveNickname);
  nickname.addEventListener('blur', saveNickname);

  /** 欄位裡的暱稱跟存檔不一樣才寫一次。 */
  function saveNickname() {
    const name = cleanName(nickname.value);
    if (name !== store.get().name) store.set({ ...store.get(), name });
  }
  /** 打到一半就切走或關掉分頁（欄位不一定會先失焦）：趁還來得及存起來。只在標題畫面掛著。 */
  function onTitleHide() {
    if (document.visibilityState === 'hidden') saveNickname();
  }
  let watching = false;
  function watchTitle() {
    if (watching) return; // 進場出錯時 show() 也會叫：不會掛兩次
    watching = true;
    addEventListener('keydown', onTitleKey);
    addEventListener('pagehide', saveNickname);
    document.addEventListener('visibilitychange', onTitleHide);
  }
  function unwatchTitle() {
    if (!watching) return;
    watching = false;
    removeEventListener('keydown', onTitleKey);
    removeEventListener('pagehide', saveNickname);
    document.removeEventListener('visibilitychange', onTitleHide);
  }

  function renderWho() {
    const t = i18n.t;
    // 預覽照欄位裡正在打的暱稱（還沒存進去）
    const save = { ...store.get(), name: cleanName(nickname.value) };
    const kind = playerKind(save);
    const dragon = kind === DRAGON_KIND;
    const url = loaded?.imageUrl(`char-${kind}`);
    if (url) preview.src = url;
    else if (loaded) preview.removeAttribute('src');
    $('who-preview').setAttribute('alt', t(`kinds.${kind}`));
    $('nickname-note').textContent = dragon ? t('title.dragonNote') : t('title.nicknameNote');
    nickname.placeholder = t('title.nicknameDefault', { name: playerName({ kind: save.kind }, t) });
    $('nickname-note').classList.toggle('is-dragon', dragon);
    grid.classList.toggle('is-dragon', dragon);
    const buttons = /** @type {HTMLButtonElement[]} */ ([...grid.querySelectorAll('.kind-btn')]);
    const checked = Math.max(0, buttons.findIndex((btn) => btn.dataset.kind === save.kind));
    for (const [i, btn] of buttons.entries()) {
      const k = btn.dataset.kind ?? '';
      btn.tabIndex = i === checked ? 0 : -1;
      btn.setAttribute('aria-checked', String(k === save.kind));
      btn.setAttribute('aria-label', t(`kinds.${k}`));
      btn.setAttribute('title', t(`kinds.${k}`));
    }
  }

  // ── 標題畫面 ──
  const languageButtons = document.querySelectorAll('#title .lang-btn');
  /** @type {(() => void) | undefined} */
  let stopFeedback;
  function render() {
    const t = i18n.t;
    document.documentElement.lang = t('meta.htmlLang');
    document.title = t('game.title');
    $('title-name').textContent = t('game.title');
    $('title-sub').textContent = t('game.subtitle');
    const tentative = t('game.tentative');
    $('title-tentative').textContent = tentative;
    $('title-tentative').hidden = !tentative; // 空字串就不佔高度
    $('title-lang-label').textContent = t('title.language');
    for (const btn of languageButtons) {
      const lang = /** @type {HTMLElement} */ (btn).dataset.lang ?? '';
      btn.textContent = dicts[lang]?.meta?.name ?? (isLang(lang) ? LANG_NAMES[lang] : lang);
      btn.setAttribute('aria-pressed', String(lang === i18n.lang));
    }
    $('nickname-label').textContent = t('title.nickname');
    $('kind-label').textContent = t('title.character');
    renderWho();
    const hasProgress = Boolean(store.get().scene);
    $('btn-continue').hidden = !hasProgress;
    $('btn-continue').textContent = t('title.continue');
    $('btn-start').textContent = hasProgress ? t('title.newGame') : t('title.start');
    $('btn-settings').textContent = t('ui.settings');
    $('btn-about').textContent = t('title.about');
    $('about-title').textContent = t('title.aboutTitle');
    $('about-body').textContent = t('title.aboutBody');
    $('about-analytics').textContent = t('title.aboutAnalytics');
    renderVersion(t);
    const { sourceUrl, feedback } = game.ctx?.content?.credits ?? {};
    renderSourceLink(/** @type {HTMLAnchorElement} */ ($('about-source-link')), $('about-source'), sourceUrl, t('title.source'));
    renderSourceLink(/** @type {HTMLAnchorElement} */ ($('title-source')), null, sourceUrl, t('title.source'));
    stopFeedback?.();
    stopFeedback = renderFeedbackLink(/** @type {HTMLAnchorElement} */ ($('title-feedback')), feedback, i18n, (focused) => {
      if (focused) $($('btn-about').hidden ? 'btn-settings' : 'btn-about').focus();
    });
    $('btn-about-back').textContent = t('title.back');
    renderNotice();
    game.renderText();
  }

  /** 存檔唯讀（比較新的版本）優先，再來是別的分頁更新了進度；寫入恢復時連同選單一起還原。 */
  function renderNotice() {
    const stale = store.stale === 'read' ? 'save.readFailed' : store.stale ? 'save.otherTab' : '';
    const key = store.readOnly ? 'save.newer' : stale || (store.writeFailed ? 'save.tabOnly' : '');
    game.renderSaveNotice(key);
    $('loading').textContent = key || notice ? i18n.t(key || notice) : '';
  }

  let switchingLanguage = false;
  for (const btn of languageButtons) {
    btn.addEventListener('click', () => {
      const lang = /** @type {HTMLElement} */ (btn).dataset.lang;
      if (!isLang(lang) || lang === i18n.lang || switchingLanguage) return;
      if (!changeLanguage) {
        i18n.setLang(lang);
        store.set({ ...store.get(), lang: i18n.lang });
        render();
        return;
      }
      switchingLanguage = true;
      setBusy(true);
      $('loading').textContent = i18n.t('ui.loading');
      void changeLanguage(lang).catch((error) => {
        console.warn(error);
        $('loading').textContent = i18n.t('ui.languageLoadFailed');
      }).finally(() => {
        switchingLanguage = false;
        setBusy(false);
        /** @type {HTMLElement} */ (btn).focus();
      });
    });
  }
  $('btn-about').addEventListener('click', () => {
    $('about').hidden = false;
    $('btn-about').hidden = true;
    $('btn-about-back').focus();
  });
  $('btn-about-back').addEventListener('click', () => {
    $('about').hidden = true;
    $('btn-about').hidden = false;
    $('btn-about').focus();
  });
  $('btn-settings').addEventListener('click', () => game.ctx?.openSettings?.({ fromTitle: true }));
  // 標題畫面上打開的面板（設定、成就）：遊戲還沒在跑，input.js 不處理按鍵，Esc 在這裡關。
  // 只在標題畫面掛著：進遊戲後拆掉（遊戲裡的 Esc 由 input.js 處理），回到標題再掛回來。
  /** @param {KeyboardEvent} event */
  function onTitleKey(event) {
    const sheet = game.ctx?.sheet;
    if (event.code !== 'Escape' || $('title').hidden || !sheet?.isOpen) return;
    event.preventDefault();
    sheet.dismiss();
  }
  watchTitle();
  const entryButtons = /** @type {HTMLButtonElement[]} */ ([$('btn-start'), $('btn-continue')]);
  // #loading 留在可讀區；設定、成就、角色、連結等都跟著進場鎖一起停用。
  const controls = document.querySelectorAll('#title :is(.title-lang, .title-who, .title-actions, #about, .title-credit)');
  /** @param {boolean} busy */
  function setBusy(busy) {
    for (const group of controls) group.toggleAttribute('inert', busy);
    for (const btn of entryButtons) btn.disabled = busy;
  }
  const enter = entryGuard(onEnter, (busy) => {
    if (busy) setBusy(true);
    else show(); // 進場出錯，即使已藏起標題也要恢復。
  });
  /** 進了遊戲：標題畫面的 Esc 監聽與回饋入口的計時、監聽都停掉（回到標題時 show() 再掛回來）。 */
  function leaveTitle() {
    if ($('title').hidden === false) return; // 沒真的進去（例如連按兩下的第二下）
    unwatchTitle();
    stopFeedback?.();
    stopFeedback = undefined;
  }
  /** 進場出錯：entryGuard 已經把標題與按鈕還原，這裡印出原因、在標題上顯示載入失敗（可以再按一次）。 @param {boolean} fresh */
  function start(fresh) {
    saveNickname(); // 焦點還在暱稱欄位就按了開始（鍵盤、觸控不一定先離開欄位）
    supersedePanels(); // 要進遊戲了：標題上還在等樣式表的面板（成就）不再打開
    enter(fresh).then(leaveTitle, (error) => {
      console.error(error);
      $('loading').textContent = i18n.t('ui.loadFailed');
    });
  }
  $('btn-start').addEventListener('click', () => start(true));
  $('btn-continue').addEventListener('click', () => start(false));

  /** 從遊戲回到標題。 */
  function show() {
    clearHudMessages(); // 遊戲畫面上還沒收起的提示條、橫幅不留到下一次進遊戲
    watchTitle();
    $('app').hidden = true;
    $('title').hidden = false;
    setBusy(false);
    render();
    $(store.get().scene ? 'btn-continue' : 'btn-start').focus();
  }

  return { render, show, renderNotice, refreshSprites: applySprites };
}
