// @ts-check
// 啟用的功能模組。新增模組：在 features/ 放一個檔，export default 一個物件（介面見 types/feature.d.ts），再在這裡加一行。
// 呼叫順序由模組自己宣告（first／last、order.after／before，registry.js 的 sortFeatures 排）；
// 沒宣告的照這份清單的順序。要排在誰前後就寫在模組裡，不要靠在這裡挪位置。
import fx from './fx.js';
import feats from './feats.js';
import replay from './replay.js';
import dragon from './dragon.js';
import music from './music.js';
import intro from './intro.js';
import travelmap from './travelmap.js';
import achievements from './achievements.js';
import event1208 from './event1208.js';
import plaza from './plaza.js';
import eggs from './eggs.js';
import causes from './causes.js';
import defense from './defense.js';
import devroom from './devroom/shell.js';
import devroomDoor from './devroom/door.js';
import lies from './lies.js';
import doors from './doors.js';
import stalls from './stalls.js';
import collection from './collection.js';
import display from './display.js';
import lobbyscan from './lobbyscan.js';
import festival from './festival.js';
import afterword from './afterword.js';
import letter from './letter.js';
import mobilehints from './mobilehints.js';
import visits from './visits.js';
import pacing from './pacing.js';
import analytics from './analytics.js';
import joystickSettings from './joystick-settings.js';

export default [
  fx, // 粒子與特效（first）
  feats, // 每一關的成就
  replay,
  dragon,
  music,
  intro,
  travelmap,
  achievements,
  event1208, // 12 月 8 日的紀錄（繪馬架）
  plaza,
  eggs,
  causes,
  defense,
  devroom, // 開發者小房間：這裡先放薄殼（「關於」的捷徑、補發成就、換裝），小房間的程式進房間前才載（下面的 lazyFeatures）
  devroomDoor, // 祭典廣場的後台門：石燈籠、石板、門（從 devroom 拆出來，只在祭典廣場）
  lies, // 小龍吃謊言：一路上的謊言與真相，只有小龍看得到
  stalls, // 大廳與祭典廣場會給東西的小玩具：撈金魚、販賣機的罐子、抽籤、補給箱
  lobbyscan, // 大廳的練習掃描區：第一次走進去閃紅倒數，被掃到送回入口
  collection, // 收集進度、收藏家、龍龍愛好者、成就面板的收集區塊與進度；只看存檔，每秒檢查一次
  visits, // 去過哪些房間：第一次進場景記 visited/<場景>，地圖用來標祭典廣場「已解開」、列出進過的小房間
  display, // 畫面縮放：填滿視窗或像素完美；只設 ctx.pixelPerfect，不碰別的掛鉤
  analytics,
  joystickSettings,
  mobilehints, // 手機直式：第一次進大廳的操作提示、重播 HUD 縮成一行
  festival, // 廣場準備中與謝幕後的點燈
  afterword, // 彩蛋全找齊後，廣場的系統管理員換一句（排在 festival 後面）
  letter, // 神域的「給玩家的一封信」：謝幕後才出現，不算成就與彩蛋
  pacing, // 重播的節奏回饋：叢集服務的私有網路字牌、偵測器轉過來看、平台資料庫下緣那一行字；只看不接手
  doors, // 往下一間的門：流程完成前藏起來，出現時閃一下（last）
];

/**
 * 進特定場景前才載的功能模組（發行版各自是另一個帶雜湊的 JS 檔，開發版是瀏覽器照樣一個一個載的原始檔）。
 * 上面的清單在同一個 id 的位置先放一個薄殼，做「人不在那個場景也要做」的事；程式載到之後整個換成 load() 給的模組
 * （registry.js 的 replace），呼叫順序照同一個位置排。什麼時候載、載不到怎麼辦在 game/scene-chunks.js。
 * 一個模組適不適合晚載，看它的掛鉤：只在自己的場景跑的可以；每個場景都要跑的（onStart、snapshot、沒限定場景的 tick…）
 * 要留在薄殼裡，而且結果要跟整個模組在的時候一樣。
 * - id：模組的 id，也是內容那一包的名字（game/content-bundle.js 的 LAZY_CONTENT）。
 * - scenes：進這些場景之前要載好。
 * @type {readonly { id: string, scenes: readonly string[], load: () => Promise<{ default: import('../../../../types/feature').Feature }> }[]}
 */
export const lazyFeatures = [
  { id: 'devroom', scenes: ['devroom'], load: () => import('./devroom.js') },
];
