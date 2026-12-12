# Pixel Postmortem

繁體中文 | [English](README.en.md)

以一起真實的雲端入侵事件為題材的調查遊戲：走進一間間像素房間，重播攻擊者當時的每一步，收集證據，查出事件是怎麼發生的。

**[立即遊玩：pixel-postmortem.pages.dev](https://pixel-postmortem.pages.dev/)**

![公網大廳：調查從這裡開始（文字先保密）](.github/readme/lobby-zh.png)

## 這是什麼遊戲

單人的像素 RPG，題材取自 Zeabur 公開的真實資安事件（2026 年 8 月與 10 月的兩次入侵）。你是事後調查員，照攻擊者當時的路線，從公網大廳走進一間間房間：第一章五間、間奏的後巷、第二章三間。這是非官方作品，內容依公開資料整理。

- **重播小遊戲**：每間房間都有一個紀錄碎片，調查後開始重播。你操控攻擊者半透明的影子，把當時那一段再玩一次：打倒服務、試金鑰、翻設定、躲掃描、到各區域下指令、下載資料。失敗可以馬上重來，不扣任何東西。
- **證據卡**：過關會拿到證據卡，每張用兩三句話寫事實，附原文連結與 Wayback 備份。共 18 張，收在背包裡。公開資料沒寫清楚的地方，卡片上會直接標「公開資料尚未確認」。
- **旅行地圖**：換房間時會播一段地圖，看得出自己走到整條入侵路線的哪一站。
- **影響與根因**：兩次入侵都重播完，到屋頂把證據卡放上五座展示台，每座代表一個根因。
- **換你防守**：換你當資安主管，從六道防線裡挑三道蓋起來，再讓攻擊者的影子照原路走一次，看哪裡擋得住。
- **最後**：調查結束後還有一段收尾，和幾個可以慢慢逛的角落，這裡先不說。

主線大約 12～14 分鐘，逛其他角落另外算。

- 繁體中文與英文，在標題畫面切換。
- 電腦和手機的瀏覽器都能玩。
- 進度自動存在這台裝置的瀏覽器裡，下次打開按「繼續」。清除網站資料會一起清掉進度。

## 截圖

<table>
  <tr>
    <td width="50%"><img src=".github/readme/title-zh.png" alt="標題畫面"><br>標題畫面：選語言、12 種角色、填暱稱</td>
    <td width="50%"><img src=".github/readme/replay-zh.png" alt="重播：躲開掃描（文字先保密）"><br>重播小遊戲：操控影子，躲開閃紅的掃描區</td>
  </tr>
  <tr>
    <td><img src=".github/readme/room-zh.png" alt="重播：翻找內部設定（文字先保密）"><br>另一間房的重播：在一排檔案櫃和終端機裡翻找線索</td>
    <td><img src=".github/readme/evidence-zh.png" alt="背包裡的證據卡（內容先保密）"><br>證據卡：每張有事實、原文連結與 Wayback 備份</td>
  </tr>
  <tr>
    <td><img src=".github/readme/travel-map-zh.png" alt="旅行地圖（站名先保密）"><br>旅行地圖：整條入侵路線上的每一站</td>
    <td><img src=".github/readme/defend-zh.png" alt="換你防守（文字先保密）"><br>換你防守：六道防線，預算只夠蓋三道</td>
  </tr>
</table>

## 怎麼玩

- **鍵盤**：方向鍵或 WASD 走路，空白鍵或 Enter 調查、說話、進門。M 開地圖，B 開背包，Esc 關閉面板。
- **滑鼠**：點地板走過去，點東西會走近並調查。
- **觸控**：點地板走路，點東西調查。在畫面左半邊拖曳會出現虛擬搖桿（設定裡可以關）。右下的按鈕在對話中會變成「下一句」。

## 由來

原本是一場報告用的多人互動遊戲：台下的人用手機連進同一個像素世界，一邊玩一邊聽報告。報告結束後改寫成單人版，一個人也能從頭玩到尾。

美術用 PixelLab 生成，再逐張挑選與修改；程式與文字由作者指揮多個 AI 代理撰寫，過程記錄在遊戲裡的開發者的小房間。

## 授權與致謝

- 程式碼：MIT，著作權人 xMikux，見 [`LICENSE`](LICENSE)。
- 文字內容（`public/content/`）：MIT；證據卡引用的報導與公告原文屬於各自的來源。
- 美術（`public/assets/`）與自製音檔（`public/audio/original/`）：All rights reserved。
- 其他音樂與音效照各自的授權（CC0 或 CC BY 4.0），字型俐方體 11 號採用 SIL OFL 1.1。每一首的作者、來源與有沒有修改都在 [`public/content/shared/credits.json`](public/content/shared/credits.json)，遊戲裡的「關於」頁也看得到。
- 書面報告（`report/`）：All rights reserved，見 [`ASSETS-LICENSE.md`](ASSETS-LICENSE.md#書面報告-written-report)。
- 完整說明（中英）在 [`ASSETS-LICENSE.md`](ASSETS-LICENSE.md)。

## 隱私

網站用 Simple Analytics 統計流量與匿名的遊玩事件，不使用 Cookie、不記錄 IP，也不包含暱稱或個人資料。不想送出遊玩事件，可以在設定裡關掉「匿名統計」。詳細說明在遊戲的「關於」頁。

遊戲內的意見回饋連結會開啟 Tally 代管的表單，填寫的內容存在 Tally。表單收件到 2027 年 1 月 31 日 23:59（台灣時間）。

## 開發

在本機執行、跑測試、改內容與部署，見 [`DEVELOPMENT.md`](DEVELOPMENT.md)。
