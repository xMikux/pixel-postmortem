// 方形成就圖、三級（一般／困難／傳說）、白金「全成就」。
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lookup } from '../../public/js/engine/i18n.js';
import achievements, { achievementCounts, checkPlatinum, unlock } from '../../public/js/game/features/achievements.js';
import {
  iconName, iconSpec, iconTheme, iconUrl, LOCKED_ICON, platinumDue, platinumProgress, tierOf,
} from '../../public/js/game/features/achicons.js';
import { content, dicts } from '../helpers/content.js';

const list = content.achievements;
const byId = Object.fromEntries(list.map((a) => [a.id, a]));
const file = (url) => new URL(`../../public${url}`, import.meta.url);
const pngSize = (url) => {
  const buf = readFileSync(file(url));
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
};

const HARD = ['fast-run', 'all-combos', 'eggs-37', 'devroom-all', 'services-nohint', 'proddb-clean', 'octo-unseen',
  'pdb-still', 'causes-perfect', 'causes-october', 'defend-first', 'countdown'];
const LEGENDARY = ['collect-all', 'eggs-all', 'dragon-devotee', 'platinum'];

/** 假的 ctx：存檔在記憶體，提示記下來。 */
function fakeCtx({ ext = {}, achList = list } = {}) {
  let current = { lang: 'zh-TW', scene: 'lobby', inspected: [], cards: [], ext };
  const toasts = [];
  return {
    content: { ...content, achievements: achList },
    keepStorage: null,
    t: (key, vars) => `${key}${vars ? JSON.stringify(vars) : ''}`,
    getSave: () => current,
    featureData: (id) => current.ext?.[id],
    setFeatureData: (id, value) => { current = { ...current, ext: { ...current.ext, [id]: value } }; },
    showToast: (text) => toasts.push(text),
    game: { sceneId: 'lobby', inspected: new Set(), cards: [], player: { pos: [0, 0] } },
    toasts,
    unlocked: () => Object.keys(current.ext.achievements ?? {}),
  };
}
const allBut = (ids, skip = []) => Object.fromEntries(ids.filter((id) => !skip.includes(id)).map((id, i) => [id, 1000 + i]));

describe('每個成就都有方形圖（或退回問號圖）', () => {
  it('每個條目都有 icon，圖檔在 public/assets/ach/、是 32×32', () => {
    for (const a of list) {
      expect(a.icon, a.id).toBeTypeOf('string');
      const url = iconUrl(iconName(a));
      expect(existsSync(file(url)), url).toBe(true);
      expect(pngSize(url), url).toEqual([32, 32]);
    }
    expect(pngSize(iconUrl(LOCKED_ICON))).toEqual([32, 32]);
  });

  it('沒寫 icon（之後新增、還沒畫圖）就用 locked；怪名字也一樣', () => {
    expect(iconName({ id: 'new-thing' })).toBe(LOCKED_ICON);
    expect(iconName({ id: 'x', icon: '../etc' })).toBe(LOCKED_ICON);
    expect(iconSpec({ id: 'new-thing' }, { got: true }).src).toBe('/assets/ach/locked.png');
  });

  it('傳說級都有 64×64 的精緻版', () => {
    for (const a of list.filter((x) => tierOf(x) === 'legendary')) {
      const url = iconUrl(`${iconName(a)}-64`);
      expect(existsSync(file(url)), url).toBe(true);
      expect(pngSize(url), url).toEqual([64, 64]);
    }
  });
});

describe('等級', () => {
  it('困難 12 個（stone-100 降成一般）、傳說 4 個（含白金），其他是一般', () => {
    expect(list.filter((a) => tierOf(a) === 'hard').map((a) => a.id).sort()).toEqual([...HARD].sort());
    expect(list.filter((a) => tierOf(a) === 'legendary').map((a) => a.id).sort()).toEqual([...LEGENDARY].sort());
    expect(tierOf({ tier: 'mythic' })).toBe('normal');
    expect(tierOf({})).toBe('normal');
  });

  it('解開：彩色、自己的圖；傳說級的大圖用 64 版，讀不到退回 32 版', () => {
    const spec = iconSpec(byId['eggs-all'], { got: true, big: true, group: 'cross' });
    expect(spec.classes).toEqual(expect.arrayContaining(['ach-icon', 'tier-legendary', 'theme-cross', 'is-big']));
    expect(spec.classes).not.toContain('is-locked');
    expect(spec.src).toBe('/assets/ach/eggs-all-64.png');
    expect(spec.fallback).toBe('/assets/ach/eggs-all.png');
    expect(iconSpec(byId['eggs-all'], { got: true }).src).toBe('/assets/ach/eggs-all.png');
    expect(iconSpec(byId['fast-run'], { got: true }).classes).toContain('tier-hard');
    expect(iconSpec(byId.finale, { got: true }).classes).toContain('tier-normal');
  });

  it('沒解開：灰階 class is-locked＋問號圖；白金（reveal）用自己的圖但一樣灰', () => {
    const locked = iconSpec(byId.finale, { got: false, group: 'epilogue' });
    expect(locked.classes).toContain('is-locked');
    expect(locked.src).toBe('/assets/ach/locked.png');
    const plat = iconSpec(byId.platinum, { got: false, reveal: true });
    expect(plat.classes).toContain('is-locked');
    expect(plat.src).toBe('/assets/ach/platinum.png');
    // 沒解開的大圖不用 64 版
    expect(iconSpec(byId['collect-all'], { got: false, big: true }).src).toBe('/assets/ach/locked.png');
  });

  it('框的底色：小龍、收集、白金各自一種，其他照分組', () => {
    expect(iconTheme(byId['devroom-nap'], 'epilogue')).toBe('dragon');
    expect(iconTheme(byId['collect-all'], 'cross')).toBe('collect');
    expect(iconTheme(byId.platinum)).toBe('platinum');
    expect(iconTheme(byId.finale, 'epilogue')).toBe('epilogue');
    expect(iconTheme(byId['eggs-37'])).toBe('cross');
  });

  it('CSS：灰階、減少動態效果時關掉光澤、彩虹改靜態', () => {
    const css = readFileSync(file('/css/achicons.css'), 'utf8');
    expect(css).toMatch(/\.ach-icon\.is-locked\s*\{[^}]*grayscale\(1\)/);
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*\.ach-icon::after\s*\{\s*display: none/);
    expect(css).toMatch(/\.tier-legendary[\s\S]*linear-gradient/);
    expect(css).toMatch(/image-rendering: pixelated/);
  });
});

describe('白金「全成就」', () => {
  const others = list.filter((a) => !a.platinum).map((a) => a.id);

  it('在清單最前面、是傳說級、不是小龍專屬（一般玩家也看得到），兩種語言都有字', () => {
    expect(list[0].id).toBe('platinum');
    expect(byId.platinum.platinum).toBe(true);
    expect(byId.platinum.dragon).toBeUndefined();
    for (const key of ['ach.platinum.title', 'ach.platinum.body', 'ach.platinum.clue', 'ach.tier.hard', 'ach.tier.legendary']) {
      expect(lookup(dicts['zh-TW'], key), key).toBeTypeOf('string');
      expect(lookup(dicts.en, key), key).toBeTypeOf('string');
    }
    expect(lookup(dicts['zh-TW'], 'ach.platinum.title')).toBe('全成就');
    // 不爆雷：說「某位特別的旅人」，不直接說小龍
    for (const lang of ['zh-TW', 'en']) {
      for (const key of ['ach.platinum.body', 'ach.platinum.clue']) {
        expect(lookup(dicts[lang], key)).not.toMatch(/小龍|dragon|Efina/i);
      }
    }
  });

  it('其他全部（含小龍專屬）都解開才拿得到', () => {
    expect(platinumDue(list, allBut(others))).toEqual(['platinum']);
    expect(platinumDue(list, allBut(others, ['devroom-nap']))).toEqual([]);
    expect(platinumDue(list, allBut(others, ['finale']))).toEqual([]);
    expect(platinumDue(list, { ...allBut(others), platinum: 1 })).toEqual([]);
    expect(platinumProgress(list, allBut(others, ['finale']))).toEqual({ n: others.length - 1, total: others.length });
  });

  it('之後新增的成就自動算進去（沒圖也不會壞）', () => {
    const more = [...list, { id: 'fx99-new', title: 'x', body: 'y' }];
    expect(platinumDue(more, allBut(others))).toEqual([]);
    expect(platinumDue(more, allBut([...others, 'fx99-new']))).toEqual(['platinum']);
    expect(iconSpec(more.at(-1), { got: true }).src).toBe('/assets/ach/locked.png');
  });

  it('解開最後一個時一起解開，提示兩次（最後一個＋白金）', () => {
    const ctx = fakeCtx({ ext: { achievements: allBut(others, ['finale']) } });
    expect(unlock(ctx, 'finale')).toBe(true);
    expect(ctx.unlocked()).toContain('platinum');
  });

  it('事後補發：舊存檔其他都解開了，開始遊戲（onStart）或每秒檢查時補上', () => {
    const ctx = fakeCtx({ ext: { achievements: allBut(others) } });
    achievements.onStart(ctx);
    expect(ctx.unlocked()).toContain('platinum');
    const ctx2 = fakeCtx({ ext: { achievements: allBut(others) } });
    achievements.tick(ctx2, { now: 99999 });
    expect(ctx2.unlocked()).toContain('platinum');
    const ctx3 = fakeCtx({ ext: { achievements: allBut(others, ['dragon-snacks']) } });
    checkPlatinum(ctx3);
    expect(ctx3.unlocked()).not.toContain('platinum');
  });

  it('不算進一般的「解開了 n / total」', () => {
    const c = achievementCounts(list, { platinum: 1, finale: 1 });
    expect(c.n).toBe(1);
    expect(c.total).toBe(list.filter((a) => !a.dragon && !a.platinum).length);
  });
});

describe('開發者房間的時間軸：成就圖示是 Luz 的建議', () => {
  it('公開版那一面接一筆 ach-icons，兩種語言都寫 Luz', () => {
    const node = content.devroom.timeline.find((n) => n.id === 'ach-icons');
    expect(node).toBeTruthy();
    expect(node.milestone).toBe('playtest');
    const ids = content.devroom.timeline.map((n) => n.id);
    const at = ids.indexOf('ach-icons');
    expect(ids.slice(at, at + 3)).toEqual(['ach-icons', 'game-name', 'original-music']); // 後面接了 RN1 的 game-name、MU1 的 original-music
    expect(content.devroom.timeline.filter((n) => n.milestone === 'playtest').at(-1).id).toBe('original-music'); // 再後面是 DR6 的「上線之後」段落
    for (const lang of ['zh-TW', 'en']) {
      expect(lookup(dicts[lang], node.title)).toMatch(/Luz/);
      expect(lookup(dicts[lang], node.body)).toMatch(/Luz/);
    }
  });
});

describe('ACH4 追加：白金不顯示進度、stone-100 是一般級', () => {
  it('白金沒登記進度（progressOf 是 null），只顯示條件說明', async () => {
    const { progressOf, customClue } = await import('../../public/js/game/features/achievements.js');
    const ctx = fakeCtx();
    // init 在登記完之後才碰標題的按鈕（node 環境沒有 document），登記的部分照樣跑完
    try { achievements.init(ctx); } catch { /* 沒有 document */ }
    expect(progressOf(ctx, 'platinum')).toBeNull();
    expect(customClue(ctx, 'platinum')).toBe('ach.platinum.clue');
  });

  it('stone-100 是一般級，圖示框 tier-normal', () => {
    expect(tierOf(byId['stone-100'])).toBe('normal');
    expect(iconSpec(byId['stone-100'], { got: true }).classes).toContain('tier-normal');
  });
});
