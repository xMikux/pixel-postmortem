// @ts-check
// 瀏覽器主控台：開機時印的招呼，與 globalThis.pixelRpg（自動化測試讀 state；讀 rootKey 只會印一句話）。
// 字典可能還沒載入，所以字直接寫在這裡，兩種語言並列。
import { COLORS } from '../engine/palette.js';

export const CONSOLE_STYLE = `background:${COLORS.ink};color:${COLORS.gold};font:bold 13px monospace;padding:4px 8px`;
export const GREETING = '%c▓▒░ PIXEL POSTMORTEM ░▒▓\n找到主控台了！成就的線索，走進城裡就會遇到。\nYou found the console! The city has a few clues of its own.';
export const ROOT_KEY_NOTE = '%croot 金鑰不在這裡。它本來就不該放在讀得到的地方。\nThe root key isn\'t here. It was never supposed to be anywhere you could read it.';

/** 印開機的招呼。 @param {(...args: unknown[]) => void} [log] */
export function printGreeting(log = console.log) {
  log(GREETING, CONSOLE_STYLE);
}

/**
 * globalThis.pixelRpg：state 唯讀地回傳目前狀態；rootKey 印一句話，回傳 undefined。
 * @param {() => unknown} snapshot @param {(...args: unknown[]) => void} [log]
 */
export function createDebugHandle(snapshot, log = console.log) {
  return {
    get state() { return snapshot(); },
    get rootKey() {
      log(ROOT_KEY_NOTE, CONSOLE_STYLE);
      return undefined;
    },
  };
}
