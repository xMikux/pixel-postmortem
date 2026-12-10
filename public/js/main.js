// @ts-check
// 進入點：讀內容與字典 → 標題畫面 → （開場動畫掛鉤）→ 遊戲。
// 三層：engine/（畫面、輸入、尋路、世界、音訊、幾何；不知道這是什麼遊戲）、game/（規則、進度、存檔、內容載入、功能模組 game/features/）、ui/（面板、對話框、HUD）。
// 遊戲本體在 game.js（把三層接起來）；整體結構見 docs/architecture.md。
import { createI18n, DEFAULT_LANG, guessLang, loadDicts } from './engine/i18n.js';
import { assembleContent, dictionaryPaths, fetchJson } from './game/content.js';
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
    if (!dicts[DEFAULT_LANG]) throw new Error('zh-TW dictionary missing');
  } catch (error) {
    console.error(error);
    $('loading').textContent = '⚠';
    return;
  }
  // 比這個程式新的版本（newer）：讀不懂，從頭玩但不寫回去，標題畫面提示（Task RF12）
  const englishEntry = location.pathname === '/en/' || location.pathname === '/en';
  const { save: saved, newer } = readSave(storage, content, englishEntry ? 'en' : DEFAULT_LANG);
  const i18n = createI18n(dicts, saved?.lang ?? (englishEntry ? 'en' : guessLang(navigator.languages?.length ? navigator.languages : navigator.language)));
  const store = createSaveStore(storage, { ...(saved ?? emptySave(i18n.lang)), lang: i18n.lang }, { readOnly: newer });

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
    i18n, dicts, store, game, sprites: spritesPromise, onEnter: enterGame, notice: newer ? 'save.newer' : '', onLanguageChange: () => update?.render(),
  });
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
