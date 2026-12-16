// @ts-check
// 遊戲迴圈的排程：什麼時候排下一幀、什麼時候停下來、停了多久。每一幀做什麼由 game.js 決定。從 game.js 抽出來。
// - 分頁在背景：不排 requestAnimationFrame，回到前景再排。
// - 面板開著、後面沒有東西在動（idle）：畫完那一幀就停，有東西變了（wake）再排一幀。
// 停著的時間不算進 dt，另外當成 paused 交給那一幀。遊戲時間（playTime）算面板開著的時間，不算分頁在背景的時間。

/** 分頁在背景（看不到）嗎。沒有 document（單元測試的 node 環境）就當作看得到。 */
function pageHidden() {
  return globalThis.document?.visibilityState === 'hidden';
}

/**
 * @param {{ running: () => boolean, frame: (now: number) => boolean, idle: (now: number) => boolean }} deps
 *   running：遊戲在跑嗎（回標題、連錯停下之後是 false）；
 *   frame：跑一幀，回傳要不要繼續（false＝連續出錯，停下）；
 *   idle：這一幀畫完可以停了嗎（面板開著、沒有東西在動）
 */
export function createFrameLoop({ running, frame: runFrame, idle }) {
  /** @type {number | null} */
  let frameId = null;
  let lastFrame = 0;
  /** 這一次切到背景的時間。 */
  let hiddenAt = 0;
  /** 迴圈停著、還沒交給 tick 的時間（毫秒；分頁在背景，或面板開著而停下來）。 */
  let pausedMs = 0;
  /** 這一幀的 paused（advance 取走的那一份）。 */
  let framePaused = 0;
  /** 面板開著、後面沒有東西在動：畫完一幀就停在這裡，等 wake。 */
  let parked = false;
  /** 遊戲時間（毫秒）：算到上一幀為止，分頁在背景的時間不算。 */
  let played = 0;

  /** 排下一幀：遊戲在跑、還沒排過，而且分頁看得到（在背景時不排，回到前景再排）。 */
  function schedule() {
    if (running() && frameId === null && !pageHidden()) frameId = requestAnimationFrame(onFrame);
  }

  /**
   * 迴圈停著時，上一幀之後過了多久（毫秒）；分頁在背景的那一段不算。
   * 關分頁時 pagehide 可能比 visibilitychange 早到（這時已經是 hidden，hiddenAt 卻還是上一次的，比 lastFrame 早）：當作現在才切走。
   */
  function parkedFor() {
    const until = pageHidden() && hiddenAt >= lastFrame ? hiddenAt : performance.now();
    return Math.max(0, until - lastFrame);
  }

  /**
   * 迴圈停著（面板開著）時有東西變了：面板換了或關了、畫面大小變了、寫了存檔。再排一幀；那一幀畫完還是沒事就再停。
   * 停著的時間算進遊戲時間（面板開著也算主線計時），也當成 paused 交給下一幀的 tick（重播的倒數不能偷跑）。
   * 沒停著時什麼都不做：迴圈本來就在跑。
   */
  function wake() {
    if (!parked) return;
    const stopped = parkedFor();
    parked = false;
    played += stopped;
    pausedMs += stopped;
    lastFrame += stopped;
    schedule();
  }

  /**
   * 分頁切到背景就停掉迴圈，回到前景再排。回來時把 lastFrame 往後挪，第一幀的 dt 只扣掉在背景的那段時間
   * （切背景前那一幀之後、切背景之前的時間照樣算），所以背景時間不算進遊戲時間。
   * 在背景的時間也記下來，下一幀當成 tick 的 paused 交給功能模組（重播用絕對時間算倒數，要自己扣掉）。
   * 背景時的存檔照舊由 engine/input.js 的 visibilitychange／pagehide 負責。
   */
  function onVisibility() {
    if (pageHidden()) {
      hiddenAt = performance.now();
      if (frameId !== null) cancelAnimationFrame(frameId);
      frameId = null;
    } else if (running() && frameId === null) {
      // 在背景時才開始的話（lastFrame 比 hiddenAt 晚），前面沒有要接著算的時間
      const now = performance.now();
      pausedMs += Math.max(0, now - Math.max(hiddenAt, lastFrame));
      lastFrame = now - Math.max(0, hiddenAt - lastFrame);
      wake(); // 面板開著停下來之後才切到背景：lastFrame 已經扣掉背景那一段，剩下切背景之前停著的時間照樣算
      schedule();
    }
  }
  globalThis.document?.addEventListener?.('visibilitychange', onVisibility);

  /** @param {number} now */
  function onFrame(now) {
    frameId = null;
    if (!running() || !runFrame(now)) return;
    if (idle(now)) parked = true;
    else schedule();
  }

  return {
    /** 開始遊戲：從現在算起，排第一幀（分頁在背景時等回到前景）。 */
    start() {
      lastFrame = performance.now();
      pausedMs = 0;
      parked = false;
      schedule();
    },

    /** 回標題：取消排好的那一幀。之後 running 是 false，不會再排。 */
    stop() {
      parked = false;
      if (frameId !== null) cancelAnimationFrame(frameId);
      frameId = null;
    },

    wake,

    /**
     * 一幀開始時呼叫一次。回傳 dt（秒，0～0.05）；上一幀之後停著的時間放在 paused。
     * rAF 的時間戳可能比醒來、回到前景的那一刻早一點：dt 不會是負的，時間也不倒退。
     * @param {number} now
     */
    advance(now) {
      const elapsed = Math.max(0, now - lastFrame);
      played += elapsed;
      lastFrame = Math.max(lastFrame, now);
      framePaused = pausedMs;
      pausedMs = 0;
      return Math.min(0.05, elapsed / 1000);
    },

    /** 毫秒：這一幀之前迴圈停著的時間（分頁在背景，或面板開著而停下來）。沒有就是 0。 */
    get paused() { return framePaused; },

    /**
     * 遊戲時間（毫秒）：遊戲在跑、分頁看得到的時間加總，面板開著（迴圈停著）的時間也算，分頁在背景的不算。主線計時用。
     * 迴圈在跑時只在每一幀往前走（同一幀裡問幾次都一樣）；迴圈停著時照實際時間走，所以面板開著時存檔也拿得到現在的時間。
     */
    playTime() {
      return parked ? played + parkedFor() : played;
    },
  };
}
