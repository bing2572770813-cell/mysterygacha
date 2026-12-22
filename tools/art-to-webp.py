"""把 _tmp/art/*.png 转成 img/cards/<id>.webp（宽 480，q78），成功一个删一个。
用法：python tools/art-to-webp.py [--width 480] [--quality 78]
"""

import os
import sys

from PIL import Image, UnidentifiedImageError

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.normpath(os.path.join(HERE, "..", "_tmp", "art"))
DST = os.path.normpath(os.path.join(HERE, "..", "img", "cards"))

width = 480
quality = 78
args = sys.argv[1:]
for i, a in enumerate(args):
    if a == "--width" and i + 1 < len(args):
        width = int(args[i + 1])
    if a == "--quality" and i + 1 < len(args):
        quality = int(args[i + 1])

if not os.path.isdir(SRC):
    print("no dir", SRC)
    sys.exit(1)

ok = fail = 0
for name in sorted(os.listdir(SRC)):
    if not name.lower().endswith(".png"):
        continue
    src = os.path.join(SRC, name)
    cid = os.path.splitext(name)[0]
    try:
        with Image.open(src) as im:
            im.load()
            if im.mode in ("RGBA", "LA", "P"):
                im = im.convert("RGBA")
                bg = Image.new("RGBA", im.size, (255, 253, 248, 255))
                bg.alpha_composite(im)
                im = bg.convert("RGB")
            else:
                im = im.convert("RGB")
            if im.size[0] > width:
                h = round(im.size[1] * width / im.size[0])
                im = im.resize((width, h), Image.LANCZOS)
            im.save(os.path.join(DST, cid + ".webp"), "WEBP", quality=quality, method=6)
        os.remove(src)
        ok += 1
    except (OSError, UnidentifiedImageError, ValueError) as e:
        print("fail", cid, e)
        fail += 1
print(f"converted {ok}, failed {fail}")
