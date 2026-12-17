// 內容檔的型別裡「產生不出來」的部分：
// 1. 功能模組在執行中加在場景物件上的欄位（JSON 裡不會寫，所以不在 schema 裡）：用 module augmentation 接到
//    產生的 `SceneObject` 上，程式拿到的 `SceneObject` 就同時有兩邊的欄位。
// 2. 合併之後的 `Content`（`content.js` 的 `assembleContent` 回傳的那一份）：index ＋ 場景 ＋ 各 data 檔。
// 內容檔寫的欄位改 public/content/schema/ 再跑 `node scripts/content-types.mjs`（產生 types/content.d.ts）；這個檔手寫。
// 只給 tsc 看（`npm run check`），不會部署。
import type {
  AchievementsData, AudioData, Card, CausesData, ContentIndex, Credits, DefenseData, DevroomData, DragonData, EggsData,
  Event1208Data, FeatsData, FxData, LiesData, LobbyscanData, MakingData, MotionData, PlazaData, PrizesData, Scene,
  Source, TravelmapData,
  AnalyticsData,
} from './content';

declare module './content' {
  /** 執行中加上去的欄位。內容檔寫的欄位在 types/content.d.ts（由 schema 產生）。 */
  interface SceneObject {
    /** 這一刻不畫標籤（模組在 `objects` 掛鉤加） */
    hideLabel?: boolean;

    // ── 重播的物件（`features/replay/rules.js` 的 `createReplay` 複製一份再改） ──
    /** 有動作可以做（重播物件、因果台座） */
    act?: boolean;
    maxHp?: number;
    cleared?: boolean;
    done?: boolean;
    tested?: boolean;
    result?: 'win' | 'alive' | 'dead';
    searched?: number;
    scanned?: boolean;
    noCred?: boolean;
    busyUntil?: number;
    /** 寶箱從這一刻開始播打開的動畫 */
    hitAt?: number;

    // ── 功能模組在執行中加上去的欄位 ──
    /** 小玩具上次玩的時間、上一句（`actions.js` 的 `playToy`） */
    toyAt?: number;
    cycleAt?: number;
    /** 因果台座、門的圖（`features/causes.js`） */
    lit?: boolean;
    openSprite?: string;
    lockedSprite?: string;
    /** 防守蓋好了（`features/defense.js`） */
    built?: boolean;
    /** 彩蛋（`features/eggs.js`） */
    eggId?: string;
    hidden?: boolean;
    hint?: string;
    /** 小龍吃的謊言與真相（`lies.js`、`features/lies.js`） */
    snack?: string;
    snackKind?: 'truth' | 'lie';
    top?: number;
    /** 後台門、燈籠旁的石板（`features/devroom/rules/access.js`、`features/doors.js`） */
    devroomDoor?: boolean;
    devroomLantern?: boolean;
    /** 告示板原本的 x（`pins.follow` 移動前） */
    homeX?: number;
    /** 開發者小房間的謊言小生物（`features/devroom.js`） */
    lie?: string;
    def?: any;
    taps?: number;
    bubble?: { at: number, until: number, truth: string | null } | null;
    shakeUntil?: number;
    fleeAt?: number;
    fleeing?: boolean;
    phase?: number;
    /** 走路的目的地與停多久（謊言小生物、走來走去的小龍） */
    tx?: number;
    ty?: number;
    wait?: number;
    /** 開發者小房間走來走去的小龍（`features/devroom/rules/efina.js` 的 `efinaStart`） */
    efina?: boolean;
    mode?: 'walk' | 'idle' | 'sleep';
    right?: boolean;
    talking?: boolean;
  }
}

/**
 * 合併之後的內容：`index.json` 的全域設定 ＋ 場景 ＋ 各資料檔的頂層欄位。
 */
export interface Content extends Omit<ContentIndex, '$schema' | 'data' | 'rooms' | 'i18n' | 'credits'> {
  scenes: Record<string, Scene>;
  cards: Record<string, Card>;
  sources: Record<string, Source>;
  /** `content/shared/credits.json`（「關於」頁） */
  credits?: Credits;
  // ── 各功能模組資料檔的頂層欄位 ──
  analytics?: AnalyticsData['analytics'];
  emotes?: MotionData['emotes'];
  dragon?: DragonData['dragon'];
  audio?: AudioData['audio'];
  causes?: CausesData['causes'];
  defense?: DefenseData['defense'];
  achievements?: AchievementsData['achievements'];
  fx?: FxData['fx'];
  event1208?: Event1208Data['event1208'];
  making?: MakingData['making'];
  lies?: LiesData['lies'];
  prizes?: PrizesData['prizes'];
  lobbyscan?: LobbyscanData['lobbyscan'];
  motion?: MotionData['motion'];
  travelmap?: TravelmapData['travelmap'];
  plaza?: PlazaData['plaza'];
  eggs?: EggsData['eggs'];
  devroom?: DevroomData['devroom'];
  feats?: FeatsData['feats'];
}
