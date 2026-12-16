// @ts-check
// 「從頭開始」保留的裝置偏好：由功能模組自己宣告（preferences），save.js 的 devicePreferences 從 registry 收集。
// 結果要跟以前寫死在 save.js 的那張表完全一樣。
import { describe, expect, it } from 'vitest';
import features from '../../public/js/game/features/index.js';
import { createRegistry, validateFeatures } from '../../public/js/game/registry.js';
import { devicePreferences, emptySave } from '../../public/js/game/save.js';

/** 改成模組宣告之前，save.js 寫死的表（模組 id → ext 裡要保留的欄位）。新增要保留的設定時，在模組宣告，再補進這裡。 */
const BEFORE = {
  analytics: ['enabled'], joystick: ['enabled'], display: ['pixelPerfect'],
  music: ['music', 'sfx', 'musicMuted', 'sfxMuted'], fx: ['level', 'auto'],
};

/** 改之前的做法，原樣留在這裡當對照。 @param {Record<string, any> | undefined} ext */
function before(ext) {
  /** @type {Record<string, unknown>} */
  const preferences = {};
  for (const [id, keys] of Object.entries(BEFORE)) {
    const data = ext?.[id];
    if (!data || typeof data !== 'object' || Array.isArray(data)) continue;
    const settings = Object.entries(data).filter(([key]) => keys.includes(key));
    if (settings.length) preferences[id] = Object.fromEntries(settings);
  }
  return preferences;
}

/** @param {Record<string, any>} [ext] */
const save = (ext) => ({ ...emptySave('zh-TW'), ...(ext && { ext }) });
const list = createRegistry(features).list;

/** 每個偏好都有值，旁邊混著進度與不認得的欄位。 */
const FULL = {
  analytics: { enabled: false, fails: { services: 3 }, started: 1 },
  joystick: { enabled: true, side: 'left' },
  display: { pixelPerfect: true, zoom: 2 },
  music: { music: 0.4, sfx: 0.8, musicMuted: true, sfxMuted: false, track: 'lobby' },
  fx: { level: 'low', auto: 'mid', seen: ['burst'] },
  eggs: { found: ['a', 'b'], hat: 'straw' },
  achievements: { unlocked: ['first'] },
  plaza: { run: { ms: 1200 } },
};

describe('模組宣告的偏好欄位', () => {
  it('宣告的模組與欄位跟以前寫死的表一樣，一個不多一個不少', () => {
    const declared = Object.fromEntries(list.filter((f) => f.preferences).map((f) => [f.id, [...(f.preferences ?? [])]]));
    expect(Object.keys(declared).sort()).toEqual(Object.keys(BEFORE).sort());
    expect(declared).toEqual(BEFORE);
  });

  it('宣告的形狀通過檢查；寫錯會被抓到', () => {
    expect(validateFeatures(features)).toEqual([]);
    expect(validateFeatures([{ id: 'a', preferences: [] }, { id: 'b', preferences: 'level' }, { id: 'c', preferences: ['ok', 3] }])).toEqual([
      'a: preferences 要是欄位名稱的陣列, 不能是空的',
      'b: preferences 要是欄位名稱的陣列, 不能是空的',
      'c: preferences 要是欄位名稱的陣列, 不能是空的',
    ]);
  });
});

describe('devicePreferences：結果跟改之前一樣', () => {
  it('只留偏好欄位，進度與別的模組的資料都不帶', () => {
    expect(devicePreferences(save(FULL), list)).toEqual({
      analytics: { enabled: false },
      joystick: { enabled: true },
      display: { pixelPerfect: true },
      music: { music: 0.4, sfx: 0.8, musicMuted: true, sfxMuted: false },
      fx: { level: 'low', auto: 'mid' },
    });
  });

  it.each([
    ['完整的', FULL],
    ['沒有 ext', undefined],
    ['空的 ext', {}],
    ['只有一部分模組', { fx: { level: 'high' }, eggs: { found: [] } }],
    ['只有一部分欄位', { music: { sfx: 0 }, fx: { auto: null } }],
    ['模組在、偏好欄位一個都沒有', { analytics: { fails: {} }, display: {}, joystick: { side: 'right' } }],
    ['值是假值也照留', { analytics: { enabled: false }, music: { music: 0, musicMuted: false }, fx: { level: '', auto: null } }],
    ['資料壞掉（不是物件）', { fx: 'low', music: ['music'], display: null, analytics: 1, joystick: true }],
  ])('%s', (_name, ext) => {
    const data = /** @type {any} */ (save(/** @type {any} */ (ext)));
    expect(devicePreferences(data, list)).toEqual(before(ext));
  });

  it('每個模組裡欄位的先後照存檔原本的順序（跟改之前一樣）', () => {
    const ext = { music: { sfxMuted: true, track: 'x', music: 1, musicMuted: false, sfx: 0.5 } };
    const kept = /** @type {any} */ (devicePreferences(save(ext), list));
    expect(Object.keys(kept.music)).toEqual(Object.keys(/** @type {any} */ (before(ext)).music));
  });

  it('新模組宣告了就會保留，save.js 不用改', () => {
    const extra = [...list, { id: 'captions', preferences: ['size'] }];
    expect(devicePreferences(save({ ...FULL, captions: { size: 'large', lastLine: 'hi' } }), extra)).toMatchObject({
      captions: { size: 'large' }, fx: { level: 'low', auto: 'mid' },
    });
  });
});
