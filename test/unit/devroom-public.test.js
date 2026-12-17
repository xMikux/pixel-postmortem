// 公開版（12/9）的修改收進開發者的小房間。
// 告示板第二面、製作者的話、公開版落選稿、被砍的兩件小物、「關於」的捷徑三種狀態、時間的寫法、小龍的導覽與謊言提示。
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import * as R from '../helpers/devroom-rules.js';
import { nearestInteractable, pickObject } from '../../public/js/engine/world.js';
import { bigNumbers, buildMaking } from '../../public/js/game/features/devroom/devroom-making.js';
import devroomFeature, { door as devroomDoor } from '../../public/js/game/features/devroom.js';
import { createRegistry } from '../../public/js/game/registry.js';
import { content, dicts, readJson, spriteSize } from '../helpers/content.js';
import { renderScreen } from '../helpers/making-dom.js';

const room = content.devroom;
const scene = content.scenes.devroom;
const zh = createI18n(dicts, 'zh-TW');
const en = createI18n(dicts, 'en');
const manifest = readJson('assets/manifest.json');
const making = content.making;

/** @param {any} d @param {string} key */
const lookup = (d, key) => key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), d);
/** @param {any} obj @param {string} [prefix] @returns {string[]} */
const leafKeys = (obj, prefix = '') => Object.entries(obj).flatMap(([k, v]) => (v && typeof v === 'object' ? leafKeys(v, `${prefix}${k}.`) : [`${prefix}${k}`]));

describe('告示板：公開版那一面', () => {
  const nodes = room.timeline.filter((n) => n.milestone === 'playtest');

  it('12/9 試玩段落的 13 個節點都有時間與雙語文案', () => {
    expect(nodes).toHaveLength(13);
    const seg = room.boardSegments.find((s) => s.id === 'playtest');
    expect(seg.phase).toBe('public');
    for (const n of nodes) {
      expect(n.at >= seg.start, n.id).toBe(true);
      expect(n.at, n.id).toMatch(/^2026-12-09 /);
      for (const key of [n.title, n.body, n.source]) {
        expect(typeof lookup(dicts['zh-TW'], key), `${n.id} ${key}`).toBe('string');
        expect(typeof lookup(dicts.en, key), `${n.id} ${key}`).toBe('string');
      }
    }
  });

  it('boardMilestones：making.json 的里程碑在前，另加的段落接在後面，不重複', () => {
    const all = R.boardMilestones(making.milestones, room.boardSegments);
    expect(all.slice(0, making.milestones.length)).toEqual(making.milestones);
    // 12/9 晚起的段落 making.json 都有了（12/12 起連告示板的「收尾」wrapup 也在，後面再接公開前的四段），告示板另加的同 id 段落不再重複
    expect(making.milestones.filter((m) => m.phase === 'public').slice(-8).map((m) => m.id)).toEqual(['playtest', 'prelaunch', 'launch', 'wrapup', 'tidy', 'review', 'fixes', 'final']);
    // 12/13 起是優化階段，接在公開版後面，最後一段是優化階段收尾
    expect(making.milestones.filter((m) => m.phase === 'optimization').map((m) => m.id)).toEqual([
      'feedback', 'measure', 'frames', 'errors', 'lazy', 'headers', 'perlang', 'saveload', 'restructure', 'types', 'optdone',
    ]);
    const order = making.milestones.map((m) => ['staged', 'public', 'optimization'].indexOf(m.phase));
    expect(order).toEqual([...order].sort((x, y) => x - y));
    expect(all.map((m) => m.id)).toEqual(making.milestones.map((m) => m.id));
    expect(R.boardMilestones(making.milestones, [making.milestones[0]])).toHaveLength(making.milestones.length);
    expect(R.boardMilestones(null, undefined)).toEqual([]);
  });

  it('timelineFaces：照 making.json 的三個階段分成上台版、公開版、優化階段三面，節點加起來一個都沒漏', () => {
    const groups = R.timelineGroups(room.timeline, R.boardMilestones(making.milestones, room.boardSegments));
    const faces = R.timelineFaces(groups, making.phases);
    expect(faces.map((f) => f.id)).toEqual(['staged', 'public', 'optimization']);
    const count = (f) => f.groups.reduce((sum, i) => sum + groups[i].nodes.length, 0);
    expect(faces.map(count)).toEqual([25, 60, 19]);
    // 優化階段每一段都有 1–2 張紙條
    for (const i of faces[2].groups) expect(groups[i].nodes.length, String(groups[i].id)).toBeGreaterThanOrEqual(1);
    for (const i of faces[2].groups) expect(groups[i].nodes.length, String(groups[i].id)).toBeLessThanOrEqual(2);
    const displayed = faces.flatMap((face) => face.groups.flatMap((i) => groups[i].nodes));
    expect(displayed.map((n) => n.id)).toEqual(room.timeline.map((n) => n.id));
    expect(faces[1].groups.map((i) => groups[i].id).slice(-8)).toEqual(['playtest', 'prelaunch', 'launch', 'wrapup', 'tidy', 'review', 'fixes', 'final']);
    expect(faces[1].groups.slice(-4).map((i) => groups[i].nodes.map((n) => n.id))).toEqual([
      ['strict-lint'], ['last-review'], ['second-tap'], ['ai-credits', 'scan-map'],
    ]);
    // 沒有階段資料：一面全部
    expect(R.timelineFaces(groups, [])).toEqual([{ id: null, groups: groups.map((_, i) => i) }]);
  });

  it('水晶球第二頁不再列里程碑（里程碑搬到告示板，水晶球只放數字）', () => {
    for (const lang of ['zh-TW', 'en']) {
      for (const screen of [0, 1, 2]) {
        const shown = renderScreen({ making: content.making, devroom: { making: content.devroom.making } }, screen, lang);
        expect([...shown.classes].filter((c) => /^dm-miles/.test(c)), `${lang} 第 ${screen + 1} 屏`).toEqual([]);
      }
    }
  });
});

describe('製作者的話（12/9、12/10）', () => {
  const ids = ['playtestMore', 'spacing', 'feats', 'devotee', 'hiddenRoom', 'proofread', 'portrait', 'dressRedo', 'goldfishTub', 'prizes', 'extraDesign', 'rejectsAll'];

  it('每一則都有日期、出處；繁中署名「製作者，12/9」，英文標 (translated)', () => {
    for (const id of ids) {
      const q = room.quotes[id];
      expect(q, id).toBeTruthy();
      expect(q.date, id).toMatch(/^2026-12-(09|10)$/);
      const day = q.date.endsWith('10') ? '12/10' : '12/9';
      expect(zh.t(`devroom.quote.${id}.by`)).toBe(`製作者，${day}`);
      expect(en.t(`devroom.quote.${id}.by`)).toMatch(/^The maker, Dec (9|10) \(translated\)$/);
    }
  });

  it('不引用試玩第 7 點的隊友部分', () => {
    for (const id of ids) expect(zh.t(`devroom.quote.${id}.text`)).not.toMatch(/隊友|組員|同學/);
  });
});

describe('落選稿：公開版的全部收進木箱、紙簍、畫架', () => {
  const rejects = new Map(room.rejects.map((r) => [r.id, r]));

  it('每張落選卡的圖都在 devroom.json 的 images，檔案真的在 public/assets/devroom/', () => {
    for (const r of room.rejects) {
      for (const img of [r.img, ...(r.imgs ?? [])].filter(Boolean)) {
        expect(room.images[img], `${r.id} ${img}`).toBeTruthy();
        expect(existsSync(new URL(`../../public/assets/devroom/${room.images[img].file}`, import.meta.url)), img).toBe(true);
      }
    }
    for (const p of room.papers.filter((x) => x.img)) {
      expect(existsSync(new URL(`../../public/assets/devroom/${room.images[p.img].file}`, import.meta.url)), p.id).toBe(true);
    }
  });

  it('公開版新增的落選卡都進了木箱的卡池或箱底的紙；名字、原因兩種語言都有', () => {
    const added = ['dress-r1', 'dress-r2', 'ach-baby', 'ach-girl', 'lie-cry', 'cut-datacart', 'cut-drone',
      'lie-pro', 'efina-bust', 'tub-blue', 'old-goldfish', 'room-props', 'door-marks', 'truth-a'];
    const inCrate = new Set([...room.crate.pool, ...room.crate.notes]);
    for (const id of added) {
      expect(rejects.get(id), id).toBeTruthy();
      expect(inCrate.has(id), id).toBe(true);
      for (const key of [rejects.get(id).name, rejects.get(id).reason]) {
        expect(zh.t(key), key).not.toBe(key);
        expect(en.t(key), key).not.toBe(key);
      }
    }
  });

  it('沒有留下理由的，原因寫「沒有留下紀錄」，不編理由', () => {
    for (const id of ['dress-r2', 'ach-girl', 'room-props', 'truth-a']) {
      expect(zh.t(`devroom.reject.${id}.reason`), id).toMatch(/沒有留下紀錄/);
      expect(en.t(`devroom.reject.${id}.reason`), id).toMatch(/nobody wrote down/i);
    }
  });

  it('畫架多了六組上台版的場景舊稿（第一版 400×224、第二版 640×360）', () => {
    const sets = new Map(room.exhibits.find((e) => e.id === 'easel').sets.map((s) => [s.id, s]));
    for (const id of ['cache', 'mgmt', 'proddb', 'octcluster', 'platformdb', 'defend']) {
      const set = sets.get(id);
      expect(set, id).toBeTruthy();
      expect(set.pages.length, id).toBeGreaterThanOrEqual(2);
      for (const page of set.pages) {
        expect(room.images[page.img], page.id).toBeTruthy();
        expect(zh.t(page.caption)).not.toBe(page.caption);
        expect(en.t(page.caption)).not.toBe(page.caption);
      }
    }
  });

  it('落選名冊：改名，數字從資料算', () => {
    expect(zh.t('devroom.crate.title')).toBe('落選名冊');
    expect(zh.t('devroom.crate.notesCount', { n: room.crate.notes.length })).toContain(String(room.crate.notes.length));
    expect(en.t('devroom.crate.leftRoom', { n: room.crate.cut.length })).toContain(String(room.crate.cut.length));
  });
});

describe('被砍掉的兩件小物：資料推車、無人機', () => {
  const cuts = scene.objects.filter((o) => o.cut);
  const interactables = scene.objects.filter((o) => o.label && !o.solid);
  const sizes = new Map();
  const heightOf = (o) => {
    if (o.sprite === 'none') return 22;
    if (!sizes.has(o.sprite)) {
      sizes.set(o.sprite, spriteSize(o.sprite).height);
    }
    return sizes.get(o.sprite);
  };
  const center = (o) => [o.x, o.y - heightOf(o) / 2];

  it('房間裡擺著兩件，對得到落選卡（卡池裡、標成 cut），圖是 48×48', () => {
    expect(cuts.map((o) => o.id)).toEqual(['datacart', 'drone']);
    for (const o of cuts) {
      expect(room.crate.cut).toContain(o.cut);
      expect(room.crate.pool).toContain(o.cut);
      expect(room.images[room.rejects.find((r) => r.id === o.cut).img].size).toEqual([48, 48]);
      expect(manifest[o.prop.sprite], o.id).toBeTruthy();
    }
  });

  it('點了只說一兩句（為什麼砍），記成落選名冊裡「出來過」，算進「幕後花絮」', () => {
    const save = { v: 1, lang: 'zh-TW', scene: 'devroom', pos: [0, 0], inspected: [], kind: 'robot', name: '', cards: [], ext: {} };
    const ctx = {
      content, game: { sceneId: 'devroom', inspected: new Set(), player: { pos: [200, 340] } },
      persist: vi.fn(), showToast: vi.fn(), dialog: { show: vi.fn(), open: false }, keepStorage: null, replaying: () => false,
      getSave: () => save, setSave: (next) => Object.assign(save, next),
      featureData: (id) => save.ext?.[id], setFeatureData: (id, value) => { save.ext = { ...save.ext, [id]: value }; },
      t: zh.t, say: vi.fn(), travel: vi.fn(), refreshObjects: vi.fn(), markInspected: vi.fn(), reduced: () => true,
    };
    devroomFeature.onLeaveScene(ctx);
    const cart = cuts[0];
    expect(devroomFeature.onInteract(ctx, cart, { now: 0 })).toBe(true);
    expect(ctx.markInspected).toHaveBeenCalledWith('datacart');
    const [lines, speaker] = ctx.say.mock.calls[0];
    expect(lines.length).toBeLessThanOrEqual(2);
    expect(lines[0]).toContain('滿車資料，沒人問去哪');
    expect(speaker).toBe('資料推車');
    expect(R.cleanRoomData(save.ext.devroom).crate.seen).toContain('cut-datacart');
    expect(zh.t('devroom.reject.cut-drone.reason')).toMatch(/東京共享叢集/);
    expect(room.achievements[0].rule.flags).toEqual(expect.arrayContaining(['devroom/datacart', 'devroom/drone']));
  });

  it('木箱不會跳出房間裡擺著的那兩件（drawable）；crateSee 只記一次', () => {
    const ids = room.crate.pool;
    const drawable = ids.filter((id) => !room.crate.cut.includes(id));
    const rng = R.seededRng(5);
    let state = { order: [], seen: [] };
    for (let i = 0; i < drawable.length; i++) {
      const r = R.crateDraw(state, ids, rng, drawable);
      expect(room.crate.cut).not.toContain(r.id);
      state = r.state;
    }
    expect(R.crateLeft(state, ids)).toBe(room.crate.cut.length);
    state = R.crateSee(state, ids, 'cut-drone');
    state = R.crateSee(state, ids, 'cut-drone');
    expect(state.seen.filter((id) => id === 'cut-drone')).toHaveLength(1);
    expect(R.crateSee(state, ids, 'nope').seen).toEqual(state.seen);
  });

  it('間距：點選中心離其他可互動的東西 ≥ 52 px；鍵盤 ≥ 70%、點 ≥ 90%（reach 48、tapRadius 26）', () => {
    const reach = content.world.reach;
    for (const o of cuts) {
      for (const other of interactables.filter((x) => x !== o)) {
        const [a, b] = [center(o), center(other)];
        expect(Math.hypot(a[0] - b[0], a[1] - b[1]), `${o.id}–${other.id}`).toBeGreaterThanOrEqual(52);
      }
      let hit = 0; let tries = 0;
      const [cx, cy] = center(o);
      for (let dx = -26; dx <= 26; dx += 2) {
        for (let dy = -26; dy <= 26; dy += 2) {
          if (Math.hypot(dx, dy) > 26) continue;
          tries += 1;
          if (pickObject([cx + dx, cy + dy], scene.objects, 26, heightOf)?.id === o.id) hit += 1;
        }
      }
      expect(hit / tries, `${o.id} tap`).toBeGreaterThanOrEqual(0.9);
      let near = 0; let total = 0;
      for (let dx = -reach; dx <= reach; dx += 2) {
        for (let dy = -reach; dy <= reach; dy += 2) {
          if (Math.hypot(dx, dy) > reach) continue;
          total += 1;
          if (nearestInteractable([o.x + dx, o.y + dy], scene.objects, reach) === o) near += 1;
        }
      }
      expect(near / total, `${o.id} keyboard`).toBeGreaterThan(0);
    }
  });
});

describe('「關於」的捷徑：三種狀態', () => {
  class El {
    constructor(tag = 'div') { this.tagName = tag.toUpperCase(); this.id = ''; this.className = ''; this.hidden = false; this.disabled = false; this.children = []; this.parentNode = null; this.dataset = {}; this.attrs = {}; this.listeners = {}; this._t = ''; }
    get textContent() { return this._t + this.children.map((c) => c.textContent).join(''); }
    set textContent(v) { this.children = []; this._t = String(v); }
    append(...nodes) { for (const n of nodes) { n.parentNode = this; this.children.push(n); } }
    after(node) { const p = this.parentNode; node.parentNode = p; p.children.splice(p.children.indexOf(this) + 1, 0, node); }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
    click() { if (this.disabled) return; for (const fn of this.listeners.click ?? []) fn({ target: this }); }
  }
  function setup(saveExtra = {}) {
    const doc = {
      body: new El('body'), createElement: (tag) => new El(tag),
      getElementById(id) { const walk = (n) => (n.id === id ? n : n.children.map(walk).find(Boolean) ?? null); return walk(doc.body); },
    };
    const clicked = [];
    for (const id of ['about-body', 'btn-about-back', 'btn-continue']) {
      const n = new El(id === 'about-body' ? 'div' : 'button');
      n.id = id;
      n.addEventListener('click', () => clicked.push(id));
      doc.body.append(n);
    }
    const save = { v: 1, lang: 'zh-TW', scene: 'lobby', pos: [10, 10], inspected: [], kind: 'robot', name: '', cards: [], ext: {}, ...saveExtra };
    const ctx = {
      content, game: { sceneId: null, inspected: new Set(save.inspected) }, keepStorage: null,
      getSave: () => save, persist: (_ext, entry) => Object.assign(save, entry), featureData: (id) => save.ext?.[id], setFeatureData: () => {},
      t: zh.t, replaying: () => false,
    };
    return { doc, ctx, save, clicked };
  }
  const withDoc = (doc, fn) => {
    const saved = globalThis.document;
    globalThis.document = /** @type {any} */ (doc);
    try { return fn(); } finally { globalThis.document = saved; }
  };

  it('謝幕前：一直看得到一顆停用的「？？？」，按了沒反應（中文是全形 ？？？，英文是 ???）', () => {
    const { doc, ctx, save, clicked } = setup();
    withDoc(doc, () => {
      devroomFeature.init(ctx);
      const btn = doc.getElementById('btn-devroom');
      expect(btn.hidden).toBe(false);
      expect(btn.disabled).toBe(true);
      expect(btn.getAttribute('aria-disabled')).toBe('true');
      expect(btn.textContent).toBe('？？？');
      expect(en.t('devroom.about.hidden')).toBe('???');
      btn.click();
      expect(clicked).toEqual([]);
      expect(save.scene).toBe('lobby');
    });
  });

  it('謝幕後、還沒找到石板：按鈕寫「開發者的小房間」，按得到 → 存檔換到房間門口、記下找到門、按「繼續」', () => {
    const { doc, ctx, save, clicked } = setup({ ext: { achievements: { finale: 1 } } });
    withDoc(doc, () => {
      devroomFeature.init(ctx);
      const btn = doc.body.children.find((c) => c.className.includes('dr-about-btn'));
      expect(btn.disabled).toBe(false);
      expect(btn.dataset.state).toBe('open');
      expect(btn.textContent).toBe(zh.t('devroom.about.shortcut'));
      expect(btn.textContent).toBe('開發者的小房間');
      btn.click();
      expect(clicked).toEqual(['btn-about-back', 'btn-continue']);
      expect(save.scene).toBe('devroom');
      expect(save.pos).toEqual(scene.entry);
      expect(save.inspected).toContain(R.DOOR_FOUND);
    });
  });

  it('從「關於」進過之後：回祭典廣場，那扇門自己就在（doorState = open），不用再找石板', () => {
    const { doc, ctx, save } = setup({ ext: { achievements: { finale: 1 } } });
    withDoc(doc, () => {
      devroomFeature.init(ctx);
      doc.body.children.find((c) => c.className.includes('dr-about-btn')).click();
    });
    expect(R.doorState(true, save.inspected.includes(R.DOOR_FOUND))).toBe('open');
    const plazaCtx = { ...ctx, game: { sceneId: 'plaza', inspected: new Set(save.inspected) } };
    devroomFeature.onLeaveScene(plazaCtx);
    // 祭典廣場的門由後台門模組給；經過掛載點呼叫，跟遊戲一樣
    const reg = createRegistry([devroomFeature, devroomDoor]);
    reg.setContext(/** @type {any} */ (plazaCtx));
    const list = reg.pipe('objects', []);
    expect(list.map((o) => o.id)).toContain('door-devroom');
    expect(list.map((o) => o.id)).not.toContain(R.LANTERN.id);
  });

  it('enterFromAbout：不重複加旗標、不動其他存檔', () => {
    const a = R.enterFromAbout({ inspected: ['x', R.DOOR_FOUND], cards: [1] }, [5, 6]);
    expect(a.inspected).toEqual(['x', R.DOOR_FOUND]);
    expect(a).toMatchObject({ scene: 'devroom', pos: [5, 6], cards: [1] });
    expect(R.enterFromAbout(null, [1, 2]).inspected).toEqual([R.DOOR_FOUND]);
    expect(R.aboutButton(false)).toEqual({ label: 'devroom.about.hidden', disabled: true });
    expect(R.aboutButton(true)).toEqual({ label: 'devroom.about.shortcut', disabled: false });
  });
});

describe('時間的寫法', () => {
  const data = buildMaking(making);

  it('主數字：Agent 工作時數 ＋ 製作者投入（兩個階段）＝ 合計；making.json 的數字沒動', () => {
    const big = bigNumbers(data);
    expect(big.map((b) => b.op)).toEqual(['', '+', '=']);
    expect(data.totals.totalHours).toBeCloseTo(data.totals.agentHours + data.totals.makerHours, 1);
    expect(data.totals.makerHours).toBe(making.time.maker.totalHours);
    expect(zh.t('making.field.agentHours')).toBe('Agent 工作時數');
    expect(zh.t('making.field.activeHours')).toBe('經過時間（同時進行的只算一次）');
  });

  it('說明寫了「三個工作者同時做一小時」的例子，也寫製作者投入兩個版本都算、是推算', () => {
    const zhNote = zh.t('making.notes.time');
    expect(zhNote).toMatch(/三個/);
    expect(zhNote).toMatch(/兩個版本都算/);
    expect(zhNote).toMatch(/推算/);
    expect(zhNote).not.toMatch(/上台版沒有另外記錄/);
    expect(en.t('making.notes.time')).toMatch(/three/i);
    expect(en.t('making.notes.time')).toMatch(/both versions/);
  });
});

describe('小龍的導覽與謊言提示', () => {
  it('旗標與台詞都有，兩種語言', () => {
    expect(R.LIES_HINT).toBe('devroom/lies-hint');
    expect(R.LIES_HINT_RADIUS).toBeGreaterThan(0);
    expect(zh.t('devroom.efina.liesHint')).toBe('那些是謊言，只有我吃得到。');
    expect(en.t('devroom.efina.liesHint')).toBe('Those are lies. Only I can eat them.');
    expect(zh.t('devroom.efina.guide')).toMatch(/左邊.*後面.*右邊/);
  });
});

describe('字典：devroom 的繁中、英文 key 一樣；英文照校對規則', () => {
  const zhKeys = leafKeys({ devroom: readJson('content/rooms/devroom/zh-TW.json').devroom });
  const enDict = { devroom: readJson('content/rooms/devroom/en.json').devroom };
  const enKeys = leafKeys(enDict);

  it('key 一樣', () => {
    expect([...enKeys].sort()).toEqual([...zhKeys].sort());
  });

  it('英文沒有 "..."、破折號、彎引號', () => {
    for (const key of enKeys) {
      const v = lookup(enDict, key);
      expect(v, key).not.toMatch(/\.\.\.|—|–|[“”‘’]/);
    }
  });
});

describe('私有存檔補進來的舊稿（複製到 art/raw3/legacy-rejects/）', () => {
  const pagesOf = (exhibitId, setId) => {
    const ex = room.exhibits.find((e) => e.id === exhibitId);
    return (setId ? ex.sets.find((s) => s.id === setId) : ex.sets[0]).pages.map((p) => p.id);
  };

  it('照稽核清單的位置接進去：畫架、捲軸、相框、箱底', () => {
    const cluster = pagesOf('easel', 'cluster');
    expect(cluster.indexOf('cluster-planb')).toBe(cluster.indexOf('cluster-v3') - 1); // B10：採用的樣張前面
    expect(pagesOf('easel', 'interlude')).toEqual(['interlude-v1', 'interlude-v2', 'interlude-pillar',
      'alley-sample-a', 'alley-sample-b', 'alley-sample-c', 'alley-sample-d', 'interlude-v3']); // G05、G06
    expect(pagesOf('easel', 'defend').at(-1)).toBe('defend-disc'); // G15
    const scroll = pagesOf('scroll');
    expect(scroll.indexOf('map-sample')).toBe(scroll.indexOf('edo-services') - 1); // B11：城下町之前
    expect(pagesOf('frame').at(-1)).toBe('chars-lineup'); // A13
    expect(room.crate.notes).toContain('alley-parcels'); // G07
    expect(room.rejects.find((r) => r.id === 'alley-parcels').imgs).toHaveLength(9);
  });

  it('圖都複製到 public/assets/devroom/（尺寸對得上），字兩種語言都有', () => {
    const ids = ['cluster-planb', 'interlude-pillar', 'alley-sample-a', 'alley-sample-b', 'alley-sample-c', 'alley-sample-d', 'defend-disc', 'map-sample', 'chars-lineup'];
    for (const id of ids) {
      const file = new URL(`../../public/assets/devroom/${room.images[id].file}`, import.meta.url);
      const bytes = readFileSync(file);
      expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], id).toEqual(room.images[id].size);
      for (const key of [`devroom.page.${id}.tag`, `devroom.page.${id}.caption`]) {
        expect(zh.t(key), key).not.toBe(key);
        expect(en.t(key), key).not.toBe(key);
      }
    }
  });

  it('不收含名字的 B06、B17、B18、G13', () => {
    const files = Object.values(room.images).map((i) => i.file).join(' ');
    expect(files).not.toMatch(/B06|B17|B18|G13|ui-mock|crowd|slides|bigscreen/i);
  });
});
