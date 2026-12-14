// @ts-check
// 標題畫面按開始／繼續之後進場出錯：不能變成沒人接的 Promise 錯誤，畫面回到可以再按的標題，並顯示載入失敗的字。
import { readFileSync } from 'node:fs';
import { defaultTreeAdapter, parse } from 'parse5';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import { emptySave } from '../../public/js/game/save.js';
import { createTitle } from '../../public/js/ui/title.js';
import { dicts } from '../helpers/content.js';
import { fakeDocument } from '../helpers/dom-tree.js';

const page = parse(readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8'));

/** 從實際入口頁取出元素與屬性，交給假的 DOM。
 * @param {import('parse5').DefaultTreeAdapterMap['parentNode']} source @param {HTMLElement} parent */
function mount(source, parent) {
  for (const node of source.childNodes.filter(defaultTreeAdapter.isElementNode)) {
    const element = document.createElement(node.tagName);
    for (const { name, value } of node.attrs) element.setAttribute(name, value);
    element.id = element.getAttribute('id') ?? '';
    element.className = element.getAttribute('class') ?? '';
    element.hidden = element.hasAttribute('hidden');
    element.dataset.lang = element.getAttribute('data-lang') ?? '';
    parent.append(element);
    mount(node, element);
  }
}

/** @param {(fresh: boolean) => Promise<void>} onEnter */
async function setup(onEnter) {
  const doc = fakeDocument();
  vi.stubGlobal('document', doc);
  vi.stubGlobal('addEventListener', vi.fn());
  vi.stubGlobal('removeEventListener', vi.fn());
  mount(page, doc.body);
  Object.assign(doc, { documentElement: doc.querySelector('html'), querySelectorAll: doc.body.querySelectorAll });
  const i18n = createI18n(dicts, 'zh-TW');
  const sprites = Promise.resolve(null);
  const title = createTitle({
    i18n, dicts, sprites, store: { get: () => emptySave(), set: vi.fn() }, onEnter,
    game: { ctx: { content: { credits: {} } }, renderText: vi.fn(), renderSaveNotice: vi.fn() },
  });
  await sprites;
  title.render();
  return { doc, i18n };
}

/** 等 Promise 鏈跑完。 */
const settle = () => new Promise((resolve) => { setTimeout(resolve, 0); });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('標題畫面：進場出錯', () => {
  for (const id of ['btn-start', 'btn-continue']) {
    it(`${id}：錯誤印到主控台、顯示載入失敗、按鈕還原，可以再按一次`, async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const onEnter = vi.fn(async () => { throw new Error('enter boom'); });
      const { doc, i18n } = await setup(onEnter);
      const button = doc.getElementById(id);
      button.click();
      await settle();
      expect(error).toHaveBeenCalledWith(expect.objectContaining({ message: 'enter boom' }));
      expect(doc.getElementById('loading').textContent).toBe(i18n.t('ui.loadFailed'));
      expect(doc.getElementById('title').hidden).toBe(false);
      expect(doc.getElementById('btn-start').disabled).toBe(false);
      expect(doc.getElementById('btn-continue').disabled).toBe(false);
      // 沒有卡住：再按一次會再試
      button.click();
      await settle();
      expect(onEnter).toHaveBeenCalledTimes(2);
    });
  }

  it('進場成功：不顯示載入失敗', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { doc, i18n } = await setup(async () => {});
    doc.getElementById('btn-start').click();
    await settle();
    expect(error).not.toHaveBeenCalled();
    expect(doc.getElementById('loading').textContent).not.toBe(i18n.t('ui.loadFailed'));
  });
});
