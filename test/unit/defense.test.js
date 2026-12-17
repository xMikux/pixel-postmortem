import { describe, expect, it } from 'vitest';
import defenseFeature, {
  addBricks, allCombos, buildWall, BUILT_BOX, CAMERA_PAN_MS, clampChipX, cleanDefense, comboKey, defenseResult, onScreen, recordTry, runCamera,
  runFrame, runTimeline, toggle, toggleBuild, verdictsFor, WALL_W,
} from '../../public/js/game/features/defense.js';
import { doorOpen } from '../../public/js/game/progress.js';
import { autoUnlocks } from '../../public/js/game/features/achievements.js';
import { lastBuilt } from '../../public/js/game/defense-progress.js';
import { lookup } from '../../public/js/engine/i18n.js';
import { EXT_MAX_CHARS, parseSave, serializeSave } from '../../public/js/game/save.js';

import { content, dicts } from '../helpers/content.js';
import { strictFakeCanvas } from '../helpers/fake-canvas.js';
import { baseCtx, spacedKeyText } from '../helpers/fake-ctx.js';

const data = content.defense;
const COMBOS = allCombos(data);

describe('六道防線、三個名額', () => {
  it('六選三一共 20 種，每種都不一樣，鍵照 m1…m6 的順序', () => {
    expect(COMBOS).toHaveLength(20);
    expect(new Set(COMBOS.map((c) => comboKey(data, c))).size).toBe(20);
    expect(comboKey(data, ['m5', 'm1', 'm4'])).toBe('m1+m4+m5');
  });

  it('五步的效果照原版 show.replay.steps', () => {
    expect(data.steps.map((s) => [s.n, s.effects])).toEqual([
      [1, { m1: 'block' }],
      [2, { m2: 'limit', m3: 'detect' }],
      [3, { m4: 'block' }],
      [4, { m5: 'block', m3: 'detect' }],
      [5, { m6: 'limit' }],
    ]);
    expect(data.best).toEqual(['m1', 'm4', 'm5']);
  });

  it('判定順序跟原版 verdict.js 一樣：擋住 > 縮小範圍 > 提早發現', () => {
    expect(verdictsFor(data, ['m2', 'm3', 'm5']).map((v) => v.effect)).toEqual(['none', 'limit', 'none', 'block', 'none']);
    expect(verdictsFor(data, ['m3', 'm4', 'm6']).map((v) => v.effect)).toEqual(['none', 'detect', 'block', 'detect', 'limit']);
  });
});

describe('20 種組合的結果', () => {
  // 用另一種寫法算一次（每條路線第一個「擋住」的步驟），跟 defenseResult 比對
  const expectLane = (chosen, lane) => {
    const has = (m) => chosen.includes(m);
    if (lane === 'aug') return has('m1') ? 1 : null;
    if (lane === 'octA') return has('m4') ? 3 : null;
    return has('m5') ? 4 : null;
  };

  for (const chosen of COMBOS) {
    const key = comboKey(data, chosen);
    it(`${key}`, () => {
      const r = defenseResult(data, chosen);
      expect(r.key).toBe(key);
      expect(r.verdicts).toHaveLength(5);
      expect(Object.values(r.counts).reduce((a, b) => a + b, 0)).toBe(5);
      expect(r.lanes.map((lane) => lane.id)).toEqual(['aug', 'octA', 'octB']);
      for (const lane of r.lanes) {
        expect(lane.stopAt, `${key} ${lane.id}`).toBe(expectLane(chosen, lane.id));
        expect(lane.leaked).toBe(lane.stopAt === null);
        expect(lane.limited).toBe(lane.leaked && chosen.includes('m6'));
        if (lane.stopAt !== null) expect(lane.steps.at(-1)).toEqual({ n: lane.stopAt, effect: 'block' });
      }
      expect(r.safe).toBe(key === 'm1+m4+m5');
      expect(r.hits).toBe(chosen.filter((m) => ['m1', 'm4', 'm5'].includes(m)).length);
      expect(Object.keys(r.mine).sort()).toEqual([...chosen].sort());
      for (const m of chosen) expect(['block', 'limit', 'detect', 'idle']).toContain(r.mine[m]);
      // 每一步、每一種結果都有字
      for (const v of r.verdicts) {
        for (const lang of ['zh-TW', 'en']) expect(lookup(dicts[lang], `defense.script.s${v.n}.${v.effect}`), `${lang} s${v.n}.${v.effect}`).toBeTypeOf('string');
      }
    });
  }

  it('擋得住的三道都蓋：三條路都被擋下，五步裡擋住 3 步、2 步沒有防線', () => {
    const r = defenseResult(data, ['m1', 'm4', 'm5']);
    expect(r.counts).toEqual({ block: 3, limit: 0, detect: 0, none: 2 });
    expect(r.lanes.map((l) => l.stopAt)).toEqual([1, 3, 4]);
    expect(r.mine).toEqual({ m1: 'block', m4: 'block', m5: 'block' });
  });

  it('警報器在前面被擋下時派不上用場（idle）；資料庫最小權限只在有人走到資料庫時才算數', () => {
    expect(defenseResult(data, ['m1', 'm3', 'm5']).mine.m3).toBe('idle');
    expect(defenseResult(data, ['m1', 'm3', 'm4']).mine.m3).toBe('detect'); // 路徑 B 還開著
    expect(defenseResult(data, ['m1', 'm4', 'm6']).mine.m6).toBe('limit');
  });

  it('只蓋縮小範圍、提早發現的：三條路都走到資料庫', () => {
    const r = defenseResult(data, ['m2', 'm3', 'm6']);
    expect(r.lanes.every((l) => l.leaked && l.limited)).toBe(true);
    expect(r.counts).toEqual({ block: 0, limit: 2, detect: 1, none: 2 });
    expect(r.hits).toBe(0);
  });
});

describe('蓋、拆、重選', () => {
  it('最多三道；滿了要先拆；拆了可以換另一道', () => {
    let built = [];
    for (const m of ['m5', 'm1', 'm4']) {
      const res = toggleBuild(data, built, m);
      expect(res.result).toBe('built');
      built = res.built;
    }
    expect(built).toEqual(['m1', 'm4', 'm5']);
    expect(toggleBuild(data, built, 'm6')).toEqual({ result: 'full', built });
    const removed = toggleBuild(data, built, 'm4');
    expect(removed).toEqual({ result: 'removed', built: ['m1', 'm5'] });
    const rebuilt = toggleBuild(data, removed.built, 'm6');
    expect(rebuilt.built).toEqual(['m1', 'm5', 'm6']);
    expect(defenseResult(data, rebuilt.built).safe).toBe(false);
    expect(toggleBuild(data, built, 'mx').result).toBe('unknown');
  });

  it('試過的組合：重複的不再算，第 20 種剛好完成一次', () => {
    let tried = [];
    COMBOS.forEach((c, i) => {
      const rec = recordTry(data, tried, comboKey(data, c));
      expect(rec.fresh).toBe(true);
      expect(rec.justCompleted).toBe(i === 19);
      tried = rec.tried;
    });
    const again = recordTry(data, tried, 'm1+m2+m3');
    expect(again).toMatchObject({ fresh: false, complete: true, justCompleted: false });
    expect(again.tried).toHaveLength(20);
  });
});

describe('存檔（ext.defend，成就模組與祭典廣場也讀）', () => {
  it('壞掉的欄位用預設值：牆從 98／83／147 開始，不認得的組合丟掉', () => {
    expect(cleanDefense(data, undefined)).toEqual({ built: [], tried: [], walls: { 'wall-98': 98, 'wall-83': 83, 'wall-147': 147 }, achievement: false });
    const messy = { built: ['m6', 'm1', 'zz', 'm2', 'm3'], tried: ['m1+m4+m5', 'm1+m4+m5', 'bogus', 7], walls: { 'wall-98': 999, 'wall-83': 'x', 'wall-147': 10 }, achievement: 'yes' };
    expect(cleanDefense(data, messy)).toEqual({ built: ['m1', 'm2', 'm3'], tried: ['m1+m4+m5'], walls: { 'wall-98': 200, 'wall-83': 83, 'wall-147': 147 }, achievement: false });
  });

  it('20 種都試過、牆都蓋完：寫進存檔再讀回來一樣，大小在 ext 的上限內', () => {
    const value = {
      built: ['m1', 'm4', 'm5'], tried: COMBOS.map((c) => comboKey(data, c)),
      walls: { 'wall-98': 200, 'wall-83': 200, 'wall-147': 200 }, achievement: true,
    };
    expect(JSON.stringify(value).length).toBeLessThan(EXT_MAX_CHARS);
    const save = { v: 1, lang: 'zh-TW', scene: 'defend', pos: [240, 250], inspected: ['defense/revealed'], kind: 'robot', name: '', cards: [], ext: { defend: value } };
    const back = parseSave(serializeSave(save), content);
    expect(cleanDefense(data, back.ext.defend)).toEqual(value);
    // 成就模組（features/achievements.js）讀得懂這個格式
    expect(autoUnlocks(back, data)).toEqual(['all-combos', 'walls']);
    expect(lastBuilt(data, back.ext.defend)).toEqual(['m1', 'm4', 'm5']);
  });
});

describe('影子重跑的時間軸', () => {
  it('被擋的路線停在那一步；走到底的在終點蓋「資料庫」；跑完 done', () => {
    const result = defenseResult(data, ['m1', 'm2', 'm3']);
    const line = runTimeline(data, result);
    expect(line.lanes.map((l) => l.lane)).toEqual(['aug', 'octA', 'octB']);
    const byLane = (i) => line.stamps.filter((s) => s.lane === i).map((s) => s.effect);
    expect(byLane(0)).toEqual(['block']); // 八月：第 1 步就擋下
    expect(byLane(1)).toEqual(['none', 'none', 'db']); // 路徑 A：直接通過、資料外洩沒防線、走到資料庫
    expect(byLane(2)).toEqual(['detect', 'none', 'db']); // 路徑 B：警報響了
    const start = runFrame(line, 0);
    expect([start.x, start.y, start.lane, start.done]).toEqual([76, 222, 0, false]);
    const stop = line.stamps[0];
    const atStop = runFrame(line, stop.t + 10);
    expect([Math.round(atStop.x), Math.round(atStop.y)]).toEqual([stop.x, stop.y]);
    expect(runFrame(line, line.total).done).toBe(true);
    expect(runFrame(line, line.total).stamps).toHaveLength(line.stamps.length);
  });

  it('20 種組合都跑得完，時間軸只往前走', () => {
    for (const chosen of COMBOS) {
      const line = runTimeline(data, defenseResult(data, chosen));
      for (let i = 1; i < line.keys.length; i++) expect(line.keys[i].t).toBeGreaterThanOrEqual(line.keys[i - 1].t);
      expect(line.total).toBeGreaterThan(0);
      expect(line.total).toBeLessThan(30000);
    }
  });

  it('內容檔裡沒有的步驟：結果與時間軸略過那一步，不丟錯', () => {
    const broken = structuredClone(data);
    broken.lanes[1].steps = [...broken.lanes[1].steps, 99];
    broken.lanes[1].path = [...broken.lanes[1].path, 's99'];
    broken.lanes[2].path = ['s98'];
    const chosen = ['m1', 'm4', 'm5'];
    const result = defenseResult(broken, chosen);
    expect(result.lanes[1].steps).toEqual(defenseResult(data, chosen).lanes[1].steps);
    const line = runTimeline(broken, result);
    expect(line.lanes.map((l) => l.lane)).toEqual(['aug', 'octA']); // 路徑 B 一點都對不上：不跑
    expect(line.stamps.every((s) => s.n !== 99 && s.n !== 98)).toBe(true);
  });
});

/** 假的 ctx：只放 defense 模組用得到的東西（不碰 DOM 的部分）。 */
function fakeCtx(contentOverride = content) {
  const log = [];
  const ctx = baseCtx({ save: { v: 1, ext: {} }, sceneId: 'defend', content: contentOverride });
  const { game } = ctx;
  Object.assign(game, { visual: { particles: [] }, doorOpen: (obj) => doorOpen(contentOverride, game.cards, obj.door) });
  Object.assign(ctx, {
    keepStorage: null,
    t: spacedKeyText,
    persist: (ext) => {
      ctx.setSave({ ...ctx.getSave(), ext: { ...ctx.getSave().ext, ...ext } });
      return true;
    },
    reduced: () => true,
    refreshObjects: () => { ctx.visible = defenseFeature.objects(ctx, [...game.scene.objects]); },
    addFloat: (x, y, text) => log.push(`float ${text}`),
    showToast: (text) => log.push(`toast ${text}`),
    showBanner: (text) => log.push(`banner ${text}`),
    say: (lines) => log.push(['say', ...lines]),
    markInspected: () => {},
  });
  ctx.refreshObjects();
  return { ctx, log, save: ctx.getSave };
}

describe('換你防守（接上遊戲）', () => {
  it('蓋、拆都存進 ext.defend；蓋好的防線有標記', () => {
    const { ctx, save } = fakeCtx();
    toggle(ctx, 'm5');
    toggle(ctx, 'm1');
    expect(save().ext.defend.built).toEqual(['m1', 'm5']);
    ctx.refreshObjects();
    expect(ctx.visible.find((o) => o.measure === 'm1').built).toBe(true);
    expect(ctx.visible.find((o) => o.measure === 'm2').built).toBe(false);
    toggle(ctx, 'm1');
    expect(save().ext.defend.built).toEqual(['m5']);
  });

  it('沒蓋滿三道，找影子只會提醒；往祭典廣場的門要看完結果（拿到事後卡）才開', () => {
    const { ctx, log } = fakeCtx();
    const shadow = ctx.visible.find((o) => o.rerun);
    expect(defenseFeature.onInteract(ctx, shadow)).toBe(true);
    expect(log.at(-1)[1]).toBe('defense.notReady {"n":0}');
    const door = ctx.visible.find((o) => o.door?.to === 'plaza');
    expect(ctx.game.doorOpen(door)).toBe(false);
    ctx.game.cards = ['ev-afterfix'];
    expect(ctx.game.doorOpen(door)).toBe(true);
  });

  it('祭典廣場的場景還沒有時，門當成「施工中」', () => {
    const scenes = { ...content.scenes };
    delete scenes.plaza;
    const { ctx } = fakeCtx({ ...content, scenes });
    const door = ctx.visible.find((o) => o.id === 'door-plaza');
    expect(door.door.soon).toBe(true);
    expect(door.lines).toEqual(['obj.doorPlaza.soon']);
  });

  it('三道沒蓋完的牆：98 點 6 下、83 點 7 下、147 點 4 下蓋滿，各說一句；三道都滿再多一句', () => {
    expect(addBricks(data, 'wall-98', 98)).toBe(98 + data.brick);
    expect(addBricks(data, 'wall-98', 199)).toBe(200);
    const { ctx, log, save } = fakeCtx();
    const taps = { 'wall-98': 0, 'wall-83': 0, 'wall-147': 0 };
    for (const id of Object.keys(taps)) {
      while (save().ext.defend?.walls?.[id] !== 200) {
        buildWall(ctx, ctx.visible.find((o) => o.unfinished === id));
        taps[id] += 1;
      }
    }
    expect(taps).toEqual({ 'wall-98': 6, 'wall-83': 7, 'wall-147': 4 });
    expect(save().ext.achievements.walls).toEqual(expect.any(Number));
    const said = log.filter(Array.isArray);
    expect(said.map((s) => s[1])).toEqual(['defense.wall.done98', 'defense.wall.done83', 'defense.wall.done147']);
    expect(said.at(-1)[2]).toBe('defense.wall.allDone');
    expect(ctx.visible.find((o) => o.unfinished === 'wall-83')).toMatchObject({ hp: 200, cleared: true });
  });

  it('防線、揭曉、牆的字兩種語言都有', () => {
    for (const lang of ['zh-TW', 'en']) {
      for (const m of data.measures) {
        for (const f of ['title', 'short', 'step', 'tool', 'toolNote']) expect(lookup(dicts[lang], `defense.${m}.${f}`), `${lang} ${m}.${f}`).toBeTypeOf('string');
      }
      for (const n of [0, 1, 2, 3]) expect(lookup(dicts[lang], `defense.reveal.hits${n}`)).toBeTypeOf('string');
      for (const w of data.walls) expect(lookup(dicts[lang], `defense.wall.done${w.start}`)).toBeTypeOf('string');
      for (const l of data.lanes) expect(lookup(dicts[lang], `defense.lane.${l.id}`)).toBeTypeOf('string');
      for (const e of ['block', 'limit', 'detect', 'none', 'db']) expect(lookup(dicts[lang], `defense.stamp.${e}`)).toBeTypeOf('string');
      for (const e of ['block', 'limit', 'detect', 'idle']) expect(lookup(dicts[lang], `defense.mine.${e}`)).toBeTypeOf('string');
    }
  });
});

describe('手機看重跑', () => {
  it('重跑時鏡頭跟著影子：一開始從玩家平移過去，之後就是影子的位置', () => {
    const player = /** @type {[number, number]} */ ([100, 300]);
    const shadow = /** @type {[number, number]} */ ([500, 200]);
    expect(runCamera(player, shadow, 0, false)).toEqual([100, 300]);
    const mid = runCamera(player, shadow, CAMERA_PAN_MS / 2, false);
    expect(mid[0]).toBeGreaterThan(100);
    expect(mid[0]).toBeLessThan(500);
    expect(runCamera(player, shadow, CAMERA_PAN_MS, false)).toEqual([500, 200]);
    expect(runCamera(player, shadow, 5000, false)).toEqual([500, 200]);
  });

  it('減少動態效果：一開始就直接切到影子，不平移', () => {
    expect(runCamera([100, 300], [500, 200], 0, true)).toEqual([500, 200]);
    expect(runCamera([100, 300], [500, 200], 10, true)).toEqual([500, 200]);
  });

  it('跑完（tick 收到 done）鏡頭回到玩家：cameraTarget 清成 null', () => {
    const ctx = { cameraTarget: [1, 2] };
    defenseFeature.onStart(ctx);
    expect(ctx.cameraTarget).toBeNull();
    ctx.cameraTarget = [3, 4];
    defenseFeature.onLeaveScene(ctx);
    expect(ctx.cameraTarget).toBeNull();
  });

  it('牆的血量字牌夾在畫布裡：靠左邊的牆不會被切掉', () => {
    // 390 寬的手機，字牌 60 寬，牆在畫面左緣外 10 px
    expect(clampChipX(-10, 60, 390, 2)).toBe(32);
    expect(clampChipX(200, 60, 390, 2)).toBe(200);
    expect(clampChipX(400, 60, 390, 2)).toBe(358);
  });

  it('onScreen：範圍完全在畫布左外、右外不算；壓到邊或在裡面算', () => {
    expect(onScreen(-80, -10, 390)).toBe(false); // 完全在左外
    expect(onScreen(-64, 0, 390)).toBe(false); // 右緣剛好貼在 0：一個像素都沒進來
    expect(onScreen(-63, 1, 390)).toBe(true); // 壓到左邊
    expect(onScreen(10, 74, 390)).toBe(true); // 在裡面
    expect(onScreen(389, 453, 390)).toBe(true); // 壓到右邊
    expect(onScreen(390, 454, 390)).toBe(false); // 左緣剛好在畫布右緣：一個像素都沒進來
    expect(onScreen(500, 564, 390)).toBe(false); // 完全在右外
    expect(onScreen(-10, 400, 390)).toBe(true); // 比畫布還寬
  });

  describe('牆牌、「已蓋」字牌：物件整個在畫面外就不畫', () => {
    /** 只記 fillText 的假畫布（字寬 = 字數 × 字級）。 @param {number} width */
    const fakeG = (width) => strictFakeCanvas({
      methods: ['save', 'restore', 'setTransform', 'fillRect', 'strokeRect', 'measureText', 'fillText'],
      width, height: 656, font: '8px x', measure: (text, font) => text.length * Number(/^(\d+)px/.exec(font)?.[1] ?? 8),
    });
    /** @param {number} camX @param {number} viewW @param {number} canvasW */
    function drawAt(camX, viewW, canvasW) {
      const { g, texts } = fakeG(canvasW);
      const visible = [
        { id: 'wall-98', x: 36, y: 222, unfinished: 'wall-98', hp: 98, maxHp: 200 },
        { id: 'wall-83', x: 604, y: 196, unfinished: 'wall-83', hp: 83, maxHp: 200 },
        { id: 'wall-m1', x: 157, y: 212, measure: 'm1', built: true },
        { id: 'wall-m3', x: 480, y: 212, measure: 'm3', built: true },
      ];
      const ctx = { visible, t: (/** @type {string} */ key, /** @type {any} */ v) => (v ? `${v.n} / ${v.total}` : key === 'defense.builtTag' ? 'BUILT' : key) };
      defenseFeature.draw(/** @type {any} */ (ctx), g, /** @type {any} */ ({ viewW, camX, camY: 32, now: 0 }));
      return texts;
    }

    it('手機 360（看得到 228..408）：兩道牆、m1、m3 都在畫面外，一塊牌子都不畫', () => {
      expect(drawAt(228, 180, 360)).toEqual([]);
    });

    it('鏡頭走到左邊（看得到 0..180）：左牆的牌子照畫、夾在畫布裡，右牆不畫', () => {
      const texts = drawAt(0, 180, 360).map((t) => t.text);
      expect(texts).toContain('98 / 200');
      expect(texts).not.toContain('83 / 200');
      expect(texts.filter((t) => t === 'BUILT')).toHaveLength(1); // m1 在，m3 不在
    });

    it('牆只露出一點點：牌子仍夾在畫布裡（不被切掉）', () => {
      // 牆 36 的右緣在世界 68；鏡頭從 67 開始，只露出 1 個世界像素
      const texts = drawAt(67, 180, 360);
      const plate = texts.find((t) => t.text === '98 / 200');
      expect(plate).toBeDefined();
      expect(/** @type {{ x: number }} */ (plate).x).toBeGreaterThanOrEqual(0);
      // 鏡頭從 68 開始：牆整個在左外
      expect(drawAt(68, 180, 360).map((t) => t.text)).not.toContain('98 / 200');
    });

    it('電腦版看得到整個場景（640 寬）：每一塊都畫', () => {
      const texts = drawAt(0, 640, 1280).map((t) => t.text);
      expect(texts).toEqual(expect.arrayContaining(['98 / 200', '83 / 200']));
      expect(texts.filter((t) => t === 'BUILT')).toHaveLength(2);
    });

    it('判斷用的範圍是牆的圖 64 寬、防線的框 46 寬', () => {
      expect(WALL_W).toBe(64);
      expect(BUILT_BOX).toBe(46);
    });
  });

  it('揭曉的用字是「押中」（原本的「蓋中」讀起來卡）', () => {
    for (const n of [0, 1, 2]) expect(lookup(dicts['zh-TW'], `defense.reveal.hits${n}`)).toContain('押中');
    expect(JSON.stringify(dicts['zh-TW'].defense ?? {})).not.toContain('蓋中');
  });
});
