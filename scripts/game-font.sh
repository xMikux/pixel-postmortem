#!/bin/sh
# 把完整字型 public/fonts/Cubic_11.woff2 分成兩段，並把兩段的 unicode-range 寫進 public/css/tokens.css：
# - Cubic_11-game.woff2：遊戲畫面用得到的字（scripts/font-chars.mjs 列出：內容檔、字典、HTML、CSS、程式裡的字串，加上可列印的 ASCII）。
# - Cubic_11-other.woff2：完整字型裡其他的字（暱稱等打進來的字才用到）。
# 加了新字（改內容、字典或介面文字）就要重跑；test/content/game-font.test.js 會提醒。
# fonttools 裝在系統暫存資料夾的臨時 venv，做完就刪，不加進 package.json。
# 衍生字型照 Cubic 11 的 SIL OFL 1.1（public/fonts/Cubic_11-LICENSE.txt），只保留 Windows 平台（platform 3）的 name 記錄（含 name ID 0 的著作權與授權文字，原版 Cubic 11 的 Mac 舊平台記錄不保留）。
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
VENV=$(mktemp -d "${TMPDIR:-/tmp}/game-font-venv.XXXXXX")
trap 'rm -rf "$VENV"' EXIT
node "$ROOT/scripts/font-chars.mjs" > "$VENV/chars.txt"
python3 -m venv "$VENV"
"$VENV/bin/pip" install --quiet 'fonttools==4.*' 'brotli==1.*'
"$VENV/bin/python" - "$ROOT" "$VENV" <<'PY'
import re, subprocess, sys
from fontTools.ttLib import TTFont
root, work = sys.argv[1], sys.argv[2]
fonts = f'{root}/public/fonts'
cmap = set(TTFont(f'{fonts}/Cubic_11.woff2').getBestCmap())
used = {ord(ch) for ch in open(f'{work}/chars.txt', encoding='utf8').read()}
game = sorted(cmap & used)
other = sorted(cmap - used)

# 依字元碼排列「字型有的字」與「遊戲用到的字」，連續屬於同一段的併成一個範圍（中間沒人用的字元碼一起包進去）。
# 遊戲用到、字型卻沒有的字（例如 ▶）歸遊戲那段；Cubic_11-other.woff2 宣告在前面，用非可列印 ASCII 的寬範圍，
# 同字族由後往前比對時會先命中 Cubic_11-game.woff2，不必在 CSS 裡列出十幾 KB 的補集。
# 但遊戲那段找不到這些字時，瀏覽器會退回前一個宣告、下載 Cubic_11-other.woff2 再找一次（打開地圖看到 🔒 就多抓 324 KB），
# 所以寬範圍要扣掉這些字元碼（只有十來個），讓它們直接退回系統字。
def ranges(points, label):
    out = []
    for cp in points:
        mine = label(cp)
        if out and out[-1][0] == mine:
            out[-1][2] = cp
        else:
            out.append([mine, cp, cp])
    return out

runs = ranges(sorted(cmap | used), lambda cp: cp in used)
game_range = ','.join(f'U+{a:X}' if a == b else f'U+{a:X}-{b:X}' for m, a, b in runs if m)
absent = sorted(cp for cp in used - cmap if cp >= 0x7F)
def span(a, b):
    return f'U+{a:X}' if a == b else f'U+{a:X}-{b:X}'
other_parts, start = ['U+0-1F'], 0x7F
for cp in absent:
    if cp > start:
        other_parts.append(span(start, cp - 1))
    start = cp + 1
other_parts.append(span(start, 0x10FFFF))
other_range = ','.join(other_parts)

for name, points in (('game', game), ('other', other)):
    subprocess.run([f'{work}/bin/pyftsubset', f'{fonts}/Cubic_11.woff2',
                    '--unicodes=' + ','.join(f'{cp:X}' for cp in points),
                    "--name-IDs=*", "--name-languages=*", '--flavor=woff2',
                    f'--output-file={fonts}/Cubic_11-{name}.woff2'], check=True)

path = f'{root}/public/css/tokens.css'
text = open(path, encoding='utf8').read()
for name, value in (('other', other_range), ('game', game_range)):
    pattern = re.compile(r'(src: url\("/fonts/Cubic_11-' + name + r'\.woff2"\) format\("woff2"\);\n  font-display: swap;\n  unicode-range: )[^;]*;')
    text, count = pattern.subn(lambda m: m.group(1) + value + ';', text)
    if count != 1:
        sys.exit(f'tokens.css 找不到 Cubic_11-{name}.woff2 的 @font-face')
if text.index('Cubic_11-other.woff2') > text.index('Cubic_11-game.woff2'):
    sys.exit('tokens.css 裡 Cubic_11-other.woff2 要宣告在 Cubic_11-game.woff2 前面')
open(path, 'w', encoding='utf8').write(text)
print(f'Cubic_11-game.woff2：{len(game)} 字；Cubic_11-other.woff2：{len(other)} 字；遊戲用到、字型沒有的 {len(absent)} 個字退回系統字')
PY
ls -l "$ROOT/public/fonts"/Cubic_11-game.woff2 "$ROOT/public/fonts"/Cubic_11-other.woff2
