# 素材授權 Assets license

程式碼的授權在 [`LICENSE`](LICENSE)（MIT）。這份檔案說明「程式碼以外的素材」：文字內容、美術、音樂與音效、字型、書面報告。

The code is under the MIT license in [`LICENSE`](LICENSE). This file covers everything that is not code: text content, art, music and sound effects, the font, and the written report.

## 文字內容 Text content

- 範圍：`public/content/` 底下的 JSON（場景、資料、中英文字：對話、告示、成就、證據卡說明等）。
- 授權：**MIT**，跟程式碼一樣，見 [`LICENSE`](LICENSE)。
- 注意：證據卡與告示引用的新聞報導、官方公告原文屬於各自的來源，引用是為了說明事件；轉用時請照原來源的規定，並保留卡片上的出處與 Wayback 連結。

- Scope: the JSON under `public/content/` (scenes, data, and the Chinese and English text: dialogue, notices, achievements, evidence card descriptions, and so on).
- License: **MIT**, the same as the code; see [`LICENSE`](LICENSE).
- Note: quotations from news reports and official announcements on the evidence cards and notices belong to their original sources and are quoted to explain the incident. If you reuse them, follow the original source's terms and keep the source and Wayback links shown on each card.

## 美術 Art

- 範圍：`public/assets/`（遊戲內的圖片，含 `public/assets/devroom/`、`public/assets/ach/`）、`public/favicon-32.png`、`public/apple-touch-icon.png`、`.github/readme/`（README 截圖）、`public/og-image.png`、`public/og-image-en.png`。
- 製作方式：用 PixelLab 生成後挑選、修改。
- 授權：**All rights reserved**，著作權人 xMikux。沒有事先取得書面同意，不可以複製、散布、修改，也不可以用在別的作品或專案裡。
- `public/hosted-cloudflare-pages.svg`、`public/simple-analytics-badge.svg` 兩張徽章是作者自己畫的，其中的商標分別屬於 Cloudflare 與 Simple Analytics。

- Scope: `public/assets/` (the in-game images, including `public/assets/devroom/` and `public/assets/ach/`), `public/favicon-32.png`, `public/apple-touch-icon.png`, `.github/readme/` (README screenshots), `public/og-image.png`, and `public/og-image-en.png`.
- How it was made: generated with PixelLab, then selected and edited.
- License: **All rights reserved**, copyright xMikux. You may not copy, distribute, modify, or reuse the art in other works or projects without prior written permission.
- The author drew the badges `public/hosted-cloudflare-pages.svg` and `public/simple-analytics-badge.svg`. The trademarks shown belong to Cloudflare and Simple Analytics, respectively.

## 音樂與音效 Music and sound effects

- 範圍：`public/audio/` 與 `audio-source/` 底下的音檔。
- 自己製作的 `public/audio/original/`（開場、過場、過關、失敗、祭典點燈、開發者的小房間主題曲，以及落選的 `reject-*`）：xMikux 用 `scripts/chiptune.mjs` 程式合成，沒有取樣任何現成音源。授權跟上面的美術一樣是 **All rights reserved**，著作權人 xMikux。產生器 `scripts/chiptune.mjs` 是程式碼，照 MIT；它產生的音檔不是程式碼，不適用 MIT。
- 其他的檔案：**照各自的授權**，不是這個專案的授權。每一首曲子、每個音效的名稱、作者、來源網址、授權與有沒有修改，都記在 [`public/content/shared/credits.json`](public/content/shared/credits.json)（遊戲的「關於」頁也是從這個檔案產生的）。目前只有兩種：
  - CC0 1.0：<https://creativecommons.org/publicdomain/zero/1.0/>
  - CC BY 4.0（要標示作者、附授權連結、註明有沒有改過）：<https://creativecommons.org/licenses/by/4.0/>
- 另外使用這些音檔時，請照該首曲子自己的授權與標示方式。`public/audio/CREDITS.md` 有轉檔與調整音量的做法。

- Scope: audio files under `public/audio/` and `audio-source/`.
- The original files in `public/audio/original/` (intro, travel, clear and fail, festival lighting, the Developer's Den room theme, plus the rejected `reject-*` candidates) were synthesized in code by xMikux with `scripts/chiptune.mjs`, with no samples from existing recordings. Like the art above, they are **All rights reserved**, copyright xMikux. The generator `scripts/chiptune.mjs` is code and is under MIT; the audio it produces is not code and is not covered by MIT.
- Everything else: **each file keeps its own license**, not this project's. For every track and sound effect, the title, author, source URL, license, and whether it was modified are recorded in [`public/content/shared/credits.json`](public/content/shared/credits.json) (the game's About page is generated from the same file). There are two licenses at the moment:
  - CC0 1.0: <https://creativecommons.org/publicdomain/zero/1.0/>
  - CC BY 4.0 (credit the author, link the license, and say whether you changed it): <https://creativecommons.org/licenses/by/4.0/>
- If you reuse these files, follow the license and credit style of each one. `public/audio/CREDITS.md` describes how the files were converted and loudness-adjusted.

## 字型 Font

- 範圍：`public/fonts/Cubic_11.woff2`、`public/fonts/Cubic_11-title.woff2`、`public/fonts/Cubic_11-game.woff2`、`public/fonts/Cubic_11-other.woff2`。
- 授權：俐方體 11 號（Cubic 11），Copyright (c) 2022-2025 ACh、Copyright (c) 2022 Cubic 11 Project Authors（字型內含的 M+ FONTS PROJECT、COZ 著作權聲明見授權檔），**SIL Open Font License 1.1**。授權全文在 [`public/fonts/Cubic_11-LICENSE.txt`](public/fonts/Cubic_11-LICENSE.txt)。轉散布時要附上這份授權與著作權聲明。
- `Cubic_11-title.woff2` 是從 Cubic 11 衍生的子集，只留下標題「Pixel Postmortem」用到的字元（`scripts/title-font.sh` 產生），同樣採 SIL OFL 1.1。
- `Cubic_11-game.woff2`、`Cubic_11-other.woff2` 是把 Cubic 11 分成兩段的衍生字型：前者是遊戲畫面用得到的字元，後者是其他字元（`scripts/game-font.sh` 產生），兩段合起來就是完整字型的所有字元，同樣採 SIL OFL 1.1。

- Scope: `public/fonts/Cubic_11.woff2`, `public/fonts/Cubic_11-title.woff2`, `public/fonts/Cubic_11-game.woff2` and `public/fonts/Cubic_11-other.woff2`.
- License: Cubic 11, Copyright (c) 2022-2025 ACh and Copyright (c) 2022 Cubic 11 Project Authors (the M+ FONTS PROJECT and COZ notices it includes are in the license file), under the **SIL Open Font License 1.1**. The full text is in [`public/fonts/Cubic_11-LICENSE.txt`](public/fonts/Cubic_11-LICENSE.txt). If you redistribute the font, include the license and the copyright notice.
- `Cubic_11-title.woff2` is a subset derived from Cubic 11 that keeps only the characters of the title "Pixel Postmortem" (made by `scripts/title-font.sh`). It is under the same SIL OFL 1.1.
- `Cubic_11-game.woff2`, and `Cubic_11-other.woff2` are derived from Cubic 11 by splitting it in two: the characters the game shows, and all the other characters (made by `scripts/game-font.sh`). Together they hold every character of the full font. They are under the same SIL OFL 1.1.

## 書面報告 Written report

`report/` 收錄期末書面報告的 Typst 原始檔。報告由 xMikux 研究與撰寫，撰寫時使用 AI 協助查資料與起草。封面保留當初繳交時使用的組員代稱。報告為 **All rights reserved**，著作權人為 xMikux。報告引用的報導、公告與文件屬於各自的來源。

`report/` contains the Typst source for the final written report. Researched and written by xMikux with AI assistance for research and drafting; the cover keeps the team aliases used when the report was submitted. **All rights reserved**, copyright xMikux. Cited news reports, announcements, and documents belong to their respective sources.
