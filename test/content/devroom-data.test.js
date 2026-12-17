// 開發者小房間的展示資料：rooms/devroom/ 的展品與字典。
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { content, dicts, readJson } from '../helpers/content.js';
import { DENY_FRAGMENTS, DENY_HASHED } from '../helpers/privacy.js';

const room = readJson('content/rooms/devroom/devroom.json').devroom;
const zh = { devroom: readJson('content/rooms/devroom/zh-TW.json').devroom };
const en = { devroom: readJson('content/rooms/devroom/en.json').devroom };
const manifest = readJson('assets/manifest.json');
const making = readJson('content/rooms/devroom/making.json').making;

/** 公開版不能出現的一般詞：組別、老師、同學、本機路徑。 */
const FORBIDDEN = [
  '組別', '組員', '小組', '期末', '大學',
  '老師', '同學', '課堂', '課程', '上課', '學號',
  '/Users/', '~/', 'Library/', 'iCloud', 'obsidian',
  ...DENY_FRAGMENTS,
];

/**
 * 課名、學校名、組別編號：只放在 repo 外的私有清單（`hashed`，[字數, SHA-256]），
 * 檢查時對每個字串的每一段同長度子字串算雜湊比對。沒有私有清單時這項檢查略過。
 */
function groupHashes(/** @type {Array<[number, string]>} */ list) {
  /** @type {Map<number, Set<string>>} */
  const groups = new Map();
  for (const [len, hash] of list) {
    if (!groups.has(len)) groups.set(len, new Set());
    groups.get(len).add(hash);
  }
  return groups;
}

const forbiddenHashes = groupHashes(DENY_HASHED);

/** 字串裡有沒有哪一段的雜湊在清單裡；有就回傳那一段的雜湊。 @param {string} text @param {Map<number, Set<string>>} [groups] */
function hashedHit(text, groups = forbiddenHashes) {
  const chars = [...text];
  for (const [len, hashes] of groups) {
    for (let i = 0; i + len <= chars.length; i += 1) {
      const hash = createHash('sha256').update(chars.slice(i, i + len).join('')).digest('hex');
      if (hashes.has(hash)) return hash;
    }
  }
  return null;
}

/** 字典攤平成 { 'devroom.x.y': 字串 }。 */
function flat(dict, prefix = '') {
  return Object.entries(dict).flatMap(([key, value]) =>
    (value && typeof value === 'object' ? flat(value, `${prefix}${key}.`) : [[`${prefix}${key}`, value]]));
}
const zhKeys = new Map(flat(zh));
const enKeys = new Map(flat(en));

/** 資料裡所有的字串（深度走訪）。 */
function strings(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((item) => strings(item, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((item) => strings(item, out));
  return out;
}
const dataStrings = strings(room);
const usedKeys = [...new Set(dataStrings.filter((text) => /^devroom\.[\w.-]+$/.test(text)))];

const pages = [...room.exhibits, ...(room.extras ?? [])].flatMap((exhibit) => (exhibit.sets ?? []).flatMap((set) => set.pages));

describe('開發者小房間：圖', () => {
  it('images 列的每個檔都在 public/assets/devroom/，是 PNG，尺寸寫對', () => {
    for (const [key, image] of Object.entries(room.images)) {
      const path = new URL(`../../public/${room.assetBase}${image.file}`, import.meta.url);
      expect(existsSync(path), key).toBe(true);
      const bytes = readFileSync(path);
      expect(bytes.toString('latin1', 1, 4), key).toBe('PNG');
      expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], key).toEqual(image.size);
    }
  });

  it('頁面、落選卡、紙團用到的圖都有列在 images；images 每張都有人用', () => {
    const refs = [
      ...pages.map((page) => page.img),
      ...room.rejects.flatMap((reject) => [reject.img, reject.walk, ...(reject.imgs ?? [])]),
      ...room.papers.map((paper) => paper.img),
      room.spot.before, room.spot.after,
      // 衣櫃：四個方向、跑步、對話頭像；書的封面
      ...(room.extras ?? []).flatMap((extra) => [...(extra.dirs ?? []), extra.run, extra.bust, ...(extra.sets ?? []).map((set) => set.book)]),
    ].filter(Boolean);
    for (const ref of refs) expect(room.images, ref).toHaveProperty(ref);
    for (const key of Object.keys(room.images)) expect(refs, key).toContain(key);
  });

  it('展覽圖片不進開場預載；衣櫃角色與借用的遊戲圖在 manifest 裡', () => {
    const files = Object.values(manifest).flatMap((m) => (typeof m === 'string' ? [m] : [m.file].filter(Boolean)));
    expect(files.filter((file) => file.startsWith('devroom/'))).toEqual([]);
    expect(manifest['dr-efina-dress']?.atlas).toBe('atlas/devroom.json');
    expect(manifest['dr-efina-dress-walk']?.atlas).toBe('atlas/devroom.json');
    for (const image of Object.values(room.images)) expect(image.file.startsWith('props/'), image.file).toBe(false);
    const borrowed = [
      ...room.exhibits.map((exhibit) => exhibit.anim).filter(Boolean),
      ...room.exhibits.flatMap((exhibit) => exhibit.back?.sprites ?? []),
    ];
    expect(borrowed.length).toBeGreaterThan(0);
    for (const key of borrowed) expect(manifest[key], key).toBeTruthy();
  });

  it('找不同：兩個熱點在圖裡、不重疊，前後兩張同尺寸', () => {
    const [w, h] = room.spot.size;
    expect(room.images[room.spot.before].size).toEqual([w, h]);
    expect(room.images[room.spot.after].size).toEqual([w, h]);
    expect(room.spot.spots).toHaveLength(2);
    for (const { rect: [x, y, rw, rh], center: [cx, cy] } of room.spot.spots) {
      expect(x >= 0 && y >= 0 && x + rw <= w && y + rh <= h).toBe(true);
      expect(cx >= x && cx <= x + rw && cy >= y && cy <= y + rh).toBe(true);
    }
    const [a, b] = room.spot.spots.map((spot) => spot.rect);
    expect(a[0] + a[2] <= b[0] || b[0] + b[2] <= a[0] || a[1] + a[3] <= b[1] || b[1] + b[3] <= a[1]).toBe(true);
  });
});

describe('開發者小房間：文字', () => {
  it('資料用到的每個 key 繁中與英文都有，而且是非空字串', () => {
    expect(usedKeys.length).toBeGreaterThan(100);
    for (const key of usedKeys) {
      expect(typeof zhKeys.get(key), `zh-TW ${key}`).toBe('string');
      expect(typeof enKeys.get(key), `en ${key}`).toBe('string');
      expect(zhKeys.get(key).trim(), key).not.toBe('');
      expect(enKeys.get(key).trim(), key).not.toBe('');
    }
  });

  it('兩個語言的鍵一樣，都放在 devroom.* 底下', () => {
    expect([...enKeys.keys()].sort()).toEqual([...zhKeys.keys()].sort());
    for (const key of zhKeys.keys()) expect(key.startsWith('devroom.'), key).toBe(true);
  });

  it('合併後的雙語字典查得到展品文字', () => {
    expect(dicts['zh-TW'].devroom).toEqual(zh.devroom);
    expect(dicts.en.devroom).toEqual(en.devroom);
    expect(content.devroom.exhibits).toHaveLength(10);
  });

  it('英文原話都標 translated', () => {
    for (const [id, quote] of Object.entries(room.quotes)) {
      expect(enKeys.get(quote.by), id).toContain('(translated)');
      expect(zhKeys.get(quote.by), id).toMatch(/^製作者，12\/\d+$/);
    }
  });

  it('沒有禁用字（組別、課名、學校、本機路徑）', () => {
    const all = [...dataStrings, ...zhKeys.values(), ...enKeys.values()];
    for (const text of all) {
      expect(FORBIDDEN.find((word) => text.includes(word)), text).toBeUndefined();
      expect(hashedHit(text), text).toBeNull();
    }
  });

  it('雜湊比對真的抓得到（用一個假字自我檢查）', () => {
    const fake = /** @type {[number, string]} */ ([5, createHash('sha256').update('測試用假字').digest('hex')]);
    expect(hashedHit('前面測試用假字後面', groupHashes([fake]))).toBe(fake[1]);
    expect(hashedHit('測試用假', groupHashes([fake]))).toBeNull();
    expect(hashedHit('祭典廣場')).toBeNull();
  });

  it('依長度分組後，同長度、重疊及含非 BMP 字元的禁詞都能檢出', () => {
    const words = ['甲乙', '乙甲', '乙🐉', '🐉丙丁', '甲乙'];
    const hashes = words.map((word) => createHash('sha256').update(word).digest('hex'));
    const groups = groupHashes(words.map((word, i) => [[...word].length, hashes[i]]));
    for (const [i, word] of words.entries()) expect(hashedHit(word, groups)).toBe(hashes[i]);
    // 直接比對原文作為基準，包含交疊、單一命中，以及只有部分相符的字串。
    for (const text of [...words.map((word) => `前${word}後`), '乙甲乙🐉甲乙', '', '甲🐉', '🐉乙甲']) {
      const matches = hashes.filter((_, i) => text.includes(words[i]));
      const hit = hashedHit(text, groups);
      if (matches.length) expect(matches, text).toContain(hit);
      else expect(hit, text).toBeNull();
    }
  });
});

describe('開發者小房間：結構', () => {
  it('10 件展示物件，id 不重複，旗標是 devroom/<id>', () => {
    const ids = room.exhibits.map((exhibit) => exhibit.id);
    expect(new Set(ids).size).toBe(10);
    for (const exhibit of room.exhibits) {
      expect(exhibit.flag).toBe(`devroom/${exhibit.id}`);
      expect(exhibit.panel).toBeTruthy();
      expect(exhibit.kind).toBeTruthy();
    }
  });

  it('每頁都有日期與出處；引用的原話都存在', () => {
    for (const page of pages) {
      expect(page.date, page.id).toMatch(/^2026-12-0\d$/);
      if (page.time !== null) expect(page.time, page.id).toMatch(/^\d\d:\d\d$/);
      expect(page.source, page.id).toMatch(/^devroom\.src\./);
      if (page.quote) expect(room.quotes, page.id).toHaveProperty(page.quote);
    }
    const quoteRefs = [...pages, ...room.timeline, ...room.rejects, ...room.papers]
      .map((item) => item.quote).filter(Boolean);
    for (const ref of quoteRefs) expect(room.quotes).toHaveProperty(ref);
  });

  it('時間軸 104 個節點，依時間排序，id 不重複', () => {
    expect(room.timeline).toHaveLength(104);
    expect(new Set(room.timeline.map((node) => node.id)).size).toBe(room.timeline.length);
    const times = room.timeline.map((node) => node.at);
    for (const at of times) expect(at).toMatch(/^2026-12-(0\d|1\d) \d\d:\d\d$/);
    expect([...times].sort()).toEqual(times);
  });

  it('時間軸對應的 making.json 里程碑（或告示板另加的段落 boardSegments）存在；連到的展示物件存在', () => {
    const milestones = new Set([...making.milestones, ...(room.boardSegments ?? [])].map((milestone) => milestone.id));
    const exhibits = new Set([...room.exhibits, ...(room.extras ?? [])].map((exhibit) => exhibit.id));
    for (const node of room.timeline) {
      expect(milestones, node.id).toContain(node.milestone);
      if (node.exhibit) expect(exhibits, node.id).toContain(node.exhibit);
    }
  });

  it('草稿桶與落選卡 id 不重複；成就兩項，「幕後花絮」要的旗標是 10 件展示物件＋4 件其他東西＋2 件被砍的小物（16 件）', () => {
    expect(new Set(room.papers.map((paper) => paper.id)).size).toBe(room.papers.length);
    expect(new Set(room.rejects.map((reject) => reject.id)).size).toBe(room.rejects.length);
    expect(room.achievements.map((ach) => ach.id)).toEqual(['devroom-all', 'devroom-spot']);
    // 幕後花絮：10 件展示物件＋草稿本、書架、藍圖、衣櫃，共 14 件（說明寫 14）
    const cuts = content.scenes.devroom.objects.filter((o) => o.cut).map((o) => `devroom/${o.id}`);
    expect(room.achievements[0].rule.flags).toEqual([...[...room.exhibits, ...room.extras].map((exhibit) => exhibit.flag), ...cuts]);
    expect(room.achievements[0].rule.flags).toHaveLength(16);
    expect(room.achievements[0].rule.flags).toEqual(expect.arrayContaining(['devroom/sketchbook', 'devroom/books', 'devroom/blueprint', 'devroom/wardrobe']));
    const known = new Set((content.achievements ?? []).map((ach) => ach.id));
    expect(known).toContain(room.unlock.achievement);
  });
});
