"""（從 zeabur-rpg 複製；Task RF9 改成只輸出、不刪檔，圖放進分類資料夾，最後打包合圖。）

把 art/raw/、art/raw2/、art/raw3/、art/hats/ 的原圖後製成 public/assets/ 的成品，寫出 manifest.json，再打包合圖。

執行：npm run art（= uv run --with pillow python scripts/art-build.py）
  --out <資料夾>  輸出到別的地方（先在暫存資料夾試：npm run art -- --out /tmp/assets-try）。
                  KEEP 會沿用 art/atlas-input/ 的小圖與 public/assets/ 的現有成品。
  --no-pack       只產生單張圖與 manifest，不打包合圖（之後可以單獨跑 npm run art:pack）。
原圖不要手改；要調整就改這支腳本再重跑。

這支腳本只寫檔、不刪檔：
- 不會刪 public/assets/ 的任何圖；不再產生、或搬了位置的舊圖會留著，最後列出來。
  要清掉時另外跑 npm run art:clean（先列出要刪的檔，加 -- --yes 才真的刪）。
- 不會刪、不會覆蓋 art/ 的任何檔（輸出位置在 art/ 裡會直接停下）。
- 舊 manifest 裡、這支腳本沒產生的條目全部照抄（KEEP 是「確定不是這支腳本產生的成品」，另外列出不在 KEEP 的）。

圖放在哪個資料夾、打包進哪張合圖由 scripts/art_layout.py 決定；合圖由 scripts/art-pack.py 產生。
小圖在暫存資料夾處理，最後發佈 atlas 與 manifest。連續圖有 frames、fps，角色另有逐格的 headTop。
"""
import argparse
import colorsys
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from art_layout import entry_file, file_of, guard_output  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'art', 'raw')      # 第一批（試用額度）：角色、物件、圖示、400×224 的房間
RAW2 = os.path.join(ROOT, 'art', 'raw2')    # 第二批（付費）：640×360 的房間、動畫、擺設、外框
ASSETS = os.path.join(ROOT, 'public', 'assets')   # 提交的成品（KEEP 的圖、舊 manifest 從這裡讀）
_args = argparse.ArgumentParser(description='把 art/ 的原圖後製成 public/assets/ 的成品（只寫檔、不刪檔）')
_args.add_argument('--out', default=ASSETS, help='輸出資料夾（預設 public/assets）')
_args.add_argument('--no-pack', action='store_true', help='不打包合圖')
ARGS = _args.parse_args()
if not os.path.isdir(RAW):
    raise SystemExit('找不到 art/：這支要在有原稿的私有 repo 或本機跑。公開 repo 可用 npm run art:pack 從現有合圖重打包')
DEST = os.path.abspath(ARGS.out)
guard_output(DEST, ROOT)
stage = None if ARGS.no_pack else tempfile.TemporaryDirectory()
OUT = DEST if stage is None else os.path.join(stage.name, 'assets')
os.makedirs(OUT, exist_ok=True)
manifest = {}
# 不是這支腳本產生的成品：腳本不能覆寫，manifest 條目從舊的 manifest.json 照抄。
# emotes：原版後來加了 smile、laugh、flower、sparkle 四格（共 13 格），那四格不是這支腳本畫的；
# 這支腳本只畫得出前 9 格，所以保留提交的成品，不覆蓋。
ROOMS_KEPT = tuple('room-' + k for k in ('lobby', 'services', 'cache', 'mgmt', 'cluster', 'interlude', 'octgate', 'octcluster',
                                         'defend', 'festival', 'proddb', 'rooftop', 'sanctum'))
KEEP = ('parcel', 'prop-box', 'prop-ema', 'prop-mailbox', 'emotes',
        # 公開版各 Task 直接從 art/raw3/ 複製進來的成品（Task I1 補列）。count-stone 與 pillar 改由下面「raw3 的計數石與柱子」產生，不在這裡。
        'door-locked', 'door-open', 'egg-spot', 'monument', 'pedestal', 'shadow', 'wall-unfinished',
        'conclusion-stone',
        # 十一張房間背景：原版後來直接提交重繪版（zeabur-rpg 94f22da、後巷 f349c67），art/raw2/ 的 pro-*.png 是舊稿。
        # 從舊稿重做會蓋掉重繪版（後巷會變回綠色法陣），所以不再產生，只保留提交的成品。room-platformdb、room-ending 照舊產生。
        *ROOMS_KEPT,
        # 12/8 合照（主控放的公開版，已拿掉部分名字；Task K2 補列）。沒有原圖，刪掉就救不回來。
        'event-photo-zh', 'event-photo-en',
        # 開發者小房間的背景與四隻謊言小生物（Task DR-2，主控從 art/raw3/ 畫好直接複製）。
        'room-devroom', 'lie-blob', 'lie-flame', 'lie-horn', 'lie-ghost',
        # 開發者小房間的實體物件（Task FX7a，主控畫在 art/raw3/devroom-props/，放在 public/assets/devroom/props/）。
        # room-devroom.png 已由 FX7a 換成擦掉左上角舊木箱的版本（原版留在 devroom/trial/room-devroom-v1.png）。
        # dr-hit-<高>：透明的點選框（不畫圓圈，點選中心落在背景那件東西上）。
        # dr-jukebox：點唱機（Task MU1 放進 devroom/props/，Task RF9 補列）。
        'dr-jukebox', 'dr-blueprint', 'dr-books', 'dr-chest-0', 'dr-chest-1', 'dr-chest-2', 'dr-chest-3', 'dr-chest-4',
        *('dr-hit-' + str(h) for h in (16, 24, 32, 48, 64, 80, 96, 112, 128, 144)),
        # 場景門標記與真相小球（Task FX9，主控畫在 art/raw3/door-marks/、art/raw3/truth.png，直接複製）。
        'door-mark-doormat', 'door-mark-scifi-pad', 'door-mark-steel-grate', 'truth',
        'dr-plaque', 'dr-sketchbook', 'dr-wardrobe', 'dr-wardrobe-open',
        # 小龍在開發者房間換上衣櫃的衣服後走路用的 32 px 圖（Task FX11，主控畫在 art/raw3/efina-dress-32/）。
        'dr-efina-dress', 'dr-efina-dress-walk',
        # 被砍掉的資料推車與無人機（Task FX13，主控放在 art/raw3/devroom-props/cut/，擺在小房間當落選展品）。
        'dr-datacart', 'dr-drone',
        # 金魚桶、提袋金魚、撈金魚與射擊攤的獎品（Task FX12，主控畫在 art/raw3/goldfish/、art/raw3/prizes/，直接複製）。
        # room-festival.png 已換成抹掉桶子的版本（art/raw3/goldfish/room-festival-notub.png）。
        'goldfish-tub', *('item-goldfish-' + k for k in ('red', 'black', 'redwhite', 'calico', 'gold')),
        *('prize-' + k for k in ('yoyo', 'duck', 'usb', 'sock', 'dragon', 'cat', 'daruma', 'candy', 'robot', 'ramune')),
        # 扭蛋的八種獎品（Task FX15，主控畫在 art/raw3/gacha/g-*.png，直接複製成 gacha-*.png）。
        *('gacha-' + k for k in ('padlock', 'oldcert', 'mfa', 'hwkey', 'firewall', 'floppy', 'shadow', 'golden')))
# KEEP 裡不寫進 manifest 的：合照由 event1208 面板用 <img> 直接讀，放進 manifest 會在開機時跟著預載（兩張約 750 KB）。
KEEP_UNLISTED = ('event-photo-zh', 'event-photo-en')


def load(name, base=RAW):
    return Image.open(os.path.join(base, name + '.png')).convert('RGBA')


def out_path(key):
    path = os.path.join(OUT, file_of(key))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    return path


def save(im, key):
    if key in KEEP:
        raise SystemExit(f'{key} 在 KEEP（提交的成品），腳本不能覆寫它')
    im.save(out_path(key), optimize=True)
    manifest[key] = file_of(key)


def save_strip(frames, key, fps):
    if key in KEEP:
        raise SystemExit(f'{key} 在 KEEP（提交的成品），腳本不能覆寫它')
    w, h = frames[0].size
    strip = Image.new('RGBA', (w * len(frames), h))
    for i, f in enumerate(frames):
        strip.paste(f, (i * w, 0))
    strip.save(out_path(key), optimize=True)
    manifest[key] = {'file': file_of(key), 'frames': len(frames), 'fps': fps}


def trim(im):
    return im.crop(im.getbbox())


def trim_together(frames):
    """幾張圖用同一個範圍裁，動起來才不會跳。"""
    boxes = [f.getbbox() for f in frames]
    box = (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))
    return [f.crop(box) for f in frames]


def recolor(im, hue=0.0, sat=1.0, val=1.0):
    """色相位移（度）、飽和度與亮度倍率；透明像素和接近黑色的外框不動。"""
    out = im.copy()
    px = out.load()
    for y in range(out.height):
        for x in range(out.width):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
            if l < 0.12:
                continue
            h = (h + hue / 360) % 1
            r2, g2, b2 = colorsys.hls_to_rgb(h, min(1, l * val), min(1, s * sat))
            px[x, y] = (round(r2 * 255), round(g2 * 255), round(b2 * 255), a)
    return out


def tint(im, mul, add=(0, 0, 0)):
    out = im.copy()
    px = out.load()
    for y in range(out.height):
        for x in range(out.width):
            r, g, b, a = px[x, y]
            px[x, y] = tuple(max(0, min(255, round(c * m + d))) for c, m, d in zip((r, g, b), mul, add)) + (a,)
    return out


_old_manifest_path = os.path.join(ASSETS, 'manifest.json')
_old_manifest = json.load(open(_old_manifest_path)) if os.path.exists(_old_manifest_path) else {}


def carry(rel):
    """--out 指到別的資料夾時，把提交的成品複製過去（public/assets/ 的檔只讀不動）。"""
    if not rel or OUT == os.path.abspath(ASSETS):
        return
    dest = os.path.join(OUT, rel)
    if not os.path.exists(dest):
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        shutil.copy2(os.path.join(ASSETS, rel), dest)


for key in KEEP:
    if key in KEEP_UNLISTED:
        if not os.path.exists(os.path.join(ASSETS, file_of(key))):
            print(f'注意：{file_of(key)} 不在 public/assets/（12/8 面板會顯示佔位框）')
        else:
            carry(file_of(key))
        continue
    if key in _old_manifest:
        manifest[key] = _old_manifest[key]
    elif not os.path.exists(os.path.join(ASSETS, file_of(key))):
        raise SystemExit(f'{file_of(key)} 不在 public/assets/，也不在 manifest：這張圖要從原版補回來')
    else:
        manifest[key] = file_of(key)
    carry(entry_file(manifest[key]))

# ── 角色：32×32 不裁邊；走路是 4 格連續圖 ──
for k in ('robot', 'bug', 'packet', 'ghost'):
    save(load('char-' + k), 'char-' + k)
    save_strip([load(f'anim-{k}-{i}', RAW2) for i in range(1, 5)], f'char-{k}-walk', 8)


def nudge(im, dy):
    out = Image.new('RGBA', im.size)
    out.paste(im, (0, dy))
    return out


# 讓新角色的腳底與舊角色對齊。用每一格的透明邊計算頭頂，舊角色照原本的位置。
for k, dy in {'cloud': 2, 'key': -1, 'lock': 0, 'cookie': 0, 'flame': 0, 'bulb': 0, 'shield': 0, 'octopus': 1, 'dragon': 0}.items():   # dragon：暱稱 Efina 才會出現，不在角色池裡
    key = f'char-{k}'
    idle = nudge(load(key), dy)
    walk = [nudge(load(f'anim-{k}-{i}', RAW2), dy) for i in range(1, 5)]
    save(idle, key)
    manifest[key] = {'file': file_of(key), 'headTop': [idle.getchannel('A').getbbox()[1]]}
    save_strip(walk, key + '-walk', 8)
    manifest[key + '-walk']['headTop'] = [frame.getchannel('A').getbbox()[1] for frame in walk]

# 舊角色也記頭頂（頭上的飲料罐、彩蛋帽子要貼著頭），圖不動。
for k in ('robot', 'bug', 'ghost', 'packet'):
    key = f'char-{k}'
    manifest[key] = {'file': file_of(key), 'headTop': [Image.open(out_path(key)).getchannel('A').getbbox()[1]]}
    strip = Image.open(out_path(key + '-walk')).convert('RGBA')
    manifest[key + '-walk']['headTop'] = [strip.crop((i * 32, 0, i * 32 + 32, 32)).getchannel('A').getbbox()[1]
                                          for i in range(manifest[key + '-walk']['frames'])]

# ── 房間：640×360 ──
# 只剩 platformdb 由舊稿產生；十三張重繪成品，列在 KEEP 的 ROOMS_KEPT，這裡不碰。
save(load('pro-platformdb', RAW2), 'room-platformdb')

# 結局：黎明版的大廳
save(tint(load('pro-lobby', RAW2), (1.3, 1.0, 0.72), (38, 14, 0)), 'room-ending')
# room-festival（結尾的日式祭典）是重繪版，在 KEEP；room-ending 留著備用，照舊從舊稿的大廳調色產生。
save(load('attacker', RAW2), 'attacker')              # 「攻擊者再來一次」用的角色，面向左

# 正式環境資料庫（room-proddb）：原本在這裡從舊稿畫封鎖線，現在用原版提交的重繪版（在 KEEP），不再產生。

# ── 物件：裁掉透明邊，畫的時候以底部中心對齊 ──
for k in ('sign', 'service', 'nextchat', 'config', 'bot', 'region', 'node', 'admin', 'chest', 'chest-open', 'terminal'):
    save(trim(load('obj-' + k)), k)
for k in ('vending', 'crate', 'rack', 'plant', 'cloud', 'router'):
    save(trim(load('obj-' + k, RAW2)), k)
for i in range(1, 7):
    save(trim(load(f'def-m{i}', RAW2)), f'def-m{i}')

# ── v9：場景小物（12/7，PixelLab create_map_object；原圖在 art/raw2/prop-*.png）──
for k in ('gacha', 'roomba', 'forklift', 'barrel', 'ups', 'cables', 'coffee', 'shredder', 'maneki',
          'gong', 'scarecrow', 'wetsign', 'holo', 'dummy', 'whiteboard', 'taiko', 'wishpond'):
    save(trim(load('prop-' + k, RAW2)), 'prop-' + k)

svc = trim(load('obj-service'))
save(recolor(svc, hue=165), 'service-b')            # 橘
save(recolor(svc, hue=70), 'service-c')             # 紫
save(recolor(svc, hue=-70, sat=0.9), 'service-d')   # 綠
bot = trim(load('obj-bot'))
save(recolor(bot, hue=130), 'bot-b')                # 青
save(recolor(bot, hue=-80), 'bot-c')                # 粉
save(recolor(trim(load('obj-terminal')), hue=110), 'terminal-b')
save(recolor(trim(load('obj-sign')), hue=150), 'sign-b')

# 偵測器：亮的是 4 格警報動畫，暗的是單張
det = trim_together([load(f'anim-detector-{i}', RAW2) for i in range(0, 5)])
save_strip(det[1:], 'detector', 6)
save(recolor(det[0], sat=0.12, val=0.55), 'detector-off')

# 寶箱打開：5 格（最後一格發光），以及發光那一格的單張
ch = trim_together([load(f'anim-chest-{i}', RAW2) for i in range(0, 5)])
save_strip(ch, 'chest-opening', 8)
save(ch[4], 'chest-glow')
save_strip(ch[:4] + [ch[2], ch[1]], 'chest-peek', 10)   # 空箱：打開看一眼再蓋上

# 魔法陣：中場房間地上的那個圓，8 格明暗。從背景裁下來做的動畫，畫的位置是 show.art.magicAt（底部中心），要剛好疊回背景上
from PIL import ImageDraw
mask = Image.new('L', (192, 128), 0)
ImageDraw.Draw(mask).ellipse((3, 2, 188, 125), fill=255)
mg = []
for i in range(1, 9):
    f = load(f'anim-magic-{i}', RAW2)
    f.putalpha(mask)
    mg.append(f)
save_strip(mg, 'magic', 6)

# ── 物品圖示 ──
key = trim(load('item-key'))
save(key, 'item-key')
save(recolor(key, sat=0.08, val=1.15), 'item-key-silver')
save(recolor(key, hue=-25, sat=1.1), 'item-key-orange')
for k in ('cronid', 'token', 'data'):
    save(trim(load('item-' + k)), 'item-' + k)

# 終端機圖示：原圖的螢幕是空的，補上提示符號
ex = load('item-exec')
px = ex.load()
G = (92, 240, 112, 255)
for x, y in ((10, 14), (11, 15), (12, 16), (11, 17), (10, 18)):
    px[x, y] = G
for x in range(14, 20):
    px[x, 19] = G
save(trim(ex), 'item-exec')

# ── 介面外框（九宮格，四邊各 12 px）──
frame = trim(load('ui-frame', RAW2))
save(frame, 'ui-frame')
gold = frame.copy()
px = gold.load()
for y in range(gold.height):
    for x in range(gold.width):
        r, g, b, a = px[x, y]
        if a and min(r, g, b) > 170:          # 白色內框換成金色
            px[x, y] = (255, 205, 117, a)
save(gold, 'ui-frame-gold')

# ── 表情泡泡（程式畫的，字用俐方體 11）──
# 順序固定，show.json 的 art.emotes 用同一份名單對照格子。
from PIL import ImageDraw, ImageFont

EMOTES = [('bang', '!', (177, 62, 83)), ('ask', '?', (41, 54, 111)), ('note', '♪', (59, 93, 201)), ('heart', 'HEART', (177, 62, 83)),
          ('star', '★', (239, 125, 87)), ('dots', '…', (86, 108, 134)), ('zz', 'Zz', (59, 93, 201)), ('no', '×', (177, 62, 83)),
          ('sweat', None, (65, 166, 246))]
INK, PAPER = (26, 28, 44, 255), (244, 244, 244, 255)
cubic = ImageFont.truetype(os.path.join(ROOT, 'art', 'Cubic_11.ttf'), 11)
bubbles = []
for name, glyph, col in EMOTES:
    im = Image.new('RGBA', (20, 18))
    d = ImageDraw.Draw(im)
    d.fontmode = '1'                                   # 不要反鋸齒，保持像素邊
    d.rectangle([2, 1, 17, 12], fill=PAPER)            # 泡泡本體
    d.line([3, 0, 16, 0], fill=INK); d.line([3, 13, 16, 13], fill=INK)
    d.line([1, 2, 1, 11], fill=INK); d.line([18, 2, 18, 11], fill=INK)
    for x, y in ((2, 1), (17, 1), (2, 12), (17, 12)):
        im.putpixel((x, y), INK)
    for x, y in ((6, 13), (7, 13), (8, 13), (6, 14), (7, 14), (6, 15)):   # 尾巴
        im.putpixel((x, y), PAPER)
    for x, y in ((5, 13), (5, 14), (5, 15), (5, 16), (6, 16), (7, 15), (8, 14), (9, 13)):
        im.putpixel((x, y), INK)
    if glyph == 'HEART':                               # 字型沒有愛心，自己畫
        for y, row in enumerate(('.##.##.', '#######', '#######', '.#####.', '..###..', '...#...')):
            for x, c in enumerate(row):
                if c == '#': im.putpixel((6 + x, 4 + y), col + (255,))
        im.putpixel((7, 5), PAPER)
    elif glyph:
        box = d.textbbox((0, 0), glyph, font=cubic)
        d.text((10 - (box[0] + box[2]) / 2 + 0.5, 6.5 - (box[1] + box[3]) / 2 + 0.5), glyph, font=cubic, fill=col + (255,))
    else:                                              # 汗：一滴水
        for x, y in ((9, 3), (9, 4), (8, 5), (9, 5), (10, 5), (8, 6), (9, 6), (10, 6), (7, 7), (8, 7), (9, 7), (10, 7), (11, 7),
                     (7, 8), (8, 8), (9, 8), (10, 8), (11, 8), (8, 9), (9, 9), (10, 9)):
            im.putpixel((x, y), col + (255,))
        im.putpixel((8, 7), PAPER)
    bubbles.append(im)
if 'emotes' not in KEEP:
    save_strip(bubbles, 'emotes', 1)

# ── 閃光（彩蛋的提示、找到東西時的星星）──
tw = []
for arm in (0, 1, 2, 3, 2, 1):
    im = Image.new('RGBA', (9, 9))
    im.putpixel((4, 4), PAPER)
    for i in range(1, arm + 1):
        c = PAPER if i < arm else (255, 205, 117, 255)
        for x, y in ((4 - i, 4), (4 + i, 4), (4, 4 - i), (4, 4 + i)):
            im.putpixel((x, y), c)
    if arm >= 2:
        for x, y in ((3, 3), (5, 3), (3, 5), (5, 5)):
            im.putpixel((x, y), (255, 205, 117, 255))
    tw.append(im)
save_strip(tw, 'twinkle', 10)

# ── 可以玩的東西用的小圖（程式畫的）──
def pix(rows, pal):
    im = Image.new('RGBA', (max(map(len, rows)), len(rows)))
    for y, row in enumerate(rows):
        for x, c in enumerate(row):
            if c in pal: im.putpixel((x, y), pal[c])
    return im

K, W_ = (26, 28, 44, 255), (244, 244, 244, 255)
save(pix(['..####..', '.#SSSS#.', '#RRRRRR#', '#RWWWRR#', '#RRRRRR#', '#RRWWWR#', '#RRRRRR#', '#RRRRRR#', '.#SSSS#.', '..####..'],
         {'#': K, 'R': (177, 62, 83, 255), 'W': W_, 'S': (148, 176, 194, 255)}), 'hat-can')          # 販賣機掉出來的飲料
# 撈金魚原本的 item-goldfish（一條魚）Task FX12 換成 raw3 的提袋金魚（item-goldfish-<種類>，在 KEEP），舊圖留在 art/raw3/goldfish/old-item-goldfish.png。

# ── 彩蛋帽子（art/hats/ 的原圖，scripts/hat-build.py）──
import runpy
runpy.run_path(os.path.join(ROOT, 'scripts', 'hat-build.py'))['build'](manifest, OUT)
# ── 公開版新畫的圖（art/raw3/ 的碎片、影子、證據卡圖示、間奏三樣；scripts/raw3-build.py）──
runpy.run_path(os.path.join(ROOT, 'scripts', 'raw3-build.py'))['build'](manifest, OUT)

# ── raw3 的計數石與柱子（Task I1）──
# 計數石：第二版（第一版像綠色史萊姆）。裁掉透明邊，底部就是石頭的底，畫的時候站在地上。
RAW3 = os.path.join(ROOT, 'art', 'raw3')
save(trim(load('count-stone-v2', RAW3)), 'count-stone')
# 零信任柱子：三根共用這一張，中間那圈紅色帶由 features/plaza.js 依 data/plaza.json 的 color 換色。
save(trim(load('pillar', RAW3)), 'pillar')

# ── 網站圖示（Task I1）：紀錄碎片，最近鄰放大成 32×32（favicon）與 180×180（apple-touch-icon）──
# 原圖裁完 16 寬，沒有空間再加描邊，所以照原圖（跟 art/raw3 一樣沒描邊）。不寫進 manifest，放在 public/ 根目錄（--out 的上一層）。
PUBLIC = os.path.dirname(OUT)
fav = trim(load('fragment', RAW3))
fpx = fav.load()
opaque = lambda x, y: 0 <= x < fav.width and 0 <= y < fav.height and fpx[x, y][3] > 0
for y in range(fav.height):                       # 拿掉左上角零星的亮點（不跟本體相連）
    for x in range(fav.width):
        if opaque(x, y) and not any(opaque(x + dx, y + dy) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
            fpx[x, y] = (0, 0, 0, 0)
fav = trim(fav)
if fav.width > 16 or fav.height > 16:
    raise SystemExit(f'fragment 裁完是 {fav.size}，放不進 16×16')
icon = Image.new('RGBA', (16, 16))
icon.paste(fav, ((16 - fav.width) // 2, (16 - fav.height) // 2))
icon.resize((32, 32), Image.NEAREST).save(os.path.join(PUBLIC, 'favicon-32.png'), optimize=True)
touch = Image.new('RGBA', (180, 180), (26, 28, 44, 255))   # iOS 不吃透明，底色用介面的深藍
touch.alpha_composite(icon.resize((160, 160), Image.NEAREST), (10, 10))
touch.convert('RGB').save(os.path.join(PUBLIC, 'apple-touch-icon.png'), optimize=True)

# 舊 manifest 裡、這支腳本沒產生也不在 KEEP 的條目：照抄（不刪），列出來提醒補進 KEEP。
_extra = sorted(k for k in _old_manifest if k not in manifest)
for key in _extra:
    manifest[key] = _old_manifest[key]
    carry(entry_file(manifest[key]))
if _extra:
    print('注意：這些條目不是這支腳本產生的、也不在 KEEP，照抄舊 manifest：', ', '.join(_extra))

with open(os.path.join(OUT, 'manifest.json'), 'w') as f:
    json.dump(dict(sorted(manifest.items())), f, indent=2, ensure_ascii=False)
    f.write('\n')
print(len(manifest), 'assets', frame.size, '→', DEST)

if stage:
    runpy.run_path(os.path.join(ROOT, 'scripts', 'art-pack.py'))['run'](OUT, ASSETS)
    published = json.loads((Path(OUT) / 'manifest.json').read_text())
    files = {entry_file(entry) for entry in published.values()} - {None}
    files.update(file_of(key) for key in KEEP_UNLISTED if (Path(OUT) / file_of(key)).is_file())
    files.update(str(p.relative_to(OUT)) for p in (Path(OUT) / 'atlas').iterdir())
    for rel in sorted(files | {'manifest.json'}):
        target = Path(DEST) / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(Path(OUT) / rel, target)
    for name in ('favicon-32.png', 'apple-touch-icon.png'):
        shutil.copyfile(Path(PUBLIC) / name, Path(DEST).parent / name)
# 沒有用到的舊檔只列出來，不刪（要刪：npm run art:clean）。
_orphans = runpy.run_path(os.path.join(ROOT, 'scripts', 'art-clean.py'))['orphans'](DEST)
if _orphans:
    print(f'有 {len(_orphans)} 個檔沒被 manifest、合圖或內容用到（沒刪；要清掉跑 npm run art:clean，會先列出來）')
