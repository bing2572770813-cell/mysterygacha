"""给卡面图生成小号缩略图，图鉴与结果列表用。
原因：图鉴一页 60 张，每张都取 480px 原图太浪费；格子里的卡面只有 96px 宽。

产物：img/thumbs/<id>.webp（宽 180，够 2x 屏），并把路径写回 img/cards/manifest.json 的 thumb 字段。
用法：python tools/make-thumbs.py [--width 180] [--quality 74]
"""

import json
import os
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
CARDS = os.path.normpath(os.path.join(HERE, "..", "img", "cards"))
THUMBS = os.path.normpath(os.path.join(HERE, "..", "img", "thumbs"))
MANIFEST = os.path.join(CARDS, "manifest.json")

width = 180
quality = 74
args = sys.argv[1:]
for i, a in enumerate(args):
    if a == "--width" and i + 1 < len(args):
        width = int(args[i + 1])
    if a == "--quality" and i + 1 < len(args):
        quality = int(args[i + 1])

os.makedirs(THUMBS, exist_ok=True)
with open(MANIFEST, encoding="utf-8") as f:
    manifest = json.load(f)

before = after = 0
n = 0
for cid, entry in manifest.items():
    src = os.path.join(CARDS, cid + ".webp")
    if not os.path.exists(src):
        print("缺原图", cid)
        continue
    dst = os.path.join(THUMBS, cid + ".webp")
    with Image.open(src) as im:
        im = im.convert("RGB")
        # 原图本身就窄的（有的只有一百多像素），不要放大，也不要再存一份同尺寸的
        if im.size[0] <= width:
            if os.path.exists(dst):
                os.remove(dst)
            entry.pop("thumb", None)
            before += os.path.getsize(src)
            after += os.path.getsize(src)
            n += 1
            continue
        h = max(1, round(im.size[1] * width / im.size[0]))
        im = im.resize((width, h), Image.LANCZOS)
        im.save(dst, "WEBP", quality=quality, method=6)
    src_size, dst_size = os.path.getsize(src), os.path.getsize(dst)
    if dst_size >= src_size:
        # 压不出更小的：不留缩略图，运行时直接用原图
        os.remove(dst)
        entry.pop("thumb", None)
        before += src_size
        after += src_size
        n += 1
        continue
    before += src_size
    after += dst_size
    entry["thumb"] = f"img/thumbs/{cid}.webp"
    n += 1

with open(MANIFEST, "w", encoding="utf-8") as f:
    json.dump(manifest, f, ensure_ascii=False, indent=2)
print(
    f"生成 {n} 张缩略图：{before / 1024 / 1024:.1f}MB → {after / 1024 / 1024:.1f}MB"
    f"（{width}px q{quality}）"
)
