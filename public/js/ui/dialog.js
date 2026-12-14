// @ts-check
// 對話框：用原版的圖畫外框（.px-art），左上金色名牌、左邊頭像（有的話）、文字逐字打出（每秒 30 字）。
// 點一下、空白鍵或 Enter：還在打字就直接顯示整句，打完了就換下一句，最後一句之後關掉。

const CHARS_PER_SECOND = 30;

/**
 * 經過 elapsedMs 之後應該顯示到第幾個字（用 Array.from 算，中英文與表情符號都當一個字）。
 * @param {string} text
 * @param {number} elapsedMs
 * @param {boolean} [reduced] 減少動態效果時直接顯示全文
 */
export function typedText(text, elapsedMs, reduced = false) {
  return reduced ? text : typedCharacters(text, Array.from(text), elapsedMs);
}

/** @param {string} text @param {string[]} chars @param {number} elapsedMs */
function typedCharacters(text, chars, elapsedMs) {
  const count = Math.max(0, Math.floor(elapsedMs * CHARS_PER_SECOND / 1000));
  return count >= chars.length ? text : chars.slice(0, count).join('');
}

/**
 * 對話的進度（純邏輯，方便測試）。
 * @param {string[]} lines
 */
export function createDialogState(lines) {
  return { lines, index: 0, chars: Array.from(lines[0] ?? ''), startedAt: 0, skipped: false };
}

/** @param {ReturnType<typeof createDialogState>} state */
function onLastLine(state) {
  return state.index + 1 >= state.lines.length;
}

/**
 * 按一下：還沒打完就打完，打完了就下一句。回傳 'typed'、'next' 或 'closed'。
 * @param {ReturnType<typeof createDialogState>} state
 * @param {number} now
 * @param {boolean} [reduced]
 */
export function advanceDialog(state, now, reduced = false) {
  const line = state.lines[state.index] ?? '';
  const done = state.skipped || reduced || typedCharacters(line, state.chars, now - state.startedAt) === line;
  if (!done) {
    state.skipped = true;
    return 'typed';
  }
  if (!onLastLine(state)) {
    state.index += 1;
    state.chars = Array.from(state.lines[state.index] ?? '');
    state.startedAt = now;
    state.skipped = false;
    return 'next';
  }
  return 'closed';
}

/**
 * @param {{ root: HTMLElement, speaker: HTMLElement, portrait: HTMLImageElement, text: HTMLElement, next: HTMLElement }} els
 * @param {{ reduced: () => boolean, onClose: () => void }} opts
 */
export function createDialogBox(els, opts) {
  /** @type {ReturnType<typeof createDialogState> | null} */
  let state = null;
  let shown = '';

  /** @param {number} now */
  function render(now) {
    if (!state) return;
    const line = state.lines[state.index] ?? '';
    const visible = state.skipped || opts.reduced() ? line : typedCharacters(line, state.chars, now - state.startedAt);
    if (visible !== shown) {
      shown = visible;
      els.text.textContent = visible;
    }
    const hideNext = visible !== line;
    if (els.next.hidden !== hideNext) els.next.hidden = hideNext;
  }

  return {
    get open() { return state !== null; },
    get lastLine() { return state !== null && onLastLine(state); },
    /**
     * @param {{ speaker: string, portrait: string | null, lines: string[] }} dialog
     * @param {number} now
     */
    show(dialog, now) {
      state = createDialogState(dialog.lines);
      state.startedAt = now;
      // 先清掉上一段對話的字再顯示：不然 render 看到 visible === shown（都是空字串）就不改 DOM，
      // 對話框打開的第一幀會先露出上一段的全文，接著才從第一個字開始打（試玩回饋的「一閃」）
      shown = '';
      els.text.textContent = '';
      els.speaker.textContent = dialog.speaker;
      els.speaker.hidden = !dialog.speaker;
      if (dialog.portrait) {
        els.portrait.src = dialog.portrait;
        els.portrait.hidden = false;
      } else {
        els.portrait.removeAttribute('src');
        els.portrait.hidden = true;
      }
      els.root.hidden = false;
      els.root.classList.toggle('has-portrait', Boolean(dialog.portrait));
      render(now);
    },
    /** @param {number} now */
    advance(now) {
      if (!state) return;
      const result = advanceDialog(state, now, opts.reduced());
      if (result === 'closed') this.close();
      else render(now);
    },
    close() {
      if (!state) return;
      state = null;
      shown = '';
      els.text.textContent = '';
      els.root.hidden = true;
      opts.onClose();
    },
    render,
  };
}
