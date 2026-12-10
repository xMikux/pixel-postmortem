// Task I1：美術接線（art-build 的 KEEP、計數石第二版、三根換色的柱子、防守房間的影子、網站圖示）。
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { parseManifestEntry, rgbToHsl } from '../../public/js/engine/sprites.js';
import plaza, { isBand, parseHex, pillarSprite, tintBand, PILLAR_SPRITE } from '../../public/js/game/features/plaza.js';
import { shadowFrame } from '../../public/js/game/features/defense.js';

import { content, readJson } from '../helpers/content.js';

const ROOT = new URL('../../', import.meta.url);
const manifest = readJson('assets/manifest.json');

/** PNG 的寬高（IHDR）。 @param {string} path 相對專案根目錄 */
function pngSize(path) {
  const buf = readFileSync(new URL(path, ROOT));
  expect(buf.subarray(1, 4).toString('latin1'), path).toBe('PNG');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

describe('art-build.py', () => {
  const script = readFileSync(new URL('scripts/art-build.py', ROOT), 'utf8');
  const keep = /KEEP = \(([\s\S]*?)\)\n/.exec(script)?.[1] ?? '';
  const keepKeys = [...keep.matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]);

  it('直接複製進來的 raw3 成品列在 KEEP，而且真的在 public/assets/ 與 manifest 裡', () => {
    for (const key of ['door-locked', 'door-open', 'egg-spot', 'monument', 'pedestal', 'shadow', 'wall-unfinished']) {
      expect(keepKeys, key).toContain(key);
      expect(manifest[key], key).toBeTruthy();
      pngSize(`public/assets/${parseManifestEntry(manifest[key])?.file}`);
    }
  });

  it('十三張重繪版房間背景在 KEEP，腳本不會從舊稿覆寫（room-platformdb、room-ending 照舊產生）', () => {
    const rooms = ['lobby', 'services', 'cache', 'mgmt', 'cluster', 'interlude', 'octgate', 'octcluster', 'defend', 'festival', 'proddb', 'rooftop', 'sanctum'];
    const kept = /ROOMS_KEPT = tuple\('room-' \+ k for k in \(([\s\S]*?)\)\)/.exec(script)?.[1] ?? '';
    const keptKeys = [...kept.matchAll(/'([a-z0-9-]+)'/g)].map((m) => `room-${m[1]}`);
    expect(keep).toContain('*ROOMS_KEPT');
    expect(keptKeys.sort()).toEqual(rooms.map((k) => `room-${k}`).sort());
    for (const k of rooms) {
      expect(script, `room-${k}`).not.toContain(`'room-${k}')`);       // 沒有 save(…, 'room-<k>')
      expect(script, `pro-${k}`).not.toMatch(new RegExp(`save\\(load\\('pro-${k}'`));
      expect(manifest[`room-${k}`], `room-${k}`).toBeTruthy();
    }
    expect(script).not.toMatch(/for k in \([^)]*'interlude'[^)]*\):\s*\n\s*save\(load\('pro-'/);   // 舊的房間迴圈拿掉了
    expect(script).toContain("save(load('pro-platformdb', RAW2), 'room-platformdb')");
    expect(script).toContain("'room-ending')");
    // save()／save_strip() 遇到 KEEP 的鍵會直接停下，不會覆寫
    expect(script.match(/if key in KEEP:\n\s*raise SystemExit/g)).toHaveLength(2);
  });

  it('12/8 合照在 KEEP（重跑不刪），但不寫進 manifest（面板用 <img> 直接讀，不跟著開機預載）', () => {
    const unlisted = /KEEP_UNLISTED = \(([\s\S]*?)\)\n/.exec(script)?.[1] ?? '';
    for (const key of ['event-photo-zh', 'event-photo-en']) {
      expect(keepKeys, key).toContain(key);
      expect(unlisted, key).toContain(`'${key}'`);
      expect(manifest[key], key).toBeUndefined();
      pngSize(`public/assets/photos/${key}.png`); // 合照在 photos/（Task RF9）
    }
    // 不在 manifest 的 KEEP 先跳過，不會走到「照抄舊 manifest／補 manifest 條目」
    expect(script).toMatch(/for key in KEEP:\n\s*if key in KEEP_UNLISTED:[\s\S]*?continue\n/);
  });

  it('計數石與柱子由腳本從 art/raw3/ 產生（不在 KEEP，重跑會照原圖重做）', () => {
    expect(keepKeys).not.toContain('count-stone');
    expect(script).toContain("load('count-stone-v2', RAW3)), 'count-stone')");
    expect(script).toContain("load('pillar', RAW3)), 'pillar')");
  });
});

describe('祭典廣場：計數石與柱子', () => {
  const objects = content.scenes.plaza.objects;

  it('計數石用第二版（裁過邊，底部貼地）；Task FX17 起併進紀念碑，廣場上不再單獨擺', () => {
    expect(objects.find((o) => o.id === 'count-stone')).toBeUndefined();
    expect(objects.find((o) => o.id === 'monument')?.sprite).toBe('monument');
    expect(pngSize(`public/assets/${parseManifestEntry(manifest['count-stone'])?.file}`)).toEqual({ width: 24, height: 24 });
  });

  it('三根柱子都用 pillar 這張圖，各有一個分得開的顏色', () => {
    const pillars = content.plaza.pillars;
    expect(pillars).toHaveLength(3);
    for (const p of pillars) {
      expect(content.scenes.sanctum.objects.find((o) => o.id === p.object)?.sprite, p.object).toBe(PILLAR_SPRITE);
      expect(parseHex(p.color), p.id).not.toBeNull();
    }
    const hues = pillars.map((p) => rgbToHsl(...parseHex(p.color))[0]);
    for (let i = 0; i < hues.length; i += 1) {
      for (let j = i + 1; j < hues.length; j += 1) {
        const d = Math.abs(hues[i] - hues[j]);
        expect(Math.min(d, 360 - d), `${pillars[i].id} 與 ${pillars[j].id} 色相太近`).toBeGreaterThanOrEqual(40);
      }
    }
    expect(manifest[PILLAR_SPRITE]).toBeTruthy();
  });

  it('parseHex 只吃 #rrggbb', () => {
    expect(parseHex('#3b5dc9')).toEqual([59, 93, 201]);
    expect(parseHex('3b5dc9')).toBeNull();
    expect(parseHex('#fff')).toBeNull();
    expect(parseHex(undefined)).toBeNull();
  });

  it('tintBand 只換紅色帶：石頭、火焰、描邊、透明像素不動', () => {
    const band = [148, 41, 59, 255];
    const stone = [222, 214, 221, 255];
    const flame = [255, 210, 139, 255];
    const ink = [39, 33, 35, 255];
    const clear = [148, 41, 59, 0];
    const data = Uint8ClampedArray.from([...band, ...stone, ...flame, ...ink, ...clear]);
    tintBand(data, [59, 93, 201]);
    const px = (i) => [...data.subarray(i * 4, i * 4 + 4)];
    const [h] = rgbToHsl(...px(0).slice(0, 3));
    expect(Math.abs(h - rgbToHsl(59, 93, 201)[0])).toBeLessThan(3);
    expect(px(1)).toEqual(stone);
    expect(px(2)).toEqual(flame);
    expect(px(3)).toEqual(ink);
    expect(px(4)).toEqual(clear);
    expect(isBand(...rgbToHsl(242, 115, 119).slice(0, 2))).toBe(true);
  });
});

describe('廣場模組的 objects 掛鉤', () => {
  const realDocument = globalThis.document;
  afterEach(() => { globalThis.document = realDocument; });

  /** 假的 canvas：記下 putImageData 的像素。 */
  function fakeDocument(pixels) {
    return {
      createElement: () => {
        const canvas = { width: 0, height: 0, put: null };
        canvas.getContext = () => ({
          imageSmoothingEnabled: true,
          drawImage() {},
          getImageData: (x, y, w, h) => ({ data: Uint8ClampedArray.from(pixels).slice(0, w * h * 4) }),
          putImageData: (img) => { canvas.put = img.data; },
        });
        return canvas;
      },
    };
  }

  function fakeCtx(sprites, scene = 'sanctum') {
    return { content, sprites, game: { sceneId: scene, inspected: new Set(['sanctum/finale']) } };
  }

  it('沒有圖庫（還沒載好）就原樣回傳', () => {
    const list = content.scenes.sanctum.objects;
    expect(plaza.objects(fakeCtx(null), list)).toBe(list);
  });

  it('不在神域的物件清單維持原樣', () => {
    const list = content.scenes.defend.objects;
    expect(plaza.objects(fakeCtx({}, 'defend'), list)).toBe(list);
  });

  it('三根柱子換成各自的離屏圖，frame() 認得新名字，其他圖照舊', () => {
    globalThis.document = /** @type {any} */ (fakeDocument([148, 41, 59, 255, 222, 214, 221, 255]));
    const calls = [];
    const sprites = {
      image: (name) => (name === PILLAR_SPRITE ? { width: 2, height: 1 } : null),
      frame: (name) => { calls.push(name); return { img: name, sx: 0, sy: 0, sw: 1, sh: 1, frame: 0, frames: 1 }; },
    };
    const ctx = fakeCtx(sprites);
    const out = plaza.objects(ctx, content.scenes.sanctum.objects);
    const byId = Object.fromEntries(out.map((o) => [o.id, o]));
    for (const p of content.plaza.pillars) expect(byId[p.object].sprite).toBe(pillarSprite(p.id));
    expect(byId['conclusion-stone'].sprite).toBe('conclusion-stone');

    const fr = sprites.frame(pillarSprite('verify'), 0);
    expect(fr.sw).toBe(2);
    expect(calls).toEqual([]);
    const [r, g, b] = fr.img.put.subarray(0, 3);
    expect(b).toBeGreaterThan(r);           // 紅色帶變藍
    expect(b).toBeGreaterThan(g);
    expect([...fr.img.put.subarray(4, 8)]).toEqual([222, 214, 221, 255]);
    sprites.frame('monument', 0);
    expect(calls).toEqual(['monument']);

    // 第二次進神域不會再包一層
    const before = sprites.frame;
    plaza.objects(ctx, content.scenes.sanctum.objects);
    expect(sprites.frame).toBe(before);
  });
});

describe('防守房間的影子', () => {
  it('攻擊者物件與重跑的影子都用 char-shadow（跟重播的影子同一張）', () => {
    const attacker = content.scenes.defend.objects.find((o) => o.id === 'attacker');
    expect(attacker?.sprite).toBe('char-shadow');
    const asked = [];
    const sprites = (have) => ({ frame: (name) => { asked.push(name); return have.includes(name) ? { name } : null; } });
    // 跑的時候用走路的 4 格；沒有走路的圖才退回站著的
    expect(shadowFrame(sprites(['char-shadow-walk', 'char-shadow']), false, 0)).toEqual({ name: 'char-shadow-walk' });
    expect(shadowFrame(sprites(['char-shadow']), false, 0)).toEqual({ name: 'char-shadow' });
    // 減少動態效果：直接用站著的那張，不去拿走路的
    asked.length = 0;
    expect(shadowFrame(sprites(['char-shadow-walk', 'char-shadow']), true, 0)).toEqual({ name: 'char-shadow' });
    expect(asked).toEqual(['char-shadow']);
    expect(asked).not.toContain('shadow');
    expect(manifest['char-shadow']).toBeTruthy();
    expect(parseManifestEntry(manifest['char-shadow-walk'])?.frames).toBe(4);
  });
});

describe('網站圖示', () => {
  it('32×32 的 favicon 與 180×180 的 apple-touch-icon 都在，index.html 有連結', () => {
    expect(pngSize('public/favicon-32.png')).toEqual({ width: 32, height: 32 });
    expect(pngSize('public/apple-touch-icon.png')).toEqual({ width: 180, height: 180 });
    const html = readFileSync(new URL('public/index.html', ROOT), 'utf8');
    expect(html).toMatch(/<link rel="icon"[^>]*href="\/favicon-32\.png"/);
    expect(html).toMatch(/<link rel="apple-touch-icon"[^>]*href="\/apple-touch-icon\.png"/);
  });
});
