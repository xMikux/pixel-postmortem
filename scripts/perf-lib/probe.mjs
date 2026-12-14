// @ts-check
/* global window:readonly */
// 量測用的初始腳本（頁面一開始就跑，比遊戲早）：
// - 包一層 requestAnimationFrame：記下每個 callback 自己跑了多久（performance.now 前後相減）。
//   同一個時間戳的 callback 屬於同一幀，加起來就是那一幀 JS 花的時間；callback 數 ÷ 秒數就是每秒幾次 rAF。
//   量的是遊戲自己的 rAF callback（遊戲迴圈、過場、粒子畫布都算），不含瀏覽器之後的排版、光柵化與合成。
// - 包一層 Storage.prototype 的 getItem／setItem／removeItem：只數 localStorage（e2e 寫存檔用的 sessionStorage 不算），也分鍵數。
// 只有 __perf.start() 到 __perf.stop() 之間才記。包裝本身每次 rAF 多配一個小 closure（約 100 位元組），每幀配置量會多這麼一點。

/** 在頁面裡跑（addInitScript 會把整個函式送進去，不能用外面的變數）。 */
export function probeScript() {
  const P = {
    on: false, t0: 0, cbs: 0, cur: -1, muted: 0,
    /** @type {number[]} 每幀 [時間戳, 毫秒] 攤平 */ frames: [],
    /** @type {Record<string, { get: number, set: number, remove: number }>} */ keys: {},
    reset() {
      P.cbs = 0;
      P.cur = -1;
      P.muted = 0;
      P.frames = [];
      P.keys = {};
    },
    start() {
      P.reset();
      P.on = true;
      P.t0 = performance.now();
    },
    stop() {
      P.on = false;
      return { wallMs: performance.now() - P.t0, cbs: P.cbs, frames: P.frames, keys: P.keys };
    },
    /** 量測腳本自己讀狀態（pixelRpg.state 會呼叫各功能的 snapshot）時暫停計數，避免把工具造成的 localStorage 讀取算進遊戲。 @template T @param {() => T} fn */
    uncounted(fn) {
      P.muted++;
      try {
        return fn();
      } finally {
        P.muted--;
      }
    },
  };
  /** @type {any} */ (globalThis).__perf = P;

  const raf = window.requestAnimationFrame;
  window.requestAnimationFrame = function requestAnimationFrame(cb) {
    return raf.call(window, (ts) => {
      const a = performance.now();
      try {
        cb(ts);
      } finally {
        if (P.on) {
          const ms = performance.now() - a;
          P.cbs++;
          if (ts === P.cur) P.frames[P.frames.length - 1] += ms;
          else {
            P.frames.push(ts, ms);
            P.cur = ts;
          }
        }
      }
    });
  };

  const proto = Storage.prototype;
  /** @param {'get' | 'set' | 'remove'} kind @param {(this: Storage, ...args: any[]) => any} fn */
  const wrap = (kind, fn) => function counted(/** @type {any[]} */ ...args) {
    // @ts-expect-error this 是 Storage
    if (P.on && !P.muted && this === globalThis.localStorage) {
      const key = String(args[0]);
      const row = (P.keys[key] ??= { get: 0, set: 0, remove: 0 });
      row[kind]++;
    }
    // @ts-expect-error this 是 Storage
    return fn.apply(this, args);
  };
  proto.getItem = wrap('get', proto.getItem);
  proto.setItem = wrap('set', proto.setItem);
  proto.removeItem = wrap('remove', proto.removeItem);
}
