// Task RF7：核心（public/js 裡 game/features/ 以外的檔）不依賴功能模組。RF10 之後功能模組在 game/features/，掛載點 registry 在 game/registry.js。
// - 核心檔沒有任何 import 指向 game/features/，只有 main.js 載入 game/features/index.js 那一條
// - 核心靠掛鉤（menu、settings）讓功能模組加選單按鈕與設定面板的段落，不直接呼叫它們
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import features from '../../public/js/game/features/index.js';
import { createRegistry, HOOKS, sortFeatures } from '../../public/js/game/registry.js';

const JS = resolve(dirname(fileURLToPath(import.meta.url)), '../../public/js');
const FEATURES = join(JS, 'game', 'features');
const REGISTRY = join(JS, 'game', 'registry.js');
const ALLOWED = ['main.js → game/features/index.js'];

/** 檔案裡所有 import 的目標：`import … from 'x'`、`export … from 'x'`、`import 'x'`、`import('x')`（先拿掉註解）。 @param {string} source */
function specifiers(source) {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  const found = [];
  for (const re of [/\b(?:import|export)\b[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/g, /\bimport\s*['"]([^'"]+)['"]/g, /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g]) {
    for (const match of code.matchAll(re)) found.push(match[1]);
  }
  return found;
}

/** 核心檔：public/js 底下除了 game/features/ 以外的 .js（相對於 public/js 的路徑）。 */
const coreFiles = readdirSync(JS, { recursive: true }).map(String)
  .filter((f) => f.endsWith('.js') && !(f.startsWith('game/features/') || f.startsWith('game\\features\\')));

describe('核心不 import game/features/', () => {
  it('找得到核心檔，也抓得到 import', () => {
    expect(coreFiles).toEqual(expect.arrayContaining(['main.js', 'game.js', 'ui/panels.js', 'game/registry.js']));
    expect(specifiers("import { a } from './x.js';\nexport * from './y.js';\nimport './z.js';\nconst m = await import('./w.js');\n// import q from './no.js'"))
      .toEqual(['./x.js', './y.js', './z.js', './w.js']);
  });

  it('只有 main.js 載入 game/features/index.js；其他核心檔都沒有指向 game/features/ 的 import', () => {
    const found = [];
    for (const name of coreFiles) {
      for (const spec of specifiers(readFileSync(join(JS, name), 'utf8'))) {
        if (!spec.startsWith('.')) continue;
        const target = resolve(JS, name, '..', spec);
        if (target === FEATURES || target.startsWith(FEATURES + sep)) found.push(`${name} → ${relative(JS, target).split(sep).join('/')}`);
      }
    }
    expect(found).toEqual(ALLOWED);
  });

  it('掛鉤的機制（registry）在 game/registry.js：game/features/ 底下沒有 registry.js，功能模組直接 import 它', () => {
    expect(existsSync(join(FEATURES, 'registry.js'))).toBe(false);
    const features = readdirSync(FEATURES, { recursive: true }).map(String).filter((f) => f.endsWith('.js'));
    for (const file of features) {
      const registry = specifiers(readFileSync(join(FEATURES, file), 'utf8')).filter((spec) => /(^|\/)registry\.js$/.test(spec));
      for (const spec of registry) expect(resolve(FEATURES, file, '..', spec), file).toBe(REGISTRY);
    }
  });
});

describe('選單與設定面板走掛鉤', () => {
  /** @param {string} hook */
  const order = (hook) => sortFeatures(features).filter((f) => typeof (/** @type {any} */ (f))[hook] === 'function').map((f) => f.id);

  it('menu、settings 是 pipe 掛鉤', () => {
    expect(HOOKS.menu).toBe('pipe');
    expect(HOOKS.settings).toBe('pipe');
  });

  it('設定面板註冊特效、音量、畫面縮放、匿名統計與虛擬搖桿掛鉤，選單註冊成就掛鉤', () => {
    expect(order('settings')).toEqual(['fx', 'music', 'display', 'analytics', 'joystick']);
    expect(order('menu')).toEqual(['achievements']);
  });

  it('選單：成就排在核心的「設定」「回標題畫面」前面，按下去呼叫 openAchievements 那條路', () => {
    const registry = createRegistry(features);
    registry.setContext(/** @type {any} */ ({ t: (/** @type {string} */ key) => key, game: { sceneId: 'lobby' } }));
    const base = [
      { id: 'settings', label: 'ui.settings', onClick() {} },
      { id: 'toTitle', label: 'ui.toTitle', onClick() {} },
    ];
    const items = registry.pipe('menu', base);
    expect(items.map((item) => item.id)).toEqual(['achievements', 'settings', 'toTitle']);
    expect(items[0].label).toBe('ach.title');
    expect(items.slice(1)).toEqual(base);
  });

  it('沒有任何功能模組時，選單與設定面板照樣是核心的內容', () => {
    const registry = createRegistry([]);
    registry.setContext(/** @type {any} */ ({ game: { sceneId: 'lobby' } }));
    const base = [{ id: 'settings', label: 'x', onClick() {} }];
    expect(registry.pipe('menu', base)).toBe(base);
    const panel = { sections: [], focus: null };
    expect(registry.pipe('settings', panel)).toBe(panel);
  });
});
