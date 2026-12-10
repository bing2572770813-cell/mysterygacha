"""把 fonts/sub/*.ttf 转成 woff2（体积约为 ttf 的三到四成），并删掉原 ttf。
用法：python tools/fonts-to-woff2.py
需要 fontTools + brotli。
"""
import os
import sys

from fontTools.ttLib import TTFont
from fontTools.ttLib.woff2 import compress

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.normpath(os.path.join(HERE, "..", "fonts", "sub"))

if not os.path.isdir(SRC):
    print("没有", SRC)
    sys.exit(1)

before = after = 0
n = 0
for name in sorted(os.listdir(SRC)):
    if not name.lower().endswith(".ttf"):
        continue
    src = os.path.join(SRC, name)
    dst = os.path.splitext(src)[0] + ".woff2"
    compress(src, dst)
    b, a = os.path.getsize(src), os.path.getsize(dst)
    before += b
    after += a
    os.remove(src)
    n += 1
    print(f"  {name}  {b/1024:.1f}KB → {a/1024:.1f}KB")

print(f"转换 {n} 个：{before/1024:.1f}KB → {after/1024:.1f}KB（省 {100 - after*100//max(1,before)}%）")
