# Pixel Postmortem

（舊的暫定名稱是 `pixel-rpg`；專案識別名稱與存檔的 `localStorage` 鍵都已改為 `pixel-postmortem`，舊鍵（`pixel-rpg-save`、`pixel-rpg-keep`）的存檔不會轉移。）

單人的像素 RPG：在像素城市裡一間一間調查一場雲端入侵。純靜態網站（原生 JS 模組＋Canvas 2D），進度存在瀏覽器的 `localStorage`，用 Cloudflare Pages 部署。開發文件（設計、規格、報告）與美術原圖不在這個 repo。

目前做到第二章結尾：

- 標題畫面：選語言、選角色（12 種調查員）、填暱稱、開始／繼續、關於。
- 序章公網大廳 → 第一章五間（使用者的服務、路由快取、管理介面、共享叢集、正式資料庫）→ 間奏 → 第二章三間（城門、9 個區域的叢集、平台資料庫）。每間要先解開，下一扇門才會開；解開的房間可以從地圖或走廊回去。
- 每間有一個「紀錄碎片」：調查它就開始重播，你操作半透明的影子把當時的一段玩一次（打血條、試金鑰、翻找、躲掃描、讀區域、下載）。失敗可以馬上重來，不扣任何東西。
- 過關拿證據卡（標題、兩三句事實、原文與 Wayback 備份連結），收進背包的「證據」分頁。
- 平台資料庫的「往影響與根因」還鎖著，下一個 Task 才做。

## 在電腦上啟動

請用 Node.js 22.12 以上。

```sh
npm install
npm run dev
```

用瀏覽器開 `http://localhost:8787/`。

- 電腦：方向鍵或 WASD 走路，空白鍵或 Enter 調查／說話／進門，也可以用滑鼠點地板或點東西。
- 手機：點地板走路，點東西調查。要用手機連進來，先按 `Ctrl+C` 關掉，再執行 `npm run dev -- --ip 0.0.0.0`，手機開 `http://<電腦的區網 IP>:8787/`。
- 想從頭開始：標題畫面按「從頭開始」，或在瀏覽器開發者工具刪掉 `localStorage` 的 `pixel-postmortem-save`。

`npm install` 若提示 `workerd`、`esbuild` 的安裝腳本沒有執行，`npm run dev` 仍可以啟動（2026-12-09 在 macOS 上確認過）；若啟動失敗，執行 `npm install-scripts approve workerd esbuild` 後再裝一次。

### Commit 訊息

執行 `npm run hooks` 啟用 commit 訊息檢查。第一行寫含有中文字的標題，內文用 `English:` 標示英文標題。

```text
修正地圖在手機上的顯示

English: Fix map layout on mobile
```

只改測試、文件或內部工具時，可在內文寫 `Notice: silent`，讓建置更新版本號並略過玩家提示。一次 push 多個 commit 時，「有新版本」只顯示最後一個 commit 的標題，請把寫給玩家看的更新放在最後。

## 跑測試

```sh
npm test
```

測的是不碰畫面的遊戲規則：

- 可走範圍與物件碰撞、點選與走近物件、門換場景、對話框逐字、i18n 缺字退回繁中。
- 章節解鎖順序（`progress.test.js`）：前一間沒解開門就不開、「往影響與根因」一直鎖著、暱稱判斷。
- 每種重播的過關條件與重來（`replay.test.js`）：打血條、試金鑰、翻找、躲掃描（每一波都留一個來得及跑到的安全區）、讀區域＋打節點、城門、下載，以及時間到。
- 證據卡的收集與存檔（`save.test.js`、`progress.test.js`）：Task 1 的舊存檔照樣讀得進來。
- 縮放（`layout.test.js`）：電腦是 `floor(min(寬/640, 高/360))` 倍，1920×1080 是 3 倍；不到 2 倍就改成鏡頭跟著角色。
- 內容檔的檢查（`content.test.js`）：每個字繁中與英文都有、門通到存在的場景、物件與重播的出生點走得到、圖都在 manifest 裡、每張卡的來源都有原文與 Wayback 連結、「公開資料尚未確認」的標記還在。
- 內容檔多檔合併（`content-load.test.js`）：場景、data、字典命名空間的合併與衝突，檔案都有列進 `index.json`。
- 功能模組的掛載點（`features.test.js`）：呼叫順序、接手、過場掛鉤；功能模組自己的存檔欄位（`save-ext.test.js`）。

## 檔案在哪裡

| 路徑 | 內容 |
|---|---|
| `public/index.html`、`public/css/game.css` | 頁面與版面。配色、字型、外框共用 `public/css/tokens.css` |
| `public/js/main.js`、`game.js`、`ui/title.js` | 進入點與開機、遊戲迴圈、標題畫面。程式分三層：`engine/`（畫面、輸入、尋路、世界、音訊、幾何）、`game/`（規則、進度、存檔、功能模組）、`ui/`（面板、對話框、HUD） |
| `public/js/game/features/` | 功能模組（目前是重播 `replay.js` 與小龍 `dragon.js`），清單在 `game/features/index.js` |
| `public/js/game/progress.js` | 章節順序、哪扇門開、證據卡、角色與暱稱（純函式） |
| `public/js/game/replay.js` | 重播小遊戲的狀態機（純函式，時間與亂數都從外面傳進來） |
| `public/js/ui/sheet.js` | 證據卡、背包、地圖、重播失敗的面板 |
| `public/js/engine/world.js` | 可走範圍、碰撞、點選物件、門（純函式） |
| `public/js/game/save.js` | 存檔（`localStorage` 的 `pixel-postmortem-save`，讀寫都包 try/catch） |
| `public/js/engine/i18n.js` | 讀字典，缺字退回繁中 |
| `public/js/engine/render.js` | 畫場景、鏡頭與縮放、重播的掃描區、血條與浮字 |
| `public/js/ui/dialog.js` | 對話框 |
| `public/js/engine/geom.js`、`sprites.js`、`motion.js` | 從 zeabur-rpg 搬來（`motion.js` 拿掉了連線用的部分） |
| `public/content/index.json` | 起點、章節順序（`flow`）、要載入的房間、資料檔與共用字典 |
| `public/content/rooms/<房間>/` | 同一房間的 `scene.json`（物件、門、重播）、`zh-TW.json`、`en.json` 與專屬資料 |
| `public/content/shared/data/*.json` | 跨房間的資料，例如證據卡與來源（`cards.json`）、小龍（`dragon.json`）、動作與氣氛（`motion.json`） |
| `public/content/shared/i18n/<語言>/<命名空間>.json` | 跨房間的文字，例如 `core`、`cards`、`dragon` |
| `public/assets/`、`public/fonts/`、`scripts/` | 美術成品、字型與後製腳本 |
| `public/audio/cc0/`、`public/audio/ccby/`、`public/audio/original/` | 可以散布的音樂與音效（`original/` 是用 `scripts/chiptune.mjs` 自己合成的），來源與授權在 `public/content/shared/credits.json`（`public/audio/CREDITS.md` 記轉檔做法） |

### 改內容

- 加場景或物件時，編輯 `public/content/rooms/<房間>/scene.json`，文字寫成鍵名（例如 `"label": "obj.guide.label"`），再到同資料夾的雙語字典補上那個鍵。新房間要加進 `index.json` 的 `rooms`。`npm test` 會檢查漏字、門的目的地及物件是否走得到。擺位可以用遊戲內編輯器調：`npm run dev` 後開 `http://localhost:8787/?mute=1&edit=1`，拖好後匯出 JSON 貼回 `scene.json`。
- 物件的欄位：`sprite`（manifest 的鍵，`"none"` 表示背景已經畫了，只畫金色圈）、`x`、`y`（圖的底部中心）、`label`、`lines`（依序說的話）、`speaker`／`portrait`（對話框的名牌與頭像）、`verb`（`talk` 時按鈕寫「說話」）、`door: { to, at }`（通往哪個場景、抵達點）、`foot: [寬, 高]`（腳下擋路的範圍，預設 20×8）、`solid: false`（不擋路）。
- 門加 `requires: "<房間>"` 表示那間解開才開；`door: { soon: true }` 是還沒做的門，只說 `lines`。
- 改重播的難度：改那間 `replay` 的數值（例如 `hp`、`winAt`、`clicks`、`waves`、`seconds`、`timeLimit`），`npm test` 會檢查出生點、掃描區、下載區有沒有在可走範圍裡。
- `walk` 可以是一個長方形 `[左, 上, 寬, 高]`，也可以是好幾個長方形的陣列。

### 改圖

- `public/assets/atlas/` 放遊戲用的合圖與格子資料，另有房間背景、展覽圖和介面外框等直接讀取的單張圖。`manifest.json` 用同一組素材鍵。
- 更新私有美術資料夾 `art/atlas-input/<素材鍵>.png` 後，跑 `npm run art:pack` 重打包。只有公開 repo 時，這個指令會從現有合圖重建各格。
- 從原圖重做（需要原圖資料夾 `art/`，不在這個 repo）：`npm run art`。只寫檔、不刪檔；想先試就加 `-- --out <暫存資料夾>`。
- 清掉沒用到的舊圖：`npm run art:clean` 先列出來，確定後 `npm run art:clean -- --yes` 才刪。`art/` 永遠不會被刪或覆蓋。

### 重產音檔

- `audio-source/cc0/`、`audio-source/ccby/` 保留場景音樂的來源 MP3。執行 `python3 scripts/audio-optimize.py` 重產網站的 Ogg Opus、備援 MP3 與自製的 FLAC。用 `FFMPEG` 指定 FFmpeg 執行檔。

## 授權

- 程式碼：MIT，著作權人 xMikux（[`LICENSE`](LICENSE)）。
- 文字內容（`public/content/`）：MIT；證據卡引用的報導與公告原文屬於各自來源。
- 美術（`public/assets/`）：All rights reserved。
- 音樂與音效（`public/audio/`）：照各自的授權（CC0 或 CC BY 4.0；`original/` 自製的是 All rights reserved）；每一首的作者、來源與有沒有修改都在 `public/content/shared/credits.json`，遊戲的「關於」頁就是從這個檔案產生的。
- 字型（俐方體 11 號）：SIL OFL 1.1。
- 全部的說明（中英）在 [`ASSETS-LICENSE.md`](ASSETS-LICENSE.md)。

## 部署

`npm run build` 產生 Cloudflare Pages 的靜態輸出 `dist/`（壓縮、拿掉註解、成就文字編碼），`npm run preview` 可在本機預覽。Cloudflare Pages 連這個 GitHub repo，push 到 `main` 就自動建置（建置指令 `npm run build`、輸出資料夾 `dist`）。
