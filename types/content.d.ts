// 這個檔是產生的，不要手改：改 public/content/schema/ 的 JSON Schema，再跑 `node scripts/content-types.mjs`。
// 內容檔（public/content/）寫在 JSON 裡的欄位。執行中才加上去的欄位、合併之後的 Content 在 types/content-runtime.d.ts。
// 只給 tsc 看（`npm run check`），不會部署。

/**
 * 世界座標的一點 [x, y]。跟 `public/js/engine/geom.js` 的 `Vec` 一樣。
 *
 * @minItems 2
 * @maxItems 2
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "Vec".
 */
export type Vec = [number, number];
/**
 * 長方形 [左, 上, 寬, 高]。跟 `public/js/engine/geom.js` 的 `Rect` 一樣。
 *
 * @minItems 4
 * @maxItems 4
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "Rect".
 */
export type Rect = [number, number, number, number];
/**
 * 兩個數字：範圍 [最小, 最大]、大小 [寬, 高]、座標 [x, y] 之類。
 *
 * @minItems 2
 * @maxItems 2
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "Pair".
 */
export type Pair = [number, number];
/**
 * 一個字串，或再一層鍵。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "I18nNode".
 */
export type I18NNode =
  | string
  | {
      [k: string]: I18NNode;
    };

/**
 * 每一種內容檔對應的型別（`content/<檔>.json` → 型別）。
 */
export interface ContentFiles {
  index: ContentIndex;
  scene: Scene;
  credits: Credits;
  i18n: I18NNamespace;
  data: {
    achievements: AchievementsData;
    analytics: AnalyticsData;
    audio: AudioData;
    cards: CardsData;
    causes: CausesData;
    defense: DefenseData;
    devroom: DevroomData;
    dragon: DragonData;
    eggs: EggsData;
    event1208: Event1208Data;
    feats: FeatsData;
    fx: FxData;
    lies: LiesData;
    lobbyscan: LobbyscanData;
    making: MakingData;
    motion: MotionData;
    plaza: PlazaData;
    prizes: PrizesData;
    travelmap: TravelmapData;
  };
}
/**
 * `content/index.json`：世界設定、起點、章節順序，以及要載入的房間、資料檔及共用字典。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "ContentIndex".
 */
export interface ContentIndex {
  $schema?: string;
  version: number;
  world: WorldConfig;
  start: {
    scene: string;
    at: Vec;
  };
  player: {
    kind: string;
    hue: number;
  };
  ghost: {
    kind: string;
    alpha: number;
  };
  /**
   * 章節順序與每間房間的證據卡
   */
  flow: FlowEntry[];
  /**
   * 素材授權相對於 content/ 的路徑（不含 .json）
   */
  credits?: string;
  /**
   * 資料檔相對於 content/ 的路徑，照順序合併進 content
   */
  data: string[];
  /**
   * 房間 id，對應 rooms/<id>/scene.json 與雙語字典
   */
  rooms: string[];
  /**
   * 共用命名空間，對應 shared/i18n/<語言>/<命名空間>.json
   */
  i18n: string[];
}
/**
 * `index.json` 的 `world`。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "WorldConfig".
 */
export interface WorldConfig {
  w: number;
  h: number;
  /**
   * 走路速度（世界像素／秒）
   */
  speed: number;
  /**
   * 多近算「面對」可以調查
   */
  reach: number;
  /**
   * 點選中心多近算點到
   */
  tapRadius: number;
  /**
   * 點物件時走到離它多遠的地方停
   */
  standOff: number;
  spriteScale?: number;
  labelPx?: number;
  /**
   * 寬螢幕以外只畫多近的標籤（場景沒有 `labels` 時用這個）
   */
  labelRadius?: number;
}
/**
 * `index.json` 的 `flow`：章節順序與每間房間的證據卡。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "FlowEntry".
 */
export interface FlowEntry {
  room: string;
  chapter: string;
  cards: string[];
}
/**
 * 一個場景（`content/rooms/<id>/scene.json`）。功能模組自己的欄位寫在 `scene/<模組>.schema.json`，這裡逐欄引用；加新欄位要先寫進 schema，不然 `test/content/schema.test.js` 會報「未知欄位」。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "Scene".
 */
export interface Scene {
  $schema?: string;
  /**
   * i18n 鍵
   */
  name: string;
  /**
   * 背景圖（manifest key）
   */
  bg: string;
  /**
   * 可走範圍：一個或好幾個長方形
   */
  walk: Rect | Rect[];
  /**
   * 氣氛粒子（`fx.json` 的 `ambient`、`motion.json` 的 `ambient.types`）
   */
  ambient?: string;
  /**
   * 從背景圖本身挑像素做局部光效
   */
  bgFx?: BackgroundEffect[];
  entry?: Vec;
  objects: SceneObject[];
  replay?: ReplayDef;
  /**
   * 第一次走進來說的話（i18n 鍵）
   */
  enterLines?: string[];
  /**
   * 只畫靠近的標籤
   */
  labels?: {
    radius?: number;
    max?: number;
  };
}
/**
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "BackgroundEffect".
 */
export interface BackgroundEffect {
  kind: 'blink' | 'pulse' | 'flow';
  /**
   * 背景圖內的 [左、上、寬、高]，單位為原圖像素
   *
   * @minItems 4
   * @maxItems 4
   */
  rect: [number, number, number, number];
  select: BackgroundPixelSelection;
  /**
   * 加亮上限
   */
  alpha: number;
  /**
   * 週期，單位為毫秒
   */
  periodMs: number;
  /**
   * 相位偏移，以一個週期為 1，預設 0
   */
  phase?: number;
  flow?: BackgroundFlow;
}
/**
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "BackgroundPixelSelection".
 */
export interface BackgroundPixelSelection {
  /**
   * HSV 色相起訖角度；起點大於終點代表跨過 0 度
   *
   * @minItems 2
   * @maxItems 2
   */
  hue: [number, number];
  minSaturation: number;
  /**
   * HSV 明度的 RGB 最大通道門檻
   */
  minValue: number;
}
/**
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "BackgroundFlow".
 */
export interface BackgroundFlow {
  direction: 'up' | 'down' | 'left' | 'right';
  /**
   * 三段光帶中每一段的寬度，單位為原圖像素
   */
  span: number;
}
/**
 * 場景裡的一件物件（內容檔寫的欄位）。常用欄位見 DEVELOPMENT.md 的「改內容」；執行中才加上去的欄位寫在 `types/content-runtime.d.ts`。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "SceneObject".
 */
export interface SceneObject {
  id: string;
  /**
   * manifest key；`none` 表示不畫圖（門墊、出口）
   */
  sprite?: string;
  x: number;
  y: number;
  /**
   * i18n 鍵
   */
  label?: string;
  /**
   * 畫面上不畫標籤、只在下方動作列顯示的名字（i18n 鍵）
   */
  focusLabel?: string;
  /**
   * 調查時說的話（i18n 鍵）
   */
  lines?: string[];
  /**
   * 調查後拿到的證據卡 id
   */
  card?: string;
  /**
   * i18n 鍵
   */
  speaker?: string;
  portrait?: string | null;
  /**
   * 動作列的動詞：`enter`、`talk`；沒寫是調查
   */
  verb?: string;
  door?: Door;
  solid?: boolean;
  foot?: Pair;
  hitRect?: Rect;
  labelOffset?: Vec;
  /**
   * 鏡頭內常駐顯示標籤，不受距離或數量限制
   */
  labelAlways?: boolean;
  /**
   * 主線的東西：標籤畫在角色之上
   */
  labelOnTop?: boolean;
  /**
   * 門墊／出口的畫法
   */
  mark?: 'exit' | 'mat';
  /**
   * 門墊的圖（manifest key）
   */
  markSprite?: string;
  /**
   * 出口箭頭的方向
   */
  dir?: 'up' | 'down' | 'left' | 'right';
  alpha?: number;
  gray?: boolean;
  tint?: string;
  /**
   * 調查時照順序說 `lines`
   */
  cycle?: boolean;
  /**
   * 紀錄碎片：調查開始重播
   */
  fragment?: boolean;
  /**
   * 小龍才找得到的線索
   */
  dragon?: boolean;
  toy?: Toy;
  /**
   * 調查時打開哪一份紀錄（目前只有 `event1208`）
   */
  record?: string;
  /**
   * 廣場的紀念碑（`monument`）
   */
  plaza?: string;
  /**
   * 零信任的三個原則（`plaza.json` 的 `pillars[].id`）
   */
  zt?: string;
  /**
   * 防守措施（`defense.json` 的 `measures`）
   */
  measure?: string;
  /**
   * 沒蓋完的牆（`defense.json` 的 `walls[].id`）
   */
  unfinished?: string;
  /**
   * 再玩一次的開關
   */
  rerun?: boolean;
  /**
   * 影響告示：`big` 數字、`list` 官方沒公布的
   */
  impact?: 'big' | 'list';
  /**
   * 第幾個原因的台座（`causes.json` 的 `list[].n`）
   */
  pedestal?: number;
  hl?: Highlight;
  prop?: Prop;
  pins?: Pins;
  /**
   * 打開 `devroom.json` 的哪個展示（`exhibits[].id`）
   */
  exhibit?: string;
  /**
   * 打開 `devroom.json` 的哪個額外展示（`extras[].id`）
   */
  extra?: string;
  /**
   * 小龍的角落（`devroom.json` 的 `corner[].id`）
   */
  corner?: string;
  /**
   * 動畫小品的圖（manifest key）
   */
  cut?: string;
  /**
   * 街機點唱機：打開 `devroom.json` 的 `jukebox`
   */
  jukebox?: boolean;
  /**
   * 統計螢幕：打開即時統計看板（讀 Simple Analytics 的公開統計）
   */
  stats?: boolean;
  zone?: Rect;
  glow?: Vec;
  /**
   * 重播的目標物件
   */
  target?: boolean;
  node?: boolean;
  net?: boolean;
  immune?: boolean;
  hp?: number;
  /**
   * 清掉之後的標籤（i18n 鍵）
   */
  clearedLabel?: string;
  /**
   * 清掉之後的圖（manifest key）
   */
  clearedSprite?: string;
}
/**
 * 物件的 `door`：往別的場景的門。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "Door".
 */
export interface Door {
  /**
   * 目的場景 id
   */
  to: string;
  at?: Vec;
  /**
   * 這間房間解完才開
   */
  requires?: string;
  /**
   * 下一版才做的門，一律鎖著
   */
  soon?: boolean;
}
/**
 * 小玩具：調查時播表情、動畫、特效，可能抽獎品或戴帽子。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "Toy".
 */
export interface Toy {
  /**
   * 表情（`motion.json` 的 `emotes.order`）
   */
  emote?: string;
  anim?: string;
  fx?: string;
  /**
   * `prizes.json` 的獎品池
   */
  prize?: string;
  /**
   * 第幾句算贏
   */
  win?: number[];
  jackpot?: number[] | number;
  hat?:
    | string
    | {
        sprite: string;
        sink?: number;
      };
  /**
   * 拿到的道具（`features/stalls.js`）
   */
  item?: string;
  /**
   * 收集冊的種類（扭蛋、抽籤改用獎池之前的寫法，舊存檔用）
   */
  collect?: string;
  /**
   * `cycle`：照順序說；預設隨機
   */
  order?: string;
}
/**
 * 背景裡畫好的東西，走近時亮起來。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "Highlight".
 */
export interface Highlight {
  rect: Rect;
  /**
   * `edge`：描邊；`glow`：整塊發亮
   */
  mode: 'edge' | 'glow';
}
/**
 * 小房間擺的實體物件。`at` 是圖的腳底。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "Prop".
 */
export interface Prop {
  /**
   * manifest key
   */
  sprite: string;
  at: Vec;
  /**
   * 打開時換的圖（衣櫃）
   */
  open?: string;
}
/**
 * 告示板的點選框跟著玩家左右移動。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "Pins".
 */
export interface Pins {
  x: Pair;
  y: number;
  near: number;
  follow: Pair;
}
/**
 * 場景的重播設定。`objects` 是重播時換上的物件（`createReplay` 複製一份再改）。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "ReplayDef".
 */
export interface ReplayDef {
  /**
   * 玩法
   */
  kind: 'hp' | 'lottery' | 'search' | 'scan' | 'reach' | 'octo' | 'download';
  /**
   * i18n 鍵
   */
  title: string;
  /**
   * i18n 鍵
   */
  goal: string;
  /**
   * 第二階段的目標（i18n 鍵，`octo`）
   */
  goal2?: string;
  /**
   * 等待時的目標（i18n 鍵，`octo`）
   */
  goalWait?: string;
  spawn: Vec;
  /**
   * 過關後說的話（i18n 鍵）
   */
  outro: string[];
  objects: SceneObject[];
  /**
   * 秒
   */
  timeLimit?: number;
  seconds?: number;
  shuffle?: boolean;
  clicks?: number;
  cooldownMs?: number;
  regionCooldownMs?: number;
  toastGapMs?: number;
  hintAfter?: number;
  hintAfterMs?: number;
  /**
   * i18n 鍵
   */
  hintToast?: string;
  /**
   * i18n 鍵
   */
  connectToast?: string;
  /**
   * i18n 鍵
   */
  unlockToast?: string;
  /**
   * i18n 鍵
   */
  edgeNote?: string;
  filter?: boolean;
  gate?: number;
  total?: number;
  counts?: number[];
  nodeAfterWaves?: number;
  onCaught?: 'respawn' | 'lose';
  adminAt?: Vec;
  aliveAt?: Pair;
  winAt?: Pair;
  readStep?: Pair;
  zone?: Rect;
  /**
   * 掃描區
   */
  zones?: {
    id: string;
    rect: Rect;
  }[];
  waves?: {
    at: number;
    delay: number;
    /**
     * 幾個掃描區，或 `all`
     */
    zones: number | 'all';
    /**
     * i18n 鍵
     */
    banner?: string;
  }[];
  sensors?: Vec[];
  /**
   * 偵測器不亮（沒有程式讀，測試用來確認「太容易」的設計）
   */
  sensorsOff?: boolean;
  sensorLook?: {
    radius: number;
    /**
     * i18n 鍵
     */
    float: string;
  };
  milestones?: {
    at: number;
    /**
     * i18n 鍵
     */
    toast: string;
  }[];
  reveal?: {
    /**
     * i18n 鍵
     */
    label: string;
    /**
     * i18n 鍵
     */
    toast: string;
  }[];
  /**
   * 搜尋時物件上的小標（i18n 鍵）
   */
  tags?: {
    netNo: string;
    netYes: string;
    noCred: string;
  };
  /**
   * 浮字（i18n 鍵）
   */
  floats?: {
    again?: string;
    alive?: string;
    busy?: string;
    caught?: string;
    dead?: string;
    done?: string;
    immune?: string;
    locked?: string;
    needs?: string;
    net?: string;
    noCred?: string;
    noexec?: string;
    reads?: string[];
    still?: string;
    useless?: string;
    wait?: string;
  };
}
/**
 * `content/shared/credits.json`：素材的作者與授權（「關於」頁）。`license` 是 `licenses` 的鍵。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "Credits".
 */
export interface Credits {
  $schema?: string;
  version: number;
  /**
   * 遊戲原始碼的網址（「關於」與標題畫面底部的連結）。空字串或不寫就不顯示連結
   */
  sourceUrl?: string;
  feedback?: {
    forms: {
      'zh-TW': string;
      en: string;
    };
    closesAt: string;
  };
  licenses: {
    [k: string]: {
      name: string;
      url: string;
    };
  };
  items: {
    id: string;
    kind: 'music' | 'sfx' | 'font';
    file: string;
    alternateFiles?: string[];
    /**
     * 作品名；有翻譯就寫兩種語言
     */
    title: string | Localized;
    author: string;
    url: string;
    /**
     * `licenses` 的鍵
     */
    license: string;
    modified: boolean;
    /**
     * 改了什麼（CC BY 要寫）；沒改是 null
     */
    changes: Localized | null;
    collection?: string;
    licenseFile?: string;
    copyright?: string;
    note?: Localized;
  }[];
}
/**
 * 直接寫兩種語言的字（不走 i18n 鍵的地方，例如素材授權）。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "Localized".
 */
export interface Localized {
  'zh-TW': string;
  en: string;
}
/**
 * 房間及共用字典：值是字串，或再一層物件（鍵名用「.」接起來，例如 `scene.cache.name`）。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "I18nNamespace".
 */
export interface I18NNamespace {
  $schema?: string;
  [k: string]: I18NNode | string | undefined;
}
/**
 * `shared/data/achievements.json`：成就清單（`features/achievements.js`）。`title`／`body` 是 i18n 鍵，`icon` 是 `css/achicons.css` 的圖示名。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "AchievementsData".
 */
export interface AchievementsData {
  $schema?: string;
  achievements: {
    id: string;
    title: string;
    body: string;
    icon: string;
    tier?: string;
    platinum?: boolean;
    room?: string;
    dragon?: boolean;
    progress?: string;
    /**
     * 鎖定時提示這個成就在每輪遊戲只有一次機會。
     */
    once?: boolean;
  }[];
}
/**
 * 匿名遊玩事件的欄位白名單、設定選項與數值級距。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "AnalyticsData".
 */
export interface AnalyticsData {
  $schema?: string;
  analytics: {
    events: {
      /**
       * This interface was referenced by `undefined`'s JSON-Schema definition
       * via the `patternProperty` "^[a-z][a-z0-9_]*$".
       */
      [k: string]: {
        /**
         * This interface was referenced by `undefined`'s JSON-Schema definition
         * via the `patternProperty` "^[a-z][a-z0-9_]*$".
         */
        [k: string]: string | [string, ...string[]];
      };
    };
    settings: {
      /**
       * @minItems 1
       *
       * This interface was referenced by `undefined`'s JSON-Schema definition
       * via the `patternProperty` "^[a-z][a-z0-9_]*$".
       */
      [k: string]: [string | boolean, ...(string | boolean)[]];
    };
    pageLimits: {
      /**
       * This interface was referenced by `undefined`'s JSON-Schema definition
       * via the `patternProperty` "^[a-z][a-z0-9_]*$".
       */
      [k: string]: number;
    };
    buckets: {
      /**
       * @minItems 1
       *
       * This interface was referenced by `undefined`'s JSON-Schema definition
       * via the `patternProperty` "^[a-z][a-z0-9_]*$".
       */
      [k: string]: [[number, string], ...[number, string][]];
    };
    /**
     * @minItems 2
     */
    collectionBuckets: [[number, string], [number, string], ...[number, string][]];
    unmeasured: string;
    fpsSampleMs: number;
  };
}
/**
 * `shared/data/audio.json`：背景音樂與音效（`features/music.js`、`audio.js`）。`tracks`、`sfx` 是名稱 → 檔案網址，`scenes`、`replay` 是場景 id → 曲名。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "AudioData".
 */
export interface AudioData {
  $schema?: string;
  audio: {
    volume: number;
    sfxVolume: number;
    fadeMs: number;
    title: string;
    tracks: {
      /**
       * 單一網址或依優先順序列出的格式網址。Ogg Opus 放在 MP3 備援之前。
       */
      [k: string]: string | [string, ...string[]];
    };
    /**
     * 已製作好無縫循環的曲名（tracks 的鍵）。保留完整取樣，不剪靜音也不平滑接點。
     */
    fullLoopTracks?: string[];
    scenes: {
      [k: string]: string;
    };
    replay: {
      [k: string]: string;
    };
    sfx: {
      /**
       * 單一網址或依優先順序列出的格式網址。Ogg Opus 放在 MP3 備援之前。
       */
      [k: string]: string | [string, ...string[]];
    };
    /**
     * 開場、過場用的一次性音樂片段（`features/intro.js`、`features/travelmap.js`）：名稱 → 檔案網址。整段照原樣播、不剪靜音（循環段要無縫）。走音樂的音量。
     */
    cues?: {
      /**
       * 單一網址或依優先順序列出的格式網址。Ogg Opus 放在 MP3 備援之前。
       */
      [k: string]: string | [string, ...string[]];
    };
  };
}
/**
 * `shared/data/cards.json`：各房間的證據卡與出處。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "CardsData".
 */
export interface CardsData {
  $schema?: string;
  /**
   * 證據卡 id → 證據卡
   */
  cards: {
    [k: string]: Card;
  };
  /**
   * 出處 id → 出處
   */
  sources: {
    [k: string]: Source;
  };
}
/**
 * 證據卡。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "Card".
 */
export interface Card {
  /**
   * i18n 鍵
   */
  title: string;
  /**
   * i18n 鍵
   */
  body: string;
  /**
   * `sources` 的 id
   */
  sources: string[];
}
/**
 * 證據卡的出處。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "Source".
 */
export interface Source {
  /**
   * i18n 鍵
   */
  name: string;
  url: string;
  /**
   * Wayback Machine 的備份
   */
  archive?: string;
  /**
   * 英文版的網址（沒有就用中文版的）
   */
  en?: {
    url?: string;
    archive?: string;
  };
}
/**
 * `rooms/causes/causes.json`：事故原因的台座（`features/causes.js`）。`causes.cards` 是證據卡 id → 跟哪幾個原因有關（`list[].n`）。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "CausesData".
 */
export interface CausesData {
  $schema?: string;
  causes: {
    list: {
      n: number;
      id: string;
      avoidable: boolean;
    }[];
    cards: {
      [k: string]: number[];
    };
  };
}
/**
 * `rooms/defend/defense.json`：換你防守（`features/defense.js`）。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "DefenseData".
 */
export interface DefenseData {
  $schema?: string;
  defense: {
    limit: number;
    measures: string[];
    best: string[];
    steps: {
      n: number;
      effects: {
        [k: string]: string;
      };
      at: Pair;
    }[];
    lanes: {
      id: string;
      steps: number[];
      path: (Pair | string)[];
    }[];
    walls: {
      id: string;
      start: number;
      total: number;
    }[];
    brick: number;
  };
}
/**
 * `rooms/devroom/devroom.json`：開發者小房間的展示、筆記、時間軸、謊言小生物、木箱（`features/devroom.js`、`devroom.js`）。字都是 i18n 鍵（`devroom` 命名空間）。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "DevroomData".
 */
export interface DevroomData {
  $schema?: string;
  devroom: {
    version: number;
    assetBase: string;
    unlock: {
      achievement: string;
    };
    /**
     * 圖名 → 檔案（`assetBase` 底下）與大小
     */
    images: {
      [k: string]: {
        file: string;
        size: Pair;
      };
    };
    /**
     * 展示（畫架、污漬、告示板…）：場景物件的 `exhibit` 指到這裡的 `id`
     */
    exhibits: {
      id: string;
      kind: string;
      panel: string;
      flag: string;
      name: string;
      intro: string;
      sets: DevroomSet[];
      spot?: string;
      anim?: string;
      footer?: string;
      back?: {
        sprites: string[];
        title: string;
        caption: string;
        quote: string;
        date: string;
        time: string;
        source: string;
      };
      rejects?: string;
      peek?: string;
      timeline?: string;
      making?: string;
      papers?: string;
      empty?: string;
      dragonLine?: string;
    }[];
    /**
     * 引用的對話 id → 內容
     */
    quotes: {
      [k: string]: {
        date: string;
        text: string;
        by: string;
        lang: string;
        source: string;
      };
    };
    spot: {
      set: string;
      before: string;
      after: string;
      size: Pair;
      title: string;
      prompt: string;
      miss: string;
      done: string;
      spots: {
        id: string;
        rect: Rect;
        center: Pair;
        label: string;
      }[];
      neutral: Rect[];
    };
    rejects: {
      id: string;
      img: string | null;
      walk: string | null;
      frames: number;
      date: string;
      source: string;
      name: string;
      reason: string;
      peek: boolean;
      line?: string;
      imgs?: string[];
      quote?: string;
      cut?: string;
    }[];
    papers: {
      id: string;
      kind: string;
      date: string;
      source: string;
      text: string;
      quote?: string;
      img?: string;
    }[];
    timeline: {
      id: string;
      at: string;
      showTime: boolean;
      milestone: string;
      title: string;
      body: string;
      quote: null | string;
      source: string;
      exhibit: string | null;
    }[];
    boardSegments: {
      id: string;
      phase: string;
      labelKey: string;
      start: string;
      end: null;
    }[];
    making: {
      showCost: boolean;
      costNote: string;
      revisions: {
        date: string;
        time: string;
        hours: string | null;
        humanHours: null | string;
        tasks: number | null;
        commits: number;
      }[];
      revTitle: string;
      revLast: string;
    };
    achievements: {
      id: string;
      title: string;
      body: string;
      rule: {
        type: string;
        flags?: string[];
        exhibit?: string;
        set?: string;
        flag?: string;
      };
    }[];
    /**
     * 小龍的角落：場景物件的 `corner` 指到這裡的 `id`
     */
    corner: {
      id: string;
      kind: string;
      panel: string;
      flag: string;
      name: string;
      intro: string;
      dragonLine: string;
      nap?: {
        seconds: number;
        achievement: string;
        wake: string;
        zz: string;
      };
    }[];
    lies: {
      label: string;
      eat: string;
      achievement: string;
      items: {
        id: string;
        sprite: string;
        lie: string;
        truth: string;
        vars: {
          [k: string]:
            | string[]
            | {
                path: string[];
                add: number;
              };
        };
      }[];
      sob: string;
    };
    crate: {
      pool: string[];
      cut: string[];
      notes: string[];
      achievement: string;
    };
    /**
     * 額外展示（素描本、書架、藍圖、衣櫃）：場景物件的 `extra` 指到這裡的 `id`
     */
    extras: {
      id: string;
      kind: string;
      panel: string;
      flag: string;
      name: string;
      intro: string;
      footer?: string;
      sets?: DevroomSet[];
      caption?: string;
      note?: string;
      dirs?: string[];
      dirNames?: string[];
      run?: string;
      runFrames?: number;
      date?: string;
      source?: string;
      turn?: string;
      running?: string;
      hats?: string;
      hatsTitle?: string;
      dragonLine?: string;
      plainLine?: string;
      wear?: string;
      unwear?: string;
      worn?: string;
      unworn?: string;
      achievement?: string;
    }[];
    jukebox?: DevroomJukebox;
    efina: {
      label: string;
      murmurs: string[];
      talk: string[];
      /**
       * 收藏家解開後，每次進房間第一次說話先說的那句（字典鍵）
       */
      complete?: string;
      sleep: string;
      nestSleeping: string;
    };
  };
}
/**
 * 一組頁（展示的分頁）。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "DevroomSet".
 */
export interface DevroomSet {
  id: string;
  label: null | string;
  pages: DevroomPage[];
  book?: string;
}
/**
 * 展示裡的一頁（圖、日期、說明、出處）。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "DevroomPage".
 */
export interface DevroomPage {
  id: string;
  img: string | null;
  date: string;
  time: null | string;
  tag: string;
  caption: string;
  source: string;
  quote?: string;
  spot?: boolean;
  note?: string;
  more?: string;
  dragon?: string;
}
/**
 * 街機點唱機：落選的自製音樂、被換掉的舊音效，點了播、再點停。不算進「幕後花絮」與落選名冊。
 */
export interface DevroomJukebox {
  name: string;
  intro: string;
  footer: string;
  groups: {
    id: string;
    title: string;
    /**
     * 最後選了哪版、為什麼
     */
    verdict: string;
    tracks: {
      id: string;
      /**
       * `chosen` 遊戲裡用的；`reject` 落選的候選；`old` 換掉的舊音效
       */
      status: 'chosen' | 'reject' | 'old';
      name: string;
      /**
       * 一句講它的特色
       */
      note: string;
      /**
       * 依序播的段落；有 `loopMs` 的段落循環播這麼久再接下一段（過場的循環段＋抵達）
       *
       * @minItems 1
       */
      parts: [
        {
          /**
           * 單一網址或依優先順序列出的格式網址。Ogg Opus 放在 MP3 備援之前。
           */
          file: string | [string, ...string[]];
          loopMs?: number;
        },
        ...{
          /**
           * 單一網址或依優先順序列出的格式網址。Ogg Opus 放在 MP3 備援之前。
           */
          file: string | [string, ...string[]];
          loopMs?: number;
        }[]
      ];
    }[];
  }[];
}
/**
 * `shared/data/dragon.json`：暱稱觸發的小龍（`features/dragon.js`）。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "DragonData".
 */
export interface DragonData {
  $schema?: string;
  dragon: {
    kind: string;
    card: {
      title: string;
      body: string;
    };
    murmurs: string[];
    murmurEveryMs: number;
    murmurMs: number;
    sniff: string;
    sniffRadius: number;
  };
}
/**
 * `shared/data/eggs.json`：彩蛋（`features/eggs.js`）。`list` 是每個彩蛋的位置，`items` 是集到幾個換到的帽子。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "EggsData".
 */
export interface EggsData {
  $schema?: string;
  eggs: {
    total: number;
    dayKinds: number;
    titleAt: number;
    achievement: string;
    achievementAll: string;
    spot: string;
    twinkle: string;
    hintEveryMs: number;
    reducedHintPx: number;
    runner: {
      id: string;
      sprite: string;
      everyMs: number;
      speed: number;
      tapRadius: number;
      touch: number;
      graceMs: number;
      clearPx: number;
    };
    toys: {
      [k: string]: {
        sprite: string;
        ms: number;
        sink: number;
      };
    };
    scenes: string[];
    list: {
      id: string;
      scene?: string;
      x?: number;
      y?: number;
      toy?: string;
      hint?: string;
      ref?: string;
      group?: string;
      runner?: boolean;
      flag?: string;
      title?: string;
      body?: string;
    }[];
    items: {
      id: string;
      sprite: string;
      at: number;
      scene?: string;
      /**
       * 舉在頭上時往下沉幾 px（features/eggs.js 的 drawOptions；沒寫是 -1）
       */
      sink?: number;
    }[];
  };
}
/**
 * `rooms/plaza/event1208.json`：12/8 活動的統計（`features/event1208.js`）。只放統計數字與匿名排名，不放個別資料。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "Event1208Data".
 */
export interface Event1208Data {
  $schema?: string;
  event1208: {
    date: string;
    start: string;
    end: string;
    minutes: number;
    travelers: number;
    records: number;
    host: {
      records: number;
      eggs: number;
      cards: number;
    };
    taps: number;
    cards: number;
    eggsFound: number;
    eggKinds: number;
    flags: number;
    built: string[];
    walls: {
      id: string;
      hp: number;
      max: number;
      built: boolean;
    }[];
    eggBins: {
      size: number;
      counts: number[];
    };
    zeroEggs: number;
    top: {
      rank: number;
      no: number;
      kind: string;
      eggs: number;
    }[];
    topTied: number;
    kinds: {
      kind: string;
      n: number;
    }[];
    eggs: {
      id: string;
      n: number;
    }[];
    scenes: {
      id: string;
      eggs: number;
      finds: number;
    }[];
    objects: {
      id: string;
      scene: string;
      n: number;
      measure?: string;
    }[];
    photo: {
      w: number;
      h: number;
      files: {
        [k: string]: string;
      };
    };
  };
}
/**
 * `shared/data/feats.json`：挑戰成就的規則（`features/feats.js`）。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "FeatsData".
 */
export interface FeatsData {
  $schema?: string;
  feats: {
    countdown: {
      [k: string]: number;
    };
    homework: {
      scene: string;
      objects: string[];
    };
    collect: {
      [k: string]: {
        prize: string;
      };
    };
    eggs: {
      [k: string]: string[];
    };
    cards: {
      [k: string]: {
        card: string;
        egg: string;
      };
    };
    toys: {
      [k: string]: {
        scene: string;
        object: string;
        line: number;
        egg?: string;
      };
    };
    sensorRadius: number;
    octoberRooms: string[];
    plazaStalls: string[];
  };
}
/**
 * `shared/data/fx.json`：粒子與特效（`features/fx.js`、`fx-engine.js`、`fx-level.js`）。`ambient` 是場景 `ambient` 名稱 → 粒子層，`steps` 是地面種類 → 腳步揚塵。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "FxData".
 */
export interface FxData {
  $schema?: string;
  fx: {
    levels: {
      [k: string]: {
        ambient: number;
        burst: number;
        glow: boolean;
        trail: number;
        react: boolean;
        screen: number;
      };
    };
    auto: {
      warmupMs: number;
      windowMs: number;
      minSamples: number;
      slowMs: number;
      fastMs: number;
      strikes: number;
      ignoreMs: number;
    };
    maxBursts: number;
    react: {
      bodyUp: number;
      fleeR: number;
      fleeK: number;
      fleeIdle: number;
      wakeR: number;
      wakeK: number;
      wakeLift: number;
      wakeCurl: number;
      gatherR: number;
      gatherRing: number;
      gatherK: number;
      gatherSwirl: number;
      gatherMs: number;
      curiousAfterMs: number;
      curiousR: number;
      curiousRing: number;
      curiousK: number;
      damp: number;
      home: number;
      maxOffset: number;
      maxSpeed: number;
    };
    ambient: {
      [k: string]: {
        kind: string;
        shape?: string;
        n: number;
        size?: Pair;
        alpha?: number;
        colors: string[];
        ms?: Pair;
        over: boolean;
        speed?: number;
        twinkle?: number;
        wake?: number;
        sway?: number;
        glow?: number;
        add?: boolean;
        rise?: number;
        band?: Pair;
        flee?: number;
        trail?: number;
        drift?: number;
        land?: Pair;
        splash?: number;
        flat?: number;
        home?: number;
        blink?: boolean;
        curious?: boolean;
        on?: number;
        drops?: number;
        shadow?: string;
        rays?: number;
        every?: Pair;
      }[];
    };
    steps: {
      [k: string]: {
        n: number;
        colors: string[];
        size: Pair;
        speed: number;
        up: number;
        g: number;
        life: Pair;
        alpha: number;
        shape?: string;
        ripple?: string;
      };
    };
    shadows: {
      [k: string]: string;
    };
    colors: {
      [k: string]: string;
    };
    confetti: string[];
  };
}
/**
 * `shared/data/lies.json`：小龍吃的謊言與真相（`features/lies.js`、`lies.js`）。`source` 是查證出處的備註，不會顯示。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "LiesData".
 */
export interface LiesData {
  $schema?: string;
  lies: {
    achievement: string;
    nearPx: number;
    sweet: string[];
    bitter: string[];
    clueLines: {
      [k: string]: string;
    };
    items: {
      id: string;
      kind: string;
      scene: string;
      x: number;
      y: number;
      sprite: string;
      source: string;
    }[];
  };
}
/**
 * `rooms/lobby/lobbyscan.json`：大廳的掃描區（`features/lobbyscan.js`）。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "LobbyscanData".
 */
export interface LobbyscanData {
  $schema?: string;
  lobbyscan: {
    scene: string;
    rect: Rect;
    countMs: number;
    flashMs: number;
  };
}
/**
 * `rooms/devroom/making.json`：製作紀錄的統計（`features/devroom/devroom-making.js`）。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "MakingData".
 */
export interface MakingData {
  $schema?: string;
  making: {
    version: number;
    updated: string;
    timezone: string;
    calendar: {
      start: string;
      end: string;
      days: number;
      activeDays: number;
    };
    time: {
      activeHours: number;
      agentHours: number;
      gapMinutes: number;
      /**
       * 製作者投入（試玩、指揮、決策）的推算時數：主要對話裡製作者訊息的間隔 ≤ gapHours 算連續，頭尾各加 readMinutes 分鐘閱讀時間；每階段另含沒有對話紀錄的線下時數。不放時段與日期
       */
      maker?: {
        estimated: boolean;
        gapHours: number;
        readMinutes: number;
        /**
         * 各階段 hours 相加
         */
        totalHours: number;
        phases: {
          id: string;
          /**
           * 這個階段的製作者投入（已含 offlineHours）
           */
          hours: number;
          /**
           * 其中線下（沒有對話紀錄）的時數
           */
          offlineHours: number;
        }[];
      };
      /**
       * 公開版（單人）的時間：Agent 時數＋製作者投入＝合計
       */
      public: {
        agentHours: number;
        makerHours?: number;
        totalHours?: number;
        makerEstimated?: boolean;
      };
    };
    claude: {
      input: number;
      output: number;
      cacheWrite: number;
      cacheRead: number;
      total: number;
      costUsd: number;
      byModel: {
        model: string;
        agent: string;
        labelKey: string;
        input: number;
        output: number;
        cacheWrite: number;
        cacheRead: number;
        total: number;
        costUsd: number;
      }[];
    };
    tokensAllAgents: number;
    otherAgents: {
      id: string;
      labelKey: string;
      sessions: number;
      total: number;
      input: number;
      output: number;
      cacheRead: number;
      costUsd: number;
      models: string[];
    }[];
    costUsd: {
      claude: number;
      codex: number;
      gemini: number;
      all: number;
      pixellab: number;
      actual: string[];
      allWithArt: number;
    };
    pricing: {
      checked: string;
      currency: string;
      noteKey: string;
      sources: {
        [k: string]: string;
      };
    };
    counts: {
      sessions: number;
      subagents: number;
      workers: number;
      commits: number;
      /**
       * PixelLab 帳號查到的生成次數（含試用額度）；不是對話裡呼叫工具的次數，一次呼叫可能用掉好幾次生成
       */
      pixellabGenerations: number;
      /**
       * 上面那個數字裡，試用額度用掉的次數
       */
      pixellabTrial: number;
      /**
       * 查帳號用量的日期（YYYY-MM-DD）
       */
      pixellabChecked: string;
    };
    phases: {
      id: string;
      labelKey: string;
      start: string;
      end: string;
      days: number;
      activeHours: number;
      agentHours: number;
      claude: {
        input: number;
        output: number;
        cacheWrite: number;
        cacheRead: number;
        total: number;
        costUsd: number;
      };
      byModel: {
        model: string;
        agent: string;
        labelKey: string;
        input: number;
        output: number;
        cacheWrite: number;
        cacheRead: number;
        total: number;
        costUsd: number;
      }[];
      tokensAllAgents: number;
      costUsdAllAgents: number;
      workers: number;
      commits: number | null;
    }[];
    milestones: {
      id: string;
      phase: string;
      labelKey: string;
      start: string;
      end: string;
      activeHours: number;
      agentHours: number;
      commits: number | null;
      claude: {
        input: number;
        output: number;
        cacheWrite: number;
        cacheRead: number;
        total: number;
        costUsd: number;
      };
      tokensAllAgents: number;
      costUsdAllAgents: number;
    }[];
    notesKey: string;
  };
}
/**
 * `shared/data/motion.json`：角色動作（`motion.js`）、表情（`emotes`）與舊版的氣氛粒子設定（`ambient.types`，`fx.json` 沒有的才用）。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "MotionData".
 */
export interface MotionData {
  $schema?: string;
  motion: {
    faces: string;
    hopPx: number;
    stepPx: number;
    squash: number;
    breathe: number;
    breatheMs: number;
    idleActMs: Pair;
    lungePx: number;
    lungeMs: number;
    jumpPx: number;
    jumpMs: number;
    shakeMs: number;
    dropPx: number;
    dropMs: number;
    maxParticles: number;
    ambient: {
      phoneDraws: number;
      types: {
        [k: string]: {
          kind: string;
          n: number;
          phone: number;
          size: Pair;
          alpha: number;
          colors: string[];
          ms: Pair;
          over: boolean;
          sway?: number;
          glow?: number;
          rise?: number;
          band?: Pair;
          trail?: number;
          drift?: number;
          flat?: number;
          on?: number;
        }[];
      };
    };
  };
  emotes: {
    order: string[];
    showMs: number;
  };
}
/**
 * `rooms/plaza/plaza.json`：祭典廣場（`features/plaza.js`）：紀念碑、零信任的三根柱子、參考資料與音樂出處。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "PlazaData".
 */
export interface PlazaData {
  $schema?: string;
  plaza: {
    travelers: number;
    stoneStart: number;
    stoneGoal: number;
    /**
     * 點到第幾下（鍵）時，提示條說哪一句（值是字典鍵）
     */
    stoneMarks?: {
      [k: string]: string;
    };
    fastMinutes: number;
    lantern: {
      month: number;
      day: number;
      hour: number;
      minute: number;
    };
    combos: number;
    pillars: {
      id: string;
      object: string;
      color: string;
      measures: string[];
      cards: string[];
    }[];
    measures: string[];
    refs: {
      name: string;
      url: string;
      archive: string;
    }[];
    music: {
      name: string;
      license: string;
      url: string;
    }[];
  };
}
/**
 * `shared/data/prizes.json`：獎品池（`prizes.js`、`features/stalls.js`）。鍵是獎池名稱（場景物件 `toy.prize` 引用），`legacy` 是舊存檔的換算。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "PrizesData".
 */
export interface PrizesData {
  $schema?: string;
  prizes: {
    [k: string]: {
      items: {
        id: string;
        sprite?: string;
        weight: number;
        quip?: boolean;
        jackpot?: boolean;
        legacy?: number;
      }[];
      legacy?: string;
    };
  };
}
/**
 * `shared/data/travelmap.json`：走地圖過場（`features/travelmap.js`、`travelmap.js`）。`lines` 是場景 id → 過場時說的話（i18n 鍵）。
 *
 * This interface was referenced by `ContentFiles`'s JSON-Schema
 * via the `definition` "TravelmapData".
 */
export interface TravelmapData {
  $schema?: string;
  travelmap: {
    farHops: number;
    minorFirst: string;
    skipGuardMs: number;
    pulseMs: number;
    extraStations?: {
      [k: string]: string;
    };
    full: {
      fadeMs: number;
      walkFrom: number;
      walkMs: number;
      hopMs: number;
      maxWalkMs: number;
      holdMs: number;
    };
    quick: {
      fadeMs: number;
      walkFrom: number;
      walkMs: number;
      hopMs: number;
      maxWalkMs: number;
      holdMs: number;
    };
    still: {
      fadeMs: number;
      fullMs: number;
      quickMs: number;
    };
    lines: {
      [k: string]: string;
    };
    notes: {
      [k: string]: {
        text: string;
        card: string;
      };
    };
  };
}
