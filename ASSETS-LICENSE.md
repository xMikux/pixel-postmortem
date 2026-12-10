# 素材授權 Assets license

程式碼的授權在 [`LICENSE`](LICENSE)（MIT）。這份檔案說明「程式碼以外的素材」：文字內容、美術、音樂與音效、字型。

The code is under the MIT license in [`LICENSE`](LICENSE). This file covers everything that is not code: text content, art, music and sound effects, and the font.

## 文字內容 Text content

- 範圍：`public/content/` 底下的 JSON（場景、資料、中英文字：對話、告示、成就、證據卡說明等）。
- 授權：**MIT**，跟程式碼一樣，見 [`LICENSE`](LICENSE)。
- 注意：證據卡與告示引用的新聞報導、官方公告原文屬於各自的來源，引用是為了說明事件；轉用時請照原來源的規定，並保留卡片上的出處與 Wayback 連結。

- Scope: the JSON under `public/content/` (scenes, data, and the Chinese and English text: dialogue, notices, achievements, evidence card descriptions, and so on).
- License: **MIT**, the same as the code; see [`LICENSE`](LICENSE).
- Note: quotations from news reports and official announcements on the evidence cards and notices belong to their original sources and are quoted to explain the incident. If you reuse them, follow the original source's terms and keep the source and Wayback links shown on each card.

## 美術 Art

- 範圍：`public/assets/`（遊戲內的圖片，含 `public/assets/devroom/`、`public/assets/ach/`）、`art/` 底下的原圖與後製來源（`raw/`、`raw2/`、`raw3/`、`hats/`）、`public/favicon-32.png`、`public/apple-touch-icon.png`。
- 授權：**All rights reserved**，著作權人 xMikux。沒有事先取得書面同意，不可以複製、散布、修改，也不可以用在別的作品或專案裡。
- 例外：`art/Cubic_11.ttf` 是字型，不屬於美術，見下面的「字型」。

- Scope: `public/assets/` (the in-game images, including `public/assets/devroom/` and `public/assets/ach/`), the source images and build inputs under `art/` (`raw/`, `raw2/`, `raw3/`, `hats/`), `public/favicon-32.png` and `public/apple-touch-icon.png`.
- License: **All rights reserved**, copyright xMikux. You may not copy, distribute, modify, or reuse the art in other works or projects without prior written permission.
- Exception: `art/Cubic_11.ttf` is a font, not art; see "Font" below.

## 音樂與音效 Music and sound effects

- 範圍：`public/audio/` 與 `audio-source/` 底下的音檔。
- 自己製作的 `public/audio/original/`（開場、過場、過關、失敗，以及落選的 `reject-*`）：xMikux 用 `scripts/chiptune.mjs` 程式合成，沒有取樣任何現成音源。授權跟上面的美術一樣是 **All rights reserved**，著作權人 xMikux。產生器 `scripts/chiptune.mjs` 是程式碼，照 MIT；它產生的音檔不是程式碼，不適用 MIT。
- 其他的檔案：**照各自的授權**，不是這個專案的授權。每一首曲子、每個音效的名稱、作者、來源網址、授權與有沒有修改，都記在 [`public/content/shared/credits.json`](public/content/shared/credits.json)（遊戲的「關於」頁也是從這個檔案產生的）。目前只有兩種：
  - CC0 1.0：<https://creativecommons.org/publicdomain/zero/1.0/>
  - CC BY 4.0（要標示作者、附授權連結、註明有沒有改過）：<https://creativecommons.org/licenses/by/4.0/>
- 另外使用這些音檔時，請照該首曲子自己的授權與標示方式。`public/audio/CREDITS.md` 有轉檔與調整音量的做法。

- Scope: audio files under `public/audio/` and `audio-source/`.
- The original files in `public/audio/original/` (intro, travel, clear and fail, plus the rejected `reject-*` candidates) were synthesized in code by xMikux with `scripts/chiptune.mjs`, with no samples from existing recordings. Like the art above, they are **All rights reserved**, copyright xMikux. The generator `scripts/chiptune.mjs` is code and is under MIT; the audio it produces is not code and is not covered by MIT.
- Everything else: **each file keeps its own license**, not this project's. For every track and sound effect, the title, author, source URL, license and whether it was modified are recorded in [`public/content/shared/credits.json`](public/content/shared/credits.json) (the game's About page is generated from the same file). There are two licenses at the moment:
  - CC0 1.0: <https://creativecommons.org/publicdomain/zero/1.0/>
  - CC BY 4.0 (credit the author, link the license, and say whether you changed it): <https://creativecommons.org/licenses/by/4.0/>
- If you reuse these files, follow the license and credit style of each one. `public/audio/CREDITS.md` describes how the files were converted and loudness-adjusted.

## 字型 Font

- 範圍：`public/fonts/Cubic_11.woff2`，以及 `art/Cubic_11.ttf`（後製腳本畫表情泡泡用）。
- 授權：俐方體 11 號（Cubic 11），**SIL Open Font License 1.1**。授權全文在 [`public/fonts/Cubic_11-LICENSE.txt`](public/fonts/Cubic_11-LICENSE.txt) 與 [`art/Cubic_11-OFL.txt`](art/Cubic_11-OFL.txt)。轉散布時要附上這份授權與著作權聲明。

- Scope: `public/fonts/Cubic_11.woff2`, and `art/Cubic_11.ttf` (used by the art build script to draw emote bubbles).
- License: Cubic 11, under the **SIL Open Font License 1.1**. The full text is in [`public/fonts/Cubic_11-LICENSE.txt`](public/fonts/Cubic_11-LICENSE.txt) and [`art/Cubic_11-OFL.txt`](art/Cubic_11-OFL.txt). If you redistribute the font, include the license and the copyright notice.
