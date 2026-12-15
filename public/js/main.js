// @ts-check
/* global __MANIFEST__:readonly */
// 進入點：讀內容與字典 → 標題畫面 → （開場動畫掛鉤）→ 遊戲。
// 三層：engine/（畫面、輸入、尋路、世界、音訊、幾何；不知道這是什麼遊戲）、game/（規則、進度、存檔、內容載入、功能模組 game/features/）、ui/（面板、對話框、HUD）。
// 遊戲本體在 game.js（把三層接起來）；目錄、指令與開發流程見 repo 根目錄的 DEVELOPMENT.md。
import { createI18n, DEFAULT_LANG, guessLang, loadDicts } from './engine/i18n.js';
import { assembleContent, coreLangs, dictionaryPaths, fetchJson } from './game/content.js';
import { contentFetcher, coreFetcher, loadLazyContent, mergeLazyContent } from './game/content-bundle.js';
import { openSprites } from './engine/sprites.js';
import { browserStorage, createSaveStore, devicePreferences, emptySave, readSave } from './game/save.js';
import { ensurePixelFont, waitPixelFont } from './engine/render-tags.js';
import { createSheet } from './ui/sheet.js';
import { createGame } from './game.js';
import { createTitle, TITLE_SPRITES } from './ui/title.js';
import { createDebugHandle, printGreeting } from './ui/console-note.js';
import { $ } from './engine/dom.js';
import features, { lazyFeatures } from './game/features/index.js';

const CONTENT_BASE = '/content/';

/**
 * 開機失敗（內容檔或兩個語言的核心字典都載不到，或之後的步驟出錯）：顯示可以重新整理的訊息。
 * 字典可能就是載不到的那個，所以預設的文字直接寫在這裡，兩種語言都列。原因已經在主控台印過一次。
 * 遊戲迴圈停下來時也用這裡顯示，那時字典已經有了，文字由呼叫端從字典給。
 * @param {string} [message] @param {string} [label] 按鈕的字
 */
function showBootError(message = '遊戲載入失敗，請重新整理。The game couldn\u2019t load. Please reload.', label = '重新整理 Reload') {
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'plain-btn';
  retry.textContent = label;
  retry.addEventListener('click', () => location.reload());
  $('loading').replaceChildren(`⚠ ${message} `, retry);
}

/**
 * 圖檔清單與標題畫面要的圖（選角色的小圖、證據卡圖示所在的兩張合圖）。其他的圖進遊戲、進場景時才載（game/travel.js）。
 * 清單載不到：沒有圖也照樣能玩（只畫字與色塊），原因印一次；個別圖載不到由 sprites 合成一則警告。
 */
function loadTitleSprites() {
  // 發行版的清單在建置時放進程式（__MANIFEST__），不用另外下載；開發版讀 public/assets/manifest.json
  const inlined = typeof __MANIFEST__ === 'undefined' ? undefined : __MANIFEST__;
  return openSprites('/assets/manifest.json', undefined, inlined).then(async (sprites) => {
    await sprites.load(TITLE_SPRITES);
    return sprites;
  }).catch((error) => {
    console.warn('[sprites] 圖檔清單載不到，沒有圖照樣玩', error);
    return null;
  });
}

async function boot() {
  // 完整字型不在 HTML 預先載入（那裡只預載標題用的小字型），開機一開始就開始下載，跟內容檔同時進行。
  // 標題畫面不等它（標題用 1.4 KB 的標題字型，按鈕的字先用系統字，字型到了自己換上）；進遊戲時才等，最多 2 秒。
  void ensurePixelFont();
  // 標題要的圖也是一開機就開始下載，不等內容檔。
  const spritesPromise = loadTitleSprites();
  const storage = browserStorage();
  /** @type {Awaited<ReturnType<typeof assembleContent>>} */
  let content;
  /** @type {Awaited<ReturnType<typeof loadDicts>>} */
  let dicts;
  try {
    // 發行版的內容檔合成一個檔，一次下載；開發版一個一個讀（content-bundle.js）。
    // 進場景前才載的那幾個檔（開發者的小房間）開機時只拿核心要的欄位，完整的等進房間前再載。
    const fetcher = coreFetcher(CONTENT_BASE, await contentFetcher(CONTENT_BASE));
    const index = await fetchJson(`${CONTENT_BASE}index.json`, fetcher);
    [content, dicts] = await Promise.all([
      assembleContent(index, CONTENT_BASE, fetcher),
      loadDicts(CONTENT_BASE, fetcher, (lang) => dictionaryPaths(index, lang)),
    ]);
    // 核心字典（標題畫面的字）兩個語言都缺就停下來；只缺一個就用另一個語言開（缺的檔 loadDicts 已經印過）
    const ready = coreLangs(dicts);
    if (!ready.length) throw new Error('i18n: core dictionary missing in every language (shared/i18n/<lang>/core.json)');
    dicts = Object.fromEntries(ready.map((lang) => [lang, dicts[lang]]));
  } catch (error) {
    console.error(error);
    showBootError();
    return;
  }
  // 比這個程式新的版本（newer）：讀不懂，從頭玩但不寫回去，標題畫面提示
  const englishEntry = location.pathname === '/en/' || location.pathname === '/en';
  const { save: saved, newer } = readSave(storage, content, englishEntry ? 'en' : DEFAULT_LANG);
  const wanted = saved?.lang ?? (englishEntry ? 'en' : guessLang(navigator.languages?.length ? navigator.languages : navigator.language));
  const i18n = createI18n(dicts, dicts[wanted] ? wanted : Object.keys(dicts)[0]);
  // 開機之後別的分頁才把存檔升到新版本：下一次寫入時 store 轉成唯讀，標題畫面一樣提示。
  // 標題、遊戲與選單共用主存檔狀態，只有狀態改變時才刷新提示。
  /** @type {ReturnType<typeof createTitle> | undefined} */
  let titleView;
  const refreshNotice = () => titleView?.renderNotice();
  const store = createSaveStore(storage, { ...(saved ?? emptySave(i18n.lang)), lang: i18n.lang }, {
    readOnly: newer, onReadOnly: refreshNotice, onWriteChange: refreshNotice,
  });

  $('loading').textContent = i18n.t('ui.loading');
  void spritesPromise.then((sprites) => {
    const icon = sprites?.imageUrl('icon-evidence');
    if (icon) document.documentElement.style.setProperty('--evidence-icon', `url("${icon}")`);
  });

  const sheet = createSheet(i18n, content);
  const game = createGame({
    content, i18n, sheet, store, features,
    lazy: {
      features: lazyFeatures,
      // 那一包的內容載到就併進 content 與字典（遊戲各處、標題畫面拿的都是同一份）
      loadContent: async (id) => mergeLazyContent(await loadLazyContent(id, CONTENT_BASE), content, dicts),
    },
  });

  /** @param {boolean} fresh 從頭開始 */
  async function enterGame(fresh) {
    if (fresh) {
      const save = store.get();
      if (save.scene) game.ctx.track?.('game_reset');
      store.set({
        ...emptySave(i18n.lang, { kind: save.kind, name: save.name }),
        ext: devicePreferences(save),
        scene: content.start.scene,
        pos: /** @type {[number, number]} */ ([...content.start.at]),
      });
    }
    game.ctx.track?.('game_started', { mode: fresh ? 'new' : 'continue' });
    $('loading').textContent = i18n.t('ui.loading');
    // 開場與第一個場景的圖這時才載（標題畫面只載了選角色用的）。畫布上的字要用俐方體量：跟圖一起等，
    // 字型最多等 2 秒（逾時先用系統字，字型晚到時量字快取會清空）。
    // 存檔停在開發者的小房間時，它的程式與內容也在這裡等；沒載到會丟錯，標題畫面顯示載入失敗，再按一次重新載
    const sprites = await spritesPromise;
    await Promise.all([game.ready(sprites, store.get()), waitPixelFont()]);
    $('loading').textContent = '';
    $('title').hidden = true;
    const app = $('app');
    app.inert = true;
    app.hidden = false;
    try {
      await game.intro({ fresh, sprites }); // 開場交還控制權時解除背景鎖
    } finally {
      app.inert = false;
    }
    game.start(sprites, store.get());
  }

  const title = createTitle({ i18n, dicts, store, game, sprites: spritesPromise, onEnter: enterGame });
  titleView = title;
  game.onMenu = () => title.show();
  // 遊戲迴圈連續出錯停下來（game.js）：回到標題畫面，在開機訊息的位置顯示錯誤與重新整理鈕。
  // 標題的按鈕照樣能按（繼續會從存檔重新開始迴圈）。
  game.onFatal = () => {
    $('app').hidden = true;
    $('title').hidden = false;
    showBootError(i18n.t('ui.gameStopped'), i18n.t('ui.reload'));
  };

  $('loading').textContent = '';
  title.render();
  game.ctx.markTitleReady?.();
  // 標題畫面出來、瀏覽器閒下來之後，先載進遊戲要用的圖（存檔所在的場景），按「開始」就不用再等
  const preload = () => {
    if ($('title').hidden) return;
    // 先載的東西沒到（存檔那一間的程式或內容）不用在這裡處理：原因已經印過，按「繼續」時會再試
    void spritesPromise.then((sprites) => { if (!$('title').hidden) return game.ready(sprites, store.get()); }).catch(() => {});
  };
  if (globalThis.requestIdleCallback) globalThis.requestIdleCallback(preload);
  else setTimeout(preload, 750);
  // 自動化測試與除錯用：唯讀地看目前狀態
  /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (globalThis)).pixelRpg = createDebugHandle(() => game.snapshot());
}

printGreeting();
// 發行版入口會加上內容雜湊。網址物件讓原生動態 import 由瀏覽器解析，工具不會進到單檔 bundle。
if (new URL(import.meta.url).pathname === '/js/main.js' && new URLSearchParams(location.search).get('edit') === '1') {
  const editor = new URL('./tools/editor/index.js', import.meta.url);
  import(editor.href).then(({ openEditor }) => openEditor()).catch((error) => {
    console.error(error);
    $('loading').textContent = '⚠';
  });
} else {
  // 讀內容那段自己會接住；之後的步驟（字典、字型、建遊戲與標題）出錯也不能卡在「…」。
  boot().catch((error) => {
    console.error(error);
    showBootError();
  });
}
