// @ts-check
// 「關於」裡的素材來源：音樂、音效、字型的作者、來源連結、授權與更動。
// 資料在 content/shared/credits.json（content.credits）；creditSections 整理成分區，renderCredits 畫進「關於」頁。
/** @import { Ctx, Translate } from '../../../../types/ctx' */

/** credits.json 裡的欄位可以是一個字串（所有語言一樣），也可以是 { 'zh-TW': …, en: … }。 @param {any} value @param {string} lang */
export function pickText(value, lang) {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  return String(value[lang] ?? value['zh-TW'] ?? '');
}

/** 「關於」的素材區塊，照這個順序；音樂與音效放在同一個標題底下，字型另開一個。 */
const KINDS = /** @type {const} */ (['music', 'sfx', 'font']);

/** 同一組曲目可能共用一句說明，後面再接各自的補充。 @param {Set<string>} notes @param {string} lang */
function creditNotes(notes, lang) {
  const sentences = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(lang, { granularity: 'sentence' }) : null;
  const seen = new Set();
  const lines = [];
  for (const note of notes) {
    const parts = sentences
      ? [...sentences.segment(note)].map(({ segment }) => segment)
      : note.split(/(?<=[。！？])|(?<=[.!?])(?=\s)/u);
    const fresh = parts.filter((part) => {
      const text = part.trim();
      if (!text || seen.has(text)) return false;
      seen.add(text);
      return true;
    }).join('').trim();
    if (fresh) lines.push(fresh);
  }
  return lines;
}

/**
 * 「關於」裡的素材來源（content.credits，檔案是 content/shared/credits.json）：依種類（音樂、音效、字型）分區，
 * 同一個作者、同一種授權的合成一組，附來源連結（連到來源網址）、授權（連到授權條款）、更動。
 * @param {any} credits content.credits @param {string} lang @param {Translate} t
 */
export function creditSections(credits, lang, t) {
  /** @type {any[]} */
  const items = credits?.items ?? [];
  return KINDS.map((kind) => {
    /** @type {Map<string, any>} */
    const groups = new Map();
    for (const item of items.filter((i) => i.kind === kind)) {
      const key = `${item.author ?? item.copyright}\n${item.license}`;
      let group = groups.get(key);
      if (!group) {
        const license = credits.licenses?.[item.license] ?? { name: item.license, url: '' };
        group = {
          author: item.author ?? '', copyright: item.copyright ?? '', names: [], license: { id: item.license, ...license },
          collections: new Set(), sources: [], changes: new Set(), modified: false, notes: new Set(),
        };
        groups.set(key, group);
      }
      if (item.collection) group.collections.add(item.collection);
      // 字型與沒有來源網址的（自己合成的音檔）直接列名稱
      if (kind === 'font' || !item.url) group.names.push(pickText(item.title, lang));
      if (item.note) group.notes.add(pickText(item.note, lang));
      // 音效只列出處（一整包），曲子與字型列各自的名稱；網址跟授權條款一樣的不重複列
      const label = kind === 'sfx' ? (item.collection ?? pickText(item.title, lang)) : pickText(item.title, lang);
      if (item.url && item.url !== group.license.url && !group.sources.some((/** @type {any} */ s) => s.title === label && s.url === item.url)) {
        group.sources.push({ title: label, url: item.url });
      }
      if (item.modified) {
        group.modified = true;
        if (item.changes) group.changes.add(pickText(item.changes, lang));
      }
    }
    return {
      kind,
      groups: [...groups.values()].map((group) => ({
        author: group.author && kind === 'music' && group.collections.size === 1
          ? `${group.author}${t('music.fromCollection', { name: [...group.collections][0] })}`
          : group.author,
        copyright: group.copyright,
        names: group.names,
        license: group.license,
        sources: group.sources,
        changes: group.modified ? [...group.changes].join(t('music.trackSep')) : t('music.unchanged'),
        notes: creditNotes(group.notes, lang),
      })),
    };
  }).filter((section) => section.groups.length);
}

/** 一個只有文字的元素。 @param {Document} doc @param {string} content @param {string} [tag] @param {string} [className] */
function textNode(doc, content, tag = 'p', className = '') {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  node.textContent = content;
  return node;
}

/** 開新分頁的外部連結。 @param {Document} doc @param {string} label @param {string} href */
function link(doc, label, href) {
  const a = doc.createElement('a');
  a.textContent = label;
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

/**
 * 一組素材：名稱、作者、著作權、來源連結、授權、更動、說明。
 * @param {Document} doc @param {Translate} t @param {string} kind
 * @param {ReturnType<typeof creditSections>[number]['groups'][number]} entry
 */
function creditItem(doc, t, kind, entry) {
  const item = doc.createElement('div');
  item.className = 'music-credit';
  item.dataset.credit = `${kind}:${entry.author || entry.copyright}`;
  if (entry.names.length) item.append(textNode(doc, `${t('music.name')}${entry.names.join(t('music.trackSep'))}`, 'p', 'music-credit-by'));
  if (entry.author) item.append(textNode(doc, `${t('music.by')}${entry.author}`, 'p', 'music-credit-by'));
  if (entry.copyright) item.append(textNode(doc, `${t('music.copyright')}${entry.copyright}`, 'p', 'music-credit-by'));
  if (entry.sources.length) {
    const tracks = doc.createElement('p');
    tracks.className = 'music-credit-tracks';
    tracks.append(t('music.source'));
    entry.sources.forEach((/** @type {any} */ track, /** @type {number} */ i) => {
      if (i) tracks.append(t('music.trackSep'));
      tracks.append(link(doc, track.title, track.url));
    });
    item.append(tracks);
  }
  const license = doc.createElement('p');
  license.className = 'music-credit-license';
  // All rights reserved（自製的）沒有授權條款的網址：只寫名稱
  license.append(t('music.license'), entry.license.url ? link(doc, entry.license.name, entry.license.url) : entry.license.name);
  item.append(license, textNode(doc, `${t('music.changes')}${entry.changes}`, 'p', 'music-credit-changes'));
  for (const note of entry.notes) item.append(textNode(doc, note, 'p', 'music-credit-note'));
  return item;
}

/** @type {WeakMap<HTMLElement, { lang: string, credits: any }>} 每個 #about-music 上次畫的是哪個語言、哪一份素材清單 */
const drawn = new WeakMap();

/**
 * 把素材來源畫進「關於」頁（返回鈕前面的 #about-music，第一次畫時建立）；沒有「關於」頁或素材清單就不畫。
 * 每次換場景都會叫（onRenderText）：語言與素材清單都跟上次一樣就不重畫（整理分組、切句子都省下來）。
 * @param {Document | undefined} doc @param {Ctx} ctx
 */
export function renderCredits(doc, ctx) {
  const about = doc?.getElementById?.('about');
  const credits = ctx.content.credits;
  if (!doc || !about || !credits) return;
  let box = doc.getElementById('about-music');
  if (!box) {
    box = doc.createElement('div');
    box.id = 'about-music';
    box.className = 'about-music';
    about.insertBefore(box, doc.getElementById('btn-about-back'));
  }
  const lang = ctx.i18n.lang;
  const last = drawn.get(box);
  if (last && last.lang === lang && last.credits === credits) return;
  const t = ctx.t;
  const nodes = [textNode(doc, t('music.aboutHeading'), 'h3'), textNode(doc, t('music.aboutNote'), 'p', 'about-music-note')];
  for (const section of creditSections(credits, lang, t)) {
    if (section.kind === 'font') nodes.push(textNode(doc, t('music.fontHeading'), 'h3'));
    else nodes.push(textNode(doc, t(`music.${section.kind}`), 'h4'));
    for (const entry of section.groups) nodes.push(creditItem(doc, t, section.kind, entry));
  }
  box.replaceChildren(...nodes);
  drawn.set(box, { lang, credits });
}
