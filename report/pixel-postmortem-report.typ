// Zeabur 2026 年兩次資安事件案例分析（公開版）
// 作者：Max、willson、ymz。相關作品：像素 RPG「Pixel Postmortem」https://pixel-postmortem.pages.dev
// 編譯：typst compile pixel-postmortem-report.typ pixel-postmortem-report.pdf

#import "@preview/fletcher:0.5.8" as fletcher: diagram, node, edge

// ───────────────────────── 版面
#set document(title: "Zeabur 2026 年兩次資安事件案例分析", author: "Max、willson、ymz")
#set page(paper: "a4", margin: (x: 2.2cm, y: 2.3cm))
#set text(font: ("Times New Roman", "Songti TC", "PingFang TC"), size: 11pt, lang: "zh", region: "tw")
// 行距：Typst 的 leading 是行框之間的額外間距；這組字型的行框約 0.69em，leading 0.61em 時基線間距約 1.3em（11 pt 時約 14.3 pt，約 1.3 倍行距）
#set par(leading: 0.61em, spacing: 0.85em, justify: true)
#show figure.where(kind: table): set block(breakable: true)
#show link: it => text(fill: rgb("#1a4d8f"))[#it]

#set heading(numbering: (..n) => if n.pos().len() == 1 { numbering("一、", ..n) }
  else { numbering("1.", n.pos().last()) })
#show heading.where(level: 1): set text(font: ("Helvetica", "PingFang TC"), size: 13pt, weight: "bold")
#show heading.where(level: 2): set text(font: ("Helvetica", "PingFang TC"), size: 11.5pt, weight: "bold")
#show heading: it => block(above: 1.2em, below: 0.7em)[
  #counter(heading).display(it.numbering)#if it.level > 1 { h(0.4em) } else { h(0.2em) }#it.body
]
#set enum(numbering: "(1)")

// 圖表編號：Figure 1、Table 1
#set figure(gap: 0.7em)
#show figure.where(kind: image): set figure(supplement: [Figure])
#show figure.where(kind: table): set figure(supplement: [Table])
#show figure.caption: it => block(width: 92%)[
  #set text(size: 10pt)
  #set par(justify: false, leading: 0.5em)
  #strong[#it.supplement #it.counter.display(it.numbering)]　#it.body
]
#set table(stroke: 0.5pt + luma(140), inset: 4.5pt)
#show table.cell.where(y: 0): set text(weight: "bold")
#show table: set text(size: 10pt)
#show table: set par(leading: 0.5em, justify: false)

// 引註 [n]、官方證據等級標記
// sym.wj：引註前不斷行，避免 [n] 單獨落在行首
#let r(..n) = [#sym.wj#super(text(size: 8pt)[\[#n.pos().map(str).join(",\u{a0}")\]])]
#let 未確認 = box(fill: luma(235), inset: (x: 4pt, y: 1.5pt), radius: 2pt, text(size: 9.5pt)[公開資料尚未確認])
#let 研判 = box(fill: luma(235), inset: (x: 4pt, y: 1.5pt), radius: 2pt, text(size: 9.5pt)[官方研判])

// 攻擊鏈圖的節點：zone（灰字）、title（粗體）、via（利用的缺口）
#let step(pos, zone, title, via: none, w: 2.85cm, fill: luma(246), ..args) = node(
  pos, width: w, inset: 6pt,
  align(left)[
    #set par(leading: 0.4em, justify: false)
    #text(size: 7.5pt, fill: luma(100))[#zone]\
    #text(size: 9pt, weight: "bold")[#title]
    #if via != none [\ #text(size: 7.5pt, fill: rgb("#8a2a2a"))[#via]]
  ],
  fill: fill, ..args)

#set page(numbering: "1", footer: context align(center, text(size: 9.5pt)[#counter(page).display("1")]))

// ───────────────────────── 標題
#align(center)[
  #text(size: 20pt, weight: "bold")[Zeabur 2026 年兩次資安事件案例分析]
  #v(0.5cm)
  #text(size: 12pt)[Max、willson、ymz]
  #v(0.4cm)
  #text(size: 10.5pt)[事件名稱：Zeabur 八月與十月資安事件（憑證外洩／雲端設定錯誤）\ 發生年份：2026 年　受害組織：Zeabur（台灣團隊創立的雲端部署平台）]
]
#v(0.3cm)
#block(width: 100%, inset: (x: 10pt, y: 8pt), stroke: (left: 2pt + luma(170)), fill: luma(248))[
  #set text(size: 10pt, fill: luma(60))
  #set par(leading: 0.5em, justify: false)
  本報告所有事件時間如未註明，均為官方報告使用的 UTC 時間，台灣時間請加 8 小時。\ 官方未公開的環節一律標示「公開資料尚未確認」。\ 官方標為研判的環節標示「官方研判」。\ 方括號數字對應文末參考文獻。
]
#v(0.3cm)

// ───────────────────────── 正文
= 摘要

Zeabur 是台灣團隊創立的雲端部署平台（PaaS），使用者把 API 金鑰等機密存在平台上。2026 年 8 月 27 日，攻擊者從使用者部署的 NextChat 漏洞進入，取得平台管理金鑰與 AWS root 金鑰，讀取專案環境變數#r(1)。10 月 14 日，攻擊者再用八月沒有輪替、以明文存在設定儲存庫的管理憑證入侵，讀走平台資料庫中 3,218,965 筆環境變數與 321,810 個帳號#r(2)。兩次攻擊都使用有效憑證走正式管道，分別約 24 與 36 小時沒有告警，收到外部回報才發現。10 月 17 日創辦人宣布停止營運#r(3)。長期有效、權限過大的憑證以明文存放，會讓單一服務的入侵擴大成全平台外洩。事件後只輪替已確認外洩的憑證，也擋不住第二次入侵。

= 事件背景

== 公司描述

Zeabur 由台灣團隊創立，創辦人為林沅霖。依停業公告，到 2026 年 10 月時成立約三年半#r(3)。開發者把 GitHub 儲存庫連上平台，由平台建置與部署，平台也提供 n8n、PostgreSQL 等服務模板與 AI Hub（統一呼叫多家模型 API 的 AI 閘道）#r(12)。創辦人提到 n8n 與 Vibe Coding 等 AI 應用為平台帶來大量部署需求#r(3)。平台早期以多租戶的共享叢集承載使用者服務，2026 年 2 月公告退場#r(9)，改以代管於 GCP、Hetzner 等雲端的專用伺服器為主。八月事件之前，使用者的 API 金鑰、資料庫密碼等機密，以環境變數的形式集中存放在 Zeabur 的平台資料庫#r(1)。

== 攻擊類型

兩次事件都屬於憑證外洩與濫用。攻擊者取得平台本身長期有效、權限過大的管理憑證，再透過正式管道存取平台資源。八月的入口是使用者服務的應用程式漏洞，十月的入口是外洩的內部憑證。兩次擴大的原因都是雲端設定錯誤與權限控管不當，十月事件另外還因為八月事件後的憑證輪替不完整。官方報告沒有提到勒索。十月報告觀察到攻擊者主要在找可以直接使用的 API 金鑰，特別是 AI 服務的金鑰，官方註明這只是對意圖的觀察#r(2)。

== 發生時間

- 八月事件：8 月 27 日 02:34 出現最早的異常 API 請求，07:54 資料庫出現最早的入侵紀錄。8 月 28 日 02:34 收到金鑰遭盜用的回報才確認。9 月 7 日發布事件報告與安全升級#r(1, 8)。
- 十月事件：10 月 14 日 01:36 首次使用外洩的 AWS 金鑰。15 日 13:56 收到使用者回報後啟動調查，21:05 是紀錄中攻擊者最後一次活動。17 日宣布停業，19 日發布初步報告。官方表示停止營運前會持續更新，至 12 月 1 日仍是初步版#r(2, 3)。

== 事件重要性

兩份官方報告都附有分鐘級時間線、攻擊路徑圖與平台自己承認的根本原因。十月報告另列出受影響數量，並區分「已確認」「研判」「無法確認」「推測」四級#r(1, 2)。從 PaaS 的共同責任模型來看，使用者把金鑰交給平台保管，平台遭入侵，金鑰就跟著外洩。八月事件後有使用者回報單日 AI 服務用量暴增至平日約 10 倍#r(13)，十月事件則有 321 萬筆環境變數被讀走#r(2)。兩次事件相隔不到七週，十月使用的憑證，就是八月沒有輪替的那幾組#r(2)。十月事件後公司重新評估，宣布停業#r(3)。Wiz 把 Zeabur 列入 2026 年 10 月針對 AI 開發平台的一連串攻擊「Black October」，當月至少 9 家平台揭露事件，已公開的報告都提到攻擊者鎖定環境變數裡的 AI 服務憑證#r(11)。

= 攻擊流程

== 八月事件的攻擊路徑

官方確認的八月事件路徑跨越四個系統邊界（Figure 1）#r(1)。初始存取（Initial Access）：入口是使用者部署在東京共享叢集、仍在運作的 NextChat v2.16.1。NVD 收錄的 CVE-2026-7644 是 MCP 功能的授權不當（CWE-285，CVSS 3.1 為 7.3）#r(10)，Zeabur 報告指出攻擊者藉此在容器內取得程式執行權。橫向移動（Lateral Movement）：共享叢集允許跨專案的內網連線，攻擊者從容器連到儲存路由資訊的快取。快取裡同時存著多把 Zeabur Legacy API Key（舊版 API 金鑰），攻擊者批次測試後篩出少數仍有效、權限較高的金鑰，其中一組屬於團隊管理員，03:53 用這組金鑰透過 API 讀取專案環境變數。提權（Privilege Escalation）：Legacy API Key 不支援 scope（權限範圍）、沒有效期，攻擊者用它讀取內部管理服務的環境變數，拿到一把長期保留的 AWS root 金鑰，接著從 AWS 進入東京共享叢集，讓一個服務帳號取得叢集管理員權限。資料外洩（Data Exfiltration）：正式環境資料庫沒有公網入口，但叢集內一個清理服務的定時任務同時持有私有網路連線與權限過大的資料庫憑證。攻擊者借用它的身分，自 11:52 起大量讀取專案環境變數。

#figure(
  diagram(
    node-stroke: 0.6pt + luma(70), node-corner-radius: 3pt, spacing: (4.2mm, 6mm),
    edge-stroke: 0.8pt + luma(60),
    step((0,0), [公網], [攻擊者], via: [起點：一項對外開放的使用者服務], fill: white),
    edge((0,0),(1,0), "-|>"),
    step((1,0), [共享叢集 user namespace], [NextChat 容器內的程式執行權], via: [CVE-2026-7644：MCP 功能授權不當]),
    edge((1,0),(2,0), "-|>"),
    step((2,0), [共享叢集 ingress 路由快取], [團隊管理員的 Legacy API Key], via: [跨專案內網可連，快取存有平台憑證，金鑰無 scope、無效期]),
    edge((2,0),(3,0), "-|>"),
    step((3,0), [Zeabur 內部服務 → AWS], [AWS root 權限、叢集管理員], via: [內部管理服務的設定存有長期使用的 AWS root 金鑰]),
    edge((3,0),(4,0), "-|>"),
    step((4,0), [核心正式環境（另一雲端）], [正式環境資料庫讀取權], via: [定時任務同時持有私網連線與過大的資料庫憑證], fill: rgb("#fbe9e7")),
  ),
  caption: [八月事件的攻擊鏈：上方是所在區域，粗體是攻擊者取得的權限，紅字是被利用的缺口。整理自 Zeabur 八月事件報告#r(1)，均為官方已確認。],
) <fig-aug>

== 十月事件的攻擊路徑

十月事件的初始存取是外洩的內部憑證，攻擊者分兩條路徑進入（Figure 2）#r(2)。路徑 A（共享叢集與 AWS）：10 月 14 日 01:36 起，攻擊者先後使用 Zeabur 的 AWS 金鑰與共享叢集管理權杖。這些憑證以明文存在 Zeabur 的私有設定儲存庫，攻擊者如何取得 #未確認（見第 3 小節）。管理介面對公網開放、權杖沒有效期，攻擊者直接從外部存取 9 個區域的叢集，12:39 起讀取所有服務的設定與機密（部分區域已確認，其餘官方一律當作已外洩），13:40 起在 865 個使用者資料庫容器內執行讀取指令（實際讀走的資料屬 #研判）。接著用另一組權限過大的金鑰讀取舊叢集備份（#研判），取得機密管理服務的金鑰，於 10 月 15 日 14:52 至 16:51 讀走約 53 筆正式環境機密（已確認），包括內網管理憑證與平台資料庫帳號，權限從共享叢集提升到正式環境。路徑 B（GCP 專用伺服器）：攻擊者持有一把來源不明的舊 GCP 服務帳號金鑰。伺服器的初始化設定以明文保存 root 密碼，攻擊者用這把金鑰讀到密碼（#研判），自 10 月 14 日 13:40 起以 root 登入 101 台使用者伺服器（已確認），在其中 50 台加入自己的 SSH 金鑰，另把 16 份客戶磁碟複本掛載到自建的虛擬機器。橫向移動與外洩：10 月 15 日 15:30，攻擊者在一台被入侵的 GCP 伺服器上，用路徑 A 取得的內網管理憑證讓一個節點加入 Zeabur 內部網路，兩條路徑在這裡會合。內網規則允許這類節點連到平台資料庫，攻擊者於 16:10 至 16:47 以內部唯讀帳號讀取平台資料庫（已確認）。16:12 至 17:19 攻擊者另冒用兩個帳號呼叫 API，其中一個是員工帳號，登入憑證是用讀到的簽章金鑰偽造的（#研判）。

#figure(
  diagram(
    node-stroke: 0.6pt + luma(70), node-corner-radius: 3pt, spacing: (8mm, 4mm),
    edge-stroke: 0.8pt + luma(60),
    node((0,-0.75), text(size: 9pt, weight: "bold")[路徑 A　共享叢集與 AWS], stroke: none, fill: none),
    node((1,-0.75), text(size: 9pt, weight: "bold")[路徑 B　GCP 專用伺服器], stroke: none, fill: none),
    step((0,0), [起點], [已持有 AWS 金鑰與叢集管理權杖], via: [明文存在私有設定儲存庫\ 取得方式：公開資料尚未確認], w: 6.6cm, fill: white),
    edge((0,0),(0,1), "-|>"),
    step((0,1), [9 個區域的共享叢集], [所有服務的環境變數與機密（部分已確認）\ 在 865 個資料庫容器執行讀取指令（內容：官方研判）], via: [管理介面對公網開放，管理權杖 2024 年 1 月建立後無效期、未輪替], w: 6.6cm),
    edge((0,1),(0,2), "-|>"),
    step((0,2), [AWS → Zeabur 機密管理服務], [約 53 筆正式環境機密（已確認）：內網管理憑證、平台資料庫帳號、GitHub App 私鑰], via: [官方研判：權限過大的金鑰讀到舊叢集備份，備份內含機密管理服務的金鑰], w: 6.6cm),
    step((1,0), [起點], [一把舊的 GCP 服務帳號金鑰], via: [外洩來源：公開資料尚未確認], w: 6.6cm, fill: white),
    edge((1,0),(1,1), "-|>"),
    step((1,1), [GCP 專用伺服器], [101 台使用者伺服器的 root 權限（已確認）\ 50 台植入 SSH 金鑰、16 份磁碟複本], via: [初始化設定以明文保存 root 密碼，公網 SSH 開放。官方研判攻擊者用舊金鑰讀到密碼], w: 6.6cm),
    edge((0,2),(0.5,3), "-|>"),
    edge((1,1),(0.5,3), "-|>"),
    step((0.5,3), [Zeabur 內部網路], [一個帶有正式環境權限的節點], via: [在遭入侵的 GCP 伺服器上，用路徑 A 取得的內網管理憑證加入節點], w: 7.4cm, fill: rgb("#fff3e0")),
    edge((0.5,3),(0.5,4), "-|>"),
    step((0.5,4), [Zeabur 平台資料庫], [3,218,965 筆環境變數、321,810 個帳號、566 把 zSend 金鑰（已確認）\ 另冒用 2 個帳號（偽造方式：官方研判）], via: [內網規則允許該類節點連線，內部唯讀帳號可讀取全部資料], w: 7.4cm, fill: rgb("#fbe9e7")),
  ),
  caption: [十月事件的攻擊鏈。兩條路徑在 Zeabur 內部網路會合後讀取平台資料庫。整理自 Zeabur 十月事件初步報告#r(2)。「官方研判」指時間與內容吻合，但缺少直接紀錄。],
) <fig-oct>

== 偵測情形與官方無法確認的環節

兩次事件中，攻擊者都使用有效憑證、循正式管道存取，平台監控沒有發出告警（Figure 3）。八月從 02:34 的首筆異常請求到隔日 02:34 收到盜用回報約 24 小時#r(1)，十月從 10 月 14 日 01:36 首次使用憑證到 15 日 13:56 啟動調查約 36 小時#r(2)。十月啟動調查後約 4 小時移除攻擊者的內網節點，約 6 小時 40 分後封鎖公網 SSH，攻擊者的伺服器登入停止。紀錄中攻擊者最後一次活動（AWS）在 21:05。

以下環節官方表示無法確認，或沒有公開#r(2)：

- 十月攻擊者最初如何取得設定儲存庫中的憑證。官方推測與八月外洩的 GitHub App 私鑰有關，但沒有直接證據。
- 共享叢集 865 個資料庫實際被讀走的內容（稽核紀錄只記指令、不記輸出）。備份方面，官方已確認攻擊者於 10 月 15 日 15:42 取得客戶資料庫備份，其餘物件與叢集備份是否被下載無法確認（物件存取紀錄未開啟）。
- 平台資料庫查詢回傳的內容、Hetzner 與 DigitalOcean 伺服器權杖是否被使用，以及 9 月 1 日至 5 日以 root 密碼登入 GCP 伺服器的來源（9 月 5 日約 98 台）是否為同一攻擊者。
- 攻擊者的身分（十月報告只列出 IP，並說明與八月事件的 IP 沒有重疊），以及八月事件受影響的帳號數（官方未公布）。社群流傳暗網販售 Zeabur 完整資料庫的截圖，八月狀態頁表示沒有找到支持這個說法的證據，截圖真偽也無法驗證#r(6)。

#figure({
  let L = 3.0cm
  let W = 12.8cm
  let hours = 48
  let x(h) = L + W * h / hours
  let lane-h = 0.46cm
  let lanes = (0.55cm, 1.2cm, 1.85cm, 2.5cm)
  let H = 3.1cm
  let red = rgb("#b23a3a"); let faint = rgb("#e6c3c3"); let green = rgb("#2e7d32")
  let bar(from, to, y, fill) = place(dx: x(from), dy: y, rect(width: calc.max(x(to) - x(from), 1.2pt), height: lane-h, fill: fill, stroke: none))
  let hm(h, m) = h + m / 60
  box(width: L + W, height: H + 1.3cm, {
    for (h, l) in ((0, "10/14 00:00"), (6, "06:00"), (12, "12:00"), (18, "18:00"), (24, "10/15 00:00"), (30, "06:00"), (36, "12:00"), (42, "18:00"), (48, "10/16")) {
      place(dx: x(h), dy: 0.4cm, line(length: H - 0.3cm, angle: 90deg, stroke: 0.4pt + luma(175)))
      place(dx: x(h) - 0.6cm, dy: H + 0.15cm, box(width: 1.2cm, align(center, text(size: 7pt, fill: luma(80))[#l])))
    }
    for (i, name) in (("叢集／AWS／機密"), ("GCP 專用伺服器"), ("內網／平台資料庫"), ("Zeabur 應變")).enumerate() {
      place(dx: 0cm, dy: lanes.at(i) + 0.1cm, box(width: L - 0.2cm, align(right, text(size: 7.5pt, fill: if i == 3 { green } else { luma(40) })[#name])))
    }
    // 泳道 0：管理介面、AWS 金鑰與機密、使用者資料庫容器（依官方 ActivityTimeline 各段分開畫）
    for (a, b) in ((hm(1,36), hm(1,52)), (hm(12,39), hm(13,34)), (hm(13,40), hm(17,53)), (hm(38,17), hm(38,48)), (hm(38,36), hm(41,4)), (hm(43,6), hm(43,11)), (hm(43,57), hm(44,4)), (hm(44,30), hm(44,34)), (hm(45,5), hm(45,6))) { bar(a, b, lanes.at(0), red) }
    // 泳道 1：GCP 專用伺服器
    bar(hm(13,40), hm(13,50), lanes.at(1), red)
    bar(hm(13,50), hm(38,5), lanes.at(1), faint)
    bar(hm(38,5), hm(41,42), lanes.at(1), red)
    bar(hm(43,50), hm(44,53), lanes.at(1), red)
    // 泳道 2：內部網路節點與平台資料庫
    bar(hm(39,30), hm(41,58), lanes.at(2), faint)
    bar(hm(40,10), hm(40,47), lanes.at(2), red)
    // 泳道 3：應變
    for (a, b) in ((hm(38,43), hm(39,56)), (hm(41,17), hm(41,18)), (hm(41,31), hm(41,32)), (hm(41,58), hm(41,59)), (hm(42,51), hm(42,55)), (hm(44,5), hm(45,22)), (hm(44,25), hm(44,26)), (hm(44,36), hm(44,37)), (hm(45,46), hm(45,48))) { bar(a, b, lanes.at(3), green) }
    place(dx: x(hm(37,56)), dy: 0.38cm, line(length: H - 0.3cm, angle: 90deg, stroke: (paint: rgb("#1a4d8f"), thickness: 0.9pt, dash: "dashed")))
    place(dx: x(hm(37,56)) + 3pt, dy: 0.02cm, text(size: 7.5pt, fill: rgb("#1a4d8f"), weight: "bold")[◂ 13:56 啟動調查])
    place(dx: x(1.6), dy: 0.3cm, line(length: x(hm(37,56)) - x(1.6) - 0.1cm, stroke: 0.7pt + luma(50)))
    place(dx: x(1.6), dy: 0.2cm, line(length: 0.2cm, angle: 90deg, stroke: 0.7pt + luma(50)))
    place(dx: x(1.6) + 0.15cm, dy: 0.0cm, text(size: 7.5pt, weight: "bold")[◂ 首次使用憑證 01:36　　約 36 小時沒有任何告警])
    place(dx: 0cm, dy: H + 0.45cm, box(width: L + W, par(leading: 0.4em, justify: false, text(size: 7pt, fill: luma(80))[深紅＝有紀錄的攻擊者活動，各段依官方時間軸分開畫　淡紅＝攻擊者有存取權、沒有連續紀錄　綠＝Zeabur 處置：限制管理介面（14:43–15:56）、停用兩把 GCP 金鑰（17:17、17:31）、移除內網節點（17:58）、刪除備份金鑰（18:51）、停用 24 組 AWS 金鑰（20:05–21:22）、輪替簽章金鑰（20:25）、封鎖公網 SSH（20:36）、再次輪替管理權杖（21:47）])))
  })
},
  caption: [十月事件的偵測落差（UTC）：前三排是攻擊者活動，最後一排是 Zeabur 處置。從首次使用憑證到啟動調查約 36 小時沒有告警。依官方初步報告的時間軸繪製#r(2)。],
) <fig-gap>

= 事件影響分析

== 損失金額與資料量

#figure(
  table(
    columns: (auto, 1fr, auto, auto),
    align: (left, left, right, left),
    table.header([系統], [受影響的資料], [數量], [確定程度]),
    [平台資料庫], [服務環境變數（名稱與值）], [3,218,965 筆], [已確認],
    [平台資料庫], [帳號資料（電子郵件、使用者名稱、手機號碼）、專案與服務資料], [321,810 個帳號], [已確認],
    [平台資料庫], [zSend 寄信服務 API 金鑰（明文儲存）], [566 把], [已確認，已撤銷],
    [平台資料庫], [平台存取權杖（只存雜湊值）], [11,536 筆], [已確認，已全部撤銷],
    [共享叢集], [所有服務的環境變數與機密], [9 個區域], [部分已確認，其餘無法確認],
    [共享叢集], [資料庫內容（容器內執行過讀取指令）], [865 個資料庫服務], [研判],
    [GCP 專用伺服器], [伺服器上的所有資料，50 台被加入 SSH 金鑰], [101 台、92 位使用者], [已確認 root 登入],
    [Hetzner／DigitalOcean], [伺服器管理權杖隨平台資料庫外洩], [359 台、48 台], [無法確認是否遭使用],
    [八月事件], [專案環境變數：AI 金鑰、雲端憑證、資料庫密碼、簽章金鑰], [官方未公布數量], [已確認遭讀取],
  ),
  caption: [兩次事件已確認或無法排除的影響範圍。整理自 Zeabur 八月事件報告與十月事件初步報告#r(1, 2)。],
) <tab-impact>

Zeabur 沒有公布直接金錢損失的總額。八月事件後，使用者回報 AI 服務金鑰遭盜用、帳單出現不明費用，有人單日用量暴增至平日約 10 倍#r(13, 14)。Zeabur 承諾逐筆核實後賠償，官方狀態頁 8 月 30 日 21:07（台灣 8 月 31 日）指出已提交的補償申請約 63% 完成核實#r(6, 12)。十月事件後，Zeabur 於 10 月 22 日公告受理「資安事件損失申請」至 11 月 30 日#r(4)。10 月 28 日的後續說明表示，在目前財務條件下無法支付十月事件衍生的第三方服務費用，改為協助使用者向供應商申請減免或退款#r(5)。實際賠付情形 #未確認。影響還擴及使用者在 n8n 裡串接的第三方服務。被執行讀取指令的 736 個 n8n 中，官方檢查了 607 個，602 個把加密金鑰放在環境變數裡，這些 n8n 內的第三方憑證等同以明文外洩（實際讀走的資料屬 #研判）#r(2)。

== 法規與隱私影響

十月事件被讀取的 321,810 筆帳號資料包含電子郵件、使用者名稱與手機號碼，屬於我國《個人資料保護法》第 2 條定義的個人資料。現行第 12 條規定，非公務機關違反本法規定，致個人資料被竊取、洩漏者，應查明後以適當方式通知當事人。2025 年 11 月修正公布、尚未施行的新條文改為知悉即應通知，達一定範圍還要向主管機關通報#r(17)。Zeabur 八月以電子郵件通知受影響使用者，並向相關機關說明調查結果#r(1)。十月寄信通知 GCP 專用伺服器等受影響使用者，並公開事件報告#r(2)。媒體引述消保官表示 Zeabur 登記於美國#r(15)。依個資法第 51 條，在境外蒐集、處理我國人民個資的業者同樣適用本法#r(17)，主管機關是否裁罰 #未確認。若 Zeabur 向歐盟境內的使用者提供服務，GDPR 也適用（第 3 條第 2 項）。第 33 條要求知悉外洩後，可行時於 72 小時內向監管機關通報，外洩不太可能造成風險時例外。第 34 條規定可能造成高風險時須通知當事人#r(18)。是否適用與是否通報 #未確認。八月狀態頁說明信用卡資料由 Stripe 處理，沒有證據顯示完整的信用卡資料遭存取#r(6)。十月報告沒有提到付款資料，只記載 Zeabur 輪替了付款服務金鑰#r(2)。

== 商業營運衝擊

八月事件後 Zeabur 停掉 AI Hub，十月事件後結束營運。AI Hub 先以防禦性措施關閉，之後沒有再開放，公告說明停止的原因是維護成本、營運與安全風險和產品方向#r(19)。10 月 17 日創辦人公告停止營運，原因包括成長遇到瓶頸、系統越來越複雜難維護，以及兩起資安事件讓團隊看見安全與維運上的不足。公告也寫道，短時間內再次發生資安事件「辜負了大家對我們的信任」#r(3)。平台功能也兩度受影響。八月事件後 Zeabur 調整存取控制，GitHub 相關功能、環境變數管理與電子郵件曾受影響，官方沒有公布持續多久#r(1)。十月應變時 Zeabur 大量輪替內部憑證#r(7)，GitHub 登入與部署受影響約 4 小時，建置約 3 小時（設在中國的區域約 5 小時 40 分），zSend 寄信與系統信約 2 小時，資料庫備份約 1 小時 40 分#r(2)。所有使用者要重新登入、重建平台存取權杖，存在 Zeabur 的憑證即使八月換過也要再換，GCP 專用伺服器的使用者被建議備份後重建伺服器#r(2)。停業後使用者還得搬走服務，12 月 31 日所有服務停止並刪除資料#r(3, 4)。

= Root Cause 根本原因分析

Zeabur 在十月報告中寫道：「這起事件的根本原因在 Zeabur：長期有效的管理憑證以明文保存，並可從公網使用」#r(2)。對照兩份報告，根本原因可以歸納成下列五項。八月的 NextChat 漏洞是入侵起點，不列為根因。平台本來就讓使用者部署並執行自己的程式，八月報告也寫明，工作負載遭入侵時，平台有責任限制攻擊者能存取的範圍#r(1)。

+ *憑證長期有效、沒有輪替。* 八月的 Legacy API Key 不支援 scope、沒有效期，一把團隊管理員金鑰就能列舉內部專案、讀取管理服務的設定#r(1)。十月的共享叢集管理權杖 2024 年 1 月建立，沒有到期日，從未輪替，2026 年 1 月還被以明文寫進設定儲存庫。另有一把部署金鑰，在所屬服務停用四個月後仍然有效#r(2)。
+ *機密以明文存放在多處。* 八月，路由快取存有平台憑證，內部管理服務的環境變數存有 AWS root 金鑰#r(1)。十月，設定儲存庫、程式碼、叢集設定與建置工作裡都有明文金鑰，GCP 伺服器的初始化設定存有 root 密碼。叢集每日備份包含所有機密，備份的存取金鑰和其他機密放在一起。事件期間換上的新金鑰也被備份收錄，之後遭攻擊者使用#r(2)。
+ *權限過大、隔離不足、管理介面對公網開放。* 八月，共享叢集的一個定時任務同時持有正式環境的私有網路連線與權限過大的資料庫憑證。共享叢集與 Legacy API Key 當時已在退場，仍沒有做好隔離#r(1)。十月，只需讀單一儲存空間的金鑰能讀整個 AWS 帳號的儲存空間，GCP 伺服器的預設服務帳號有專案層級的修改權限，內部唯讀資料庫帳號能讀全部資料。內部服務和使用者服務部署在同一叢集，內網規則允許帶特定標籤的節點連到平台資料庫，叢集管理介面與 GCP 伺服器的 SSH 都能從公網連線#r(2)。
+ *偵測與稽核涵蓋不足。* 兩次事件分別約 24 小時與約 36 小時沒有告警，都是接到回報才發現#r(1, 2)。八月後 Zeabur 新增了高權限變更等告警#r(1)，十月後才著手新增容器內執行指令、大量讀取機密、內網加入新節點、雲端金鑰從陌生來源使用的告警。稽核紀錄也有缺口，容器指令不記輸出，物件儲存沒有開存取紀錄，GCP 不記讀取操作，部分影響範圍事後無法確認#r(2)。
+ *事件回應不完整，已知問題沒有修。* 八月後只輪替當時確認外洩的金鑰與 GitHub App 私鑰，設定儲存庫裡的明文管理權杖與 AWS 金鑰沒有換。9 月 3 日就發現 GCP 初始化設定存有 root 密碼，到 10 月 14 日還沒修正。10 月 3 日啟動的機密遷移，事發時還沒合併。八月報告寫「已停用或輪替所有內部管理金鑰」，十月報告更正說這個說法不完整#r(2)。

= 與 Microsoft 雲端安全產品的對照

本節以 Microsoft 產品為例，是因為分析採用 SC-900（Microsoft 安全性、合規性與身分識別基本概念）的架構#r(16)，AWS、GCP 等其他雲端也有對應的服務。兩份官方報告都沒有提到 Zeabur 使用本節介紹的 Microsoft 產品#r(1, 2)。以下各小節都假設 Zeabur 採用這些產品，說明哪些環節可以防止入侵或縮小影響。

== Microsoft Entra ID：受控識別、PIM 與條件式存取

兩次事件中，攻擊者都靠長期有效的管理憑證取得高權限。八月是沒有效期的 Legacy API Key 與內部管理服務環境變數裡的 AWS root 金鑰#r(1)，十月是 2024 年 1 月建立、沒有期限的叢集管理權杖#r(2)。改用 Entra ID 的差別有兩點，服務不必保存憑證，管理權限要啟用才有。受控識別由 Microsoft Entra ID 自動管理，Azure 上的服務用它連到支援 Microsoft Entra 驗證的資源，設定裡就不必放這條連線的金鑰或密碼#r(22)。AWS、GCP 與 Kubernetes 核發的金鑰和權杖不在這個範圍內。Privileged Identity Management（PIM）可以把管理角色設成合格指派，管理員要先啟用才有權限，啟用有時間上限，也可以要求核准、說明理由與多重要素驗證#r(23)。若叢集改用 Microsoft Entra 帳號登入，管理權限透過群組的 PIM 指派，管理叢集就不需要長期有效的權杖。PIM 不會讓已經發出的權杖過期，舊權杖還是要另外撤銷。

十月的叢集管理介面對公網開放#r(2)。管理介面若改用 Microsoft Entra 帳號登入，條件式存取可以要求多重要素驗證，或只允許受信任的 IP 位址範圍與合規裝置#r(24)。Microsoft Entra ID Protection 偵測的是憑證正確但有風險的登入，例如來自匿名 IP 位址、登入屬性不熟悉，再由風險型條件式存取原則要求多重要素驗證或封鎖#r(25, 26)。這兩項只檢查經過 Microsoft Entra ID 的登入。十月攻擊者直接拿 AWS 金鑰與叢集管理權杖呼叫 API，冒用帳號時的登入憑證是用讀到的簽章金鑰偽造的（#研判）#r(2)，都不經過這種檢查。要先照前一段把這類金鑰和權杖換掉，這兩項才擋得到。

== Azure Key Vault 與 Microsoft Defender for Cloud：機密保管與設定檢查

十月的管理憑證以明文保存在設定儲存庫#r(2)，Azure Key Vault 處理的是這個問題。它集中保存 API 金鑰、密碼、權杖這類機密，存取要通過 Microsoft Entra ID 驗證，應用程式執行時才向它取用，機密不必寫進程式碼或設定檔#r(27)。Zeabur 當時已有集中保存機密的服務，但設定儲存庫與程式碼裡仍有明文金鑰，舊叢集備份裡還有能讀這個服務的金鑰#r(2)。所以憑證要全部移進 Key Vault，Azure 上的服務改用受控識別讀取，不留讀取用的金鑰。

Microsoft Defender for Cloud 的雲端安全性態勢管理（CSPM）持續評估 Azure、AWS 與 GCP 上的資源，把設定錯誤列成建議並標示嚴重性#r(28, 29)。GCP 專案接入後，建議項目包含限制來自網際網路的 SSH 存取、執行個體不使用預設服務帳號#r(20)，對應十月 GCP 伺服器的公網 SSH 與預設服務帳號的專案修改權限#r(2)。DevOps 安全性功能可以找出 GitHub 儲存庫裡寫進程式碼或設定檔的機密#r(30)。十月報告提到 root 密碼的問題 9 月 3 日就已發現，事發前還沒完成修正#r(2)。Defender for Cloud 的建議可以指派負責人並設定期限#r(31)，用來追蹤這類已知問題。

== Microsoft Sentinel 與 Microsoft Defender XDR：分析規則與端點偵測

兩次事件的攻擊者都使用有效憑證，平台監控沒有發出告警，Zeabur 收到回報才發現#r(1, 2)。Microsoft Sentinel 是雲端原生的 SIEM 與 SOAR 解決方案，用資料連接器收集 AWS、GCP 與自訂來源的紀錄，分析規則定期查詢這些資料，發現可疑活動就產生警示，相關警示歸成一個事件。劇本可以自動通知資安人員、停用帳號#r(32, 33)。八月後 Zeabur 新增過高權限變更等告警#r(1)，十月報告列出還要新增的告警，包括在容器內執行指令、大量讀取機密、內網加入新節點#r(2)，這些都可以寫成分析規則。規則只查得到已收集的紀錄，十月 Zeabur 的 GCP 專案沒有記錄讀取操作#r(2)，這類紀錄要先開啟。攻擊者 10 月 14 日就在讀取叢集機密，平台資料庫 15 日才被讀取#r(2)，警示若在 14 日產生，Zeabur 可以早一天開始撤銷憑證。

十月攻擊者另以 root 登入 101 台 GCP 專用伺服器，並在一台遭入侵的伺服器上讓節點加入 Zeabur 內部網路#r(2)。這些伺服器若裝了 Microsoft Defender XDR 套件裡的 Microsoft Defender for Endpoint#r(21)，它會收集作業系統的行為訊號，觀察到攻擊工具與手法時產生警示#r(34)。Defender XDR 再把各產品的相關警示歸成單一事件，也可以自動隔離遭入侵的裝置#r(35)。

== 共同責任模型與 Service Trust Portal

共同責任模型劃分雲端供應商與客戶各自的安全責任。資料、身分與存取、設定不論採用哪一種雲端服務，都由客戶負責#r(36)。Zeabur 本身也是 AWS 與 GCP 的客戶，兩份官方報告檢討的憑證保存、權限與隔離都在這個範圍內#r(1, 2)。改用 Microsoft 的雲端服務後，這些仍要自己做好，做法見前三小節。使用者則是 Zeabur 的客戶，哪些資料交給平台由自己決定。八月事件後依指引把環境變數遷移到自己專用伺服器的專案，這些變數不在十月平台資料庫遭讀取的範圍內，但不排除因主機遭入侵而外洩#r(2)。Microsoft 在 Service Trust Portal 公開外部稽核員的稽核報告，以及隱私權與資料保護的文件#r(37)，客戶交出資料前可以先查閱。

= 改善與防護建議

技術面與管理面的建議對應第五節的五項根因，並對照 Zeabur 已做的處置#r(1, 2)。

== 技術面

+ *程式與設定檔不留明文機密。* 十月事發時 Zeabur 已有機密管理服務，10 月 3 日啟動的機密遷移還沒合併，設定儲存庫與程式碼裡仍有明文金鑰#r(2)。應完成遷移，機密只放在 Key Vault 這類機密管理服務，再用 Defender for Cloud 的 DevOps 安全性檢查儲存庫#r(27, 30)。
+ *管理憑證設到期日，高權限需要時才啟用。* 八月後 Zeabur 停用 Legacy API Key，現行的 Access Token 有 scope 與有效期限#r(1)。十月被使用的叢集管理權杖沒有到期日，建立後沒有輪替過#r(2)。平台內部的管理憑證也應設到期日、定期輪替。叢集改用 Microsoft Entra 帳號登入後，管理權限用 PIM 的合格指派，並定期做存取權檢閱#r(23, 38)。
+ *內部服務與使用者服務分開，帳號只給所需權限。* 十月事發後 Zeabur 已封鎖 GCP 伺服器的公網 SSH，並限制管理介面與平台資料庫的連線來源#r(2)。內部服務與使用者服務同在一個叢集、內部唯讀帳號可讀全部資料#r(2)，也應分開部署、縮小帳號的讀取範圍。
+ *告警寫成分析規則，回應步驟事前訂好。* 八月後 Zeabur 新增了高權限變更等告警#r(1)，十月的攻擊仍沒有觸發告警，官方把容器內執行指令、內網加入新節點等告警列為進行中#r(2)。這些告警應寫成 Microsoft Sentinel 的分析規則，門檻依平日的用量訂定，警示由劇本通知值班人員#r(32)。十月啟動調查後，攻擊者仍讀取了正式環境機密與平台資料庫#r(2)，要先撤銷哪些憑證、封鎖哪些入口，應事前列成清單。
+ *補上十月缺的稽核紀錄。* 八月後 Zeabur 補過叢集、資料庫等操作紀錄#r(1)，十月仍查不到物件儲存的存取、GCP 的讀取操作與 GitHub 的 clone 操作#r(2)，也應補上。

== 管理面

+ *輪替範圍以攻擊者可能接觸到的機密為準。* 八月只輪替當時確認外洩的金鑰，十月把無法排除外洩的 AWS 金鑰也一併停用#r(2)。這個標準應寫進流程，輪替時對照機密清單逐項確認，再由另一人覆核。已發現的問題如 9 月 3 日的 root 密碼，要指定負責人與期限。
+ *退場中的系統也要輪替憑證。* 八月報告把退場中系統的隔離、監控與存取控制列為持續改善#r(1)，十月被使用的仍是退場中共享叢集的管理權杖#r(2)。服務停用時應同步撤銷金鑰。
+ *安全教育納入機密的存放方式。* 共享叢集的管理權杖 2026 年 1 月被以明文寫進設定儲存庫#r(2)。程式碼審查也要檢查有沒有機密，並定期演練憑證外洩的處置。

== 合規面

+ *盤點個人資料，備妥通知流程。* 用 Microsoft Purview 掃描支援的資料來源，找出其中的個人資料並分類#r(39)，再據此訂定存取權限、加密與保存期限。個資法第 12 條的當事人通知，和適用 GDPR 時第 33 條的 72 小時通報，應事前備妥流程與範本#r(17, 18)。
+ *定期接受第三方稽核，並向使用者提供報告。* 稽核可依 ISO 27001 或 SOC 2 這類標準進行，報告比照 Service Trust Portal 的做法提供給使用者#r(37)，讓使用者把金鑰交給平台之前有依據可以評估。通過稽核不代表沒有漏洞，其他建議仍要落實#r(36)。

= 進階問題分析：零信任視角

== 攻擊發生時，哪些零信任原則被忽略？

- *明確驗證（Verify explicitly）*沒有做到。這項原則要求依所有可用的訊號驗證每一次存取，不能只看密碼或網路位置這類單一因素#r(40)。八月的 Legacy API Key 與十月的叢集管理權杖，攻擊者取得後就直接用來存取，十月的管理介面還對公網開放#r(1, 2)。十月的平台資料庫只接受內部網路的連線，攻擊者讓節點加入內網，再以內部唯讀帳號登入#r(2)。
- *使用最低權限存取（Use least privileged access）*沒有做到。這項原則只給完成工作所需的最低權限，而且只在需要的期間給#r(40)。八月的 Legacy API Key 不支援 scope、沒有效期，內部管理服務的設定存有長期使用的 AWS root 金鑰#r(1)。十月只需讀單一儲存空間的金鑰能讀整個 AWS 帳號的儲存空間，內部唯讀資料庫帳號能讀全部資料#r(2)。
- *假設入侵（Assume breach）*沒有做到。這項原則假設攻擊者終究會突破防禦，所以要把存取分段，並用監控與分析及早發現入侵#r(40)。八月的共享叢集允許跨專案的內網連線，使用者容器連得到存有平台憑證的路由快取#r(1)。十月的內部服務和使用者服務部署在同一叢集，叢集備份包含所有機密#r(2)。兩次事件的存取都沒有觸發告警，接到回報才發現#r(1, 2)。

== 若實施零信任，可阻止攻擊的哪幾步？

對照 Figure 1 與 Figure 2，在前提成立時擋得住三步，其餘只能縮小範圍或提早發現。

+ *八月的橫向移動，擋得住。* 路由快取若不保存平台憑證，攻擊者進入 NextChat 容器、連到快取，也讀不到 Legacy API Key。八月事後 Zeabur 已清除舊快取中的憑證#r(1)。
+ *八月的提權，只能縮小範圍與提早發現。* Legacy API Key 若支援 scope，可以依用途限制團隊管理員金鑰能讀的範圍。內部管理服務的設定若不放 AWS root 金鑰，攻擊者讀到設定也拿不到 root 金鑰，但設定裡還有其他 AWS 金鑰#r(1)。叢集紀錄若收進 Sentinel，授權變更寫成分析規則#r(32)，07:26 的變更可以產生警示，大量讀取 11:52 才開始#r(1)。
+ *十月路徑 A 進入共享叢集，擋得住。* 管理介面原本對公網開放，Zeabur 啟動調查後改成只允許 Zeabur 系統連線#r(2)。事前這樣限制，攻擊者持有管理權杖也不能從公網連上叢集。叢集若改用 Microsoft Entra 帳號登入並以 PIM 管理權限，就不需要長期有效的權杖#r(23)。
+ *十月路徑 B 登入 GCP 伺服器，擋得住。* 公網 SSH 若不開放，攻擊者拿到 root 密碼也不能從公網登入。10 月 15 日 20:36 Zeabur 封鎖公網 SSH 後，攻擊者的登入停止#r(2)。伺服器若裝了 Defender for Endpoint、GCP 紀錄若收進 Sentinel，作用是提早發現#r(32, 33, 34)。
+ *兩次的資料外洩，只能縮小範圍。* 八月定時任務的資料庫憑證、十月的內部唯讀帳號若只能讀工作所需的資料，攻擊者讀得到的範圍可以縮小#r(1, 2)。十月攻擊者已讀到內網管理憑證與資料庫帳號#r(2)，限制連線來源不一定擋得住。

兩次的初始存取都不能算擋得住。八月的 NextChat 漏洞出在使用者部署的服務#r(1)，十月攻擊者如何取得憑證，官方無法確認#r(2)。假設入侵原則的前提就是防禦會被突破#r(40)。

= 結論

兩次事件最大的教訓，是管理憑證的保存與權限沒有管好。八月的 Legacy API Key 不支援 scope、沒有效期#r(1)，十月的叢集管理權杖沒有到期日、從未輪替，還以明文寫在設定儲存庫#r(2)。權限過大、隔離不足，讓攻擊者能從一把憑證擴大到正式環境的資料庫。第二個教訓是事件回應要做完整。八月後只輪替當時確認外洩的金鑰，9 月 3 日發現的 root 密碼問題到事發時還沒修正，十月攻擊者用的就是這些沒換掉的憑證#r(2)，Zeabur 隨後宣布停止營運#r(3)。第三個教訓是偵測。兩次事件的攻擊者都使用有效憑證，分別約 24 小時與約 36 小時沒有告警，都是接到回報才發現#r(1, 2)。

提供雲端平台的企業，機密應只放在機密管理服務，程式碼與設定檔不留明文。管理憑證要設到期日、定期輪替，高權限需要時才啟用。管理介面不對公網開放，內部服務與使用者服務分開部署。告警要涵蓋有效憑證遭濫用時的行為，例如大量讀取機密。事件後的輪替以攻擊者可能接觸到的機密為準，再由另一人覆核。使用雲端平台的企業，要為 API 金鑰設用量上限，把關鍵機密留在自己控制的地方，選擇供應商前先查閱第三方稽核報告。

#pagebreak()
= 附錄：重要時間軸

#figure(
  table(
    columns: (auto, 1fr),
    align: (left, left),
    table.header([時間（UTC）], [事件（整理自官方報告與公告#r(1, 2, 3, 4, 5, 9, 19)）]),
    [2024/1/10], [建立共享叢集管理權杖，沒有到期日],
    [2026/1/20], [管理權杖以明文寫入私有設定儲存庫],
    [2026/2/23], [公告共享叢集退場計畫，3 月停止建立新專案，4 月停止在既有專案建立新服務],
    [8/27 02:34], [八月事件最早的異常 API 請求。02:36 首次使用團隊管理員的 Legacy API Key，03:53 首次透過 API 讀取專案環境變數],
    [8/27 05:39–05:45], [讀取內部服務的環境變數，取得 AWS 金鑰，05:45 開始使用 AWS root 金鑰],
    [8/27 07:26], [東京共享叢集的一個服務帳號被授予叢集管理員權限。07:54 資料庫出現最早的入侵紀錄，11:52 起專案環境變數遭大量讀取],
    [8/28 02:34], [收到 API 金鑰遭盜用的回報，才確認事件。08:53、17:03 寄出兩封通知],
    [8/30、9/2], [設定儲存庫以員工的 GitHub 授權被下載為壓縮檔，下載者無法確認],
    [8/31], [更換八月事件中遭讀取的 GitHub App 私鑰，設定儲存庫中的明文憑證沒有輪替],
    [9/1–9/5], [不明來源以 root 密碼登入 GCP 專用伺服器，9/5 當天約 98 台（是否同一攻擊者無法確認）],
    [9/3], [發現 GCP 伺服器初始化設定保存 root 密碼，事發前未修正],
    [9/7], [發布八月事件報告與「重大安全升級」，環境變數可改存到使用者的專用伺服器],
    [9/22], [公告 AI Hub 停止服務，8/28 預防性暫停後沒有再開放],
    [10/3], [啟動機密遷移變更，10/14 事發時尚未合併至主要分支],
    [10/14 01:36], [十月事件首次使用 Zeabur 的 AWS 金鑰，01:40 首次以管理權杖存取共享叢集],
    [10/14 12:39], [開始讀取共享叢集所有服務的設定與機密。13:40 起在使用者資料庫容器內執行讀取指令，同時開始以 root 登入 GCP 專用伺服器],
    [10/15 13:56], [收到使用者回報，啟動調查。14:43 起限制共享叢集管理介面的連線來源],
    [10/15 14:52–16:51], [讀取約 53 筆正式環境機密，15:30 節點加入內網，15:42 取得客戶資料庫備份],
    [10/15 16:10–16:47], [讀取平台資料庫（已確認），16:12–17:19 冒用兩個帳號呼叫 API],
    [10/15 17:58], [移除攻擊者的內網節點。18:51 刪除叢集備份的存取金鑰，18:54 輪替 GitHub App 私鑰、付款服務金鑰與 GitHub OAuth 密鑰],
    [10/15 20:25], [輪替登入簽章金鑰，所有使用者被登出。20:36 封鎖 GCP 專用伺服器的公網 SSH，攻擊者的登入停止。21:05 是紀錄中攻擊者最後一次活動（AWS）],
    [10/16 01:09], [撤銷 Hetzner 與 DigitalOcean 權杖。01:50 起一位使用者的 OpenAI 金鑰遭濫用（官方推測來自本次外洩）],
    [10/17], [創辦人公告停止營運],
    [10/19], [發布十月事件初步報告],
    [10/22], [發布遷移、退款與資安事件損失申請說明，損失申請 11/30 截止],
    [10/28], [發布後續說明，無法支付十月事件衍生的第三方服務費用，改為協助申請減免或退款],
    [12/1], [專用伺服器停止續費，共享叢集上執行中的服務暫停],
    [12/31], [所有服務停止，服務資料一併刪除],
  ),
  caption: [兩次事件與停業的重要時間軸（UTC）。12/1 與 12/31 兩列是官方公告排定的時程。],
) <tab-timeline>

#pagebreak()
= 參考文獻

所有網址於 2026 年 12 月 1 日重新檢查，2026 年 12 月 11 日新增的 Microsoft Learn 各產品文件頁於當天檢查。Zeabur 官網將於 2026 年 12 月 31 日停止營運，官方文章已於 2026 年 11 月 5 日與 12 月 1 日另行存檔。各筆網址後的括號是 Wayback Machine 備份與擷取日期，可點選開啟。

#set par(justify: false, hanging-indent: 1.8em, leading: 0.5em, spacing: 0.55em)
#set text(size: 10pt)
#set enum(numbering: "[1]")

+ Zeabur（2026 年 9 月 7 日）。〈Zeabur 2026 年八月資安事件〉。#link("https://zeabur.com/zh-TW/blogs/august-2026-security-incident")（#link("https://web.archive.org/web/20261203054405/https://zeabur.com/zh-TW/blogs/august-2026-security-incident")[備份 2026-12-03]）。英文版：#link("https://zeabur.com/blogs/august-2026-security-incident")（#link("https://web.archive.org/web/20261202033916/https://zeabur.com/blogs/august-2026-security-incident")[備份 2026-12-02]）
+ Zeabur（2026 年 10 月 19 日）。〈Zeabur 2026 年十月資安事件（初步報告）〉。#link("https://zeabur.com/zh-TW/blogs/october-2026-security-incident")（#link("https://web.archive.org/web/20261203054348/https://zeabur.com/zh-TW/blogs/october-2026-security-incident")[備份 2026-12-03]）。英文版：#link("https://zeabur.com/blogs/october-2026-security-incident")（#link("https://web.archive.org/web/20261203160352/https://zeabur.com/blogs/october-2026-security-incident")[備份 2026-12-03]）
+ Zeabur（2026 年 10 月 17 日）。〈Zeabur 停止營運公告與服務遷移安排〉（創辦人林沅霖署名）。#link("https://zeabur.com/zh-TW/blogs/zeabur-is-shutting-down")（#link("https://web.archive.org/web/20261201120128/https://zeabur.com/zh-TW/blogs/zeabur-is-shutting-down")[備份 2026-12-01]）
+ Zeabur（2026 年 10 月 22 日）。〈Zeabur 服務遷移、退款與資安事件申請說明〉。#link("https://zeabur.com/zh-TW/blogs/migration-refunds-and-security-claims")（#link("https://web.archive.org/web/20261203072415/https://zeabur.com/zh-TW/blogs/migration-refunds-and-security-claims")[備份 2026-12-03]）
+ Zeabur（2026 年 10 月 28 日）。〈Zeabur 10 月資安事件後續處理說明〉。#link("https://zeabur.com/zh-TW/blogs/october-2026-security-incident-follow-up")（#link("https://web.archive.org/web/20261203160952/https://zeabur.com/zh-TW/blogs/october-2026-security-incident-follow-up")[備份 2026-12-03]）
+ Zeabur（2026 年 8 月 28 日至 9 月 10 日）。〈Unauthorized Access to Project Environment Variable Data〉。Zeabur Status，incident 1037896。#link("https://status.zeabur.com/incident/1037896")（#link("https://web.archive.org/web/20261201110857/https://status.zeabur.com/incident/1037896")[備份 2026-12-01]）
+ Zeabur（2026 年 10 月 16 日至 20 日）。〈Unauthorized Access to Zeabur Infrastructure and User Data〉。Zeabur Status，incident 1091243。#link("https://status.zeabur.com/incident/1091243")（#link("https://web.archive.org/web/20261201110904/https://status.zeabur.com/incident/1091243")[備份 2026-12-01]）
+ Zeabur（2026 年 9 月 7 日）。〈【重大安全升級】以更安全的方式管理敏感資訊和主機憑證〉。Zeabur 更新日誌。#link("https://zeabur.com/zh-TW/changelogs/security-update")（#link("https://web.archive.org/web/20261201121414/https://zeabur.com/zh-TW/changelogs/security-update")[備份 2026-12-01]）
+ Zeabur（2026 年 2 月 23 日）。〈共享叢集將不再開放新專案〉。Zeabur 更新日誌。#link("https://zeabur.com/zh-TW/changelogs/phasing-out-shared-cluster")（#link("https://web.archive.org/web/20261201121508/https://zeabur.com/zh-TW/changelogs/phasing-out-shared-cluster")[備份 2026-12-01]）
+ National Vulnerability Database. (2026, May 2). _CVE-2026-7644 Detail_. NIST. #link("https://nvd.nist.gov/vuln/detail/CVE-2026-7644")（#link("https://web.archive.org/web/20260614051422/https://nvd.nist.gov/vuln/detail/CVE-2026-7644")[備份 2026-06-14]）
+ Read, B., & McCarthy, R. (2026, October 30). _"Black October" for AI Developer Platforms_. Wiz Blog. #link("https://www.wiz.io/blog/black-october-for-ai-developer-platforms")（#link("https://web.archive.org/web/20261203152444/https://www.wiz.io/blog/black-october-for-ai-developer-platforms")[備份 2026-12-03]）
+ 陳冠榮（2026 年 8 月 31 日）。〈雲端部署平台 Zeabur 遭駭，使用者 API 金鑰、資料庫憑證外流〉。TechNews 科技新報。#link("https://infosecu.technews.tw/2026/08/31/zeabur-security-incident")（#link("https://web.archive.org/web/20260901033900/https://infosecu.technews.tw/2026/08/31/zeabur-security-incident")[備份 2026-09-01]）
+ 林浩博（2026 年 8 月 31 日）。〈金鑰放雲端被竊！台灣 AI 新創 Zeabur 創辦人公開道歉、承諾賠償〉。三立新聞網／Yahoo 新聞。#link("https://tw.news.yahoo.com/金鑰放雲端被竊-台灣ai新創zeabur創辦人公開道歉-承諾賠償-181500187.html")（#link("https://web.archive.org/web/20260831054234/https://tw.news.yahoo.com/%E9%87%91%E9%91%B0%E6%94%BE%E9%9B%B2%E7%AB%AF%E8%A2%AB%E7%AB%8A-%E5%8F%B0%E7%81%A3ai%E6%96%B0%E5%89%B5zeabur%E5%89%B5%E8%BE%A6%E4%BA%BA%E5%85%AC%E9%96%8B%E9%81%93%E6%AD%89-%E6%89%BF%E8%AB%BE%E8%B3%A0%E5%84%9F-181500187.html")[備份 2026-08-31]）
+ 程正邦（2026 年 8 月 30 日）。〈AI 帳單暴增近 10 倍！Zeabur 驚傳 API 金鑰遭盜用 創辦人致歉〉。三立新聞網／Yahoo 新聞。#link("https://tw.news.yahoo.com/ai帳單暴增近10倍-zeabur驚傳api金鑰遭盜用-創辦人致歉-093400201.html")（#link("https://web.archive.org/web/20260831064515/https://tw.news.yahoo.com/ai%E5%B8%B3%E5%96%AE%E6%9A%B4%E5%A2%9E%E8%BF%9110%E5%80%8D-zeabur%E9%A9%9A%E5%82%B3api%E9%87%91%E9%91%B0%E9%81%AD%E7%9B%9C%E7%94%A8-%E5%89%B5%E8%BE%A6%E4%BA%BA%E8%87%B4%E6%AD%89-093400201.html")[備份 2026-08-31]）
+ HIBIKI（2026 年 10 月 21 日）。〈台灣新創 Zeabur 倒了！AI 友善平台不敵兩波資安事件，用戶退款賠償管道一次看〉。加密城市 CryptoCity。#link("https://www.cryptocity.tw/news/taiwan-startup-zeabur-shuts-down-after-two-api-key-leaks")（#link("https://web.archive.org/web/20261206043524/https://www.cryptocity.tw/news/taiwan-startup-zeabur-shuts-down-after-two-api-key-leaks")[備份 2026-12-06]）
+ Microsoft Learn（2026）。〈課程 SC-900T00-A：Microsoft 安全性、合規性和身分識別簡介〉。#link("https://learn.microsoft.com/zh-tw/training/courses/sc-900t00")（#link("https://web.archive.org/web/20261206043944/https://learn.microsoft.com/zh-tw/training/courses/sc-900t00")[備份 2026-12-06]）
+ 《個人資料保護法》第 2、12、51 條。全國法規資料庫（現行條文為民國 112 年 5 月 31 日修正版，114 年 11 月 11 日修正條文尚未施行）。#link("https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=I0050021")（#link("https://web.archive.org/web/20261129093930/https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=I0050021")[備份 2026-11-29]）
+ European Union. (2016). _Regulation (EU) 2016/679 (General Data Protection Regulation)_, Articles 3, 33, 34. EUR-Lex. #link("https://eur-lex.europa.eu/eli/reg/2016/679/oj")（#link("https://web.archive.org/web/20261202235751/https://eur-lex.europa.eu/eli/reg/2016/679/oj")[備份 2026-12-02]）
+ Zeabur（2026 年 9 月 22 日）。〈AI Hub 停止服務公告與退款說明〉。Zeabur 更新日誌。#link("https://zeabur.com/zh-TW/changelogs/aihub-shutdown")（#link("https://web.archive.org/web/20261201111457/https://zeabur.com/zh-TW/changelogs/aihub-shutdown")[備份 2026-12-01]）
+ Microsoft Learn（2026）。〈Reference table for all compute security recommendations in Microsoft Defender for Cloud〉與〈Reference table for all networking security recommendations〉。#link("https://learn.microsoft.com/en-us/azure/defender-for-cloud/recommendations-reference-compute")（#link("https://web.archive.org/web/20261206044011/https://learn.microsoft.com/en-us/azure/defender-for-cloud/recommendations-reference-compute")[備份 2026-12-06]）、#link("https://learn.microsoft.com/en-us/azure/defender-for-cloud/recommendations-reference-networking")（#link("https://web.archive.org/web/20261206044039/https://learn.microsoft.com/en-us/azure/defender-for-cloud/recommendations-reference-networking")[備份 2026-12-06]）
+ Microsoft Learn（2026）。〈Microsoft Defender for Endpoint on Linux〉。#link("https://learn.microsoft.com/en-us/defender-endpoint/microsoft-defender-endpoint-linux")（#link("https://web.archive.org/web/20261106025247/https://learn.microsoft.com/en-us/defender-endpoint/microsoft-defender-endpoint-linux")[備份 2026-11-06]）
+ Microsoft Learn（2026）。〈什麼是 Azure 資源的受控識別？〉。#link("https://learn.microsoft.com/zh-tw/entra/identity/managed-identities-azure-resources/overview")（#link("https://web.archive.org/web/20261211021517/https://learn.microsoft.com/zh-tw/entra/identity/managed-identities-azure-resources/overview")[備份 2026-12-11]）
+ Microsoft Learn（2026）。〈Microsoft Entra Privileged Identity Management 是什麼？〉。#link("https://learn.microsoft.com/zh-tw/entra/id-governance/privileged-identity-management/pim-configure")（#link("https://web.archive.org/web/20261211021701/https://learn.microsoft.com/zh-tw/entra/id-governance/privileged-identity-management/pim-configure")[備份 2026-12-11]）
+ Microsoft Learn（2026）。〈何謂條件式存取？〉。#link("https://learn.microsoft.com/zh-tw/entra/identity/conditional-access/overview")（#link("https://web.archive.org/web/20261211021725/https://learn.microsoft.com/zh-tw/entra/identity/conditional-access/overview")[備份 2026-12-11]）
+ Microsoft Learn（2026）。〈什麼是 Microsoft Entra ID Protection？〉。#link("https://learn.microsoft.com/zh-tw/entra/id-protection/overview-identity-protection")（#link("https://web.archive.org/web/20260812214953/https://learn.microsoft.com/zh-tw/entra/id-protection/overview-identity-protection")[備份 2026-08-12]）
+ Microsoft Learn（2026）。〈什麼是風險偵測？〉。Microsoft Entra ID Protection 文件。#link("https://learn.microsoft.com/zh-tw/entra/id-protection/concept-identity-protection-risks")（#link("https://web.archive.org/web/20261211021851/https://learn.microsoft.com/zh-tw/entra/id-protection/concept-identity-protection-risks")[備份 2026-12-11]）
+ Microsoft Learn（2026）。〈關於 Azure Key Vault〉。#link("https://learn.microsoft.com/zh-tw/azure/key-vault/general/overview")（#link("https://web.archive.org/web/20261211022016/https://learn.microsoft.com/zh-tw/azure/key-vault/general/overview")[備份 2026-12-11]）
+ Microsoft Learn（2026）。〈什麼是雲端安全態勢管理（CSPM）〉。Microsoft Defender for Cloud 文件。#link("https://learn.microsoft.com/zh-tw/azure/defender-for-cloud/concept-cloud-security-posture-management")（#link("https://web.archive.org/web/20261211022047/https://learn.microsoft.com/zh-tw/azure/defender-for-cloud/concept-cloud-security-posture-management")[備份 2026-12-11]）
+ Microsoft Learn（2026）。〈檢閱安全性建議〉。Microsoft Defender for Cloud 文件。#link("https://learn.microsoft.com/zh-tw/azure/defender-for-cloud/review-security-recommendations")（#link("https://web.archive.org/web/20261211022118/https://learn.microsoft.com/zh-tw/azure/defender-for-cloud/review-security-recommendations")[備份 2026-12-11]）
+ Microsoft Learn（2026）。〈保護程式碼儲存庫的機密〉。Microsoft Defender for Cloud 文件。#link("https://learn.microsoft.com/zh-tw/azure/defender-for-cloud/secrets-scanning-code")（#link("https://web.archive.org/web/20261211022150/https://learn.microsoft.com/zh-tw/azure/defender-for-cloud/secrets-scanning-code")[備份 2026-12-11]）
+ Microsoft Learn（2026）。〈使用治理規則推動建議補救〉。Microsoft Defender for Cloud 文件。#link("https://learn.microsoft.com/zh-tw/azure/defender-for-cloud/governance-rules")（#link("https://web.archive.org/web/20261211022345/https://learn.microsoft.com/zh-tw/azure/defender-for-cloud/governance-rules")[備份 2026-12-11]）
+ Microsoft Learn（2026）。〈什麼是 Microsoft Sentinel 安全性資訊與事件管理（SIEM）？〉。#link("https://learn.microsoft.com/zh-tw/azure/sentinel/overview")（#link("https://web.archive.org/web/20261211022503/https://learn.microsoft.com/zh-tw/azure/sentinel/overview")[備份 2026-12-11]）
+ Microsoft Learn（2026）。〈尋找你的 Microsoft Sentinel 資料連接器〉。#link("https://learn.microsoft.com/zh-tw/azure/sentinel/data-connectors-reference")（#link("https://web.archive.org/web/20261211022535/https://learn.microsoft.com/zh-tw/azure/sentinel/data-connectors-reference")[備份 2026-12-11]）
+ Microsoft Learn（2026）。〈端點偵測及回應概觀〉。Microsoft Defender for Endpoint 文件。#link("https://learn.microsoft.com/zh-tw/defender-endpoint/overview-endpoint-detection-response")（#link("https://web.archive.org/web/20260124095435/https://learn.microsoft.com/zh-tw/defender-endpoint/overview-endpoint-detection-response")[備份 2026-01-24]）
+ Microsoft Learn（2026）。〈什麼是 Microsoft Defender 全面偵測回應？〉。#link("https://learn.microsoft.com/zh-tw/defender-xdr/microsoft-365-defender")（#link("https://web.archive.org/web/20261211022613/https://learn.microsoft.com/zh-tw/defender-xdr/microsoft-365-defender")[備份 2026-12-11]）
+ Microsoft Learn（2026）。〈雲端中共同承擔的責任〉。#link("https://learn.microsoft.com/zh-tw/azure/security/fundamentals/shared-responsibility")（#link("https://web.archive.org/web/20261211022810/https://learn.microsoft.com/zh-tw/azure/security/fundamentals/shared-responsibility")[備份 2026-12-11]）
+ Microsoft Learn（2026）。〈開始使用 Microsoft 服務信託入口網站〉。Service Trust Portal 文件。#link("https://learn.microsoft.com/zh-tw/compliance/assurance/stp-get-started")（#link("https://web.archive.org/web/20261211022828/https://learn.microsoft.com/zh-tw/compliance/assurance/stp-get-started")[備份 2026-12-11]）
+ Microsoft Learn（2026）。〈什麼是存取權檢閱？〉。Microsoft Entra ID Governance 文件。#link("https://learn.microsoft.com/zh-tw/entra/id-governance/access-reviews-overview")（#link("https://web.archive.org/web/20261211023014/https://learn.microsoft.com/zh-tw/entra/id-governance/access-reviews-overview")[備份 2026-12-11]）
+ Microsoft Learn（2026）。〈資料對應中的掃描和擷取〉。Microsoft Purview 文件。#link("https://learn.microsoft.com/zh-tw/purview/data-map-scan-ingestion")（#link("https://web.archive.org/web/20261211023042/https://learn.microsoft.com/zh-tw/purview/data-map-scan-ingestion")[備份 2026-12-11]）
+ Microsoft Learn（2026）。〈零信任作為安全基礎〉。#link("https://learn.microsoft.com/zh-tw/security/zero-trust/zero-trust-overview")（#link("https://web.archive.org/web/20261211023114/https://learn.microsoft.com/zh-tw/security/zero-trust/zero-trust-overview")[備份 2026-12-11]）
