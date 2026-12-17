# 開發說明

給想在本機跑起來、改內容或改程式的人。遊戲介紹在 [`README.md`](README.md)。

純靜態網站：原生 JS 模組＋Canvas 2D，沒有框架、沒有後端。進度存在瀏覽器的 `localStorage`，網站放在 Cloudflare Pages。設計文件、規格、工作報告與美術原圖不在這個 repo。

專案以前的暫定名稱是 `pixel-rpg`。專案名稱與存檔鍵都已改成 `pixel-postmortem`（`pixel-postmortem-save`、`pixel-postmortem-keep`），舊鍵 `pixel-rpg-save`、`pixel-rpg-keep` 的存檔不會轉移。

## 在電腦上啟動

請用 Node.js 22.13 以上的 22.x、24.x，或 26 以上（跟 `package.json` 的 `engines` 一樣：`^22.13.0 || ^24.0.0 || >=26.0.0`）。

```sh
npm install
npm run dev
```

用瀏覽器開 `http://localhost:8787/`。網址加 `?mute=1` 會關掉聲音。

- 要用手機連進來：先按 `Ctrl+C` 關掉，再執行 `npm run dev -- --ip 0.0.0.0`，手機開 `http://<電腦的區網 IP>:8787/`。
- 想從頭開始：標題畫面按「從頭開始」，或在瀏覽器開發者工具刪掉 `localStorage` 的 `pixel-postmortem-save`。

`npm install` 若提示 `workerd`、`esbuild` 的安裝腳本沒有執行，`npm run dev` 仍可以啟動（2026-12-09 在 macOS 上確認過）；若啟動失敗，執行 `npm install-scripts approve workerd esbuild` 後再裝一次。

## Commit 訊息

執行 `npm run hooks` 啟用 commit 訊息檢查。第一行寫含有中文字的標題就好，不需要英文標題或其他標記。檢查的是 Git 清理掉註解行（依 `core.commentString`／`core.commentChar`，預設 `#`）之後的第一個非空行，所以 `# 中文註解` 不算標題。合併時 Git 自動產生的英文訊息（例如 `Merge branch ...`）會被擋下，請自己改寫成中文標題。

```text
修正地圖在手機上的顯示
```

## 測試與檢查

改完程式依序跑：

```sh
npm run check   # 型別檢查，都是 strict（tsconfig.json：public/js；tsconfig.strict-build.json：scripts/ 與 test/）
npm run lint    # ESLint，error 與 warning 都要維持 0 個（尺寸與複雜度規則也是 error，見 eslint.config.js）
npm test        # vitest：test/unit/ 與 test/content/，不開瀏覽器
```

- `npm test` 只測不碰畫面的部分：`test/unit/` 測程式的規則與行為，`test/content/` 測內容檔、schema、字典、manifest 這類「資料對不對」。共用的 helper 在 `test/helpers/`，範例存檔在 `test/fixtures/`。
- `public/js/` 的檔全部用 strict 檢查（`tsconfig.json`）。新增的 `.js` 檔第一行照樣寫 `// @ts-check`。
- `scripts/` 與 `test/` 只檢查第一行寫了 `// @ts-check` 的檔（`tsconfig.strict-build.json`，有 node 的型別），寫上就有作用，不用另外登記。新的測試檔都要寫；還沒寫的舊測試檔只能變少（`strict-list.test.js` 會數）。
- 隱私測試會從 `PIXEL_POSTMORTEM_DENYLIST` 環境變數讀取私有清單的路徑，也支援舊的 `PIXEL_RPG_DENYLIST` 環境變數。兩者都未設定時，會讀取 repo 根目錄的 `.denylist-path`。此檔已被 Git 忽略，只需填一行清單的絕對路徑，也可用 `~` 代表家目錄。沒有清單檔時，依賴清單的檢查會自動略過。
- 清單的 `fragments` 欄位是選填的字串陣列。開發者房間測試會比對這些片段與內建的通用樣本。

測試檔依主題命名（★ 在 `test/content/`，其他在 `test/unit/`）：

| 主題 | 檔 |
|---|---|
| 內容與載入 | `content.test.js`★（門、走得到、漏字、圖在 manifest、卡片來源有原文與 Wayback）、`content-load.test.js`★（多檔合併、命名空間）、`schema.test.js`★（JSON Schema、`types/content.d.ts` 是最新的）、`credits.test.js`★、`privacy.test.js`★、`privacy.test.js`（私有清單讀取） |
| 功能模組機制 | `features.test.js`、`hook-order.test.js`、`core-independence.test.js`、`layers.test.js`（engine／game／ui 三層的 import 方向）、`registry-dispatch.test.js`（掛鉤的分派表：只呼叫有實作的模組、依場景快取） |
| 存檔與進度 | `save.test.js`、`save-ext.test.js`、`save-migrate.test.js`、`save-preferences.test.js`（「從頭開始」保留的設定由功能模組宣告，結果跟以前寫死的表一樣）、`save-guard.test.js`（新版存檔唯讀、寫入前看版本）、`save-limits.test.js`（存不下時保留上一次）、`save-writes.test.js`（寫得少，但內容、回傳值、跨分頁的安全不變）、`save-merge.test.js`（開始遊戲、回標題時各模組的存檔合成一次寫入）、`save-warnings.test.js`（讀寫出錯在主控台警告一次）、`defense-progress.test.js`、`progress.test.js` |
| 字典 | `i18n.test.js`★、`i18n-zh.test.js`★、`i18n-en.test.js`★、`en-wording.test.js`★（英文用字：單複數、沒有中文、句尾句點）、`version-names.test.js`★（兩個版本叫「多人版／單人版」、金額寫 US$） |
| 世界與操作 | `world.test.js`、`walk-trajectory.test.js`（走路碰撞與尋路的結果跟改寫前逐位元相同）、`pathfind.test.js`、`movement.test.js`（每一幀的角色移動：鍵盤、搖桿、牆、點擊移動的到達與卡住）、`frame.test.js`（每幀更新的掛鉤時序、到達與調查）、`frame-guard.test.js`（一幀出錯照樣排下一幀，連錯才停）、`game-loop-errors.test.js`（遊戲迴圈連錯 3 次回標題）、`game-loop-hidden.test.js`（分頁在背景時不排下一幀、不會有兩條 rAF 鏈）、`travel-guard.test.js`（過場哪一步出錯都不卡住）、`busy-lock.test.js`（過場、重播結算、點燈重疊時不會互相解鎖）、`leave-timers.test.js`（離開場景、回標題時不留下計時器）、`labels.test.js`、`runner.test.js`、`dialog.test.js`、`ui-input.test.js`、`ui-panels.test.js`（對話框打字、面板的關閉鈕與焦點）、`spacing.test.js`★（可互動物件的間距）、`arrival-guard.test.js`（剛換完場景先不接受調查）、`layout.test.js`、`layout-mobile.test.js`、`panels.test.js`、`sheet-exit.test.js`（面板只留一個關閉出口）、`panel-classes.test.js`（面板種類的 class 加在外框上，樣式表不靠 `:has()`）、`sheet-dom.test.js`（拿卡、地圖、背包等面板畫出來的 DOM）、`shared-utils.test.js`、`strict-list.test.js`、`a11y-focus.test.js`（鍵盤：面板裡 Tab 繞圈、角色格用方向鍵） |
| 美術 | `art.test.js`★、`art-wiring.test.js`★、`atlas.test.js`★、`sprites-atlas.test.js`、`sprites-staged.test.js`（圖分批載：格子用到才切、載不到會再試）、`scene-sprites.test.js`★（每個場景要哪些圖、進場景前等圖）、`motion-pose.test.js`（角色動作逐幀的姿勢）、`motion-ambient.test.js`（備用氣氛粒子：不等長的 dt、生命週期、可重現）、`load-errors.test.js`（圖載不到時合成一則警告）、`tags.test.js`（根因與防守共用的字牌） |
| 重播與關卡 | `replay.test.js`、`replay-feature.test.js`（重播結算與 HUD）、`levels.test.js`、`pacing.test.js`、`egg-props.test.js` |
| 粒子、音樂與畫面 | `fx.test.js`、`fx-burst.test.js`（互動特效）、`fx-feature.test.js`（特效模組接上遊戲）、`fx-level.test.js`、`fx-dom.test.js`（特效設定與拿卡星星的 DOM）、`fx-hotpath.test.js`（特效引擎每幀的狀態與畫面呼叫跟改寫前相同）、`float-colors.test.js`（浮字的顏色是 Canvas 認得的色碼）、`context-guards.test.js`（拿不到 2D context 時不丟錯）、`particle-canvas.test.js`（氣氛粒子、特效粒子與小字牌的畫布呼叫）、`audio.test.js`、`audio-calls.test.js`（播放器對 Web Audio 的呼叫記錄）、`audio-lifecycle.test.js`（播放器建立、停止與結束的時機）、`music-feature.test.js`、`music-dom.test.js`（素材來源與音量設定的 DOM）、`music-rerender.test.js`（換場景時不重畫沒變的素材來源、關掉的面板不再更新）、`mu1.test.js`（自製音樂）、`mu1-jukebox.test.js`（點唱機）、`intro.test.js`、`intro-guard.test.js`（開場動畫出錯時遮罩不留下）、`travelmap.test.js`、`travelmap-stations.test.js`（地圖版面與每一站）、`travelmap-draw.test.js`（過場地圖逐幀的畫面記錄）、`display.test.js`、`background-effects.test.js`、`stylesheets.test.js`★（樣式表分段載：載好才算、順序、載不到會再試、入口頁的標記）、`stylesheet-init.test.js`（功能模組的 init 不接樣式表） |
| 成就與收集 | `achievements.test.js`、`achicons.test.js`、`ach-toast-queue.test.js`、`feats.test.js`、`collection.test.js`、`eggs.test.js`、`eggs-hooks.test.js`（彩蛋的掛鉤）、`eggs-book.test.js`、`egg-book-dom.test.js`（圖鑑道具頁的 DOM）、`collection-prizes-dom.test.js`（祭典獎品頁的 DOM） |
| 攤位與獎品 | `stalls.test.js`、`prizes.test.js`、`gacha-omikuji.test.js`、`lobbyscan.test.js`、`doors.test.js` |
| 祭典廣場與後段房間 | `plaza.test.js`、`festival.test.js`、`festival-plaza.test.js`（紀念碑與第一次謝幕）、`festival-light.test.js`（點燈的時間軸）、`festival-night-cache.test.js`（點燈的夜色快取停畫後釋放、重做出來一樣）、`festival-render.test.js`（名牌的顯示與繪製順序）、`festival-sfx.test.js`（點燈音效）、`festival-skip.test.js`（略過點燈動畫）、`festival-welcome.test.js`（點燈後的歡迎詞）、`event1208.test.js`、`event1208-close.test.js`（紀錄面板不管怎麼關，存檔與解開成就都只做一次）、`plaza-layout.test.js`、`festival-state.test.js`、`causes.test.js`、`defense.test.js`、`sanctum.test.js`、`letter.test.js`（神域的信、謝幕與離場條件）、`rooms.test.js`、`plaza-wrench.test.js`（地上的扳手）、`afterword.test.js`（彩蛋全找齊後管理員換一句；彩蛋、成就、收集的總數） |
| 開發者的小房間 | `devroom*.test.js`、`dr6.test.js`、`creature-draw-calls.test.js`（小龍與謊言、真相的畫布呼叫記錄）、`devroom-data.test.js`★、`lies.test.js`、`stats-board.test.js`（即時統計看板：回應驗證、定時讀取、限流冷卻、面板離開就停）、`stats-board-cooldown.test.js`（看板的限流冷卻與等待文案）、`stats-board-names.test.js`（看板事件的顯示名稱與文案） |
| 建置與其他 | `build.test.js`、`assets.test.js`（單張圖的雜湊網址、無損 WebP 逐像素相同）、`title-font.test.js`★（標題字與標題字型子集）、`game-font.test.js`★（分段字型沒有缺字）、`content-bundle.test.js`（發行版的內容合成檔、進場景前才載的那幾包）、`js-chunks.test.js`（程式分包後的檔名與入口）、`lazy-content.test.js`（開機時的內容跟完整的內容，房間以外算出來一樣）、`lazy-features.test.js`（主程式 import 不到晚載的模組、薄殼換成完整的模組）、`scene-chunks.test.js`（那一包的兩半、載不到與重試）、`game-lazy.test.js`（存檔停在那種場景時的開機）、`analytics-lazy.test.js`、`build-version.test.js`、`security-headers.test.js`（CSP 的行內腳本雜湊、沒有行內樣式）、`analytics.test.js`、`rn1.test.js`（遊戲名稱、第一次開的語言）、`title-entry.test.js`（開始／繼續只進一次）、`title-enter-error.test.js`（進場出錯回到可以再按的標題）、`title-listeners.test.js`（標題畫面的監聽只在標題畫面掛著）、`boot-errors.test.js`（開機出錯顯示失敗訊息與重新整理鈕）、`feedback.test.js`（意見回饋的網址、開放時間、連結的顯示與到期）、`source-link.test.js`（「關於」與標題畫面的原始碼連結）、`console-note.test.js`（主控台的招呼與 `pixelRpg`） |

### 瀏覽器走查

```sh
npm run e2e                  # 對 public/ 跑全部路線
npm run e2e -- plaza         # 只跑名字含 plaza 的路線
npm run e2e -- --dist        # 先建置，再對 dist/ 跑
npm run e2e -- --jobs 1      # 依檔名順序逐條跑
```

- 用本機的 Chrome（headless，`--mute-audio`，網址帶 `?mute=1`）；路徑可以用環境變數 `E2E_CHROME` 指定。伺服器與 Chrome 都由 `test/e2e/harness.js` 自己開、只用記下的 PID 關。
- 預設依可用的 CPU 核心數並行，最多 4 條。用 `--jobs N` 指定同時跑幾條。每條路線各用自己的瀏覽器 context，共用一個 Chrome。WebKit 冒煙路線用自己的瀏覽器。路線完成時印出結果，最後列出所有失敗的路線。
- 路線放 `test/e2e/routes/NN-名稱.js`，檔案可匯出一條路線或一組彼此獨立的路線。每條路線用真的滑鼠與鍵盤玩，最後檢查存檔欄位與頁面有沒有錯誤。截圖預設放 `test/e2e/out/`（不進版本控制）。
- Simple Analytics 的網域一律攔下，不連到外面；開發者房間的統計看板在正式網站以外不會自己連線（用示範資料），`stats-board` 路線注入讀取函式，再對看板的網址回 `test/fixtures/simple-analytics.json` 或失敗。
- 每條路線都順便看「要用時才載的樣式表有沒有趕在畫面出現之前載好」（`harness.js` 的 `watchStyles`）：畫面上看得到的元素符合某張還沒載好的樣式表的規則，就當成頁面錯誤。新的面板用到晚載的樣式表卻沒有先等，路線會失敗。
- 進場景前才載的程式與內容由 `lazy-devroom` 路線看：從大廳開始不下載小房間那一包、存檔停在小房間的冷啟動、那一包很慢（留在原地顯示載入中）、載不到（顯示載入失敗，再試一次就進得去）。它用的網址開發版與發行版不同，路線裡兩種都認。
- 比較慢，所以不併進 `npm test`。

### 效能量測與截圖比對

改效能（存檔、遊戲迴圈、畫面、粒子）時用這兩個指令證明「變快了」與「畫面沒變」。跟 e2e 一樣自己開伺服器與 headless Chrome、攔統計、靜音，也比較慢，不併進 `npm test`。

```sh
npm run perf                                   # 全部場景各跑 3 輪，寫 test/perf/out/latest.json
npm run perf -- lobby plaza --runs 5           # 只跑名字含 lobby、plaza 的場景，各 5 輪
npm run perf -- --against test/perf/baseline.json   # 再印一張跟基準的對照表
npm run shots -- capture /tmp/shots-before     # 截一組固定的畫面
npm run shots -- compare /tmp/shots-before /tmp/shots-after   # 逐像素比對；有不同就結束碼 1
```

- `perf` 量每個場景的每幀 JS 時間（平均、p50、p95、最大）、每秒 rAF 次數、每幀配置量、GC 次數與時間、`localStorage` 的 `getItem`／`setItem` 次數（也分鍵）。場景、量法、雜訊大小與目前的數字在 [`test/perf/README.md`](test/perf/README.md)，基準是 `test/perf/baseline.json`。
- `shots` 用假時鐘（Playwright 的 `clock`）與固定種子的 `Math.random`，同一份程式每次截出來逐像素相同。每個場景存每一張看得到的畫布的原始像素（`<場景>.<畫布>.png`）與整頁（`<場景>.page.png`）。比對不同時寫差異圖到 `<資料夾B>-diff/`；`--tolerance N` 容許每個通道差 N（預設 0）。
- 畫布呼叫記錄的雜湊變了，就在改動前後各 `capture` 一次再 `compare`，附上「全部相同」的結果。
- 幀時間會隨機器負載整體漂移（同一份程式隔一小時差到 18%），要比幀時間就在改動前後連著各跑一次；配置量、GC、rAF 與讀寫次數可以直接跟 `baseline.json` 比。
- `node scripts/first-load.mjs` 量第一次開（沒有快取）到「開始」可以按之前下載了幾個請求、多少位元組，再量標題靜下來、按下去進到遊戲時的累計；預設先建置再量 `dist/`，`--dev` 量 `public/`，`--json <檔>` 存數字。量 `dist/` 時另外列出 `js/` 與 `bundle/` 每個檔多大、是第一次造訪就下載還是進場景前才載。改了開機要載的東西就前後各跑一次。
- 兩個指令都只讀 `public/`，不改遊戲；特效等級寫死在存檔裡（不用自動），燈籠時間用網址的 `?now=` 或假時鐘。

## 檔案在哪裡

先看誰負責這段行為，再看誰依賴它。`engine/` 提供不依賴遊戲規則的繪圖、輸入、幾何等機制，只引入 `engine/`。`game/` 放即使移除某一功能仍需要的核心流程、存檔、載入，以及多個獨立功能或核心畫面共用的遊戲規則。`game/features/` 放掛鉤入口及該功能專用的規則、畫法、面板與資料來源，入口可留在 `features/x.js`，多檔實作集中到 `features/x/`，純規則與 DOM 分檔。`ui/` 放核心畫面與共用介面元件。判斷共用時看正式遊戲的呼叫者，同一功能的子檔算一個，測試與離線腳本不算。`game/` 核心與 `ui/` 不引入 `features/`，功能只可直接共用 `ui/panel-controls.js` 這個 UI 例外。根目錄 `main.js` 與 `game.js` 負責組裝，外層只由 `main.js` 引入 `features/index.js`。晚載功能要分清開機需要的查詢與進場才用的實作。

| 路徑 | 內容 |
|---|---|
| `public/index.html`、`public/css/` | 頁面與樣式。配色、字型、外框共用 `css/tokens.css`；各功能模組有自己的樣式表。哪幾張一開始就載、哪幾張要用時才載，寫在 `index.html`（見「載入的順序」） |
| `public/js/main.js`、`public/js/game.js` | 開機（讀內容與字典 → 標題 → 遊戲）與遊戲本體（場景、存檔、遊戲迴圈） |
| `public/js/engine/` | 引擎：畫面（`render.js`；字牌在 `render-tags.js`，縮放與鏡頭在 `render-layout.js`，斜線區與倒數字牌在 `render-zones.js`；功能模組專屬的畫法用 `view.layers` 插進 `drawScene` 的固定步驟，例如重播的 `features/replay/draw.js`）、場景規則（`world.js`）、尋路、輸入、虛擬搖桿、音訊、字典、共用小工具。不 import 其他層 |
| `public/js/game/` | 核心流程與共用規則（移除任一功能仍需要的，或多個功能、核心畫面共用的）：`progress.js`（章節順序、哪扇門開、證據卡）、`save.js`（存檔與轉換）、`content.js`（內容檔合併）、`content-bundle.js`（發行版的內容合成檔）、`scene-chunks.js`（進場景前才載的那一包）、`registry.js`（功能模組的掛載點）；遊戲迴圈拆出來的 `frame.js`（每一幀的更新）、`loop.js`（排下一幀；分頁在背景、面板開著時停下來）、`movement.js`（角色移動）、`actions.js`（調查、說話、進門、收證據卡）、`travel.js`（換場景）、`busy.js`（`ctx.busy` 的計數鎖）、`toys.js`（小玩具）；多個功能共用的純函式規則 `devroom/progress.js`（小房間的旗標與存檔整理，圖鑑也讀）、`eggs.js`、`lies.js`、`prizes.js`、`travelmap.js`、`festival-state.js`、`defense-progress.js`；意見回饋入口 `feedback.js`、`feedback-link.js`；`query.js`（網址參數）、`build-info.js`（建置版本資訊） |
| `public/js/game/features/` | 功能模組，清單在 `index.js`：重播、走地圖、影響與根因、換你防守、祭典廣場、成就、彩蛋、攤位、音樂、特效、匿名統計等。掛鉤入口放 `features/<功能>.js`，只有這個功能用的規則、畫法、面板放在旁邊，多檔的集中到 `features/<功能>/`（例如開發者的小房間在 `features/devroom/`，含晚載的製作紀錄面板 `devroom-making.js` 與統計看板的讀取 `stats-board.js`，純函式規則在 `rules/`：薄殼、門與「關於」共用的入口規則 `access.js` 跟著主程式，翻頁、告示板、展示、謊言、木箱、小龍各一個檔，進房間前才載（木箱動畫的 `crate.js` 薄殼的狀態快照也用，所以留在主程式）；開場動畫的規則與像素字畫法在 `features/intro/rules.js`、`logo.js`；重播的狀態機與畫法在 `features/replay/rules.js`、`draw.js`，入口仍是 `features/replay.js`） |
| `public/js/ui/` | 標題畫面、HUD、對話框、面板（證據卡、背包、地圖、設定） |
| `public/js/tools/editor/` | 場景編輯器（只在開發版，`?edit=1`；建置時不帶） |
| `public/content/index.json` | 起點、章節順序（`flow`）、要載入的房間、資料檔與共用字典 |
| `public/content/rooms/<房間>/` | 同一房間的 `scene.json`（物件、門、重播）、`zh-TW.json`、`en.json` 與專屬資料 |
| `public/content/shared/` | 跨房間的資料（`data/`，例如證據卡與來源 `cards.json`）、共用字典（`i18n/<語言>/`）、音樂與字型的出處（`credits.json`） |
| `public/content/schema/` | 內容檔的 JSON Schema；`types/content.d.ts` 由它產生（`node scripts/content-types.mjs`） |
| `public/assets/`、`public/fonts/` | 美術成品（合圖在 `assets/atlas/`，鍵登記在 `assets/manifest.json`）與字型 |
| `public/audio/cc0/`、`public/audio/ccby/`、`public/audio/original/` | 可以散布的音樂與音效。`original/` 是用 `scripts/chiptune.mjs` 自己合成的；來源與授權在 `public/content/shared/credits.json`，`public/audio/CREDITS.md` 記轉檔做法 |
| `types/` | 型別定義（不部署） |
| `scripts/` | 建置（`build.mjs`、`js-chunks.mjs`、`build-version.mjs`）、字型（`game-font.sh`、`title-font.sh`、`font-chars.mjs`）、美術後製（`art-*.py`）、音檔（`audio-optimize.py`、`chiptune.mjs`）、分享圖（`og-image.mjs`）、效能量測與截圖比對（`perf.mjs`、`shots.mjs`，共用的在 `perf-lib/`）、第一次開要下載多少（`first-load.mjs`） |
| `test/` | `unit/`、`content/`、`e2e/`、`helpers/`、`fixtures/`；`perf/` 放效能基準（`baseline.json`）與說明 |
| `report/` | 書面報告的 Typst 原始檔。跟遊戲無關，遊戲與建置都不讀它。用 `typst compile report/pixel-postmortem-report.typ` 編譯，首次編譯需要連網下載套件，使用的是 macOS 內建字型 |

## 改內容

- 加場景或物件時，編輯 `public/content/rooms/<房間>/scene.json`，文字寫成鍵名（例如 `"label": "obj.guide.label"`），再到同資料夾的雙語字典補上那個鍵。新房間要加進 `index.json` 的 `rooms`；要排進章節順序就加進 `flow`。`npm test` 會檢查漏字、門的目的地及物件是否走得到。
- 新的內容檔第一個欄位寫 `"$schema"`，指到 `public/content/schema/` 對應的檔。
- 擺位可以用遊戲內編輯器調：`npm run dev` 後開 `http://localhost:8787/?mute=1&edit=1`，拖好後匯出 JSON 貼回 `scene.json`。
- 物件的欄位：`sprite`（manifest 的鍵，`"none"` 表示背景已經畫了，只畫金色圈）、`x`、`y`（圖的底部中心）、`label`、`lines`（依序說的話）、`speaker`／`portrait`（對話框的名牌與頭像）、`verb`（`talk` 時按鈕寫「說話」）、`door: { to, at }`（通往哪個場景、抵達點）、`foot: [寬, 高]`（腳下擋路的範圍，預設 20×8）、`solid: false`（不擋路）。
- 門加 `requires: "<房間>"` 表示那間解開才開；`door: { soon: true }` 是還沒做的門，只說 `lines`。
- 改重播的難度：改那間 `replay` 的數值（例如 `hp`、`winAt`、`clicks`、`waves`、`seconds`、`timeLimit`），`npm test` 會檢查出生點、掃描區、下載區有沒有在可走範圍裡。
- `walk` 可以是一個長方形 `[左, 上, 寬, 高]`，也可以是好幾個長方形的陣列。
- 用到遊戲裡還沒出現過的字（新的漢字或符號）時，執行 `sh scripts/game-font.sh` 重產分段字型（見「建置與部署」）；`game-font.test.js` 會提醒。
- 字放在自己的子樹：場景用 `scene.<場景 id>.*`、`replay.<場景 id>.*`，物件用 `obj.<物件名>.*`，功能本身的字用 `<功能 id>.*`。同一個鍵出現在兩個檔，測試會擋下來。

## 改圖

- `public/assets/atlas/` 放遊戲用的合圖與格子資料，另有房間背景、展覽圖和介面外框等直接讀取的單張圖。`manifest.json` 用同一組素材鍵。單張圖照樣放 PNG，建置時才轉 WebP（見「建置與部署」）；程式裡要組圖片網址就用 `assetUrl()`。
- 更新私有美術資料夾 `art/atlas-input/<素材鍵>.png` 後，跑 `npm run art:pack` 重打包。只有公開 repo 時，這個指令會從現有合圖重建各格。
- 從原圖重做（需要原圖資料夾 `art/`，不在這個 repo）：`npm run art`。只寫檔、不刪檔；想先試就加 `-- --out <暫存資料夾>`。
- 清掉沒用到的舊圖：`npm run art:clean` 先列出來，確定後 `npm run art:clean -- --yes` 才刪。`art/` 永遠不會被刪或覆蓋。

## 重產音檔

`audio-source/cc0/`、`audio-source/ccby/` 保留場景音樂的來源 MP3。執行 `python3 scripts/audio-optimize.py` 重產網站的 Ogg Opus 與備援 MP3（含自製音樂與音效）。加上 `--compare` 可在 `docs/audio-compare/original/` 產生自製曲目轉檔前後的無損試聽檔。用環境變數 `FFMPEG` 指定 FFmpeg 執行檔。

## 載入的順序

第一次開的人要先看到標題、按得到「開始」，所以開機只載標題要的東西，其他的分段載。每一段都是「先載好才顯示」，畫面不會先露出空的房間或沒有樣式的面板。

| 什麼時候 | 載什麼 |
|---|---|
| 開機 | 內容與字典、標題字型、一開始就要的五張樣式表（`tokens`、`game`、`version`、`fx`、`music`）、標題用的兩張合圖（角色、介面）。三樣同時下載，互不等待 |
| 標題出來、瀏覽器閒下來 | 存檔所在的場景的圖、遊戲畫面的樣式表（按「開始」就不用再等） |
| 按「開始」／「繼續」 | 等上面那些到齊（`game.ready`）與完整字型，才換到遊戲畫面 |
| 到了一個場景、閒下來 | 主線下一間的圖與樣式表 |
| 換場景（`game/travel.js` 的 `travel`） | 等目的地的圖與樣式表到齊才開始過場；等超過 0.4 秒顯示「載入中」，最多等 12 秒 |
| 要進開發者的小房間 | 先等它的程式與內容（見下面「進場景前才載的程式與內容」），再等它的圖與樣式表。存檔停在小房間就在開機那一段等；看得到後台門、或主線下一間是它，閒下來時先載 |

- **圖**（`engine/sprites.js`）：`openSprites` 只讀圖檔清單，`sprites.load(鍵)` 才下載那些鍵所在的合圖或單張圖；合圖的格子第一次用到才切。同步的讀法（`frame`、`imageUrl`…）都照舊，圖還沒到就當作沒有圖、順便在背景開始載。哪個場景要哪些圖由 `game/travel.js` 的 `spritePlan` 從內容檔算（只有一個場景提到的合圖、單張圖算那個場景的，其他的進遊戲就載），內容檔加了新圖不用另外登記。
- **樣式表**（`engine/dom.js`）：`index.html` 裡寫成 `<link>` 的是一開始就要的；其他的寫成 `<meta name="stylesheet" content="/css/….css" data-when="…">`，標出它在層疊裡的位置與什麼時候要載好：`game`（進遊戲前）、`travel`（換場景前）、`scene:<場景 id>`（進那個場景前，可以寫好幾個）。`ensureStylesheet` 把 `<link>` 接在自己的標記後面，回傳的 Promise 載好才完成；`ensureStylesheets(時機)` 載標了那些時機的，都載好了回傳 `null`。
- 新增一張樣式表：在 `index.html` 加一個標記（位置就是層疊順序）、寫上時機，不用改程式。面板跟著某個場景走，就標 `scene:<場景>`，換場景時會先等；在別的畫面也開得了的面板（例如標題上的「成就」）用 `whenStyled(時機, 顯示)`，樣式表到了才顯示。標題畫面就看得到的東西要放在一開始就載的那五張裡。
- **載不到**：圖由 `sprites` 合成一則警告，那張先不畫，之後每 5 秒被用到時再試一次，下次進場景也會再試；樣式表在主控台說一次、拿掉壞掉的 `<link>`，下次要用時重新載。兩種都不擋遊戲，也不用重新整理。
- 自動化要等東西載完：`pixelRpg.state.loading` 是 `true` 表示還有圖、樣式表或進場景前才載的程式與內容在載（`shots`、`perf` 等它變 `false` 才讓假時鐘往前走）。

### 進場景前才載的程式與內容

開發者的小房間謝幕之後才進得去，它的程式與內容不放在第一次下載裡。做法分兩半，進場景前同時開始載、都到了才算好（`game/scene-chunks.js`），等的地方就是上面那個「進場景前等到齊」（`loadSceneAssets`），沒有另一條載入的路：

- **內容**（`game/content-bundle.js` 的 `LAZY_CONTENT`）：列出那一包有哪些檔，以及每個檔在開機時留下哪些欄位——只留房間以外也會讀的（收集進度、匿名統計認得的 id、後台門、標題「關於」的捷徑、地圖上的房間名字）。開機時 `content.devroom` 與字典就只有這些；進房間前載完整的檔，`mergeLazyContent` 就地併進 `content` 與字典（`engine/i18n.js` 的 `extendDict`，字典與量字快取跟著失效）。場景檔 `scene.json` 整個留在開機那一份。發行版的核心合成檔在建置時裁好，完整的另外打成 `bundle/devroom-<雜湊>.json`；開發版讀的是原本的檔，開機時由 `coreFetcher` 裁成一樣的內容，所以兩邊開機後的狀態相同。
- **程式**（`game/features/index.js` 的 `lazyFeatures`）：功能清單裡 `devroom` 的位置先放薄殼 `features/devroom/shell.js`，只做人不在房間也要做的事（「關於」的捷徑、開始遊戲時補發成就、小龍的換裝、`pixelRpg.state` 的 `devroom` 欄位）；`import('./devroom.js')` 載到之後用 `registry.replace` 換成完整的模組，位置與呼叫順序不變。
- **什麼時候載**：換場景到小房間前（`travel`）；存檔停在小房間時進遊戲前（`game.ready`，標題閒置時就先載；「關於」的捷徑也走這條）；閒下來時，看得到通往它的門（`preloadDoorScenes`）或主線下一間是它。
- **載不到**：原因在主控台說一次。換場景時留在原地、提示條顯示載入失敗，再走一次門會重載；開機時留在標題、顯示載入失敗，再按一次會重載。已經到的那一半不重載。發行版的內容合成檔載不到會先退回一個一個讀。
- **要讓別的模組晚載**：它的掛鉤要嘛只在自己的場景跑（宣告 `scenes`），要嘛每個場景都要跑的那幾個放進薄殼、結果跟整個模組在的時候一樣；別的模組不能 import 它；它存在存檔裡的資料薄殼不能改。薄殼與留在主程式的檔不能 import 晚載的檔（`lazy-features.test.js` 會檢查），房間以外讀的內容欄位要列在 `LAZY_CONTENT`（`lazy-content.test.js` 會拿開機時的內容跟完整的比）。

## 建置與部署

```sh
npm run build     # 產生 dist/：esbuild 打包 JS（主程式一個檔，進場景前才載的各一個檔）、壓縮 CSS／HTML／JSON、拿掉註解、成就文字編碼
npm run preview   # 先建置，再在本機 8788 埠提供 dist/
```

- 程式、樣式、音檔、合圖、單張圖、字型與內容合成檔在 `dist/` 都改成帶內容雜湊的檔名；`_headers` 裡列的目錄（音檔、合圖、單張圖、字型、內容合成檔）是一年 `immutable`，這些目錄裡只放帶雜湊的檔；建置時再替 `dist/_headers` 加上 `js/`、`css/` 同樣的規則（開發時 `public/js`、`public/css` 是固定檔名，不加）。`build.test.js` 會重算雜湊比對；`index.html`、`content/`、`assets/manifest.json` 每次都向伺服器確認。
- `_headers` 最上面的 `/*` 是每一頁的安全標頭（CSP、`X-Frame-Options: DENY` 等）。CSP 只用 sha256 放行 `index.html` 的 `sa_event` 行內腳本，改了那段要一起改雜湊（`security-headers.test.js` 比對原始檔，`build.test.js` 比對建置後的兩個入口頁）；頁面不寫行內樣式（404 頁的樣式在 `public/404.css`），所以 `style-src` 沒有 `'unsafe-inline'`。
- 程式用 esbuild 的 `splitting` 分包（`scripts/build.mjs`、`scripts/js-chunks.mjs`）：`js/main-<雜湊>.js` 是入口頁唯一載的程式檔，開機要的全在裡面；程式裡用 `import()` 載的模組各自一個檔（`js/devroom-<雜湊>.js`、`js/devroom-making-<雜湊>.js`），呼叫時才下載。晚載的檔從主程式 import 共用的東西；建置時讓每個晚載的入口都先 import 主入口，共用的模組才不會被另外抽成一個開機就要多抓的檔。這幾個檔互相引用成一圈（主程式裡有晚載那包的網址），所以檔名的雜湊整組共用一個，照全部的內容算：任何一個檔變了，整組都換名字。
- 開機少幾個請求：圖檔清單在建置時直接放進程式（`__MANIFEST__`，開發版照樣讀 `assets/manifest.json`；`dist/` 裡那個檔留給測試與工具查，遊戲不讀）；標題用的兩張合圖（資料檔與圖）在兩個入口 HTML 用 `<link rel="preload">` 跟內容合成檔一起提早下載；一開始就要的五張樣式表合成一張 `css/core-<雜湊>.css`，其他的各自一張、要用時才載（見「載入的順序」）。
- 單張圖（`public/assets/` 底下合圖以外的 PNG）與合圖（`assets/atlas/`）在建置時用 sharp 轉成無損 WebP，單張圖放到 `assets/hashed/`、合圖放到 `assets/atlas/hashed/`，並逐像素比對、解回來跟原圖不同就建置失敗；轉完沒有變小的留 PNG。轉好的檔完全相同的單張圖只輸出一份（照路徑排序的第一張），其他路徑都指到它。sharp 是 Apache-2.0，內含的 libvips 是 LGPL-3.0，只在建置時用，不隨網站散布。`public/` 裡的原圖不動。
- 程式裡組圖片網址時包一層 `assetUrl()`（`js/engine/assets.js`）：開發版照原樣，發行版換成雜湊檔名。小房間面板裡展示的大圖（`assets/devroom/` 底下）只有小房間的程式會查，它們的對照表不放主程式，跟著小房間那一包（`features/devroom/ui.js` 的 `imageUrl`）；房間背景跟其中幾張是同一個檔，被指到的那幾筆主程式也留一份。CSS、`index.html` 與 `manifest.json` 裡的 `/assets/….png` 由建置自動換掉。`og-image*.png`、`favicon-32.png`、`apple-touch-icon.png` 放在根目錄，外部會直接抓固定網址，不改名。
- `content/` 底下的 JSON 在建置時另外合成 `bundle/content-<雜湊>.json`，開機只下載這一個（`js/game/content-bundle.js`），兩個入口 HTML 也用 `<link rel="preload" as="fetch" crossorigin>` 提早下載它；個別的檔照樣放在 `content/`，合成檔載不到時退回去讀。開發版沒有合成檔，一個一個讀。進場景前才載的內容（目前是開發者的小房間）在這個檔裡只留房間以外要的欄位，完整的另外打成 `bundle/devroom-<雜湊>.json`，進房間前才抓、入口頁不預載。
- 俐方體分成兩段：`fonts/Cubic_11-game.woff2` 是遊戲畫面用得到的字（內容檔、字典、HTML、CSS 與程式裡的字串，開機就下載），`fonts/Cubic_11-other.woff2` 是其他的字（暱稱打了遊戲沒用過的字才下載）。兩段都從 Cubic 11 衍生，同樣 SIL OFL 1.1。`css/tokens.css` 用 `unicode-range` 分開兩段，範圍由 `sh scripts/game-font.sh` 跟字型一起產生（需要 Python 3；fonttools 裝在暫存的 venv，做完就刪）。完整的 `fonts/Cubic_11.woff2` 照樣放著，頁面不直接載入。
- 標題畫面的 h1 直接寫在 `index.html`，用只含標題字元的小字型 `fonts/Cubic_11-title.woff2`（從 Cubic 11 衍生，同樣 SIL OFL 1.1）。改了 `game.title` 就要同時改 h1，並執行 `sh scripts/title-font.sh` 重產這個字型（需要 Python 3；fonttools 裝在暫存的 venv，做完就刪）。`title-font.test.js` 會檢查。

Cloudflare Pages 連著這個 GitHub repo，push 到 `main` 就自動建置部署（建置指令 `npm run build`、輸出資料夾 `dist`）。編輯器與 JSON Schema 不會進 `dist/`。

## 授權

見 [`README.md`](README.md#授權與致謝) 與 [`ASSETS-LICENSE.md`](ASSETS-LICENSE.md)。
