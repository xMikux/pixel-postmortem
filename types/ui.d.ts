// 畫面相關的型別：每一幀傳給 render.js `drawScene` 與功能模組 `draw` 的 view、核心建的面板／對話框／HUD。
// 只給 tsc 看（`npm run check`），不會部署。
import type { SceneObject, Vec } from './content';
import type { createSheet } from '../public/js/ui/sheet.js';
import type { createDialogBox } from '../public/js/ui/dialog.js';
import type { Frame } from '../public/js/engine/render.js';
import type { createSpritesFromLoaded } from '../public/js/engine/sprites.js';
import type { layoutFor } from '../public/js/engine/render.js';
import type { createI18n } from '../public/js/engine/i18n.js';

/** 翻譯函式（`ctx.t`）。 */
export type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** `sheet.js` 的面板（背包、地圖、圖鑑、一般面板）。 */
export type Sheet = ReturnType<typeof createSheet>;
/** `dialog.js` 的對話框。 */
export type DialogBox = ReturnType<typeof createDialogBox>;
/** `sprites.js` 載好的圖。 */
export type Sprites = ReturnType<typeof createSpritesFromLoaded>;
/** `render.js` 的 `layoutFor`：縮放與可視範圍。 */
export type Layout = ReturnType<typeof layoutFor>;
/** `i18n.js` 的字典。 */
export type I18n = ReturnType<typeof createI18n>;

// 下面四組是 createGame 用 Object.assign 併進 ctx 的服務。寫成明確的介面（不用 ReturnType 推）：
// 這些函式的參數就是 ctx，用推的會繞一圈變成 any；各檔的 createX 用 @returns 對這裡的介面，寫錯 tsc 會報。

/** `hud.js`：浮字、提示、大字、下方動作列、縮放、鏡頭。 */
export interface HudApi {
  /** 頭上的浮字（`drawScene` 畫） */
  floats: Float[];
  /** 依目前的語言與場景重填畫面上的字 */
  renderText(): void;
  /** 下方動作列（有變才改 DOM） */
  updateDock(): void;
  /** 依視窗大小重算縮放與畫布 */
  resize(): void;
  /** 縮放＋鏡頭位置 */
  view(): Layout & { camX: number, camY: number };
  showToast(text: string): void;
  showBanner(text: string, red?: boolean, ms?: number): void;
  /** 場景上的浮字（世界座標）；同一點連續冒的會疊高 */
  addFloat(x: number, y: number, text: string, color?: string): void;
  clearFloats(): void;
  /** 鏡頭要跟的點；null＝跟著玩家 */
  cameraTarget: Vec | null;
}

/** `actions.js`：對話、記「調查過」、收卡、調查、小玩具。 */
export interface ActionsApi {
  /** 開一段沒有頭像的對話；`lines` 是已經翻好的字，看完執行 then */
  say(lines: string[], speaker?: string, then?: (() => void) | null): void;
  /** 記下「調查過」並存檔 */
  markInspected(objId: string, sceneId?: string): void;
  /** 收卡；`then` 拿到這次新拿到的卡片 id */
  grantCards(ids: string[], then?: (fresh: string[]) => void): void;
  /** 收完卡之後：這間房間剛好解完，就提示下一扇門開了 */
  afterRoomCards(fresh: string[]): void;
  /** 調查（或說話、進門） */
  interact(obj: SceneObject | null, fromCanvasTouch?: boolean): void;
  /** 小玩具：冒字、表情、小特效 */
  playToy(obj: SceneObject, now?: number): { index: number, text: string } | null;
}

/** `panels.js`：地圖、背包、選單、設定。 */
export interface PanelsApi {
  openMap(): void;
  openBag(): void;
  openMenu(): void;
  /** `fromTitle`：從標題畫面打開（遊戲還沒在跑） */
  openSettings(opts?: { fromTitle?: boolean }): void;
}

/** `travel.js`：換場景（有過場）、進場對話。 */
export interface TravelApi {
  /** 走到另一個場景；過場期間 `ctx.busy` 為 true，`then` 在過場完再做 */
  travel(sceneId: string, pos: Vec, then?: () => void): Promise<void>;
  /** 第一次走進有 enterLines 的場景說一段話 */
  maybeEnterLines(): void;
  /** 剛換完場景、角色還沒動過時，不接受調查（連按兩下的第二下不在新場景做事） */
  arrivalGuarded(now?: number): boolean;
}

/** 頭上的浮字（`ctx.addFloat`）。 */
export interface Float {
  x: number;
  y: number;
  text: string;
  color?: string;
  at: number;
  [field: string]: unknown;
}

/** 舉在頭上的東西（小玩具的帽子、道具）。 */
export interface HeldHat {
  sprite: string;
  sink?: number;
  held?: boolean;
}

/**
 * 每一幀畫場景的選項：`game.js` 先組好，再經過每個模組的 `drawOptions` 掛鉤改，然後交給 `drawScene`、
 * `draw`、`drawOverlay`。世界座標換到畫布：`((x - camX) * s, (y - camY) * s)`，`s = g.canvas.width / viewW`。
 */
/**
 * 功能模組插進 `drawScene` 固定步驟的畫法。核心只管在哪一步呼叫，不知道畫的是什麼；每一項都可以不給。
 * 狀態從 `frame`（`frame.view`、`frame.replay`）讀。
 */
export interface SceneLayers {
  /** 背景與下層氣氛粒子之後、點地板的目標框之前：畫在物件與角色底下的地面標示 */
  ground?(frame: Frame): void;
  /** 可以動作的物件（`act`）另外的樣子：回傳圖、透明度、動畫從哪個時間取格子（`clock`，沒有就用 now）；null 照物件自己的 */
  look?(obj: SceneObject, now: number, meta: ((name: string) => any) | null): { sprite: string; alpha: number; clock: number | undefined } | null;
  /** 跟物件、角色一起依 y 排前後的東西，加進 `list`（`tie: 0` 畫在同 y 的物件底下） */
  actors?(frame: Frame, list: { y: number; tie: number; draw: () => void }[]): void;
  /** 標籤之後、焦點箭頭之前：壓在標籤上面的東西。`tops` 是選到的物件與 `pinTop` 那一件的圖頂（世界 y） */
  overLabels?(frame: Frame, tops: Map<string, number>): void;
}

export interface DrawView {
  now: number;
  scale: number;
  camX: number;
  camY: number;
  viewW: number;
  viewH: number;
  /** 整個場景都看得到（寬螢幕） */
  whole: boolean;
  t: Translate;
  /** 選到（面對）的物件；對話框、面板開著時是 null */
  focus: SceneObject | null;
  reduced?: boolean;
  /** 遊戲特效設成「關」時略過背景光效。 */
  bgFxOff?: boolean;
  /** 畫在背景上、角色與粒子下的場景專屬效果。 */
  backgroundLayer?: (g: CanvasRenderingContext2D, bg: NonNullable<ReturnType<Sprites['frame']>>, area: import('./content').Rect) => void;
  /** 畫在背景上、氣氛粒子與物件下面：核心用它呼叫功能模組的 `drawFloor` 掛鉤。 */
  floorLayer?: (g: CanvasRenderingContext2D, view: DrawView) => void;
  objects?: SceneObject[];
  /** 重播中的狀態（`features/replay.js` 填）。核心只看有沒有（重播中背景光效調暗），內容由 `layers` 的畫法自己讀 */
  replay?: any;
  /** 功能模組插進 `drawScene` 固定步驟的畫法（重播的在 `features/replay/draw.js`） */
  layers?: SceneLayers;
  /** 多記這件物件的圖頂（世界 y）給 `layers.overLabels` 用（重播的提示目標） */
  pinTop?: string | null;
  /** 翻找幾下算翻完：物件 `searched` 進度條的分母（重播的翻找） */
  searchClicks?: number;
  floats?: Float[];
  /** 玩家的角色 */
  kind?: string;
  playerAlpha?: number;
  /** 名牌 */
  name?: string;
  /** 小龍的碎念 */
  murmur?: string;
  hat?: HeldHat | null;
  /** 特效模組在角色之下／之上畫粒子（`features/fx.js`） */
  fxLayer?: (pass: 'under' | 'over', g: CanvasRenderingContext2D, view: DrawView) => void;
}

export type { SceneObject, Vec };
