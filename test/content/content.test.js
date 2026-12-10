import { describe, expect, it } from 'vitest';
import { textKeys, validateContent } from '../../public/js/game/content.js';
import { createI18n, lookup } from '../../public/js/engine/i18n.js';
import { enterDoor } from '../../public/js/engine/world.js';
import { DRAGON_KIND, KINDS } from '../../public/js/game/progress.js';

import { content, dicts, readJson } from '../helpers/content.js';

const zh = dicts['zh-TW'];
const en = dicts.en;
const manifest = readJson('assets/manifest.json');

/** 字典裡所有字串的鍵 */
function allKeys(dict, prefix = '') {
  return Object.entries(dict).flatMap(([key, value]) =>
    typeof value === 'object' ? allKeys(value, `${prefix}${key}.`) : [`${prefix}${key}`]);
}

describe('內容檔', () => {
  it('通過檢查：門通到存在的場景、物件走得到、起點在可走範圍內', () => {
    expect(validateContent(content)).toEqual([]);
  });

  it('場景與物件用到的字，繁中與英文都有', () => {
    for (const key of textKeys(content)) {
      expect(lookup(zh, key), `zh-TW 缺 ${key}`).toBeTypeOf('string');
      expect(lookup(en, key), `en 缺 ${key}`).toBeTypeOf('string');
    }
  });

  it('繁中與英文的鍵一樣多（沒有只寫一邊的）', () => {
    expect(allKeys(en).sort()).toEqual(allKeys(zh).sort());
  });

  it('用到的圖都在 manifest 裡（12 種角色、龍、影子、重播的物件、偵測器）', () => {
    const used = new Set(['emotes', 'twinkle', 'detector', 'detector-off', 'admin', 'chest-open', 'chest-glow']);
    for (const kind of [...KINDS, DRAGON_KIND, content.ghost.kind, content.player.kind]) {
      used.add(`char-${kind}`);
      used.add(`char-${kind}-walk`);
    }
    for (const scene of Object.values(content.scenes)) {
      used.add(scene.bg);
      for (const obj of [...scene.objects, ...(scene.replay?.objects ?? [])]) {
        if (obj.sprite !== 'none') used.add(obj.sprite);
        if (obj.clearedSprite) used.add(obj.clearedSprite);
        if (obj.portrait) used.add(obj.portrait);
      }
    }
    for (const key of used) expect(manifest[key], key).toBeTruthy();
  });

  it('每間有重播的房間都有一塊紀錄碎片，重播完拿到 flow 裡的證據卡', () => {
    for (const entry of content.flow) {
      const scene = content.scenes[entry.room];
      if (entry.room === 'causes' || entry.room === 'defend') continue; // 配對展示台與蓋防線，沒有重播（test/causes.test.js、defense.test.js）
      if (entry.room === 'interlude') {
        const cards = scene.objects.filter((obj) => obj.card).map((obj) => obj.card);
        expect(cards.sort()).toEqual([...entry.cards].sort());
        expect(scene.replay).toBeUndefined();
      } else {
        expect(scene.replay, entry.room).toBeTruthy();
        expect(scene.objects.filter((obj) => obj.fragment && obj.sprite === 'fragment'), entry.room).toHaveLength(1);
      }
    }
  });

  it('每張證據卡都有來源，每個來源都有原始網址與 Wayback 備份', () => {
    for (const card of Object.values(content.cards)) {
      expect(card.sources.length).toBeGreaterThan(0);
      for (const key of card.sources) {
        const source = content.sources[key];
        expect(source.url).toMatch(/^https:\/\//);
        expect(source.archive).toMatch(/^https:\/\/web\.archive\.org\/web\/\d{14}\//);
        expect(source.archive.endsWith(source.url)).toBe(true);
        if (source.en) expect(source.en.archive.endsWith(source.en.url)).toBe(true);
      }
    }
  });

  it('原版標「公開資料尚未確認」「官方研判」的地方照樣標', () => {
    expect(zh.card.parcel.body).toContain('公開資料尚未確認');
    expect(en.card.parcel.body).toContain('not confirmed in public sources');
    expect(zh.card.secrets.body).toContain('官方研判');
    expect(zh.card.regions.body).toContain('研判');
  });

  it('只有龍看得到的線索有三個，都在第一、二章（含大廳）', () => {
    const clues = Object.entries(content.scenes).flatMap(([id, scene]) =>
      scene.objects.filter((obj) => obj.dragon).map((obj) => [id, obj.id]));
    expect(clues).toEqual([['lobby', 'clue-scale'], ['mgmt', 'clue-bitten'], ['platformdb', 'clue-fork']]);
  });

  it('內容與字典裡沒有 vip 這個詞', () => {
    const text = JSON.stringify([content, zh, en]).toLowerCase();
    expect(text).not.toContain('vip');
  });

  it('大廳的門通到第二個場景，第二個場景的門回到大廳', () => {
    const lobbyDoor = content.scenes.lobby.objects.find((obj) => obj.door);
    const there = enterDoor(lobbyDoor, content);
    expect(there?.scene).toBe('services');
    const back = enterDoor(content.scenes.services.objects.find((obj) => obj.door), content);
    expect(back?.scene).toBe('lobby');
  });

  it('i18n 缺字時退回繁中（用真的字典）', () => {
    const partial = { 'zh-TW': zh, en: { ...en, scene: {} } };
    expect(createI18n(partial, 'en').t('scene.lobby.name')).toBe(zh.scene.lobby.name);
  });
});
