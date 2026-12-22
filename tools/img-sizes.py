"""列出 img/cards 下 webp 的宽度，一行一个：<id> <宽>。
用法：python tools/img-sizes.py
"""

import os

from PIL import Image, UnidentifiedImageError

BASE = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", "img", "cards"))

for name in sorted(os.listdir(BASE)):
    if not name.lower().endswith(".webp"):
        continue
    try:
        with Image.open(os.path.join(BASE, name)) as im:
            print(os.path.splitext(name)[0], im.size[0])
    except (OSError, UnidentifiedImageError, ValueError) as e:  # 损坏文件也要报出来，别静默跳过
        print("!" + os.path.splitext(name)[0], "ERR", e)
