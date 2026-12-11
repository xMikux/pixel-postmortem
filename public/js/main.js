// @ts-check
// 進入點：讀內容與字典 → 標題畫面 → （開場動畫掛鉤）→ 遊戲。
// 三層：engine/（畫面、輸入、尋路、世界、音訊、幾何；不知道這是什麼遊戲）、game/（規則、進度、存檔、內容載入、功能模組 game/features/）、ui/（面板、對話框、HUD）。
// 遊戲本體在 game.js（把三層接起來）；目錄、指令與開發流程見 repo 根目錄的 DEVELOPMENT.md。
import { createI18n, DEFAULT_LANG, guessLang, loadDicts } from './engine/i18n.js';
import { assembleContent, coreLangs, dictionaryPaths, fetchJson } from './game/content.js';
import { loadSprites } from './engine/sprites.js';
import { browserStorage, createSaveStore, emptySave, readSave } from './game/save.js';
import { buildInfo } from './game/build-info.js';
import { ensurePixelFont } from './engine/render.js';
import { createSheet } from './ui/sheet.js';
import { createGame } from './game.js';
import { createTitle } from './ui/title.js';
import { createUpdateNotice, watchForUpdates } from './ui/update-check.js';
import { $ } from './engine/dom.js';
import features from './game/features/index.js';

const CONTENT_BASE = '/content/';

/**
 * 開機失敗（內容檔或兩個語言的核心字典都載不到）：顯示可以重新整理的訊息。
 * 字典可能就是載不到的那個，所以文字直接寫在這裡，兩種語言都列（CQ1-09）。原因已經在主控台印過一次。
 */
function showBootError() {
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'plain-btn';
  retry.textContent = '重新整理 Reload';
  retry.addEventListener('click', () => location.reload());
  $('loading').replaceChildren('⚠ 遊戲載入失敗，請重新整理。The game couldn\u2019t load. Please reload. ', retry);
}

async function boot() {
  const storage = browserStorage();
  /** @type {Awaited<ReturnType<typeof assembleContent>>} */
  let content;
  /** @type {Awaited<ReturnType<typeof loadDicts>>} */
  let dicts;
  try {
    const index = await fetchJson(`${CONTENT_BASE}index.json`);
    [content, dicts] = await Promise.all([
      assembleContent(index, CONTENT_BASE),
      loadDicts(CONTENT_BASE, fetch, (lang) => dictionaryPaths(index, lang)),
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
  // 比這個程式新的版本（newer）：讀不懂，從頭玩但不寫回去，標題畫面提示（Task RF12）
  const englishEntry = location.pathname === '/en/' || location.pathname === '/en';
  const { save: saved, newer } = readSave(storage, content, englishEntry ? 'en' : DEFAULT_LANG);
  const wanted = saved?.lang ?? (englishEntry ? 'en' : guessLang(navigator.languages?.length ? navigator.languages : navigator.language));
  const i18n = createI18n(dicts, dicts[wanted] ? wanted : Object.keys(dicts)[0]);
  // 開機之後別的分頁才把存檔升到新版本：下一次寫入時 store 轉成唯讀，標題畫面一樣提示（Task CQ-B，CQ1-01）。
  // 提示由 title.js 看 store.readOnly 畫（每次 render 都看），轉成唯讀的當下再叫它畫一次。
  /** @type {ReturnType<typeof createTitle> | undefined} */
  let titleView;
  const store = createSaveStore(storage, { ...(saved ?? emptySave(i18n.lang)), lang: i18n.lang }, {
    readOnly: newer, onReadOnly: () => titleView?.renderNotice(),
  });

  $('loading').textContent = i18n.t('ui.loading');
  const spritesPromise = loadSprites('/assets/manifest.json').catch(() => null);
  void spritesPromise.then((sprites) => {
    const icon = sprites?.imageUrl('icon-evidence');
    if (icon) document.documentElement.style.setProperty('--evidence-icon', `url("${icon}")`);
  });
  await ensurePixelFont();

  const sheet = createSheet(i18n, content);
  const game = createGame({ content, i18n, sheet, store, features });

  /** @param {boolean} fresh 從頭開始 */
  async function enterGame(fresh) {
    if (fresh) {
      const save = store.get();
      if (save.scene) game.ctx.track?.('game_reset');
      store.set({
        ...emptySave(i18n.lang, { kind: save.kind, name: save.name }),
        scene: content.start.scene,
        pos: /** @type {[number, number]} */ ([...content.start.at]),
      });
    }
    game.ctx.track?.('game_started', { mode: fresh ? 'new' : 'continue' });
    $('loading').textContent = i18n.t('ui.loading');
    const sprites = await spritesPromise;
    $('loading').textContent = '';
    $('title').hidden = true;
    $('app').hidden = false;
    await game.intro({ fresh, sprites }); // 開場動畫掛鉤：沒有模組接手就直接進遊戲
    game.start(sprites, store.get());
  }

  /** @type {ReturnType<typeof createUpdateNotice> | undefined} */
  let update;
  const title = createTitle({
    i18n, dicts, store, game, sprites: spritesPromise, onEnter: enterGame, onLanguageChange: () => update?.render(),
  });
  titleView = title;
  watchForUpdates(buildInfo, (next) => {
    update ??= createUpdateNotice(i18n, () => game.ctx.running ? game.ctx.persist() : store.set(store.get()));
    update.show(next);
  });
  game.onMenu = () => title.show();

  $('loading').textContent = '';
  title.render();
  game.ctx.markTitleReady?.();
  // 自動化測試與除錯用：唯讀地看目前狀態
  /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (globalThis)).pixelRpg = { get state() { return game.snapshot(); } };
}

console.log(
  '%c▓▒░ PIXEL POSTMORTEM ░▒▓\n找到主控台了！成就的線索，走進城裡就會遇到。\nYou found the console! The city has a few clues of its own.',
  'background:#1a1c2c;color:#ffcd75;font:bold 13px monospace;padding:4px 8px',
);
// 發行版入口會加上內容雜湊。網址物件讓原生動態 import 由瀏覽器解析，工具不會進到單檔 bundle。
if (new URL(import.meta.url).pathname === '/js/main.js' && new URLSearchParams(location.search).get('edit') === '1') {
  const editor = new URL('./tools/editor/index.js', import.meta.url);
  import(editor.href).then(({ openEditor }) => openEditor()).catch((error) => {
    console.error(error);
    $('loading').textContent = '⚠';
  });
} else boot();
