// @ts-check
/* global __MANIFEST__:readonly */
// 進入點：讀內容與字典 → 標題畫面 → （開場動畫掛鉤）→ 遊戲。
// 三層：engine/（畫面、輸入、尋路、世界、音訊、幾何；不知道這是什麼遊戲）、game/（規則、進度、存檔、內容載入、功能模組 game/features/）、ui/（面板、對話框、HUD）。
// 遊戲本體在 game.js（把三層接起來）；目錄、指令與開發流程見 repo 根目錄的 DEVELOPMENT.md。
import { createI18n, DEFAULT_LANG, guessLang, LANGS, loadDicts } from './engine/i18n.js';
import { assembleContent, coreLangs, dictionaryPaths, fetchJson } from './game/content.js';
import { contentFetcher, coreFetcher, coreUrls, loadLazyContent, mergeLazyContent } from './game/content-bundle.js';
import { openSprites, openSpritesWithin } from './engine/sprites.js';
import { browserStorage, createSaveStore, devicePreferences, emptySave, readSaveSnapshot } from './game/save.js';
import { ensurePixelFont, waitPixelFont } from './engine/render-tags.js';
import { createSheet } from './ui/sheet.js';
import { createGame } from './game.js';
import { createTitle, TITLE_SPRITES } from './ui/title.js';
import { createDebugHandle, printGreeting } from './ui/console-note.js';
import { must } from './engine/dom.js';
import features, { lazyFeatures } from './game/features/index.js';

const CONTENT_BASE = '/content/';
/**
 * 開機讀內容（合成檔、index、內容檔、字典）最多等多久（毫秒）。合成檔自己有期限，逾時會改成一個一個讀；
 * 一個一個讀也卡住時，到這裡就放棄，顯示開機失敗與重新整理鈕。
 */
const BOOT_CONTENT_MS = 20_000;

/**
 * 等 promise 最多 ms 毫秒，逾時 reject；結束時清掉計時器。
 * @template T @param {Promise<T>} promise @param {number} ms @param {string} what
 * @returns {Promise<T>}
 */
function within(promise, ms, what) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const expired = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what}：${ms} ms 內沒有載完`)), ms);
  });
  return /** @type {Promise<T>} */ (Promise.race([promise, expired]).finally(() => clearTimeout(timer)));
}

/** @typedef {typeof LANGS[number]} Lang */
/** @typedef {import('../../types/content-runtime').Content} Content */

/** @param {Lang} lang @param {boolean} required */
async function coreFor(lang, required = false) {
  return coreFetcher(CONTENT_BASE, await contentFetcher(CONTENT_BASE, fetch, coreUrls?.[lang], undefined, { required }));
}

/** @param {Lang} wanted
 * @returns {Promise<{ index: import('../../types/content').ContentIndex, content: Content, dicts: Record<string, any>, lang: Lang }>}
 */
async function bootContent(wanted) {
  const get = await coreFor(wanted);
  const index = await fetchJson(`${CONTENT_BASE}index.json`, get);
  /** @param {Lang} lang */
  const paths = (lang) => dictionaryPaths(index, lang);
  const [content, dicts] = await Promise.all([
    assembleContent(index, CONTENT_BASE, get),
    loadDicts(CONTENT_BASE, get, paths, undefined, { languages: coreUrls ? [wanted] : LANGS }),
  ]);
  let ready = coreLangs(dicts);
  if (coreUrls && !ready.length) {
    // 發行版只有在選定的核心字典無法開機時，才嘗試另一種語言。
    const other = wanted === DEFAULT_LANG ? 'en' : DEFAULT_LANG;
    const fallback = await coreFor(other);
    Object.assign(dicts, await loadDicts(CONTENT_BASE, fallback, paths, undefined, { languages: [other] }));
    ready = coreLangs(dicts);
    if (ready.length) return { index, content: await assembleContent(index, CONTENT_BASE, fallback), dicts: { [other]: dicts[other] }, lang: other };
  }
  if (!ready.length) throw new Error('i18n: core dictionary missing in every language (shared/i18n/<lang>/core.json)');
  return { index, content, dicts: Object.fromEntries(ready.map((lang) => [lang, dicts[lang]])), lang: ready.includes(wanted) ? wanted : ready[0] };
}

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
  must('loading').replaceChildren(`⚠ ${message} `, retry);
}

/**
 * 圖檔清單與標題畫面要的圖（選角色的小圖、證據卡圖示所在的兩張合圖）。其他的圖進遊戲、進場景時才載（game/travel.js）。
 * 清單載不到：沒有圖也照樣能玩（只畫字與色塊），原因印一次；個別圖載不到由 sprites 合成一則警告。
 * 圖一直沒有回應時最多等 TITLE_SPRITE_WAIT_MS（按「開始」才不會一直停用），晚到時交給 onLate 補上。
 * @param {(sprites: import('../../types/ctx').Sprites) => void} onLate
 */
function loadTitleSprites(onLate) {
  // 發行版的清單在建置時放進程式（__MANIFEST__），不用另外下載；開發版讀 public/assets/manifest.json
  const inlined = typeof __MANIFEST__ === 'undefined' ? undefined : __MANIFEST__;
  return openSpritesWithin(() => openSprites('/assets/manifest.json', undefined, inlined), TITLE_SPRITES, {
    onLate,
    warn: (error) => console.warn('[sprites] 圖檔清單載不到，沒有圖照樣玩', error),
  });
}

/** 證據卡圖示（CSS 變數）。 @param {import('../../types/ctx').Sprites | null} sprites */
function setEvidenceIcon(sprites) {
  const icon = sprites?.imageUrl('icon-evidence');
  if (icon) document.documentElement.style.setProperty('--evidence-icon', `url("${icon}")`);
}

async function boot() {
  // 完整字型不在 HTML 預先載入（那裡只預載標題用的小字型），開機一開始就開始下載，跟內容檔同時進行。
  // 標題畫面不等它（標題用 1.4 KB 的標題字型，按鈕的字先用系統字，字型到了自己換上）；進遊戲時才等，最多 2 秒。
  void ensurePixelFont();
  // 標題要的圖也是一開機就開始下載，不等內容檔。
  /** @type {ReturnType<typeof createTitle> | undefined} */
  let titleView;
  const spritesPromise = loadTitleSprites((sprites) => {
    setEvidenceIcon(sprites);
    titleView?.refreshSprites(sprites);
  });
  const storage = browserStorage();
  const saveSnapshot = readSaveSnapshot(storage);
  const englishEntry = location.pathname === '/en/' || location.pathname === '/en';
  const wanted = saveSnapshot.lang ?? (englishEntry ? 'en' : guessLang(navigator.languages?.length ? navigator.languages : navigator.language));
  const { index, content, dicts, lang } = await within(bootContent(wanted), BOOT_CONTENT_MS, 'content');
  // 比這個程式新的版本（newer）：讀不懂，從頭玩但不寫回去，標題畫面提示。
  const { save: saved, newer } = saveSnapshot.decode(content, wanted);
  const i18n = createI18n(dicts, lang);
  // 開機之後別的分頁才把存檔升到新版本：下一次寫入時 store 轉成唯讀，標題畫面一樣提示。
  // 標題、遊戲與選單共用主存檔狀態，只有狀態改變時才刷新提示。
  const refreshNotice = () => titleView?.renderNotice();
  // synced：開機讀到的那一份。之後 storage 裡換成別人寫的（另一個分頁），寫入前先合併，不整份蓋掉。
  const store = createSaveStore(storage, { ...(saved ?? emptySave(i18n.lang)), lang: i18n.lang }, {
    readOnly: newer, onReadOnly: refreshNotice, onWriteChange: refreshNotice,
    content, features, synced: { raw: saveSnapshot.raw, save: saved },
  });

  /** @type {Map<Lang, Pick<Content, 'credits' | 'sources'> & { dict: Record<string, any> }>} */
  const languages = new Map([[lang, { credits: content.credits, sources: content.sources, dict: dicts[lang] }]]);
  /** @type {Set<string>} */
  const loadedChunks = new Set();
  /** @type {Map<string, ReturnType<typeof loadLazyContent>>} */
  const chunkLoads = new Map();
  /**
   * 一包內容（同一包、同一個語言只載一次）。載不到或被中止就從快取拿掉，下一次重新發請求。
   * @param {string} id @param {Lang} lang @param {AbortSignal} [signal] 場景包逾時（scene-chunks.js）時中止
   */
  function sceneFiles(id, lang, signal) {
    const key = `${id}/${lang}`;
    let files = chunkLoads.get(key);
    if (!files) {
      const loading = loadLazyContent(id, CONTENT_BASE, { lang, signal }).catch((error) => {
        if (chunkLoads.get(key) === loading) chunkLoads.delete(key);
        throw error;
      });
      chunkLoads.set(key, files = loading);
    }
    return files;
  }

  /** @param {string} id @param {AbortSignal} [signal] */
  async function loadSceneContent(id, signal) {
    if (!coreUrls) {
      mergeLazyContent(await loadLazyContent(id, CONTENT_BASE, { signal }), content, dicts);
      return;
    }
    let current;
    let files;
    // 閒置預載可能跟切換同時發生。交給場景前，要有當下那個語言的字。
    do {
      current = i18n.lang;
      files = await sceneFiles(id, current, signal);
    } while (current !== i18n.lang);
    signal?.throwIfAborted();
    mergeLazyContent(files, content, dicts);
    loadedChunks.add(id);
  }

  /** @param {Lang} next @param {() => boolean} [active] 選語言的面板還在嗎 */
  async function changeLanguage(next, active = () => true) {
    if (next === i18n.lang || !active()) return;
    if (coreUrls) {
      let data = languages.get(next);
      if (!data) {
        const get = await coreFor(next, true);
        const [loaded, credits, cards] = await Promise.all([
          loadDicts(CONTENT_BASE, get, (lang) => dictionaryPaths(index, lang), undefined, { languages: [next], requireAll: true }),
          index.credits ? fetchJson(`${CONTENT_BASE}${index.credits}.json`, get) : undefined,
          fetchJson(`${CONTENT_BASE}shared/data/cards.json`, get),
        ]);
        if (!coreLangs(loaded).includes(next)) throw new Error(`i18n ${next}: core dictionary missing`);
        data = { credits, sources: cards.sources, dict: loaded[next] };
        languages.set(next, data);
      }
      // Set 的迭代會順便處理等候時才完成預載的房間。
      const chunks = [];
      for (const id of loadedChunks) chunks.push(await sceneFiles(id, next));
      if (!active()) return;
      dicts[next] = data.dict;
      for (const files of chunks) mergeLazyContent(files, null, dicts);
      content.credits = data.credits;
      content.sources = data.sources;
    } else if (!dicts[next]) {
      throw new Error(`i18n ${next}: core dictionary missing`);
    }
    i18n.setLang(next);
    store.set({ ...store.get(), lang: i18n.lang });
    titleView?.render();
  }

  must('loading').textContent = i18n.t('ui.loading');
  void spritesPromise.then(setEvidenceIcon);

  const sheet = createSheet(i18n, content);
  const game = createGame({
    content, i18n, sheet, store, features, changeLanguage,
    lazy: { features: lazyFeatures, loadContent: loadSceneContent },
  });

  /**
   * 從頭開始時，新局先只放在這裡：開場與第一個場景都準備好、真的開始遊戲時才換進 store（由 game.start 的存檔寫進 storage）。
   * 準備到一半失敗或關頁，storage 與記憶體裡都還是舊進度，再按「繼續」也還在。
   * @param {boolean} fresh 從頭開始
   */
  async function enterGame(fresh) {
    const previous = store.get();
    const entry = fresh ? {
      ...emptySave(i18n.lang, { kind: previous.kind, name: previous.name }),
      ext: devicePreferences(previous, game.ctx.features.list),
      scene: content.start.scene,
      pos: /** @type {[number, number]} */ ([...content.start.at]),
    } : previous;
    if (fresh && previous.scene) game.ctx.track?.('game_reset');
    game.ctx.track?.('game_started', { mode: fresh ? 'new' : 'continue' });
    must('loading').textContent = i18n.t('ui.loading');
    // 開場與第一個場景的圖這時才載（標題畫面只載了選角色用的）。畫布上的字要用俐方體量：跟圖一起等，
    // 字型最多等 2 秒（逾時先用系統字，字型晚到時量字快取會清空）。
    // 存檔停在開發者的小房間時，它的程式與內容也在這裡等；沒載到會丟錯，標題畫面顯示載入失敗，再按一次重新載
    const sprites = await spritesPromise;
    await Promise.all([game.ready(sprites, entry), waitPixelFont()]);
    must('loading').textContent = '';
    must('title').hidden = true;
    const app = must('app');
    app.inert = true;
    app.hidden = false;
    try {
      await game.intro({ fresh, sprites, save: entry }); // 開場交還控制權時解除背景鎖
    } finally {
      app.inert = false;
    }
    if (fresh) {
      // 換進記憶體；同一個同步流程裡 game.start 的存檔會把它寫進 storage（跟各模組開始時的資料合成一筆）
      store.stage(entry);
    }
    game.start(sprites, store.get());
  }

  const title = createTitle({ i18n, dicts, store, game, sprites: spritesPromise, onEnter: enterGame, changeLanguage });
  titleView = title;
  game.onMenu = () => title.show();
  // 遊戲迴圈連續出錯停下來（game.js）：回到標題畫面，在開機訊息的位置顯示錯誤與重新整理鈕。
  // 標題的按鈕照樣能按（繼續會從存檔重新開始迴圈）。
  game.onFatal = () => {
    must('app').hidden = true;
    must('title').hidden = false;
    showBootError(i18n.t('ui.gameStopped'), i18n.t('ui.reload'));
  };

  must('loading').textContent = '';
  title.render();
  game.ctx.markTitleReady?.();
  // 標題畫面出來、瀏覽器閒下來之後，先載進遊戲要用的圖（存檔所在的場景），按「開始」就不用再等
  const preload = () => {
    if (must('title').hidden) return;
    // 先載的東西沒到（存檔那一間的程式或內容）不用在這裡處理：原因已經印過，按「繼續」時會再試
    void spritesPromise.then((sprites) => { if (!must('title').hidden) return game.ready(sprites, store.get()); }).catch(() => {});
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
    must('loading').textContent = '⚠';
  });
} else {
  // 讀內容、建遊戲或建標題出錯時，都不能卡在「…」。
  boot().catch((error) => {
    console.error(error);
    showBootError();
  });
}
