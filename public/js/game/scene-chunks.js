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
// 等太久由這裡自己管（limit）：時間到就中止那一次內容的 fetch、放掉那一次的工作，下一次 load() 發新的請求；
// 每一次載入有序號，被放掉的那一次晚到的結果（內容、程式）都不算數。
/** @import { Feature } from '../../../types/feature' */

/**
 * @typedef {{ id: string, scenes: readonly string[], load: () => Promise<{ default: Feature }> }} LazyFeature features/index.js 的 lazyFeatures
 * @typedef {ReturnType<typeof createSceneChunks>} SceneChunks
 */

/** 一包最多等多久（毫秒），跟進場景前等圖的上限（travel.js 的 SPRITE_WAIT_MS）一樣。 */
export const CHUNK_WAIT_MS = 12_000;

/**
 * @param {readonly LazyFeature[]} lazy
 * @param {{
 *   loadContent: (id: string, signal?: AbortSignal) => Promise<unknown>,
 *   register: (feature: Feature) => void,
 *   onError?: (id: string, error: unknown) => void,
 *   limit?: number,
 * }} o loadContent：載這一包的內容並併好（reject 表示沒載到；signal 中止時要放棄 fetch）；register：把載到的模組換上去；
 *   limit：一次載入最多等多久
 */
export function createSceneChunks(lazy, { loadContent, register, onError = (id, error) => console.error(`chunk ${id}: 載不到`, error), limit = CHUNK_WAIT_MS }) {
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
    /** 第幾次載入；逾時放掉的那一次晚到的結果，序號對不上就不算數 */
    seq: 0,
  }));
  /** @type {Map<string, typeof chunks[number]>} 場景 id → 它要的那一包 */
  const byScene = new Map(chunks.flatMap((chunk) => chunk.def.scenes.map((scene) => /** @type {const} */ ([scene, chunk]))));

  /**
   * 載還沒到的那一半（或兩半），最多等 limit 毫秒。回傳的 Promise 不會 reject。
   * @param {typeof chunks[number]} chunk @returns {Promise<boolean>}
   */
  function run(chunk) {
    const { id, load } = chunk.def;
    const seq = ++chunk.seq;
    const current = () => chunk.seq === seq;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const content = chunk.content ? null : loadContent(id, controller?.signal).then(() => { if (current()) chunk.content = true; });
    // 動態 import 同步丟錯（不該發生）也要走同一條失敗的路；import 沒辦法中止，晚到的模組照序號忽略
    const code = chunk.feature ? null : Promise.resolve().then(load).then((mod) => { if (current()) chunk.feature = mod.default; });
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        chunk.seq += 1; // 放掉這一次：之後到的都不算
        controller?.abort();
        reject(new Error(`等了 ${limit} 毫秒還沒載到`));
      }, limit);
    });
    return Promise.race([Promise.all([content, code]), deadline]).then(() => {
      register(/** @type {Feature} */ (chunk.feature));
      chunk.done = true;
      return true;
    }).catch((error) => {
      onError(id, error);
      return false;
    }).finally(() => {
      clearTimeout(timer);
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
