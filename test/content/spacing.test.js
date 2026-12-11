// 全場景可互動物件的間距（試玩回饋：「有些物件彼此又太接近，導致點擊的時候不一定能點到另一個」）。
// 規則：兩個可互動物件的點選中心 ≥ 52 px（2 × tapRadius 26）或點選範圍不重疊、圖不互相蓋住，
// 用跟遊戲一樣的算法（world.js：reach 48、tapRadius 26、hitRect）每個都要鍵盤 ≥ 70%、點選 ≥ 90%。
// 物件清單＝場景檔 ＋ eggs.js 的彩蛋 ＋ 小龍玩家的謊言與真相（lies.json）＋ 廣場的後台門（devroom.js），
// 門一律當作已經出現（藏著的往前門只會讓別人更好選，所以「門出現後」是最差的情況）。
// 開發者房間（devroom）的擺位還在改，先不掃：改完之後把它從 helpers/spacing.js 的 scannedScenes() 拿掉排除即可。
// 重播（小遊戲）會整批換成自己的物件，不在這裡算。
import { describe, expect, it } from 'vitest';
import { objectHeight } from '../../public/js/engine/render.js';
import { isInteractable } from '../../public/js/engine/world.js';
import {
  distance, drawnImage, heightOf, imageOverlap, KEY_EXCEPTIONS, keyboardShare, keyMin, MIN_GAP, REACH, sceneObjects, sceneReport, scannedScenes, spriteImage,
  TAP_R, tapAreasOverlap, tapCenter, tapShare,
} from '../helpers/spacing.js';
import { content, readJson } from '../helpers/content.js';

const manifest = readJson('assets/manifest.json');
const pct = (/** @type {number | null} */ v) => (v === null ? '—' : `${(v * 100).toFixed(1)}%`);

describe('間距檢查的算法', () => {
  it('跟 content 的 world 一樣：reach 48、tapRadius 26、最小間距 52', () => {
    expect(REACH).toBe(48);
    expect(TAP_R).toBe(26);
    expect(MIN_GAP).toBe(52);
  });

  it('圖高跟 render.js 的 objectHeight 一樣（背景出口 22、程式畫的地墊 12、門標記圖用圖高）', () => {
    expect(heightOf({ sprite: 'none', door: {} })).toBe(22);
    expect(heightOf({ sprite: 'none', door: {}, mark: 'mat' })).toBe(12);
    expect(heightOf({ sprite: 'none', door: {}, mark: 'mat', markSprite: 'door-mark-scifi-pad' })).toBe(32);
    expect(heightOf({ sprite: 'sign' })).toBe(spriteImage('sign')?.h);
  });

  it('圖重疊：同一張圖疊在一起算得出來，拉開就是 0；看不見的彩蛋點不算', () => {
    const a = { id: 'a', sprite: 'sign', x: 100, y: 100 };
    expect(imageOverlap(a, { ...a, id: 'b' })).toBeGreaterThan(100);
    expect(imageOverlap(a, { ...a, id: 'b', x: 160 })).toBe(0);
    expect(drawnImage({ sprite: 'egg-spot', hidden: true })).toBeNull();
  });

  it('點選範圍：中心夠遠就不重疊；hitRect 也算進去', () => {
    const a = { sprite: 'none', door: {}, x: 100, y: 100 };
    expect(tapAreasOverlap(a, { ...a, x: 150 })).toBe(true);
    expect(tapAreasOverlap(a, { ...a, x: 153 })).toBe(false);
    expect(tapAreasOverlap(a, { ...a, x: 200, hitRect: [120, 70, 20, 20] })).toBe(true);
  });

  it('鍵盤／點選比例：只有自己一個時都是 100%', () => {
    const obj = { id: 'solo', sprite: 'sign', x: 320, y: 260, lines: ['x'] };
    expect(keyboardShare('lobby', obj, [obj])).toBe(1);
    expect(tapShare(obj, [obj])).toBe(1);
  });
});

describe('全場景：可互動物件彼此留距離，鍵盤與點選都選得到', () => {
  it('掃到的場景：除了開發者房間（擺位還在改）全部都掃', () => {
    const scenes = scannedScenes();
    expect(scenes).not.toContain('devroom');
    for (const id of Object.keys(content.scenes)) if (id !== 'devroom') expect(scenes).toContain(id);
  });

  for (const sceneId of scannedScenes()) {
    for (const dragon of [false, true]) {
      const who = dragon ? '小龍玩家' : '一般玩家';
      it(`${sceneId}（${who}）：點選中心 ≥ 52 px 或點選範圍不重疊、圖不互相蓋住、鍵盤 ≥ 70%、點選 ≥ 90%`, () => {
        const rows = sceneReport(sceneId, { dragon });
        const all = sceneObjects(sceneId, { dragon }).filter(isInteractable);
        expect(rows.length).toBe(all.length);
        for (const row of rows) {
          const tag = `${sceneId} ${row.id} (${row.x},${row.y})`;
          expect(row.close, `${tag} 點選範圍跟這些重疊`).toEqual([]);
          expect(row.overlaps, `${tag} 圖蓋到這些`).toEqual([]);
          if (row.key !== null) expect(row.key, `${tag} 鍵盤 ${pct(row.key)}`).toBeGreaterThanOrEqual(keyMin(sceneId, row.id));
          expect(row.tap, `${tag} 點選 ${pct(row.tap)}`).toBeGreaterThanOrEqual(0.9);
        }
        if (process.env.SPACING_REPORT) {
          console.log(rows.map((r) => `${sceneId}${dragon ? '*' : ''}\t${r.id}\t(${r.x},${r.y})\t${pct(r.key)}\t${pct(r.tap)}\t${r.nearest} ${r.gap}`).join('\n'));
        }
      });
    }
  }

  it('鍵盤比例的例外只有廣場的扳手一個（不算數的小玩具），而且不在彩蛋與小玩具成就裡；它的鄰居照原本的門檻', () => {
    expect(Object.keys(KEY_EXCEPTIONS)).toEqual(['plaza/festival-wrench']);
    const wrench = content.scenes.plaza.objects.find((/** @type {any} */ o) => o.id === 'festival-wrench');
    expect(wrench).toMatchObject({ sprite: 'egg-spot', solid: false, toy: { emote: 'dots' } });
    expect(content.eggs.list.some((/** @type {any} */ e) => e.id === wrench.id || e.ref === wrench.id)).toBe(false);
    expect(content.feats.plazaStalls).not.toContain(wrench.id);
    for (const id of ['taiko', 'wishpond', 'stall-omikuji', 'door-defend']) expect(keyMin('plaza', id), id).toBe(0.7);
  });

  it('站在地上按得到：場景檔的可互動物件，每個都至少有一格站得到的地方在 reach 以內', () => {
    for (const sceneId of scannedScenes()) {
      const all = sceneObjects(sceneId, { dragon: true });
      for (const obj of all.filter(isInteractable)) {
        expect(keyboardShare(sceneId, obj, all), `${sceneId} ${obj.id}`).not.toBeNull();
      }
    }
  });
});

describe('門的標記（手繪的圖）', () => {
  const MARKS = {
    'door-mark-scifi-pad': [['octcluster', 'door-octgate'], ['octcluster', 'door-platformdb'], ['platformdb', 'door-impact']],
    'door-mark-steel-grate': [['proddb', 'door-interlude']],
    'door-mark-doormat': [['mgmt', 'door-cluster']],
  };

  it('三張圖在 manifest 裡、48×32', () => {
    for (const name of Object.keys(MARKS)) {
      expect(manifest[name], name).toMatchObject({ atlas: 'atlas/props.json', frame: name });
      expect(spriteImage(name), name).toMatchObject({ w: 48, h: 32 });
    }
  });

  it('只有指定的門換圖，其他地墊維持程式畫的；換圖的門點選中心在圖的中間', () => {
    const want = new Map(Object.entries(MARKS).flatMap(([name, list]) => list.map(([scene, id]) => [`${scene}/${id}`, name])));
    for (const [sceneId, scene] of Object.entries(content.scenes)) {
      for (const obj of scene.objects.filter((/** @type {any} */ o) => o.door && o.mark === 'mat')) {
        expect(obj.markSprite, `${sceneId}/${obj.id}`).toBe(want.get(`${sceneId}/${obj.id}`));
        if (obj.markSprite) expect(tapCenter(obj)[1]).toBe(obj.y - 16);
      }
    }
    const fake = { frame: (/** @type {string} */ n) => (n === 'door-mark-doormat' ? { sw: 48, sh: 32 } : null) };
    expect(objectHeight({ sprite: 'none', mark: 'mat', markSprite: 'door-mark-doormat' }, fake)).toBe(32);
    expect(objectHeight({ sprite: 'none', mark: 'mat', markSprite: 'missing' }, fake)).toBe(12); // 圖沒載到就退回程式畫的
  });

  it('東京共享叢集回管理的門回到背景的閘門（招財貓讓開了）', () => {
    const cluster = content.scenes.cluster.objects;
    const door = cluster.find((/** @type {any} */ o) => o.id === 'door-mgmt');
    expect(door).toMatchObject({ x: 152, y: 146, mark: 'exit', dir: 'up' });
    const maneki = cluster.find((/** @type {any} */ o) => o.id === 'maneki');
    expect(distance([door.x, door.y], [maneki.x, maneki.y])).toBeGreaterThan(80);
    // 從管理服務走過來，站在閘門前（不是站在招財貓上）
    const at = content.scenes.mgmt.objects.find((/** @type {any} */ o) => o.id === 'door-cluster').door.at;
    expect(distance(at, [door.x, door.y])).toBeLessThan(48);
  });
});
