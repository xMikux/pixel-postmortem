// @ts-check
// 功能模組：開發者的小房間（場景 devroom；各部分拆在 features/devroom/ 資料夾）。
// 這個檔只是入口：預設匯出小房間的模組（id devroom），另外匯出祭典廣場的後台門（door，id devroom-door）。
// 小房間的程式進房間前才載：features/index.js 的清單不直接 import 這個檔，而是先放 devroom/shell.js 的薄殼，
// 進小房間前（或存檔就在小房間）用動態 import 載這個檔，再把薄殼換成這裡的模組（lazyFeatures；發行版是另一個帶雜湊的 JS 檔）。
// 後台門、「關於」的捷徑與薄殼留在主程式（devroom/door.js、about.js、shell.js、state.js）。
// - 祭典廣場的後台門（objects 掛鉤動態加，不改 plaza.json）：謝幕（成就 finale）之前什麼都沒有；
//   謝幕之後，左邊那座石燈籠的火光會偶爾晃一下；調查兩座燈籠中間那塊鬆掉的石板，才會露出門（記在 game.inspected 的 devroom/door-found）。
// - 標題「關於」裡的捷徑（devroom/about.js）：按鈕一直都在；謝幕之前是停用的「???」，謝幕之後才能按。
// - 房間裡沒有圓圈熱點：每個能調查的東西都是一件看得到的物件（devroom/props 的圖）或背景裡畫好的東西，
//   用透明的點選框（dr-hit-<高>）讓點選中心落在那件東西上；走近或選到時描金邊／發光（場景物件的 hl、prop）。
// - 10 件展示物件的面板、找不同、告示板的圖釘、地上的法陣；木箱一次跳出一隻落選角色（落選名冊）。
// - 衣櫃（製作者自己做的 128 px 造型）、草稿本、突出來的書、施工藍圖。
// - 小龍的角落（窩、亮晶晶、糖果罐；小龍玩家在窩上停 3 秒會打盹）；不是小龍的玩家會看到小龍在房間裡走來走去。
// - 四隻謊言小生物：在地板上飄；一般玩家點了冒出謊話、哭著飄開，再點一次看到真相；小龍玩家點了就吃掉。
// 規則（純函式）在 devroom/rules/ 與 ../devroom/progress.js；水晶球的製作紀錄面板在 devroom/devroom-making.js，用動態 import 載入。
// 存檔：看過的展示物件記在 game.inspected（devroom/<id>）；吃掉的謊言、抽過的紙團、找到的不同、木箱的順序與出來過的、
// 換上的衣服記在 ext.devroom。
//
// features/devroom/ 裡的檔：
// - room.js       小房間的模組：掛鉤接線（scenes 只在小房間；換裝的 drawOptions 每個場景都要）
// - shell.js      留在主程式的薄殼：「關於」的捷徑、補發成就、換裝、snapshot（room.js 用同一份函式）
// - door.js       祭典廣場的後台門模組：石燈籠、石板、門浮出來、謝幕後的提示（scenes 只在祭典廣場）
// - state.js      常數、執行中的狀態 S（幾個模組共用，不存檔）、小工具（room、finale、doorState、stored、viewport、「幕後花絮」檢查…）
// - ui.js         面板的 DOM 小工具、openPanel、按鍵、小龍說話
// - pages.js      可以左右翻的圖頁面板、找不同、相框翻面
// - exhibits.js   調查時開哪個面板；紙簍、水晶球、小龍的角落
// - timeline.js   告示板：時間軸面板與牆上的圖釘
// - wardrobe.js   衣櫃
// - crate.js      木箱：落選名冊、跳出來的動畫、房間裡擺著的落選展品
// - critters.js   走來走去的小龍、第一次進門的導覽、謊言小生物
// - draw.js       畫圖的小工具（viewport、字牌）、法陣、打盹、半透明的前排物件
// - highlights.js 走近時描邊／發光
// - about.js      標題「關於」裡的捷徑
// - stats.js      統計螢幕：即時統計看板的面板（讀取、驗證與排程在 devroom/stats-board.js）
// - stats-art.js  統計螢幕的圖（程式一格一格畫的離屏 canvas，不在合圖裡）
export { default } from './devroom/room.js';
export { default as door } from './devroom/door.js';
