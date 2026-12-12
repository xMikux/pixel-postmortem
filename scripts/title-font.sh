#!/bin/sh
# 產生標題用的小字型 public/fonts/Cubic_11-title.woff2：從 Cubic_11.woff2 取出兩種語言 game.title 用到的字元。
# 標題畫面的 h1 先用它畫，不必等 400 KB 的完整字型；改了 game.title 就要重跑（test/content/title-font.test.js 會提醒）。
# fonttools 裝在系統暫存資料夾的臨時 venv，做完就刪，不加進 package.json。
# 衍生字型照 Cubic 11 的 SIL OFL 1.1（public/fonts/Cubic_11-LICENSE.txt），只保留 Windows 平台（platform 3）的 name 記錄（含 name ID 0 的著作權與授權文字，原版 Cubic 11 的 Mac 舊平台記錄不保留）。
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
TEXT=$(node --input-type=module -e "
import { readFileSync } from 'node:fs';
const titles = ['zh-TW', 'en'].map((lang) => JSON.parse(readFileSync('$ROOT/public/content/shared/i18n/' + lang + '/core.json', 'utf8')).game.title);
process.stdout.write([...new Set(titles.join(''))].sort().join(''));
")
VENV=$(mktemp -d "${TMPDIR:-/tmp}/title-font-venv.XXXXXX")
trap 'rm -rf "$VENV"' EXIT
python3 -m venv "$VENV"
"$VENV/bin/pip" install --quiet 'fonttools==4.*' 'brotli==1.*'
"$VENV/bin/pyftsubset" "$ROOT/public/fonts/Cubic_11.woff2" \
  --text="$TEXT" --name-IDs='*' --name-languages='*' --flavor=woff2 \
  --output-file="$ROOT/public/fonts/Cubic_11-title.woff2"
echo "Cubic_11-title.woff2：「${TEXT}」$(wc -c < "$ROOT/public/fonts/Cubic_11-title.woff2" | tr -d ' ') bytes"
