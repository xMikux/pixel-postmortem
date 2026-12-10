"""把 art/raw3/ 的公開版新圖（PixelLab，2026-12-09）後製成 public/assets/ 的成品，並登記 manifest.json。

這支只管 Task G 的六張：fragment、shadow、icon-evidence、calendar、config-cabinet、notice-board。
（raw3 其他幾張——門、展示台、紀念碑、計數石、沒蓋完的牆——由各自的 Task 處理，不在這裡。）

執行：uv run --with pillow python scripts/raw3-build.py
  只重畫這支腳本自己的成品、只改 manifest 裡自己的條目，別的條目與順序原樣保留。
art-build.py 整批重建時也會呼叫這裡的 build()，所以這些圖不會被它清掉（做法跟 hat-build.py 一樣）。
單獨跑完要再跑 npm run art:pack 重新打包合圖；圖放在哪個資料夾見 art_layout.py（Task RF9）。
原圖不要手改；要調整就改這支腳本再重跑。
"""
import json
import os
import sys

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from art_layout import file_of, guard_output  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'art', 'raw3')
OUT = os.path.join(ROOT, 'public', 'assets')

INK = (44, 42, 39, 255)          # 日曆原圖的描邊色
PAGE = (254, 253, 251, 255)      # 日曆的紙
PAGE_SHADE = (177, 176, 174, 255)  # 紙右緣與下緣的陰影
RED = (208, 44, 70, 255)         # 日曆原圖紅圈的深紅，拿來當月份的色帶
RED_HI = (255, 51, 88, 255)      # 紅圈的亮紅，色帶最上面一列
GLINT = (240, 248, 250, 255)     # 碎片的亮點
GLOW = (76, 222, 224)            # 碎片的主色，光暈用
FRAG_EDGE = (18, 52, 70, 255)   # 碎片的描邊：很深的青藍
RIM = (239, 233, 248, 255)       # 影子外圈的淡紫白（原圖眼睛的顏色）；畫的時候整隻是 0.6 透明，所以這裡給實心

# 間奏的月曆翻到這一天（10 月 14 日，第二次入侵）。要改日期只改這兩個數字，並補上用到的數字點陣。
CAL_MONTH, CAL_DAY = 10, 14
SMALL = {   # 3×5，白字，放在紅色帶上
    '0': ('###', '#.#', '#.#', '#.#', '###'),
    '1': ('.#.', '##.', '.#.', '.#.', '###'),
}
BIG = {     # 高 7，深色字，日期
    '1': ('.#.', '##.', '.#.', '.#.', '.#.', '.#.', '###'),
    '4': ('...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'),
}


def load(name):
    return Image.open(os.path.join(SRC, name + '.png')).convert('RGBA')


def trim(im):
    return im.crop(im.getbbox())


def strip_of(frames):
    w, h = frames[0].size
    out = Image.new('RGBA', (w * len(frames), h))
    for i, f in enumerate(frames):
        out.paste(f, (i * w, 0))
    return out


def head_top(im):
    return im.getchannel('A').getbbox()[1]


def stamp(im, text, glyphs, x, y, color):
    """把點陣字蓋到圖上，回傳右邊界（下一個字從這裡開始）。字與字之間空 1 px。"""
    for ch in text:
        if ch not in glyphs:
            raise SystemExit(f'raw3-build：數字「{ch}」還沒有點陣，請在 SMALL／BIG 補上')
        rows = glyphs[ch]
        for dy, row in enumerate(rows):
            for dx, c in enumerate(row):
                if c == '#':
                    im.putpixel((x + dx, y + dy), color)
        x += len(rows[0]) + 1
    return x - 1


def text_width(text, glyphs):
    return sum(len(glyphs[ch][0]) for ch in text) + len(text) - 1


# ── 紀錄碎片：6 格，上下浮動＋光暈明暗＋亮點閃一下＋地上的影子（跟角色腳下的影子同一個深淺）──
FRAG_W, FRAG_H = 24, 30
FRAG_BOB = (0, -1, -2, -2, -1, 0)                  # 每格往上幾 px
FRAG_GLOW = ((70, 30, 0), (105, 52, 18), (140, 80, 34), (140, 80, 34), (105, 52, 18), (70, 30, 0))   # 往外 1、2、3 px 的透明度
FRAG_SHADOW = {0: (8, 12, 8), -1: (6, 10, 6), -2: (4, 8, 4)}   # 浮得越高影子越小（三列的寬度）
FRAG_GLINT = ('', '.', '+', '+', '.', '')         # 左上角的亮點：沒有、1 px、十字


def grow(points):
    """往上下左右各長 1 px（不含斜角，光暈才是圓的）。"""
    return points | {(x + dx, y + dy) for x, y in points for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))}


def fragment_frames():
    raw = load('fragment')
    px = raw.load()
    # 原圖左上角有兩顆落單的亮點（8,8）、（9,9），拿掉，改成程式畫的閃光
    for x, y in ((8, 8), (9, 9)):
        px[x, y] = (0, 0, 0, 0)
    crystal = trim(raw)                                  # 16×15
    cx = (FRAG_W - crystal.width) // 2
    rest = FRAG_H - 6 - crystal.height                    # 靜止時晶體底部離地 4 px
    frames = []
    for bob, alphas, glint in zip(FRAG_BOB, FRAG_GLOW, FRAG_GLINT):
        im = Image.new('RGBA', (FRAG_W, FRAG_H))
        # 影子
        for row, width in enumerate(FRAG_SHADOW[bob]):
            for x in range(FRAG_W // 2 - width // 2, FRAG_W // 2 + width // 2):
                im.putpixel((x, FRAG_H - 3 + row), (0, 0, 0, 69))
        # 光暈：晶體的外形往外長三圈，越外面越淡
        top = rest + bob
        solid = {(cx + x, top + y) for y in range(crystal.height) for x in range(crystal.width) if crystal.getpixel((x, y))[3]}
        # 原圖沒有描邊，在九區域叢集的青色地板上會糊掉；補一圈深色的邊（別的物件也都有深色描邊），光暈畫在邊的外面
        edge = grow(solid) - solid
        for x, y in edge:
            im.putpixel((x, y), FRAG_EDGE)
        ring, seen = solid | edge, solid | edge
        for alpha in alphas:
            ring = grow(ring) - seen
            seen |= ring
            for x, y in ring:
                if alpha and 0 <= x < FRAG_W and 0 <= y < FRAG_H - 3:
                    im.putpixel((x, y), GLOW + (alpha,))
        im.alpha_composite(crystal, (cx, top))
        # 亮點
        gx, gy = cx - 2, top - 1
        if glint:
            im.putpixel((gx, gy), GLINT)
        if glint == '+':
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                im.putpixel((gx + dx, gy + dy), GLINT)
        frames.append(im)
    return frames


# ── 攻擊者的影子：32×32 不裁邊（跟其他角色一樣）；走路先用程式做 4 格：一腳抬起時身體跟著高 1 px ──
LEFT_FOOT, RIGHT_FOOT = range(11, 16), range(17, 21)    # 兩隻腳在原圖的欄位
GROUND_ROWS = (26, 27)


def shadow_step(base, standing):
    """身體整個往上 1 px；站著的那隻腳留在地上，另一隻就等於抬起來了。"""
    out = Image.new('RGBA', base.size)
    out.paste(base, (0, -1))
    for x in standing:
        for y in GROUND_ROWS:
            out.putpixel((x, y), base.getpixel((x, y)))
    return out


def rim(im):
    """輪廓外面加一圈淡紫色的邊：影子是深紫色、又畫成半透明，在深色地板上不加邊會看不到。"""
    out = im.copy()
    a = im.getchannel('A').load()
    w, h = im.size
    for y in range(h):
        for x in range(w):
            if a[x, y]:
                continue
            if any(0 <= x + dx < w and 0 <= y + dy < h and a[x + dx, y + dy] for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                out.putpixel((x, y), RIM)
    return out


def calendar_image():
    im = load('calendar')
    px = im.load()
    reds = {(255, 109, 135), (208, 44, 70), (255, 153, 185), (255, 51, 88), (255, 141, 82)}
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if a and (r, g, b) in reds:
                px[x, y] = PAGE                           # 原圖畫的紅圈「12」塗掉
            elif a and (r, g, b) == (133, 132, 131) and y >= 30:
                px[x, y] = (0, 0, 0, 0)                   # 原圖底下的灰色影子拿掉（別的物件都沒有畫影子）
    # 右下角翻起來的紙角也塗掉：留著會貼在日期旁邊，看起來像多一個字
    for y in range(21, 25):
        for x in range(18, 23):
            px[x, y] = PAGE
    px[23, 24] = PAGE_SHADE
    for x in range(20, 23):
        px[x, 25] = PAGE_SHADE
    # 月份：紙的上緣一條紅色帶，白字
    for y in range(10, 17):
        for x in range(8, 24):
            px[x, y] = RED_HI if y == 10 else RED
    month = str(CAL_MONTH)
    stamp(im, month, SMALL, 8 + (16 - text_width(month, SMALL)) // 2, 11, PAGE)
    # 日期：色帶下面的大字
    day = str(CAL_DAY)
    stamp(im, day, BIG, 8 + (16 - text_width(day, BIG)) // 2, 18, INK)
    return trim(im)


def build(manifest, out=OUT):
    guard_output(out, ROOT)

    def save(im, key, meta=None):
        path = os.path.join(out, file_of(key))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        im.save(path, optimize=True)
        manifest[key] = {'file': file_of(key), **meta} if meta else file_of(key)

    save(strip_of(fragment_frames()), 'fragment', {'frames': len(FRAG_BOB), 'fps': 6})

    shadow = load('shadow')
    walk = [shadow, shadow_step(shadow, RIGHT_FOOT), shadow, shadow_step(shadow, LEFT_FOOT)]
    # headTop 用加邊之前的圖算（頭頂是兜帽，不是那圈邊）
    save(rim(shadow), 'char-shadow', {'headTop': [head_top(shadow)]})
    save(strip_of([rim(f) for f in walk]), 'char-shadow-walk', {'frames': len(walk), 'fps': 8, 'headTop': [head_top(f) for f in walk]})

    save(trim(load('icon-evidence')), 'icon-evidence')
    save(calendar_image(), 'calendar')
    save(trim(load('config-cabinet')), 'config-cabinet')
    save(trim(load('notice-board')), 'notice-board')
    return manifest


if __name__ == '__main__':
    path = os.path.join(OUT, 'manifest.json')
    with open(path) as f:
        manifest = json.load(f)
    before = set(manifest)
    build(manifest)
    with open(path, 'w') as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)   # 不重排：別人加的條目順序不動
        f.write('\n')
    print('raw3:', sorted(set(manifest) - before) or '（條目都已經在 manifest 裡，只重畫了圖）', '（記得跑 npm run art:pack 重新打包合圖）')
