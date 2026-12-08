"""把 img/cards/*.png 转成 webp（宽 420，q72），并删掉原图。
用法：python tools/art-webp.py
"""
import os
from PIL import Image

BASE = os.path.join(os.path.dirname(__file__), "..", "img", "cards")
BASE = os.path.normpath(BASE)
WIDTH = 420
QUALITY = 72

total_before = total_after = 0
count = 0
for name in sorted(os.listdir(BASE)):
    if not name.lower().endswith(".png"):
        continue
    src = os.path.join(BASE, name)
    dst = os.path.splitext(src)[0] + ".webp"
    im = Image.open(src)
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA")
        bg = Image.new("RGBA", im.size, (255, 253, 248, 255))
        bg.alpha_composite(im)
        im = bg.convert("RGB")
    else:
        im = im.convert("RGB")
    w, h = im.size
    if w > WIDTH:
        im = im.resize((WIDTH, max(1, round(h * WIDTH / w))), Image.LANCZOS)
    im.save(dst, "WEBP", quality=QUALITY, method=6)
    total_before += os.path.getsize(src)
    total_after += os.path.getsize(dst)
    os.remove(src)
    count += 1

print(f"转换 {count} 张：{total_before/1024:.0f}KB -> {total_after/1024:.0f}KB")
