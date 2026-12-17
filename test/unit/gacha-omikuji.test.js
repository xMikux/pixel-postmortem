// 扭蛋 8 種（舉在頭上）、抽籤 10 種（只出提示），都放進收集；成就條件與說明改成「全部種類」。
import { describe, expect, it, vi } from 'vitest';
import { createI18n, lookup } from '../../public/js/engine/i18n.js';
import { cleanPrizes, drawPrize, pickWeighted, poolItems, prizePools, prizeToast, recordPrize } from '../../public/js/game/prizes.js';
import stalls, { setPrizeRandom, toyOutcome } from '../../public/js/game/features/stalls.js';
import collection, { collectionProgress } from '../../public/js/game/features/collection.js';
import { progressOf, unlockedOf } from '../../public/js/game/features/achievements.js';
import { savedUnlocks } from '../../public/js/game/features/feats.js';
import { spriteImage } from '../helpers/spacing.js';
import { content, dicts, readJson } from '../helpers/content.js';
import { extFromV1 } from '../helpers/old-save.js';
import { memoryStorage } from '../helpers/storage.js';

const manifest = readJson('assets/manifest.json');
const zh = createI18n(dicts, 'zh-TW');
const en = createI18n(dicts, 'en');
const gacha = poolItems(content.prizes.gacha);
const omikuji = poolItems(content.prizes.omikuji);
const lobby = content.scenes.lobby;
const plaza = content.scenes.plaza;
const objOf = (/** @type {any} */ scene, /** @type {string} */ id) => scene.objects.find((/** @type {any} */ o) => o.id === id);
const machine = objOf(lobby, 'gacha');
const slips = objOf(plaza, 'stall-omikuji');
const STUCK = machine.lines.indexOf('obj.gacha.l4');
const EMPTY = { inspected: [], cards: [], ext: {} };
const rowsOf = (/** @type {any} */ save) => Object.fromEntries(collectionProgress(content, save).map((r) => [r.id, r]));
/** 落在第 i 個品項的權重區間中間的亂數。 @param {{ weight: number }[]} items @param {number} i */
function randomFor(items, i) {
  const total = items.reduce((s, it) => s + it.weight, 0);
  const before = items.slice(0, i).reduce((s, it) => s + it.weight, 0);
  return (before + items[i].weight / 2) / total;
}

describe('扭蛋 8 種', () => {
  it('品項、圖（manifest、20×20）、金色扭蛋權重最低', () => {
    expect(gacha.map((p) => p.id)).toEqual(['padlock', 'oldcert', 'mfa', 'hwkey', 'firewall', 'floppy', 'shadow', 'golden']);
    for (const p of gacha) {
      expect(p.sprite).toBe(`gacha-${p.id}`);
      expect(manifest[/** @type {string} */ (p.sprite)]).toMatchObject({ atlas: 'atlas/prizes.json', frame: `gacha-${p.id}` });
      expect(spriteImage(/** @type {string} */ (p.sprite))).toMatchObject({ w: 20, h: 20 });
      expect(p.quip).toBe(true);
    }
    const golden = /** @type {any} */ (gacha.find((p) => p.id === 'golden'));
    for (const p of gacha) if (p !== golden) expect(p.weight, p.id).toBeGreaterThan(golden.weight);
  });

  it('機器：從獎池 gacha 抽；「卡住了」那句不在 toy.win 裡（偶爾出現、不算收集）', () => {
    expect(machine.toy).toMatchObject({ prize: 'gacha' });
    expect(machine.toy.collect).toBeUndefined();
    expect(STUCK).toBeGreaterThanOrEqual(0);
    expect(zh.t(machine.lines[STUCK])).toBe('卡住了，再轉一次');
    expect(machine.toy.win).not.toContain(STUCK);
    expect(machine.toy.win).toHaveLength(machine.lines.length - 1); // 只有卡住那句沒有獎品
    for (let i = 0; i < machine.lines.length; i += 1) expect(toyOutcome(machine, i).prize).toBe(i === STUCK ? null : 'gacha');
  });

  it('pickWeighted／drawPrize 注入亂數：區間邊界與金色扭蛋', () => {
    // 權重 16、14、16、12、14、14、10、3（合計 99）
    expect(pickWeighted(gacha, () => 0)?.id).toBe('padlock');
    expect(pickWeighted(gacha, () => 15.99 / 99)?.id).toBe('padlock');
    expect(pickWeighted(gacha, () => 16 / 99)?.id).toBe('oldcert');
    expect(pickWeighted(gacha, () => 95.99 / 99)?.id).toBe('shadow');
    expect(pickWeighted(gacha, () => 96 / 99)?.id).toBe('golden');
    expect(pickWeighted(gacha, () => 0.9999)?.id).toBe('golden');
    for (let i = 0; i < gacha.length; i += 1) expect(drawPrize(gacha, 0, machine.toy, () => randomFor(gacha, i))?.id).toBe(gacha[i].id);
  });

  it('兩萬次抽樣：金色扭蛋最少（約 3%）', () => {
    let seed = 7;
    const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    /** @type {Record<string, number>} */
    const count = {};
    for (let i = 0; i < 20000; i += 1) {
      const id = /** @type {string} */ (pickWeighted(gacha, rand)?.id);
      count[id] = (count[id] ?? 0) + 1;
    }
    expect(count.golden / 20000).toBeGreaterThan(0.02);
    expect(count.golden / 20000).toBeLessThan(0.045);
    expect(Math.min(...Object.values(count))).toBe(count.golden);
  });

  it('提示：「轉到：硬體安全金鑰（3 / 8）」接一句；原本三句的意思留在對應的獎品', () => {
    const at = (/** @type {string} */ id) => /** @type {any} */ (gacha.find((p) => p.id === id));
    expect(prizeToast(zh.t, 'gacha', at('hwkey'), { n: 3, total: 8 })).toMatch(/^轉到：硬體安全金鑰（3 \/ 8）./);
    expect(prizeToast(zh.t, 'gacha', at('golden'), { n: 8, total: 8 })).toBe('轉到：金色扭蛋（8 / 8）金色的！裡面是……一張「記得輪替金鑰」的紙條。');
    expect(prizeToast(en.t, 'gacha', at('hwkey'), { n: 3, total: 8 })).toMatch(/^You got: Hardware security key \(3 \/ 8\) ./);
    expect(zh.t('prizes.gacha.padlock.quip')).toContain('強密碼');
    expect(zh.t('prizes.gacha.oldcert.name')).toBe('過期的憑證');
    expect(zh.t('prizes.gacha.mfa.quip')).toContain('多重要素驗證');
    expect(en.t('prizes.gacha.mfa.quip')).toContain('Multi-factor auth');
    for (const i18n of [zh, en]) {
      for (const p of gacha) {
        expect(i18n.t(`prizes.gacha.${p.id}.name`)).not.toMatch(/^prizes\./);
        expect(i18n.t(`prizes.gacha.${p.id}.quip`)).not.toMatch(/^prizes\./);
        expect(i18n.t(`prizes.gacha.${p.id}.quip`)).not.toContain('...');
      }
      expect(i18n.t('prizes.gacha.all', { total: 8 })).toContain('8');
    }
  });
});

describe('抽籤 10 種', () => {
  it('順序、沒有圖、大凶最稀有；原本五句保留（換成新格式）', () => {
    expect(omikuji.map((p) => zh.t(`prizes.omikuji.${p.id}.name`))).toEqual(['大吉', '吉', '中吉', '小吉', '半吉', '末吉', '末小吉', '凶', '小凶', '大凶']);
    for (const p of omikuji) expect(p.sprite).toBeUndefined();
    const daikyo = /** @type {any} */ (omikuji.find((p) => p.id === 'daikyo'));
    for (const p of omikuji) if (p !== daikyo) expect(p.weight, p.id).toBeGreaterThan(daikyo.weight);
    const line = (/** @type {any} */ i18n, /** @type {string} */ id) => `${i18n.t(`prizes.omikuji.${id}.name`)}${i18n === zh ? '：' : ': '}${i18n.t(`prizes.omikuji.${id}.quip`)}`;
    expect(line(zh, 'daikichi')).toBe('大吉：今天不會點到釣魚信。');
    expect(line(zh, 'chukichi')).toBe('中吉：開了多重要素驗證，心安。');
    expect(line(zh, 'shokichi')).toBe('小吉：該換密碼了，別再用生日。');
    expect(line(zh, 'suekichi')).toBe('末吉：你的金鑰還躺在設定檔裡嗎？');
    expect(line(zh, 'kyo')).toBe('凶：備份很久沒有試著還原了。');
    expect(line(en, 'daikichi')).toBe('Great blessing: no phishing clicks today.');
    expect(line(en, 'kyo')).toBe('Curse: backups never test-restored.');
  });

  it('英文照神社籤譯法（blessing／curse）', () => {
    for (const p of omikuji) expect(en.t(`prizes.omikuji.${p.id}.name`)).toMatch(/(blessing|curse)$/i);
    expect(en.t('prizes.omikuji.daikyo.name')).toBe('Great curse');
  });

  it('籤筒：每一句都抽（沒有 toy.win），抽到的那支出提示「大凶：……（1 / 10）」', () => {
    expect(slips.toy).toMatchObject({ prize: 'omikuji' });
    expect(slips.toy.win).toBeUndefined();
    for (let i = 0; i < slips.lines.length; i += 1) expect(toyOutcome(slips, i).prize).toBe('omikuji');
    expect(pickWeighted(omikuji, () => 96 / 99)?.id).toBe('daikyo');
    expect(pickWeighted(omikuji, () => 95.99 / 99)?.id).toBe('shokyo');
    const daikyo = /** @type {any} */ (omikuji.at(-1));
    expect(prizeToast(zh.t, 'omikuji', daikyo, { n: 1, total: 10 })).toBe('大凶：金鑰推上公開的儲存庫了。快去輪替，現在。（1 / 10）');
    expect(prizeToast(en.t, 'omikuji', daikyo, { n: 1, total: 10 })).toBe('Great curse: your key is in a public repo. Rotate it. Now. (1 / 10)');
    expect(zh.t('prizes.omikuji.all', { total: 10 })).toBe('10 種籤都抽過了！');
  });
});

describe('掛鉤：轉扭蛋、抽籤', () => {
  function fakeCtx(lang = 'zh-TW', ext = {}) {
    let stored = /** @type {any} */ ({ ext });
    const toasts = /** @type {string[]} */ ([]);
    const i18n = createI18n(dicts, lang);
    const ctx = {
      content,
      t: i18n.t,
      game: { sceneId: 'lobby', scene: lobby, player: { pos: [130, 280] } },
      replaying: () => false,
      featureData: (/** @type {string} */ id) => stored.ext[id],
      setFeatureData: (/** @type {string} */ id, /** @type {any} */ value) => { stored = { ...stored, ext: { ...stored.ext, [id]: value } }; },
      persist: vi.fn((/** @type {Record<string, any>} */ ext = {}) => { stored = { ...stored, ext: { ...stored.ext, ...ext } }; }), // 跟 game.js 的 persist 一樣：ext 併進存檔（模組資料與進度同一筆寫入）
      showToast: (/** @type {string} */ text) => toasts.push(text),
      playToy: vi.fn(),
    };
    return { ctx, toasts, stored: () => stored };
  }

  it('轉到兩種不同的、舉在頭上；卡住了不算收集、沒有提示、頭上照舊', () => {
    const { ctx, toasts, stored } = fakeCtx();
    stalls.onStart(ctx);
    const plays = /** @type {const} */ ([[0, 'hwkey'], [STUCK, null], [2, 'floppy'], [4, 'hwkey']]);
    let now = 1000;
    let held = null;
    for (const [index, id] of plays) {
      const i = id ? gacha.findIndex((p) => p.id === id) : 0;
      setPrizeRandom(() => randomFor(gacha, i));
      ctx.playToy.mockReturnValueOnce({ index, text: 'x' });
      expect(stalls.onInteract(ctx, machine, { now })).toBe(true);
      if (id) held = `gacha-${id}`;
      expect(stalls.drawOptions(ctx, { now: now + 1000 }).hat?.sprite ?? null).toBe(held);
      now += 2000;
    }
    setPrizeRandom();
    expect(toasts.map((s) => s.replace(/）.*$/, '）'))).toEqual(['轉到：硬體安全金鑰（1 / 8）', '轉到：備份磁片（2 / 8）', '轉到：硬體安全金鑰（2 / 8）']);
    expect(stored().ext.stalls).toEqual({ collected: {}, prizes: { gacha: ['hwkey', 'floppy'] } });
    expect(ctx.persist).toHaveBeenCalledTimes(2);
    expect(rowsOf(stored()).gacha).toMatchObject({ n: 2, total: 8 });
  });

  it('只卡住：什麼都沒存', () => {
    const { ctx, toasts, stored } = fakeCtx();
    stalls.onStart(ctx);
    ctx.playToy.mockReturnValueOnce({ index: STUCK, text: 'x' });
    stalls.onInteract(ctx, machine, { now: 0 });
    expect(toasts).toEqual([]);
    expect(stored().ext.stalls).toBeUndefined();
    expect(stalls.drawOptions(ctx, { now: 1000 }).hat).toBeUndefined();
  });

  it('抽籤：不舉東西，只出提示；收齊那次多一句', () => {
    const { ctx, toasts, stored } = fakeCtx('en');
    stalls.onStart(ctx);
    for (let i = 0; i < omikuji.length; i += 1) {
      setPrizeRandom(() => randomFor(omikuji, i));
      ctx.playToy.mockReturnValueOnce({ index: i % slips.lines.length, text: 'x' });
      stalls.onInteract(ctx, slips, { now: i * 2000 });
      expect(stalls.drawOptions(ctx, { now: i * 2000 + 1000 }).hat).toBeUndefined();
    }
    setPrizeRandom();
    expect(toasts[0]).toBe('Great blessing: no phishing clicks today. (1 / 10)');
    expect(toasts.at(-1)).toBe("Great curse: your key is in a public repo. Rotate it. Now. (10 / 10) You've drawn all 10 fortunes!");
    expect(stored().ext.stalls.prizes.omikuji).toEqual(omikuji.map((p) => p.id));
  });

  it('舊存檔（toy.collect 的第幾句）讀回來算成對應的獎品；之後存檔帶著', () => {
    // 舊存檔讀檔時經過 save.js 的轉換步驟，模組拿到的已經是換好的 prizes
    const { ctx, stored } = fakeCtx('zh-TW', extFromV1({ stalls: { collected: { gacha: [0, 2, 3], omikuji: [0, 4] } } }));
    stalls.onStart(ctx);
    expect(stalls.snapshot(ctx, {}).stalls.prizes).toEqual({ gacha: ['padlock', 'mfa'], omikuji: ['daikichi', 'kyo'] });
    setPrizeRandom(() => randomFor(gacha, 7));
    ctx.playToy.mockReturnValueOnce({ index: 0, text: 'x' });
    stalls.onInteract(ctx, machine, { now: 0 });
    setPrizeRandom();
    expect(stored().ext.stalls.prizes).toEqual({ gacha: ['padlock', 'mfa', 'golden'], omikuji: ['daikichi', 'kyo'] });
  });
});

describe('收集與成就', () => {
  it('舊的第幾句換成 id，跟新的合併、不重複（換算在 save.js 的轉換步驟）', () => {
    const ext = extFromV1({ stalls: { collected: { gacha: [1, 3, 99], omikuji: [1, 2, 3] }, prizes: { gacha: ['oldcert', 'golden'] } } });
    expect(cleanPrizes(ext.stalls.prizes))
      .toEqual({ gacha: ['oldcert', 'golden'], omikuji: ['chukichi', 'shokichi', 'suekichi'] });
    expect(cleanPrizes(undefined)).toEqual({});
    expect(recordPrize(['padlock'], 'padlock', gacha)).toMatchObject({ fresh: false, n: 1, total: 8 });
  });

  it('收集區塊：扭蛋 8、抽籤 10，數字從資料算', () => {
    const rows = rowsOf(EMPTY);
    expect(rows.gacha).toMatchObject({ n: 0, total: content.prizes.gacha.items.length, rooms: ['lobby'] });
    expect(rows.omikuji).toMatchObject({ n: 0, total: content.prizes.omikuji.items.length, rooms: ['plaza'] });
    expect([rows.gacha.total, rows.omikuji.total]).toEqual([8, 10]);
    expect(prizePools(content).map((p) => p.key)).toEqual(['gacha', 'goldfish', 'shoot', 'omikuji']);
    const full = rowsOf({ ...EMPTY, ext: { stalls: { prizes: { gacha: gacha.map((p) => p.id), omikuji: omikuji.map((p) => p.id) } } } });
    expect(full.gacha).toMatchObject({ n: 8, rooms: [] });
    expect(full.omikuji).toMatchObject({ n: 10, rooms: [] });
  });

  it('成就條件：全部種類才算；說明用 {total}，不寫死數字', () => {
    const save = (/** @type {any} */ prizes) => ({ inspected: new Set(), cards: [], ext: { stalls: { prizes } } });
    const ids = (/** @type {any[]} */ list) => list.map((p) => p.id);
    expect(savedUnlocks(content, save({ gacha: ids(gacha).slice(0, 7) }))).not.toContain('lobby-gacha');
    expect(savedUnlocks(content, save({ gacha: ids(gacha) }))).toContain('lobby-gacha');
    expect(savedUnlocks(content, save({ omikuji: ids(omikuji).slice(1) }))).not.toContain('plaza-omikuji');
    expect(savedUnlocks(content, save({ omikuji: ids(omikuji) }))).toContain('plaza-omikuji');
    for (const lang of ['zh-TW', 'en']) {
      for (const key of ['feats.lobbyGacha', 'feats.plazaOmikuji']) {
        expect(lookup(dicts[lang], `${key}.body`), `${lang} ${key}`).toContain('{total}');
        expect(`${lookup(dicts[lang], `${key}.title`)}${lookup(dicts[lang], `${key}.body`)}`).not.toMatch(/[0-9四五]|four|five/i);
      }
    }
  });

  it('成就面板的進度：n / 8、n / 10；已經解開的不收回', () => {
    const ext = extFromV1({ stalls: { collected: { gacha: [0, 1, 2, 3], omikuji: [0, 1, 2, 3, 4] } }, achievements: { 'lobby-gacha': 1, 'plaza-omikuji': 2 } });
    const ctx = {
      features: { list: [collection] },
      content,
      t: zh.t,
      getSave: () => ({ ext, inspected: [], cards: [] }),
      featureData: (/** @type {string} */ id) => /** @type {any} */ (ext)[id],
      keepStorage: memoryStorage(),
    };
    expect(progressOf(ctx, 'lobby-gacha')).toEqual({ n: 3, total: 8 });
    expect(progressOf(ctx, 'plaza-omikuji')).toEqual({ n: 5, total: 10 });
    expect(Object.keys(unlockedOf(ctx))).toEqual(expect.arrayContaining(['lobby-gacha', 'plaza-omikuji']));
    expect(zh.t('feats.lobbyGacha.body', progressOf(ctx, 'lobby-gacha') ?? undefined)).toContain('8 種');
    expect(en.t('feats.plazaOmikuji.body', progressOf(ctx, 'plaza-omikuji') ?? undefined)).toContain('all 10');
  });
});
