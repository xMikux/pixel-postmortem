// Task RN1：遊戲名稱改成 Pixel Postmortem、依瀏覽器語言決定第一次的語言、開發者房間記 Alex。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { guessLang } from '../../public/js/engine/i18n.js';
import { content, dicts } from '../helpers/content.js';

const LANGS = ['zh-TW', 'en'];
const lookup = (dict, key) => key.split('.').reduce((node, part) => node?.[part], dict);

describe('第一次開遊戲的語言（還沒存過語言時看 navigator.languages）', () => {
  it('第一個是中文（zh、zh-TW、zh-CN、zh-Hant…）用繁中', () => {
    for (const code of ['zh', 'zh-TW', 'zh-CN', 'zh-Hant-TW', 'ZH-tw']) expect(guessLang([code, 'en-US']), code).toBe('zh-TW');
  });

  it('其他語言用英文，看的是第一個', () => {
    expect(guessLang(['en-US', 'zh-TW'])).toBe('en');
    expect(guessLang(['ja'])).toBe('en');
    expect(guessLang(['fr-FR', 'en'])).toBe('en');
    expect(guessLang('en-GB')).toBe('en');
  });

  it('沒有資訊就用繁中', () => {
    expect(guessLang([])).toBe('zh-TW');
    expect(guessLang(undefined)).toBe('zh-TW');
    expect(guessLang('')).toBe('zh-TW');
  });
});

describe('遊戲名稱 Pixel Postmortem', () => {
  it('卡片上的名字（同時是分頁標題）、開場大字（兩行疊字）', () => {
    for (const lang of LANGS) {
      const d = dicts[lang];
      expect(d.game.title, lang).toBe('Pixel Postmortem'); // 卡片與分頁標題同一個鍵（大寫開頭）
      expect(d.game.tentative, lang).toBe('');
      expect(d.intro.logo.title, lang).toBe('PIXEL POSTMORTEM');
      expect(d.intro.logo.titleStacked, lang).toBe('PIXEL\nPOSTMORTEM');
    }
  });

  it('開場小字與副標跟著語言：兩種語言不一樣', () => {
    expect(dicts['zh-TW'].intro.logo.tag).not.toBe(dicts.en.intro.logo.tag);
    expect(dicts['zh-TW'].game.subtitle).not.toBe(dicts.en.game.subtitle);
    expect(dicts.en.intro.logo.tag).toMatch(/^[A-Za-z0-9 ]+$/);
  });

  it('畫面文字沒有舊名字 pixel-rpg；網頁 <title> 是 Pixel Postmortem', () => {
    for (const lang of LANGS) expect(JSON.stringify(dicts[lang])).not.toMatch(/pixel-rpg/i);
    const html = readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');
    expect(html).toMatch(/<title>Pixel Postmortem<\/title>/);
    expect(html).not.toMatch(/pixel-rpg/i);
  });

  it('存檔的鍵跟著專案改名（pixel-postmortem-save；舊鍵的存檔不轉移）', () => {
    const save = readFileSync(new URL('../../public/js/game/save.js', import.meta.url), 'utf8');
    expect(save).toContain("'pixel-postmortem-save'");
    expect(save).not.toContain('pixel-rpg');
    expect(JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).name).toBe('pixel-postmortem');
  });
});

describe('開發者房間告示板：Alex 那一筆', () => {
  it('公開版接在 ach-icons 後面，兩種語言都寫 Alex 與 Pixel Postmortem，沒有別的名字', () => {
    const ids = content.devroom.timeline.map((n) => n.id);
    const node = content.devroom.timeline[ids.indexOf('game-name')];
    expect(ids.indexOf('game-name')).toBe(ids.indexOf('ach-icons') + 1); // 後面接 MU1 的 original-music
    expect(node.id).toBe('game-name');
    expect(node.milestone).toBe('playtest');
    expect(node.showTime).toBe(false);
    for (const lang of LANGS) {
      const title = lookup(dicts[lang], node.title);
      const body = lookup(dicts[lang], node.body);
      expect(title, lang).toMatch(/Pixel Postmortem/);
      expect(body, lang).toMatch(/Alex/);
      expect(body, lang).toMatch(/Pixel Postmortem/);
    }
  });
});
