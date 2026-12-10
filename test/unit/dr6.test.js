// Task DR6（12/11）：開發者房間公開版補上 12/10–12/11 的內容。
// 告示板「上線之後」一段、四句製作者的話、箱底三張新的落選稿（六張圖）、紙簍六張紙。
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import * as R from '../../public/js/game/devroom.js';
import { content, dicts } from '../helpers/content.js';

const room = content.devroom;
const making = content.making;
const zh = createI18n(dicts, 'zh-TW');
const en = createI18n(dicts, 'en');

const NODES = ['joystick', 'version', 'analytics', 'share-preview', 'sanctum', 'causes-sunrise', 'dialog-frame', 'opus', 'moving-bg', 'labels-kept'];
const QUOTES = ['bothLangs', 'ownMap', 'tryServer', 'noTerms'];
const REJECTS = ['conclusion-stones', 'sanctum-bg', 'causes-bg'];
const PAPERS = ['label-styles', 'stream-music', 'whole-anim', 'omikuji-box', 'no-tracking', 'no-rewrite'];

describe('告示板：公開版「上線之後」', () => {
  const seg = room.boardSegments.find((s) => s.id === 'launch');
  const nodes = room.timeline.filter((n) => n.milestone === 'launch');

  it('新段落接在試玩之後，屬於公開版；十個節點都在 12/10–12/11，兩種語言都有標題與內文', () => {
    expect(seg).toMatchObject({ phase: 'public', labelKey: 'devroom.tl.seg.launch', end: null });
    expect(zh.t(seg.labelKey)).toBe('公開版：上線之後');
    expect(en.t(seg.labelKey)).toBe('Public version: after launch');
    expect(nodes.map((n) => n.id)).toEqual(NODES);
    for (const n of nodes) {
      expect(n.at >= seg.start, n.id).toBe(true);
      expect(n.at, n.id).toMatch(/^2026-12-1[01] /);
      expect(n.showTime, n.id).toBe(false);
      for (const key of [n.title, n.body, n.source]) {
        expect(zh.t(key), key).not.toBe(key);
        expect(en.t(key), key).not.toBe(key);
      }
    }
  });

  it('沒有重複舊節點；公開版那一面加起來不超過 26 個（RV1）', () => {
    expect(new Set(room.timeline.map((n) => n.id)).size).toBe(room.timeline.length);
    const groups = R.timelineGroups(room.timeline, R.boardMilestones(making.milestones, room.boardSegments));
    const faces = R.timelineFaces(groups, making.phases);
    const count = (/** @type {{ groups: number[] }} */ f) => f.groups.reduce((sum, i) => sum + groups[i].nodes.length, 0);
    expect(faces.map((f) => f.id)).toEqual(['staged', 'public']);
    expect(count(faces[1])).toBeLessThanOrEqual(26);
    expect(faces[1].groups.map((i) => groups[i].id).at(-1)).toBe('launch');
  });

  it('搖桿那一筆寫 Luz；內文長度跟舊節點差不多（中文 ≤ 100 字）', () => {
    expect(zh.t('devroom.tl.joystick.title')).toMatch(/Luz/);
    expect(en.t('devroom.tl.joystick.body')).toMatch(/Luz/);
    for (const id of NODES) expect(zh.t(`devroom.tl.${id}.body`).length, id).toBeLessThanOrEqual(100);
  });
});

describe('製作者的話（12/10，DR6）', () => {
  it('四句都掛在節點或紙上；署名「製作者，12/10」，英文標 (translated)', () => {
    const used = new Set([...room.timeline, ...room.papers, ...room.rejects].map((x) => x.quote).filter(Boolean));
    for (const id of QUOTES) {
      expect(room.quotes[id], id).toMatchObject({ date: '2026-12-10', lang: 'zh-TW' });
      expect(used.has(id), id).toBe(true);
      expect(zh.t(`devroom.quote.${id}.by`)).toBe('製作者，12/10');
      expect(en.t(`devroom.quote.${id}.by`)).toBe('The maker, Dec 10 (translated)');
    }
  });
});

describe('落選稿（DR6）', () => {
  it('三張箱底的紙，六張圖都在 public/assets/devroom/，尺寸跟檔案一樣', () => {
    const byId = new Map(room.rejects.map((r) => [r.id, r]));
    const imgs = REJECTS.flatMap((id) => byId.get(id).imgs);
    expect(imgs).toHaveLength(6);
    for (const id of REJECTS) {
      expect(room.crate.notes, id).toContain(id);
      expect(room.crate.pool, id).not.toContain(id); // 不從箱子跳出來，名冊總數不變
    }
    for (const key of imgs) {
      const { file, size } = room.images[key];
      const url = new URL(`../../public/assets/devroom/${file}`, import.meta.url);
      expect(existsSync(url), key).toBe(true);
      const png = readFileSync(url);
      expect([png.readUInt32BE(16), png.readUInt32BE(20)], key).toEqual(size);
    }
  });

  it('紙簍多六張，兩種語言都有', () => {
    const ids = room.papers.map((p) => p.id);
    for (const id of PAPERS) {
      expect(ids, id).toContain(id);
      expect(zh.t(`devroom.paper.${id}`)).not.toBe(`devroom.paper.${id}`);
      expect(en.t(`devroom.paper.${id}`)).not.toBe(`devroom.paper.${id}`);
    }
  });
});

describe('個資界線', () => {
  it('新加的文字不提同學、組員、課程或學校；搖桿那一筆的 Luz 是唯一出現的人名代稱', () => {
    const keys = [
      ...NODES.flatMap((id) => [`devroom.tl.${id}.title`, `devroom.tl.${id}.body`]),
      ...QUOTES.map((id) => `devroom.quote.${id}.text`),
      ...REJECTS.flatMap((id) => [`devroom.reject.${id}.name`, `devroom.reject.${id}.reason`]),
      ...PAPERS.map((id) => `devroom.paper.${id}`),
    ];
    for (const k of keys) {
      expect(zh.t(k), k).not.toMatch(/同學|組員|隊友|課程|學校|期末/);
      expect(en.t(k), k).not.toMatch(/classmate|teammate|course|school|university/i);
    }
    const names = keys.flatMap((k) => [zh.t(k), en.t(k)]).join(' ').match(/\b(?:Efina|willson|ymz|Luz|Alex|Max|xMikux)\b/g) ?? [];
    expect([...new Set(names)]).toEqual(['Luz']);
  });
});
