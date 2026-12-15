// @ts-check
// 進特定場景前才載的程式與內容（一個場景一「包」；目前只有開發者的小房間）。一包有兩半，同時開始載、都到了才算好：
// - 內容：game/content-bundle.js 的 LAZY_CONTENT 那幾個檔。由呼叫端給的 loadContent 載進來、併進 content 與字典。
// - 程式：features/index.js 的 lazyFeatures。動態 import，載到之後把清單裡的薄殼換成它（registry.js 的 replace）。
//   換的時候內容已經併好，所以模組的掛鉤一上場就讀得到完整的內容。
// 什麼時候載（都走 game/travel.js 的 loadSceneAssets／preloadScene，跟圖與樣式表同一個「進場景前等到齊」）：
// - 換場景前：先等這一包，再等那個場景的圖與樣式表（內容到了才知道要哪些圖）。
// - 進遊戲前：存檔就停在那個場景（game.js 的 ready；標題畫面閒置時也先載）。
// - 閒置時：主線的下一間是它，或場景裡看得到通往它的門。
// 載不到（或等太久）：原因印一次，load() 的結果是 false，呼叫端不進那個場景（留在原地或留在標題，顯示載入失敗）。
// 已經到的那一半留著，下一次 load() 只重載沒到的那一半；瀏覽器沒有網路時每一次嘗試都會重新發請求。
/** @import { Feature } from '../../../types/feature' */

/**
 * @typedef {{ id: string, scenes: readonly string[], load: () => Promise<{ default: Feature }> }} LazyFeature features/index.js 的 lazyFeatures
 * @typedef {ReturnType<typeof createSceneChunks>} SceneChunks
 */

/**
 * @param {readonly LazyFeature[]} lazy
 * @param {{
 *   loadContent: (id: string) => Promise<unknown>,
 *   register: (feature: Feature) => void,
 *   onError?: (id: string, error: unknown) => void,
 * }} o loadContent：載這一包的內容並併好（reject 表示沒載到）；register：把載到的模組換上去
 */
export function createSceneChunks(lazy, { loadContent, register, onError = (id, error) => console.error(`chunk ${id}: 載不到`, error) }) {
  const chunks = lazy.map((def) => ({
    def,
    /** 內容併好了 */
    content: false,
    /** @type {Feature | null} 載到的模組 */
    feature: null,
    /** 兩半都到、模組也換上去了 */
    done: false,
    /** @type {Promise<boolean> | null} 正在載的那一次 */
    loading: null,
  }));
  /** @type {Map<string, typeof chunks[number]>} 場景 id → 它要的那一包 */
  const byScene = new Map(chunks.flatMap((chunk) => chunk.def.scenes.map((scene) => /** @type {const} */ ([scene, chunk]))));

  /** 載還沒到的那一半（或兩半）。回傳的 Promise 不會 reject。 @param {typeof chunks[number]} chunk @returns {Promise<boolean>} */
  function run(chunk) {
    const { id, load } = chunk.def;
    const content = chunk.content ? null : loadContent(id).then(() => { chunk.content = true; });
    // 動態 import 同步丟錯（不該發生）也要走同一條失敗的路
    const code = chunk.feature ? null : Promise.resolve().then(load).then((mod) => { chunk.feature = mod.default; });
    return Promise.all([content, code]).then(() => {
      register(/** @type {Feature} */ (chunk.feature));
      chunk.done = true;
      return true;
    }).catch((error) => {
      onError(id, error);
      return false;
    }).finally(() => {
      chunk.loading = null;
    });
  }

  return {
    /**
     * 進這個場景前要等的那一包。不用等（不是晚載的場景，或已經載好）回傳 null；
     * 回傳的 Promise 不會 reject：true 是載好了，false 是沒載到（下一次呼叫會再試）。同時呼叫幾次都是同一次載入。
     * @param {string} sceneId @returns {Promise<boolean> | null}
     */
    load(sceneId) {
      const chunk = byScene.get(sceneId);
      if (!chunk || chunk.done) return null;
      chunk.loading ??= run(chunk);
      return chunk.loading;
    },
    /** 這個場景有還沒載好的一包（進去之前要先 load）。 @param {string} sceneId */
    waiting(sceneId) {
      const chunk = byScene.get(sceneId);
      return Boolean(chunk) && !chunk?.done;
    },
    /** 還有任何一包沒載好嗎（都載好了就不用再找門）。 */
    anyWaiting() {
      return chunks.some((chunk) => !chunk.done);
    },
    /** 有哪一包正在載嗎（pixelRpg.state.loading 用）。 */
    loading() {
      return chunks.some((chunk) => chunk.loading !== null);
    },
  };
}
