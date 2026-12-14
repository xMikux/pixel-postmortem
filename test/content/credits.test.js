// 素材的作者與授權（public/content/shared/credits.json）跟實際放在 public/audio、public/fonts 的檔案要一一對得上。
import { existsSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { assembleContent } from '../../public/js/game/content.js';
import { creditSections, pickText } from '../../public/js/game/features/music.js';
import { createI18n } from '../../public/js/engine/i18n.js';
import { content, dicts, readJson } from '../helpers/content.js';

const credits = content.credits;
const PUBLIC = new URL('../../public/', import.meta.url);
const KINDS = ['music', 'sfx', 'font'];

/** public/<dir> 底下（含子資料夾）的檔案，換成網址路徑（/audio/cc0/x.mp3）。 */
const walk = (dir) => readdirSync(new URL(`${dir}/`, PUBLIC), { recursive: true })
  .filter((rel) => /\.[a-z0-9]+$/i.test(rel))
  .map((rel) => `/${dir}/${rel}`)
  .sort();

describe('credits.json：每一筆都有完整的出處', () => {
  it('index.json 的 credits 讓載入器把它放進 content.credits', () => {
    expect(readJson('content/index.json').credits).toBe('shared/credits');
    expect(credits).toEqual(readJson('content/shared/credits.json'));
    expect(content.audio.credits).toBeUndefined(); // 搬走了，不留兩份
    expect(content.audio.licenses).toBeUndefined();
  });

  it('載入已發布的中英文意見回饋表單與台灣時間的收件期限', () => {
    expect(credits.feedback).toEqual({
      forms: { 'zh-TW': '1WrbkQ', en: 'jeB0y6' },
      closesAt: '2027-01-31T23:59:00+08:00',
    });
  });

  it('沒有宣告 credits 的 index（舊的測試、別的專案）照樣載得進來，不去要 credits.json', async () => {
    const fetched = [];
    const fetcher = async (url) => { fetched.push(url); return { ok: true, status: 200, json: async () => ({}) }; };
    const loaded = await assembleContent({ version: 2 }, '/c/', fetcher);
    expect(loaded.credits).toBeUndefined();
    expect(fetched).toEqual([]);
  });

  it('每一筆：id 不重複、種類、名稱、授權、網址、是否修改', () => {
    expect(credits.items.length).toBeGreaterThan(0);
    const ids = credits.items.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const item of credits.items) {
      const where = `${item.id} (${item.file})`;
      expect(KINDS, where).toContain(item.kind);
      for (const lang of ['zh-TW', 'en']) expect(pickText(item.title, lang), `${where} title ${lang}`).toBeTruthy();
      expect(credits.licenses, where).toHaveProperty(item.license);
      expect(item.author || item.copyright, `${where} 沒有作者也沒有著作權人`).toBeTruthy();
      // 自己合成的（All rights reserved）沒有外部來源網址
      if (item.license === 'arr') expect(item.url, where).toBe('');
      else expect(item.url, where).toMatch(/^(https:\/\/|\/fonts\/)/);
      expect(typeof item.modified, where).toBe('boolean');
      if (item.modified) {
        for (const lang of ['zh-TW', 'en']) expect(pickText(item.changes, lang), `${where} changes ${lang}`).toBeTruthy();
      } else {
        expect(item.changes, where).toBeNull();
      }
    }
    for (const [id, license] of Object.entries(credits.licenses)) {
      expect(license.name, id).toBeTruthy();
      if (id === 'arr') continue; // All rights reserved：說明在 ASSETS-LICENSE.md（不在 public/ 底下），沒有網址
      expect(license.url, id).toMatch(/^(https:\/\/|\/fonts\/)/);
    }
  });

  it('授權跟檔案放的資料夾一致：cc0/ 是 CC0、ccby/ 是 CC BY 4.0（要有作者與 https 來源）、字型是 OFL', () => {
    for (const item of credits.items) {
      if (item.file.startsWith('/audio/cc0/')) expect(item.license, item.file).toBe('cc0');
      else if (item.file.startsWith('/audio/ccby/')) {
        expect(item.license, item.file).toBe('ccby4');
        expect(item.author, item.file).toBeTruthy();
        expect(item.url, item.file).toMatch(/^https:\/\//);
      } else if (item.file.startsWith('/audio/original/')) {
        // 自己用 scripts/chiptune.mjs 合成的，跟自製美術一樣 All rights reserved，著作權人 xMikux
        expect(item.license, item.file).toBe('arr');
        expect(item.author, item.file).toBe('xMikux');
        expect(item.copyright, item.file).toBe('xMikux');
        for (const lang of ['zh-TW', 'en']) expect(pickText(item.note, lang), item.file).toMatch(/chiptune\.mjs/);
      } else if (item.file.startsWith('/fonts/')) expect(item.license, item.file).toBe('ofl');
      else throw new Error(`${item.file} 不在 audio/ 或 fonts/ 底下`);
      expect(item.kind === 'font', item.file).toBe(item.file.startsWith('/fonts/'));
    }
    expect(credits.licenses.ccby4.url).toBe('https://creativecommons.org/licenses/by/4.0/');
    expect(credits.licenses.cc0.url).toBe('https://creativecommons.org/publicdomain/zero/1.0/');
  });
});

describe('credits.json 與 public/audio、public/fonts 的檔案一一對應', () => {
  const licenseFiles = credits.items.filter((i) => i.licenseFile).map((i) => i.licenseFile);

  it('每一筆的檔案都存在（字型連授權檔也要在）', () => {
    for (const item of credits.items) {
      for (const file of [item.file, ...(item.alternateFiles ?? [])]) expect(existsSync(new URL(`.${file}`, PUBLIC)), `${file} 不存在`).toBe(true);
      if (item.licenseFile) expect(existsSync(new URL(`.${item.licenseFile}`, PUBLIC)), `${item.licenseFile} 不存在`).toBe(true);
    }
  });

  it('反過來：public/audio 的每個音檔、public/fonts 的每個字型都有一筆（不會有沒標出處的素材）', () => {
    const listed = new Set(credits.items.flatMap((i) => [i.file, ...(i.alternateFiles ?? [])]));
    const audioFiles = walk('audio').filter((f) => /\.(mp3|wav|ogg|m4a|flac)$/i.test(f));
    const fontFiles = walk('fonts').filter((f) => /\.(woff2?|ttf|otf)$/i.test(f));
    expect(audioFiles.length).toBeGreaterThan(0);
    expect(fontFiles.length).toBeGreaterThan(0);
    for (const file of [...audioFiles, ...fontFiles]) expect(listed.has(file), `${file} 沒有列在 credits.json`).toBe(true);
    // fonts/ 與 audio/ 裡其他的檔，只能是登記過的授權檔或 CREDITS.md
    const others = [...walk('audio'), ...walk('fonts')].filter((f) => !audioFiles.includes(f) && !fontFiles.includes(f));
    for (const file of others) expect([...licenseFiles, '/audio/CREDITS.md'], file).toContain(file);
  });

  it('遊戲用到的曲子與音效（audio.json）都有出處，種類也對：曲子是 music、音效是 sfx', () => {
    const byFile = new Map(credits.items.flatMap((i) => [i.file, ...(i.alternateFiles ?? [])].map((file) => [file, i])));
    for (const file of Object.values(content.audio.tracks).flat()) expect(byFile.get(file)?.kind, file).toBe('music');
    for (const file of Object.values(content.audio.sfx).flat()) expect(byFile.get(file)?.kind, file).toBe('sfx');
    for (const file of Object.values(content.audio.cues).flat()) expect(byFile.get(file)?.kind, file).toBe('music');
  });

  it('過關、失敗換成自製的；換掉的舊音效檔還在、條目保留，註明只在開發者的小房間播', () => {
    expect(content.audio.sfx.clear).toEqual(['/audio/original/jingle-clear.ogg', '/audio/original/jingle-clear.mp3']);
    expect(content.audio.sfx.fail).toEqual(['/audio/original/jingle-fail.ogg', '/audio/original/jingle-fail.mp3']);
    for (const file of ['/audio/cc0/kenney-jingle-nes00.mp3', '/audio/cc0/sfx-negative1.wav']) {
      expect(existsSync(new URL(`.${file}`, PUBLIC)), file).toBe(true);
      const item = credits.items.find((i) => i.file === file);
      expect(item.license, file).toBe('cc0');
      expect(pickText(item.note, 'zh-TW'), file).toMatch(/開發者的小房間/);
      expect(pickText(item.note, 'en'), file).toMatch(/Developer's Den/);
    }
  });

  it('CSS 載入的字型有登記', () => {
    const fonts = credits.items.filter((i) => i.kind === 'font').map((i) => i.file);
    expect(fonts).toContain('/fonts/Cubic_11.woff2');
  });
});

describe('「關於」從 credits.json 產生（中英）', () => {
  for (const lang of ['zh-TW', 'en']) {
    it(`${lang}：每一筆素材都出現在某一組裡，作者、授權、更動都有字`, () => {
      const t = createI18n(dicts, lang).t;
      const sections = creditSections(credits, lang, t);
      expect(sections.map((s) => s.kind)).toEqual(KINDS);
      const shownAuthors = new Set(sections.flatMap((s) => s.groups.map((g) => g.author.split(/[（( ]/)[0] || g.copyright)));
      for (const item of credits.items) {
        expect([...shownAuthors].some((a) => (item.author ?? item.copyright).startsWith(a)), item.id).toBe(true);
      }
      for (const group of sections.flatMap((s) => s.groups)) {
        expect(group.license.name).toBeTruthy();
        if (group.license.id !== 'arr') expect(group.license.url).toBeTruthy();
        expect(group.changes).toBeTruthy();
        expect(`${group.author}${group.changes}${group.sources.map((s) => s.title).join('')}`).not.toMatch(/\bmusic\.\w+/);
      }
      // 曲名與音效的出處都列到，不漏
      const shownTitles = sections.flatMap((s) => s.groups.flatMap((g) => [...g.sources.map((x) => x.title), ...g.names]));
      for (const item of credits.items.filter((i) => i.kind === 'music')) expect(shownTitles, item.id).toContain(pickText(item.title, lang));
    });

    it(`${lang}：同一組的相同說明只列一次，落選曲目的補充仍保留`, () => {
      const group = creditSections(credits, lang, createI18n(dicts, lang).t)
        .find(({ kind }) => kind === 'music').groups.find((entry) => entry.license.id === 'arr');
      const same = credits.items.filter((item) => item.kind === 'music' && item.license === 'arr')
        .map((item) => pickText(item.note, lang));
      expect(same.filter((note) => note === same[0]).length).toBeGreaterThan(1);
      const extra = same.find((note) => note.startsWith(same[0]) && note !== same[0]).slice(same[0].length).trim();
      expect(group.notes).toEqual([same[0], extra]);
    });
  }

  it('有改過的標「更動」、沒改的標沒有更動；字型列作者與著作權人', () => {
    const zh = creditSections(credits, 'zh-TW', createI18n(dicts, 'zh-TW').t);
    const font = zh.find((s) => s.kind === 'font').groups[0];
    expect(font.author).toBe('ACh-K');
    expect(font.copyright).toMatch(/M\+ FONTS PROJECT/);
    expect(font.license.name).toBe('SIL OFL 1.1');
    expect(zh.find((s) => s.kind === 'sfx').groups.every((g) => g.changes === '沒有更動')).toBe(true);
    // 自己合成的（xMikux）沒有改別人的東西，其他曲子都有轉檔或調音量
    expect(zh.find((s) => s.kind === 'music').groups.filter((g) => g.license.id !== 'arr').every((g) => g.changes !== '沒有更動')).toBe(true);
    // 自製的那一組列出名稱、著作權人、說明
    const own = zh.find((s) => s.kind === 'music').groups.find((g) => g.license.id === 'arr');
    expect(own.author).toBe('xMikux');
    expect(own.copyright).toBe('xMikux');
    expect(own.names).toContain('開場「偵探感」');
    expect(own.notes.join('')).toMatch(/chiptune\.mjs/);
  });
});
