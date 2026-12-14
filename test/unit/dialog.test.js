import { describe, expect, it } from 'vitest';
import { advanceDialog, createDialogBox, createDialogState, typedText } from '../../public/js/ui/dialog.js';
import { FakeElement } from '../helpers/ui-page.js';

describe('對話框', () => {
  it('每秒打 30 個字，中文一個字算一個', () => {
    expect(typedText('一二三四五', 0)).toBe('');
    expect(typedText('一二三四五', 100)).toBe('一二三');
    expect(typedText('一二三四五', 10_000)).toBe('一二三四五');
    expect(typedText('一二三', 0, true)).toBe('一二三');
  });

  it('補入完整 Unicode 字元，打完或換句後顯示與按鈕時序相同', () => {
    const els = Object.fromEntries(['root', 'speaker', 'portrait', 'text', 'next'].map((name) => [name, new FakeElement()]));
    let reduced = false;
    const dialog = createDialogBox(els, { reduced: () => reduced, onClose() {} });
    dialog.show({ speaker: '', portrait: null, lines: ['甲🐉乙', '🐲'] }, 1000);
    dialog.render(1067);
    expect(els.text.textContent).toBe('甲🐉');
    expect(els.next.hidden).toBe(true);
    reduced = true;
    dialog.render(1070);
    expect(els.text.textContent).toBe('甲🐉乙');
    reduced = false;
    dialog.render(1080);
    expect(els.text.textContent).toBe('甲🐉');
    dialog.render(1100);
    expect(els.text.textContent).toBe('甲🐉乙');
    expect(els.next.hidden).toBe(false);
    dialog.advance(1150);
    expect(els.next.hidden).toBe(true);
    dialog.render(1184);
    expect(els.text.textContent).toBe('🐲');
    expect(els.next.hidden).toBe(false);
  });

  it('還沒打完先打完，打完換下一句，最後一句之後關掉', () => {
    const state = createDialogState(['第一句很長很長很長', '第二句']);
    expect(advanceDialog(state, 10)).toBe('typed');
    expect(advanceDialog(state, 20)).toBe('next');
    expect(state.index).toBe(1);
    expect(advanceDialog(state, 10_000)).toBe('closed');
  });
});
