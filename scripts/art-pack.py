"""把 art/atlas-input/ 的小圖打包成合圖，並改寫 public/assets/manifest.json。

執行：npm run art:pack（= uv run --with pillow python scripts/art-pack.py）
      npm run art 跑完 art-build.py 也會接著跑這支。
選項：--assets <資料夾>  要打包的素材資料夾（預設 public/assets；先在暫存資料夾試就指到那裡）

輸入是 <assets>/manifest.json 與 art/atlas-input/<鍵>.png；有新版單張圖時可用 manifest 的 file 傳入。
公開 repo 沒有 art/ 時，從現有合圖還原各格，也能重新打包。
輸出只寫 <assets>/atlas/ 與 <assets>/manifest.json；不刪任何檔，也不碰 art/。

合圖的 JSON 是 TexturePacker／Aseprite 的「JSON Hash」格式：
  frames.<格名>：frame（在合圖裡的位置）、rotated、trimmed、spriteSourceSize（裁掉透明邊後在原圖的位置）、
                 sourceSize（原本一格的大小）、pivot（遊戲畫圖時的對齊點：底部中心）、
                 duration（連續圖每格幾毫秒）、headTop（頭頂那一列，角色才有）、foot（腳底：不透明像素最下面一列的下緣，相對一格的左上角）
  meta.frameTags：連續圖（manifest 有 frames > 1）的格子範圍與 fps。
格名沿用 manifest 的鍵；連續圖的每一格叫「<鍵>#<第幾格>」（從 0 數），frameTags 的 name 是鍵本身。
完全一樣的格（例如寶箱探頭動畫重複用到的格）在合圖裡只放一份，兩個格名指到同一塊。

manifest 的合圖條目：{ atlas：合圖的 JSON, frame：格名, frames／fps／headTop：照舊 }。
不打包的（房間背景、魔法陣、九宮格外框）維持原本的寫法。
"""
import argparse
import hashlib
import json
import os
import sys
from functools import cache
from pathlib import Path

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from art_layout import ATLAS_DIR, atlas_of, entry_file, guard_output  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAD = 1                      # 格與格之間留 1 px 透明
WIDTHS = (128, 256, 512, 1024, 2048)
MAX_SIZE = 2048
INPUTS = Path(ROOT) / 'art/atlas-input'


def frame_name(key, i, n):
    return key if n == 1 else f'{key}#{i}'


def shelf_pack(items, width):
    """由高到矮一列一列排；回傳 {id: (x, y)} 與總高，放不下（某張比寬還寬）回傳 None。"""
    x = y = shelf = 0
    pos = {}
    for iid, (w, h) in items:
        if w > width:
            return None, 0
        if x and x + w > width:
            y += shelf + PAD
            x = shelf = 0
        pos[iid] = (x, y)
        x += w + PAD
        shelf = max(shelf, h)
    return pos, y + shelf


@cache
def read_atlas(atlas):
    with atlas.open() as stream:
        data = json.load(stream)
    sheet = Image.open(atlas.parent / data['meta']['image']).convert('RGBA')
    return data['frames'], sheet


def source_image(key, entry, assets, fallback):
    file = entry_file(entry)
    if file and (Path(assets) / file).is_file():
        return Image.open(Path(assets) / file).convert('RGBA')
    original = INPUTS / f'{key}.png'
    if original.is_file():
        return Image.open(original).convert('RGBA')
    atlas = entry.get('atlas') if isinstance(entry, dict) else None
    if not atlas:
        raise SystemExit(f'{key}：缺單張來源圖')
    path = Path(assets) / atlas
    if not path.is_file():
        path = Path(fallback) / atlas
    frames, sheet = read_atlas(path)
    n = entry.get('frames', 1)
    cells = [frames[frame_name(entry.get('frame', key), i, n)] for i in range(n)]
    size = cells[0]['sourceSize']
    image = Image.new('RGBA', (size['w'] * n, size['h']))
    for i, cell in enumerate(cells):
        rect, src = cell['frame'], cell['spriteSourceSize']
        pixels = sheet.crop((rect['x'], rect['y'], rect['x'] + rect['w'], rect['y'] + rect['h']))
        image.paste(pixels, (size['w'] * i + src['x'], src['y']))
    return image


def pack(name, entries, assets, fallback):
    """entries：[(鍵, manifest 條目)]。回傳 (合圖, JSON)。"""
    frames = []          # (格名, 鍵, 第幾格, 裁過的圖或 None, 裁的位置, 一格的大小)
    tags = []
    for key, entry in entries:
        meta = entry if isinstance(entry, dict) else {}
        im = source_image(key, entry, assets, fallback)
        n = int(meta.get('frames', 1) or 1)
        if im.width % n:
            raise SystemExit(f'{key}：寬 {im.width} 不能平分成 {n} 格')
        fw = im.width // n
        head = meta.get('headTop')
        start = len(frames)
        for i in range(n):
            cell = im.crop((i * fw, 0, (i + 1) * fw, im.height))
            box = cell.getchannel('A').getbbox()
            frames.append((frame_name(key, i, n), key, i, cell.crop(box) if box else None, box, (fw, im.height), head[i] if head else None))
        if n > 1:
            tags.append({'name': key, 'from': start, 'to': len(frames) - 1, 'direction': 'forward', 'fps': meta.get('fps', 6)})

    # 一樣的格只放一份
    uniq = {}
    for f in frames:
        if f[3] is None:
            continue
        digest = hashlib.sha1(f[3].tobytes() + repr(f[3].size).encode()).hexdigest()
        uniq.setdefault(digest, f[3])
    order = sorted(uniq.items(), key=lambda kv: (-kv[1].height, -kv[1].width, kv[0]))
    items = [(d, im.size) for d, im in order]
    best = None
    for width in WIDTHS:
        pos, height = shelf_pack(items, width)
        if pos is None or height > MAX_SIZE:
            continue
        used = max((pos[d][0] + uniq[d].width for d in pos), default=1)
        area = used * max(height, 1)
        if best is None or area < best[0]:
            best = (area, used, max(height, 1), pos)
    if best is None:
        raise SystemExit(f'合圖 {name} 放不進 {MAX_SIZE}×{MAX_SIZE}')
    _, width, height, pos = best
    sheet = Image.new('RGBA', (width, height))
    for d, im in uniq.items():
        sheet.paste(im, pos[d])

    out_frames = {}
    for fname, key, i, im, box, (fw, fh), head in frames:
        if im is None:          # 整格透明（例如點選框 dr-hit-*）：大小 0，畫的時候只留一塊透明
            rect = {'x': 0, 'y': 0, 'w': 0, 'h': 0}
            src = {'x': 0, 'y': 0, 'w': 0, 'h': 0}
            foot = {'x': fw // 2, 'y': fh}
        else:
            d = hashlib.sha1(im.tobytes() + repr(im.size).encode()).hexdigest()
            x, y = pos[d]
            rect = {'x': x, 'y': y, 'w': im.width, 'h': im.height}
            src = {'x': box[0], 'y': box[1], 'w': im.width, 'h': im.height}
            foot = {'x': (box[0] + box[2]) // 2, 'y': box[3]}
        f = {'frame': rect, 'rotated': False, 'trimmed': (src['w'], src['h']) != (fw, fh), 'spriteSourceSize': src,
             'sourceSize': {'w': fw, 'h': fh}, 'pivot': {'x': 0.5, 'y': 1}}
        tag = next((t for t in tags if t['name'] == key), None)
        if tag:
            f['duration'] = round(1000 / tag['fps'])
        if head is not None:
            f['headTop'] = head
        f['foot'] = foot
        out_frames[fname] = f
    data = {
        'frames': out_frames,
        'meta': {'app': 'pixel-postmortem scripts/art-pack.py', 'version': '1', 'image': f'{name}.png', 'format': 'RGBA8888',
                 'size': {'w': width, 'h': height}, 'scale': '1', 'frameTags': tags},
    }
    return sheet, data


def dump_atlas(data):
    """每一格寫成一行，方便看差異。"""
    lines = ['{', ' "frames": {']
    items = list(data['frames'].items())
    for i, (k, v) in enumerate(items):
        lines.append(f'  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v, ensure_ascii=False)}' + (',' if i < len(items) - 1 else ''))
    lines.append(' },')
    meta = {k: v for k, v in data['meta'].items() if k != 'frameTags'}
    lines.append(' "meta": {')
    for k, v in meta.items():
        lines.append(f'  {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)},')
    tags = data['meta']['frameTags']
    lines.append('  "frameTags": [' + ('' if tags else ']'))
    for i, t in enumerate(tags):
        lines.append(f'   {json.dumps(t, ensure_ascii=False)}' + (',' if i < len(tags) - 1 else ''))
    if tags:
        lines.append('  ]')
    lines.append(' }')
    lines.append('}')
    return '\n'.join(lines) + '\n'


def write_if_changed(path, payload):
    if os.path.exists(path):
        with open(path, 'rb') as f:
            if f.read() == payload:
                return False
    with open(path, 'wb') as f:
        f.write(payload)
    return True


def png_bytes(im):
    import io
    buf = io.BytesIO()
    im.save(buf, format='PNG', optimize=True)
    return buf.getvalue()


def same_pixels(path, im):
    if not os.path.exists(path):
        return False
    old = Image.open(path).convert('RGBA')
    return old.size == im.size and old.tobytes() == im.tobytes()


def run(assets, fallback=None):
    guard_output(assets, ROOT)
    read_atlas.cache_clear()
    path = os.path.join(assets, 'manifest.json')
    with open(path) as f:
        manifest = json.load(f)
    groups = {}
    for key in sorted(manifest):
        entry = manifest[key]
        name = atlas_of(key, entry_file(entry))
        if name is None:
            if isinstance(entry, dict) and ('atlas' in entry or 'frame' in entry):
                manifest[key] = {k: v for k, v in entry.items() if k not in ('atlas', 'frame')}
            continue
        groups.setdefault(name, []).append((key, entry))
    os.makedirs(os.path.join(assets, ATLAS_DIR), exist_ok=True)
    summary = []
    for name, entries in sorted(groups.items()):
        sheet, data = pack(name, entries, assets, fallback or assets)
        png = os.path.join(assets, ATLAS_DIR, name + '.png')
        # 像素一樣就不重寫 PNG（壓縮結果可能因 Pillow 版本不同而有位元組差異）
        changed = False
        if not same_pixels(png, sheet):
            changed = write_if_changed(png, png_bytes(sheet))
        changed |= write_if_changed(os.path.join(assets, ATLAS_DIR, name + '.json'), dump_atlas(data).encode())
        for key, entry in entries:
            meta = {k: v for k, v in (entry.items() if isinstance(entry, dict) else ()) if k not in ('file', 'atlas', 'frame')}
            manifest[key] = {'atlas': f'{ATLAS_DIR}/{name}.json', 'frame': key, **meta}
        summary.append(f'  {ATLAS_DIR}/{name}.png  {sheet.width}×{sheet.height}  {len(entries)} 張、{len(data["frames"])} 格' + ('' if changed else '（沒變）'))
    with open(path, 'w') as f:
        json.dump(dict(sorted(manifest.items())), f, indent=2, ensure_ascii=False)
        f.write('\n')
    print(f'合圖 {len(groups)} 張（{assets}）：')
    print('\n'.join(summary))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('--assets', default=os.path.join(ROOT, 'public', 'assets'), help='素材資料夾（預設 public/assets）')
    run(os.path.abspath(parser.parse_args().assets))
