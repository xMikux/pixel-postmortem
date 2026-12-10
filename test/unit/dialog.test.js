import { describe, expect, it } from 'vitest';
import { advanceDialog, createDialogState, typedText } from '../../public/js/ui/dialog.js';

describe('對話框', () => {
  it('每秒打 30 個字，中文一個字算一個', () => {
    expect(typedText('一二三四五', 0)).toBe('');
    expect(typedText('一二三四五', 100)).toBe('一二三');
    expect(typedText('一二三四五', 10_000)).toBe('一二三四五');
    expect(typedText('一二三', 0, true)).toBe('一二三');
  });

  it('還沒打完先打完，打完換下一句，最後一句之後關掉', () => {
    const state = createDialogState(['第一句很長很長很長', '第二句']);
    expect(advanceDialog(state, 10)).toBe('typed');
    expect(advanceDialog(state, 20)).toBe('next');
    expect(state.index).toBe(1);
    expect(advanceDialog(state, 10_000)).toBe('closed');
  });
});
