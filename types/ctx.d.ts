// 遊戲的 ctx（`public/js/game.js` 的 `createGame` 建的）與執行中的狀態 game。
// 功能模組的掛鉤、hud／actions／panels／travel 都拿同一個 ctx。
// 只給 tsc 看（`npm run check`），不會部署。
//
// 用法（.js 檔）：/** @import { Ctx, Feature } from '../../../types/ctx' */
import type { ReplayDef, Scene, SceneObject, Vec, Rect, WorldConfig } from './content';
import type { Content } from './content-runtime';
import type {
  ActionsApi, DialogBox, DrawView, HudApi, I18n, Layout, PanelsApi, Sheet, Sprites, Translate, TravelApi,
} from './ui';
import type { createRegistry } from '../public/js/game/registry.js';
import type { SceneChunks } from '../public/js/game/scene-chunks.js';
import type { createMotionState } from '../public/js/engine/motion.js';
import type { SaveData } from '../public/js/game/save.js';

/** `registry.js` 的掛載點。 */
export type Registry = ReturnType<typeof createRegistry>;
/** `motion.js` 的動作狀態（表情、揚塵…）。 */
export type MotionState = ReturnType<typeof createMotionState>;
/** 掃描區的一次掃描（共享叢集，`features/replay/rules.js` 的 `tickScans`）。 */
export interface ReplayScan {
  zone: string;
  fireAt: number;
  final: boolean;
}

/**
 * `features/replay/rules.js` 的 `replayAct`／`replayTick` 回傳給 `features/replay.js` 的事件。
 * 字的鍵來自內容檔的選填欄位（`floats`、`hintToast`…），沒寫就是 undefined。
 */
export type ReplayEvent =
  | { type: 'float'; at: Vec; key: string | undefined; vars?: Record<string, string | number> }
  | { type: 'toast'; key: string | undefined; vars?: Record<string, string | number> }
  | { type: 'hit'; id: string }
  | { type: 'phase'; phase: 'connect' }
  | { type: 'scanWarn'; zones: string[]; banner?: string }
  | { type: 'scanFire'; zones: string[]; caught: boolean }
  | { type: 'respawn'; pos: Vec }
  | { type: 'won' }
  | { type: 'lost'; reason: string };

/**
 * `features/replay/rules.js` 的 `createReplay`：一場重播的規則狀態。欄位依 `kind` 而不同（後面幾個只有某些 kind 有）。
 * 重播的規則都是純函式，直接改這個物件。
 */
export interface ReplayState {
  kind: string;
  def: ReplayDef;
  rng: () => number;
  status: 'playing' | 'won' | 'lost';
  startedAt: number;
  /** 時間到的那一刻；沒有時間限制是 null */
  deadline: number | null;
  /** 這場重播的物件（場景物件的複本，加了 `act: true`） */
  objects: SceneObject[];
  hitUntil: number;
  /** 提示箭頭指著的物件 id */
  hint: string | null;
  progress: number;
  scans: ReplayScan[];
  waveIndex: number;
  lastWave: string[] | null;
  /** octo：先讀（read）再連線（connect） */
  phase: 'read' | 'connect' | null;
  phaseAt: number;
  lastTick: number;
  /** download：上一次更新時影子在下載區裡嗎 */
  inZone?: boolean;
  /** lottery */
  winAt?: number;
  aliveAt?: number[];
  /** octo */
  counter?: number;
  milestones?: number;
  dodged?: number;
  caught?: number;
  /** 已經翻出來的標籤（`reveal`） */
  revealed?: string[];
  busyFloatUntil?: number;
}

/** 重播中的狀態（`features/replay.js` 放在 `game.replay`）。 */
export interface ReplayRun {
  /** 重播的場景 id */
  room: string;
  state: ReplayState;
  /** 結束時調查員回到哪 */
  returnPos: Vec;
  /** 重播裡照樣畫的場景物件（拿掉門、碎片、對話） */
  props: SceneObject[];
  /** 過關的時間（`performance.now()`） */
  wonAt?: number;
  /** 等待過關對話的計時器 */
  winTimer?: ReturnType<typeof setTimeout>;
  /** 過關後等結尾對話接手的這段拿著的 busy 鎖 */
  releaseBusy?: () => void;
}

/** 玩家。 */
export interface Player {
  pos: Vec;
  /** 面向哪一點 */
  heading: Vec;
  moving: boolean;
  /** 點擊移動的目的地 */
  target: Vec | null;
  /** 走到後要調查的物件 */
  targetObj: SceneObject | null;
  /** 這次走去調查是否由觸碰畫布發起（只在 targetObj 有值時使用） */
  targetFromCanvasTouch?: boolean;
  /** 點擊的地板記號 */
  marker: Vec | null;
  /** 正在做動作的物件 */
  actObj: SceneObject | null;
}

/** 執行中的遊戲狀態（`ctx.game`；`render.js` 的 `drawScene` 也讀它）。 */
export interface Game {
  content: Content;
  sceneId: string;
  scene: Scene;
  visual: MotionState;
  /** 擋路的長方形 */
  blocks: Rect[];
  /** 調查過的旗標（`<場景>/<物件>`、`<功能 id>/<名稱>`） */
  inspected: Set<string>;
  /** 拿到的證據卡 id */
  cards: string[];
  /** 重播中的狀態；不在重播就是 null */
  replay: ReplayRun | null;
  player: Player;
  /** 這扇門開著沒 */
  doorOpen(obj: SceneObject): boolean;
}

/** `createGame` 自己放進 ctx 的狀態與服務。 */
export interface CtxCore {
  content: Content;
  i18n: I18n;
  t: Translate;
  sheet: Sheet;
  canvas: HTMLCanvasElement;
  world: WorldConfig;
  game: Game;
  features: Registry;
  /** 進特定場景前才載的程式與內容（`game/scene-chunks.js`）；測試用的假 ctx 可以沒有 */
  chunks?: SceneChunks;
  /** 使用者要減少動態效果 */
  reduced(): boolean;
  /** 載好的圖；標題畫面按開始之前是 null */
  sprites: Sprites | null;
  /** 遊戲迴圈在跑 */
  running: boolean;
  /** 有人拿著鎖：換場景的過場、重播過關的結算、點燈。不能走、不能調查、不能開面板 */
  readonly busy: boolean;
  /** 拿一把 busy 鎖，回傳放開它的函式（重複放開只算一次）。全部放開 `busy` 才回到 false */
  acquireBusy(reason: string): () => void;
  /** 按著的方向鍵（`KeyboardEvent.code`） */
  held: Set<string>;
  /** 面對（選到）的物件 */
  focus: SceneObject | null;
  /** 這個場景（與重播）看得到的物件 */
  visible: SceneObject[];
  layout: Layout;
  /** 對話框關掉之後要做的事 */
  afterDialog: (() => void) | null;
  dialog: DialogBox;
  getSave(): SaveData;
  setSave(save: SaveData): boolean;
  /**
   * 遊戲時間（毫秒）：遊戲在跑、分頁看得到的時間加總；面板開著（迴圈停著）的時間也算，分頁在背景的不算。
   * 迴圈在跑時只在每一幀往前走，迴圈停著時照實際時間走。主線計時用
   */
  playTime(): number;
  /** 面板開著、迴圈停著時再畫一幀（畫面大小變了、面板後面的東西變了）；迴圈在跑時什麼都不做。測試用的假 ctx 可以沒有 */
  redraw?(): void;
  /** 現在可以寫 storage 嗎（主存檔的即時版本守門；別的分頁寫了新版本就是 false）。寫成就備份之前問 */
  saveWritable?(): boolean;
  /** 是不是重播中 */
  replaying(): boolean;
  setScene(sceneId: string, pos: Vec, reason: 'start' | 'travel'): void;
  placePlayer(pos: Vec): void;
  refreshObjects(): void;
  /** 存檔（場景、位置、旗標、證據卡、onSave）；ext 是同一次要一起寫的功能模組資料 */
  persist(ext?: Record<string, unknown>): boolean;
  notifyScene(reason: 'start' | 'travel' | 'replay-start' | 'replay-end', from?: string): void;
  quitToMenu(): void;
  /** 匿名遊玩事件。只接受 analytics.json 裡的事件與欄位。 */
  track?(event: string, fields?: Record<string, unknown>): void;
  /** 初次顯示標題並接上按鈕後，記下可操作的時間。 */
  markTitleReady?(): void;
  /** 模組自己的存檔資料（`save.ext[id]`）；沒有資料時是 undefined */
  featureData(id: string): unknown;
  /**
   * 值要能轉成 JSON；undefined 表示刪掉。回傳 false：這次沒有完整寫進存檔（例如資料存不下，見 save.js 的 fitExt）。
   * routine：定時存的那一筆（沒有新的事發生）；面板開著時迴圈不用為它多跑一段
   */
  setFeatureData(id: string, value: unknown, routine?: boolean): boolean;
  /** 虛擬搖桿的本機設定，未設定時預設開啟。 */
  joystickEnabled?: boolean;
  /** 設定面板的「像素完美」開著沒有（`features/display.js` 設） */
  pixelPerfect?: boolean;
  /** 測試用：`features/achievements.js` 的保存處（真的遊戲裡沒有這個欄位） */
  keepStorage?: Storage | null;
}

/** 遊戲的 ctx：核心狀態加上 hud、actions、panels、travel 的服務。 */
export interface Ctx extends CtxCore, HudApi, ActionsApi, PanelsApi, TravelApi {}

export type { Feature, Hooks, HookName } from './feature';
export type { Scene, SceneObject, Card, Vec, Rect, ReplayDef } from './content';
export type { Content } from './content-runtime';
export type { DrawView, SceneLayers, Sprites, Layout, Translate } from './ui';
export type { Snapshot, BagData } from './feature';
export type { SaveData };
