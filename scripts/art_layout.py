"""public/assets/ 的資料夾與合圖分組：art-build.py、hat-build.py、raw3-build.py、art-pack.py、art-clean.py 共用。

manifest 的鍵（例如 char-dragon、dr-jukebox）不改名；這裡只決定「這張圖放哪個資料夾」與「打包進哪一張合圖」。

    sprites/characters/  角色（char-*）、謊言小生物（lie-*）、攻擊者、影子          → 合圖 atlas/characters
    props/               場景裡的物件、擺設、門、寶箱、防守房間的怪…（其他沒分到的）  → 合圖 atlas/props
                         parcel 單獨打包成 atlas/parcel，保留半透明像素
    items/               物品圖示（item-*）、紀錄碎片                              → 合圖 atlas/items
    hats/                彩蛋道具（舉在頭上，hat-*）                               → 合圖 atlas/hats
    prizes/              攤位與扭蛋的獎品（prize-*、gacha-*）                       → 合圖 atlas/prizes
    ui/                  介面用的小圖（表情泡泡、閃光、證據卡圖示）                 → 合圖 atlas/ui
                         九宮格外框 ui-frame*：樣式檔的 border-image 直接讀，不打包
    rooms/               房間背景（room-*，640×360）與中場的魔法陣動畫（1536×128）  → 大圖，不打包
    photos/              12/8 合照（不在 manifest，12/8 面板用 <img> 直接讀）
    devroom/             開發者小房間：實體物件 devroom/props/、小龍換裝 devroom/efina/ 的位置不動
                         （內容檔 devroom 的 images 用 devroom/ 底下的相對路徑），manifest 裡的 dr-* → 合圖 atlas/devroom
    ach/                 成就圖示（不在 manifest，成就面板用 <img> 直接讀），不動
"""
import os

ATLAS_DIR = 'atlas'
# 只放成品、不放原稿的資料夾（art-clean.py 只在這些資料夾與 public/assets/ 最上層找沒用到的檔）。
MANAGED_DIRS = ('sprites/characters', 'props', 'items', 'hats', 'prizes', 'ui', 'rooms', 'photos', ATLAS_DIR)
# 不打包、單獨一張圖載入的鍵。
STANDALONE = ('magic', 'ui-frame', 'ui-frame-gold')
CHARACTERS = ('attacker', 'shadow')
UI = ('emotes', 'twinkle', 'icon-evidence', 'ui-frame', 'ui-frame-gold')
ITEMS = ('fragment',)
PHOTOS = ('event-photo-zh', 'event-photo-en')


def folder_of(key):
    """這個鍵的圖放在 public/assets/ 底下哪個資料夾（dr-* 不歸這裡管，沿用 manifest 原本的路徑）。"""
    if key.startswith('room-') or key == 'magic':
        return 'rooms'
    if key.startswith(('char-', 'lie-')) or key in CHARACTERS:
        return 'sprites/characters'
    if key.startswith('item-') or key in ITEMS:
        return 'items'
    if key.startswith('hat-'):
        return 'hats'
    if key.startswith(('prize-', 'gacha-')):
        return 'prizes'
    if key in UI:
        return 'ui'
    if key in PHOTOS:
        return 'photos'
    return 'props'


def file_of(key):
    """manifest 的 file（相對 public/assets/）。"""
    return f'{folder_of(key)}/{key}.png'


def atlas_of(key, file=None):
    """這個鍵打包進哪一張合圖（atlas/<名字>.png／.json）；不打包回傳 None。"""
    if key in STANDALONE or key.startswith('room-') or key in PHOTOS:
        return None
    if key == 'parcel':
        return 'parcel'
    if key.startswith('dr-'):
        return 'devroom'
    folder = (file or file_of(key)).rsplit('/', 1)[0]
    return {'sprites/characters': 'characters', 'props': 'props', 'items': 'items', 'hats': 'hats',
            'prizes': 'prizes', 'ui': 'ui'}.get(folder)


def entry_file(entry):
    """manifest 條目（字串或物件）的 file。"""
    return entry if isinstance(entry, str) else entry.get('file')


def guard_output(path, root):
    """輸出位置不能在 art/ 裡（art/ 是原稿，任何腳本都不刪、不覆蓋）。"""
    art = os.path.realpath(os.path.join(root, 'art'))
    real = os.path.realpath(path)
    if real == art or real.startswith(art + os.sep):
        raise SystemExit(f'輸出位置 {path} 在 art/ 裡：art/ 的檔一律不刪、不覆蓋，換一個資料夾')
