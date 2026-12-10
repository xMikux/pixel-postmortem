# 音樂與音效的來源

| 檔案 | 來源 | 授權 | 進 git |
|---|---|---|---|
| `cc0/junkala-*.mp3`、`cc0/sfx-*.wav` | Juhani Junkala（SubspaceAudio），OpenGameArt：5 Chiptunes (Action)、4 Chiptunes (Adventure)、512 Sound Effects (8-bit style) | CC0 1.0 | 進 |
| `cc0/kenney-jingle-nes00.mp3` | Kenney, Music Jingles https://kenney.nl/assets/music-jingles | CC0 1.0 |進（12/10 起過關改用自製的 `original/jingle-clear.wav`，這個只在開發者小房間播放「換掉的舊音效」） |
| `ccby/peritune-ohayashi2a-loop.mp3` | [「Ohayashi2」A 版（循環版），PeriTune](https://peritune.com/blog/2020/09/13/ohayashi2/) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 進（祭典廣場 `plaza` 的背景音樂） |

`cc0/` 的音樂是從原檔轉成 MP3（libmp3lame -q:a 4），音效是原檔。PeriTune 的 MP3 保留原檔，只改檔名。

## 其他曲子

「處理」欄的共通做法：轉成 MP3（libmp3lame -q:a 4、44.1 kHz、立體聲，與 `cc0/junkala-level1.mp3` 相同）、調整音量（整體響度 −10 LUFS、true peak ≤ −1 dBTP，用固定增益加限幅器；`stageSelect`、`stage1` 調到 −13 LUFS，`nighttide` −13.5，`oboro` −12.5，`finale` −12）。原檔開頭或結尾有超過 0.15 秒的靜音才剪掉，其他不剪、不加淡出。

### 進 git

| 檔案 | 曲名 | 作者／網站 | 授權 | 原始網址 | 處理 |
|---|---|---|---|---|---|
| `cc0/junkala-stage-select.mp3` | 4. Stage Select | Juhani Junkala（SubspaceAudio） | CC0 1.0 | https://opengameart.org/content/4-chiptunes-adventure | 從 OGG 原檔轉 MP3、調整音量 |
| `cc0/junkala-stage-1.mp3` | 1. Stage 1 | Juhani Junkala（SubspaceAudio） | CC0 1.0 | https://opengameart.org/content/4-chiptunes-adventure | 從 OGG 原檔轉 MP3、調整音量 |
| `ccby/avgvsta-nighttide-waltz.mp3` | 18 - Nighttide Waltz | Avgvsta | CC BY 4.0 | https://opengameart.org/content/generic-8-bit-jrpg-soundtrack | 從 OGG 原檔轉 MP3（單聲道轉立體聲）、調整音量 |
| `ccby/avgvsta-rebels-be.mp3` | 06 - Rebels Be | Avgvsta | CC BY 4.0 | 同上 | 同上 |
| `ccby/avgvsta-enter-the-emperor.mp3` | 16 - Enter the Emperor | Avgvsta | CC BY 4.0 | 同上 | 同上 |
| `ccby/avgvsta-dungeon.mp3` | 15 - Dungeon | Avgvsta | CC BY 4.0 | 同上 | 同上 |
| `ccby/avgvsta-victory.mp3` | 17 - Victory | Avgvsta | CC BY 4.0 | 同上 | 同上 |
| `ccby/avgvsta-finale.mp3` | 25 - Finale | Avgvsta | CC BY 4.0 | 同上 | 同上 |
| `ccby/peritune-oboro2-loop.mp3` | Oboro2（循環版） | PeriTune https://peritune.com/ | CC BY 4.0（2019 年公開的曲子） | https://peritune.com/blog/2019/04/10/oboro2/ | 重新編碼成 MP3、調整音量 |

CC BY 4.0 的標示：

```
Music: "Generic 8-bit JRPG Soundtrack" by Avgvsta — CC BY 4.0
  https://opengameart.org/content/generic-8-bit-jrpg-soundtrack
  Tracks: Nighttide Waltz, Rebels Be, Enter the Emperor, Dungeon, Victory, Finale
  Changes: converted to MP3 (mono to stereo), loudness adjusted
Music: "Oboro2" by PeriTune — CC BY 4.0
  https://peritune.com/blog/2019/04/10/oboro2/
  Changes: re-encoded to MP3, loudness adjusted
Music: "Ohayashi2" by PeriTune — CC BY 4.0
  https://peritune.com/blog/2020/09/13/ohayashi2/
License: https://creativecommons.org/licenses/by/4.0/
```

只用 CC0 與 CC BY 的曲子。各場景用哪一首見 `public/content/data/audio.json`。

## 自己製作

`original/` 底下是 xMikux 用 [`scripts/chiptune.mjs`](../../scripts/chiptune.mjs) 程式合成的 8-bit 音樂與音效（方波、三角波、NES 式 LFSR 雜訊；**沒有取樣任何現成音源**，內容固定沒有亂數）。`node scripts/chiptune.mjs` 會重新產生全部十二個檔。12/10 使用者從候選裡選定，落選的留著給開發者小房間播。

- 授權：**All rights reserved**，著作權人 xMikux（跟自製美術一樣，見 [`ASSETS-LICENSE.md`](../../ASSETS-LICENSE.md)）。產生器 `scripts/chiptune.mjs` 本身是程式碼（MIT）。
- 處理：產生器直接寫成 WAV（44.1 kHz、16-bit、單聲道），不轉 MP3。`travel-loop.wav` 是剛好一小節（1656 ms、73,028 個取樣）首尾無縫的循環段：**不要剪靜音、不要轉 MP3**（MP3 編碼會在頭尾加空白，循環會有接縫）。`travel-loop.wav` 與 `travel-arrive.wav` 用同一個增益產生，不要各自再正規化。

| 檔案 | 用在哪裡 | 說明 |
|---|---|---|
| `original/intro-noir.wav` | 開場（從頭開始） | C「偵探感」：約 5.3 秒，時間點照 `introTimeline([5,10])` 寫死 |
| `original/intro-resume.wav` | 開場短版（繼續） | 約 1.7 秒 |
| `original/travel-loop.wav` | 過場（走地圖）的循環段 | steps「偵探步伐」：145 BPM，跟開場同一套低音行走 |
| `original/travel-arrive.wav` | 過場抵達時播一次 | 1.4 秒 |
| `original/jingle-clear.wav` | 過關（`sfx.clear`） | solved「破案」：開場的小調往上爬，最後翻成大調 |
| `original/jingle-fail.wav` | 失敗（`sfx.fail`） | 跟「破案」成對：同一串琶音往下走，收在低音小調往下滑 |
| `original/reject-intro-a-investigation.wav` | 開發者小房間 | 落選開場 A「調查開始」 |
| `original/reject-intro-b-minimal.wav` | 開發者小房間 | 落選開場 B「極簡」 |
| `original/reject-travel-tick.wav` | 開發者小房間 | 落選過場 tick「地圖滴答」（整段過場的示範） |
| `original/reject-travel-hop.wav` | 開發者小房間 | 落選過場 hop「輕快小跑」（整段過場的示範） |
| `original/reject-clear-fanfare.wav` | 開發者小房間 | 落選過關 fanfare「號角」 |
| `original/reject-clear-chime.wav` | 開發者小房間 | 落選過關 chime「亮晶晶」 |

換掉的舊音效 `cc0/kenney-jingle-nes00.mp3`（過關）、`cc0/sfx-negative1.wav`（失敗）留著，只在開發者小房間播放。
