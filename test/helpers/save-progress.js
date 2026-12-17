// @ts-check
// 存檔的「關鍵進度」摘要：把一份讀進來的存檔，用遊戲畫面實際用的那些函式算成一份可以比對的資料。
// test/fixtures/save-progress.json 是改成存檔轉換步驟之前（各模組自己做舊存檔相容的時候）用這個函式算出來的基準；
// 之後不管相容的做法搬到哪裡，同一份範例存檔讀進來，這份摘要都要一樣。
import { readdirSync, readFileSync } from 'node:fs';
import { collectionProgress, devroomVisited } from '../../public/js/game/features/collection.js';
import { savedUnlocks } from '../../public/js/game/features/feats.js';
import { mapGroups } from '../../public/js/ui/panels.js';
import { cleanPrizes } from '../../public/js/game/prizes.js';
import { DRAGON_KIND } from '../../public/js/game/progress.js';
import { visitedStations } from '../../public/js/game/travelmap.js';

export const FIXTURES = new URL('../fixtures/saves/', import.meta.url);

/** 範例存檔的檔名，照名字排。 */
export function fixtureNames() {
  return readdirSync(FIXTURES).filter((f) => f.endsWith('.json')).sort();
}

/** 範例存檔的原始字串。 @param {string} name */
export function fixtureText(name) {
  return readFileSync(new URL(name, FIXTURES), 'utf8');
}

/** @param {any} groups */
const mapOf = (groups) => groups.map((/** @type {any} */ g) => ({
  id: g.id, rooms: g.rooms.map((/** @type {any} */ r) => `${r.id}${r.unlocked ? '+u' : ''}${r.solved ? '+s' : ''}`),
}));

/**
 * @param {any} content
 * @param {import('../../public/js/game/save.js').SaveData} save
 */
export function progressSummary(content, save) {
  const ext = save.ext ?? {};
  const dragon = save.kind === DRAGON_KIND;
  const rows = collectionProgress(content, save, { dragon });
  const ctx = { getSave: () => save, running: false };
  return {
    lang: save.lang,
    scene: save.scene,
    pos: save.pos,
    kind: save.kind,
    name: save.name,
    cards: save.cards,
    achievements: ext.achievements ?? null,
    collection: Object.fromEntries(rows.map((r) => [r.id, `${r.n}/${r.total}`])),
    devroomVisited: devroomVisited(ctx),
    prizes: cleanPrizes(ext.stalls?.prizes),
    feats: savedUnlocks(content, { inspected: new Set(save.inspected), cards: save.cards, ext }).sort(),
    map: mapOf(mapGroups(content, save.cards, undefined, save.inspected)),
    mapHere: mapOf(mapGroups(content, save.cards, save.scene ?? undefined, save.inspected)),
    stations: [...visitedStations(content, { inspected: save.inspected, cards: save.cards })],
  };
}
