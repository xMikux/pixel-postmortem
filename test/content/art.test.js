// Task G：art/raw3 的新圖有沒有接好（manifest 條目、連續圖的格數與尺寸、場景用到的圖、圖示的樣式檔）。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseManifestEntry } from '../../public/js/engine/sprites.js';
import { KINDS } from '../../public/js/game/progress.js';

import { content, readJson } from '../helpers/content.js';

const PUBLIC = new URL('../../public/', import.meta.url);
const manifest = readJson('assets/manifest.json');

/** PNG 的寬高（IHDR）。 @param {string} file */
function pngSize(file) {
  const buf = readFileSync(new URL(`assets/${file}`, PUBLIC));
  expect(buf.subarray(1, 4).toString('latin1'), file).toBe('PNG');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/** @param {string} key */
function meta(key) {
  const parsed = parseManifestEntry(manifest[key]);
  expect(parsed, `manifest 沒有 ${key}`).toBeTruthy();
  return /** @type {NonNullable<typeof parsed>} */ (parsed);
}

describe('紀錄碎片', () => {
  it('是 4–6 格的連續圖，每格一樣寬', () => {
    const m = meta('fragment');
    expect(m.frames).toBeGreaterThanOrEqual(4);
    expect(m.frames).toBeLessThanOrEqual(6);
    expect(m.fps).toBeGreaterThan(0);
    const { width } = pngSize(m.file);
    expect(width % m.frames).toBe(0);
  });

  it('每間有重播的房間都用這張圖，而且不擋路', () => {
    for (const [id, scene] of Object.entries(content.scenes)) {
      if (!scene.replay) continue;
      const fragments = scene.objects.filter((/** @type {any} */ obj) => obj.fragment);
      expect(fragments.map((/** @type {any} */ obj) => obj.sprite), id).toEqual(['fragment']);
      expect(fragments[0].solid, id).toBe(false);
    }
  });
});

describe('攻擊者的影子', () => {
  it('不是玩家選得到的角色（才不會跟玩家撞圖），而且保持半透明', () => {
    expect(KINDS).not.toContain(content.ghost.kind);
    expect(content.ghost.kind).toBe('shadow');
    expect(content.ghost.alpha).toBeGreaterThan(0);
    expect(content.ghost.alpha).toBeLessThan(1);
  });

  it('站著與走路的圖都是 32×32 一格，走路 4 格，每格都有頭頂的位置', () => {
    const idle = meta('char-shadow');
    expect(pngSize(idle.file)).toEqual({ width: 32, height: 32 });
    expect(idle.headTop).toHaveLength(1);
    const walk = meta('char-shadow-walk');
    expect(walk.frames).toBe(4);
    expect(pngSize(walk.file)).toEqual({ width: 32 * walk.frames, height: 32 });
    expect(walk.headTop).toHaveLength(walk.frames);
  });
});

describe('間奏的日曆、設定檔、公告板', () => {
  it('三樣東西用新畫的圖，圖都在 manifest 裡', () => {
    const sprites = Object.fromEntries(content.scenes.interlude.objects.map((/** @type {any} */ obj) => [obj.id, obj.sprite]));
    expect(sprites).toMatchObject({ calendar: 'calendar', repo: 'config-cabinet', board: 'notice-board' });
    for (const key of ['calendar', 'config-cabinet', 'notice-board']) expect(pngSize(meta(key).file).width).toBeGreaterThan(0);
  });
});

describe('證據卡圖示', () => {
  it('圖在 manifest 裡，樣式檔有載入、指到同一張圖', () => {
    const file = meta('icon-evidence').file;
    const { width, height } = pngSize(file);
    expect(width).toBe(height);
    const css = readFileSync(new URL('css/art.css', PUBLIC), 'utf8');
    expect(css).toContain(`/assets/${file}`);
    // 三個用的地方：背包鈕（HUD）、背包的證據分頁、證據卡
    for (const selector of ['#bag-btn::before', '.tab-btn[data-page="evidence"]::before', '.ev-card[data-card] h3::before']) {
      expect(css, selector).toContain(selector);
    }
    expect(readFileSync(new URL('index.html', PUBLIC), 'utf8')).toContain('href="/css/art.css"');
  });
});
