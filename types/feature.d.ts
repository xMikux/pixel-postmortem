// 功能模組（public/js/game/features/<id>.js）的介面：每個掛鉤的參數與回傳值。
// 呼叫方式（emit／claim／pipe／takeover）在 `registry.js` 的 HOOKS，時機寫在下面 Hooks 每個掛鉤的說明。
// 只給 tsc 看（`npm run check`），不會部署。
import type { Ctx } from './ctx';
import type { AchievementsData, SceneObject, Vec } from './content';
import type { DrawView, Sheet } from './ui';
import type { SaveData } from '../public/js/game/save.js';

/** `onEnterScene` 的資訊。 */
export interface EnterSceneInfo {
  sceneId: string;
  /** 從哪個場景來（進遊戲、重播開始／結束時跟 sceneId 一樣） */
  from: string;
  replaying: boolean;
  reason: 'start' | 'travel' | 'replay-start' | 'replay-end';
}

/** `onLeaveScene` 的資訊。 */
export interface LeaveSceneInfo {
  sceneId: string;
  to: string;
}

export interface EnterDialogue {
  /** 場景內用來記錄這段對話已播放的 id。 */
  id: string;
  lines: string[];
}

/** `tick` 的資訊。 */
export interface TickInfo {
  now: number;
  /** 秒，最多 0.05 */
  dt: number;
  /** 這一幀實際走過的世界像素，不含換場景或放置角色。 */
  distance?: number;
  /** 這一幀玩家不能動（對話、面板、過場、`freezes`） */
  frozen: boolean;
  /** 毫秒：上一幀之後迴圈停著的時間（分頁在背景，或面板開著而停下來；`now` 卻往前跳了這麼多）。沒有就是 0。 */
  paused?: number;
}

/** `intro` 的資訊。 */
export interface IntroInfo {
  /** 從頭開始 */
  fresh: boolean;
  save: SaveData;
}

/** `transition` 的資訊。模組要在適當時候呼叫一次 `swap()`（真正換場景＋存檔）。 */
export interface TransitionInfo {
  from: string;
  to: string;
  pos: Vec;
  swap: () => void;
}

/** `bag` 掛鉤改的背包資料（`sheet.showBag` 的參數）。 */
export type BagData = Parameters<Sheet['showBag']>[0];

/** 遊戲中選單（`panels.js` 的 `openMenu`）的一個按鈕。 */
export interface MenuItem {
  /** 識別用（核心自己的是 `settings`、`toTitle`） */
  id: string;
  label: string;
  /** 按下去時：核心先把選單關掉，再呼叫這個 */
  onClick(): void;
}

/** `settings` 掛鉤改的設定面板內容（`panels.js` 的 `openSettings`）。 */
export interface SettingsPanel {
  /** 每一段（`<section class="menu-section …">`），照順序排在面板裡 */
  sections: HTMLElement[];
  /** 接在所有 `sections` 後面的段落（音量）：不管模組的呼叫順序，這些永遠排在最下面 */
  footer: HTMLElement[];
  /** 面板打開時要把鍵盤焦點放在哪（第一個模組設，後面的不覆蓋）；沒有就不特別放 */
  focus: HTMLElement | null;
}

/** `pixelRpg.state`（`game.js` 的 snapshot）：自動化測試用的唯讀狀態，模組可以加自己的欄位。 */
export type Snapshot = Record<string, any>;

/** 有回傳 true 才算數的掛鉤（emit 的 onReady／freezes／animates、claim 的 onInteract）；不想表示就不回傳。 */
type Flag = boolean | void;

/** 所有掛鉤。第一個參數一律是 ctx；全部選填。 */
export interface Hooks {
  /** emit：頁面載入、遊戲物件建好時一次。 */
  init(ctx: Ctx): void;
  /** emit：每次進入遊戲的最一開始（場景還沒放好）。 */
  onStart(ctx: Ctx): void;
  /** emit：進遊戲的最後；回傳 true＝我已經給玩家看了東西（核心就不播進場對話）。 */
  onReady(ctx: Ctx): Flag;
  /** emit：按「選單」回標題，存檔之前。 */
  onStop(ctx: Ctx): void;
  /** emit：場景放好之後（進遊戲、換場景、重播開始／結束）。 */
  onEnterScene(ctx: Ctx, info: EnterSceneInfo): void;
  /** emit：換場景、舊場景拆掉前。 */
  onLeaveScene(ctx: Ctx, info: LeaveSceneInfo): void;
  /** emit：換語言、換場景，畫面上的字重填時。 */
  onRenderText(ctx: Ctx): void;
  /** emit：拿到新證據卡的那一下；`fresh` 是這次新拿到的卡片 id。 */
  onCards(ctx: Ctx, info: { fresh: string[] }): void;
  /** emit：每一幀；回傳 true＝這一幀玩家不能動。 */
  freezes(ctx: Ctx): Flag;
  /** emit：面板開著的每一幀畫完之後；回傳 true＝我還有東西在動（例如面板上面的星星），迴圈先不要停。 */
  animates(ctx: Ctx): Flag;
  /** emit：每一幀，玩家移動之後。 */
  tick(ctx: Ctx, info: TickInfo): void;
  /** emit：每一幀 `drawScene` 畫完背景之後，氣氛粒子、物件與角色之前（畫在地板上、被物件蓋住的東西）。 */
  drawFloor(ctx: Ctx, g: CanvasRenderingContext2D, view: DrawView): void;
  /** emit：每一幀 `drawScene` 之後、對話框之前。 */
  draw(ctx: Ctx, g: CanvasRenderingContext2D, view: DrawView): void;
  /** emit：每一幀最後（畫布最上層，或更新自己的 DOM HUD）。 */
  drawOverlay(ctx: Ctx, g: CanvasRenderingContext2D, view: DrawView): void;
  /** claim：玩家調查物件，核心處理門與對話之前；回傳 true＝我接手了。 */
  onInteract(ctx: Ctx, obj: SceneObject, info: { now: number; fromCanvasTouch?: boolean }): Flag;
  /** claim：要換到別的場景（門、地圖、`ctx.travel`），過場開始之前；回傳 true＝不讓走（模組自己告訴玩家為什麼）。進遊戲時放場景不經過這裡。 */
  leaveScene(ctx: Ctx, info: LeaveSceneInfo): Flag;
  /** pipe：這個場景看得到、擋路的物件。回傳 undefined＝不改。 */
  objects(ctx: Ctx, list: SceneObject[]): SceneObject[] | void;
  /** pipe：進場對話的旗標與 i18n 鍵；空陣列會略過對話。 */
  enterDialogue(ctx: Ctx, dialogue: EnterDialogue): EnterDialogue | void;
  /** pipe：每一幀畫場景前改傳給 `drawScene` 的選項。 */
  drawOptions(ctx: Ctx, opts: DrawView): DrawView | void;
  /** pipe：打開背包時改要顯示的資料。 */
  bag(ctx: Ctx, data: BagData): BagData | void;
  /** pipe：打開遊戲中選單時改按鈕清單（核心給「設定」「回標題畫面」；模組可以加、可以排位置）。 */
  menu(ctx: Ctx, items: MenuItem[]): MenuItem[] | void;
  /** pipe：打開設定面板時（遊戲中或標題畫面）讓模組加自己的一段。 */
  settings(ctx: Ctx, panel: SettingsPanel): SettingsPanel | void;
  /** pipe：`pixelRpg.state` 被讀時。 */
  snapshot(ctx: Ctx, snap: Snapshot, now: number): Snapshot | void;
  /** pipe：每次存檔前改要存的資料。 */
  onSave(ctx: Ctx, data: SaveData): SaveData | void;
  /** takeover：標題按「開始／繼續」之後、進場景之前（開場動畫）。 */
  intro(ctx: Ctx, info: IntroInfo): Promise<void> | void;
  /** takeover：換場景的過場。 */
  transition(ctx: Ctx, info: TransitionInfo): Promise<void> | void;
}

export type HookName = keyof Hooks;
export type HookKind = 'emit' | 'claim' | 'pipe' | 'takeover';

/** 掛鉤除了 ctx 以外的參數。 */
export type HookArgs<K extends HookName> = Hooks[K] extends (ctx: Ctx, ...args: infer A) => any ? A : never;

/** 依呼叫方式分的掛鉤名字（跟 `registry.js` 的 HOOKS 一致；`test/unit/features.test.js` 之外由 tsc 檢查）。 */
export type EmitHook = 'init' | 'onStart' | 'onReady' | 'onStop' | 'onEnterScene' | 'onLeaveScene' | 'onRenderText'
  | 'onCards' | 'freezes' | 'animates' | 'tick' | 'drawFloor' | 'draw' | 'drawOverlay';
export type ClaimHook = 'onInteract' | 'leaveScene';
export type PipeHook = 'objects' | 'enterDialogue' | 'drawOptions' | 'bag' | 'menu' | 'settings' | 'snapshot' | 'onSave';
export type TakeoverHook = 'intro' | 'transition';

/** pipe 掛鉤傳下去的值的型別（第一個參數）。 */
export type PipeValue<K extends PipeHook> = HookArgs<K>[0];
/** pipe 掛鉤除了值以外的參數。 */
export type PipeRest<K extends PipeHook> = HookArgs<K> extends [any, ...infer R] ? R : never;

/** 可以用 `scenes` 限定場景的掛鉤（跟 `registry.js` 的 SCENE_HOOKS 一致）。 */
export type SceneHook = 'onEnterScene' | 'onLeaveScene' | 'leaveScene' | 'onInteract' | 'freezes' | 'animates' | 'tick' | 'objects' | 'drawOptions'
  | 'enterDialogue' | 'drawFloor' | 'draw' | 'drawOverlay';

/** 呼叫順序的宣告：排在哪些模組後面、前面（模組 id；清單裡沒有的不管）。 */
export interface FeatureOrder {
  after?: readonly string[];
  before?: readonly string[];
}

/**
 * 只在某些場景呼叫：場景 id 的陣列＝所有 SceneHook 都限定；`{ 掛鉤: [場景 id] }`＝只限定列出來的掛鉤。
 * 不在那些場景時，registry 當作模組沒有實作那個掛鉤。
 */
export type FeatureScenes = readonly string[] | { readonly [K in SceneHook]?: readonly string[] };

/** 成就清單（`shared/data/achievements.json`）的一個條目。 */
export type Achievement = AchievementsData['achievements'][number];

/** 成就的進度：沒解開時，成就面板在說明的位置顯示「進度 n / total」與進度條。 */
export type AchievementProgress = {
  n: number;
  total: number;
};

/**
 * 成就面板與成就提示要用的宣告。`features/achievements.js` 用到時從所有模組（`ctx.features.list`，照呼叫順序）收集。
 */
export interface AchievementPanelDecl {
  /** 成就 id → 進度。同一個 id 排在後面的模組蓋過前面的；回傳不合理就當作沒有 */
  progress?: Readonly<Record<string, (ctx: Ctx) => AchievementProgress | null | undefined>>;
  /** 成就 id → 沒解開時的線索（取代「線索：房間名／任一關都算」）；回傳 null 就照原本的。同一個 id 後面的蓋過前面的 */
  clues?: Readonly<Record<string, (ctx: Ctx) => string | null | undefined>>;
  /** 回傳 true 的成就整個不顯示（不是 ？？？），也不算進「解開了 n / total」與組內的總數 */
  hidden?: readonly ((ctx: Ctx, achievement: Achievement) => boolean)[];
  /** 面板最上面多一塊（例如收集進度） */
  sections?: readonly ((ctx: Ctx, info: { dragon: boolean }) => Node | null | undefined)[];
  /** 「這一刻成就提示先別出來」的規則（回傳 true＝先等），給看 DOM 看不到的情況用；丟錯當作不擋 */
  toastBlockers?: readonly ((ctx: Ctx) => boolean)[];
}

/** 圖鑑的一個分頁（排在「彩蛋」「道具」後面）。`label` 是 i18n 的鍵。 */
export interface BookPage {
  id: string;
  label: string;
  render: (ctx: Ctx, body: HTMLElement) => void;
}

/** 彩蛋圖鑑要用的宣告。`features/egg-book.js` 打開圖鑑時從所有模組收集。 */
export interface BookDecl {
  /** 多的分頁；同一個 id 後面的模組蓋過前面的 */
  pages?: readonly BookPage[];
  /** 圖鑑最上面（分頁列之上）多一塊，例如收集進度。`open`：一打開就展開 */
  headers?: readonly ((ctx: Ctx, opts: { open: boolean }) => Node | null | undefined)[];
}

/** 一個功能模組：`id`、呼叫順序與場景的宣告，加上任意幾個掛鉤。 */
export interface Feature extends Partial<Hooks> {
  /** 小寫英數與 -，不能重複 */
  id: string;
  /** 排在所有沒設 first 的模組前面（不能跟 last 同時設） */
  first?: boolean;
  /** 排在所有沒設 last 的模組後面 */
  last?: boolean;
  /** 要排在哪些模組前後；沒宣告的照 `features/index.js` 的清單順序 */
  order?: FeatureOrder;
  /** 只在某些場景呼叫（見 FeatureScenes） */
  scenes?: FeatureScenes;
  /**
   * 裝置偏好：這個模組存在 `ext[id]` 裡、「從頭開始」時要保留的欄位名稱（音量、特效等級這類設定，不是進度）。
   * 核心的 `save.js`（`devicePreferences`）從所有模組收集；沒列的欄位重新開始時會清掉。
   * 進場景前才載的模組要宣告在薄殼上（重新開始時整個模組可能還沒載到）。
   */
  preferences?: readonly string[];
  /** 給成就面板與成就提示的進度、線索、隱藏規則、區塊與擋提示的規則（見 AchievementPanelDecl） */
  achievementPanel?: AchievementPanelDecl;
  /** 給彩蛋圖鑑的分頁與最上面的區塊（見 BookDecl） */
  book?: BookDecl;
}

/** 每個掛鉤的呼叫方式。`registry.js` 的 HOOKS 用 `@satisfies` 對它，兩邊不一致 tsc 會報。 */
export type HookKinds = {
  readonly [K in HookName]: K extends EmitHook ? 'emit' : K extends ClaimHook ? 'claim' : K extends PipeHook ? 'pipe' : 'takeover';
};
