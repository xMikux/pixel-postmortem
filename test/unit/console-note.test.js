// @ts-check
// 瀏覽器主控台：開機的招呼與 globalThis.pixelRpg。
// - state 照舊唯讀地回傳目前狀態（自動化測試讀它）
// - 讀 rootKey 只印一句話（兩種語言並列、跟招呼同一個樣式），回傳 undefined；不碰 state
import { describe, expect, it, vi } from 'vitest';
import { CONSOLE_STYLE, createDebugHandle, GREETING, printGreeting, ROOT_KEY_NOTE } from '../../public/js/ui/console-note.js';

describe('主控台', () => {
  it('招呼照舊：兩種語言並列', () => {
    const log = vi.fn();
    printGreeting(log);
    expect(log).toHaveBeenCalledWith(GREETING, CONSOLE_STYLE);
    expect(GREETING).toContain('找到主控台了！');
    expect(GREETING).toContain('You found the console!');
  });

  it('pixelRpg.state：每次讀都拿最新的狀態，不印東西', () => {
    const log = vi.fn();
    let n = 0;
    const handle = createDebugHandle(() => ({ n: ++n }), log);
    expect(handle.state).toEqual({ n: 1 });
    expect(handle.state).toEqual({ n: 2 });
    expect(log).not.toHaveBeenCalled();
  });

  it('pixelRpg.rootKey：印一句話、回傳 undefined、不讀 state', () => {
    const log = vi.fn();
    const snapshot = vi.fn(() => ({}));
    const handle = createDebugHandle(snapshot, log);
    expect(handle.rootKey).toBeUndefined();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(ROOT_KEY_NOTE, CONSOLE_STYLE);
    expect(snapshot).not.toHaveBeenCalled();
    expect(Object.keys(handle)).toEqual(['state', 'rootKey']);
  });

  it('那句話的兩種語言', () => {
    expect(ROOT_KEY_NOTE).toBe('%croot 金鑰不在這裡。它本來就不該放在讀得到的地方。\nThe root key isn\'t here. It was never supposed to be anywhere you could read it.');
  });
});
