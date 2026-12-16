// @ts-check
// ctx.busy 的計數鎖：過場、重播結算、點燈各拿各的一把，全部放開才算不忙。
// 以前是一個誰都能寫的布林值，兩件事重疊時先結束的一方會把另一方的鎖也清掉。

/**
 * @returns {{ readonly busy: boolean, acquire(reason: string): () => void }}
 *   `acquire` 回傳放開這一把的函式；同一把重複放開只算一次。
 */
export function createBusyLock() {
  /** @type {Set<{ reason: string }>} 還沒放開的鎖（`reason` 只給除錯時看是誰拿的） */
  const held = new Set();
  return {
    get busy() { return held.size > 0; },
    acquire(reason) {
      const key = { reason };
      held.add(key);
      return () => { held.delete(key); };
    },
  };
}

/**
 * 把唯讀的 `busy` 與 `acquireBusy` 裝到 ctx 上（測試用的假 ctx 也用這個）。
 * @template {object} T
 * @param {T} ctx
 * @returns {T & { readonly busy: boolean, acquireBusy(reason: string): () => void }}
 */
export function installBusyLock(ctx) {
  const lock = createBusyLock();
  Object.defineProperty(ctx, 'busy', { get: () => lock.busy, enumerable: true, configurable: true });
  return /** @type {T & { readonly busy: boolean, acquireBusy(reason: string): () => void }} */ (Object.assign(ctx, { acquireBusy: lock.acquire }));
}
