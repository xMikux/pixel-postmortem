// @ts-check
// 樣式表依面板種類調整尺寸時不靠 :has()（Firefox 121 以前不支援）：sheet.js 把面板種類的 class 加在 #sheet 與 .sheet-panel 上，
// 重播 HUD、統計看板、圖鑑的格子各自在狀態改變時加 class。
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import { bookCellContent, openSlidePanel } from '../../public/js/ui/panel-controls.js';
import { createSheet } from '../../public/js/ui/sheet.js';
import { content, dicts } from '../helpers/content.js';
import { fakeDocument } from '../helpers/dom-tree.js';

const PUBLIC = new URL('../../public/', import.meta.url);
/** @param {string} file */
const read = (file) => readFileSync(new URL(file, PUBLIC), 'utf8');

/** @type {any} */
let doc;
/** @type {any} */
let saved;
beforeEach(() => {
  saved = globalThis.document;
  doc = fakeDocument();
  globalThis.document = doc;
});
afterEach(() => {
  globalThis.document = saved;
  vi.unstubAllGlobals();
});

/** 跟 index.html 一樣的骨架：#sheet 裡一個 .sheet-panel，裡面才是標題、內容、按鈕。 */
function page() {
  const root = doc.createElement('div');
  root.id = 'sheet';
  root.className = 'sheet';
  root.hidden = true;
  const panel = doc.createElement('section');
  panel.className = 'sheet-panel px-frame';
  for (const [tag, id] of [['h2', 'sheet-title'], ['button', 'sheet-close'], ['div', 'sheet-tabs'], ['div', 'sheet-body'], ['footer', 'sheet-foot']]) {
    const node = doc.createElement(tag);
    node.id = id;
    panel.append(node);
  }
  root.append(panel);
  doc.body.append(root);
  const sheet = createSheet(createI18n(dicts, 'zh-TW'), /** @type {any} */ (content));
  return { sheet, root, panel };
}

describe('sheet.js：面板種類的 class', () => {
  it('showPanel 的 className 以 has-<名字> 加在 #sheet 與 .sheet-panel 上，原本的 class 不動；內層照舊', () => {
    const { sheet, root, panel } = page();
    sheet.showPanel({ kind: 'making', title: 'T', nodes: [], className: 'dm-body' });
    expect(root.className).toBe('sheet has-dm-body');
    expect(panel.className).toBe('sheet-panel px-frame has-dm-body');
    expect(doc.getElementById('sheet-body').children[0].className).toBe('sheet-panel-body dm-body');
  });

  it('換成別的面板、關掉：上一個面板的 class 清掉', () => {
    const { sheet, root, panel } = page();
    sheet.showPanel({ kind: 'a', title: 'T', nodes: [], className: 'dr-body' });
    sheet.showPanel({ kind: 'b', title: 'T', nodes: [], className: 'ev1208-body wide' });
    expect(panel.className).toBe('sheet-panel px-frame has-ev1208-body has-wide');
    expect(root.className).toBe('sheet has-ev1208-body has-wide');
    sheet.showPanel({ kind: 'c', title: 'T', nodes: [] });
    expect([root.className, panel.className]).toEqual(['sheet', 'sheet-panel px-frame']);
    sheet.showPanel({ kind: 'd', title: 'T', nodes: [], className: 'dm-body' });
    sheet.dismiss();
    expect(root.hidden).toBe(true);
    expect([root.className, panel.className]).toEqual(['sheet', 'sheet-panel px-frame']);
  });

  it('地圖是 has-map-room；換成沒有 className 的內建面板就清掉', () => {
    const { sheet, panel } = page();
    sheet.showMap({ groups: [], onPick: () => {} });
    expect(panel.className).toBe('sheet-panel px-frame has-map-room');
    sheet.showEgg({ title: 'a', body: 'b' });
    expect(panel.className).toBe('sheet-panel px-frame');
  });
});

describe('圖鑑的格子：說明展開時格子加 is-open', () => {
  it('<details> 的 toggle 跟著開關', () => {
    const cell = doc.createElement('li');
    const [details] = /** @type {any[]} */ (bookCellContent('名字', '說明'));
    cell.append(details);
    details.open = true;
    details.fire('toggle');
    expect(cell.classList.contains('is-open')).toBe(true);
    details.open = false;
    details.fire('toggle');
    expect(cell.classList.contains('is-open')).toBe(false);
  });
});

describe('樣式表', () => {
  const sheets = readdirSync(new URL('css/', PUBLIC)).filter((name) => name.endsWith('.css')).map((name) => `css/${name}`);
  /** 註解拿掉之後，每張樣式表裡用到 :has() 的選擇器。 */
  const hasRules = sheets.flatMap((file) => read(file).replace(/\/\*[\s\S]*?\*\//g, '')
    .split('}').map((rule) => rule.split('{')[0].trim()).filter((selector) => selector.includes(':has(')).map((selector) => `${file}: ${selector}`));

  it('只剩一條用 :has()，而且旁邊有不靠 :has() 的同一條規則（新加的要一起附後備）', () => {
    expect(hasRules).toEqual(['css/game.css: :is(.egg-cell.is-found, .prize-cell):has(.book-detail[open])']);
    const css = read('css/game.css');
    const declarations = '{ grid-column: 1 / -1; background: var(--navy); }';
    expect(css).toContain(`:is(.egg-cell.is-found, .prize-cell):has(.book-detail[open]) ${declarations}`);
    expect(css).toContain(`:is(.egg-cell.is-found, .prize-cell).is-open ${declarations}`);
  });

  it.each([
    ['dm', 'css/devroom-making.css', 'js/game/features/devroom/devroom-making.js'],
    ['ev1208', 'css/event1208.css', 'js/game/features/event1208.js'],
  ])('翻頁面板 %s：樣式表用的 class 就是 openSlidePanel 開出來的那個', (name, cssFile, jsFile) => {
    expect(read(jsFile)).toContain(`className: '${name}'`);
    const { sheet, root, panel } = page();
    vi.stubGlobal('addEventListener', () => {}); // 翻頁面板會在視窗上聽鍵盤
    vi.stubGlobal('removeEventListener', () => {});
    const ctx = /** @type {any} */ ({ sheet, t: (/** @type {string} */ key) => key });
    openSlidePanel(ctx, {
      kind: name, className: name, pageKey: 'page', prefix: name, pages: ['a', 'b'], start: 0, keyboard: { keys: null },
      renderPage: () => [], onPage: () => {}, onDetached: () => {},
    });
    const css = read(cssFile);
    for (const [node, base] of /** @type {const} */ ([[panel, '.sheet-panel'], [root, '.sheet']])) {
      const marks = String(node.className).split(' ').filter((c) => c.startsWith('has-'));
      expect(marks).toEqual([`has-${name}-body`]);
      expect(css).toContain(`${base}.${marks[0]} {`);
    }
    // 樣式表裡 .sheet／.sheet-panel 後面接的 has-* 只有這一個
    expect([...new Set(css.match(/\.sheet(?:-panel)?\.has-[\w-]+/g)?.map((m) => m.split('.has-')[1]))]).toEqual([`${name}-body`]);
  });

  it('小房間的面板：樣式表用 has-dr-body，openPanel 給的 className 是 dr-body', () => {
    const css = read('css/devroom.css');
    expect([...new Set(css.match(/\.sheet(?:-panel)?\.has-[\w-]+/g)?.map((m) => m.split('.has-')[1]))]).toEqual(['dr-body']);
    expect(read('js/game/features/devroom/ui.js')).toContain("className: 'dr-body'");
  });

  it('其他靠狀態的 class 也都有人加：重播縮圖、統計看板的按鈕列', () => {
    expect(read('css/game.css')).toContain('#replay-hud.has-scan + #toast');
    expect(read('js/game/features/replay.js')).toContain("classList.toggle('has-scan'");
    expect(read('css/devroom.css')).toContain('.dr-stats-actions.is-empty');
    expect(read('js/game/features/devroom/stats.js')).toContain("classList.toggle('is-empty'");
    expect(read('css/game.css')).toContain('.has-map-room > #sheet-body');
  });
});
