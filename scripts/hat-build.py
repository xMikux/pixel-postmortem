"""把 art/hats/ 的彩蛋道具（舉在頭上，程式裡叫 hat）原圖（32×32、四周有空白）裁掉空白、等比縮成角色頭上的大小，寫進 public/assets/ 並登記 manifest.json。

執行：uv run --with pillow python scripts/hat-build.py（單獨跑完要再跑 npm run art:pack 重新打包合圖）
art-build.py 重寫 manifest 時也會呼叫這裡的 build()，帽子不會掉。圖放在 public/assets/hats/（Task RF9，見 art_layout.py）。
"""
import json
import os
import sys

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from art_layout import file_of, guard_output  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'art', 'hats')
OUT = os.path.join(ROOT, 'public', 'assets')
# 縮好的寬度（px）；高度照原圖比例。角色是 32×32，頭大約 18–22 px 寬。皇冠用原圖的 18 px（不縮，最清楚）。
WIDTHS = {'straw': 18, 'party': 12, 'headphones': 20, 'hardhat': 14, 'fox': 14, 'crown': 18}
# 第二批 17 樣（不透明、單色底）：從四個角往內連通填充去背，再等比縮進 16×16 以內（本來就比較小的不縮）。
FIT = 16
SECOND = ['candyapple', 'takoyaki', 'goldfish', 'magnifier', 'beacon', 'trophy', 'capsule', 'container', 'ram', 'wrench',
          'helm', 'database', 'parcel', 'keycard', 'globe', 'mallet', 'lantern']
TOLERANCE = 12   # 跟角落顏色每個色版差這麼多以內算背景；描邊的深色（約 26,28,44）不會被吃掉


def clear_background(im):
    px = im.load()
    w, h = im.size
    seen = set()
    stack = [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]
    corners = {px[x, y][:3] for x, y in stack}
    def near(c):
        return any(all(abs(a - b) <= TOLERANCE for a, b in zip(c[:3], k)) for k in corners)
    while stack:
        x, y = stack.pop()
        if (x, y) in seen or not (0 <= x < w and 0 <= y < h) or not near(px[x, y]):
            continue
        seen.add((x, y))
        px[x, y] = (0, 0, 0, 0)
        stack += [(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)]
    return im


def build(manifest, out=OUT):
    guard_output(out, ROOT)
    for name in [*WIDTHS, *SECOND]:
        key = 'hat-' + name
        im = Image.open(os.path.join(SRC, key + '.png')).convert('RGBA')
        if name in SECOND:
            im = clear_background(im)
        im = im.crop(im.getchannel('A').getbbox())
        width = WIDTHS.get(name) or min(im.width, round(im.width * FIT / max(im.width, im.height)))
        if width != im.width:
            im = im.resize((width, max(1, round(im.height * width / im.width))), Image.BOX)
        im.putalpha(im.getchannel('A').point(lambda v: 255 if v >= 110 else 0))   # 縮圖的半透明邊緣收成實心像素
        path = os.path.join(out, file_of(key))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        im.save(path, optimize=True)
        manifest[key] = file_of(key)
    return manifest


if __name__ == '__main__':
    path = os.path.join(OUT, 'manifest.json')
    with open(path) as f:
        manifest = json.load(f)
    build(manifest)
    with open(path, 'w') as f:
        json.dump(dict(sorted(manifest.items())), f, indent=2, ensure_ascii=False)
        f.write('\n')
    print(len(WIDTHS) + len(SECOND), 'hats（記得跑 npm run art:pack 重新打包合圖）')
