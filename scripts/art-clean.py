"""列出（加 --yes 才刪）public/assets/ 裡沒被用到的舊圖（Task RF9）。

執行：npm run art:clean            只列出要刪的檔，不刪
      npm run art:clean -- --yes   列出之後真的刪掉
選項：--assets <資料夾>            要檢查的素材資料夾（預設 public/assets）

「用到」＝ manifest.json 的 file、manifest 引用的合圖（atlas/*.json 與它的 PNG）、12/8 合照（photos/）、
內容檔（public/content/**/*.json）裡寫到的檔名。
只看 public/assets/ 最上層與 art_layout.py 的 MANAGED_DIRS（sprites/characters、props、items…、atlas）；
ach/（成就圖示）與 devroom/（開發者小房間的展示圖，由內容檔引用）不在檢查範圍，永遠不刪。
art/ 不在檢查範圍，永遠不刪。
"""
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from art_layout import MANAGED_DIRS, PHOTOS, entry_file, file_of, guard_output  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def content_names(content_dir):
    """內容檔裡寫到的 .png 檔名（只取檔名，不管路徑）。"""
    names = set()

    def walk(v):
        if isinstance(v, str):
            if v.endswith('.png'):
                names.add(os.path.basename(v))
        elif isinstance(v, dict):
            for x in v.values():
                walk(x)
        elif isinstance(v, list):
            for x in v:
                walk(x)
    for base, _, files in os.walk(content_dir):
        for f in files:
            if f.endswith('.json'):
                with open(os.path.join(base, f)) as fh:
                    walk(json.load(fh))
    return names


def orphans(assets):
    """沒被用到的檔（相對 assets 的路徑，排好）。"""
    with open(os.path.join(assets, 'manifest.json')) as f:
        manifest = json.load(f)
    used = {'manifest.json'}
    for entry in manifest.values():
        file = entry_file(entry)
        if file:
            used.add(file)
        atlas = entry.get('atlas') if isinstance(entry, dict) else None
        if atlas and atlas not in used:
            used.add(atlas)
            path = os.path.join(assets, atlas)
            if os.path.exists(path):
                with open(path) as f:
                    image = json.load(f).get('meta', {}).get('image')
                if image:
                    used.add(os.path.join(os.path.dirname(atlas), image))
    used |= {file_of(k) for k in PHOTOS}
    named = content_names(os.path.join(os.path.dirname(assets), 'content'))
    found = []
    for f in os.listdir(assets):
        if os.path.isfile(os.path.join(assets, f)):
            found.append(f)
    for d in MANAGED_DIRS:
        top = os.path.join(assets, d)
        if not os.path.isdir(top):
            continue
        for f in os.listdir(top):
            if os.path.isfile(os.path.join(top, f)):
                found.append(f'{d}/{f}')
    return sorted(f for f in found
                  if f not in used and os.path.basename(f) != '.DS_Store' and os.path.basename(f) not in named)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='列出（加 --yes 才刪）public/assets/ 裡沒被用到的舊圖')
    parser.add_argument('--assets', default=os.path.join(ROOT, 'public', 'assets'), help='素材資料夾（預設 public/assets）')
    parser.add_argument('--yes', action='store_true', help='列出之後真的刪掉')
    args = parser.parse_args()
    assets = os.path.abspath(args.assets)
    guard_output(assets, ROOT)
    files = orphans(assets)
    if not files:
        print(f'{assets}：沒有要清的檔')
        sys.exit(0)
    print(f'{assets} 裡沒被用到的檔（{len(files)} 個）：')
    for f in files:
        print(f'  {f}  {os.path.getsize(os.path.join(assets, f)):,} B')
    if not args.yes:
        print('只列出、沒刪。確定要刪就跑：npm run art:clean -- --yes')
        sys.exit(0)
    for f in files:
        os.remove(os.path.join(assets, f))
    print(f'刪掉 {len(files)} 個檔')
