// @ts-check
// 走地圖測試共用的小假內容。

/** 小的假內容：大廳 → a1 a2 a3（第一章）→ mid（間奏）→ b1 b2（第二章）。 */
export const mini = {
  start: { scene: 'lobby' },
  scenes: { lobby: {}, a1: {}, a2: {}, a3: {}, mid: {}, b1: {}, b2: {}, attic: {} },
  flow: [
    { room: 'a1', chapter: 'ch1', cards: ['c1'] },
    { room: 'a2', chapter: 'ch1', cards: ['c2'] },
    { room: 'a3', chapter: 'ch1', cards: ['c3'] },
    { room: 'mid', chapter: 'interlude', cards: ['c4'] },
    { room: 'b1', chapter: 'ch2', cards: ['c5'] },
    { room: 'b2', chapter: 'ch2', cards: ['c6'] },
  ],
};
