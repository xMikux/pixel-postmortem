# 效能基準與截圖比對

改效能時用的兩個工具，跟這份基準。指令也寫在 [`DEVELOPMENT.md`](../../DEVELOPMENT.md#效能量測與截圖比對)。程式在 `scripts/perf.mjs`、`scripts/shots.mjs`，共用的在 `scripts/perf-lib/`（場景在 `scenes.mjs`）。

## 量測：`npm run perf`

```sh
npm run perf                                        # 全部場景各 3 輪 → test/perf/out/latest.json（不進版本控制）
npm run perf -- lobby-walk plaza --runs 5           # 只跑名字含這些字的場景
npm run perf -- --against test/perf/baseline.json   # 多印一張跟基準的對照表
npm run perf -- --runs 5 --out test/perf/baseline.json   # 重記基準
npm run perf -- --dist                              # 先建置，量 dist/（打包、壓縮過的版本）
```

開 e2e 的伺服器與本機的 headless Chrome（`test/e2e/harness.js`），寫好存檔再載入，走到場景，暖身 1 秒，然後量兩段：

1. **時間**：只開探針（`perf-lib/probe.mjs`，頁面一開始就跑的初始腳本）。
2. **配置**：再開取樣配置分析器與 GC 追蹤（`perf-lib/heap.mjs`）。分析器有負擔，所以跟第一段分開，不會算進幀時間。

每個場景跑 N 輪，每格印的是 N 輪的中位數；第二張表是「(最大 − 最小) ÷ 中位數」。

### 每個數字是什麼

| 欄 | 意思 | 怎麼量 |
|---|---|---|
| 幀平均、p50、p95、max | 每一幀遊戲的 `requestAnimationFrame` callback 花的 JS 時間（毫秒） | 探針包一層 `requestAnimationFrame`，callback 前後用 `performance.now()` 相減，同一個時間戳的 callback 加起來算一幀。只算 JS（包含記錄畫布指令），不含之後的排版、光柵化與合成 |
| rAF/s | 每秒幾次 rAF callback | 同上，callback 數 ÷ 秒數。迴圈停了就是 0 |
| KB/幀 | 每幀配置了多少（KB） | CDP `HeapProfiler.startSampling`（每 4 KB 取一個樣，`includeObjectsCollectedByMinorGC`／`MajorGC` 打開）。取樣配置分析器估的是這段時間總共配置了多少位元組，已經被回收的短命物件也算，不受 GC 什麼時候跑影響；除以這段的幀數。只看堆積大小的增減會被 GC 吃掉，不能用。JSON 的 `topAlloc` 列出配置最多的函式與行號 |
| GC/分、GC ms/分 | 每分鐘 GC 幾次、花多少毫秒（minor 加 major） | Chrome 追蹤（`devtools.timeline`）裡這一頁的 `MinorGC`／`MajorGC` 事件 |
| get/分、set/分 | 每分鐘 `localStorage.getItem`／`setItem` 幾次 | 探針包一層 `Storage.prototype`，只數 `localStorage`。JSON 的 `storageKeys` 分鍵列出，`removePerMin` 也在 JSON |

交叉檢查：每一輪配置段的「取樣估的配置量」跟「GC 回收的量」相差不到 20%（例如 lobby-idle 10 秒 34.6 MB 對 38.1 MB；GC 回收的量也含暖身時留下的物件，所以一定比較多），兩種量法對得上。

### 場景

全部用桌機 1280×800、像素比 1、台北時區。特效等級一律寫死在存檔（`ext.fx.level`）：「自動」會依量到的影格時間升降級，改快了反而換成比較重的等級，前後就不能比。`Math.random` 換成固定種子。

| 場景 | 內容 | 時間段 | 配置段 |
|---|---|---|---|
| `title` | 標題畫面，還沒進遊戲 | 10 秒 | 10 秒 |
| `lobby-idle` | 大廳，站著不動（特效 std） | 10 秒 | 10 秒 |
| `lobby-walk` | 大廳，點地面在 (100, 300)、(530, 292) 之間來回走（`world.js` 的直線檢查與尋路） | 10 秒 | 10 秒 |
| `lobby-hidden` | 大廳，分頁在背景（模擬，見下面的限制） | 10 秒 | 10 秒 |
| `lobby-map` | 大廳，地圖面板打開 | 10 秒 | 10 秒 |
| `plaza-lantern` | 祭典廣場點過燈，加上燈籠時間（網址 `?now=2026-12-08T16:01:30`） | 10 秒 | 10 秒 |
| `devroom` | 開發者的小房間，站在展品前（`?seed=7`） | 10 秒 | 10 秒 |
| `replay` | cluster 的搜尋重播進行中（站著不動，90 秒時限內不會結束） | 10 秒 | 10 秒 |
| `plaza-late-60s` | 後期存檔站在廣場：謝幕前、計時在跑，謝幕前去得到的物件都看過、成就全部解開（存檔與本機備份都有）。以 `test/fixtures/saves/v4-festival-pending.json` 為底 | 60 秒 | 15 秒 |

## 基準（commit `5a4e2e9`，2026-12-14）

Apple M5（10 核）、macOS（Darwin 27.2）、Chrome 159.0.8154.59 headless，`public/`，每個場景 5 輪。完整數字（每一輪、分鍵讀寫、配置最多的位置、GC 細項）在 [`baseline.json`](baseline.json)。

| 場景 | 幀平均 ms | p50 | p95 | max | rAF/s | KB/幀 | GC/分 | GC ms/分 | get/分 | set/分 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| title | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| lobby-idle | 0.829 | 0.8 | 1.0 | 1.9 | 60.0 | 56.4 | 72 | 108 | 131.9 | 12.0 |
| lobby-walk | 0.819 | 0.8 | 1.4 | 4.0 | 60.0 | 51.5 | 60 | 58 | 47.9 | 47.9 |
| lobby-hidden | 0.822 | 0.8 | 1.0 | 1.9 | 60.0 | 55.5 | 66 | 107 | 137.9 | 18.0 |
| lobby-map | 0.858 | 0.8 | 1.1 | 1.8 | 60.0 | 55.7 | 78 | 117 | 131.9 | 12.0 |
| plaza-lantern | 0.958 | 0.9 | 1.2 | 2.3 | 60.1 | 57.0 | 78 | 130 | 299.8 | 6.0 |
| devroom | 1.056 | 1.0 | 1.4 | 2.6 | 60.1 | 82.3 | 102 | 116 | 125.9 | 6.0 |
| replay | 0.888 | 0.9 | 1.3 | 2.2 | 60.0 | 42.8 | 54 | 81 | 120.0 | 0.0 |
| plaza-late-60s | 0.354 | 0.3 | 0.5 | 2.0 | 60.0 | 17.8 | 28 | 47 | 252.0 | 12.0 |

分鍵（每分鐘，中位數）：

| 場景 | `pixel-postmortem-keep` get | `pixel-postmortem-save` get | `pixel-postmortem-save` set |
|---|---:|---:|---:|
| lobby-idle、lobby-map | 120 | 12 | 12 |
| lobby-walk | 0 | 48 | 48 |
| lobby-hidden | 120 | 18 | 18 |
| plaza-lantern | 294 | 6 | 6 |
| devroom | 120 | 6 | 6 |
| replay | 120 | 0 | 0 |
| plaza-late-60s | 240 | 12 | 12 |

每幀配置最多的位置（`topAlloc`，各場景前幾名）：氣氛粒子的 `actorReaction`（`fx-engine/ambient.js:270`，約 9 KB/幀）、`react`（`ambient.js:324`，約 7.5 KB/幀）、`particleShape`（`fx-engine/draw.js:56`，約 5 KB/幀）、`collectObjects`（`render.js:307`）、`paintArrow`（`render-doors.js:73`）。走路時是 `segmentClear`（`world.js:137`，約 104 KB/幀），加上一個記在原生 `next` 底下的約 171 KB/幀（迭代器，沒有 JS 呼叫位置，很可能也是走路的檢查）。

### 雜訊：多大的差才算數

同一台機器、同一份程式連跑 5 輪的變動幅度（(最大 − 最小) ÷ 中位數，各場景裡最大的）：

| 指標 | 雜訊 | 用法 |
|---|---|---|
| 幀平均 | 2～6%；`replay` 是 36% | 差 10% 以上才算改善（`replay` 的幀時間只當參考，看配置量） |
| p50、p95 | `performance.now()` 只到 0.1 ms，會差一格（10～20%） | 只當參考，看幀平均 |
| max | 5～40% | 不要拿來比 |
| KB/幀 | 1～4% | 差 5% 以上就算數 |
| GC/分 | 0～8% | 差 10% 以上 |
| GC ms/分 | 8～29% | 只當參考 |
| rAF/s、get/分、set/分 | 0%（每輪都一樣） | 任何變化都是真的 |

上表是同一次連續跑的變動。**隔一段時間再跑，幀時間會整體漂移**：同一份程式一小時後重跑 `lobby-idle`，幀平均高了 18%（p95 高 45%），配置量、GC 次數、rAF、讀寫次數都在雜訊之內（+0～4%）。所以：

- 配置量、GC 次數、rAF/s、`get`／`set` 次數可以直接跟提交的 `baseline.json` 比。
- 幀時間要前後連著量：先切到改動前的 commit 跑一次（`--out /tmp/before.json`），馬上切回來再跑一次（`--against /tmp/before.json`），不要拿提交的基準比幀時間。

不同機器、不同 Chrome 版本的數字不能直接比（`--against` 會標出在雜訊之內的差，記 `~`）。跑的時候不要同時跑別的重工作（e2e、建置、另一個量測）。

### 限制

- 幀時間只有 JS。Canvas 2D 的光柵化在別的執行緒，`drawImage`、漸層這類的實際繪製成本大多不在這裡。headless Chrome 固定 60 Hz。
- `performance.now()` 在沒有跨來源隔離的頁面只到 0.1 ms（Chrome 會加抖動，平均值不偏，分位數會差一格）。
- 背景分頁是模擬的：headless Chrome 的分頁永遠是 visible（開另一頁蓋過去、把視窗縮小都不會變），所以 `lobby-hidden` 在頁面裡把 `document.visibilityState`／`hidden` 換成 hidden、發 `visibilitychange`。瀏覽器照樣每秒給 60 次 rAF，量到的 rAF/s 是「遊戲自己還要不要畫」：目前是 60（迴圈沒停），B1-a 做完應該是 0。真的瀏覽器在背景分頁本來就幾乎不給 rAF。
- 探針每次 rAF 多配一個小 closure（約 100 位元組），每幀配置量會多這麼一點，前後一樣，不影響比較。
- 原生函式（`next`、`Set`、`(V8 API)`）配置的量算在原生函式自己身上，看不出是誰呼叫的。
- `plaza-late-60s` 的存檔只有 2 個特技（`pdb-fork`、`plaza-stalls`）算達成。每秒檢查時，每個「已達成」的成就／特技都會再呼叫一次 `unlock()`，各讀一次 `pixel-postmortem-keep`，所以真的玩到全部達成的存檔，每秒的 `getItem` 會比這裡多（每多一個達成的，每秒多一次）。
- `replay` 原本用 proddb 的掃描重播，站著不動約 7 秒就被抓到（量到的大半是結果面板），所以改用 cluster 的搜尋重播，這一列是之後單獨重量的（`baseline.json` 的 `note`）。每一輪都記下量完時的場景、重播狀態、面板與對話框（`runs[].end`），確認場景沒有中途結束。
- `lobby-walk` 原本在走路期間每 200 ms 讀一次 `pixelRpg.state`（以及 `clickWorld` 算座標時也會讀），每次都會觸發所有功能的 `snapshot` 掛鉤；舊基準（`5a4e2e9`）裡開發者房間的 `snapshot` 會讀 3 次 `pixel-postmortem-keep`，造成 `get/分` 被灌水成 1,138 次（其中 1,078 次是 `keep`），同時跨 CDP 序列化整個 `state` 物件也會多出約 8 KB/幀的 `innerSerialize`。現在 `probe.mjs` 提供 `__perf.uncounted(fn)`，`walkBackAndForth`、`clickWorld` 與 `readState` 讀 `pixelRpg.state` 時會暫停計算 `localStorage`，且走路迴圈與點擊座標只回傳需要的最小欄位。`baseline.json` 的 `lobby-walk` 一列已重測更新（3 輪，也包含第 1～2 波的存檔與走路最佳化，詳見該列的 `note`）。
- 幀時間受機器負載影響：這台是一般使用中的桌機（量的時候負載約 3～4.5）。配置量、GC 次數與讀寫次數幾乎不受影響。

## 截圖比對：`npm run shots`

```sh
npm run shots -- capture <資料夾> [場景…]
npm run shots -- compare <資料夾A> <資料夾B> [--tolerance N] [--diff <資料夾>]
```

截的場景：`title`、`lobby`（字牌、門墊、氣氛粒子）、`lobby-dialog`（導覽員的對話框）、`lobby-map`、`lobby-bag`（面板）、`travel-map`（從地圖選服務區，走地圖過場播到 1.2 秒）、`plaza-lit`（點過燈，特效 std）、`plaza-lit-high`（特效 high）、`plaza-lantern`（燈籠時間）、`plaza-late`（謝幕前的廣場）、`devroom`（展品高亮，`?seed=7`）、`replay`（搜尋重播的 HUD）、`replay-scan`（掃描重播的 HUD 與橫幅）。

每個場景存每一張看得到的畫布的原始像素（`<場景>.<畫布 id>.png`，`toDataURL`）與整頁（`<場景>.page.png`，含 DOM 的對話框、HUD、面板）。

### 怎麼做到每次一樣

- **時間**：Playwright 的假時鐘（`clock.install`）換掉 `Date`、`performance.now`、`setTimeout`、`setInterval`、`requestAnimationFrame`。開機（自然走的假時間）完成、網路閒置、`document.fonts.ready` 之後暫停在起點加 10 秒，之後只用 `clock.runFor` 推進：每個步驟（按鍵、點擊、等條件）都在固定的假時間發生，所以停在同一幀。起點是 2026-12-14 10:00（台北）；燈籠時間的場景是 2026-12-08 16:01。
- **亂數**：`Math.random` 換成固定種子的 mulberry32，進遊戲前再重設一次種子（開機過程用了幾次亂數都不影響）。
- **畫面**：1280×800、像素比 1、`reducedMotion: no-preference`、台北時區。
- **CSS 動畫與轉場**（不跟假時鐘走）：截整頁時用 `animations: 'disabled'`，`caret: 'hide'`。
- **資源**：等網路閒置與字型載完才暫停時鐘。

證明：沒改程式連截兩次再 `compare`，13 個場景、27 張圖全部 0 個像素不同。反過來把 `COLORS.gold` 從 `#ffcd75` 改成 `#ffcd76`（藍色差 1），`lobby` 有 1094 個像素不同、`plaza-lit` 有 2579 個，結束碼 1。

### 給之後的工作包

1. 改之前（或切回改動前的 commit）：`npm run shots -- capture /tmp/before`，`npm run perf -- <相關場景> --runs 5 --out /tmp/before.json`。
2. 改完：`npm run shots -- capture /tmp/after`、`npm run shots -- compare /tmp/before /tmp/after`，要「全部相同」。畫布呼叫記錄的雜湊變了時附上這段輸出。
3. `npm run perf -- <相關場景> --runs 5 --against /tmp/before.json`，把對照表貼進回報；在雜訊之內（標 `~`）的不算改善。
4. 截圖只在同一台機器、同一個 Chrome 上比；換機器先各截一次當新的基準。
